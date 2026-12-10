import type { Transaction } from '@electric-sql/pglite';
import type { Scope, TaskPlan } from '@imperador/contracts';
import {
  assertTaskGraph,
  assertTaskAction,
  DomainError,
  emptyTaskPlan,
} from '@imperador/domain';
import { readTasks } from './read-model';
import {
  assertChecklistComplete,
  assertChecklistRelation,
  assertTaskDetailsAfterChange,
} from './task-depth';

export async function applyTaskPlan(
  tx: Transaction,
  ownerId: string,
  scope: Scope,
  id: string,
  patch: Partial<TaskPlan>,
  created = false,
) {
  const tasks = await readTasks(tx, ownerId, scope);
  const task = tasks.find((item) => item.id === id)!;
  const before = { ...task };
  const plan = { ...emptyTaskPlan(), ...before, ...patch };
  Object.assign(task, plan);
  await assertChecklistRelation(tx, ownerId, scope, id, plan.parentTaskId);
  assertTaskGraph(tasks);
  if (
    (created || before.parentTaskId !== plan.parentTaskId) &&
    plan.parentTaskId &&
    task.status !== 'completed' &&
    tasks.some(
      (item) =>
        item.id === plan.parentTaskId &&
        (item.archivedAt || item.status === 'completed' || item.status === 'cancelled'),
    )
  )
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      'Reabra a tarefa principal antes de adicionar uma subtarefa pendente.',
    );
  if (
    task.status === 'completed' &&
    JSON.stringify(before.dependencyIds) !== JSON.stringify(plan.dependencyIds)
  )
    assertTaskAction(task, tasks, true);
  await tx.query(
    'UPDATE tasks SET priority=$2,due_date=$3,estimate_minutes=$4,parent_task_id=$5 WHERE id=$1',
    [id, plan.priority, plan.dueDate, plan.estimateMinutes, plan.parentTaskId],
  );
  await tx.query('DELETE FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND task_id=$3', [
    ownerId,
    scope,
    id,
  ]);
  for (const blocker of plan.dependencyIds)
    await tx.query(
      'INSERT INTO task_dependencies(owner_id,scope,task_id,depends_on_id) VALUES($1,$2,$3,$4)',
      [ownerId, scope, id, blocker],
    );
  await assertTaskDetailsAfterChange(tx, ownerId, scope, id);
}
export async function assertAction(
  tx: Transaction,
  ownerId: string,
  scope: Scope,
  id: string,
  complete: boolean,
) {
  const tasks = await readTasks(tx, ownerId, scope);
  const task = tasks.find((item) => item.id === id);
  if (!task) throw new DomainError('NOT_FOUND', 'Tarefa não encontrada neste âmbito.');
  if (task.projectId) {
    const pending = await tx.query<{ name: string }>(
      `SELECT p.name FROM project_relations r JOIN projects p ON p.owner_id=r.owner_id AND p.scope=r.scope AND p.id=r.to_project_id WHERE r.owner_id=$1 AND r.scope=$2 AND r.from_project_id=$3 AND r.type='depends_on' AND r.strength='required' AND r.deleted_at IS NULL AND (p.lifecycle<>'completed' OR p.archived_at IS NOT NULL OR p.deleted_at IS NOT NULL) ORDER BY p.name LIMIT 3`,
      [ownerId, scope, task.projectId],
    );
    if (pending.rows.length)
      throw new DomainError(
        'DEPENDENCY_CONFLICT',
        `Resolva primeiro o pré-requisito do projeto: ${pending.rows.map((p) => p.name).join('; ')}.`,
      );
  }
  assertTaskAction(task, tasks, complete);
  if (complete) await assertChecklistComplete(tx, ownerId, scope, id);
}
export async function assertUnlinked(tx: Transaction, ownerId: string, scope: Scope, id: string) {
  const tasks = await readTasks(tx, ownerId, scope);
  const task = tasks.find((item) => item.id === id)!;
  if (
    task.parentTaskId ||
    task.dependencyIds.length ||
    tasks.some((item) => item.parentTaskId === id || item.dependencyIds.includes(id))
  )
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      'Remova os vínculos de subtarefas e dependências em Mais opções antes de excluir.',
    );
}

/** Reopening is not execution, but must preserve a completed parent's integrity and calendar. */
export async function assertReactivation(
  tx: Transaction,
  ownerId: string,
  scope: Scope,
  id: string,
) {
  const tasks = await readTasks(tx, ownerId, scope),
    task = tasks.find((t) => t.id === id)!;
  const parent = tasks.find((t) => t.id === task.parentTaskId);
  if (parent && (parent.archivedAt || ['completed', 'cancelled'].includes(parent.status)))
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      'Reabra e restaure a tarefa principal antes de retomar sua subtarefa.',
    );
  await assertTaskDetailsAfterChange(tx, ownerId, scope, id);
}
