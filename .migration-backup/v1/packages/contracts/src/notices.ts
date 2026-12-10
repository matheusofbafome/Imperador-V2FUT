// G1 — Avisos persistidos gerados no servidor (navegador fechado). Sem envio externo nesta etapa.
import type { Scope } from './index';

export type NoticeKind =
  | 'task_due'
  | 'milestone_due'
  | 'finance_due'
  | 'routine_today'
  | 'review_due'
  | 'document_due';
export type NoticeStatus = 'active' | 'dismissed';
export interface Notice {
  id: string;
  scope: Scope;
  kind: NoticeKind;
  /** Gatilho único (ex.: task_due:<id>:<data>); o mesmo gatilho nunca gera dois avisos. */
  triggerKey: string;
  title: string;
  body: string;
  sourceType: 'task' | 'milestone' | 'finance_obligation' | 'routine' | 'study_review' | 'knowledge_reference';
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
}
/** Janela de silêncio (hh:mm, pode atravessar a meia-noite) e tipos silenciados, por âmbito. */
export interface NoticeSettings {
  quietStart: string | null;
  quietEnd: string | null;
  mutedKinds: NoticeKind[];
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
}
export interface NoticeRunResult {
  ranAt: string;
  created: number;
  skipped: Array<{ scope: Scope; reason: 'quiet_window' }>;
}
export type NoticeCommand =
  | { type: 'notice.snooze'; scope: Scope; id: string; expectedVersion: number; until: string }
  | { type: 'notice.dismiss'; scope: Scope; id: string; expectedVersion: number }
  | {
      type: 'noticeSettings.save';
      scope: Scope;
      expectedVersion: number;
      quietStart: string | null;
      quietEnd: string | null;
      mutedKinds: NoticeKind[];
    };
export type NoticeEvent = 'notice.snoozed' | 'notice.dismissed' | 'noticeSettings.saved';
