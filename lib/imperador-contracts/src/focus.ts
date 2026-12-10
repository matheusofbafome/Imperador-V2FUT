// Item 4 — Pomodoro / Lazer. Uma execução ativa por pessoa (entre âmbitos e com Estudos).
// Tempo medido pelo relógio do servidor; lacuna sem sinal nunca vira foco sem confirmação.
import type { Scope } from './index';

export type FocusActivity = 'task' | 'free' | 'leisure';
export type FocusSegmentKind = 'focus' | 'short_break' | 'long_break' | 'interruption' | 'leisure' | 'unmeasured';
export type FocusStatus = 'active' | 'finished' | 'discarded';
/**
 * EST-15: modalidades do motor de sessão compartilhado (uma execução cronometrada ativa por pessoa).
 * 'study' vem de Estudos (study_sessions); 'task'/'free'/'leisure' vêm do Foco (focus_executions.activity);
 * 'work' e 'review' são cobertas por foco em tarefa/estudo de revisão; 'break' é o segmento de pausa interno ao foco.
 */
export type TimedModality = 'study' | 'work' | 'task' | 'free' | 'review' | 'break' | 'leisure';
export interface FocusSegment {
  kind: FocusSegmentKind;
  startedAt: string;
  endedAt: string | null;
  seconds: number;
  note: string;
}
export interface FocusTotals {
  focusSeconds: number;
  breakSeconds: number;
  interruptionSeconds: number;
  leisureSeconds: number;
  unmeasuredSeconds: number;
}
/** FOC-02: configuração opcional do Pomodoro; sem ela vale o modelo livre (pausa longa = 3x a curta). */
export interface FocusPomodoro {
  longBreakMinutes: number;
  /** Pausa longa depois de N ciclos de foco. */
  cyclesBeforeLong: number;
  /** Meta de ciclos; null = sem meta. */
  targetCycles: number | null;
  /** Transição automática foco/pausa (só a interface executa; o servidor mede o relógio). */
  autoTransition: boolean;
  sound: boolean;
  notify: boolean;
}
export interface FocusExecution {
  id: string;
  scope: Scope;
  activity: FocusActivity;
  taskId: string | null;
  label: string;
  focusMinutes: number;
  breakMinutes: number;
  pomodoro: FocusPomodoro | null;
  /** Ciclos de foco concluídos (foco seguido de pausa ou encerrado). */
  cyclesCompleted: number;
  /** Próxima pausa sugerida pelo ciclo (curta ou longa). */
  nextBreak: 'short_break' | 'long_break';
  /** FOC-06: tempo lançado à mão (sem cronômetro). */
  manual: boolean;
  status: FocusStatus;
  startedAt: string;
  endedAt: string | null;
  date: string;
  current: FocusSegmentKind | null;
  currentStartedAt: string | null;
  lastSignalAt: string;
  /** Seconds without signal beyond the threshold; > 0 requires confirmGap before anything else. */
  gapSeconds: number;
  segments: FocusSegment[];
  totals: FocusTotals;
  version: number;
}
export interface FocusActive {
  execution: FocusExecution | null;
  /** Referência mínima para manter o sinal ao trocar de âmbito, sem expor o conteúdo. */
  focus?: { id: string; scope: Scope; version: number } | null;
  /** True when the active execution belongs to the other scope (content never crosses). */
  otherScope: boolean;
  /** True when a measured study session is in progress (Estudos owns that time). */
  studySession: boolean;
  /** EST-15: modalidade da execução cronometrada ativa (uma por pessoa); null = nada em andamento. */
  modality: TimedModality | null;
  /** EST-15: sessão de estudo em andamento, para oferecer a troca de modalidade (endStudy em focus.start). */
  study?: { id: string; version: number; status?: 'active' | 'paused' | 'recovery_required' } | null;
  serverNow: string;
}
export interface FocusReportDay extends FocusTotals {
  date: string;
  executions: number;
}
export interface FocusReportTask {
  taskId: string;
  title: string;
  projectId: string | null;
  focusSeconds: number;
  estimateMinutes: number | null;
}
export interface FocusReportProject {
  projectId: string;
  focusSeconds: number;
}
export interface FocusReport {
  from: string;
  to: string;
  days: FocusReportDay[];
  totals: FocusTotals;
  executions: FocusExecution[];
  /** FOC-03/06: tempo efetivo de foco por tarefa e por projeto no período filtrado. */
  byTask: FocusReportTask[];
  byProject: FocusReportProject[];
}
export interface FocusCompleteTask {
  /** Version of the linked task as read by the client (optimistic concurrency). */
  expectedVersion: number;
  note: string;
}
interface Base {
  scope: Scope;
}
interface Versioned extends Base {
  expectedVersion: number;
}
export type FocusCommand =
  | (Base & {
      type: 'focus.start';
      activity: FocusActivity;
      taskId: string | null;
      label: string;
      focusMinutes: number;
      breakMinutes: number;
      pomodoro?: FocusPomodoro | null;
      /** EST-15: troca de modalidade — finaliza a sessão de estudo em andamento (tempo preservado) e inicia esta execução. */
      endStudy?: { sessionId: string; expectedVersion: number; note: string };
    })
  | (Versioned & { type: 'focus.reclassify'; executionId: string; segmentIndex: number; to: Exclude<FocusSegmentKind, 'unmeasured'> | 'unmeasured'; note: string })
  | (Base & {
      type: 'focus.record';
      activity: FocusActivity;
      taskId: string | null;
      label: string;
      date: string;
      minutes: number;
      note: string;
    })
  | (Versioned & {
      type: 'focus.transition';
      executionId: string;
      to: Exclude<FocusSegmentKind, 'unmeasured'>;
      note: string;
      /** FOC-02: reiniciar o ciclo atual (to = tipo atual). keepElapsed=false move o tempo decorrido para "fora da medição". */
      restart?: { keepElapsed: boolean };
    })
  | (Versioned & { type: 'focus.heartbeat' | 'focus.discard'; executionId: string })
  | (Versioned & {
      type: 'focus.finish';
      executionId: string;
      /** Optional: also completes the linked task (same audit/idempotency as task.progress complete). */
      completeTask?: FocusCompleteTask;
      /** FOC-04: registra avanço na tarefa vinculada (não conclui). Exclusivo com completeTask. */
      recordProgress?: FocusCompleteTask;
    })
  | (Versioned & {
      type: 'focus.confirmGap';
      executionId: string;
      countedMinutes: number;
      note: string;
      /** FOC-05: 'break' conta o trecho como pausa em vez de foco. Padrão: mesmo tipo do segmento aberto. */
      classify?: 'same' | 'break';
    });
export type FocusEvent =
  | 'focus.started'
  | 'focus.transitioned'
  | 'focus.heartbeat'
  | 'focus.gap_confirmed'
  | 'focus.reclassified'
  | 'focus.recorded'
  | 'focus.finished'
  | 'focus.discarded';
