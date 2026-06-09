"use client";

import * as React from "react";
import { toast } from "sonner";
import { Download, Upload, Loader2, FileJson, FileSpreadsheet } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { useTasks } from "@/components/providers/TasksProvider";

interface PreviewTask {
  title: string;
  status: string;
  color: string;
  priority: number;
  description: string | null;
  occurrences: { date: string; time: string; isCompleted: boolean; completedAt: string | null }[];
}

interface PreviewResult {
  tasks: PreviewTask[];
  invalidRows: number;
  duplicates: string[];
}

export function DataManagement() {
  const { refresh } = useTasks();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [preview, setPreview] = React.useState<PreviewResult | null>(null);
  const [strategy, setStrategy] = React.useState<"skip" | "overwrite">("skip");
  const [loading, setLoading] = React.useState(false);
  const [importing, setImporting] = React.useState(false);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting same file
    if (!file) return;
    setLoading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/tasks/import/preview", {
        method: "POST",
        body: form,
      });
      if (!res.ok) {
        toast.error("Could not read file");
        return;
      }
      const data: PreviewResult = await res.json();
      if (data.tasks.length === 0) {
        toast.error("No valid tasks found in file");
        return;
      }
      setStrategy("skip");
      setPreview(data);
    } finally {
      setLoading(false);
    }
  }

  async function confirmImport() {
    if (!preview) return;
    setImporting(true);
    try {
      const res = await fetch("/api/tasks/import/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tasks: preview.tasks, strategy }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Import failed");
        return;
      }
      toast.success(
        `Imported ${body.imported} task${body.imported === 1 ? "" : "s"}. ${body.skipped} skipped.`
      );
      setPreview(null);
      await refresh();
    } finally {
      setImporting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Data Management</CardTitle>
        <CardDescription>Export your tasks or import from a file.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <p className="mb-2 text-sm font-medium">Export</p>
          <div className="flex flex-wrap gap-2">
            <a href="/api/tasks/export?format=json" download>
              <Button variant="outline" className="gap-2">
                <FileJson className="h-4 w-4" /> Export JSON
              </Button>
            </a>
            <a href="/api/tasks/export?format=csv" download>
              <Button variant="outline" className="gap-2">
                <FileSpreadsheet className="h-4 w-4" /> Export CSV
              </Button>
            </a>
          </div>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium">Import</p>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.csv"
            className="hidden"
            onChange={onFile}
          />
          <Button
            variant="outline"
            className="gap-2"
            disabled={loading}
            onClick={() => fileRef.current?.click()}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            Choose file (.json / .csv)
          </Button>
        </div>
      </CardContent>

      <Dialog open={!!preview} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Import preview</DialogTitle>
            <DialogDescription>
              {preview?.tasks.length} task
              {preview?.tasks.length === 1 ? "" : "s"} found
              {preview && preview.invalidRows > 0
                ? ` · ${preview.invalidRows} invalid row(s) skipped`
                : ""}
              {preview && preview.duplicates.length > 0
                ? ` · ${preview.duplicates.length} duplicate(s)`
                : ""}
              .
            </DialogDescription>
          </DialogHeader>

          {preview && preview.duplicates.length > 0 && (
            <div className="space-y-2">
              <Label>Duplicate handling</Label>
              <RadioGroup
                value={strategy}
                onValueChange={(v) => setStrategy(v as "skip" | "overwrite")}
              >
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="skip" id="skip" />
                  <Label htmlFor="skip" className="font-normal">
                    Skip duplicates (match by title)
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="overwrite" id="overwrite" />
                  <Label htmlFor="overwrite" className="font-normal">
                    Overwrite duplicates
                  </Label>
                </div>
              </RadioGroup>
            </div>
          )}

          <div className="max-h-64 overflow-y-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted/80 text-xs">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Title</th>
                  <th className="px-3 py-2 text-left font-medium">Status</th>
                  <th className="px-3 py-2 text-right font-medium">Occ.</th>
                  <th className="px-3 py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {preview?.tasks.map((t, i) => {
                  const dup = preview.duplicates.includes(t.title);
                  const action =
                    dup && strategy === "skip" ? "Skip" : dup ? "Overwrite" : "Import";
                  return (
                    <tr key={i} className="border-t">
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: t.color }}
                          />
                          <span className="truncate">{t.title}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{t.status}</td>
                      <td className="px-3 py-2 text-right">{t.occurrences.length}</td>
                      <td className="px-3 py-2 text-right text-xs">{action}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>
              Cancel
            </Button>
            <Button onClick={confirmImport} disabled={importing} className="gap-2">
              {importing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Confirm import
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
