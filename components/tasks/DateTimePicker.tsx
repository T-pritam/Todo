"use client";

import { format, parseISO } from "date-fns";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";

export interface ScheduleState {
  mode: "dates" | "repeating";
  dates: string[]; // "YYYY-MM-DD"
  daysOfWeek: number[]; // 0=Sun..6=Sat
  times: string[]; // "HH:mm"
}

const DOW = [
  { v: 1, l: "Mon" },
  { v: 2, l: "Tue" },
  { v: 3, l: "Wed" },
  { v: 4, l: "Thu" },
  { v: 5, l: "Fri" },
  { v: 6, l: "Sat" },
  { v: 0, l: "Sun" },
];

export function DateTimePicker({
  value,
  onChange,
}: {
  value: ScheduleState;
  onChange: (next: ScheduleState) => void;
}) {
  const set = (patch: Partial<ScheduleState>) => onChange({ ...value, ...patch });

  const selectedDates = value.dates.map((d) => parseISO(d));

  const toggleDow = (d: number) =>
    set({
      daysOfWeek: value.daysOfWeek.includes(d)
        ? value.daysOfWeek.filter((x) => x !== d)
        : [...value.daysOfWeek, d],
    });

  const setTime = (i: number, t: string) => {
    const times = [...value.times];
    times[i] = t;
    set({ times });
  };
  const addTime = () => set({ times: [...value.times, "09:00"] });
  const removeTime = (i: number) =>
    set({ times: value.times.filter((_, idx) => idx !== i) });

  return (
    <div className="space-y-4">
      {/* mode toggle */}
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant={value.mode === "dates" ? "default" : "outline"}
          onClick={() => set({ mode: "dates" })}
        >
          Specific dates
        </Button>
        <Button
          type="button"
          variant={value.mode === "repeating" ? "default" : "outline"}
          onClick={() => set({ mode: "repeating" })}
        >
          Repeating days
        </Button>
      </div>

      {value.mode === "dates" ? (
        <div className="rounded-lg border p-2">
          <Calendar
            mode="multiple"
            selected={selectedDates}
            onSelect={(dates) =>
              set({
                dates: (dates ?? []).map((d) => format(d, "yyyy-MM-dd")).sort(),
              })
            }
            className="mx-auto"
          />
          <p className="px-2 pb-1 text-xs text-muted-foreground">
            {value.dates.length} date{value.dates.length === 1 ? "" : "s"}{" "}
            selected
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <Label>Days of week</Label>
          <div className="flex flex-wrap gap-2">
            {DOW.map((d) => (
              <button
                key={d.v}
                type="button"
                onClick={() => toggleDow(d.v)}
                className={cn(
                  "h-10 min-w-[44px] rounded-full border px-3 text-sm font-medium transition-colors",
                  value.daysOfWeek.includes(d.v)
                    ? "border-primary bg-primary text-primary-foreground"
                    : "hover:bg-muted"
                )}
              >
                {d.l}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Generates the next upcoming date for each selected weekday.
          </p>
        </div>
      )}

      {/* times */}
      <div className="space-y-2">
        <Label>Times</Label>
        <div className="space-y-2">
          {value.times.map((t, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                type="time"
                value={t}
                onChange={(e) => setTime(i, e.target.value)}
                className="w-40"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={value.times.length <= 1}
                onClick={() => removeTime(i)}
                aria-label="Remove time"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={addTime}>
          <Plus className="mr-1 h-4 w-4" /> Add time
        </Button>
      </div>
    </div>
  );
}
