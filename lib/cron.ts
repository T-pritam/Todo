import cron from "node-cron";
import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/brevo";
import { dailyReportEmail, tomorrowPreviewEmail } from "@/lib/email-template";
import { env } from "@/lib/env";
import { IST, todayDateOnly, tomorrowDateOnly } from "@/lib/dates";

interface ReportOcc {
  title: string;
  time: string;
  isCompleted: boolean;
}

async function gather(date: Date): Promise<ReportOcc[]> {
  const occ = await prisma.taskOccurrence.findMany({
    where: { date },
    include: { task: { select: { title: true } } },
    orderBy: { time: "asc" },
  });
  return occ.map((o) => ({
    title: o.task.title,
    time: o.time,
    isCompleted: o.isCompleted,
  }));
}

export async function runDailyReport() {
  const user = await prisma.user.findFirst();
  if (!user || !user.emailDailyReport) return;

  const today = todayDateOnly();
  const occ = await gather(today);
  const label = formatInTimeZone(new Date(), IST, "EEEE, MMMM d, yyyy");
  await sendEmail({
    to: env.EMAIL_TO,
    subject: `✅ Daily Task Report — ${label}`,
    html: dailyReportEmail(label, occ),
  });
  console.log(`[cron] Daily report sent (${occ.length} tasks).`);
}

export async function runTomorrowPreview() {
  const user = await prisma.user.findFirst();
  if (!user || !user.emailTomorrowPreview) return;

  const tomorrow = tomorrowDateOnly();
  const occ = await gather(tomorrow);
  const label = formatInTimeZone(
    new Date(Date.now() + 24 * 60 * 60 * 1000),
    IST,
    "EEEE, MMMM d, yyyy"
  );
  await sendEmail({
    to: env.EMAIL_TO,
    subject: `📋 Tomorrow's Tasks — ${label}`,
    html: tomorrowPreviewEmail(label, occ),
  });
  console.log(`[cron] Tomorrow preview sent (${occ.length} tasks).`);
}

/**
 * Register the two daily cron jobs exactly once, even across Next.js dev
 * hot-reloads (global guard).
 */
export function initCron() {
  const g = global as unknown as { __cronInitialised?: boolean };
  if (g.__cronInitialised) return;
  g.__cronInitialised = true;

  // Job 1 — Daily completion report at 21:00 IST.
  cron.schedule("0 21 * * *", () => void runDailyReport(), { timezone: IST });

  // Job 2 — Tomorrow's task preview at 22:00 IST.
  cron.schedule("0 22 * * *", () => void runTomorrowPreview(), { timezone: IST });

  console.log("[cron] Scheduled daily report (21:00) and tomorrow preview (22:00) IST.");
}
