import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, serverError } from "@/lib/api-helpers";

// DELETE /api/tasks/delete-all — danger zone: remove all of the user's tasks
// (occurrences cascade via the schema relation).
export async function DELETE() {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const result = await prisma.task.deleteMany({
      where: { userId: authed.user.id },
    });

    return NextResponse.json({ deleted: result.count });
  } catch (e) {
    return serverError(e);
  }
}
