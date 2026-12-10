// CAL-02/04/05 — compromissos independentes, conflitos, importação ICS e planejamento adaptativo.
import type { Scope } from './index';

export type CalendarNature = 'fixed' | 'flexible';
export type CalendarRecurrence = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type CalendarExternalSource = 'ics' | 'google' | 'outlook';
export type CalendarExternalState = 'imported' | 'changed_upstream' | 'removed_upstream';
export interface CalendarEventInput {
  title: string;
  description: string;
  location: string;
  allDay: boolean;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  nature: CalendarNature;
  recurrence: CalendarRecurrence;
  recurrenceUntil: string | null;
  alertMinutes: number | null;
}
export interface CalendarEvent extends CalendarEventInput {
  id: string;
  scope: Scope;
  timezone: string;
  externalSource: CalendarExternalSource | null;
  externalId: string | null;
  externalCalendar: string | null;
  externalState: CalendarExternalState | null;
  externalSyncedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export type CalendarEventCommand =
  | ({ type: 'calendarEvent.create'; scope: Scope } & CalendarEventInput)
  | ({ type: 'calendarEvent.update'; scope: Scope; eventId: string; expectedVersion: number } & CalendarEventInput)
  | { type: 'calendarEvent.delete'; scope: Scope; eventId: string; expectedVersion: number }
  /** Importação somente leitura: cria/atualiza cópias locais; nunca escreve de volta na origem. */
  | { type: 'calendarImport.ics'; scope: Scope; content: string; calendarName: string | null };
export type CalendarEventEvent =
  | 'calendarEvent.created'
  | 'calendarEvent.updated'
  | 'calendarEvent.deleted'
  | 'calendarImport.completed';
export interface CalendarImportResult {
  created: number;
  updated: number;
  unchanged: number;
  skipped: Array<{ uid: string | null; reason: string }>;
}
/** Prévia da importação ICS (somente leitura): o que a confirmação criaria, atualizaria ou ignoraria. */
export interface CalendarImportPreview extends CalendarImportResult {
  /** Eventos válidos encontrados no arquivo. */
  total: number;
}
/** Leitura do calendário: itens projetados, compromissos independentes e conflitos (CAL-01/02/04). */
export interface CalendarView {
  from: string;
  to: string;
  today: string;
  items: import('./day-plan').CalendarItem[];
  events: CalendarEvent[];
  conflicts: CalendarConflict[];
}
/** Uma ocupação de tempo da pessoa, vinda de qualquer fonte (CAL-04). */
export type OccupancyClass = 'fixed' | 'flexible' | 'optional' | 'informational';
export interface OccupancyInterval {
  key: string;
  date: string;
  start: number;
  end: number;
  class: OccupancyClass;
  title: string | null;
  /** Ocupação de outro âmbito: só o tempo é conhecido, nunca o conteúdo (CEN-03). */
  foreign: boolean;
}
export type ConflictKind = 'fixed_conflict' | 'flexible_overlap';
export interface CalendarConflict {
  kind: ConflictKind;
  date: string;
  a: string;
  b: string;
  start: number;
  end: number;
  /** CAL-04: sobreposição com tempo ocupado do outro âmbito (só o horário é conhecido; nunca bloqueia). */
  foreign?: boolean;
}
export type ProposalReason =
  | 'NO_ESTIMATE'
  | 'NO_WINDOW'
  | 'UNKNOWN_CAPACITY'
  | 'FIXED_PLANNING'
  | 'BEYOND_DEADLINE'
  | 'REST_DAY'
  | 'BLOCKED'
  | 'PARTIAL';
export interface PlanProposalItem {
  taskId: string;
  title: string;
  date: string;
  time: string;
  minutes: number;
  /** Pedaço de uma tarefa dividida (parte x de y); null: a tarefa cabe inteira numa janela. */
  part: { index: number; total: number } | null;
  expectedVersion: number;
  /** Explicação curta e determinística da escolha (data, janela, prazo). */
  why: string;
}
export interface PlanProposal {
  scope: Scope;
  from: string;
  to: string;
  items: PlanProposalItem[];
  unplaced: Array<{ taskId: string; title: string; reason: ProposalReason; missingMinutes: number | null }>;
  fingerprint: string;
  days: Array<{ capacity: import('./day-plan').DayCapacity; proposedMinutes: number }>;
}
