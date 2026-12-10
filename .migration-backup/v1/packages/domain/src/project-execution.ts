import type { Task, TaskPriority } from '@imperador/contracts';
const priorityRank: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
  none: 4,
};
/** Projects summarize the same execution records; no score infers goal completion. */
export function projectExecution(projectId: string, tasks: readonly Task[]) {
  const owned = tasks.filter(
    (task) => task.projectId === projectId && !task.archivedAt && task.status !== 'cancelled',
  );
  const roots = owned.filter((task) => !task.parentTaskId);
  const pendingIds = new Set(
    tasks.filter((task) => task.status !== 'completed').map((task) => task.id),
  );
  const parentsWithPendingChildren = new Set(
    tasks
      .filter(
        (task) => task.status !== 'completed' && task.status !== 'cancelled' && task.parentTaskId,
      )
      .map((task) => task.parentTaskId),
  );
  const executable = owned.filter(
    (task) =>
      task.status !== 'completed' &&
      task.status !== 'waiting' &&
      task.status !== 'inbox' &&
      Boolean(task.dueDate) &&
      !parentsWithPendingChildren.has(task.id) &&
      !(task.dependencyIds || []).some((id) => pendingIds.has(id)),
  );
  executable.sort(
    (a, b) =>
      (priorityRank[a.priority] ?? 4) - (priorityRank[b.priority] ?? 4) ||
      (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31') ||
      (a.position ?? 0) - (b.position ?? 0) ||
      a.id.localeCompare(b.id),
  );
  return {
    roots,
    completedRoots: roots.filter((task) => task.status === 'completed').length,
    subtaskCount: owned.length - roots.length,
    next: executable[0] ?? null,
    pending: owned.filter((task) => task.status !== 'completed').length,
  };
}
