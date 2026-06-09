"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const PRESETS = [
  "#6366f1", // indigo
  "#ef4444", // red
  "#f59e0b", // amber
  "#10b981", // emerald
  "#3b82f6", // blue
  "#ec4899", // pink
  "#8b5cf6", // violet
  "#64748b", // slate
];

export function ColourPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <div className="space-y-3">
      <Label>Colour</Label>
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Select ${c}`}
            onClick={() => onChange(c)}
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform hover:scale-110",
              value.toLowerCase() === c.toLowerCase()
                ? "border-foreground"
                : "border-transparent"
            )}
            style={{ backgroundColor: c }}
          >
            {value.toLowerCase() === c.toLowerCase() && (
              <Check className="h-4 w-4 text-white" />
            )}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <span
          className="h-8 w-8 shrink-0 rounded-md border"
          style={{ backgroundColor: value }}
        />
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="#6366f1"
          className="font-mono"
          maxLength={7}
        />
      </div>
    </div>
  );
}
