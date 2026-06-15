"use client";

import * as React from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCorners,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { KanbanColumn } from "@/components/kanban/KanbanColumn";
import { TaskCardView } from "@/components/kanban/TaskCard";
import { useTasks } from "@/components/providers/TasksProvider";
import { STATUS_ORDER } from "@/types";
import type { TaskDTO, TaskStatusValue } from "@/types";
import { toast } from "sonner";
import { celebrate } from "@/lib/confetti";

type Grouped = Record<TaskStatusValue, TaskDTO[]>;

// How far back the DONE column reaches on the "Current" view; everything older
// lives in the Past archive so the column can't grow without bound.
const DONE_WINDOW_DAYS = 7;

function doneAtMs(t: TaskDTO): number {
  return new Date(t.completedAt ?? t.updatedAt).getTime();
}

function group(tasks: TaskDTO[]): Grouped {
  const g: Grouped = { BACKLOG: [], TODO: [], IN_PROGRESS: [], DONE: [] };
  for (const t of tasks) g[t.status].push(t);
  for (const s of STATUS_ORDER) g[s].sort((a, b) => a.priority - b.priority);
  return g;
}

export function KanbanBoard({ onViewPast }: { onViewPast?: () => void }) {
  const { tasks, openEdit, deleteTask, refresh, setTasksOptimistic, reorder } =
    useTasks();

  const [items, setItems] = React.useState<Grouped>(() => group(tasks));
  const [activeTask, setActiveTask] = React.useState<TaskDTO | null>(null);
  const rollbackRef = React.useRef<TaskDTO[]>(tasks);

  // Keep local board in sync with context unless mid-drag.
  React.useEffect(() => {
    if (!activeTask) setItems(group(tasks));
  }, [tasks, activeTask]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  function findContainer(id: string): TaskStatusValue | null {
    if (STATUS_ORDER.includes(id as TaskStatusValue)) {
      return id as TaskStatusValue;
    }
    for (const s of STATUS_ORDER) {
      if (items[s].some((t) => t.id === id)) return s;
    }
    return null;
  }

  function onDragStart(e: DragStartEvent) {
    const task = (e.active.data.current?.task as TaskDTO) ?? null;
    rollbackRef.current = tasks;
    setActiveTask(task);
  }

  function onDragOver(e: DragOverEvent) {
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);

    const from = findContainer(activeId);
    const to = findContainer(overId);
    if (!from || !to || from === to) return;

    setItems((prev) => {
      const fromItems = [...prev[from]];
      const toItems = [...prev[to]];
      const movingIndex = fromItems.findIndex((t) => t.id === activeId);
      if (movingIndex < 0) return prev;
      const [moving] = fromItems.splice(movingIndex, 1);

      const overIndex = toItems.findIndex((t) => t.id === overId);
      const insertAt = overIndex >= 0 ? overIndex : toItems.length;
      toItems.splice(insertAt, 0, { ...moving, status: to });

      return { ...prev, [from]: fromItems, [to]: toItems };
    });
  }

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    setActiveTask(null);
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);
    const from = findContainer(activeId);
    const to = findContainer(overId);
    if (!from || !to) return;

    let finalItems = items;
    if (from === to) {
      const list = items[to];
      const oldIndex = list.findIndex((t) => t.id === activeId);
      const newIndex = list.findIndex((t) => t.id === overId);
      if (oldIndex !== newIndex && newIndex >= 0) {
        finalItems = { ...items, [to]: arrayMove(list, oldIndex, newIndex) };
        setItems(finalItems);
      }
    }

    const destList = finalItems[to];
    const orderedIds = destList.map((t) => t.id);

    // Optimistically write back into the shared store with new status/priority.
    // Mirror the server's completion stamping so a card dragged into DONE stays
    // visible in the recent window (and one dragged out loses its stamp).
    const nowISO = new Date().toISOString();
    const next: TaskDTO[] = [];
    for (const s of STATUS_ORDER) {
      finalItems[s].forEach((t, idx) => {
        const completedAt =
          s === "DONE" ? t.completedAt ?? nowISO : null;
        next.push({ ...t, status: s, priority: idx * 1000, completedAt });
      });
    }
    setTasksOptimistic(next);

    void reorder(activeId, to, orderedIds, rollbackRef.current);
  }

  async function onQuickComplete(occurrenceId: string) {
    try {
      const res = await fetch(`/api/occurrences/${occurrenceId}/complete`, {
        method: "PATCH",
      });
      if (!res.ok) throw new Error();
      celebrate();
      toast.success("Marked complete");
      await refresh();
    } catch {
      toast.error("Could not complete");
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
    >
      <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 no-scrollbar md:grid md:grid-cols-4 md:overflow-visible">
        {STATUS_ORDER.map((status, i) => {
          // Trim DONE to the recent window; older finished tasks live in Past.
          let columnTasks = items[status];
          let hiddenCount = 0;
          if (status === "DONE") {
            const cutoff = Date.now() - DONE_WINDOW_DAYS * 86_400_000;
            const recent = columnTasks.filter((t) => doneAtMs(t) >= cutoff);
            hiddenCount = columnTasks.length - recent.length;
            columnTasks = recent;
          }
          return (
            <KanbanColumn
              key={status}
              status={status}
              index={i}
              tasks={columnTasks}
              hiddenCount={hiddenCount}
              onViewMore={onViewPast}
              onQuickComplete={onQuickComplete}
              onEdit={openEdit}
              onDelete={(t) => deleteTask(t.id)}
            />
          );
        })}
      </div>

      <DragOverlay>
        {activeTask ? <TaskCardView task={activeTask} overlay /> : null}
      </DragOverlay>
    </DndContext>
  );
}
