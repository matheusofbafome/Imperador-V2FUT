import type { Scope, Task } from "./index";
export type TreatmentStatus = "draft" | "skipped" | "treated";
export interface TreatmentNotes {
  observation: string;
  blockers: string;
  decision: string;
  evidence: string;
  nextStep: string;
  result: string;
}
export interface TaskTreatment extends TreatmentNotes {
  id: string;
  taskId: string;
  scope: Scope;
  date: string;
  status: TreatmentStatus;
  reviewedVersion: number;
  version: number;
  updatedAt: string;
}
export interface TreatmentQueueItem {
  task: Task;
  treatment: TaskTreatment | null;
  blockedBy: string[];
  reasons: string[];
  changedSinceReview: boolean;
}
export interface TreatmentQueue {
  scope: Scope;
  date: string;
  items: TreatmentQueueItem[];
  total: number;
  treated: number;
  remaining: number;
  skipped: number;
  coverage: number;
  resumeTaskId: string | null;
}
export type TreatmentCommand = {
  type: "treatment.save";
  scope: Scope;
  taskId: string;
  date: string;
  expectedVersion: number;
  taskVersion: number;
  status: TreatmentStatus;
  notes: TreatmentNotes;
  confirmed: boolean;
};
export type TreatmentEvent =
  "treatment.saved" | "treatment.skipped" | "treatment.finished";
