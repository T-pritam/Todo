"use client";

import * as React from "react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { ListChecks, Percent, Flame, AlertTriangle } from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatsCard } from "@/components/analytics/StatsCard";
import { MotionPage, MotionItem } from "@/components/visual/MotionPage";
import { CompletionHeatmap } from "@/components/analytics/CompletionHeatmap";
import {
  WeeklyBar,
  StatusDonut,
  TrendLine,
  ProductiveDaysBar,
} from "@/components/analytics/Charts";
import type { AnalyticsData } from "@/lib/analytics";

export default function AnalyticsPage() {
  const [data, setData] = React.useState<AnalyticsData | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    fetch("/api/analytics", { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then(setData)
      .catch(() => toast.error("Could not load analytics"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <AnalyticsSkeleton />;
  if (!data) return null;

  return (
    <MotionPage className="space-y-6">
      <MotionItem>
        <h1 className="text-2xl font-bold tracking-tight">Analytics</h1>
        <p className="text-sm text-muted-foreground">
          Your productivity at a glance
        </p>
      </MotionItem>

      {/* stat cards */}
      <MotionItem className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatsCard
          label="Total Tasks"
          value={data.stats.totalTasks}
          icon={<ListChecks className="h-5 w-5" />}
        />
        <StatsCard
          label="Completion Rate"
          value={data.stats.completionRate}
          suffix="%"
          accent="text-emerald-500"
          icon={<Percent className="h-5 w-5" />}
        />
        <StatsCard
          label="Current Streak"
          value={data.stats.currentStreak}
          suffix="days"
          accent="text-amber-500"
          icon={<Flame className="h-5 w-5" />}
        />
        <StatsCard
          label="Overdue"
          value={data.stats.overdue}
          accent="text-destructive"
          icon={<AlertTriangle className="h-5 w-5" />}
        />
      </MotionItem>

      <MotionItem className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Weekly Completion</CardTitle>
            </CardHeader>
            <CardContent>
              <WeeklyBar data={data.weekly} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Completion Trend (30 days)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <TrendLine data={data.trend} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Activity (last 90 days)</CardTitle>
            </CardHeader>
            <CardContent>
              <CompletionHeatmap cells={data.heatmap} />
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Status Breakdown</CardTitle>
              </CardHeader>
              <CardContent>
                <StatusDonut data={data.statusBreakdown} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Most Productive Days
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ProductiveDaysBar data={data.productiveDays} />
              </CardContent>
            </Card>
          </div>
        </div>

        {/* recent activity */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="text-base">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent>
            {data.recent.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No completed tasks yet.
              </p>
            ) : (
              <ul className="space-y-3">
                {data.recent.map((r) => (
                  <li key={r.id} className="flex items-center gap-3">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: r.color }}
                    />
                    <span className="flex-1 truncate text-sm">{r.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(r.completedAt), {
                        addSuffix: true,
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </MotionItem>
    </MotionPage>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-8 w-40" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-64 rounded-xl lg:col-span-2" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  );
}
