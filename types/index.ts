import type { TaskStatusValue } from "@/lib/validation";

export type { TaskStatusValue };

export interface OccurrenceDTO {
  id: string;
  date: string; // "YYYY-MM-DD"
  time: string; // "HH:mm"
  isCompleted: boolean;
  completedAt: string | null;
}

export interface TaskDTO {
  id: string;
  title: string;
  description: string | null;
  status: TaskStatusValue;
  priority: number;
  color: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  occurrences: OccurrenceDTO[];
}

export interface TodayOccurrenceDTO {
  id: string;
  time: string;
  isCompleted: boolean;
  completedAt: string | null;
  task: {
    id: string;
    title: string;
    color: string;
    status: TaskStatusValue;
  };
}

export const STATUS_LABELS: Record<TaskStatusValue, string> = {
  BACKLOG: "Backlog",
  TODO: "To Do",
  IN_PROGRESS: "In Progress",
  DONE: "Done",
};

export const STATUS_ORDER: TaskStatusValue[] = [
  "BACKLOG",
  "TODO",
  "IN_PROGRESS",
  "DONE",
];
