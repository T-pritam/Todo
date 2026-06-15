"use client";

import * as React from "react";
import { Plus, LayoutGrid, Archive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { KanbanBoard } from "@/components/kanban/KanbanBoard";
import { PastTasks } from "@/components/tasks/PastTasks";
import { useTasks } from "@/components/providers/TasksProvider";

type View = "current" | "past";

export default function BoardPage() {
  const { loading, tasks, openCreate } = useTasks();
  const [view, setView] = React.useState<View>("current");

  const doneCount = tasks.filter((t) => t.status === "DONE").length;
  const activeCount = tasks.length - doneCount;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Board</h1>
          <p className="text-sm text-muted-foreground">
            {view === "current"
              ? `${activeCount} active task${activeCount === 1 ? "" : "s"}`
              : `${doneCount} completed task${doneCount === 1 ? "" : "s"}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Tabs value={view} onValueChange={(v) => setView(v as View)}>
            <TabsList>
              <TabsTrigger value="current" className="gap-1.5">
                <LayoutGrid className="h-4 w-4" /> Current
              </TabsTrigger>
              <TabsTrigger value="past" className="gap-1.5">
                <Archive className="h-4 w-4" /> Past
                {doneCount > 0 && (
                  <span className="ml-1 rounded-full bg-muted-foreground/15 px-1.5 text-[11px] leading-5">
                    {doneCount}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <Button onClick={openCreate} className="hidden gap-2 md:inline-flex">
            <Plus className="h-4 w-4" /> Add Task
          </Button>
        </div>
      </div>

      {loading ? (
        <BoardSkeleton />
      ) : (
        <div key={view} className="animate-fade-in">
          {view === "current" ? (
            <KanbanBoard onViewPast={() => setView("past")} />
          ) : (
            <PastTasks />
          )}
        </div>
      )}
    </div>
  );
}

function BoardSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ))}
    </div>
  );
}
