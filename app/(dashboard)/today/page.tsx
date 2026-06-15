"use client";

import * as React from "react";
import { toast } from "sonner";
import { Sun } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/EmptyState";
import { CountUp } from "@/components/visual/CountUp";
import { celebrate } from "@/lib/confetti";
import { STATUS_LABELS } from "@/types";
import type { TodayOccurrenceDTO } from "@/types";

interface TodayData {
  date: string;
  total: number;
  completed: number;
  occurrences: TodayOccurrenceDTO[];
}

export default function TodayPage() {
  const [data, setData] = React.useState<TodayData | null>(null);
  const [loading, setLoading] = React.useState(true);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch("/api/occurrences/today", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setData(await res.json());
    } catch {
      toast.error("Could not load today's tasks");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function toggle(occ: TodayOccurrenceDTO) {
    const action = occ.isCompleted ? "uncomplete" : "complete";
    if (action === "complete") {
      celebrate();
      // A bigger burst when this checkmark finishes the whole day.
      if (data && data.completed + 1 === data.total) {
        setTimeout(() => celebrate(0.6), 180);
      }
    }
    // optimistic
    setData((d) =>
      d
        ? {
            ...d,
            occurrences: d.occurrences.map((o) =>
              o.id === occ.id ? { ...o, isCompleted: !o.isCompleted } : o
            ),
            completed: d.completed + (occ.isCompleted ? -1 : 1),
          }
        : d
    );
    try {
      const res = await fetch(`/api/occurrences/${occ.id}/${action}`, {
        method: "PATCH",
      });
      if (!res.ok) throw new Error();
    } catch {
      toast.error("Update failed");
      void load();
    }
  }

  const pct =
    data && data.total > 0 ? Math.round((data.completed / data.total) * 100) : 0;

  // group by time
  const groups = React.useMemo(() => {
    const map = new Map<string, TodayOccurrenceDTO[]>();
    for (const o of data?.occurrences ?? []) {
      if (!map.has(o.time)) map.set(o.time, []);
      map.get(o.time)!.push(o);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [data]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Today</h1>
        <p className="text-sm text-muted-foreground">
          Your scheduled tasks for today (IST)
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      ) : !data || data.total === 0 ? (
        <EmptyState
          title="Nothing scheduled today"
          description="Enjoy the breather, or add a task to fill your day."
          icon={<Sun className="h-16 w-16 text-amber-400" />}
        />
      ) : (
        <>
          <div className="flex items-center gap-4 rounded-xl border bg-card/70 p-4 backdrop-blur">
            <ProgressRing pct={pct} />
            <div>
              <p className="text-lg font-semibold">
                {pct === 100 ? "All done — nice work! 🎉" : "Today's progress"}
              </p>
              <p className="text-sm text-muted-foreground">
                <CountUp value={data.completed} /> of {data.total} task
                {data.total === 1 ? "" : "s"} completed
              </p>
            </div>
          </div>

          <div className="space-y-5">
            {groups.map(([time, occs], gi) => (
              <div
                key={time}
                className="animate-fade-up"
                style={{ animationDelay: `${gi * 80}ms` }}
              >
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {time}
                </div>
                <div className="space-y-2">
                  {occs.map((o) => (
                    <label
                      key={o.id}
                      className="flex cursor-pointer items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:bg-muted/40"
                    >
                      <Checkbox
                        checked={o.isCompleted}
                        onCheckedChange={() => toggle(o)}
                      />
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: o.task.color }}
                      />
                      <span
                        className={
                          o.isCompleted
                            ? "flex-1 text-sm text-muted-foreground line-through"
                            : "flex-1 text-sm font-medium"
                        }
                      >
                        {o.task.title}
                      </span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                        {STATUS_LABELS[o.task.status]}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ProgressRing({ pct }: { pct: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const offset = c - (pct / 100) * c;
  return (
    <div className="relative h-16 w-16 shrink-0">
      <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64" aria-hidden>
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          strokeWidth="6"
          className="stroke-muted"
        />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          className="stroke-emerald-500 transition-[stroke-dashoffset] duration-700 ease-out"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-bold">
        <CountUp value={pct} suffix="%" />
      </span>
    </div>
  );
}
