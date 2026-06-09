import { z } from "zod";
import { parseCsv } from "@/lib/csv";
import { TASK_STATUSES } from "@/lib/validation";

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeSlot = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const parsedOccurrenceSchema = z.object({
  date: dateKey,
  time: timeSlot,
  isCompleted: z.boolean().default(false),
  completedAt: z.string().nullable().default(null),
});

export const parsedTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().nullable().optional().default(null),
  status: z.enum(TASK_STATUSES).catch("BACKLOG"),
  color: z
    .string()
    .regex(/^#([0-9a-fA-F]{6})$/)
    .catch("#6366f1"),
  priority: z.coerce.number().int().catch(0),
  occurrences: z.array(parsedOccurrenceSchema).default([]),
});

export type ParsedTask = z.infer<typeof parsedTaskSchema>;

export interface ParseResult {
  tasks: ParsedTask[];
  invalidRows: number;
}

function parseBool(v: string | undefined): boolean {
  if (!v) return false;
  return ["true", "1", "yes", "y"].includes(v.trim().toLowerCase());
}

/** Soft-validate a list of raw objects into ParsedTask[]; count invalid ones. */
function softValidate(raw: unknown[]): ParseResult {
  const tasks: ParsedTask[] = [];
  let invalidRows = 0;
  for (const item of raw) {
    const result = parsedTaskSchema.safeParse(item);
    if (result.success) {
      // de-dupe occurrences by date|time
      const seen = new Set<string>();
      result.data.occurrences = result.data.occurrences.filter((o) => {
        const k = `${o.date}|${o.time}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      tasks.push(result.data);
    } else {
      invalidRows++;
    }
  }
  return { tasks, invalidRows };
}

export function parseJsonImport(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { tasks: [], invalidRows: 0 };
  }
  if (!Array.isArray(data)) return { tasks: [], invalidRows: 0 };
  return softValidate(data);
}

export function parseCsvImport(text: string): ParseResult {
  const rows = parseCsv(text);
  if (rows.length < 2) return { tasks: [], invalidRows: 0 };

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (name: string) => header.indexOf(name);
  const col = {
    id: idx("task id"),
    title: idx("title"),
    description: idx("description"),
    status: idx("status"),
    color: idx("color"),
    priority: idx("priority"),
    date: idx("date"),
    time: idx("time"),
    isCompleted: idx("is completed"),
    completedAt: idx("completed at"),
  };

  // Group rows by Task ID (fallback to Title) to reconstruct task + occurrences.
  const groups = new Map<string, { base: Record<string, string>; occ: unknown[] }>();
  let invalidRows = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = (c: number) => (c >= 0 && c < r.length ? r[c] : "");
    const title = get(col.title).trim();
    if (!title) {
      invalidRows++;
      continue;
    }
    const key = (get(col.id).trim() || `title:${title.toLowerCase()}`) as string;

    if (!groups.has(key)) {
      groups.set(key, {
        base: {
          title,
          description: get(col.description),
          status: get(col.status).trim().toUpperCase(),
          color: get(col.color).trim(),
          priority: get(col.priority).trim(),
        },
        occ: [],
      });
    }
    const date = get(col.date).trim();
    const time = get(col.time).trim();
    if (date && time) {
      groups.get(key)!.occ.push({
        date,
        time,
        isCompleted: parseBool(get(col.isCompleted)),
        completedAt: get(col.completedAt).trim() || null,
      });
    }
  }

  const raw = Array.from(groups.values()).map((g) => ({
    ...g.base,
    description: g.base.description || null,
    occurrences: g.occ,
  }));

  const result = softValidate(raw);
  return { tasks: result.tasks, invalidRows: invalidRows + result.invalidRows };
}

export function parseImport(filename: string, mime: string, text: string): ParseResult {
  const isCsv =
    filename.toLowerCase().endsWith(".csv") ||
    mime.includes("csv") ||
    (!filename.toLowerCase().endsWith(".json") && !mime.includes("json") && text.trimStart()[0] !== "[");
  return isCsv ? parseCsvImport(text) : parseJsonImport(text);
}
