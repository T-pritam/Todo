"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { useTasks } from "@/components/providers/TasksProvider";

export function BottomNav() {
  const pathname = usePathname();
  const { openCreate } = useTasks();

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 backdrop-blur md:hidden">
      <div className="mx-auto grid max-w-md grid-cols-5">
        {NAV_ITEMS.slice(0, 2).map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} />
        ))}

        <button
          onClick={openCreate}
          aria-label="Add task"
          className="flex flex-col items-center justify-center py-2"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg">
            <Plus className="h-6 w-6" />
          </span>
        </button>

        {NAV_ITEMS.slice(2).map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} />
        ))}
      </div>
    </nav>
  );
}

function NavLink({
  item,
  pathname,
}: {
  item: (typeof NAV_ITEMS)[number];
  pathname: string;
}) {
  const active = pathname === item.href || pathname.startsWith(item.href + "/");
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      className={cn(
        "relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 py-2 text-[11px] transition-colors",
        active ? "text-primary" : "text-muted-foreground"
      )}
    >
      <span className="relative">
        {active && (
          <motion.span
            layoutId="bottomnav-active"
            className="absolute -inset-x-3 -inset-y-1 rounded-full bg-primary/10"
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
          />
        )}
        <Icon className="relative h-5 w-5" />
      </span>
      {item.label}
    </Link>
  );
}
