"use client";

import { TaskCardView } from "@/components/kanban/TaskCard";
import type { TaskDTO } from "@/types";

/** Semi-transparent, slightly rotated/scaled card shown under the cursor while dragging. */
export function DragOverlayCard({ task }: { task: TaskDTO }) {
  return (
    <div className="opacity-90">
      <TaskCardView task={task} overlay />
    </div>
  );
}
