import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, serverError } from "@/lib/api-helpers";
import { parseImport } from "@/lib/import-parse";

export const dynamic = "force-dynamic";

// POST /api/tasks/import/preview — multipart/form-data with a `file` field.
export async function POST(request: Request) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    const text = await file.text();
    const { tasks, invalidRows } = parseImport(file.name, file.type, text);

    // Determine which titles already exist (case-insensitive).
    const existing = await prisma.task.findMany({
      where: { userId: authed.user.id },
      select: { title: true },
    });
    const existingLower = new Set(existing.map((t) => t.title.toLowerCase()));
    const duplicates = Array.from(
      new Set(
        tasks
          .filter((t) => existingLower.has(t.title.toLowerCase()))
          .map((t) => t.title)
      )
    );

    return NextResponse.json({
      tasks: tasks.map((t) => ({
        title: t.title,
        description: t.description ?? null,
        status: t.status,
        color: t.color,
        priority: t.priority,
        occurrences: t.occurrences,
      })),
      invalidRows,
      duplicates,
    });
  } catch (e) {
    return serverError(e);
  }
}
