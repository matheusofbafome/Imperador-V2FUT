import type { Task, TaskCollection, TaskStatus, TaskPriority } from '@imperador/contracts';
import { DomainError } from './index';

export function parseTaskCollection(value: unknown): TaskCollection {
  if (value !== 'all' && value !== 'standalone' && value !== 'project')
    throw new DomainError('VALIDATION_ERROR', 'Coleção de tarefas inválida.');
  return value;
}

/** Projections retain the original records and their order; they never create state. */
export function selectTasks(
  tasks: readonly Task[],
  filters: {
    collection?: TaskCollection;
    status?: TaskStatus | 'all';
    projectId?: string;
    query?: string;
    priority?: TaskPriority | 'all';
  } = {},
): Task[] {
  return tasks.filter(
    (task) =>
      (filters.collection !== 'standalone' || task.projectId === null) &&
      (filters.collection !== 'project' || task.projectId !== null) &&
      (!filters.status || filters.status === 'all' || task.status === filters.status) &&
      (!filters.projectId || task.projectId === filters.projectId) &&
      (!filters.priority || filters.priority === 'all' || task.priority === filters.priority) &&
      (!filters.query?.trim() ||
        task.title
          .normalize('NFD')
          .replace(/\p{M}/gu, '')
          .toLocaleLowerCase('pt-BR')
          .includes(
            filters.query.trim().normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR'),
          )),
  );
}

export function groupTasksByStatus(tasks: readonly Task[]): Record<TaskStatus, Task[]> {
  const groups: Record<TaskStatus, Task[]> = {
    inbox: [],
    open: [],
    in_progress: [],
    waiting: [],
    completed: [],
    cancelled: [],
  };
  for (const task of tasks) groups[task.status].push(task);
  return groups;
}
