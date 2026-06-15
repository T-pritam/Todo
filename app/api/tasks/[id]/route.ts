import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, parseBody, serverError } from "@/lib/api-helpers";
import { updateTaskSchema } from "@/lib/validation";
import { regenerateOccurrences } from "@/lib/occurrences";
import { serializeTask } from "@/lib/serialize";
import { completionPatch } from "@/lib/task-status";

async function ownedTask(userId: string, id: string) {
  return prisma.task.findFirst({ where: { id, userId } });
}

export async function GET(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const task = await prisma.task.findFirst({
      where: { id: params.id, userId: authed.user.id },
      include: { occurrences: true },
    });
    if (!task) return NextResponse.json({ error: "Not found" }, { status: 404 });

    return NextResponse.json({ task: serializeTask(task) });
  } catch (e) {
    return serverError(e);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const existing = await ownedTask(authed.user.id, params.id);
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const parsed = await parseBody(request, updateTaskSchema);
    if ("error" in parsed) return parsed.error;
    const input = parsed.data;

    await prisma.task.update({
      where: { id: params.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description ?? null }
          : {}),
        ...(input.status !== undefined
          ? {
              status: input.status,
              ...completionPatch(input.status, existing.completedAt),
            }
          : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
      },
    });

    // When the schedule changes, regenerate future (uncompleted) occurrences.
    if (input.schedule) {
      await regenerateOccurrences(params.id, input.schedule);
    }

    const full = await prisma.task.findUniqueOrThrow({
      where: { id: params.id },
      include: { occurrences: true },
    });

    return NextResponse.json({ task: serializeTask(full) });
  } catch (e) {
    return serverError(e);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const existing = await ownedTask(authed.user.id, params.id);
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    await prisma.task.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e);
  }
}
