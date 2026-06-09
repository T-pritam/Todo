import { formatInTimeZone, toZonedTime } from "date-fns-tz";
import { addDays } from "date-fns";

export const IST = "Asia/Kolkata";

/** "YYYY-MM-DD" for a given instant in IST (defaults to now). */
export function istDateKey(date: Date = new Date()): string {
  return formatInTimeZone(date, IST, "yyyy-MM-dd");
}

/** IST calendar components for an instant. */
export function istParts(date: Date = new Date()) {
  const y = Number(formatInTimeZone(date, IST, "yyyy"));
  const m = Number(formatInTimeZone(date, IST, "MM"));
  const d = Number(formatInTimeZone(date, IST, "dd"));
  const dow = Number(formatInTimeZone(date, IST, "i")) % 7; // 1..7 (Mon..Sun) -> 0..6 with Sun=0
  return { year: y, month: m, day: d, dayOfWeek: dow };
}

/**
 * A calendar date stored as UTC-midnight, matching Postgres `@db.Date`.
 * We persist the IST calendar day as UTC midnight so equality queries are exact.
 */
export function dateOnlyUTC(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
}

/** Parse a "YYYY-MM-DD" string into a UTC-midnight Date. */
export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return dateOnlyUTC(y, m, d);
}

/** Format a stored (UTC-midnight) date back to "YYYY-MM-DD". */
export function formatDateKey(date: Date): string {
  return formatInTimeZone(date, "UTC", "yyyy-MM-dd");
}

/** Today's calendar date (IST) as a UTC-midnight Date. */
export function todayDateOnly(): Date {
  const p = istParts();
  return dateOnlyUTC(p.year, p.month, p.day);
}

/** Tomorrow's calendar date (IST) as a UTC-midnight Date. */
export function tomorrowDateOnly(): Date {
  return addDays(todayDateOnly(), 1);
}

/**
 * The next calendar date (>= today, IST) that falls on the given weekday
 * (0=Sun..6=Sat), as a UTC-midnight Date.
 */
export function nextDateForWeekday(targetDow: number): Date {
  const today = todayDateOnly();
  const todayDow = today.getUTCDay();
  const delta = (targetDow - todayDow + 7) % 7;
  return addDays(today, delta);
}

/** day-of-week (0=Sun..6=Sat) for a stored UTC-midnight date. */
export function weekdayOf(date: Date): number {
  return date.getUTCDay();
}

/** Monday-start week beginning for a UTC-midnight date, in UTC. */
export function startOfWeekUTC(date: Date): Date {
  const dow = date.getUTCDay(); // 0=Sun..6=Sat
  const sinceMonday = (dow + 6) % 7;
  return dateOnlyUTC(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate() - sinceMonday
  );
}

/** Convert an instant to a Date in IST wall-clock (for charts/grouping). */
export function toIST(date: Date): Date {
  return toZonedTime(date, IST);
}

/** Human label e.g. "Mon, Jun 2". */
export function humanDate(date: Date, tz = "UTC"): string {
  return formatInTimeZone(date, tz, "EEE, MMM d");
}

const DOW_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function weekdayLabel(dow: number): string {
  return DOW_LABELS[dow] ?? "";
}
