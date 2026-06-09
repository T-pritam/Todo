import { prisma } from "@/lib/prisma";

/**
 * If every occurrence of a task is completed, auto-move the task to DONE.
 * Only promotes to DONE; never demotes (uncompleting won't pull it back out).
 */
export async function maybePromoteToDone(taskId: string) {
  const [total, done] = await Promise.all([
    prisma.taskOccurrence.count({ where: { taskId } }),
    prisma.taskOccurrence.count({ where: { taskId, isCompleted: true } }),
  ]);
  if (total > 0 && total === done) {
    await prisma.task.update({
      where: { id: taskId },
      data: { status: "DONE" },
    });
  }
}
