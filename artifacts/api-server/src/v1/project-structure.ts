import { randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type { Command, DomainEvent, Scope } from '@imperador/contracts';
import { assertMilestone, assertStageProject, DomainError } from '@imperador/domain';
import { assertPreparationTargetDeletion, transferStudyStage } from './preparation-resources';

type StructureCommand = Extract<Command, { type: `stage.${string}` | `milestone.${string}` }>;
export interface StructureEntity {
  id: string;
  owner_id: string;
  scope: Scope;
  project_id: string;
  version: number;
  deleted_at: string | null;
  [key: string]: unknown;
}
async function load(
  tx: Transaction,
  table: 'projects' | 'project_stages' | 'project_milestones',
  ownerId: string,
  scope: Scope,
  id: string,
  version?: number,
): Promise<StructureEntity> {
  const { rows } = await tx.query<StructureEntity>(
    `SELECT * FROM ${table} WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL FOR UPDATE`,
    [ownerId, scope, id],
  );
  if (!rows[0]) throw new DomainError('NOT_FOUND', 'Registro não encontrado neste âmbito.');
  if (version !== undefined && rows[0].version !== version)
    throw new DomainError(
      'VERSION_CONFLICT',
      'Este registro mudou. Consulte a versão atual antes de alterar.',
    );
  return rows[0];
}
async function reorder(
  tx: Transaction,
  ownerId: string,
  scope: Scope,
  projectId: string,
  now: string,
  moved?: { id: string; position: number },
) {
  const { rows } = await tx.query<{ id: string; position: number }>(
    'SELECT id,position FROM project_stages WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL ORDER BY position,id FOR UPDATE',
    [ownerId, scope, projectId],
  );
  const sequence = rows.filter((row) => row.id !== moved?.id);
  if (moved) {
    if (moved.position > sequence.length)
      throw new DomainError('VALIDATION_ERROR', 'A posição está fora das etapas do projeto.');
    sequence.splice(
      moved.position,
      0,
      rows.find((row) => row.id === moved.id)!,
    );
  }
  for (const [position, row] of sequence.entries()) {
    if (row.position !== position || row.id === moved?.id)
      await tx.query(
        'UPDATE project_stages SET position=$2,version=version+1,updated_at=$3 WHERE id=$1 AND owner_id=$4 AND scope=$5 AND project_id=$6 AND deleted_at IS NULL',
        [row.id, position, now, ownerId, scope, projectId],
      );
  }
}
export async function executeStructure(
  tx: Transaction,
  ownerId: string,
  command: StructureCommand,
  now: string,
) {
  const scope = command.scope;
  const stage = command.type.startsWith('stage.');
  const targetType = stage ? ('stage' as const) : ('milestone' as const);
  const targetTable = stage ? ('project_stages' as const) : ('project_milestones' as const);
  let entityId: string,
    projectId: string,
    before: StructureEntity | null = null;
  let effects: Array<{ id: string; version: number; stageId: string | null }> = [];
  let studyEffects: Awaited<ReturnType<typeof transferStudyStage>> = [];
  let eventType: DomainEvent['type'];
  if (command.type === 'stage.create' || command.type === 'milestone.create') {
    await load(tx, 'projects', ownerId, scope, command.projectId);
    projectId = command.projectId;
    entityId = randomUUID();
    if (command.type === 'stage.create') {
      eventType = 'stage.created';
      await tx.query(
        'INSERT INTO project_stages(id,owner_id,scope,project_id,name,position,created_at,updated_at) VALUES($1,$2,$3,$4,$5,(SELECT count(*) FROM project_stages WHERE owner_id=$2 AND scope=$3 AND project_id=$4 AND deleted_at IS NULL),$6,$6)',
        [entityId, ownerId, scope, projectId, command.name, now],
      );
    } else {
      eventType = 'milestone.created';
      await tx.query(
        'INSERT INTO project_milestones(id,owner_id,scope,project_id,title,criteria,due_date,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)',
        [
          entityId,
          ownerId,
          scope,
          projectId,
          command.title,
          command.criteria,
          command.dueDate,
          now,
        ],
      );
    }
  } else {
    entityId = 'stageId' in command ? command.stageId : command.milestoneId;
    before = await load(tx, targetTable, ownerId, scope, entityId, command.expectedVersion);
    projectId = before.project_id;
    if (command.type === 'stage.update') {
      eventType = 'stage.updated';
      await tx.query(
        'UPDATE project_stages SET name=$2,version=version+1,updated_at=$3 WHERE id=$1',
        [entityId, command.name, now],
      );
    } else if (command.type === 'stage.reorder') {
      eventType = 'stage.reordered';
      await reorder(tx, ownerId, scope, projectId, now, {
        id: entityId,
        position: command.position,
      });
    } else if (command.type === 'stage.delete') {
      if (command.destinationStageId === entityId)
        throw new DomainError(
          'VALIDATION_ERROR',
          'A etapa de destino deve ser diferente da etapa removida.',
        );
      if (command.destinationStageId) {
        const destination = await load(
          tx,
          'project_stages',
          ownerId,
          scope,
          command.destinationStageId,
        );
        assertStageProject(
          { scope: destination.scope, projectId: destination.project_id },
          scope,
          projectId,
        );
      }
      studyEffects = await transferStudyStage(
        tx,
        ownerId,
        scope,
        entityId,
        command.destinationStageId,
        now,
      );
      effects = (
        await tx.query<{ id: string; version: number; stageId: string | null }>(
          'UPDATE tasks SET stage_id=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND stage_id=$6 AND deleted_at IS NULL RETURNING id,version,stage_id AS "stageId"',
          [ownerId, scope, projectId, command.destinationStageId, now, entityId],
        )
      ).rows;
      if (effects.length && !studyEffects.length)
        await touchStage(tx, ownerId, scope, command.destinationStageId, now);
      await tx.query(
        'UPDATE project_stages SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [ownerId, scope, entityId, now],
      );
      await reorder(tx, ownerId, scope, projectId, now);
      eventType = 'stage.deleted';
    } else if (command.type === 'milestone.update') {
      assertMilestone(command);
      await tx.query(
        'UPDATE project_milestones SET title=$2,criteria=$3,due_date=$4,evidence=$5,status=$6,version=version+1,updated_at=$7 WHERE id=$1',
        [
          entityId,
          command.title,
          command.criteria,
          command.dueDate,
          command.evidence,
          command.status,
          now,
        ],
      );
      eventType = 'milestone.updated';
    } else {
      await assertPreparationTargetDeletion(tx, ownerId, scope, 'milestone', entityId);
      await tx.query(
        'UPDATE project_milestones SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [ownerId, scope, entityId, now],
      );
      eventType = 'milestone.deleted';
    }
  }
  return { entityId, projectId, before, targetType, targetTable, eventType, effects, studyEffects };
}
export async function touchStage(
  tx: Transaction,
  ownerId: string,
  scope: Scope,
  stageId: string | null,
  now: string,
) {
  // Membership changes invalidate destructive previews even when the name/order is unchanged.
  if (stageId)
    await tx.query(
      'UPDATE project_stages SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
      [ownerId, scope, stageId, now],
    );
}
export async function assignStage(
  tx: Transaction,
  ownerId: string,
  scope: Scope,
  taskId: string,
  projectId: string | null,
  previousStageId: string | null,
  stageId: string | null,
  now: string,
) {
  if (stageId) {
    const stage = await load(tx, 'project_stages', ownerId, scope, stageId);
    assertStageProject({ scope: stage.scope, projectId: stage.project_id }, scope, projectId);
  }
  await tx.query('UPDATE tasks SET stage_id=$2,version=version+1,updated_at=$3 WHERE id=$1', [
    taskId,
    stageId,
    now,
  ]);
  if (previousStageId !== stageId) {
    await touchStage(tx, ownerId, scope, previousStageId, now);
    await touchStage(tx, ownerId, scope, stageId, now);
  }
}
