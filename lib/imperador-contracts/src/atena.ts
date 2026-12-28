// Item 5 — Atena generativa (provedor único OpenAI, teto mensal). Sugestões nunca viram fatos sozinhas:
// propostas exigem confirmação humana explícita e são gravadas pelo executor com source 'atena'.
import type { Scope } from './index';

export type AtenaMode = 'generative' | 'local';
export type AtenaProposalKind = 'task.create' | 'followup.create' | 'dayPlan.replan';
export type AtenaProposalStatus = 'pending' | 'accepted' | 'dismissed';
export interface AtenaProposal {
  id: string;
  kind: AtenaProposalKind;
  summary: string;
  details: Array<{ label: string; value: string }>;
  status: AtenaProposalStatus;
  /** Operation identifier of the confirmed command (receipt), once accepted. */
  operationId: string;
  decidedAt: string | null;
}
export interface AtenaMessage {
  id: string;
  scope: Scope;
  text: string;
  status: 'pending' | 'answered' | 'failed';
  reply: string | null;
  mode: AtenaMode | null;
  /** Why the local mode answered (cap reached, not configured, provider failure). */
  notice: string | null;
  costMicroUsd: number;
  createdAt: string;
  proposals: AtenaProposal[];
}
export interface AtenaConversation {
  scope: Scope;
  messages: AtenaMessage[];
  /** Cursor for older messages (seq), or null. */
  before: number | null;
}
export interface AtenaSettings {
  enabled: boolean;
  model: string;
  /** Monthly cap in micro-USD (1 USD = 1_000_000); at most US$ 20. */
  monthlyCapMicroUsd: number;
  /** Prices per million tokens, in micro-USD, as published by the provider. Null blocks generative calls. */
  inputPriceMicroUsd: number | null;
  outputPriceMicroUsd: number | null;
  version: number;
}
export interface AtenaUsage {
  month: string;
  spentMicroUsd: number;
  reservedMicroUsd: number;
  capMicroUsd: number;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  generative: { available: boolean; reason: string | null };
}
/** Structured summary actually sent to the provider (transparency: the UI can show it). */
export interface AtenaContext {
  scope: Scope;
  today: string;
  projects: Array<{ id: string; name: string }>;
  /** Total de tarefas abertas do âmbito; `tasks` é apenas uma amostra limitada. */
  openTotal?: number;
  tasks: Array<{ id: string; title: string; status: string; priority: string; dueDate: string | null; project: string | null }>;
  followups: { active: number; dueToday: number };
  day: { state: string; remainingMinutes: number | null; priorities: string[] };
  /** Personal scope only; counts, never the habit names. */
  routine: { plannedToday: number; doneToday: number } | null;
  excluded: string[];
}
