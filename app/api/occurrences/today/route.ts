import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, serverError } from "@/lib/api-helpers";
import { todayDateOnly } from "@/lib/dates";
import type { TodayOccurrenceDTO, TaskStatusValue } from "@/types";

export const dynamic = "force-dynamic";

// GET /api/occurrences/today — today's (IST) occurrences, grouped/sorted by time.
export async function GET() {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const today = todayDateOnly();
    const occurrences = await prisma.taskOccurrence.findMany({
      where: { date: today, task: { userId: authed.user.id } },
      include: { task: { select: { id: true, title: true, color: true, status: true } } },
      orderBy: [{ time: "asc" }],
    });

    const data: TodayOccurrenceDTO[] = occurrences.map((o) => ({
      id: o.id,
      time: o.time,
      isCompleted: o.isCompleted,
      completedAt: o.completedAt ? o.completedAt.toISOString() : null,
      task: {
        id: o.task.id,
        title: o.task.title,
        color: o.task.color,
        status: o.task.status as TaskStatusValue,
      },
    }));

    const completed = data.filter((d) => d.isCompleted).length;
    return NextResponse.json({
      date: todayDateOnly().toISOString().slice(0, 10),
      total: data.length,
      completed,
      occurrences: data,
    });
  } catch (e) {
    return serverError(e);
  }
}
