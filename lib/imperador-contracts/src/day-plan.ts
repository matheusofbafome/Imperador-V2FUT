// Item 3 — calendário unificado, capacidade diária e Central. Contrato: design/v1/Calendario e capacidade.md
import type { Scope } from './index';

export interface RestDayException {
  date: string;
  reason: string;
}
/** Confirmed by the owner; absent policy means capacity is unconfigured (never inferred). */
export interface SchedulingPolicy {
  timezone: string;
  restDays: number[];
  planningStart: string;
  planningEnd: string;
  workWindowStart: string;
  workWindowEnd: string;
  workMinutes: number;
  breakMinutes: number | null;
  restDayExceptions: RestDayException[];
}
export type CapacityReason =
  | 'WORK_WINDOW_CAPACITY'
  | 'TOTAL_CAPACITY'
  | 'UNKNOWN_DURATION'
  | 'UNKNOWN_BREAK'
  | 'DAY_CLOSED';
export interface DayCapacity {
  day: string;
  scope: Scope;
  /** `closed`: hoje, depois do fim da janela de programação (nada mais cabe). */
  state: 'unconfigured' | 'rest' | 'ok' | 'overloaded' | 'closed';
  /**
   * CEN-01/02: horas livres brutas. Minutes inside the planning window still ahead (from the current
   * time when the day is today) not covered by timed occupations (union, both scopes).
   */
  freeMinutes: number | null;
  /** Janela de programação ainda à frente (a partir de agora, se for hoje). */
  windowMinutes: number | null;
  /** Hora atual em minutos desde 00:00 quando o dia é hoje; null nos demais dias. */
  nowMinutes: number | null;
  /** Tempo reservado: horários marcados (união) + estimativas sem horário. */
  reservedMinutes: number;
  /** Saldo ainda não alocado da reserva de trabalho (compromissos profissionais já a satisfazem). */
  workReserveBalance: number;
  /** Tempo ainda não alocado depois de reservas, saldo de trabalho e pausas (pode ser negativo). */
  unallocatedMinutes: number | null;
  /** Sobrecarga: minutos que faltam (0 quando cabe). */
  overloadMinutes: number;
  /** CEN-03: tempo ocupado por compromissos do outro âmbito (só o tempo; nunca o conteúdo). */
  foreignBusyMinutes: number;
  foreignUnscheduledMinutes: number;
  foreignUnknownDurations: number;
  /** false quando há atividades sem duração conhecida: a estimativa não é certeza. */
  estimateCertain: boolean;
  occupiedMinutes: number;
  unscheduledMinutes: number;
  workMinutes: number;
  breakMinutes: number | null;
  remainingMinutes: number | null;
  unknownDurations: number;
  reasons: CapacityReason[];
  /** A manual exception for this date exists; it never authorizes automatic generation. */
  manualException: boolean;
}
export type CalendarSourceType =
  | 'task'
  | 'study_block'
  | 'study_program'
  | 'finance_obligation'
  | 'routine'
  | 'milestone'
  | 'focus_execution'
  | 'study_session'
  | 'calendar_event';
export type CalendarItemKind =
  | 'deadline'
  | 'execution'
  | 'study_block'
  | 'study_reservation'
  | 'finance_due'
  | 'routine'
  /** CAL-02: compromisso independente (consulta, aula, reunião, viagem...). */
  | 'event'
  /** G1: marco de projeto pela data-alvo (sourceId = marco; linkedTaskId = null). */
  | 'milestone'
  /** G1: bloco de foco já registrado (tempo realizado, nunca projeção). */
  | 'focus';
export interface CalendarItem {
  sourceType: CalendarSourceType;
  sourceId: string;
  occurrenceKey: string;
  kind: CalendarItemKind;
  date: string;
  time: string | null;
  minutes: number | null;
  title: string | null;
  /** Deadline nature for tasks; null for study items. */
  dueKind: 'unspecified' | 'target' | 'external' | null;
  done: boolean;
  projected: boolean;
  linkedTaskId: string | null;
  /** CAL-02 (compromissos): dia inteiro, natureza, local e origem externa. */
  allDay?: boolean;
  nature?: 'fixed' | 'flexible';
  location?: string | null;
  external?: 'ics' | 'google' | 'outlook' | null;
}
export type PriorityReason =
  | 'focus'
  | 'overdue_external'
  | 'due_today_external'
  | 'planned_today'
  | 'followup_check'
  | 'needs_replan'
  | 'priority';
export interface DayPriority {
  taskId: string;
  title: string;
  reason: PriorityReason;
  /** CEN-04: estimativa e se ainda cabe no tempo restante de hoje (null = sem estimativa). */
  minutes?: number | null;
  fits?: boolean | null;
}
export type AttentionKind =
  | 'overdue_external'
  | 'overdue'
  | 'due_today_external'
  | 'needs_replan'
  | 'past_time'
  | 'unknown_duration';
export interface DayAttention {
  kind: AttentionKind;
  taskId: string;
  title: string;
}
export interface DayBlockedTask {
  taskId: string;
  title: string;
  blockedByIds: string[];
  blockedByTitles: string[];
}
export interface DayOverview {
  day: string;
  scope: Scope;
  rest: boolean;
  capacity: DayCapacity;
  priorities: DayPriority[];
  nextAction: DayPriority | null;
  attention: DayAttention[];
  /** V2: tarefas abertas bloqueadas por pré-requisitos não concluídos. */
  blocked?: DayBlockedTask[];
  /** V2: conflitos de horário no dia (próprio âmbito e sobreposições com o outro âmbito). */
  conflicts?: import('./calendar-events').CalendarConflict[];
  /** CEN-04: todas as pendências relevantes (a lista resumida nunca esconde o resto). */
  pendingTotal: number;
  /** The reference shown for one-step confirmation while no policy is saved. */
  policyConfigured: boolean;
  /**
   * Revisões de estudo (só Pessoal). Informação, não compromisso: não ocupa capacidade nem horário.
   * `estimatedMinutes` é heurística de 30 s por cartão vencido (rotulada como estimativa), ou null sem vencidos.
   */
  studyReviews?: DayStudyReviews;
}
export interface DayStudyReviews {
  due: number;
  upcoming: number;
  upcomingDays: number;
  estimatedMinutes: number | null;
}

/** Stored owner policy (one per owner; the work reserve applies to the personal scope only). */
export interface StoredSchedulingPolicy {
  policy: SchedulingPolicy | null;
  version: number;
  updatedAt: string | null;
  /** Shown for one-step confirmation while `policy` is null; never applied by itself. */
  reference: SchedulingPolicy;
}
export interface DayPlanMove {
  taskId: string;
  expectedVersion: number;
  plannedDate: string;
  plannedTime: string | null;
}
export interface ReplanRequest {
  /** Target civil day for the selected pending tasks. */
  day: string;
  taskIds: string[];
}
export type ReplanSkipReason =
  | 'NOT_FOUND'
  | 'CLOSED'
  | 'WAITING'
  | 'FIXED_PLANNING'
  | 'BLOCKED'
  | 'STUDY_LINKED'
  | 'BEYOND_EXTERNAL_DEADLINE'
  | 'UNCHANGED';
export interface ReplanPreviewItem {
  taskId: string;
  title: string;
  before: { plannedDate: string | null; plannedTime: string | null };
  after: { plannedDate: string; plannedTime: string | null };
  /** The original time was kept only when it still fits without conflict. */
  timeKept: boolean;
  expectedVersion: number;
}
export interface ReplanPreview {
  day: string;
  scope: Scope;
  fingerprint: string;
  moves: ReplanPreviewItem[];
  skipped: Array<{ taskId: string; title: string | null; reason: ReplanSkipReason }>;
  capacityBefore: DayCapacity;
  capacityAfter: DayCapacity;
  rest: boolean;
}
export interface DayPlanBatchItem {
  taskId: string;
  before: { plannedDate: string | null; plannedTime: string | null; version: number; planningFlexible?: boolean };
  after: { plannedDate: string | null; plannedTime: string | null; version: number; planningFlexible?: boolean };
}
export interface DayPlanBatch {
  id: string;
  scope: Scope;
  day: string;
  status: 'applied' | 'undone';
  items: DayPlanBatchItem[];
  version: number;
  createdAt: string;
  undoneAt: string | null;
}
/** CEN-07: histórico recuperável de replanejamentos/propostas aplicadas, do mais recente para o mais antigo. */
export interface DayPlanBatchList {
  items: DayPlanBatch[];
}
export type DayPlanCommand =
  | { type: 'schedulingPolicy.save'; scope: 'pessoal'; expectedVersion: number; policy: SchedulingPolicy }
  /** partial (CEN-07): aplica os movimentos ainda válidos e recusa só os que mudaram, sem bloquear os independentes. */
  | { type: 'dayPlan.replan'; scope: Scope; day: string; fingerprint: string; moves: DayPlanMove[]; partial?: boolean }
  | { type: 'dayPlan.undo'; scope: Scope; id: string; expectedVersion: number }
  /** CAL-06: aceita toda ou parte de uma proposta do planejador (a prévia é recalculada no servidor). */
  | {
      type: 'dayPlan.schedule';
      scope: Scope;
      from: string;
      to: string;
      taskIds: string[] | null;
      fingerprint: string;
      moves: DayPlanMove[];
      partial?: boolean;
    };
export type DayPlanEvent =
  | 'schedulingPolicy.saved'
  | 'dayPlan.replanned'
  | 'dayPlan.undone'
  | 'dayPlan.scheduled';
