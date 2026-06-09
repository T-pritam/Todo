import { unstable_cache } from "next/cache";
import { addDays, subDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import {
  todayDateOnly,
  formatDateKey,
  weekdayLabel,
  humanDate,
  startOfWeekUTC,
} from "@/lib/dates";
import type { TaskStatusValue } from "@/lib/validation";

export interface AnalyticsData {
  stats: {
    totalTasks: number;
    completionRate: number; // 0-100
    currentStreak: number;
    overdue: number;
  };
  weekly: { week: string; completed: number; total: number }[];
  heatmap: { date: string; completed: number; total: number; pct: number }[];
  statusBreakdown: { status: TaskStatusValue; label: string; count: number }[];
  trend: { date: string; scheduled: number; completed: number }[];
  productiveDays: { day: string; rate: number }[];
  recent: { id: string; title: string; color: string; completedAt: string }[];
}

const STATUS_LABELS: Record<TaskStatusValue, string> = {
  BACKLOG: "Backlog",
  TODO: "To Do",
  IN_PROGRESS: "In Progress",
  DONE: "Done",
};

async function compute(userId: string): Promise<AnalyticsData> {
  const today = todayDateOnly();
  const windowStart = subDays(today, 89); // 90-day window inclusive

  const [
    totalTasks,
    statusGroups,
    totalOcc,
    completedOcc,
    overdue,
    windowOcc,
    recentRaw,
  ] = await Promise.all([
    prisma.task.count({ where: { userId } }),
    prisma.task.groupBy({
      by: ["status"],
      where: { userId },
      _count: { _all: true },
    }),
    prisma.taskOccurrence.count({ where: { task: { userId } } }),
    prisma.taskOccurrence.count({
      where: { task: { userId }, isCompleted: true },
    }),
    prisma.taskOccurrence.count({
      where: { task: { userId }, isCompleted: false, date: { lt: today } },
    }),
    prisma.taskOccurrence.findMany({
      where: { task: { userId }, date: { gte: windowStart } },
      select: { date: true, isCompleted: true },
    }),
    prisma.taskOccurrence.findMany({
      where: { task: { userId }, isCompleted: true, completedAt: { not: null } },
      orderBy: { completedAt: "desc" },
      take: 20,
      select: {
        id: true,
        completedAt: true,
        task: { select: { title: true, color: true } },
      },
    }),
  ]);

  // ---- per-day aggregation over the 90-day window ----
  const byDay = new Map<string, { total: number; completed: number }>();
  for (const o of windowOcc) {
    const key = formatDateKey(o.date);
    const d = byDay.get(key) ?? { total: 0, completed: 0 };
    d.total += 1;
    if (o.isCompleted) d.completed += 1;
    byDay.set(key, d);
  }

  // ---- heatmap (last 90 days, every day present) ----
  const heatmap: AnalyticsData["heatmap"] = [];
  for (let i = 0; i < 90; i++) {
    const day = addDays(windowStart, i);
    const key = formatDateKey(day);
    const d = byDay.get(key) ?? { total: 0, completed: 0 };
    heatmap.push({
      date: key,
      completed: d.completed,
      total: d.total,
      pct: d.total > 0 ? Math.round((d.completed / d.total) * 100) : 0,
    });
  }

  // ---- trend (last 30 days) ----
  const trend = heatmap.slice(-30).map((h) => ({
    date: h.date,
    scheduled: h.total,
    completed: h.completed,
  }));

  // ---- weekly (last 4 weeks, Monday-based) ----
  const weekMap = new Map<string, { completed: number; total: number }>();
  for (let i = 0; i < 4; i++) {
    const ws = startOfWeekUTC(subDays(today, i * 7));
    weekMap.set(formatDateKey(ws), { completed: 0, total: 0 });
  }
  for (const o of windowOcc) {
    const ws = startOfWeekUTC(o.date);
    const key = formatDateKey(ws);
    const bucket = weekMap.get(key);
    if (bucket) {
      bucket.total += 1;
      if (o.isCompleted) bucket.completed += 1;
    }
  }
  const weekly = Array.from(weekMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, v]) => ({
      week: `Week of ${humanDate(new Date(key + "T00:00:00Z"))}`,
      completed: v.completed,
      total: v.total,
    }));

  // ---- productive days of week (avg completion rate per weekday) ----
  const dowAgg = Array.from({ length: 7 }, () => ({ total: 0, completed: 0 }));
  for (const o of windowOcc) {
    const dow = o.date.getUTCDay();
    dowAgg[dow].total += 1;
    if (o.isCompleted) dowAgg[dow].completed += 1;
  }
  const productiveDays = dowAgg
    .map((a, dow) => ({
      day: weekdayLabel(dow),
      rate: a.total > 0 ? Math.round((a.completed / a.total) * 100) : 0,
    }))
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 5);

  // ---- current streak (consecutive days up to today with >=1 completion) ----
  const completedDays = new Set(
    [...byDay.entries()].filter(([, v]) => v.completed > 0).map(([k]) => k)
  );
  let streak = 0;
  let cursor = today;
  // allow the streak to start today or yesterday
  if (!completedDays.has(formatDateKey(today))) {
    cursor = subDays(today, 1);
  }
  while (completedDays.has(formatDateKey(cursor))) {
    streak += 1;
    cursor = subDays(cursor, 1);
  }

  // ---- status breakdown ----
  const statusCounts = new Map<TaskStatusValue, number>();
  for (const g of statusGroups) {
    statusCounts.set(g.status as TaskStatusValue, g._count._all);
  }
  const statusBreakdown = (
    ["BACKLOG", "TODO", "IN_PROGRESS", "DONE"] as TaskStatusValue[]
  ).map((s) => ({
    status: s,
    label: STATUS_LABELS[s],
    count: statusCounts.get(s) ?? 0,
  }));

  return {
    stats: {
      totalTasks,
      completionRate:
        totalOcc > 0 ? Math.round((completedOcc / totalOcc) * 100) : 0,
      currentStreak: streak,
      overdue,
    },
    weekly,
    heatmap,
    statusBreakdown,
    trend,
    productiveDays,
    recent: recentRaw.map((r) => ({
      id: r.id,
      title: r.task.title,
      color: r.task.color,
      completedAt: r.completedAt!.toISOString(),
    })),
  };
}

export function getAnalytics(userId: string): Promise<AnalyticsData> {
  // Cache per user for 5 minutes (spec). Tag allows manual invalidation later.
  return unstable_cache(() => compute(userId), ["analytics", userId], {
    revalidate: 300,
    tags: [`analytics:${userId}`],
  })();
}
