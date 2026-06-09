"use client";

import * as React from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ColourPicker } from "@/components/tasks/ColourPicker";
import {
  DateTimePicker,
  type ScheduleState,
} from "@/components/tasks/DateTimePicker";
import { useTasks } from "@/components/providers/TasksProvider";
import { TASK_STATUSES } from "@/lib/validation";
import { STATUS_LABELS } from "@/types";
import type { TaskDTO } from "@/types";

function deriveSchedule(task: TaskDTO | null): ScheduleState {
  if (!task || task.occurrences.length === 0) {
    return { mode: "dates", dates: [], daysOfWeek: [], times: ["09:00"] };
  }
  const dates = Array.from(new Set(task.occurrences.map((o) => o.date))).sort();
  const times = Array.from(new Set(task.occurrences.map((o) => o.time))).sort();
  return { mode: "dates", dates, daysOfWeek: [], times };
}

export function TaskDrawer() {
  const { drawerOpen, editingTask, closeDrawer, saveTask } = useTasks();

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [status, setStatus] = React.useState<string>("BACKLOG");
  const [color, setColor] = React.useState("#6366f1");
  const [schedule, setSchedule] = React.useState<ScheduleState>({
    mode: "dates",
    dates: [],
    daysOfWeek: [],
    times: ["09:00"],
  });
  const [saving, setSaving] = React.useState(false);

  // Reset form whenever the drawer opens for a new/edited task.
  React.useEffect(() => {
    if (!drawerOpen) return;
    setTitle(editingTask?.title ?? "");
    setDescription(editingTask?.description ?? "");
    setStatus(editingTask?.status ?? "BACKLOG");
    setColor(editingTask?.color ?? "#6366f1");
    setSchedule(deriveSchedule(editingTask));
  }, [drawerOpen, editingTask]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Title is required");
      return;
    }
    const scheduleValid =
      schedule.times.length > 0 &&
      (schedule.mode === "dates"
        ? schedule.dates.length > 0
        : schedule.daysOfWeek.length > 0);
    if (!scheduleValid) {
      toast.error("Select at least one date/weekday and one time");
      return;
    }

    setSaving(true);
    const ok = await saveTask(
      {
        title: title.trim(),
        description: description.trim() || null,
        status: status as (typeof TASK_STATUSES)[number],
        color,
        schedule,
      },
      editingTask?.id
    );
    setSaving(false);
    if (ok) closeDrawer();
  }

  return (
    <Sheet open={drawerOpen} onOpenChange={(o) => !o && closeDrawer()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-md"
      >
        <SheetHeader>
          <SheetTitle>{editingTask ? "Edit task" : "New task"}</SheetTitle>
          <SheetDescription>
            {editingTask
              ? "Update the task details and schedule."
              : "Create a task and schedule its time slots."}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={onSubmit} className="flex flex-1 flex-col">
          <div className="flex-1 space-y-5 py-4">
            <div className="space-y-2">
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Morning workout"
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional details…"
                rows={3}
              />
            </div>

            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {STATUS_LABELS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <ColourPicker value={color} onChange={setColor} />

            <div className="space-y-2">
              <Label>Schedule</Label>
              <DateTimePicker value={schedule} onChange={setSchedule} />
            </div>
          </div>

          <SheetFooter className="sticky bottom-0 gap-2 border-t bg-background py-4">
            <Button type="button" variant="outline" onClick={closeDrawer}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editingTask ? "Update task" : "Create task"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
