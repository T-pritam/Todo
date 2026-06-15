import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { CountUp } from "@/components/visual/CountUp";

export function StatsCard({
  label,
  value,
  suffix,
  icon,
  accent,
}: {
  label: string;
  value: string | number;
  suffix?: string;
  icon: React.ReactNode;
  accent?: string;
}) {
  return (
    <Card className="group relative overflow-hidden p-4 transition-all hover:-translate-y-0.5 hover:shadow-md">
      <div
        className={cn(
          "pointer-events-none absolute -right-6 -top-6 h-16 w-16 rounded-full opacity-10 blur-xl transition-opacity group-hover:opacity-20",
          accent ? "bg-current" : "bg-primary"
        )}
      />
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className={cn("text-muted-foreground", accent)}>{icon}</span>
      </div>
      <div className="mt-2 text-2xl font-bold">
        {typeof value === "number" ? <CountUp value={value} /> : value}
        {suffix && (
          <span className="ml-1 text-base font-normal text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
    </Card>
  );
}
