import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";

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
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className={cn("text-muted-foreground", accent)}>{icon}</span>
      </div>
      <div className="mt-2 text-2xl font-bold">
        {value}
        {suffix && (
          <span className="ml-1 text-base font-normal text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
    </Card>
  );
}
