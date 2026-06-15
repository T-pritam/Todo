"use client";

import * as React from "react";
import {
  format,
  isToday,
  isYesterday,
  startOfDay,
  endOfDay,
  startOfMonth,
  subDays,
} from "date-fns";
import type { DateRange } from "react-day-picker";
import {
  Search,
  CalendarRange,
  RotateCcw,
  Pencil,
  Trash2,
  Check,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EmptyState } from "@/components/EmptyState";
import { useTasks } from "@/components/providers/TasksProvider";
import type { TaskDTO } from "@/types";

type Preset = "all" | "today" | "week" | "month" | "custom";

const PRESETS: { value: Preset; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "today", label: "Today" },
  { value: "week", label: "Last 7 days" },
  { value: "month", label: "This month" },
];

/** When a done task was completed (falls back to last update for legacy rows). */
function doneAt(t: TaskDTO): Date {
  return new Date(t.completedAt ?? t.updatedAt);
}

function dayLabel(d: Date): string {
  if (isToday(d)) return "Today";
  if (isYesterday(d)) return "Yesterday";
  return format(d, "EEEE, MMM d");
}

export function PastTasks() {
  const { tasks, openEdit, deleteTask, refresh } = useTasks();

  const [preset, setPreset] = React.useState<Preset>("all");
  const [range, setRange] = React.useState<DateRange | undefined>();
  const [query, setQuery] = React.useState("");
  const [colors, setColors] = React.useState<string[]>([]);
  const [reopening, setReopening] = React.useState<string | null>(null);

  const done = React.useMemo(
    () =>
      tasks
        .filter((t) => t.status === "DONE")
        .sort((a, b) => doneAt(b).getTime() - doneAt(a).getTime()),
    [tasks]
  );

  const palette = React.useMemo(
    () => Array.from(new Set(done.map((t) => t.color))),
    [done]
  );

  const matchesDate = React.useCallback(
    (t: TaskDTO) => {
      const at = doneAt(t).getTime();
      if (preset === "today") return at >= startOfDay(new Date()).getTime();
      if (preset === "week") return at >= startOfDay(subDays(new Date(), 6)).getTime();
      if (preset === "month") return at >= startOfMonth(new Date()).getTime();
      if (preset === "custom") {
        if (!range?.from) return true;
        const from = startOfDay(range.from).getTime();
        const to = endOfDay(range.to ?? range.from).getTime();
        return at >= from && at <= to;
      }
      return true; // "all"
    },
    [preset, range]
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return done.filter((t) => {
      if (!matchesDate(t)) return false;
      if (colors.length && !colors.includes(t.color)) return false;
      if (q && !t.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [done, matchesDate, colors, query]);

  // Group filtered tasks by completion day (already sorted newest-first).
  const groups = React.useMemo(() => {
    const map = new Map<string, { date: Date; tasks: TaskDTO[] }>();
    for (const t of filtered) {
      const d = doneAt(t);
      const key = format(d, "yyyy-MM-dd");
      if (!map.has(key)) map.set(key, { date: d, tasks: [] });
      map.get(key)!.tasks.push(t);
    }
    return Array.from(map.values());
  }, [filtered]);

  async function reopen(task: TaskDTO) {
    setReopening(task.id);
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "TODO" }),
      });
      if (!res.ok) throw new Error();
      toast.success("Moved back to To Do");
      await refresh();
    } catch {
      toast.error("Could not reopen task");
    } finally {
      setReopening(null);
    }
  }

  const hasFilters =
    preset !== "all" || query.trim() !== "" || colors.length > 0;

  function clearFilters() {
    setPreset("all");
    setRange(undefined);
    setQuery("");
    setColors([]);
  }

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="space-y-3 rounded-xl border bg-card/60 p-3 backdrop-blur">
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              onClick={() => setPreset(p.value)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                preset === p.value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background hover:bg-muted"
              )}
            >
              {p.label}
            </button>
          ))}
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                onClick={() => setPreset("custom")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  preset === "custom"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background hover:bg-muted"
                )}
              >
                <CalendarRange className="h-3.5 w-3.5" />
                {preset === "custom" && range?.from
                  ? `${format(range.from, "MMM d")}${
                      range.to ? ` – ${format(range.to, "MMM d")}` : ""
                    }`
                  : "Custom range"}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                mode="range"
                selected={range}
                onSelect={(r) => {
                  setRange(r);
                  setPreset("custom");
                }}
                numberOfMonths={1}
                autoFocus
              />
            </PopoverContent>
          </Popover>

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" /> Clear
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search completed tasks…"
              className="h-9 pl-9"
            />
          </div>
          {palette.length > 1 && (
            <div className="flex items-center gap-1.5">
              {palette.map((c) => {
                const active = colors.includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Filter by colour ${c}`}
                    onClick={() =>
                      setColors((prev) =>
                        prev.includes(c)
                          ? prev.filter((x) => x !== c)
                          : [...prev, c]
                      )
                    }
                    className={cn(
                      "flex h-6 w-6 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition-all",
                      active ? "ring-2 ring-foreground" : "hover:scale-110"
                    )}
                    style={{ backgroundColor: c }}
                  >
                    {active && <Check className="h-3.5 w-3.5 text-white" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <p className="px-1 text-sm text-muted-foreground">
        {filtered.length} completed task{filtered.length === 1 ? "" : "s"}
        {hasFilters ? " match your filters" : ""}
      </p>

      {filtered.length === 0 ? (
        <EmptyState
          title={done.length === 0 ? "No completed tasks yet" : "Nothing matches"}
          description={
            done.length === 0
              ? "Finish a task and it will be archived here."
              : "Try a wider date range or clearing the filters."
          }
        />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.date.toISOString()} className="space-y-2">
              <h2 className="sticky top-14 z-10 -mx-1 bg-background/80 px-1 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur md:top-0">
                {dayLabel(g.date)}
                <span className="ml-2 font-normal normal-case text-muted-foreground/70">
                  {g.tasks.length}
                </span>
              </h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {g.tasks.map((task) => (
                  <PastTaskCard
                    key={task.id}
                    task={task}
                    reopening={reopening === task.id}
                    onReopen={() => reopen(task)}
                    onEdit={() => openEdit(task)}
                    onDelete={() => deleteTask(task.id)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function PastTaskCard({
  task,
  reopening,
  onReopen,
  onEdit,
  onDelete,
}: {
  task: TaskDTO;
  reopening: boolean;
  onReopen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const at = doneAt(task);
  return (
    <div
      className="group relative flex flex-col rounded-lg border bg-card p-3 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
      style={{ borderLeftColor: task.color, borderLeftWidth: 4 }}
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
          <Check className="h-3 w-3" />
        </span>
        <h3 className="flex-1 text-sm font-medium line-through decoration-muted-foreground/40">
          {task.title}
        </h3>
      </div>
      {task.description && (
        <p className="mt-1 line-clamp-2 pl-6 text-xs text-muted-foreground">
          {task.description}
        </p>
      )}
      <div className="mt-2 flex items-center justify-between gap-2 pl-6">
        <span className="text-[11px] text-muted-foreground">
          {format(at, "MMM d, h:mm a")}
        </span>
        <div className="flex shrink-0 gap-0.5 transition-opacity md:opacity-0 md:group-hover:opacity-100">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-emerald-600 dark:text-emerald-400"
            onClick={onReopen}
            disabled={reopening}
            aria-label="Reopen task"
            title="Reopen"
          >
            <RotateCcw className={cn("h-3.5 w-3.5", reopening && "animate-spin")} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={onEdit}
            aria-label="Edit task"
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-destructive"
            onClick={onDelete}
            aria-label="Delete task"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
