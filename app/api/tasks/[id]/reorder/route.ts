import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, parseBody, serverError } from "@/lib/api-helpers";
import { reorderSchema } from "@/lib/validation";
import { completionPatch } from "@/lib/task-status";

/**
 * PATCH /api/tasks/[id]/reorder
 * Applies a drag result: sets the dragged task's status and rewrites priorities
 * for the whole destination column using 1000-spaced integers.
 * Body: { status, orderedIds } — orderedIds is the full ordering of the
 * destination column after the drop (including the dragged task's id).
 */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const parsed = await parseBody(request, reorderSchema);
    if ("error" in parsed) return parsed.error;
    const { status, orderedIds } = parsed.data;

    // Ensure every id belongs to this user.
    const count = await prisma.task.count({
      where: { id: { in: orderedIds }, userId: authed.user.id },
    });
    if (count !== orderedIds.length) {
      return NextResponse.json({ error: "Invalid task ids" }, { status: 400 });
    }

    // Only the dragged card can change columns, so stamp/clear its completion
    // date based on its previous status.
    const dragged = await prisma.task.findFirst({
      where: { id: params.id, userId: authed.user.id },
      select: { completedAt: true },
    });
    if (!dragged) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const compPatch = completionPatch(status, dragged.completedAt);

    await prisma.$transaction([
      // The dragged card may have moved columns.
      prisma.task.update({
        where: { id: params.id },
        data: { status, ...compPatch },
      }),
      // Rewrite priorities for the destination column.
      ...orderedIds.map((id, index) =>
        prisma.task.update({
          where: { id },
          data: { status, priority: index * 1000 },
        })
      ),
    ]);

    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e);
  }
}
