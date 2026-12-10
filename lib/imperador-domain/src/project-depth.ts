import type {
  ProjectCompletionDecision,
  ProjectCreateDetails,
  ProjectDepthCommand,
  ProjectPending,
  ProjectRelation,
  ProjectRelationType,
  ProjectTargetPrecision,
} from '@imperador/contracts';
import { DomainError, integer, parseId, parseScope, record, text } from './index';
import { parseCivilDate } from './task-planning';
import { parseProjectTemplateContent } from './project-templates';

const detailFields = [
  'criteria',
  'description',
  'lifecycle',
  'targetPrecision',
  'targetValue',
] as const;
/** Creation and later organization share one strict, side-effect-free authority. */
export function parseProjectCreateDetails(value: unknown): ProjectCreateDetails {
  const raw = record(value, detailFields);
  if (typeof raw.lifecycle !== 'string' || !['planned', 'active', 'paused', 'abandoned'].includes(raw.lifecycle))
    throw new DomainError(
      'VALIDATION_ERROR',
      'Use a revisão de conclusão ou a ação de reabrir para mudar uma conclusão.',
    );
  if (
    typeof raw.targetPrecision !== 'string' ||
    !['none', 'day', 'month', 'year'].includes(raw.targetPrecision)
  )
    throw new DomainError('VALIDATION_ERROR', 'Precisão de meta inválida.');
  projectTargetBoundary(raw.targetPrecision as ProjectTargetPrecision, raw.targetValue);
  return {
    criteria: text(raw.criteria, 'Critério', 2000, false),
    description: text(raw.description, 'Contexto', 2000, false),
    lifecycle: raw.lifecycle as ProjectCreateDetails['lifecycle'],
    targetPrecision: raw.targetPrecision as ProjectTargetPrecision,
    targetValue: raw.targetValue as string | null,
  };
}

const fields = {
  'project.configure': ['projectId', 'expectedVersion', ...detailFields],
  'project.complete': [
    'projectId',
    'expectedVersion',
    'reviewRevision',
    'criteriaChecked',
    'evidence',
    'acknowledgePending',
  ],
  'project.reopen': ['projectId', 'expectedVersion'],
  'project.archive': ['projectId', 'expectedVersion', 'reviewRevision'],
  'project.restore': ['projectId', 'expectedVersion'],
  'project.relation.create': ['projectId', 'expectedVersion', 'toProjectId', 'relationType'],
  'project.relation.delete': ['relationId', 'expectedVersion'],
  'project.structure.apply': [
    'projectId',
    'expectedVersion',
    'sourceProjectId',
    'reviewRevision',
    'stageIds',
    'milestoneIds',
  ],
  'projectTemplate.save': ['projectId', 'expectedVersion', 'name', 'description'],
  'projectTemplate.delete': ['templateId', 'expectedVersion'],
  'projectTemplate.update': ['templateId', 'expectedVersion', 'name', 'description', 'content'],
  'projectTemplate.archive': ['templateId', 'expectedVersion'],
  'projectTemplate.restore': ['templateId', 'expectedVersion'],
} as const;
/** Optional fields keep older clients (and their idempotency hashes) unchanged. */
const optionalFields: Partial<Record<keyof typeof fields, readonly string[]>> = {
  'project.complete': ['decisions', 'simple', 'bulkDecision'],
  'project.restore': ['reviewRevision'],
  'project.relation.create': ['strength'],
  'project.archive': ['taskHandling'],
};
const taskDecisions = ['complete', 'move', 'archive', 'keep'] as const;
const milestoneDecisions = ['achieve', 'keep'] as const;
/** One explicit decision per pending item; `keep` demands a justification. */
export function parseCompletionDecisions(value: unknown): ProjectCompletionDecision[] {
  if (!Array.isArray(value) || value.length > 400)
    throw new DomainError('VALIDATION_ERROR', 'Envie até 400 decisões de pendências.');
  const seen = new Set<string>();
  return value.map((item) => {
    const raw = record(item, ['kind', 'id', 'action', 'targetProjectId', 'note']);
    if (raw.kind !== 'task' && raw.kind !== 'milestone')
      throw new DomainError('VALIDATION_ERROR', 'Cada decisão trata uma tarefa ou um marco.');
    const id = parseId(raw.id, 'Pendência');
    if (seen.has(id))
      throw new DomainError('VALIDATION_ERROR', 'Decida uma única vez sobre cada pendência.');
    seen.add(id);
    const allowed: readonly string[] = raw.kind === 'task' ? taskDecisions : milestoneDecisions;
    if (typeof raw.action !== 'string' || !allowed.includes(raw.action))
      throw new DomainError(
        'VALIDATION_ERROR',
        raw.kind === 'task'
          ? 'Para cada tarefa escolha concluir, mover, arquivar ou manter aberta.'
          : 'Para cada marco escolha alcançar ou manter pendente.',
      );
    const targetProjectId =
      raw.targetProjectId === null ? null : parseId(raw.targetProjectId, 'Projeto de destino');
    if (targetProjectId !== null && raw.action !== 'move')
      throw new DomainError('VALIDATION_ERROR', 'Só a decisão de mover usa projeto de destino.');
    const note = text(raw.note, 'Justificativa', 2000, false);
    if (raw.action === 'keep' && Array.from(note).length < 3)
      throw new DomainError(
        'VALIDATION_ERROR',
        'Justifique, em pelo menos 3 caracteres, por que a pendência continua aberta.',
      );
    return { kind: raw.kind, id, action: raw.action, targetProjectId, note } as ProjectCompletionDecision;
  });
}
export function isProjectDepth(value: unknown): value is ProjectDepthCommand {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof (value as Record<string, unknown>).type === 'string' &&
    Object.hasOwn(fields, (value as Record<string, string>).type)
  );
}
export function parseProjectDepth(value: unknown): ProjectDepthCommand | null {
  if (!isProjectDepth(value)) return null;
  const raw = record(value, ['type', 'scope', ...fields[value.type]], optionalFields[value.type]);
  const parsed: Record<string, unknown> = { type: raw.type, scope: parseScope(raw.scope) };
  if (value.type === 'project.configure')
    return {
      type: 'project.configure',
      scope: parsed.scope as ProjectDepthCommand['scope'],
      projectId: parseId(raw.projectId, 'Registro'),
      expectedVersion: integer(raw.expectedVersion, 'Versão', 1),
      ...parseProjectCreateDetails(Object.fromEntries(detailFields.map((key) => [key, raw[key]]))),
    };
  for (const key of fields[value.type]) {
    const item = raw[key];
    if (key.endsWith('Ids')) {
      if (!Array.isArray(item) || item.length > 200)
        throw new DomainError('VALIDATION_ERROR', 'Escolha até 200 registros de cada tipo.');
      const ids = item.map((id) => parseId(id, 'Registro selecionado')).sort();
      if (new Set(ids).size !== ids.length)
        throw new DomainError('VALIDATION_ERROR', 'A seleção contém registros repetidos.');
      parsed[key] = ids;
    } else if (key.endsWith('Id')) parsed[key] = parseId(item, 'Registro');
    else if (key === 'expectedVersion') parsed[key] = integer(item, 'Versão', 1);
    else if (key === 'reviewRevision') parsed[key] = integer(item, 'Revisão');
    else if (key === 'criteriaChecked' || key === 'acknowledgePending') {
      if (typeof item !== 'boolean')
        throw new DomainError('VALIDATION_ERROR', 'A confirmação deve ser verdadeira ou falsa.');
      parsed[key] = item;
    } else if (key === 'name') {
      parsed[key] = text(item, 'Nome do molde', 120, true, false);
    } else if (key === 'description') {
      parsed[key] = text(item, 'Descrição do molde', 2000, false);
    } else if (key === 'content') {
      parsed[key] = parseProjectTemplateContent(item);
    } else if (key === 'relationType') {
      if (typeof item !== 'string' || !['depends_on', 'parent_of', 'related_to'].includes(item))
        throw new DomainError('VALIDATION_ERROR', 'Tipo de relação inválido.');
      parsed[key] = item;
    } else parsed[key] = text(item, 'Evidência', 2000, raw.simple !== true);
  }
  if (value.type === 'project.complete' && Object.hasOwn(raw, 'decisions'))
    parsed.decisions = parseCompletionDecisions(raw.decisions);
  if (value.type === 'project.complete' && Object.hasOwn(raw, 'simple')) {
    if (typeof raw.simple !== 'boolean')
      throw new DomainError('VALIDATION_ERROR', 'A conclusão simples deve ser verdadeira ou falsa.');
    parsed.simple = raw.simple;
  }
  if (value.type === 'project.complete' && Object.hasOwn(raw, 'bulkDecision')) {
    if (Object.hasOwn(raw, 'decisions'))
      throw new DomainError('VALIDATION_ERROR', 'Use decisões individuais ou uma decisão em lote, não ambas.');
    const bulk = record(raw.bulkDecision, ['action', 'note']);
    if (!['complete', 'archive', 'keep'].includes(bulk.action as string))
      throw new DomainError('VALIDATION_ERROR', 'Decisão em lote inválida.');
    const note = text(bulk.note, 'Justificativa', 2000, false);
    if (bulk.action === 'keep' && Array.from(note).length < 3)
      throw new DomainError('VALIDATION_ERROR', 'Justifique uma única vez, em pelo menos 3 caracteres, por que as pendências continuam abertas.');
    parsed.bulkDecision = { action: bulk.action, note };
  }
  if (value.type === 'project.archive' && Object.hasOwn(raw, 'taskHandling')) {
    if (!['keep', 'detach', 'archive'].includes(raw.taskHandling as string))
      throw new DomainError('VALIDATION_ERROR', 'Escolha manter, tornar avulsas ou arquivar as tarefas.');
    parsed.taskHandling = raw.taskHandling;
  }
  if (value.type === 'project.relation.create' && Object.hasOwn(raw, 'strength')) {
    if (raw.strength !== 'required' && raw.strength !== 'recommended')
      throw new DomainError('VALIDATION_ERROR', 'Força da dependência inválida.');
    parsed.strength = raw.strength;
  }
  if (value.type === 'project.restore' && Object.hasOwn(raw, 'reviewRevision'))
    parsed.reviewRevision = integer(raw.reviewRevision, 'Revisão');
  if (
    value.type === 'project.structure.apply' &&
    !(parsed.stageIds as string[]).length &&
    !(parsed.milestoneIds as string[]).length
  )
    throw new DomainError('VALIDATION_ERROR', 'Selecione uma etapa ou um marco para reutilizar.');
  return parsed as unknown as ProjectDepthCommand;
}

/** Boundary is a comparison aid; the stored month/year never becomes a civil deadline. */
export function projectTargetBoundary(
  precision: ProjectTargetPrecision,
  value: unknown,
): string | null {
  if (precision === 'none') {
    if (value !== null)
      throw new DomainError('VALIDATION_ERROR', 'Uma meta sem data deve ter valor nulo.');
    return null;
  }
  if (precision === 'day') {
    const day = parseCivilDate(value);
    if (!day) throw new DomainError('VALIDATION_ERROR', 'Informe o dia da meta.');
    return day;
  }
  if (typeof value !== 'string' || value.slice(0, 4) === '0000')
    throw new DomainError('VALIDATION_ERROR', 'Meta inválida.');
  if (precision === 'year' && /^[0-9]{4}$/.test(value)) return `${value}-12-31`;
  if (precision === 'month' && /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(value)) {
    const year = Number(value.slice(0, 4)),
      month = Number(value.slice(5));
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
    return `${value}-${days}`;
  }
  throw new DomainError('VALIDATION_ERROR', 'A meta deve corresponder à precisão escolhida.');
}
export function assertProjectCompletion(
  criteria: string,
  pending: ProjectPending,
  command: Pick<
    Extract<ProjectDepthCommand, { type: 'project.complete' }>,
    'criteriaChecked' | 'evidence' | 'acknowledgePending' | 'simple'
  >,
  outsideTargetCount = 0,
  continuingCount = 0,
): void {
  if (!command.simple && (!criteria.trim() || !command.criteriaChecked || !command.evidence.trim()))
    throw new DomainError(
      'VALIDATION_ERROR',
      'Verifique o critério e registre a evidência da conclusão.',
    );
  if (
    (Object.values(pending).some((value) => value > 0) ||
      outsideTargetCount > 0 ||
      continuingCount > 0) &&
    !command.acknowledgePending
  )
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      'Reconheça as pendências, os currículos incompletos, as datas fora da meta e a suspensão de programas e acompanhamentos antes de concluir.',
    );
}
export function assertProjectRelation(
  relations: Pick<ProjectRelation, 'fromProjectId' | 'toProjectId' | 'type'>[],
  from: string,
  to: string,
  type: ProjectRelationType,
): void {
  if (from === to)
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      'Um projeto não pode se relacionar consigo mesmo.',
    );
  if (
    relations.some(
      (row) =>
        row.type === type &&
        ((row.fromProjectId === from && row.toProjectId === to) ||
          (type === 'related_to' && row.fromProjectId === to && row.toProjectId === from)),
    )
  )
    throw new DomainError('DEPENDENCY_CONFLICT', 'Esta relação já existe.');
  if (type === 'related_to') return;
  const adjacency = new Map<string, string[]>();
  for (const row of relations.filter((row) => row.type === type))
    adjacency.set(row.fromProjectId, [
      ...(adjacency.get(row.fromProjectId) ?? []),
      row.toProjectId,
    ]);
  const stack = [to],
    visited = new Set<string>();
  while (stack.length) {
    const current = stack.pop()!;
    if (current === from)
      throw new DomainError('DEPENDENCY_CONFLICT', 'Esta relação criaria um ciclo.');
    if (visited.has(current)) continue;
    visited.add(current);
    stack.push(...(adjacency.get(current) ?? []));
  }
}
