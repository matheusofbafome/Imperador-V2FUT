import type { Task, TaskPlan, TaskPriority } from '@imperador/contracts';
import { DomainError } from './index';

export const taskPriorities: readonly TaskPriority[] = ['none', 'low', 'normal', 'high', 'urgent'];
export const emptyTaskPlan = (): TaskPlan => ({
  priority: 'none',
  dueDate: null,
  estimateMinutes: null,
  parentTaskId: null,
  dependencyIds: [],
});
export function parseCivilDate(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000'))
    throw new DomainError('VALIDATION_ERROR', 'Informe um prazo válido, com ano, mês e dia.');
  const parsed = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value)
    throw new DomainError('VALIDATION_ERROR', 'Esta data não existe no calendário.');
  return value;
}
/** Includes the implicit parent -> child completion requirement in cycle detection. */
export function assertTaskGraph(tasks: readonly Task[]): void {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const edges = new Map(tasks.map((task) => [task.id, [...task.dependencyIds]]));
  const parents = new Set(tasks.map((task) => task.parentTaskId).filter(Boolean));
  for (const task of tasks) {
    if (task.parentTaskId) {
      const parent = byId.get(task.parentTaskId);
      if (!parent || parent.scope !== task.scope)
        throw new DomainError('NOT_FOUND', 'Tarefa principal não encontrada neste âmbito.');
      if (parent.id === task.id || parent.parentTaskId || parents.has(task.id))
        throw new DomainError(
          'DEPENDENCY_CONFLICT',
          'Subtarefas aceitam um nível. Escolha uma tarefa principal sem pai.',
        );
      if (parent.projectId !== task.projectId)
        throw new DomainError(
          'DEPENDENCY_CONFLICT',
          'A subtarefa e sua tarefa principal devem pertencer ao mesmo projeto. Desvincule antes de mover.',
        );
      edges.get(parent.id)!.push(task.id);
    }
    for (const id of task.dependencyIds) {
      const other = byId.get(id);
      if (!other || other.scope !== task.scope)
        throw new DomainError('NOT_FOUND', 'Dependência não encontrada neste âmbito.');
    }
  }
  // Iterative Kahn traversal avoids call-stack limits on large chains.
  const degree = new Map(tasks.map((task) => [task.id, 0]));
  for (const ids of edges.values()) for (const id of ids) degree.set(id, degree.get(id)! + 1);
  const queue = [...degree].filter(([, n]) => n === 0).map(([id]) => id);
  for (let cursor = 0; cursor < queue.length; cursor++)
    for (const id of edges.get(queue[cursor])!) {
      const remaining = degree.get(id)! - 1;
      degree.set(id, remaining);
      if (!remaining) queue.push(id);
    }
  if (queue.length !== tasks.length)
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      'Esta relação criaria um ciclo entre tarefas, subtarefas ou dependências.',
    );
}
export function taskBlockers(task: Task, tasks: readonly Task[], completion = false): Task[] {
  const ids = new Set(task.dependencyIds);
  return tasks.filter(
    (other) =>
      other.status !== 'completed' &&
      (ids.has(other.id) ||
        (completion && other.parentTaskId === task.id && other.status !== 'cancelled')),
  );
}
export function assertTaskAction(task: Task, tasks: readonly Task[], completion: boolean): void {
  if (task.archivedAt || task.status === 'cancelled')
    throw new DomainError(
      'INVALID_STATE',
      'Restaure ou reative a tarefa antes de registrar progresso.',
    );
  const blockers = taskBlockers(task, tasks, completion);
  if (blockers.length)
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      `Resolva primeiro: ${blockers
        .slice(0, 3)
        .map((item) => item.title)
        .join('; ')}${blockers.length > 3 ? '…' : ''}.`,
    );
}
