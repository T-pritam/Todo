import { z } from "zod";

export const TASK_STATUSES = ["BACKLOG", "TODO", "IN_PROGRESS", "DONE"] as const;
export type TaskStatusValue = (typeof TASK_STATUSES)[number];

const hexColor = z
  .string()
  .regex(/^#([0-9a-fA-F]{6})$/, "Must be a 6-digit hex colour");

const timeSlot = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Must be HH:mm (24h)");

const dateKey = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be YYYY-MM-DD");

export const scheduleSchema = z
  .object({
    mode: z.enum(["dates", "repeating"]),
    dates: z.array(dateKey).optional().default([]),
    daysOfWeek: z.array(z.number().int().min(0).max(6)).optional().default([]),
    times: z.array(timeSlot).min(1, "Add at least one time slot"),
  })
  .refine(
    (s) =>
      s.mode === "dates" ? s.dates.length > 0 : s.daysOfWeek.length > 0,
    { message: "Select at least one date or weekday", path: ["mode"] }
  );

export const createTaskSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().trim().max(2000).optional().nullable(),
  status: z.enum(TASK_STATUSES).default("BACKLOG"),
  color: hexColor.default("#6366f1"),
  schedule: scheduleSchema,
});

export const updateTaskSchema = createTaskSchema.partial().extend({
  // schedule is optional on update; when present we regenerate future occurrences
  schedule: scheduleSchema.optional(),
});

export const reorderSchema = z.object({
  status: z.enum(TASK_STATUSES),
  orderedIds: z.array(z.string().cuid()),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type ScheduleInput = z.infer<typeof scheduleSchema>;
