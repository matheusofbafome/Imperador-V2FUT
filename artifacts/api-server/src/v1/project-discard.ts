// L3 (Rodada 3) — "Descarte limpo": exclui em cascata (exclusão lógica, `deleted_at`) um projeto que
// ainda não tem progresso nem execução registrada. Roda dentro da transação do executor, que grava
// o recibo, o evento `project.discarded` e a auditoria com o retrato completo do que foi removido.
import type { Transaction } from '@electric-sql/pglite';
import type { DomainEvent } from '@imperador/contracts';
import { DomainError, discardNameMatches, type ProjectDiscardCommand } from '@imperador/domain';
import { assertPreparationTargetDeletion } from './preparation-resources';

const conflict = (message: string): never => {
  throw new DomainError('DEPENDENCY_CONFLICT', message);
};
export const DISCARD_PROGRESS_MESSAGE =
  'Este projeto já tem progresso ou execução registrada. Para preservar o histórico, conclua ou arquive o projeto no ciclo.';

/**
 * Progresso/execução, por consulta: avanço ou conclusão em tarefa (task_activity), tarefa concluída,
 * item de checklist marcado, marco alcançado, conclusão de projeto, execução de foco ou sessão de
 * estudo (não descartadas) nas tarefas do projeto e lançamento financeiro vinculado (baixas).
 */
const progressSql = `WITH t AS (SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL)
SELECT
 EXISTS(SELECT 1 FROM task_activity a WHERE a.owner_id=$1 AND a.scope=$2 AND a.task_id IN (SELECT id FROM t) AND a.deleted_at IS NULL) AS activity,
 EXISTS(SELECT 1 FROM tasks x WHERE x.id IN (SELECT id FROM t) AND x.status='completed') AS completed,
 EXISTS(SELECT 1 FROM task_checklist c WHERE c.owner_id=$1 AND c.scope=$2 AND c.task_id IN (SELECT id FROM t) AND c.done) AS checklist,
 EXISTS(SELECT 1 FROM project_milestones m WHERE m.owner_id=$1 AND m.scope=$2 AND m.project_id=$3 AND m.deleted_at IS NULL AND m.status='achieved') AS milestone,
 EXISTS(SELECT 1 FROM project_completions p WHERE p.owner_id=$1 AND p.scope=$2 AND p.project_id=$3) AS completion,
 EXISTS(SELECT 1 FROM focus_executions f WHERE f.owner_id=$1 AND f.scope=$2 AND f.task_id IN (SELECT id FROM t) AND f.status<>'discarded') AS focus,
 EXISTS(SELECT 1 FROM study_sessions s WHERE s.owner_id=$1 AND s.scope=$2 AND s.task_id IN (SELECT id FROM t) AND s.status<>'discarded') AS study,
 EXISTS(SELECT 1 FROM finance_obligations o WHERE o.owner_id=$1 AND o.scope=$2 AND $3::uuid = ANY(o.project_ids))
  OR EXISTS(SELECT 1 FROM finance_series r WHERE r.owner_id=$1 AND r.scope=$2 AND $3::uuid = ANY(r.project_ids)) AS finance`;

export async function projectHasProgress(tx: Transaction, owner: string, scope: string, projectId: string) {
  const row = (await tx.query<Record<string, boolean>>(progressSql, [owner, scope, projectId])).rows[0];
  return Object.values(row).some(Boolean);
}

export async function executeProjectDiscard(
  tx: Transaction,
  owner: string,
  command: ProjectDiscardCommand,
  now: string,
): Promise<{ entityId: string; projectId: string; eventType: DomainEvent['type']; before: unknown; after: unknown }> {
  const { scope, projectId } = command;
  const project = (
    await tx.query<{ id: string; name: string; version: number }>(
      'SELECT * FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL FOR UPDATE',
      [owner, scope, projectId],
    )
  ).rows[0];
  if (!project) throw new DomainError('NOT_FOUND', 'Registro não encontrado neste âmbito.');
  if (project.version !== command.expectedVersion)
    throw new DomainError('VERSION_CONFLICT', 'Este registro mudou. Consulte a versão atual antes de alterar.');
  if (!discardNameMatches(project.name, command.confirmName))
    throw new DomainError('VALIDATION_ERROR', 'Digite o nome do projeto exatamente como aparece para confirmar a exclusão.');
  if (!command.allowHistory && (await projectHasProgress(tx, owner, scope, projectId)))
    conflict(DISCARD_PROGRESS_MESSAGE);

  const q = async <T>(sql: string, params: unknown[] = []) =>
    (await tx.query<T & Record<string, unknown>>(sql, [owner, scope, projectId, ...params])).rows;
  const tasks = await q<{ id: string }>(
    'SELECT * FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL ORDER BY position,id',
  );
  const milestones = await q<{ id: string }>(
    'SELECT * FROM project_milestones WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL ORDER BY id',
  );
  const ids = tasks.map((task) => task.id);

  if (command.allowHistory) {
    // Verifica apenas sessão de estudo ativa (nunca destrói sessão em andamento).
    const activeStudy = await q(
      `SELECT 1 FROM study_sessions s WHERE s.owner_id=$1 AND s.scope=$2 AND s.status IN ('active','paused','recovery_required') AND s.deleted_at IS NULL
       AND (s.task_id=ANY($4::uuid[]) OR s.data->>'curriculumId' IN (SELECT id::text FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL)) LIMIT 1`,
      [ids],
    );
    if (activeStudy.length)
      conflict('Há uma sessão de estudo ativa vinculada a este projeto. Encerre-a antes de excluir.');

    const activeFocus = ids.length
      ? (
          await tx.query(
            "SELECT 1 FROM focus_executions WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND status IN ('active','paused','recovery_required') LIMIT 1",
            [owner, scope, ids],
          )
        ).rows
      : [];
    if (activeFocus.length)
      conflict('Há uma sessão de foco em andamento vinculada a uma tarefa deste projeto. Encerre-a antes de excluir.');

    // Desvincula referências, matérias, cronogramas, programas e lançamentos financeiros (nunca apaga registros financeiros).
    await tx.query(
      'DELETE FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND (project_id=$3 OR task_id=ANY($4::uuid[]) OR milestone_id=ANY($5::uuid[]))',
      [owner, scope, projectId, ids, milestones.map((m) => m.id)],
    );
    await tx.query(
      'DELETE FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND project_id=$3',
      [owner, scope, projectId],
    );
    await tx.query(
      "UPDATE study_curricula SET project_id=NULL, data=jsonb_set(data, '{projectId}', 'null'::jsonb, true), updated_at=$4, version=version+1 WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL",
      [owner, scope, projectId, now],
    );
    await tx.query(
      'UPDATE study_programs SET project_id=NULL, stage_id=NULL, updated_at=$4, version=version+1 WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL',
      [owner, scope, projectId, now],
    );
    await tx.query(
      'UPDATE finance_obligations SET project_ids=array_remove(project_ids, $3::uuid), updated_at=$4, version=version+1 WHERE owner_id=$1 AND scope=$2 AND $3::uuid = ANY(project_ids)',
      [owner, scope, projectId, now],
    );
    await tx.query(
      'UPDATE finance_series SET project_ids=array_remove(project_ids, $3::uuid), updated_at=$4, version=version+1 WHERE owner_id=$1 AND scope=$2 AND $3::uuid = ANY(project_ids)',
      [owner, scope, projectId, now],
    );
    if (ids.length) {
      await tx.query(
        'UPDATE study_blocks SET deleted_at=$4, updated_at=$4, version=version+1 WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND deleted_at IS NULL',
        [owner, scope, ids, now],
      );
      await tx.query(
        "UPDATE study_sessions SET task_id=NULL, data=jsonb_set(data, '{taskId}', 'null'::jsonb, true), updated_at=$4, version=version+1 WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND deleted_at IS NULL",
        [owner, scope, ids, now],
      );
      await tx.query(
        'DELETE FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND (task_id=ANY($3::uuid[]) OR depends_on_id=ANY($3::uuid[]))',
        [owner, scope, ids],
      );
      await tx.query(
        'UPDATE tasks SET parent_task_id=NULL, updated_at=$4, version=version+1 WHERE owner_id=$1 AND scope=$2 AND project_id IS DISTINCT FROM $3::uuid AND parent_task_id=ANY($5::uuid[]) AND deleted_at IS NULL',
        [owner, scope, projectId, now, ids],
      );
    }
  } else {
    // Vínculos com outros módulos continuam protegidos pelas mesmas recusas de hoje.
    await assertPreparationTargetDeletion(tx, owner, scope, 'project', projectId);
    for (const task of tasks) await assertPreparationTargetDeletion(tx, owner, scope, 'task', task.id);
    for (const milestone of milestones)
      await assertPreparationTargetDeletion(tx, owner, scope, 'milestone', milestone.id);
    if (
      (await q('SELECT 1 FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL LIMIT 1')).length ||
      (await q('SELECT 1 FROM study_programs WHERE owner_id=$1 AND scope=$2 AND project_id=$3 LIMIT 1')).length ||
      (await q('SELECT 1 FROM study_blocks WHERE owner_id=$1 AND scope=$2 AND $3::uuid IS NOT NULL AND task_id=ANY($4::uuid[]) LIMIT 1', [ids])).length
    )
      conflict('O projeto possui vínculos com Estudos. Desvincule os registros ou arquive o projeto.');
    // Tarefas de fora do projeto não podem perder a tarefa principal ou um pré-requisito.
    if (
      (
        await q(
          `SELECT 1 FROM tasks o WHERE o.owner_id=$1 AND o.scope=$2 AND o.deleted_at IS NULL AND o.project_id IS DISTINCT FROM $3::uuid AND o.parent_task_id=ANY($4::uuid[])
           UNION ALL SELECT 1 FROM task_dependencies d JOIN tasks o ON o.owner_id=d.owner_id AND o.scope=d.scope AND o.id=d.task_id
             WHERE d.owner_id=$1 AND d.scope=$2 AND d.depends_on_id=ANY($4::uuid[]) AND o.deleted_at IS NULL AND o.project_id IS DISTINCT FROM $3::uuid LIMIT 1`,
          [ids],
        )
      ).length
    )
      conflict('Tarefas de outros projetos dependem de tarefas deste projeto. Remova esses vínculos antes de excluir.');
  }

  const stages = await q('SELECT * FROM project_stages WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL ORDER BY id');
  const followups = await q('SELECT * FROM followups WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL ORDER BY id');
  const relations = await q(
    'SELECT * FROM project_relations WHERE owner_id=$1 AND scope=$2 AND (from_project_id=$3 OR to_project_id=$3) AND deleted_at IS NULL ORDER BY id',
  );
  const soft = (table: string, where: string) =>
    tx.query(`UPDATE ${table} SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND ${where} AND deleted_at IS NULL`, [
      owner,
      scope,
      projectId,
      now,
    ]);
  // Ordem: filhos antes do projeto; tudo na mesma transação do comando.
  await soft('project_relations', '(from_project_id=$3 OR to_project_id=$3)');
  await soft('tasks', 'project_id=$3');
  await soft('followups', 'project_id=$3');
  await soft('project_milestones', 'project_id=$3');
  await soft('project_stages', 'project_id=$3');
  await soft('projects', 'id=$3');
  const remaining = await tx.query<{ id: string; position: number }>(
    'SELECT id,position FROM projects WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ORDER BY position,id',
    [owner, scope],
  );
  for (const [position, row] of remaining.rows.entries())
    if (row.position !== position)
      await tx.query('UPDATE projects SET position=$2,version=version+1,updated_at=$3 WHERE id=$1', [row.id, position, now]);

  const removed = {
    tasks: tasks.map((row) => row.id),
    stages: stages.map((row) => row.id),
    milestones: milestones.map((row) => row.id),
    followups: followups.map((row) => row.id),
    relations: relations.map((row) => row.id),
  };
  return {
    entityId: projectId,
    projectId,
    eventType: 'project.discarded',
    before: { project, tasks, stages, milestones, followups, relations },
    after: { id: projectId, version: project.version + 1, deletedAt: now, cascade: true, removed },
  };
}
