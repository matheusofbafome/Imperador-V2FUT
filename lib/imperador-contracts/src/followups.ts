// ACO-01..04 — acompanhamentos com intervalos livres, modos de recorrência e ações na checagem.
import type { Scope } from './index';

export type FollowupUnit = 'hours' | 'days' | 'weeks' | 'months';
/** fixed: série de calendário; after_contact: conta do último contato; date: data única. */
export type FollowupMode = 'fixed' | 'after_contact' | 'date';
export type FollowupCheckAction =
  | 'verified'
  | 'waiting'
  | 'remind_later'
  | 'postpone'
  | 'skip'
  | 'pause'
  | 'resolve';
/** Uma decisão sobre a checagem aberta (ou sobre o assunto), sem abrir outra tela. */
export interface FollowupCheckCommand {
  type: 'followup.check';
  scope: Scope;
  followupId: string;
  expectedVersion: number;
  action: FollowupCheckAction;
  note: string;
  /** Nova data da checagem (lembrar depois, adiar, ainda aguardando em data específica). */
  until: string | null;
  untilTime: string | null;
}
export type FollowupCheckEvent = 'followup.checked';
/** Histórico de ocorrências: data prevista originalmente x data real do desfecho. */
export interface FollowupCheckRecord {
  id: string;
  followupId: string;
  taskId: string | null;
  occurrence: number | null;
  action: FollowupCheckAction;
  scheduledDate: string | null;
  actualDate: string;
  untilDate: string | null;
  note: string;
  createdAt: string;
}
