import type {
  TaskDepthCommand,
  TaskDateFilter,
  TaskDetails,
  TaskViewFilters,
} from '../../imperador-contracts/src/task-depth';
import { DomainError, integer, parseId, parseScope, record, text } from './index';
import { parseCivilDate, taskPriorities } from './task-planning';
import { parseTaskRecurrenceInput } from './task-recurrence';

export const depthTypes = [
  'task.state',
  'task.details',
  'task.archive',
  'task.restore',
  'checklist.create',
  'checklist.update',
  'checklist.delete',
  'checklist.convert',
  'view.create',
  'view.update',
  'view.delete',
  'task.batch',
  'task.batch.undo',
  'task.recurrence.set',
  'task.recurrence.update',
  'task.recurrence.pause',
  'task.recurrence.resume',
  'task.recurrence.end',
] as const;
export function isTaskDepth(command: { type: string }): command is TaskDepthCommand {
  return (depthTypes as readonly string[]).includes(command.type);
}
const invalid = (message: string): never => {
  throw new DomainError('VALIDATION_ERROR', message);
};
const boolean = (value: unknown) =>
  typeof value === 'boolean' ? value : invalid('Informe uma opção válida.');
function choice<T extends string>(value: unknown, values: readonly T[], label: string): T {
  return typeof value === 'string' && values.includes(value as T)
    ? (value as T)
    : invalid(`${label} inválido.`);
}
export function parseTaskTime(value: unknown): string | null {
  if (value === null) return null;
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? value
    : invalid('Informe um horário válido, como 10:30.');
}
function parseTaskDateFilter(raw: unknown, label: string): TaskDateFilter {
  const filter = record(raw, ['mode', 'date']);
  const mode = choice(filter.mode, ['all', 'overdue', 'exact'], `Filtro de ${label}`);
  const date = parseCivilDate(filter.date, label);
  if (mode === 'exact' && !date) invalid(`Escolha uma data para filtrar por ${label}.`);
  return { mode, date: mode === 'exact' ? date : null };
}
export const emptyTaskDetails = (): TaskDetails => ({
  waitingReason: '',
  dueKind: 'unspecified',
  dueSource: '',
  dueTime: null,
  plannedDate: null,
  plannedTime: null,
  planningFlexible: false,
  restDayException: '',
  archivedAt: null,
});
export function parseTaskViewFilters(raw: unknown): TaskViewFilters {
  const f = record(
    raw,
    ['collection', 'status', 'projectId', 'priority', 'query', 'records'],
    ['dueDateFilter', 'plannedDateFilter'],
  );
  return {
    collection: choice(f.collection, ['all', 'standalone', 'project'], 'Escopo da vista'),
    status: choice(
      f.status,
      ['all', 'inbox', 'open', 'in_progress', 'waiting', 'completed', 'cancelled'],
      'Situação',
    ),
    projectId: f.projectId === null ? null : parseId(f.projectId, 'Projeto'),
    priority: choice(f.priority, ['all', ...taskPriorities], 'Prioridade'),
    query: text(f.query, 'Busca', 180, false, false),
    records: choice(f.records, ['active', 'archived', 'all'], 'Registros'),
    ...(Object.hasOwn(f, 'dueDateFilter')
      ? { dueDateFilter: parseTaskDateFilter(f.dueDateFilter, 'prazo') }
      : {}),
    ...(Object.hasOwn(f, 'plannedDateFilter')
      ? { plannedDateFilter: parseTaskDateFilter(f.plannedDateFilter, 'planejamento') }
      : {}),
  };
}
export function parseTaskDepth(raw: unknown): TaskDepthCommand | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  if (typeof source.type !== 'string' || !(depthTypes as readonly string[]).includes(source.type))
    return null;
  const type = source.type as TaskDepthCommand['type'];
  const scope = parseScope(source.scope);
  if (type === 'task.batch') {
    const c = record(raw, ['type', 'scope', 'items', 'patch']);
    if (!Array.isArray(c.items) || !c.items.length || c.items.length > 100)
      invalid('Selecione de 1 a 100 tarefas.');
    const items = (c.items as unknown[])
      .map((value) => {
        const item = record(value, ['taskId', 'expectedVersion']);
        return {
          taskId: parseId(item.taskId, 'Tarefa'),
          expectedVersion: integer(item.expectedVersion, 'Versão', 1),
        };
      })
      .sort((a, b) => a.taskId.localeCompare(b.taskId));
    if (new Set(items.map((item) => item.taskId)).size !== items.length)
      invalid('Não repita tarefas no lote.');
    const p = record(
      c.patch,
      [],
      ['status', 'waitingReason', 'priority', 'plannedDate', 'dueDate', 'archived', 'projectId'],
    );
    if (!Object.keys(p).length) invalid('Escolha uma alteração para o lote.');
    const patch: Extract<TaskDepthCommand, { type: 'task.batch' }>['patch'] = {};
    if (Object.hasOwn(p, 'status'))
      patch.status = choice(
        p.status,
        ['inbox', 'open', 'waiting', 'cancelled', 'completed'] as const,
        'Situação',
      );
    if (Object.hasOwn(p, 'priority'))
      patch.priority = choice(p.priority, taskPriorities, 'Prioridade');
    if (Object.hasOwn(p, 'plannedDate')) patch.plannedDate = parseCivilDate(p.plannedDate);
    if (Object.hasOwn(p, 'dueDate')) patch.dueDate = parseCivilDate(p.dueDate);
    if (Object.hasOwn(p, 'archived')) patch.archived = boolean(p.archived);
    if (Object.hasOwn(p, 'projectId'))
      patch.projectId = p.projectId === null ? null : parseId(p.projectId, 'Projeto');
    if (patch.archived !== undefined && Object.keys(patch).length > 1)
      invalid('Arquivar ou restaurar não se combina com outras alterações no mesmo lote.');
    if (patch.status === 'completed' && Object.keys(patch).length > 1)
      invalid('Concluir não se combina com outras alterações no mesmo lote.');
    if (Object.hasOwn(p, 'waitingReason'))
      patch.waitingReason = text(p.waitingReason, 'Motivo da espera', 1000, false);
    if (patch.status === 'waiting' && !patch.waitingReason) invalid('Informe o motivo da espera.');
    if (patch.waitingReason !== undefined && patch.status !== 'waiting')
      invalid('O motivo de espera exige situação Aguardando.');
    return { type, scope, items, patch };
  }
  if (type === 'task.batch.undo') {
    const c = record(raw, ['type', 'scope', 'batchId', 'expectedVersion']);
    return {
      type,
      scope,
      batchId: parseId(c.batchId, 'Lote'),
      expectedVersion: integer(c.expectedVersion, 'Versão', 1),
    };
  }
  if (type.startsWith('task.recurrence.')) {
    if (type === 'task.recurrence.set') {
      const c = record(raw, [
        'type',
        'scope',
        'taskId',
        'expectedVersion',
        'rule',
        'exceptions',
        'untilDate',
        'maxOccurrences',
      ]);
      return {
        type,
        scope,
        taskId: parseId(c.taskId, 'Tarefa'),
        expectedVersion: integer(c.expectedVersion, 'Versão', 1),
        ...parseTaskRecurrenceInput(c),
      };
    }
    if (type === 'task.recurrence.update') {
      const c = record(raw, [
        'type',
        'scope',
        'recurrenceId',
        'expectedVersion',
        'rule',
        'exceptions',
        'untilDate',
        'maxOccurrences',
      ]);
      return {
        type,
        scope,
        recurrenceId: parseId(c.recurrenceId, 'Recorrência'),
        expectedVersion: integer(c.expectedVersion, 'Versão', 1),
        ...parseTaskRecurrenceInput(c),
      };
    }
    const c = record(raw, ['type', 'scope', 'recurrenceId', 'expectedVersion']);
    return {
      type: type as 'task.recurrence.pause' | 'task.recurrence.resume' | 'task.recurrence.end',
      scope,
      recurrenceId: parseId(c.recurrenceId, 'Recorrência'),
      expectedVersion: integer(c.expectedVersion, 'Versão', 1),
    };
  }
  if (type.startsWith('view.')) {
    const keys =
      type === 'view.create'
        ? ['name', 'view', 'filters']
        : type === 'view.update'
          ? ['viewId', 'expectedVersion', 'name', 'view', 'filters']
          : ['viewId', 'expectedVersion'];
    const c = record(raw, ['type', 'scope', ...keys]);
    const target =
      type === 'view.create'
        ? {}
        : {
            viewId: parseId(c.viewId, 'Vista'),
            expectedVersion: integer(c.expectedVersion, 'Versão', 1),
          };
    if (type === 'view.delete') return { type, scope, ...target } as TaskDepthCommand;
    return {
      type,
      scope,
      ...target,
      name: text(c.name, 'Nome da vista', 60, true, false),
      view: choice(c.view, ['list', 'kanban', 'calendar'], 'Visualização'),
      filters: parseTaskViewFilters(c.filters),
    } as TaskDepthCommand;
  }
  const fields: Record<string, string[]> = {
    'task.state': ['status', 'waitingReason'],
    'task.details': [
      'dueKind',
      'dueSource',
      'dueTime',
      'plannedDate',
      'plannedTime',
      'planningFlexible',
      'restDayException',
    ],
    'task.archive': [],
    'task.restore': [],
    'checklist.create': ['text'],
    'checklist.update': ['itemId', 'text', 'done'],
    'checklist.delete': ['itemId'],
    'checklist.convert': ['itemId'],
  };
  const c = record(
    raw,
    ['type', 'scope', 'taskId', 'expectedVersion', ...fields[type]],
    type === 'checklist.create' || type === 'checklist.update'
      ? ['required']
      : type === 'checklist.convert'
        ? ['dueDate']
        : type === 'task.details' ? ['notes'] : [],
  );
  const base = {
    scope,
    taskId: parseId(c.taskId, 'Tarefa'),
    expectedVersion: integer(c.expectedVersion, 'Versão', 1),
  };
  if (type === 'task.state') {
    const status = choice(c.status, ['inbox', 'open', 'in_progress', 'waiting', 'cancelled'], 'Situação');
    const waitingReason = text(c.waitingReason, 'Motivo da espera', 1000, status === 'waiting');
    if (status !== 'waiting' && waitingReason) invalid('Remova o motivo ao sair de Aguardando.');
    return { type, ...base, status, waitingReason };
  }
  if (type === 'task.details')
    return {
      type,
      ...base,
      dueKind: choice(c.dueKind, ['unspecified', 'target', 'external'], 'Natureza do prazo'),
      dueSource: text(c.dueSource, 'Fonte do prazo', 2000, false),
      dueTime: parseTaskTime(c.dueTime),
      plannedDate: parseCivilDate(c.plannedDate),
      plannedTime: parseTaskTime(c.plannedTime),
      planningFlexible: boolean(c.planningFlexible),
      restDayException: text(c.restDayException, 'Exceção de descanso', 500, false),
      ...(c.notes === undefined ? {} : { notes: text(c.notes, 'Observações', 10000, false) }),
    };
  if (type === 'task.archive' || type === 'task.restore') return { type, ...base };
  if (type === 'checklist.create')
    return {
      type,
      ...base,
      text: text(c.text, 'Item', 300, true, false),
      required: c.required === undefined ? false : boolean(c.required),
    };
  const itemId = parseId(c.itemId, 'Item');
  if (type === 'checklist.update')
    return {
      type,
      ...base,
      itemId,
      text: text(c.text, 'Item', 300, true, false),
      done: boolean(c.done),
      ...(c.required === undefined ? {} : { required: boolean(c.required) }),
    };
  if (type === 'checklist.delete') return { type, ...base, itemId };
  // TAR-07: o prazo da subtarefa é opcional (null cria a subtarefa sem data).
  return { type: 'checklist.convert', ...base, itemId, dueDate: parseCivilDate(c.dueDate ?? null) };
}

export interface ScheduledTask extends TaskDetails {
  id: string;
  scope: string;
  status: string;
  dueDate: string | null;
  estimateMinutes: number | null;
}
const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
/** Owner rest calendar; absent means the historical Saturday/Sunday rule. */
export interface RestCalendar {
  isRest(day: string): boolean;
  hasException(day: string): boolean;
}
export function assertTaskSchedule(
  task: ScheduledTask,
  others: readonly ScheduledTask[],
  calendar?: RestCalendar,
): void {
  if (task.dueTime && !task.dueDate) invalid('Um horário-limite exige prazo.');
  if (task.dueKind === 'external' && !task.dueSource.trim())
    invalid('Informe a origem do prazo externo.');
  if (task.plannedTime && (!task.plannedDate || task.estimateMinutes === null))
    invalid('Horário de execução exige dia e estimativa.');
  if ((task.planningFlexible || task.restDayException) && !task.plannedDate)
    invalid('Defina o dia de execução antes de configurar sua exceção ou flexibilidade.');
  if (!task.plannedDate || task.archivedAt || ['completed', 'cancelled'].includes(task.status))
    return;
  // Calendário único: sem política informada não há descanso inferido (rest-calendar.ts).
  const restDay = calendar ? calendar.isRest(task.plannedDate) : false;
  // A dated manual exception (owner policy) or the per-task text keeps compatibility.
  if (
    restDay &&
    !task.restDayException.trim() &&
    !calendar?.hasException(task.plannedDate)
  )
    invalid('É um dia de descanso. Registre uma exceção manual para planejar a execução.');
  if (task.dueKind === 'external' && task.dueDate && task.plannedDate > task.dueDate)
    invalid('A execução ultrapassa o prazo externo.');
  if (!task.plannedTime) return;
  const start = minutes(task.plannedTime),
    end = start + task.estimateMinutes!;
  if (end > 1440) invalid('O intervalo de execução precisa caber no mesmo dia.');
  if (
    task.dueKind === 'external' &&
    task.plannedDate === task.dueDate &&
    task.dueTime &&
    end > minutes(task.dueTime)
  )
    invalid('A execução ultrapassa o horário-limite externo.');
  const clash = others.find(
    (other) =>
      other.id !== task.id &&
      other.scope === task.scope &&
      !other.archivedAt &&
      !['completed', 'cancelled'].includes(other.status) &&
      other.plannedDate === task.plannedDate &&
      other.plannedTime &&
      other.estimateMinutes !== null &&
      start < minutes(other.plannedTime) + other.estimateMinutes &&
      minutes(other.plannedTime) < end,
  );
  if (clash)
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      'O horário conflita com outra tarefa. Revise o planejamento.',
    );
}
