import type { DayCapacity, FinanceObligation, Scope } from "./index";

export type GoalMetric =
  | "tasks"
  | "focus_minutes"
  | "study_minutes"
  | "study_confirmed_minutes"
  | "milestones";
export interface GoalDefinition {
  name: string;
  metric: GoalMetric;
  from: string;
  to: string;
  target: number;
  projectId: string | null;
  subjectId: string | null;
}
export interface GoalEvidence {
  kind: "task" | "focus" | "study" | "milestone" | "replan";
  id: string;
  label: string;
  date: string;
  value: number;
  href: string;
}
export interface ReviewMeasure {
  status: "available" | "unavailable";
  value: number | null;
  unit: "count" | "minutes";
  reason: string;
  evidence: GoalEvidence[];
}
export interface Goal extends GoalDefinition {
  id: string;
  scope: Scope;
  version: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface GoalProgress {
  goal: Goal;
  progress: ReviewMeasure;
}
export interface WeeklyReview {
  scope: Scope;
  from: string;
  to: string;
  today: string;
  timeZone: string;
  planned: ReviewMeasure;
  completed: ReviewMeasure;
  postponed: ReviewMeasure;
  focus: ReviewMeasure;
  study: ReviewMeasure;
  studyConfirmed: ReviewMeasure;
  milestones: ReviewMeasure;
  pending: {
    id: string;
    title: string;
    waiting: boolean;
    blocked: boolean;
    overdue: boolean;
  }[];
  projects: {
    id: string;
    name: string;
    lifecycle: string;
    pending: number;
    completed: number;
  }[];
  capacity: DayCapacity[];
  policyConfigured: boolean;
  obligations: FinanceObligation[];
  excluded: { activeFocus: number; unfinishedStudy: number };
  notes: string[];
  nextPeriod: { from: string; to: string };
}
export type GoalCommand =
  | {
      type: "goal.save";
      scope: Scope;
      id: string | null;
      expectedVersion: number;
      definition: GoalDefinition;
    }
  | {
      type: "goal.archive";
      scope: Scope;
      id: string;
      expectedVersion: number;
      archived: boolean;
    };
export type GoalEvent = "goal.saved" | "goal.archived" | "goal.restored";
