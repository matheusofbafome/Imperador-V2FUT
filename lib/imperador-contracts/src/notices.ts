// G1 — Avisos persistidos gerados no servidor (navegador fechado). Sem envio externo nesta etapa.
import type { Scope } from "./index";

export type NoticeKind =
  | "automation"
  | "treatment_pending"
  | "task_blocked"
  | "source_changed"
  | "followup_due"
  | "event_due"
  | "study_due"
  | "calendar_conflict"
  | "task_due"
  | "milestone_due"
  | "finance_due"
  | "routine_today"
  | "review_due"
  | "document_due";
export type NoticeStatus = "active" | "dismissed" | "resolved";
export interface NoticeContext {
  priority: "high" | "normal";
  reasons: string[];
  actions: Array<{ label: string; href: string }>;
  restAllowed: boolean;
}
export interface Notice {
  id: string;
  scope: Scope;
  kind: NoticeKind;
  /** Gatilho único (ex.: task_due:<id>:<data>); o mesmo gatilho nunca gera dois avisos. */
  triggerKey: string;
  title: string;
  body: string;
  sourceType:
    | "task"
    | "milestone"
    | "finance_obligation"
    | "routine"
    | "study_review"
    | "knowledge_reference"
    | "followup"
    | "calendar_event"
    | "study_block"
    | "calendar_conflict";
  /** Origem quando o aviso é de um único registro; null nos avisos agregados do dia. */
  sourceId: string | null;
  /** Rota da interface que abre a origem. */
  link: string;
  /** Dia civil do gatilho (prazo, vencimento ou dia da rotina). */
  occurrenceDate: string;
  status: NoticeStatus;
  snoozedUntil: string | null;
  version: number;
  generatedAt: string;
  updatedAt: string;
  /** Prioridade calculada na leitura; não significa execução nem entrega externa. */
  priority?: "high" | "normal";
  reasons?: string[];
  actions?: NoticeContext["actions"];
  resolvedAt?: string | null;
}
/** Janela de silêncio (hh:mm, pode atravessar a meia-noite) e tipos silenciados, por âmbito. */
export interface NoticeSettings {
  quietStart: string | null;
  quietEnd: string | null;
  mutedKinds: NoticeKind[];
  deliveryMode?: "individual" | "daily_digest";
  digestTime?: string;
}
export interface StoredNoticeSettings {
  settings: NoticeSettings;
  version: number;
  updatedAt: string | null;
}
export interface NoticeList {
  scope: Scope;
  items: Notice[];
  /** Ativos visíveis agora (sem adiamento vigente e de tipo não silenciado). */
  activeCount: number;
  snoozedCount: number;
  settings: StoredNoticeSettings;
  /** Última execução do agendador no servidor; null se ainda não rodou neste banco. */
  lastRunAt: string | null;
  timezone: string;
  serverNow: string;
  nextMorning: string;
  quietNow: boolean;
  total?: number;
  nextOffset?: number | null;
  resolvedCount?: number;
  summary?: {
    available: boolean;
    high: number;
    normal: number;
    byKind: Array<{ kind: NoticeKind; count: number }>;
  };
}
export interface NoticeRunResult {
  ranAt: string;
  created: number;
  skipped: Array<{ scope: Scope; reason: "quiet_window" }>;
}
export type NoticeCommand =
  | {
      type: "notice.snooze";
      scope: Scope;
      id: string;
      expectedVersion: number;
      until: string;
    }
  | {
      type: "notice.dismiss";
      scope: Scope;
      id: string;
      expectedVersion: number;
    }
  | {
      type: "noticeSettings.save";
      scope: Scope;
      expectedVersion: number;
      quietStart: string | null;
      quietEnd: string | null;
      mutedKinds: NoticeKind[];
      deliveryMode?: "individual" | "daily_digest";
      digestTime?: string;
    };
export type NoticeEvent =
  "notice.snoozed" | "notice.dismissed" | "noticeSettings.saved";
