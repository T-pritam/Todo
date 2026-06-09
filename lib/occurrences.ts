import { prisma } from "@/lib/prisma";
import type { ScheduleInput } from "@/lib/validation";
import {
  parseDateKey,
  nextDateForWeekday,
  formatDateKey,
  todayDateOnly,
} from "@/lib/dates";

export interface OccurrenceSlot {
  date: Date; // UTC-midnight calendar date
  time: string; // "HH:mm"
}

/**
 * Expand a schedule into concrete (date × time) occurrence slots.
 * - "dates": each selected calendar date crossed with each time.
 * - "repeating": the next upcoming date for each selected weekday crossed with
 *   each time (e.g. Mon/Wed/Fri × 09:00/14:00 -> 6 slots).
 */
export function buildOccurrences(schedule: ScheduleInput): OccurrenceSlot[] {
  const dates: Date[] =
    schedule.mode === "dates"
      ? schedule.dates.map(parseDateKey)
      : schedule.daysOfWeek.map(nextDateForWeekday);

  const seen = new Set<string>();
  const slots: OccurrenceSlot[] = [];
  for (const date of dates) {
    for (const time of schedule.times) {
      const key = `${formatDateKey(date)}|${time}`;
      if (seen.has(key)) continue;
      seen.add(key);
      slots.push({ date, time });
    }
  }
  return slots;
}

/** Create all occurrences for a freshly-created task. */
export async function createOccurrences(taskId: string, schedule: ScheduleInput) {
  const slots = buildOccurrences(schedule);
  if (slots.length === 0) return;
  await prisma.taskOccurrence.createMany({
    data: slots.map((s) => ({ taskId, date: s.date, time: s.time })),
    skipDuplicates: true,
  });
}

/**
 * Regenerate occurrences after a schedule edit. Deletes only future,
 * not-yet-completed occurrences; past and completed occurrences are preserved.
 * Then inserts the new schedule's slots, skipping any that already exist.
 */
export async function regenerateOccurrences(
  taskId: string,
  schedule: ScheduleInput
) {
  const today = todayDateOnly();
  await prisma.$transaction(async (tx) => {
    await tx.taskOccurrence.deleteMany({
      where: { taskId, isCompleted: false, date: { gte: today } },
    });
    const slots = buildOccurrences(schedule);
    if (slots.length > 0) {
      await tx.taskOccurrence.createMany({
        data: slots.map((s) => ({ taskId, date: s.date, time: s.time })),
        skipDuplicates: true,
      });
    }
  });
}
