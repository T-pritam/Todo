import { LayoutGrid, Sun, BarChart3, Settings } from "lucide-react";

export const NAV_ITEMS = [
  { href: "/board", label: "Board", icon: LayoutGrid },
  { href: "/today", label: "Today", icon: Sun },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;
