import type { Scope, Task } from "./index";
export type TreatmentStatus = "draft" | "skipped" | "treated";
export interface TreatmentNotes {
  observation: string;
  blockers: string;
  decision: string;
  evidence: string;
  nextStep: string;
  result: string;
  /** Data (AAAA-MM-DD) para rever a decisão; vazio usa a revisão periódica. */
  reviewOn?: string;
}
/** Campos materiais da tarefa no momento da decisão; permitem distinguir mudança material de correção cosmética. */
export interface TreatmentSnapshot {
  status: string;
  dueDate: string | null;
  plannedDate: string | null;
  plannedTime: string | null;
  dependencies: string[];
  blocked: string[];
  followupId: string | null;
  followupNext: string | null;
  issue: boolean;
}
export type TreatmentNeedCode =
  | "overdue" | "due_today" | "lost_plan" | "blocked" | "study_issue" | "wait_check"
  | "wait_undefined" | "inbox" | "no_due" | "changed" | "changed_unknown" | "near_due"
  | "scheduled" | "periodic";
export interface TreatmentNeed {
  /** Há um sinal que pede decisão (independe de já ter sido tratada hoje). */
  decide: boolean;
  code: TreatmentNeedCode | null;
  /** Motivo curto de entrada, ou o contexto quando não há decisão pendente. */
  reason: string;
  nextReviewDate: string | null;
}
export interface TreatmentStudyGroup {
  key: string;
  kind: "program" | "subject";
  id: string;
  name: string;
  total: number;
  pending: number;
  overdue: number;
  oldestDueDate: string | null;
  taskIds: string[];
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
  /** Mudança material desde a última decisão (qualquer dia). */
  changedSinceReview: boolean;
  need: TreatmentNeed;
  /** Decidida hoje e sem mudança material desde então. */
  decidedToday: boolean;
  /** Precisa de decisão agora: sinal ativo e ainda não decidida hoje. */
  pending: boolean;
  lastDecisionDate: string | null;
  study: { kind: "program" | "subject"; id: string } | null;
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
  /** Total de tarefas abertas (contexto); não indica atraso. */
  totalOpen: number;
  /** Itens que precisam de decisão agora (sem dupla contagem). */
  pending: number;
  /** Abertas sem decisão pendente. */
  context: number;
  groups: TreatmentStudyGroup[];
  nearDueDays: number;
  periodicDays: number;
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
