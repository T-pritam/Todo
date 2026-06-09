"use client";

import * as React from "react";
import Image from "next/image";
import { useSession } from "@/lib/auth-context";
import { toast } from "sonner";
import { Loader2, ShieldCheck, Trash2 } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useTasks } from "@/components/providers/TasksProvider";
import { DataManagement } from "@/components/settings/DataManagement";

interface SettingsData {
  email: string;
  totpEnabled: boolean;
  emailDailyReport: boolean;
  emailTomorrowPreview: boolean;
  emailTo: string;
}

export default function SettingsPage() {
  const [data, setData] = React.useState<SettingsData | null>(null);

  const load = React.useCallback(async () => {
    const res = await fetch("/api/settings", { cache: "no-store" });
    if (res.ok) setData(await res.json());
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  if (!data) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
      <AccountSection email={data.email} />
      <TotpSection enabled={data.totpEnabled} />
      <EmailSection data={data} onChange={load} />
      <DataManagement />
      <DangerZone />
    </div>
  );
}

/* ---------------- Account ---------------- */
function AccountSection({ email }: { email: string }) {
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error ?? "Could not change password");
        return;
      }
      toast.success("Password updated");
      setCurrent("");
      setNext("");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Account</CardTitle>
        <CardDescription>{email}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="current">Current password</Label>
            <Input
              id="current"
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="next">New password</Label>
            <Input
              id="next"
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              autoComplete="new-password"
              placeholder="At least 8 characters"
            />
          </div>
          <Button type="submit" disabled={loading || !current || next.length < 8}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Change password
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

/* ---------------- 2FA ---------------- */
function TotpSection({ enabled }: { enabled: boolean }) {
  const { update } = useSession();
  const [open, setOpen] = React.useState(false);
  const [qr, setQr] = React.useState<string | null>(null);
  const [code, setCode] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  async function startRegen() {
    setQr(null);
    setCode("");
    setOpen(true);
    const res = await fetch("/api/auth/setup-totp?regenerate=1");
    const body = await res.json();
    setQr(body.qrDataUrl ?? null);
  }

  async function confirm() {
    if (!/^\d{6}$/.test(code)) {
      toast.error("Enter the 6-digit code");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/setup-totp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!res.ok) {
        toast.error("Invalid code");
        return;
      }
      await update({ totpCode: code });
      toast.success("Authenticator updated");
      setOpen(false);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Two-Factor Authentication</CardTitle>
        <CardDescription className="flex items-center gap-2">
          <ShieldCheck
            className={enabled ? "h-4 w-4 text-emerald-500" : "h-4 w-4"}
          />
          {enabled ? "Enabled" : "Not configured"}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" onClick={startRegen}>
              Regenerate TOTP
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Regenerate authenticator</DialogTitle>
              <DialogDescription>
                Scan the new QR code, then enter a code to confirm. Your old
                authenticator entry will stop working.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col items-center gap-4">
              {qr ? (
                <Image
                  src={qr}
                  alt="New TOTP QR"
                  width={180}
                  height={180}
                  unoptimized
                  className="rounded-lg border bg-white p-2"
                />
              ) : (
                <div className="flex h-[180px] w-[180px] items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              )}
              <Input
                inputMode="numeric"
                maxLength={6}
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                className="text-center text-lg tracking-[0.4em]"
              />
            </div>
            <DialogFooter>
              <Button onClick={confirm} disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Confirm
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

/* ---------------- Email notifications ---------------- */
function EmailSection({
  data,
  onChange,
}: {
  data: SettingsData;
  onChange: () => void;
}) {
  async function toggle(
    key: "emailDailyReport" | "emailTomorrowPreview",
    value: boolean
  ) {
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [key]: value }),
    });
    if (res.ok) {
      onChange();
      toast.success("Preferences saved");
    } else {
      toast.error("Could not save preferences");
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Email Notifications</CardTitle>
        <CardDescription>Sent to {data.emailTo || "(not set)"}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Daily completion report</p>
            <p className="text-xs text-muted-foreground">Sent at 9:00 PM IST</p>
          </div>
          <Switch
            checked={data.emailDailyReport}
            onCheckedChange={(v) => toggle("emailDailyReport", v)}
          />
        </div>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Tomorrow&apos;s task preview</p>
            <p className="text-xs text-muted-foreground">Sent at 10:00 PM IST</p>
          </div>
          <Switch
            checked={data.emailTomorrowPreview}
            onCheckedChange={(v) => toggle("emailTomorrowPreview", v)}
          />
        </div>
      </CardContent>
    </Card>
  );
}

/* ---------------- Danger zone ---------------- */
function DangerZone() {
  const { refresh } = useTasks();
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);

  async function deleteAll() {
    setLoading(true);
    try {
      const res = await fetch("/api/tasks/delete-all", { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Could not delete tasks");
        return;
      }
      toast.success(`Deleted ${body.deleted ?? 0} tasks`);
      await refresh();
      setOpen(false);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="text-base text-destructive">Danger Zone</CardTitle>
        <CardDescription>
          Permanently delete all tasks and their occurrences.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="destructive" className="gap-2">
              <Trash2 className="h-4 w-4" /> Delete all tasks
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete all tasks?</DialogTitle>
              <DialogDescription>
                This cannot be undone. All tasks and their occurrences will be
                permanently removed.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={deleteAll} disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Delete everything
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
