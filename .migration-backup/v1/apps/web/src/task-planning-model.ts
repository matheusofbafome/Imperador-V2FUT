// TAR-03: modelo puro do planejamento integrado. Uma única tela edita título, situação, projeto,
// etapa, prioridade, prazo, dia/horário planejados, estimativa e dependências; cada mudança vira
// o comando de domínio que já existe (task.update/move/stage/configure/details/state).
import type { Command, Scope, Task, TaskPlan, TaskStatus } from '@imperador/contracts';
import { DomainError, parseCivilDate } from '@imperador/domain';

export interface IntegratedDraft {
  title: string;
  projectId: string | null;
  stageId: string | null;
  /** Concluída não muda aqui (reabrir é outro gesto); a Entrada nasce proposta como "A fazer". */
  status: TaskStatus;
  waitingReason: string;
  priority: TaskPlan['priority'];
  due: string;
  estimate: string;
  parent: string | null;
  dependencies: string[];
  plannedDate: string;
  plannedTime: string;
  dueTime: string;
}

const civilLabel = (value: string | null | undefined) => (value ? value.split('-').reverse().join('/') : '');
const toCivil = (value: string): string | null => {
  const text = value.trim();
  if (!text) return null;
  return parseCivilDate(/^\d{2}\/\d{2}\/\d{4}$/.test(text) ? text.split('/').reverse().join('-') : text);
};

export function integratedDraft(task: Task): IntegratedDraft {
  return {
    title: task.title,
    projectId: task.projectId,
    stageId: task.stageId,
    status: task.status === 'inbox' ? 'open' : task.status,
    waitingReason: task.waitingReason ?? '',
    priority: task.priority,
    due: civilLabel(task.dueDate),
    estimate: task.estimateMinutes === null ? '' : String(task.estimateMinutes),
    parent: task.parentTaskId,
    dependencies: task.dependencyIds ?? [],
    plannedDate: civilLabel(task.plannedDate),
    plannedTime: task.plannedTime ?? '',
    dueTime: task.dueTime ?? '',
  };
}

export const draftKeys = Object.keys(integratedDraft({
  title: '', projectId: null, stageId: null, status: 'open', waitingReason: '', priority: 'none',
  dueDate: null, estimateMinutes: null, parentTaskId: null, dependencyIds: [], plannedDate: null,
  plannedTime: null, dueTime: null,
} as unknown as Task)) as Array<keyof IntegratedDraft>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const draftDirty = (base: IntegratedDraft, draft: IntegratedDraft) => !same(base, draft);

/**
 * Mescla o rascunho com a versão atual da tarefa campo a campo: o que a pessoa não tocou se
 * atualiza; o que ela editou e mudou também por fora é conflito (preserva a escolha dela).
 */
export function mergeIntegrated(base: IntegratedDraft, draft: IntegratedDraft, current: IntegratedDraft) {
  const merged = { ...draft };
  const conflicts: Array<keyof IntegratedDraft> = [];
  for (const key of draftKeys) {
    const edited = !same(draft[key], base[key]);
    const outside = !same(current[key], base[key]);
    if (!edited) Object.assign(merged, { [key]: current[key] });
    else if (outside && !same(draft[key], current[key])) conflicts.push(key);
  }
  return { draft: merged, base: current, conflicts };
}

export const draftFieldLabels: Record<keyof IntegratedDraft, string> = {
  title: 'Título',
  projectId: 'Projeto',
  stageId: 'Etapa',
  status: 'Situação',
  waitingReason: 'Motivo da espera',
  priority: 'Prioridade',
  due: 'Prazo',
  estimate: 'Estimativa',
  parent: 'Tarefa principal',
  dependencies: 'Dependências',
  plannedDate: 'Dia planejado',
  plannedTime: 'Início planejado',
  dueTime: 'Horário limite',
};

export interface PlannedStep {
  label: string;
  build(expectedVersion: number): Command;
}

/**
 * Passos ordenados e idempotentes por campo. Cada comando válido incrementa a versão da tarefa em
 * 1, então o executor encadeia `version + índice`. A ordem respeita o domínio: o projeto muda antes
 * da etapa/pai; o plano antes do horário (que exige dia e estimativa); a situação por último.
 */
export function integratedSteps(
  task: Task,
  draft: IntegratedDraft,
  scope: Scope,
  siblingsInDestination: number,
): PlannedStep[] {
  const steps: PlannedStep[] = [];
  const target = { scope, taskId: task.id };
  const title = draft.title.trim();
  if (!title) throw new DomainError('VALIDATION_ERROR', 'O título não pode ficar vazio.');
  if (title !== task.title)
    steps.push({ label: 'Título', build: (expectedVersion) => ({ type: 'task.update', ...target, expectedVersion, title }) });
  const moved = draft.projectId !== task.projectId;
  if (moved)
    steps.push({
      label: 'Projeto',
      build: (expectedVersion) => ({
        type: 'task.move',
        ...target,
        expectedVersion,
        projectId: draft.projectId,
        position: siblingsInDestination,
      }),
    });
  const stageNow = moved ? null : task.stageId;
  if (draft.projectId && draft.stageId !== stageNow)
    steps.push({
      label: 'Etapa',
      build: (expectedVersion) => ({ type: 'task.stage', ...target, expectedVersion, stageId: draft.stageId }),
    });
  const estimateText = draft.estimate.trim();
  if (estimateText && !/^\d+$/.test(estimateText))
    throw new DomainError('VALIDATION_ERROR', 'Informe a estimativa em minutos inteiros.');
  const plan: TaskPlan = {
    priority: draft.priority,
    dueDate: toCivil(draft.due),
    estimateMinutes: estimateText ? Number(estimateText) : null,
    parentTaskId: draft.parent,
    dependencyIds: draft.dependencies,
  };
  const planChanged =
    plan.priority !== task.priority ||
    plan.dueDate !== task.dueDate ||
    plan.estimateMinutes !== task.estimateMinutes ||
    plan.parentTaskId !== task.parentTaskId ||
    !same(plan.dependencyIds, task.dependencyIds ?? []);
  if (planChanged)
    steps.push({
      label: 'Planejamento',
      build: (expectedVersion) => ({ type: 'task.configure', ...target, expectedVersion, ...plan }),
    });
  const plannedDate = toCivil(draft.plannedDate);
  const plannedTime = plannedDate ? draft.plannedTime.trim() || null : null;
  const dueTime = draft.dueTime.trim() || null;
  if (
    plannedDate !== (task.plannedDate ?? null) ||
    plannedTime !== (task.plannedTime ?? null) ||
    dueTime !== (task.dueTime ?? null)
  )
    steps.push({
      label: 'Dia e horário',
      build: (expectedVersion) => ({
        type: 'task.details',
        ...target,
        expectedVersion,
        dueKind: task.dueKind ?? 'unspecified',
        dueSource: task.dueSource ?? '',
        dueTime,
        plannedDate,
        plannedTime,
        planningFlexible: plannedDate ? (task.planningFlexible ?? false) : false,
        restDayException: plannedDate ? (task.restDayException ?? '') : '',
      }),
    });
  const statusChanged = draft.status !== task.status && task.status !== 'completed';
  const reasonChanged = draft.status === 'waiting' && draft.waitingReason.trim() !== (task.waitingReason ?? '');
  if ((statusChanged || reasonChanged) && draft.status !== 'completed') {
    if (draft.status === 'waiting' && !draft.waitingReason.trim())
      throw new DomainError('VALIDATION_ERROR', 'Diga o que a tarefa aguarda.');
    steps.push({
      label: 'Situação',
      build: (expectedVersion) => ({
        type: 'task.state',
        ...target,
        expectedVersion,
        status: draft.status as 'inbox' | 'open' | 'in_progress' | 'waiting' | 'cancelled',
        waitingReason: draft.status === 'waiting' ? draft.waitingReason.trim() : '',
      }),
    });
  }
  return steps;
}
