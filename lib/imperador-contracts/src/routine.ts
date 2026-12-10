// Item 4 — Rotina (âmbito pessoal). Regra separada das ocorrências; ocorrência = (regra, dia original).
// Contrato: design/v1/Demais ambientes.md. Sem sequência (streak) nem pontuação.
export type RoutineKind = 'habit' | 'sequence';
export type RoutineStatus = 'active' | 'paused';
/** Weekly: ISO weekdays (1 = segunda … 7 = domingo) every N weeks counted from the start week. */
export interface RoutineWeekly {
  interval: number;
  weekdays: number[];
}
/** Monthly: one day of month every N months; months without that day are skipped, never moved. monthDay -1 = último dia do mês. */
export interface RoutineMonthly {
  interval: number;
  monthDay: number;
}
/** ROT-03 flexible goal: N occurrences per ISO week, on days chosen when they happen (nothing is projected). */
export interface RoutinePerWeek {
  count: number;
}
/** ROT-03 custom interval: every N days counted from the start date. */
export interface RoutineEveryDays {
  interval: number;
}
/** ROT-03 pause by period (inclusive): the rule does not project nor accept new records inside it. */
export interface RoutinePause {
  from: string;
  until: string;
}
/** ROT-01: respect = skips rest days (default); also = occurs on rest days too (self-care habits). */
export type RoutineRestMode = 'respect' | 'also';
export interface RoutineRecurrence {
  startDate: string;
  untilDate: string | null;
  excludedDates: string[];
  weekly: RoutineWeekly | null;
  monthly: RoutineMonthly | null;
  /** Exactly one of weekly / monthly / perWeek / everyDays is set. Absent = null (rules saved before ROT-03). */
  perWeek?: RoutinePerWeek | null;
  everyDays?: RoutineEveryDays | null;
  pausedRanges?: RoutinePause[];
}
export interface RoutineInput {
  title: string;
  kind: RoutineKind;
  steps: string[];
  minutes: number;
  time: string | null;
  recurrence: RoutineRecurrence;
  quantityUnit: string | null;
  quantityTarget: number | null;
  /** ROT-01. Default 'respect'. */
  restMode?: RoutineRestMode;
  /** ROT-02. false (or minutes 0) = micro-hábito: não reserva capacidade na agenda. Default true. */
  reserveCapacity?: boolean;
}
/** ROT-05: the part of a rule that decides when/how long; kept per validity period. */
export interface RoutineSpec {
  time: string | null;
  minutes: number;
  recurrence: RoutineRecurrence;
  restMode: RoutineRestMode;
  reserveCapacity: boolean;
}
/** The spec stood until `until` (exclusive); later days use the next revision or the current rule. */
export interface RoutineRevision {
  until: string;
  spec: RoutineSpec;
}
export interface Routine extends RoutineInput {
  id: string;
  scope: 'pessoal';
  restMode: RoutineRestMode;
  reserveCapacity: boolean;
  /** ROT-05: previous versions of the rule, oldest first. Editing never rewrites past occurrences. */
  revisions: RoutineRevision[];
  status: RoutineStatus;
  archivedAt: string | null;
  version: number;
}
/**
 * planned = sem registro no dia original (previsto; "sem registro" quando a data já passou); partial = execução parcial
 * (passos/quantidade) a retomar; postponed = movida para outra data e ainda não feita.
 */
export type RoutineOccurrenceState = 'planned' | 'done' | 'partial' | 'postponed' | 'skipped';
export interface RoutineOccurrence {
  routineId: string;
  title: string;
  kind: RoutineKind;
  steps: string[];
  originalDate: string;
  date: string;
  time: string | null;
  minutes: number;
  state: RoutineOccurrenceState;
  completedSteps: number[];
  quantity: number | null;
  quantityUnit: string | null;
  quantityTarget: number | null;
  note: string;
  /** ROT-02: false = não ocupa a agenda (micro-hábito ou duração zero). */
  reserve?: boolean;
  /** ROT-05: dia em que o fato aconteceu (pode ser antes do dia previsto). null enquanto não houve execução. */
  doneOn?: string | null;
  /** false while only projected from the rule; true once the user acted on it. */
  materialized: boolean;
  /** 0 when not materialized (use as expectedVersion to create the record). */
  version: number;
}
export interface RoutineDay {
  date: string;
  today: string;
  rest: boolean;
  items: RoutineOccurrence[];
  /** Minutes still planned for the day (planned + postponed into it), as used by the Central. */
  plannedMinutes: number;
  /** ROT-03: metas flexíveis por semana (sem dia fixo) que valem para este dia. */
  flexible: RoutineFlexibleLine[];
}
export interface RoutineFlexibleLine {
  routineId: string;
  title: string;
  weekStart: string;
  weekEnd: string;
  target: number;
  done: number;
  /** Dias da semana em que já foi feita. */
  doneDates: string[];
  quantityUnit: string | null;
  quantityTarget: number | null;
}
export interface RoutineReviewLine {
  routineId: string;
  title: string;
  planned: number;
  done: number;
  partial: number;
  skipped: number;
  postponed: number;
  /** Previsto que já passou sem registro (não é "pulado"). */
  unrecorded: number;
}
export interface RoutineReview {
  from: string;
  to: string;
  lines: RoutineReviewLine[];
}
/** A personal task with planned time that overlaps a timed routine block (still planned/postponed). */
export interface RoutineTaskConflict {
  date: string;
  taskId: string;
  taskTitle: string;
  taskTime: string;
  /** null when the task has no estimate: it conflicts when it starts inside the block. */
  taskMinutes: number | null;
  routineId: string;
  routineTitle: string;
  originalDate: string;
  routineTime: string;
  routineMinutes: number;
  overlapMinutes: number;
}
export interface RoutineConflicts {
  from: string;
  to: string;
  items: RoutineTaskConflict[];
}
interface Base {
  scope: 'pessoal';
}
interface Versioned extends Base {
  expectedVersion: number;
}
export type RoutineCommand =
  | (Base & RoutineInput & { type: 'routine.create' })
  | (Versioned & RoutineInput & { type: 'routine.update'; routineId: string })
  | (Versioned & {
      type: 'routine.pause' | 'routine.resume' | 'routine.archive' | 'routine.restore';
      routineId: string;
    })
  | (Versioned & {
      type: 'routineOccurrence.record';
      routineId: string;
      originalDate: string;
      state: 'done' | 'skipped' | 'partial';
      completedSteps: number[];
      quantity: number | null;
      note: string;
      /** ROT-05: dia real da execução (≤ hoje). Omitido = dia previsto, ou hoje quando a execução é antecipada. */
      doneOn?: string | null;
    })
  | (Versioned & {
      type: 'routineOccurrence.postpone';
      routineId: string;
      originalDate: string;
      date: string;
      time: string | null;
    })
  | (Versioned & { type: 'routineOccurrence.reset'; routineId: string; originalDate: string });
export type RoutineEvent =
  | 'routine.created'
  | 'routine.updated'
  | 'routine.paused'
  | 'routine.resumed'
  | 'routine.archived'
  | 'routine.restored'
  | 'routineOccurrence.recorded'
  | 'routineOccurrence.postponed'
  | 'routineOccurrence.reset';
