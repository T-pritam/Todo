import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth, parseBody, serverError } from "@/lib/api-helpers";
import { parsedTaskSchema } from "@/lib/import-parse";
import { parseDateKey } from "@/lib/dates";

export const dynamic = "force-dynamic";

const schema = z.object({
  tasks: z.array(parsedTaskSchema),
  strategy: z.enum(["skip", "overwrite"]),
});

export async function POST(request: Request) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const parsed = await parseBody(request, schema);
    if ("error" in parsed) return parsed.error;
    const { tasks, strategy } = parsed.data;
    const userId = authed.user.id;

    let imported = 0;
    let skipped = 0;

    await prisma.$transaction(async (tx) => {
      // Map of existing lowercase title -> ids (refetched fresh).
      const existing = await tx.task.findMany({
        where: { userId },
        select: { id: true, title: true },
      });
      const byTitle = new Map<string, string[]>();
      for (const t of existing) {
        const k = t.title.toLowerCase();
        byTitle.set(k, [...(byTitle.get(k) ?? []), t.id]);
      }

      for (const t of tasks) {
        const key = t.title.toLowerCase();
        const dupIds = byTitle.get(key);

        if (dupIds && dupIds.length > 0) {
          if (strategy === "skip") {
            skipped++;
            continue;
          }
          // overwrite: remove existing matching tasks (occurrences cascade)
          await tx.task.deleteMany({ where: { id: { in: dupIds } } });
          byTitle.delete(key);
        }

        const created = await tx.task.create({
          data: {
            title: t.title,
            description: t.description ?? null,
            status: t.status,
            color: t.color,
            priority: t.priority,
            userId,
          },
        });

        if (t.occurrences.length > 0) {
          await tx.taskOccurrence.createMany({
            data: t.occurrences.map((o) => ({
              taskId: created.id,
              date: parseDateKey(o.date),
              time: o.time,
              isCompleted: o.isCompleted,
              completedAt: o.completedAt ? new Date(o.completedAt) : null,
            })),
            skipDuplicates: true,
          });
        }
        imported++;
        byTitle.set(key, [created.id]);
      }
    });

    return NextResponse.json({ imported, skipped });
  } catch (e) {
    return serverError(e);
  }
}
