"use client";

import { formatInTimeZone } from "date-fns-tz";
import { cn } from "@/lib/utils";

interface Cell {
  date: string;
  completed: number;
  total: number;
  pct: number;
}

function intensity(c: Cell): string {
  if (c.total === 0) return "bg-muted";
  if (c.pct >= 100) return "bg-emerald-600";
  if (c.pct >= 75) return "bg-emerald-500";
  if (c.pct >= 50) return "bg-emerald-400";
  if (c.pct >= 25) return "bg-emerald-300";
  return "bg-emerald-200";
}

export function CompletionHeatmap({ cells }: { cells: Cell[] }) {
  // Arrange into weeks (columns), 7 rows (days) — GitHub style.
  const weeks: Cell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  return (
    <div className="overflow-x-auto">
      <div className="flex gap-1">
        {weeks.map((week, wi) => (
          <div key={wi} className="flex flex-col gap-1">
            {week.map((c) => (
              <div
                key={c.date}
                title={`${formatInTimeZone(
                  new Date(c.date + "T00:00:00Z"),
                  "UTC",
                  "MMM d, yyyy"
                )} — ${c.completed}/${c.total} completed`}
                className={cn("h-3 w-3 rounded-[3px]", intensity(c))}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <span>Less</span>
        <span className="h-3 w-3 rounded-[3px] bg-muted" />
        <span className="h-3 w-3 rounded-[3px] bg-emerald-200" />
        <span className="h-3 w-3 rounded-[3px] bg-emerald-400" />
        <span className="h-3 w-3 rounded-[3px] bg-emerald-500" />
        <span className="h-3 w-3 rounded-[3px] bg-emerald-600" />
        <span>More</span>
      </div>
    </div>
  );
}
