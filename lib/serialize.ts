import type { Task, TaskOccurrence } from "@prisma/client";
import type { OccurrenceDTO, TaskDTO } from "@/types";
import type { TaskStatusValue } from "@/lib/validation";
import { formatDateKey } from "@/lib/dates";

export function serializeOccurrence(o: TaskOccurrence): OccurrenceDTO {
  return {
    id: o.id,
    date: formatDateKey(o.date),
    time: o.time,
    isCompleted: o.isCompleted,
    completedAt: o.completedAt ? o.completedAt.toISOString() : null,
  };
}

export function serializeTask(
  task: Task & { occurrences: TaskOccurrence[] }
): TaskDTO {
  const occurrences = [...task.occurrences]
    .sort((a, b) => {
      const d = formatDateKey(a.date).localeCompare(formatDateKey(b.date));
      return d !== 0 ? d : a.time.localeCompare(b.time);
    })
    .map(serializeOccurrence);

  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status as TaskStatusValue,
    priority: task.priority,
    color: task.color,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
    completedAt: task.completedAt ? task.completedAt.toISOString() : null,
    occurrences,
  };
}
