import type { Scope, TaskCollection, TaskPriority, TaskView } from './index';

export type TaskWorkflowState =
  'inbox' | 'open' | 'in_progress' | 'waiting' | 'completed' | 'cancelled';
export type TaskDueKind = 'unspecified' | 'target' | 'external';
export interface TaskDetails {
  /** Observações de contexto; não registram execução nem mudam a situação. */
  notes?: string;
  waitingReason: string;
  dueKind: TaskDueKind;
  dueSource: string;
  dueTime: string | null;
  plannedDate: string | null;
  plannedTime: string | null;
  planningFlexible: boolean;
  restDayException: string;
  archivedAt: string | null;
}
export interface TaskChecklistItem {
  id: string;
  taskId: string;
  scope: Scope;
  text: string;
  done: boolean;
  /** TAR-06: necessário bloqueia a conclusão da tarefa; opcional não. */
  required: boolean;
  subtaskId: string | null;
  position: number;
}
export interface TaskViewFilters {
  collection: TaskCollection;
  status: TaskWorkflowState | 'all';
  projectId: string | null;
  priority: TaskPriority | 'all';
  query: string;
  records: 'active' | 'archived' | 'all';
  /** Optional so views saved before date filters were added remain readable. */
  dueDateFilter?: TaskDateFilter;
  plannedDateFilter?: TaskDateFilter;
}
export type TaskDateFilterMode = 'all' | 'overdue' | 'exact';
export interface TaskDateFilter {
  mode: TaskDateFilterMode;
  date: string | null;
}
export interface TaskSavedView {
  id: string;
  scope: Scope;
  name: string;
  view: TaskView;
  filters: TaskViewFilters;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface TaskBatch {
  id: string;
  scope: Scope;
  taskIds: string[];
  version: number;
  createdAt: string;
  undoneAt: string | null;
  /** Campos alterados pelo lote (vazio em lotes antigos). */
  fields: TaskBatchField[];
  undoReport: TaskBatchUndoReport | null;
}
export type TaskRecurrenceMode = 'calendar' | 'after_completion';
export type TaskRecurrenceUnit = 'day' | 'week' | 'month' | 'year';
export type TaskRecurrenceStatus = 'active' | 'paused' | 'ended';
export interface TaskRecurrenceRule {
  /** `calendar` segue datas fixas; `after_completion` conta a partir do dia da conclusão. */
  mode: TaskRecurrenceMode;
  unit: TaskRecurrenceUnit;
  /** Intervalo livre: a cada N dias, semanas, meses ou anos. */
  interval: number;
  /** Dias específicos (0 = domingo ... 6 = sábado), só para semanal por calendário. */
  weekdays: number[];
}
export interface TaskRecurrenceInput {
  rule: TaskRecurrenceRule;
  /** Datas puladas pela série (exceções). */
  exceptions: string[];
  untilDate: string | null;
  maxOccurrences: number | null;
}
export interface TaskRecurrence extends TaskRecurrenceInput {
  id: string;
  scope: Scope;
  title: string;
  anchorDate: string | null;
  status: TaskRecurrenceStatus;
  endedReason: '' | 'manual' | 'until' | 'limit';
  /** Quantidade de ocorrências já geradas. */
  generation: number;
  /** Tarefa aberta atual da série, se houver. */
  openTaskId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface TaskDepthState {
  checklist: TaskChecklistItem[];
  savedViews: TaskSavedView[];
  batches: TaskBatch[];
  recurrences: TaskRecurrence[];
}
/** Grupos de campos que o lote altera e o desfazer reverte de forma independente. */
export type TaskBatchField = 'status' | 'priority' | 'plan' | 'deadline' | 'archive' | 'location';
export interface TaskBatchUndoReport {
  /** Tarefas com ao menos um campo revertido. */
  revertedTasks: number;
  reverted: Array<{ taskId: string; field: TaskBatchField }>;
  /** Campos preservados porque mudaram de forma independente depois do lote. */
  skipped: Array<{ taskId: string; field: TaskBatchField }>;
}
export interface TaskBatchPatch {
  /** `completed` conclui cada tarefa do lote com as mesmas garantias de `task.progress complete`. */
  status?: 'inbox' | 'open' | 'waiting' | 'cancelled' | 'completed';
  waitingReason?: string;
  priority?: TaskPriority;
  /** Reagendar: nova data planejada (null limpa a data e o horário). */
  plannedDate?: string | null;
  /** Reagendar o prazo (null limpa prazo e horário do prazo). */
  dueDate?: string | null;
  /** true arquiva, false restaura. */
  archived?: boolean;
  /** Mover para outro projeto (null = tarefa avulsa); a etapa é desvinculada. */
  projectId?: string | null;
}
type Target = { scope: Scope; taskId: string; expectedVersion: number };
export type TaskDepthCommand =
  | (Target & {
      type: 'task.state';
      status: 'inbox' | 'open' | 'in_progress' | 'waiting' | 'cancelled';
      waitingReason: string;
    })
  | (Target & { type: 'task.details' } & Omit<TaskDetails, 'waitingReason' | 'archivedAt'>)
  | (Target & { type: 'task.archive' })
  | (Target & { type: 'task.restore' })
  | (Target & { type: 'checklist.create'; text: string; required?: boolean })
  | (Target & { type: 'checklist.update'; itemId: string; text: string; done: boolean; required?: boolean })
  | (Target & { type: 'checklist.delete'; itemId: string })
  | (Target & { type: 'checklist.convert'; itemId: string; dueDate: string | null })
  | { type: 'view.create'; scope: Scope; name: string; view: TaskView; filters: TaskViewFilters }
  | {
      type: 'view.update';
      scope: Scope;
      viewId: string;
      expectedVersion: number;
      name: string;
      view: TaskView;
      filters: TaskViewFilters;
    }
  | { type: 'view.delete'; scope: Scope; viewId: string; expectedVersion: number }
  | {
      type: 'task.batch';
      scope: Scope;
      items: Array<{ taskId: string; expectedVersion: number }>;
      patch: TaskBatchPatch;
    }
  | { type: 'task.batch.undo'; scope: Scope; batchId: string; expectedVersion: number }
  | (Target & { type: 'task.recurrence.set' } & TaskRecurrenceInput)
  | ({
      type: 'task.recurrence.update';
      scope: Scope;
      recurrenceId: string;
      expectedVersion: number;
    } & TaskRecurrenceInput)
  | {
      type: 'task.recurrence.pause' | 'task.recurrence.resume' | 'task.recurrence.end';
      scope: Scope;
      recurrenceId: string;
      expectedVersion: number;
    };
export type TaskDepthEvent =
  | 'task.state_changed'
  | 'task.details_changed'
  | 'task.archived'
  | 'task.restored'
  | 'checklist.created'
  | 'checklist.updated'
  | 'checklist.deleted'
  | 'checklist.converted'
  | 'view.created'
  | 'view.updated'
  | 'view.deleted'
  | 'task.batch_applied'
  | 'task.batch_undone'
  | 'task.recurrence_set'
  | 'task.recurrence_updated'
  | 'task.recurrence_paused'
  | 'task.recurrence_resumed'
  | 'task.recurrence_ended';
