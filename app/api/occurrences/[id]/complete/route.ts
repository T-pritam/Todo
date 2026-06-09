import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, serverError } from "@/lib/api-helpers";
import { maybePromoteToDone } from "@/lib/task-status";

export async function PATCH(
  _req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const occ = await prisma.taskOccurrence.findFirst({
      where: { id: params.id, task: { userId: authed.user.id } },
    });
    if (!occ) return NextResponse.json({ error: "Not found" }, { status: 404 });

    await prisma.taskOccurrence.update({
      where: { id: params.id },
      data: { isCompleted: true, completedAt: new Date() },
    });

    await maybePromoteToDone(occ.taskId);

    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e);
  }
}
