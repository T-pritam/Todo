import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, serverError } from "@/lib/api-helpers";
import { serializeTask } from "@/lib/serialize";
import { toCsv } from "@/lib/csv";
import { istDateKey } from "@/lib/dates";

export const dynamic = "force-dynamic";

// GET /api/tasks/export?format=json|csv
export async function GET(request: Request) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const format = new URL(request.url).searchParams.get("format") ?? "json";
    const tasks = await prisma.task.findMany({
      where: { userId: authed.user.id },
      include: { occurrences: true },
      orderBy: [{ status: "asc" }, { priority: "asc" }],
    });
    const serialized = tasks.map(serializeTask);
    const stamp = istDateKey();

    if (format === "csv") {
      const headers = [
        "Task ID",
        "Title",
        "Description",
        "Status",
        "Color",
        "Priority",
        "Date",
        "Time",
        "Is Completed",
        "Completed At",
        "Created At",
      ];
      const rows: (string | number | boolean | null)[][] = [];
      for (const t of serialized) {
        if (t.occurrences.length === 0) {
          rows.push([
            t.id,
            t.title,
            t.description ?? "",
            t.status,
            t.color,
            t.priority,
            "",
            "",
            "",
            "",
            t.createdAt,
          ]);
        } else {
          for (const o of t.occurrences) {
            rows.push([
              t.id,
              t.title,
              t.description ?? "",
              t.status,
              t.color,
              t.priority,
              o.date,
              o.time,
              o.isCompleted,
              o.completedAt ?? "",
              t.createdAt,
            ]);
          }
        }
      }
      const csv = toCsv(headers, rows);
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="tasks-${stamp}.csv"`,
        },
      });
    }

    // JSON
    const json = serialized.map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      status: t.status,
      priority: t.priority,
      color: t.color,
      createdAt: t.createdAt,
      occurrences: t.occurrences.map((o) => ({
        date: o.date,
        time: o.time,
        isCompleted: o.isCompleted,
        completedAt: o.completedAt,
      })),
    }));

    return new NextResponse(JSON.stringify(json, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="tasks-${stamp}.json"`,
      },
    });
  } catch (e) {
    return serverError(e);
  }
}
