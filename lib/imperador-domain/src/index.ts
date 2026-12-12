import { parseCivilDate, taskPriorities } from './task-planning';
import type {
  Command,
  CommandRequest,
  OnboardingActionRequest,
  Scope,
  TaskStatus,
} from '@imperador/contracts';
export type DomainErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'VERSION_CONFLICT'
  | 'TASK_COMPLETED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'UNAUTHORIZED'
  | 'DEPENDENCY_CONFLICT'
  | 'ONBOARDING_INCOMPLETE'
  | 'INVALID_STATE'
  | 'FORBIDDEN_ACTION';
export interface DomainErrorMeta {
  field?: string;
  operation?: string;
  retryable?: boolean;
}
export class DomainError extends Error {
  public readonly field?: string;
  public readonly operation?: string;
  public readonly retryable?: boolean;
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
    meta?: DomainErrorMeta,
  ) {
    super(message);
    this.name = 'DomainError';
    if (meta?.field) this.field = meta.field;
    if (meta?.operation) this.operation = meta.operation;
    if (meta?.retryable !== undefined) this.retryable = meta.retryable;
  }
}
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function parseId(value: unknown, label = 'Identificador', field?: string): string {
  if (typeof value !== 'string' || !uuidPattern.test(value)) {
    throw new DomainError('VALIDATION_ERROR', `${label} inválido.`, field ? { field, retryable: false } : { retryable: false });
  }
  return value.toLowerCase();
}
export function parseScope(value: unknown): Scope {
  if (value !== 'pessoal' && value !== 'profissional') {
    throw new DomainError('VALIDATION_ERROR', 'Escolha o âmbito pessoal ou profissional.', {
      field: 'scope',
      retryable: false,
    });
  }
  return value;
}
export function record(
  value: unknown,
  keys: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('VALIDATION_ERROR', 'O pedido deve conter um objeto válido.', {
      retryable: false,
    });
  }
  const object = value as Record<string, unknown>;
  const unknownKey = Object.keys(object).find((key) => !keys.includes(key) && !optional.includes(key));
  if (unknownKey) {
    throw new DomainError('VALIDATION_ERROR', `Campo não reconhecido: ${unknownKey}.`, {
      field: unknownKey,
      retryable: false,
    });
  }
  const missingKey = keys.find((key) => !Object.hasOwn(object, key));
  if (missingKey) {
    throw new DomainError('VALIDATION_ERROR', `Campo obrigatório ausente: ${missingKey}.`, {
      field: missingKey,
      retryable: false,
    });
  }
  return object;
}
export function text(
  value: unknown,
  label: string,
  maximum: number,
  required = true,
  multiline = true,
  field?: string,
): string {
  if (typeof value !== 'string')
    throw new DomainError('VALIDATION_ERROR', `${label} deve ser um texto.`, field ? { field, retryable: false } : { retryable: false });
  const normalized = value.trim();
  const forbidden = multiline
    ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/
    : /[\u0000-\u001f\u007f]/;
  if (
    forbidden.test(normalized) ||
    (required && normalized.length === 0) ||
    Array.from(normalized).length > maximum
  ) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `${label}: ${required ? 'preencha até' : 'use até'} ${maximum} caracteres válidos.`,
      field ? { field, retryable: false } : { retryable: false },
    );
  }
  return normalized;
}
const commandFields: Record<string, readonly string[]> = {
  'stage.create': ['projectId', 'name'],
  'stage.update': ['stageId', 'expectedVersion', 'name'],
  'stage.reorder': ['stageId', 'expectedVersion', 'position'],
  'stage.delete': ['stageId', 'expectedVersion', 'destinationStageId'],
  'task.stage': ['taskId', 'expectedVersion', 'stageId'],
  'milestone.create': ['projectId', 'title', 'criteria', 'dueDate'],
  'milestone.update': [
    'milestoneId',
    'expectedVersion',
    'title',
    'criteria',
    'dueDate',
    'evidence',
    'status',
  ],
  'milestone.delete': ['milestoneId', 'expectedVersion'],
  'followup.create': ['title', 'projectId', 'intervalDays', 'nextCheckDate', 'externalDueDate'],
  'followup.update': [
    'followupId',
    'expectedVersion',
    'title',
    'projectId',
    'intervalDays',
    'nextCheckDate',
    'externalDueDate',
    'status',
  ],
  'followup.delete': ['followupId', 'expectedVersion'],
  'project.create': ['name', 'outcome', 'details'],
  'project.update': ['projectId', 'expectedVersion', 'name', 'outcome'],
  'project.delete': ['projectId', 'expectedVersion'],
  'project.reorder': ['projectId', 'expectedVersion', 'position'],
  'task.create': [
    'projectId',
    'title',
    'priority',
    'dueDate',
    'estimateMinutes',
    'parentTaskId',
    'dependencyIds',
    'plannedDate',
    'inbox',
  ],
  'task.configure': [
    'taskId',
    'expectedVersion',
    'priority',
    'dueDate',
    'estimateMinutes',
    'parentTaskId',
    'dependencyIds',
  ],
  'task.update': ['taskId', 'expectedVersion', 'title'],
  'task.delete': ['taskId', 'expectedVersion', 'cascade'],
  'task.reopen': ['taskId', 'expectedVersion'],
  'task.reorder': ['taskId', 'expectedVersion', 'position'],
  'task.move': ['taskId', 'expectedVersion', 'projectId', 'position'],
  'task.progress': ['taskId', 'expectedVersion', 'kind', 'note', 'resolveChecklist'],
  'activity.update': ['activityId', 'expectedVersion', 'kind', 'note'],
  'activity.delete': ['activityId', 'expectedVersion'],
};
export function integer(value: unknown, label: string, minimum = 0, field?: string): number {
  if (
    !Number.isInteger(value) ||
    (value as number) < minimum ||
    (value as number) >= 2_147_483_647
  ) {
    throw new DomainError('VALIDATION_ERROR', `${label} inválida.`, field ? { field, retryable: false } : { retryable: false });
  }
  return value as number;
}
/** Stable canonical order makes idempotency independent of JSON property order. */
export function parseCommandRequest(value: unknown): CommandRequest {
  const request = record(value, ['operationId', 'command'], ['guideRunId']);
  const operationId = parseId(request.operationId, 'Operação', 'operationId');
  const raw = request.command;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new DomainError('VALIDATION_ERROR', 'Comando inválido.', { field: 'command', retryable: false });
  const type = (raw as Record<string, unknown>).type;
  const opName = typeof type === 'string' && type.length > 0 ? `command:${type}` : 'command';
  try {
    return parseCommandInner(request, operationId, raw as Record<string, unknown>, type);
  } catch (err) {
    if (err instanceof DomainError && !err.operation) {
      throw new DomainError(err.code, err.message, {
        field: err.field,
        operation: opName,
        retryable: err.retryable,
      });
    }
    throw err;
  }
}
function parseCommandInner(
  request: Record<string, unknown>,
  operationId: string,
  raw: Record<string, unknown>,
  type: unknown,
): CommandRequest {
  const extension = parseProjectDevelopmentCommand(raw) ?? parseTreatmentCommand(raw) ?? parseAdvancedStudiesCommand(raw) ?? parseGoalCommand(raw) ?? parseAutomationCommand(raw) ?? parsePortabilityCommand(raw) ?? parseFollowupCommand(raw) ?? parseCalendarEventCommand(raw) ?? parseSettingsCommand(raw) ?? parseHealthCommand(raw) ??parseFocusCommand(raw) ?? parseRoutineCommand(raw) ?? parseFinanceCommand(raw) ?? parseDayPlanCommand(raw) ?? parseNoticeCommand(raw) ?? parseKnowledgeCommand(raw) ?? parseStudiesCommand(raw) ?? parseProjectPreparation(raw) ?? parsePreparationResource(raw) ?? parseProjectDepth(raw) ?? parseTaskDepth(raw) ?? parseProjectDiscard(raw);
  if (extension)
    return {
      operationId,
      command: extension,
      ...(request.guideRunId === undefined
        ? {}
        : { guideRunId: parseId(request.guideRunId, 'Percurso', 'guideRunId') }),
    };
  if (typeof type !== 'string' || !Object.hasOwn(commandFields, type))
    throw new DomainError('VALIDATION_ERROR', 'Comando desconhecido.', { field: 'command.type', retryable: false });
  const fields = commandFields[type as Command['type']];
  const optional =
    type === 'project.create'
      ? ['outcome', 'details']
      : type === 'project.update'
        ? ['name', 'outcome']
        : type === 'activity.update'
          ? ['kind', 'note']
          : type === 'task.progress'
            ? ['resolveChecklist']
          : type === 'task.delete'
            ? ['cascade']
          : type === 'task.create'
            ? [
                'projectId',
                'priority',
                'dueDate',
                'estimateMinutes',
                'parentTaskId',
                'dependencyIds',
                'plannedDate',
                'inbox',
              ]
            : [];
  const command = record(
    raw,
    ['type', 'scope', ...fields.filter((key) => !optional.includes(key))],
    optional,
  );
  if (
    type !== 'task.create' &&
    type !== 'project.create' &&
    type !== 'task.progress' &&
    type !== 'task.delete' &&
    optional.length &&
    !optional.some((key) => Object.hasOwn(command, key))
  )
    throw new DomainError('VALIDATION_ERROR', 'Informe ao menos um campo para alterar.');
  const parsed: Record<string, unknown> = { type, scope: parseScope(command.scope) };
  for (const key of fields) {
    if (type === 'task.create' && key === 'projectId' && !Object.hasOwn(command, key)) {
      parsed.projectId = null;
      continue;
    }
    if (optional.includes(key) && !Object.hasOwn(command, key)) continue;
    const value = command[key];
    if (
      key === 'projectId' &&
      (type === 'task.create' || type === 'task.move' || type.startsWith('followup.')) &&
      value === null
    )
      parsed[key] = null;
    else if (
      key === 'parentTaskId' ||
      key === 'destinationStageId' ||
      (key === 'stageId' && type === 'task.stage')
    )
      parsed[key] =
        value === null
          ? null
          : parseId(value, key === 'parentTaskId' ? 'Tarefa principal' : 'Etapa', key);
    else if (key === 'resolveChecklist') {
      if (typeof value !== 'boolean')
        throw new DomainError('VALIDATION_ERROR', 'Resolução do checklist deve ser verdadeiro ou falso.', { field: key, retryable: false });
      parsed[key] = value;
    } else if (key === 'inbox') {
      if (typeof value !== 'boolean')
        throw new DomainError('VALIDATION_ERROR', 'Entrada deve ser verdadeiro ou falso.', { field: key, retryable: false });
      parsed[key] = value;
    } else if (key === 'cascade') {
      if (typeof value !== 'boolean')
        throw new DomainError('VALIDATION_ERROR', 'Cascata deve ser verdadeiro ou falso.', { field: key, retryable: false });
      parsed[key] = value;
    } else if (key === 'dueDate' || key === 'externalDueDate' || key === 'plannedDate')
      parsed[key] = parseCivilDate(value, key);
    else if (key === 'nextCheckDate') parsed[key] = requiredDueDate(value, key);
    else if (key === 'intervalDays') {
      if (!followupIntervals.includes(value as never))
        throw new DomainError('VALIDATION_ERROR', 'Escolha 3, 5, 7, 15 ou 30 dias.', { field: key, retryable: false });
      parsed[key] = value;
    } else if (key === 'status') {
      if (
        typeof value !== 'string' ||
        !(
          type === 'milestone.update' ? ['pending', 'achieved'] : ['active', 'paused', 'resolved']
        ).includes(value)
      )
        throw new DomainError(
          'VALIDATION_ERROR',
          type === 'milestone.update'
            ? 'Situação do marco inválida.'
            : 'Situação do acompanhamento inválida.',
          { field: key, retryable: false },
        );
      parsed[key] = value;
    } else if (key === 'priority') {
      if (!taskPriorities.includes(value as never))
        throw new DomainError('VALIDATION_ERROR', 'Prioridade inválida.', { field: key, retryable: false });
      parsed[key] = value;
    } else if (key === 'estimateMinutes') {
      if (value !== null && integer(value, 'Estimativa', 1, key) > 10080)
        throw new DomainError('VALIDATION_ERROR', 'A estimativa deve ter até 10080 minutos.', { field: key, retryable: false });
      parsed[key] = value;
    } else if (key === 'dependencyIds') {
      if (!Array.isArray(value) || value.length > 100)
        throw new DomainError('VALIDATION_ERROR', 'Escolha até 100 dependências.', { field: key, retryable: false });
      const ids = value.map((id) => parseId(id, 'Dependência', key)).sort();
      if (new Set(ids).size !== ids.length)
        throw new DomainError('VALIDATION_ERROR', 'Dependências repetidas.', { field: key, retryable: false });
      parsed[key] = ids;
    } else if (key.endsWith('Id')) parsed[key] = parseId(value, key, key);
    else if (key === 'expectedVersion') parsed[key] = integer(value, 'Versão', 1, key);
    else if (key === 'position') parsed[key] = integer(value, 'Posição', 0, key);
    else if (key === 'name')
      parsed[key] = text(
        value,
        type.startsWith('stage.') ? 'Nome da etapa' : 'Nome do projeto',
        type.startsWith('stage.') ? 100 : 120,
        true,
        false,
        key,
      );
    else if (key === 'outcome') parsed[key] = text(value, 'Resultado desejado', 2000, false, true, key);
    else if (key === 'details') parsed[key] = parseProjectCreateDetails(value);
    else if (key === 'title')
      parsed[key] = text(
        value,
        type.startsWith('milestone.') ? 'Título do marco' : 'Título da tarefa',
        type.startsWith('milestone.') ? 160 : 180,
        true,
        false,
        key,
      );
    else if (key === 'criteria' || key === 'evidence')
      parsed[key] = text(value, key === 'criteria' ? 'Critério' : 'Evidência', 2000, false, true, key);
    else if (key === 'kind') {
      if (value !== 'progress' && value !== 'complete')
        throw new DomainError('VALIDATION_ERROR', 'Tipo de progresso inválido.', { field: key, retryable: false });
      parsed[key] = value;
    } else if (key === 'note')
      parsed[key] = text(
        value,
        'Registro de progresso',
        2000,
        type === 'task.progress' && command.kind === 'progress',
        true,
        key,
      );
  }
  if (type === 'milestone.update')
    assertMilestone(
      parsed as unknown as { status: 'pending' | 'achieved'; criteria: string; evidence: string },
    );
  return {
    operationId,
    command: parsed as unknown as Command,
    ...(request.guideRunId === undefined
      ? {}
      : { guideRunId: parseId(request.guideRunId, 'Percurso') }),
  };
}
export function parseOnboardingAction(value: unknown): OnboardingActionRequest {
  const input = record(
    value,
    ['operationId', 'scope', 'expectedRevision', 'action'],
    ['observedWorkspaceRevision'],
  );
  if (!['start', 'pause', 'resume', 'defer', 'finish'].includes(String(input.action)))
    throw new DomainError('VALIDATION_ERROR', 'Ação do percurso inválida.');
  return {
    operationId: parseId(input.operationId, 'Operação'),
    scope: parseScope(input.scope),
    expectedRevision: integer(input.expectedRevision, 'Revisão'),
    action: input.action as OnboardingActionRequest['action'],
    ...(input.observedWorkspaceRevision === undefined
      ? {}
      : {
          observedWorkspaceRevision: integer(input.observedWorkspaceRevision, 'Revisão observada'),
        }),
  };
}
export function nextTaskStatus(
  status: TaskStatus,
  version: number,
  expectedVersion: number,
  kind: 'progress' | 'complete',
): TaskStatus {
  if (version !== expectedVersion)
    throw new DomainError(
      'VERSION_CONFLICT',
      'Esta tarefa foi atualizada em outra janela. Confira a versão atual antes de salvar novamente.',
    );
  if (status === 'completed')
    throw new DomainError(
      'TASK_COMPLETED',
      'Esta tarefa já está concluída. O histórico foi preservado.',
    );
  return kind === 'complete' ? 'completed' : 'in_progress';
}
export { selectTasks, groupTasksByStatus, parseTaskCollection } from './tasks';

export {
  emptyTaskPlan,
  parseCivilDate,
  taskPriorities,
  assertTaskGraph,
  taskBlockers,
  assertTaskAction,
} from './task-planning';

export { taskCalendar } from './task-calendar';

export { projectExecution } from './project-execution';
import { assertMilestone } from './project-structure';
export { assertMilestone, assertStageProject } from './project-structure';
import { requiredDueDate, followupIntervals, parseFollowupCommand } from './followups';
export {
  requiredDueDate,
  followupIntervals,
  profileDay,
  nextCheckDay,
  followupUnits,
  followupModes,
  followupCheckActions,
  intervalDaysOf,
  nextFollowupCheck,
  stepFrom,
  isFollowupCheck,
  parseCivilTime,
} from './followups';
export type { CivilMoment } from './followups';
import { parseProjectDepth, parseProjectCreateDetails } from './project-depth';
export { parseProjectCreateDetails } from './project-depth';
import { parseProjectPreparation } from './project-preparation';
import { parsePreparationResource } from './preparation-resources';
export * from './project-preparation';
export * from './preparation-resources';
export { emptyTaskDetails } from './task-depth';
import { parseTaskDepth } from './task-depth';
import { parseProjectDiscard } from './project-discard';
export * from './project-discard';
import { parseKnowledgeCommand } from './knowledge';
import { parseStudiesCommand } from './studies';
import { parseDayPlanCommand } from './day-plan';
import { parseCalendarEventCommand } from './calendar-events';
export * from './calendar-events';
export * from './planner';
import { parseNoticeCommand } from './notices';
export * from './notices';
import { parseFinanceCommand } from './finance';
import { parseRoutineCommand } from './routine';
import { parseFocusCommand } from './focus';
import { parseHealthCommand } from './health';
import { parseSettingsCommand } from './settings';
import { parseAdvancedStudiesCommand } from './advanced-studies';
export * from './advanced-studies';
import { parsePortabilityCommand } from './portability';
import { parseAutomationCommand } from './automations';
import { parseGoalCommand } from './goals';
import { parseProjectDevelopmentCommand } from './project-development';
export * from './project-development';
export * from './goals';
export * from './automations';
export * from './portability';
export * from './time';
export * from './settings';
export * from './knowledge';
export * from './studies';
export * from './day-plan';
export * from './rest-calendar';
export * from './finance';
export * from './routine';
export * from './focus';
export * from './health';
export * from './atena';
export * from './study-cards-io';
export * from './study-planner';

import { parseTreatmentCommand } from './treatments';
export * from './treatments';
export * from './treatment-need';
