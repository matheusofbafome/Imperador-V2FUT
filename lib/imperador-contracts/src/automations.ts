import type { Scope } from "./index";
export type AutomationTrigger =
  "task_overdue" | "task_waiting" | "finance_due" | "study_review";
export type AutomationAction =
  "notice" | "suggest_checkin" | "suggest_replan" | "suggest_study";
export interface AutomationDefinition {
  name: string;
  description: string;
  trigger: AutomationTrigger;
  action: AutomationAction;
  delayDays: number;
  minimumPriority: "any" | "high";
  dailyLimit: number;
}
export interface AutomationRule extends AutomationDefinition {
  id: string;
  scope: Scope;
  enabled: boolean;
  version: number;
  activatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface AutomationCandidate {
  sourceId: string;
  sourceType: "task" | "finance_obligation" | "study_review";
  sourceKey: string;
  title: string;
  reason: string;
  date: string;
  changedAt: string;
  link: string;
}
export interface AutomationPreview {
  rule: AutomationRule;
  candidates: AutomationCandidate[];
  total: number;
  fingerprint: string;
  date: string;
  alreadyRun: number;
  remainingLimit: number;
}
export interface AutomationRun {
  id: string;
  ruleId: string;
  sourceId: string;
  noticeId: string;
  mode: "scheduled" | "confirmed";
  occurredAt: string;
}
export type AutomationCommand =
  | {
      type: "automation.save";
      scope: Scope;
      id: string | null;
      expectedVersion: number;
      definition: AutomationDefinition;
    }
  | {
      type: "automation.setEnabled";
      scope: Scope;
      id: string;
      expectedVersion: number;
      enabled: boolean;
      confirmed: boolean;
    }
  | {
      type: "automation.run";
      scope: Scope;
      id: string;
      expectedVersion: number;
      fingerprint: string;
      confirmed: boolean;
    };
export type AutomationEvent =
  | "automation.saved"
  | "automation.enabled"
  | "automation.paused"
  | "automation.ran";
