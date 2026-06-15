"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { SortableTaskCard } from "@/components/kanban/TaskCard";
import { STATUS_LABELS } from "@/types";
import type { TaskDTO, TaskStatusValue } from "@/types";

const ACCENT: Record<TaskStatusValue, string> = {
  BACKLOG: "bg-slate-400",
  TODO: "bg-blue-500",
  IN_PROGRESS: "bg-amber-500",
  DONE: "bg-emerald-500",
};

export function KanbanColumn({
  status,
  tasks,
  onQuickComplete,
  onEdit,
  onDelete,
  hiddenCount = 0,
  onViewMore,
  index = 0,
}: {
  status: TaskStatusValue;
  tasks: TaskDTO[];
  onQuickComplete: (id: string) => void;
  onEdit: (task: TaskDTO) => void;
  onDelete: (task: TaskDTO) => void;
  hiddenCount?: number;
  onViewMore?: () => void;
  index?: number;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: status,
    data: { type: "column", status },
  });

  return (
    <div
      className="flex h-full w-[80vw] shrink-0 animate-fade-up snap-center flex-col sm:w-72 md:w-auto md:min-w-0 md:shrink"
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <div className="mb-2 flex items-center gap-2 px-1">
        <span className={cn("h-2.5 w-2.5 rounded-full", ACCENT[status])} />
        <h2 className="text-sm font-semibold">{STATUS_LABELS[status]}</h2>
        <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {tasks.length}
        </span>
      </div>
      <div
        ref={setNodeRef}
        className={cn(
          "flex min-h-[120px] flex-1 flex-col gap-2 rounded-xl border border-dashed p-2 transition-colors",
          isOver ? "border-primary/50 bg-primary/5" : "bg-muted/30"
        )}
      >
        <SortableContext
          items={tasks.map((t) => t.id)}
          strategy={verticalListSortingStrategy}
        >
          {tasks.map((task) => (
            <SortableTaskCard
              key={task.id}
              task={task}
              onQuickComplete={onQuickComplete}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </SortableContext>
        {tasks.length === 0 && (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            {hiddenCount > 0 ? "No recent items" : "Drop tasks here"}
          </p>
        )}
        {hiddenCount > 0 && onViewMore && (
          <button
            type="button"
            onClick={onViewMore}
            className="mt-1 inline-flex items-center justify-center gap-1 rounded-lg border border-dashed border-emerald-500/40 bg-emerald-500/5 px-2 py-1.5 text-xs font-medium text-emerald-600 transition-colors hover:bg-emerald-500/10 dark:text-emerald-400"
          >
            +{hiddenCount} older — view in Past
            <ArrowRight className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}
