import { assertReviewRevision } from './review-revision';
import { randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type {
  ProjectCompletion,
  ProjectCompletionDecision,
  ProjectDepthCommand,
  ProjectDepthEvent,
  ProjectLifecycle,
  ProjectMilestone,
  ProjectRelation,
  ProjectDeletionImpact,
  ProjectReview,
  ProjectStage,
  ProjectStructurePreview,
  ProjectTargetPrecision,
  Scope,
} from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import {
  assertProjectCompletion,
  assertProjectRelation,
  projectTargetBoundary,
} from '@imperador/domain/src/project-depth';
import { iso, type Queryable } from './read-model';
import { executeProjectTemplate } from './project-templates';
import { projectHasProgress } from './project-discard';
import type { SubCommandRunner } from './task-subcommand';

interface ProjectRow extends Record<string, unknown> {
  id: string;
  owner_id: string;
  scope: Scope;
  name: string;
  version: number;
  criteria: string;
  description: string;
  lifecycle: ProjectLifecycle;
  target_precision: ProjectTargetPrecision;
  target_value: string | null;
  archived_at: Date | string | null;
}
interface RelationRow extends Record<string, unknown> {
  id: string;
  owner_id: string;
  scope: Scope;
  from_project_id: string;
  to_project_id: string;
  type: ProjectRelation['type'];
  version: number;
}
async function loadProject(
  tx: Queryable,
  ownerId: string,
  scope: Scope,
  id: string,
  expectedVersion?: number,
): Promise<ProjectRow> {
  const { rows } = await tx.query<ProjectRow>(
    'SELECT * FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
    [ownerId, scope, id],
  );
  if (!rows[0]) throw new DomainError('NOT_FOUND', 'Projeto não encontrado neste âmbito.');
  if (expectedVersion !== undefined && rows[0].version !== expectedVersion)
    throw new DomainError(
      'VERSION_CONFLICT',
      'O projeto mudou. Reabra a revisão antes de alterar.',
    );
  return rows[0];
}
function editable(project: ProjectRow) {
  if (project.archived_at)
    throw new DomainError('INVALID_STATE', 'Restaure o projeto antes de editar.');
}
async function workspaceRevision(tx: Queryable, ownerId: string, scope: Scope) {
  const { rows } = await tx.query<{ revision: number }>(
    'SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2',
    [ownerId, scope],
  );
  if (!rows[0]) throw new DomainError('NOT_FOUND', 'Âmbito não encontrado.');
  return rows[0].revision;
}
export async function readProjectReview(
  tx: Queryable,
  ownerId: string,
  scope: Scope,
  id: string,
): Promise<ProjectReview> {
  const project = await loadProject(tx, ownerId, scope, id);
  const revision = await workspaceRevision(tx, ownerId, scope);
  const tasks = (
    await tx.query<{ id: string; title: string; status: string; dueDate: string | null }>(
      `SELECT id,title,status,to_char(due_date,'YYYY-MM-DD') AS "dueDate" FROM tasks t WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL AND (to_jsonb(t)->>'archived_at') IS NULL AND status<>'cancelled' ORDER BY position,id`,
      [ownerId, scope, id],
    )
  ).rows;
  const milestones = (
    await tx.query<{ id: string; title: string; status: string; dueDate: string | null }>(
      `SELECT id,title,status,to_char(due_date,'YYYY-MM-DD') AS "dueDate" FROM project_milestones WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL ORDER BY due_date,id`,
      [ownerId, scope, id],
    )
  ).rows;
  const dependencies = (
    await tx.query<ProjectReview['dependencies'][number]>(
      `SELECT p.id,p.name,p.lifecycle,p.archived_at AS "archivedAt" FROM project_relations r JOIN projects p ON p.owner_id=r.owner_id AND p.scope=r.scope AND p.id=r.to_project_id WHERE r.owner_id=$1 AND r.scope=$2 AND r.from_project_id=$3 AND r.type='depends_on' AND r.strength='required' AND r.deleted_at IS NULL AND (p.lifecycle<>'completed' OR p.archived_at IS NOT NULL OR p.deleted_at IS NOT NULL) ORDER BY p.name,p.id`,
      [ownerId, scope, id],
    )
  ).rows.map((row) => ({ ...row, archivedAt: row.archivedAt ? iso(row.archivedAt) : null }));
  const dependents = (
    await tx.query<ProjectReview['dependents'][number]>(
      `SELECT r.id AS "relationId",p.id AS "projectId",p.name FROM project_relations r JOIN projects p ON p.owner_id=r.owner_id AND p.scope=r.scope AND p.id=r.from_project_id WHERE r.owner_id=$1 AND r.scope=$2 AND r.to_project_id=$3 AND r.type='depends_on' AND r.deleted_at IS NULL AND p.deleted_at IS NULL ORDER BY p.name,p.id`,
      [ownerId, scope, id],
    )
  ).rows;
  const completion = (
    await tx.query<ProjectCompletion>(
      `SELECT id,project_id AS "projectId",scope,criteria,evidence,jsonb_build_object('tasks',pending_tasks,'milestones',pending_milestones,'dependencies',pending_dependencies) AS pending,confirmed_at AS "confirmedAt",recorded_revision AS "recordedRevision",decisions FROM project_completions WHERE owner_id=$1 AND scope=$2 AND project_id=$3 ORDER BY recorded_revision DESC LIMIT 1`,
      [ownerId, scope, id],
    )
  ).rows[0];
  const pendingTasks = tasks.filter((row) => row.status !== 'completed');
  const continuing: ProjectReview['continuing'] = {
    curricula: (
      await tx.query<ProjectReview['continuing']['curricula'][number]>(
        `SELECT c.id,c.data->>'title' AS title,count(a.id)::integer AS "pendingActivities"
         FROM study_curricula c JOIN study_activities a ON a.curriculum_id=c.id AND a.owner_id=c.owner_id AND a.scope=c.scope
         WHERE c.owner_id=$1 AND c.scope=$2 AND c.project_id=$3 AND c.deleted_at IS NULL AND c.archived_at IS NULL
         AND a.deleted_at IS NULL AND a.status<>'done' GROUP BY c.id ORDER BY c.created_at,c.id`,
        [ownerId, scope, id],
      )
    ).rows,
    studyPrograms: (
      await tx.query<ProjectReview['continuing']['studyPrograms'][number]>(
        `SELECT id,title,status FROM study_programs WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL AND archived_at IS NULL AND status<>'completed' ORDER BY title,id`,
        [ownerId, scope, id],
      )
    ).rows,
    followups: (
      await tx.query<ProjectReview['continuing']['followups'][number]>(
        `SELECT id,title,status FROM followups WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL AND status<>'resolved' ORDER BY title,id`,
        [ownerId, scope, id],
      )
    ).rows,
  };
  const pendingMilestones = milestones.filter((row) => row.status !== 'achieved');
  const boundary = projectTargetBoundary(project.target_precision, project.target_value);
  const outsideTarget: ProjectReview['outsideTarget'] = [];
  for (const [kind, rows] of [
    ['task', tasks],
    ['milestone', milestones],
  ] as const)
    for (const row of rows)
      if (boundary && row.dueDate && row.dueDate > boundary)
        outsideTarget.push({ kind, id: row.id, title: row.title, dueDate: row.dueDate });
  return {
    projectId: id,
    projectVersion: project.version,
    revision,
    criteria: project.criteria,
    lifecycle: project.lifecycle,
    archivedAt: project.archived_at ? iso(project.archived_at) : null,
    pending: {
      tasks: pendingTasks.length,
      milestones: pendingMilestones.length,
      dependencies: dependencies.length,
    },
    tasks: pendingTasks.map(({ id, title, status }) => ({ id, title, status })),
    milestones: pendingMilestones.map(({ id, title }) => ({ id, title })),
    dependencies,
    dependents,
    completion: completion ? { ...completion, confirmedAt: iso(completion.confirmedAt) } : null,
    targetBoundary: boundary,
    outsideTarget,
    continuing,
    impact: await deletionImpact(tx, ownerId, scope, id),
  };
}
/** PRO-04: contagens somente leitura do que a exclusão estrutural atingiria. */
async function deletionImpact(tx: Queryable, owner: string, scope: Scope, id: string): Promise<ProjectDeletionImpact> {
  const row = (
    await tx.query<Record<string, number>>(
      `WITH t AS (SELECT id,parent_task_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL)
       SELECT
        (SELECT count(*) FROM t)::integer AS tasks,
        (SELECT count(*) FROM t WHERE parent_task_id IS NOT NULL)::integer AS subtasks,
        (SELECT count(*) FROM task_dependencies d WHERE d.owner_id=$1 AND d.scope=$2 AND (d.task_id IN (SELECT id FROM t) OR d.depends_on_id IN (SELECT id FROM t)))::integer AS "taskDependencies",
        (SELECT count(*) FROM project_milestones WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL)::integer AS milestones,
        (SELECT count(*) FROM project_stages WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL)::integer AS stages,
        (SELECT count(*) FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND project_id=$3)::integer AS "references",
        (SELECT count(*) FROM followups WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL)::integer AS followups,
        (SELECT count(*) FROM project_relations WHERE owner_id=$1 AND scope=$2 AND (from_project_id=$3 OR to_project_id=$3) AND deleted_at IS NULL)::integer AS relations,
        (SELECT count(*) FROM focus_executions WHERE owner_id=$1 AND scope=$2 AND task_id IN (SELECT id FROM t))::integer + (SELECT count(*) FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND task_id IN (SELECT id FROM t))::integer AS sessions,
        (SELECT count(*) FROM task_activity WHERE owner_id=$1 AND scope=$2 AND task_id IN (SELECT id FROM t) AND deleted_at IS NULL)::integer + (SELECT count(*) FROM project_completions WHERE owner_id=$1 AND scope=$2 AND project_id=$3)::integer AS history`,
      [owner, scope, id],
    )
  ).rows[0];
  return { ...row, hasProgress: await projectHasProgress(tx as never, owner, scope, id) } as ProjectDeletionImpact;
}
export async function previewStructure(
  tx: Queryable,
  ownerId: string,
  scope: Scope,
  sourceId: string,
): Promise<ProjectStructurePreview> {
  // Capture the baseline before content reads so a later concurrent write invalidates apply.
  const revision = await workspaceRevision(tx, ownerId, scope);
  const project = await loadProject(tx, ownerId, scope, sourceId);
  const stages = (
    await tx.query<ProjectStage>(
      'SELECT id,project_id AS "projectId",scope,name,position,version,created_at AS "createdAt",updated_at AS "updatedAt" FROM project_stages WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL ORDER BY position,id',
      [ownerId, scope, sourceId],
    )
  ).rows.map((row) => ({ ...row, createdAt: iso(row.createdAt), updatedAt: iso(row.updatedAt) }));
  const milestones = (
    await tx.query<ProjectMilestone>(
      `SELECT id,project_id AS "projectId",scope,title,criteria,evidence,to_char(due_date,'YYYY-MM-DD') AS "dueDate",status,version,created_at AS "createdAt",updated_at AS "updatedAt" FROM project_milestones WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL ORDER BY created_at,id`,
      [ownerId, scope, sourceId],
    )
  ).rows.map((row) => ({ ...row, createdAt: iso(row.createdAt), updatedAt: iso(row.updatedAt) }));
  return {
    sourceProjectId: sourceId,
    sourceName: project.name,
    revision,
    stages,
    milestones,
  };
}
export interface ProjectDepthResult {
  entityId: string;
  projectId: string | null;
  eventType: ProjectDepthEvent;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}
export async function executeProjectDepth(
  tx: Transaction,
  ownerId: string,
  command: ProjectDepthCommand,
  now: string,
  revision: number,
  sub?: SubCommandRunner,
): Promise<ProjectDepthResult> {
  const scope = command.scope;
  if (command.type === 'projectTemplate.delete' || command.type === 'projectTemplate.update' || command.type === 'projectTemplate.archive' || command.type === 'projectTemplate.restore')
    return executeProjectTemplate(tx, ownerId, command, now);
  if (command.type === 'project.relation.delete') {
    const before = (
      await tx.query<RelationRow>(
        'SELECT * FROM project_relations WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL FOR UPDATE',
        [ownerId, scope, command.relationId],
      )
    ).rows[0];
    if (!before) throw new DomainError('NOT_FOUND', 'Relação não encontrada neste âmbito.');
    if (before.version !== command.expectedVersion)
      throw new DomainError('VERSION_CONFLICT', 'Esta relação mudou. Reabra a revisão.');
    editable(await loadProject(tx, ownerId, scope, before.from_project_id));
    const after = (
      await tx.query<Record<string, unknown>>(
        'UPDATE project_relations SET deleted_at=$2,updated_at=$2,version=version+1 WHERE id=$1 RETURNING *',
        [before.id, now],
      )
    ).rows[0];
    await tx.query(
      'UPDATE projects SET version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id IN ($3,$4)',
      [ownerId, scope, before.from_project_id, before.to_project_id, now],
    );
    return {
      entityId: before.id,
      projectId: before.from_project_id,
      eventType: 'project.relation_deleted',
      before,
      after,
    };
  }
  const before = await loadProject(tx, ownerId, scope, command.projectId, command.expectedVersion);
  // A template is a read-only snapshot: archived or completed projects may still be reused.
  if (command.type === 'projectTemplate.save')
    return executeProjectTemplate(tx, ownerId, command, now, {
      id: before.id,
      version: before.version,
    });
  if (command.type !== 'project.restore') editable(before);
  let eventType: ProjectDepthEvent;
  let effects: Record<string, unknown> = {};
  if (command.type === 'project.configure') {
    if (before.lifecycle === 'completed')
      throw new DomainError(
        'INVALID_STATE',
        'Reabra o projeto antes de alterar seu critério, meta ou estado.',
      );
    projectTargetBoundary(command.targetPrecision, command.targetValue);
    await tx.query(
      'UPDATE projects SET criteria=$2,description=$3,lifecycle=$4,target_precision=$5,target_value=$6 WHERE id=$1',
      [
        before.id,
        command.criteria,
        command.description,
        command.lifecycle,
        command.targetPrecision,
        command.targetValue,
      ],
    );
    eventType = 'project.configured';
  } else if (command.type === 'project.complete') {
    await assertReviewRevision(tx, ownerId, scope, command.reviewRevision, revision - 1);
    if (before.lifecycle === 'completed')
      throw new DomainError('INVALID_STATE', 'Este projeto já foi concluído.');
    let review = await readProjectReview(tx, ownerId, scope, before.id);
    if (command.bulkDecision) {
      // PRO-03: uma decisão para todas as pendências; vira decisões individuais com a mesma nota.
      const { action, note } = command.bulkDecision;
      command.decisions = [
          ...review.tasks.map((t) => ({ kind: 'task' as const, id: t.id, action, targetProjectId: null, note })),
          ...review.milestones.map((m) => ({
            kind: 'milestone' as const,
            id: m.id,
            action: action === 'complete' ? ('achieve' as const) : ('keep' as const),
            targetProjectId: null,
            note: action === 'complete' ? note : note || 'Mantido em decisão em lote.',
          })),
      ];
    }
    const decided = command.decisions
      ? await applyCompletionDecisions(tx, ownerId, scope, before.id, review, command, sub)
      : null;
    if (decided) review = decided.review;
    assertProjectCompletion(
      before.criteria,
      // Explicit, justified decisions replace the global acknowledgement for tasks and milestones.
      decided ? { ...review.pending, tasks: 0, milestones: 0 } : review.pending,
      command,
      review.outsideTarget.length,
      review.continuing.studyPrograms.length +
        review.continuing.followups.length +
        review.continuing.curricula.length,
    );
    const completionId = randomUUID();
    await tx.query(
      'INSERT INTO project_completions(id,owner_id,scope,project_id,criteria,evidence,pending_tasks,pending_milestones,pending_dependencies,confirmed_at,recorded_revision,decisions,mode) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)',
      [
        completionId,
        ownerId,
        scope,
        before.id,
        before.criteria,
        command.evidence,
        review.pending.tasks,
        review.pending.milestones,
        review.pending.dependencies,
        now,
        revision,
        JSON.stringify(decided?.records ?? []),
        command.simple ? 'simple' : 'formal',
      ],
    );
    await tx.query("UPDATE projects SET lifecycle='completed',completion_mode=$2 WHERE id=$1", [before.id, command.simple ? 'simple' : 'formal']);
    before.review = {
      revision: command.reviewRevision,
      pending: review.pending,
      outsideTarget: review.outsideTarget,
      continuing: review.continuing,
    };
    effects = {
      completionId,
      pending: review.pending,
      outsideTarget: review.outsideTarget,
      acknowledgedPending: command.acknowledgePending,
      ...(decided ? { decisions: decided.records } : {}),
      continuing: review.continuing,
      suspendedByProjectCompletion:
        review.continuing.studyPrograms.length + review.continuing.followups.length > 0,
    };
    eventType = 'project.completed';
  } else if (command.type === 'project.reopen') {
    if (before.lifecycle !== 'completed')
      throw new DomainError('INVALID_STATE', 'Somente um projeto concluído pode ser reaberto.');
    await tx.query("UPDATE projects SET lifecycle='active' WHERE id=$1", [before.id]);
    eventType = 'project.reopened';
  } else if (command.type === 'project.archive') {
    await assertReviewRevision(tx, ownerId, scope, command.reviewRevision, revision - 1);
    const review = await readProjectReview(tx, ownerId, scope, before.id);
    const handled: Array<{ taskId: string; action: 'detach' | 'archive'; operationId: string }> = [];
    if (command.taskHandling && command.taskHandling !== 'keep') {
      if (!sub) throw new DomainError('INVALID_STATE', 'Esta ação precisa do executor de operações.');
      for (const task of review.tasks) {
        const row = (
          await tx.query<{ version: number }>(
            'SELECT version FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
            [ownerId, scope, task.id],
          )
        ).rows[0];
        if (!row) continue;
        const result = await sub(
          command.taskHandling === 'archive'
            ? { type: 'task.archive', scope, taskId: task.id, expectedVersion: row.version }
            : {
                type: 'task.move',
                scope,
                taskId: task.id,
                expectedVersion: row.version,
                projectId: null,
                position: (
                  await tx.query<{ count: number }>(
                    'SELECT count(*)::integer AS count FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id IS NULL AND deleted_at IS NULL',
                    [ownerId, scope],
                  )
                ).rows[0].count,
              },
        );
        handled.push({ taskId: task.id, action: command.taskHandling, operationId: result.receipt.operationId });
      }
    }
    await tx.query('UPDATE projects SET archived_at=$2 WHERE id=$1', [before.id, now]);
    effects = {
      ...(handled.length ? { taskHandling: command.taskHandling, handledTasks: handled } : {}),
      pending: review.pending,
      continuing: review.continuing,
      dependentProjectIds: review.dependents.map((row) => row.projectId),
    };
    eventType = 'project.archived';
  } else if (command.type === 'project.restore') {
    if (!before.archived_at)
      throw new DomainError('INVALID_STATE', 'Este projeto não está arquivado.');
    // Optional conference: the restore was reviewed against this exact workspace revision.
    if (command.reviewRevision !== undefined)
      await assertReviewRevision(tx, ownerId, scope, command.reviewRevision, revision - 1);
    await tx.query('UPDATE projects SET archived_at=NULL WHERE id=$1', [before.id]);
    eventType = 'project.restored';
  } else if (command.type === 'project.relation.create') {
    const destination = await loadProject(tx, ownerId, scope, command.toProjectId);
    editable(destination);
    const relations = (
      await tx.query<ProjectRelation>(
        'SELECT from_project_id AS "fromProjectId",to_project_id AS "toProjectId",type FROM project_relations WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL',
        [ownerId, scope],
      )
    ).rows;
    assertProjectRelation(relations, before.id, destination.id, command.relationType);
    const relationId = randomUUID();
    const after = (
      await tx.query<Record<string, unknown>>(
        'INSERT INTO project_relations(id,owner_id,scope,from_project_id,to_project_id,type,strength,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING *',
        [relationId, ownerId, scope, before.id, destination.id, command.relationType, command.relationType === 'depends_on' ? (command.strength ?? 'required') : 'recommended', now],
      )
    ).rows[0];
    await tx.query(
      'UPDATE projects SET version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id IN ($3,$4)',
      [ownerId, scope, before.id, destination.id, now],
    );
    return {
      entityId: relationId,
      projectId: before.id,
      eventType: 'project.relation_created',
      before: { projectId: before.id, projectVersion: before.version },
      after,
    };
  } else {
    await assertReviewRevision(tx, ownerId, scope, command.reviewRevision, revision - 1);
    if (before.lifecycle === 'completed')
      throw new DomainError(
        'INVALID_STATE',
        'Reabra o projeto antes de acrescentar etapas ou marcos.',
      );
    if (command.sourceProjectId === before.id)
      throw new DomainError('VALIDATION_ERROR', 'Escolha outro projeto como origem da estrutura.');
    const preview = await previewStructure(tx, ownerId, scope, command.sourceProjectId);
    if (
      command.stageIds.some((id) => !preview.stages.some((row) => row.id === id)) ||
      command.milestoneIds.some((id) => !preview.milestones.some((row) => row.id === id))
    )
      throw new DomainError(
        'NOT_FOUND',
        'Um registro selecionado não pertence à estrutura de origem.',
      );
    const createdStages: string[] = [],
      createdMilestones: string[] = [];
    let position = (
      await tx.query<{ count: number }>(
        'SELECT count(*)::integer AS count FROM project_stages WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL',
        [ownerId, scope, before.id],
      )
    ).rows[0].count;
    for (const stage of preview.stages.filter((row) => command.stageIds.includes(row.id))) {
      const id = randomUUID();
      createdStages.push(id);
      await tx.query(
        'INSERT INTO project_stages(id,owner_id,scope,project_id,name,position,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',
        [id, ownerId, scope, before.id, stage.name, position++, now],
      );
    }
    for (const milestone of preview.milestones.filter((row) =>
      command.milestoneIds.includes(row.id),
    )) {
      const id = randomUUID();
      createdMilestones.push(id);
      await tx.query(
        'INSERT INTO project_milestones(id,owner_id,scope,project_id,title,criteria,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',
        [id, ownerId, scope, before.id, milestone.title, milestone.criteria, now],
      );
    }
    effects = {
      sourceProjectId: preview.sourceProjectId,
      createdStageIds: createdStages,
      createdMilestoneIds: createdMilestones,
    };
    eventType = 'project.structure_applied';
  }
  const after = (
    await tx.query<ProjectRow>(
      'UPDATE projects SET version=version+1,updated_at=$2 WHERE id=$1 RETURNING *',
      [before.id, now],
    )
  ).rows[0];
  return {
    entityId: before.id,
    projectId: before.id,
    eventType,
    before,
    after: { ...after, ...effects },
  };
}

interface DecisionRecord extends Record<string, unknown> {
  kind: ProjectCompletionDecision['kind'];
  id: string;
  title: string;
  action: ProjectCompletionDecision['action'];
  targetProjectId: string | null;
  note: string;
  operationId: string | null;
}
/**
 * Every pending task/milestone needs exactly one decision. Non-keep decisions run as their own
 * audited commands (same actor/source) inside this transaction; `keep` stays open with justification.
 */
async function applyCompletionDecisions(
  tx: Transaction,
  ownerId: string,
  scope: Scope,
  projectId: string,
  review: ProjectReview,
  command: Extract<ProjectDepthCommand, { type: 'project.complete' }>,
  sub?: SubCommandRunner,
): Promise<{ review: ProjectReview; records: DecisionRecord[] }> {
  const decisions = command.decisions ?? [];
  const pending = new Map<string, { kind: 'task' | 'milestone'; title: string }>([
    ...review.tasks.map((t) => [t.id, { kind: 'task' as const, title: t.title }] as const),
    ...review.milestones.map((m) => [m.id, { kind: 'milestone' as const, title: m.title }] as const),
  ]);
  const missing = [...pending.keys()].filter((id) => !decisions.some((d) => d.id === id));
  const unknown = decisions.filter((d) => pending.get(d.id)?.kind !== d.kind);
  if (missing.length || unknown.length)
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      missing.length
        ? `Decida sobre cada pendência antes de concluir (${missing.length} sem decisão).`
        : 'Uma decisão não corresponde a uma pendência atual do projeto. Atualize a revisão.',
    );
  if (decisions.some((d) => d.action !== 'keep') && !sub)
    throw new DomainError('INVALID_STATE', 'Esta conclusão precisa do executor de operações.');
  const records: DecisionRecord[] = [];
  for (const decision of decisions) {
    const title = pending.get(decision.id)!.title;
    let operationId: string | null = null;
    if (decision.kind === 'task' && decision.action !== 'keep') {
      const task = (
        await tx.query<{ version: number }>(
          'SELECT version FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
          [ownerId, scope, decision.id],
        )
      ).rows[0];
      if (!task) throw new DomainError('NOT_FOUND', 'Tarefa não encontrada neste âmbito.');
      if (decision.action === 'move') {
        if (decision.targetProjectId === projectId)
          throw new DomainError('VALIDATION_ERROR', 'Escolha outro projeto para receber a tarefa.');
        if (decision.targetProjectId) {
          const target = await loadProject(tx, ownerId, scope, decision.targetProjectId);
          if (target.archived_at || target.lifecycle === 'completed')
            throw new DomainError(
              'INVALID_STATE',
              'O projeto de destino precisa estar ativo (nem arquivado, nem concluído).',
            );
        }
      }
      const position =
        decision.action === 'move'
          ? (
              await tx.query<{ count: number }>(
                'SELECT count(*)::integer AS count FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id IS NOT DISTINCT FROM $3::uuid AND deleted_at IS NULL',
                [ownerId, scope, decision.targetProjectId],
              )
            ).rows[0].count
          : 0;
      const result = await sub!(
        decision.action === 'complete'
          ? {
              type: 'task.progress',
              scope,
              taskId: decision.id,
              expectedVersion: task.version,
              kind: 'complete',
              note: decision.note || 'Concluída na conclusão do projeto.',
            }
          : decision.action === 'move'
            ? {
                type: 'task.move',
                scope,
                taskId: decision.id,
                expectedVersion: task.version,
                projectId: decision.targetProjectId,
                position,
              }
            : { type: 'task.archive', scope, taskId: decision.id, expectedVersion: task.version },
      );
      operationId = result.receipt.operationId;
    } else if (decision.kind === 'milestone' && decision.action === 'achieve') {
      const milestone = (
        await tx.query<{
          version: number;
          title: string;
          criteria: string;
          dueDate: string | null;
        }>(
          `SELECT version,title,criteria,to_char(due_date,'YYYY-MM-DD') AS "dueDate" FROM project_milestones WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL`,
          [ownerId, scope, decision.id],
        )
      ).rows[0];
      if (!milestone) throw new DomainError('NOT_FOUND', 'Marco não encontrado neste âmbito.');
      if (!milestone.criteria.trim())
        throw new DomainError(
          'VALIDATION_ERROR',
          `O marco "${milestone.title}" não tem critério. Defina-o ou mantenha o marco pendente com justificativa.`,
        );
      const result = await sub!({
        type: 'milestone.update',
        scope,
        milestoneId: decision.id,
        expectedVersion: milestone.version,
        title: milestone.title,
        criteria: milestone.criteria,
        dueDate: milestone.dueDate,
        evidence: decision.note || command.evidence,
        status: 'achieved',
      });
      operationId = result.receipt.operationId;
    }
    records.push({
      kind: decision.kind,
      id: decision.id,
      title,
      action: decision.action,
      targetProjectId: decision.targetProjectId,
      note: decision.note,
      operationId,
    });
  }
  const after = await readProjectReview(tx, ownerId, scope, projectId);
  const kept = new Set(decisions.filter((d) => d.action === 'keep').map((d) => d.id));
  const stillPending = [...after.tasks.map((t) => t.id), ...after.milestones.map((m) => m.id)];
  // An action that did not resolve its item (or a new pending item) invalidates the decision set.
  if (stillPending.some((id) => !kept.has(id)))
    throw new DomainError(
      'VERSION_CONFLICT',
      'As pendências mudaram durante a conclusão. Atualize a revisão e decida novamente.',
    );
  return { review: after, records };
}
