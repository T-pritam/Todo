"use client";

import * as React from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { formatInTimeZone } from "date-fns-tz";
import { CheckCircle2, Circle, GripVertical, Pencil, Trash2, CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { TaskDTO } from "@/types";

const IST = "Asia/Kolkata";

function todayKey() {
  return formatInTimeZone(new Date(), IST, "yyyy-MM-dd");
}

export function TaskCardView({
  task,
  onQuickComplete,
  onEdit,
  onDelete,
  dragging,
  overlay,
}: {
  task: TaskDTO;
  onQuickComplete?: (occurrenceId: string) => void;
  onEdit?: (task: TaskDTO) => void;
  onDelete?: (task: TaskDTO) => void;
  dragging?: boolean;
  overlay?: boolean;
}) {
  const today = todayKey();
  const todays = task.occurrences
    .filter((o) => o.date === today)
    .sort((a, b) => a.time.localeCompare(b.time));
  const nextPending = todays.find((o) => !o.isCompleted);

  const uniqueDates = Array.from(new Set(task.occurrences.map((o) => o.date)));
  const dateBadge =
    uniqueDates.length === 0
      ? "No schedule"
      : uniqueDates.length === 1
        ? formatInTimeZone(new Date(uniqueDates[0] + "T00:00:00Z"), "UTC", "MMM d")
        : `${uniqueDates.length} dates`;

  return (
    <div
      className={cn(
        "group relative rounded-lg border bg-card p-3 shadow-sm transition-all",
        !overlay && "hover:-translate-y-1 hover:shadow-lg",
        dragging && "opacity-40",
        overlay && "rotate-1 scale-105 shadow-lg"
      )}
      style={{ borderLeftColor: task.color, borderLeftWidth: 4 }}
    >
      <div className="flex items-start justify-between gap-2">
        {!overlay && (
          <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/40" aria-hidden />
        )}
        <h3 className="line-clamp-2 flex-1 text-sm font-medium">{task.title}</h3>
        {!overlay && (
          <div className="flex shrink-0 gap-0.5 transition-opacity md:opacity-0 md:group-hover:opacity-100">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => onEdit?.(task)}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              aria-label="Edit task"
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-destructive"
              onClick={() => onDelete?.(task)}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              aria-label="Delete task"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>

      {task.description && (
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
          {task.description}
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
          <CalendarDays className="h-3 w-3" />
          {dateBadge}
        </span>
        {todays.map((o) => (
          <span
            key={o.id}
            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                o.isCompleted ? "bg-emerald-500" : "bg-muted-foreground/40"
              )}
            />
            {o.time}
          </span>
        ))}
      </div>

      {!overlay && nextPending && (
        <button
          type="button"
          onClick={() => onQuickComplete?.(nextPending.id)}
          className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 hover:text-emerald-700"
        >
          <Circle className="h-3.5 w-3.5" />
          Complete {nextPending.time}
        </button>
      )}
      {!overlay && !nextPending && todays.length > 0 && (
        <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600">
          <CheckCircle2 className="h-3.5 w-3.5" />
          All done today
        </span>
      )}
    </div>
  );
}

/** Sortable wrapper used inside columns. */
export function SortableTaskCard(props: {
  task: TaskDTO;
  onQuickComplete: (id: string) => void;
  onEdit: (task: TaskDTO) => void;
  onDelete: (task: TaskDTO) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: props.task.id, data: { type: "task", task: props.task } });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      className="touch-none"
    >
      <TaskCardView {...props} dragging={isDragging} />
    </div>
  );
}
