import type { Command, Project, Scope, Task, TaskPriority, WorkspaceState } from '@imperador/contracts';

export const priorityRank: Record<TaskPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3, none: 4 };
export const isOpen = (t: Task) => t.status !== 'completed' && t.status !== 'cancelled' && !t.archivedAt;

export function sortQueue(tasks: Task[]) {
  return [...tasks].sort((a, b) => {
    const p = priorityRank[a.priority] - priorityRank[b.priority];
    if (p) return p;
    const da = a.plannedDate ?? a.dueDate ?? '9999';
    const db = b.plannedDate ?? b.dueDate ?? '9999';
    return da.localeCompare(db);
  });
}

export function projectProgress(state: WorkspaceState | undefined, p: Project) {
  const tasks = (state?.tasks ?? []).filter((t) => t.projectId === p.id && t.status !== 'cancelled' && !t.archivedAt);
  const done = tasks.filter((t) => t.status === 'completed').length;
  const ms = (state?.milestones ?? []).filter((m) => m.projectId === p.id);
  const msDone = ms.filter((m) => m.status === 'achieved').length;
  const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  return { tasks: tasks.length, done, pct, milestones: ms.length, milestonesDone: msDone };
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
