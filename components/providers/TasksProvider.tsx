"use client";

import * as React from "react";
import { toast } from "sonner";
import type { TaskDTO } from "@/types";
import type { CreateTaskInput, TaskStatusValue } from "@/lib/validation";

interface TasksContextValue {
  tasks: TaskDTO[];
  loading: boolean;
  refresh: () => Promise<void>;
  // drawer
  drawerOpen: boolean;
  editingTask: TaskDTO | null;
  openCreate: () => void;
  openEdit: (task: TaskDTO) => void;
  closeDrawer: () => void;
  // mutations
  saveTask: (input: CreateTaskInput, id?: string) => Promise<boolean>;
  deleteTask: (id: string) => Promise<void>;
  setTasksOptimistic: (next: TaskDTO[]) => void;
  reorder: (
    taskId: string,
    status: TaskStatusValue,
    orderedIds: string[],
    rollback: TaskDTO[]
  ) => Promise<void>;
}

const TasksContext = React.createContext<TasksContextValue | null>(null);

export function useTasks() {
  const ctx = React.useContext(TasksContext);
  if (!ctx) throw new Error("useTasks must be used within TasksProvider");
  return ctx;
}

export function TasksProvider({ children }: { children: React.ReactNode }) {
  const [tasks, setTasks] = React.useState<TaskDTO[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [editingTask, setEditingTask] = React.useState<TaskDTO | null>(null);

  const refresh = React.useCallback(async () => {
    try {
      const res = await fetch("/api/tasks", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load tasks");
      const data = await res.json();
      setTasks(data.tasks as TaskDTO[]);
    } catch {
      toast.error("Could not load tasks");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const openCreate = React.useCallback(() => {
    setEditingTask(null);
    setDrawerOpen(true);
  }, []);
  const openEdit = React.useCallback((task: TaskDTO) => {
    setEditingTask(task);
    setDrawerOpen(true);
  }, []);
  const closeDrawer = React.useCallback(() => setDrawerOpen(false), []);

  const saveTask = React.useCallback(
    async (input: CreateTaskInput, id?: string) => {
      try {
        const res = await fetch(id ? `/api/tasks/${id}` : "/api/tasks", {
          method: id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          toast.error(err.error ?? "Could not save task");
          return false;
        }
        toast.success(id ? "Task updated" : "Task created");
        await refresh();
        return true;
      } catch {
        toast.error("Could not save task");
        return false;
      }
    },
    [refresh]
  );

  const deleteTask = React.useCallback(
    async (id: string) => {
      const prev = tasks;
      setTasks((t) => t.filter((x) => x.id !== id)); // optimistic
      try {
        const res = await fetch(`/api/tasks/${id}`, { method: "DELETE" });
        if (!res.ok) throw new Error();
        toast.success("Task deleted");
      } catch {
        setTasks(prev);
        toast.error("Could not delete task");
      }
    },
    [tasks]
  );

  const reorder = React.useCallback(
    async (
      taskId: string,
      status: TaskStatusValue,
      orderedIds: string[],
      rollback: TaskDTO[]
    ) => {
      try {
        const res = await fetch(`/api/tasks/${taskId}/reorder`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status, orderedIds }),
        });
        if (!res.ok) throw new Error();
      } catch {
        setTasks(rollback);
        toast.error("Could not move task — reverted");
      }
    },
    []
  );

  const value: TasksContextValue = {
    tasks,
    loading,
    refresh,
    drawerOpen,
    editingTask,
    openCreate,
    openEdit,
    closeDrawer,
    saveTask,
    deleteTask,
    setTasksOptimistic: setTasks,
    reorder,
  };

  return <TasksContext.Provider value={value}>{children}</TasksContext.Provider>;
}
