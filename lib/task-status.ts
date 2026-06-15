import { prisma } from "@/lib/prisma";
import type { TaskStatusValue } from "@/lib/validation";

/**
 * Compute the `completedAt` patch for a task whose status is changing.
 * - Entering DONE (and not already stamped) → set completedAt = now.
 * - Leaving DONE → clear completedAt.
 * - Staying DONE (already stamped) → leave it untouched so the original
 *   completion date is preserved through reorders/edits.
 */
export function completionPatch(
  newStatus: TaskStatusValue,
  prevCompletedAt: Date | null
): { completedAt?: Date | null } {
  if (newStatus === "DONE") {
    return prevCompletedAt ? {} : { completedAt: new Date() };
  }
  return prevCompletedAt ? { completedAt: null } : {};
}

/**
 * If every occurrence of a task is completed, auto-move the task to DONE.
 * Only promotes to DONE; never demotes (uncompleting won't pull it back out).
 */
export async function maybePromoteToDone(taskId: string) {
  const [task, total, done] = await Promise.all([
    prisma.task.findUnique({
      where: { id: taskId },
      select: { status: true, completedAt: true },
    }),
    prisma.taskOccurrence.count({ where: { taskId } }),
    prisma.taskOccurrence.count({ where: { taskId, isCompleted: true } }),
  ]);
  if (!task || task.status === "DONE") return;
  if (total > 0 && total === done) {
    await prisma.task.update({
      where: { id: taskId },
      data: { status: "DONE", ...completionPatch("DONE", task.completedAt) },
    });
  }
}
