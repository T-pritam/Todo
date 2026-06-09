import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, parseBody, serverError } from "@/lib/api-helpers";
import { createTaskSchema } from "@/lib/validation";
import { createOccurrences } from "@/lib/occurrences";
import { serializeTask } from "@/lib/serialize";

export const dynamic = "force-dynamic";

// GET /api/tasks — all tasks (with occurrences) for the current user.
export async function GET() {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const tasks = await prisma.task.findMany({
      where: { userId: authed.user.id },
      include: { occurrences: true },
      orderBy: [{ status: "asc" }, { priority: "asc" }],
    });

    return NextResponse.json({ tasks: tasks.map(serializeTask) });
  } catch (e) {
    return serverError(e);
  }
}

// POST /api/tasks — create a task and generate its occurrences.
export async function POST(request: Request) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const parsed = await parseBody(request, createTaskSchema);
    if ("error" in parsed) return parsed.error;
    const input = parsed.data;

    // Place the new card at the end of its column.
    const last = await prisma.task.findFirst({
      where: { userId: authed.user.id, status: input.status },
      orderBy: { priority: "desc" },
      select: { priority: true },
    });
    const priority = (last?.priority ?? -1000) + 1000;

    const task = await prisma.task.create({
      data: {
        title: input.title,
        description: input.description ?? null,
        status: input.status,
        color: input.color,
        priority,
        userId: authed.user.id,
      },
    });

    await createOccurrences(task.id, input.schedule);

    const full = await prisma.task.findUniqueOrThrow({
      where: { id: task.id },
      include: { occurrences: true },
    });

    return NextResponse.json({ task: serializeTask(full) }, { status: 201 });
  } catch (e) {
    return serverError(e);
  }
}
