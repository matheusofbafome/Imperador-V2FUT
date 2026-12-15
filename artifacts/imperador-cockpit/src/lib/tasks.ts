import type {
  Command,
  Project,
  Scope,
  Task,
  TaskDateFilter,
  TaskPriority,
  WorkspaceState,
} from '@imperador/contracts';

export const priorityRank: Record<TaskPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3, none: 4 };
export const isOpen = (t: Task) => t.status !== 'completed' && t.status !== 'cancelled' && !t.archivedAt;
export const kanbanStatuses: readonly Task['status'][] = [
  'inbox',
  'open',
  'in_progress',
  'waiting',
];

export function kanbanVisibleTasks(tasks: readonly Task[]): Task[] {
  return tasks.filter(
    (task) => !task.archivedAt && kanbanStatuses.includes(task.status),
  );
}

export function taskMatchesDateFilters(
  task: Task,
  dueDateFilter: TaskDateFilter,
  plannedDateFilter: TaskDateFilter,
  today: string,
): boolean {
  const matches = (date: string | null, filter: TaskDateFilter) => {
    if (filter.mode === 'all') return true;
    if (filter.mode === 'overdue') return isOpen(task) && !!date && date < today;
    return !!filter.date && date === filter.date;
  };
  return matches(task.dueDate, dueDateFilter) && matches(task.plannedDate, plannedDateFilter);
}

export function sortQueue(tasks: Task[]) {
  return [...tasks].sort((a, b) => {
    const p = priorityRank[a.priority] - priorityRank[b.priority];
    if (p) return p;
    const da = a.plannedDate ?? a.dueDate ?? '9999';
    const db = b.plannedDate ?? b.dueDate ?? '9999';
    return da.localeCompare(db);
  });
}

/** Fórmula vigente: tarefas elegíveis excluem canceladas e arquivadas; percentual = concluídas / elegíveis. */
export const isExecutionEligible = (t: Task) => t.status !== 'cancelled' && !t.archivedAt;

export function projectProgressFromTasks(allTasks: Task[], milestones: { status: string }[]) {
  const tasks = allTasks.filter(isExecutionEligible);
  const done = tasks.filter((t) => t.status === 'completed').length;
  const msDone = milestones.filter((m) => m.status === 'achieved').length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  return { tasks: tasks.length, done, pct, milestones: milestones.length, milestonesDone: msDone };
}

export function projectProgressLabel(progress: { tasks: number; pct: number }) {
  return progress.tasks === 0 ? 'Sem tarefas definidas' : `${progress.pct}%`;
}

export function projectProgress(state: WorkspaceState | undefined, p: Project) {
  return projectProgressFromTasks(
    (state?.tasks ?? []).filter((t) => t.projectId === p.id),
    (state?.milestones ?? []).filter((m) => m.projectId === p.id),
  );
}

/** Indicadores de uma etapa (ou do grupo sem etapa quando stageId é null). Etapa vazia fica em 0%, nunca concluída automaticamente. */
export function stageExecutionStats(allTasks: Task[], stageId: string | null, stages: { id: string }[]) {
  const tasks = allTasks.filter(isExecutionEligible).filter((t) =>
    stageId === null ? !t.stageId || !stages.some((s) => s.id === t.stageId) : t.stageId === stageId,
  );
  const done = tasks.filter((t) => t.status === 'completed').length;
  return { total: tasks.length, done, open: tasks.length - done, pct: tasks.length ? Math.round((done / tasks.length) * 100) : 0 };
}

export const completeCmd = (scope: Scope, t: Task): Command => ({
  type: 'task.progress',
  scope,
  taskId: t.id,
  expectedVersion: t.version,
  kind: 'complete',
  note: '',
});
export const reopenCmd = (scope: Scope, t: Task): Command => ({ type: 'task.reopen', scope, taskId: t.id, expectedVersion: t.version });

export function taskWhen(t: Task) {
  if (t.plannedTime) return t.plannedTime.slice(0, 5);
  if (t.dueTime) return t.dueTime.slice(0, 5);
  const d = t.plannedDate ?? t.dueDate;
  if (!d) return '—';
  const [, m, day] = d.split('-');
  return `${day}/${m}`;
}
