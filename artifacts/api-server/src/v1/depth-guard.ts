import type { Transaction } from '@electric-sql/pglite';
import type { Command } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';

/** Enforces the same archive boundary for old and new commands. */
export async function assertWritable(tx: Transaction, ownerId: string, command: Command) {
  const c = command as unknown as Record<string, unknown>;
  const projects = new Set<string>();
  if (typeof c.projectId === 'string') projects.add(c.projectId);
  const tasks: string[] = typeof c.taskId === 'string' ? [c.taskId] : [];
  if ((c.type === 'reference.link' || c.type === 'reference.unlink') && typeof c.targetId === 'string') {
    if (c.targetType === 'project') projects.add(c.targetId);
    else if (c.targetType === 'task') tasks.push(c.targetId);
    else if (c.targetType === 'milestone' || c.targetType === 'program') {
      const table = c.targetType === 'milestone' ? 'project_milestones' : 'study_programs';
      const related = await tx.query<{ project_id: string }>(
        `SELECT project_id FROM ${table} WHERE owner_id=$1 AND scope=$2 AND id=$3`,
        [ownerId, c.scope, c.targetId],
      );
      if (related.rows[0]) projects.add(related.rows[0].project_id);
    }
  }
  if (Array.isArray(c.items))
    for (const item of c.items) if (typeof item.taskId === 'string') tasks.push(item.taskId);
  if (typeof c.activityId === 'string') {
    const r = await tx.query<{ task_id: string }>(
      'SELECT task_id FROM task_activity WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [ownerId, c.scope, c.activityId],
    );
    if (r.rows[0]) tasks.push(r.rows[0].task_id);
  }
  for (const taskId of tasks) {
    const r = await tx.query<{
      project_id: string | null;
      archived_at: string | null;
      status: string;
    }>('SELECT project_id,archived_at,status FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3', [
      ownerId,
      c.scope,
      taskId,
    ]);
    const t = r.rows[0];
    if (!t) continue;
    if (t.project_id) projects.add(t.project_id);
    const restoring =
      c.type === 'task.restore' ||
      (c.type === 'task.batch' && (c.patch as { archived?: boolean } | undefined)?.archived === false);
    if (t.archived_at && !restoring)
      throw new DomainError('INVALID_STATE', 'Restaure a tarefa antes de alterar.');
    if (
      t.status === 'cancelled' &&
      ['task.progress', 'activity.update', 'activity.delete'].includes(String(c.type))
    )
      throw new DomainError('INVALID_STATE', 'Reative a tarefa antes de registrar progresso.');
  }
  for (const [key, table] of [
    ['stageId', 'project_stages'],
    ['milestoneId', 'project_milestones'],
    ['followupId', 'followups'],
    ['programId', 'study_programs'],
  ] as const) {
    if (typeof c[key] !== 'string') continue;
    const r = await tx.query<{ project_id: string | null }>(
      `SELECT project_id FROM ${table} WHERE owner_id=$1 AND scope=$2 AND id=$3`,
      [ownerId, c.scope, c[key]],
    );
    if (r.rows[0]?.project_id) projects.add(r.rows[0].project_id);
  }
  if (typeof c.relationId === 'string') {
    const r = await tx.query<{ from_project_id: string; to_project_id: string }>(
      'SELECT from_project_id,to_project_id FROM project_relations WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [ownerId, c.scope, c.relationId],
    );
    if (r.rows[0]) projects.add(r.rows[0].from_project_id);
  }
  for (const id of projects) {
    const r = await tx.query<{ archived_at: string | null; lifecycle: string }>(
      'SELECT archived_at,lifecycle FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [ownerId, c.scope, id],
    );
    // Saving a template only reads the project, so archived projects remain reusable.
    if (r.rows[0]?.archived_at && c.type !== 'project.restore' && c.type !== 'projectTemplate.save')
      throw new DomainError('INVALID_STATE', 'Restaure o projeto antes de alterar.');
    if (
      r.rows[0]?.lifecycle === 'completed' &&
      ([
        'task.create',
        'task.progress',
        'task.configure',
        'task.state',
        'task.details',
        'task.batch',
        'task.move',
        'task.reopen',
        'task.restore',
        'stage.create',
        'stage.delete',
        'milestone.create',
        'milestone.update',
        'milestone.delete',
        'followup.create',
        'followup.update',
        'checklist.create',
        'checklist.update',
        'checklist.delete',
        'checklist.convert',
      ].includes(String(c.type)) ||
        (c.type === 'project.update' && c.outcome !== undefined))
    )
      throw new DomainError(
        'INVALID_STATE',
        'Reabra o projeto antes de alterar sua execução ou resultado.',
      );
  }
}
