import { isProjectDevelopment } from '@imperador/domain';
import { executeProjectDevelopment } from './project-development';
import { isAdvancedStudies } from '@imperador/domain';
import { executeAdvancedStudies } from './advanced-studies';
import { isGoal } from '@imperador/domain';
import { executeGoal } from './goals';
import { isTreatment } from '@imperador/domain';
import { executeTreatment } from './treatments';
import { recomputeTask } from './task-activity-state';
import {
  assertStudyTaskReopen,
  settleStudyTask,
  pauseStudyTask,
  assertTaskStudyRelations,
  assertPreparationTargetDeletion,
} from './preparation-resources';
import { applyTaskPlan, assertAction, assertUnlinked, assertReactivation } from './task-planning';
import {
  isProjectDepth,
  parseProjectCreateDetails,
} from '@imperador/domain/src/project-depth';
import { isTaskDepth } from '@imperador/domain/src/task-depth';
import { executeProjectDepth } from './project-depth';
import { subCommandRunner } from './task-subcommand';
import { executeTaskDepth } from './task-depth';
import { isPreparationResource } from '@imperador/domain/src/preparation-resources';
import { executePreparationResource } from './preparation-resources';
import { executeProjectPreparation } from './project-preparation';
import { isKnowledge } from '@imperador/domain/src/knowledge';
import { isStudies } from '@imperador/domain/src/studies';
import { executeKnowledge } from './knowledge';
import { executeStudies } from './studies';
import { STUDY_HEARTBEAT_TOLERANCE_MS } from './studies-sessions';
import { executeDayPlan } from './day-plan';
import { executeNotice } from './notices';
import { isNotice } from '@imperador/domain';
import { isCalendarEventCommand, isDayPlan, isFinance, isFocus, isFollowupCheck, isHealth, isRoutine } from '@imperador/domain';
import { executeFinance } from './finance';
import { executeRoutine } from './routine';
import { executeFocus } from './focus';
import { isProjectDiscard } from '@imperador/domain';
import { executeProjectDiscard } from './project-discard';
import { executeHealth } from './health';
import { isSettings } from '@imperador/domain';
import { executeSettings } from './settings';
import { isPortability } from '@imperador/domain';
import { isAutomation } from '@imperador/domain';
import { executeAutomation } from './automations';
import { executePortability, reservePortabilityRevision } from './portability';
import {
  assertLearningIntegrity,
  assertLearningSchedule,
  snapshotLearningSchedule,
  snapshotLinkedStudyTaskPlans,
  assertLinkedStudyTaskPlans,
} from './learning-guard';
import type { ProjectPreparationIds } from '@imperador/contracts';
import { assertWritable } from './depth-guard';
import { assertFollowupReopen, executeFollowupCheck, pauseDeletedCheck, settleFollowupTask } from './followups';
import { applyFollowupExtras } from './followup-extras';
import { executeCalendarEvent } from './calendar-events';
import { releaseRecurrenceSuccessor, settleRecurrenceTask } from './task-recurrence';
import { assignStage, executeStructure, touchStage } from './project-structure';
import { assertTaskGraph } from '@imperador/domain';
import { readTasks } from './read-model';
import { createHash, randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type {
  Command,
  CommandRequest,
  CommandResult,
  DomainEvent,
  OperationSource,
  Scope,
  TaskStatus,
} from '@imperador/contracts';
import { DomainError, nextTaskStatus, text } from '@imperador/domain';
import { receiptQuery, resultFromRow, type ReceiptRow } from './read-model';
import { assertDotCommand } from './agent-authz';
export interface TrustedActor {
  source: OperationSource;
  actorId: string;
  credentialId?: string;
  /** V2: identificador de correlação (X-Request-Id ou operação-pai em comandos compostos). */
  correlationId?: string;
}
export const localUser: TrustedActor = Object.freeze({ source: 'user', actorId: 'user:local' });

const SECRET_AUDIT_KEY = /(?:token|secret|password|hash|credential|totp|mfa|api_?key|authorization|cookie|csrf)/i;
const REDACTED_AUDIT_VALUE = '[oculto]';

function sanitizeAuditPayload(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || typeof value !== 'object' || depth > 8) return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeAuditPayload(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_AUDIT_KEY.test(key) ? REDACTED_AUDIT_VALUE : sanitizeAuditPayload(val, depth + 1);
  }
  return out;
}

function extractAuditVersion(state: unknown): number | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const v = (state as Record<string, unknown>).version;
  return typeof v === 'number' && Number.isInteger(v) ? v : null;
}
interface Entity {
  id: string;
  owner_id: string;
  scope: Scope;
  version: number;
  project_id?: string | null;
  stage_id?: string | null;
  task_id?: string;
  status?: TaskStatus;
  position?: number;
  deleted_at: string | null;
  [key: string]: unknown;
}
async function entity(
  tx: Transaction,
  table: 'projects' | 'tasks' | 'task_activity' | 'followups',
  ownerId: string,
  scope: Scope,
  id: string,
  version?: number,
): Promise<Entity> {
  const found = await tx.query<Entity>(
    `SELECT * FROM ${table} WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL FOR UPDATE`,
    [ownerId, scope, id],
  );
  if (!found.rows[0]) throw new DomainError('NOT_FOUND', 'Registro não encontrado neste âmbito.');
  if (version !== undefined && found.rows[0].version !== version)
    throw new DomainError(
      'VERSION_CONFLICT',
      'Este registro mudou. Consulte a versão atual antes de alterar.',
    );
  return found.rows[0];
}
function audit(row: Entity | null) {
  if (!row) return null;
  const keys = [
    'id',
    'version',
    'project_id',
    'stage_id',
    'task_id',
    'status',
    'position',
    'kind',
    'deleted_at',
    'due_date',
    'followup_id',
    'followup_occurrence',
    'interval_days',
    'next_check_date',
    'external_due_date',
    'study_subject_id',
    'study_program_id',
    'study_occurrence_date',
    'study_occurrence',
  ];
  return Object.fromEntries(
    keys.filter((key) => row[key] !== undefined).map((key) => [key, row[key]]),
  );
}
async function order(
  tx: Transaction,
  table: 'projects' | 'tasks',
  ownerId: string,
  scope: Scope,
  now: string,
  projectId?: string | null,
  moved?: { id: string; position: number },
) {
  const params: unknown[] = [ownerId, scope];
  if (table === 'tasks') params.push(projectId ?? null);
  const rows = await tx.query<{ id: string; position: number }>(
    `SELECT id,position FROM ${table} WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ${table === 'tasks' ? 'AND project_id IS NOT DISTINCT FROM $3::uuid' : ''} ORDER BY position,id`,
    params,
  );
  const sequence = rows.rows.filter((row) => row.id !== moved?.id);
  if (moved) {
    if (moved.position > sequence.length)
      throw new DomainError('VALIDATION_ERROR', 'A posição está fora desta lista.');
    const target = rows.rows.find((row) => row.id === moved.id)!;
    sequence.splice(moved.position, 0, target);
  }
  for (const [position, row] of sequence.entries()) {
    if (row.position !== position)
      await tx.query(
        `UPDATE ${table} SET position=$2,version=version+$3,updated_at=$4 WHERE id=$1`,
        [row.id, position, row.id === moved?.id ? 0 : 1, now],
      );
  }
}
export async function assertActor(
  tx: Pick<Transaction, 'query'>,
  ownerId: string,
  actor: TrustedActor,
) {
  if (actor.source === 'dot') {
    const active = await tx.query(
      'SELECT 1 FROM agent_credentials WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL AND actor_id=$3',
      [ownerId, actor.credentialId ?? null, actor.actorId],
    );
    if (actor.actorId !== 'agent:dot' || !active.rows.length)
      throw new DomainError(
        'UNAUTHORIZED',
        'A credencial do operador foi revogada ou não é válida.',
      );
  } else if (actor.source === 'user' && actor.actorId !== 'user:local')
    throw new DomainError('UNAUTHORIZED', 'Identidade local inválida.');
  else if (actor.source === 'atena' && actor.actorId !== 'agent:atena')
    throw new DomainError('UNAUTHORIZED', 'Identidade da Atena inválida.');
}
/**
 * ARQ-03: pulso de execução. Só renova o estado técnico (último sinal e segmentos). Não incrementa a
 * revisão de negócio, não grava recibo, evento nem auditoria: nada de que uma prévia dependa muda.
 * Retorna null quando o pulso muda o estado (intervalo incerto); então segue o caminho completo e auditado.
 */
async function executeLightPulse(
  tx: Transaction,
  ownerId: string,
  command: Command,
  actor: TrustedActor,
  operationId: string,
  clock: Date,
): Promise<CommandResult | null> {
  const now = clock.toISOString();
  if (command.type === 'studySession.heartbeat') {
    const row = (
      await tx.query<{ data: { status?: string; lastHeartbeatAt?: string | null } }>(
        "SELECT data FROM study_sessions WHERE owner_id=$1 AND scope='pessoal' AND id=$2",
        [ownerId, command.id],
      )
    ).rows[0];
    const last = row?.data.lastHeartbeatAt ? Date.parse(row.data.lastHeartbeatAt) : NaN;
    const delta = clock.valueOf() - last;
    if (row?.data.status !== 'active' || !(delta >= 0 && delta <= STUDY_HEARTBEAT_TOLERANCE_MS))
      return null;
  } else if (command.type !== 'focus.heartbeat') return null;
  await assertWritable(tx, ownerId, command);
  const subActor: TrustedActor = actor.correlationId ? actor : { ...actor, correlationId: operationId };
  const extension = isFocus(command)
    ? await executeFocus(tx, ownerId, command, now, actor.source, subCommandRunner(operationId, (sub) => executeCommandEffect(tx, ownerId, sub, subActor, clock, true)))
    : await executeStudies(tx, ownerId, command as never, now, 0, actor.source);
  const revision =
    (
      await tx.query<{ revision: number }>(
        'SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2',
        [ownerId, command.scope],
      )
    ).rows[0]?.revision ?? 0;
  return {
    receipt: {
      operationId,
      commandType: command.type,
      entityId: extension.entityId,
      revision,
      createdAt: now,
      replayed: false,
      source: actor.source,
      actorId: actor.actorId,
    },
    event: {
      id: randomUUID(),
      type: extension.eventType,
      entityId: extension.entityId,
      projectId: extension.projectId,
      operationId,
      revision,
      occurredAt: now,
      source: actor.source,
      actorId: actor.actorId,
    },
  };
}
export async function executeCommand(
  tx: Transaction,
  ownerId: string,
  request: CommandRequest,
  actor: TrustedActor,
  clock = new Date(),
): Promise<CommandResult> {
  return executeCommandEffect(tx, ownerId, request, actor, clock);
}

// Only this module can defer the final task/block check for a child command. No request or actor
// field grants that ability; every public entry point validates the complete resulting operation.
async function executeCommandEffect(
  tx: Transaction,
  ownerId: string,
  request: CommandRequest,
  actor: TrustedActor,
  clock: Date,
  child = false,
): Promise<CommandResult> {
  await assertActor(tx, ownerId, actor);
  const { operationId, command, guideRunId } = request;
  await assertDotCommand(tx, ownerId, actor, command, clock);
  const hash = createHash('sha256')
    .update(JSON.stringify(guideRunId ? { command, guideRunId } : command))
    .digest('hex');
  const previous = await tx.query<ReceiptRow>(receiptQuery, [ownerId, operationId]);
  if (previous.rows[0]) {
    if (previous.rows[0].request_hash !== hash)
      throw new DomainError('IDEMPOTENCY_CONFLICT', 'Esta operação já identifica outro pedido.');
    return resultFromRow(previous.rows[0], true);
  }
  if (
    (
      await tx.query(
        'SELECT 1 FROM onboarding_action_receipts WHERE owner_id=$1 AND operation_id=$2 UNION ALL SELECT 1 FROM entity_editor_receipts WHERE owner_id=$1 AND operation_id=$2',
        [ownerId, operationId],
      )
    ).rows.length
  )
    throw new DomainError(
      'IDEMPOTENCY_CONFLICT',
      'Esta operação já identifica uma ação do percurso.',
    );
  if (guideRunId) {
    if (actor.source !== 'user')
      throw new DomainError(
        'FORBIDDEN_ACTION',
        'Ações do operador não comprovam etapas humanas do percurso.',
      );
    const run = await tx.query<{ status: string }>(
      'SELECT status FROM onboarding_runs WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [ownerId, command.scope, guideRunId],
    );
    if (!run.rows[0] || run.rows[0].status === 'not_started')
      throw new DomainError('NOT_FOUND', 'Percurso não encontrado neste âmbito.');
  }
  if (
    !guideRunId &&
    (command.type === 'studySession.heartbeat' || command.type === 'focus.heartbeat')
  ) {
    const light = await executeLightPulse(tx, ownerId, command, actor, operationId, clock);
    if (light) return light;
  }
  const now = clock.toISOString();
  const scope = command.scope;
  if (isPortability(command)) {
    if (actor.source !== 'user') throw new DomainError('FORBIDDEN_ACTION', 'A recuperação de dados exige a sessão do proprietário.');
    await reservePortabilityRevision(tx, ownerId, command);
  }
  const revision = (
    await tx.query<{ revision: number }>(
      'UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope=$2 RETURNING revision',
      [ownerId, scope],
    )
  ).rows[0].revision;
  await assertWritable(tx, ownerId, command);
  await assertLearningIntegrity(tx, ownerId, command);
  const scheduleBefore = await snapshotLearningSchedule(tx, ownerId, command, now);
  const linkedStudyPlansBefore = child ? null : await snapshotLinkedStudyTaskPlans(tx, ownerId, command);
  const studyProgramsBefore =
    'taskId' in command || 'activityId' in command
      ? (
          await tx.query<Record<string, unknown> & { id: string }>(
            `SELECT p.* FROM study_programs p JOIN tasks t ON t.study_program_id=p.id AND t.owner_id=p.owner_id AND t.scope=p.scope
         WHERE t.owner_id=$1 AND t.scope=$2 AND (t.id=$3 OR t.id IN(SELECT task_id FROM task_activity WHERE owner_id=$1 AND scope=$2 AND id=$4)) ORDER BY p.id`,
            [
              ownerId,
              scope,
              'taskId' in command ? command.taskId : null,
              'activityId' in command ? command.activityId : null,
            ],
          )
        ).rows
      : [];
  let entityId = '';
  let projectId: string | null = null;
  let activityId: string | undefined;
  let preparation: ProjectPreparationIds | undefined;
  let eventType: DomainEvent['type'];
  let targetType:
    | 'project'
    | 'task'
    | 'activity'
    | 'followup'
    | 'stage'
    | 'milestone'
    | 'view'
    | 'batch'
    | 'reference'
    | 'subject'
    | 'studyProgram'
    | 'knowledge'
    | 'studies'
    | 'planning'
    | 'calendarEvent'
    | 'notice'
    | 'finance'
    | 'routine'
    | 'focus'
    | 'health'
    | 'portability'
    | 'automation'
    | 'treatment'
    | 'projectNote'
    | 'goal'
    | 'settings';
  let targetTable:
    'projects' | 'tasks' | 'task_activity' | 'followups' | 'project_stages' | 'project_milestones';
  let before: Entity | null = null;
  let effects: Array<{ id: string; version: number; stageId: string | null }> = [];
  let studyEffects: Awaited<ReturnType<typeof executeStructure>>['studyEffects'] = [];
  let extension: {
    entityId: string;
    projectId: string | null;
    eventType: DomainEvent['type'];
    before: unknown;
    after: unknown;
  } | null = null;
  const subActor: TrustedActor = actor.correlationId ? actor : { ...actor, correlationId: operationId };
  if (isProjectDevelopment(command)) {
    extension = await executeProjectDevelopment(tx,ownerId,command,now,actor,subCommandRunner(operationId,(sub)=>executeCommandEffect(tx,ownerId,sub,subActor,clock,true)));
    ({entityId,projectId,eventType}=extension);
    targetType='projectNote';targetTable='projects';
  } else if (isAdvancedStudies(command)) {
    extension = await executeAdvancedStudies(tx, ownerId, command, now);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'studies';
    targetTable = 'tasks';
  } else if (isGoal(command)) {
    extension = await executeGoal(tx, ownerId, command, now, actor.source);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'goal';
    targetTable = 'tasks';
  } else if (isTreatment(command)) {
    extension = await executeTreatment(tx, ownerId, command, now, actor.source);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'treatment';
    targetTable = 'tasks';
  } else if (isAutomation(command)) {
    extension = await executeAutomation(tx, ownerId, command, now, actor.source);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'automation';
    targetTable = 'tasks';
  } else if (isPortability(command)) {
    extension = await executePortability(tx, ownerId, command, now, actor.source);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'portability';
    targetTable = 'tasks';
  } else if (isProjectDiscard(command)) {
    extension = await executeProjectDiscard(tx, ownerId, command, now);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'project';
    targetTable = 'projects';
  } else if (isSettings(command)) {
    extension = await executeSettings(tx, ownerId, command, now, actor.source);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'settings';
    targetTable = 'tasks';
  } else if (isHealth(command)) {
    extension = await executeHealth(tx, ownerId, command, now, actor.source);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'health';
    targetTable = 'tasks';
  } else if (isFocus(command)) {
    extension = await executeFocus(tx, ownerId, command, now, actor.source, subCommandRunner(operationId, (sub) => executeCommandEffect(tx, ownerId, sub, subActor, clock, true)));
    ({ entityId, projectId, eventType } = extension);
    targetType = 'focus';
    targetTable = 'tasks';
  } else if (isRoutine(command)) {
    extension = await executeRoutine(tx, ownerId, command, now, actor.source);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'routine';
    targetTable = 'tasks';
  } else if (isFinance(command)) {
    extension = await executeFinance(tx, ownerId, command, now, actor.source, operationId);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'finance';
    targetTable = 'tasks';
  } else if (isCalendarEventCommand(command)) {
    extension = await executeCalendarEvent(tx, ownerId, command, now, actor.source);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'calendarEvent';
    targetTable = 'tasks';
  } else if (isFollowupCheck(command)) {
    extension = await executeFollowupCheck(tx, ownerId, command, now, revision, operationId);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'followup';
    targetTable = 'tasks';
  } else if (isDayPlan(command)) {
    extension = await executeDayPlan(tx, ownerId, command, now, revision, actor.source, operationId);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'planning';
    targetTable = 'tasks';
  } else if (isNotice(command)) {
    extension = await executeNotice(tx, ownerId, command, now, actor.source);
    ({ entityId, projectId, eventType } = extension);
    targetType = 'notice';
    targetTable = 'tasks';
  } else if (isKnowledge(command) || isStudies(command)) {
    extension = isKnowledge(command)
      ? await executeKnowledge(tx, ownerId, command, now, revision, actor.source)
      : await executeStudies(tx, ownerId, command, now, revision, actor.source, subCommandRunner(operationId, (sub) => executeCommandEffect(tx, ownerId, sub, subActor, clock, true)));
    ({ entityId, projectId, eventType } = extension);
    targetType = isKnowledge(command) ? 'knowledge' : 'studies';
    targetTable = 'tasks';
  } else if (command.type === 'project.prepare') {
    const result = await executeProjectPreparation(
      tx,
      ownerId,
      command,
      now,
      revision,
      actor.source,
    );
    extension = result;
    preparation = result.preparation;
    ({ entityId, projectId, eventType } = result);
    targetType = 'project';
    targetTable = 'projects';
  } else if (isPreparationResource(command)) {
    extension = await executePreparationResource(tx, ownerId, command, now, revision, actor.source);
    ({ entityId, projectId, eventType } = extension);
    targetType = command.type.startsWith('reference.')
      ? 'reference'
      : command.type.startsWith('subject.')
        ? 'subject'
        : command.type === 'task.study'
          ? 'task'
          : 'studyProgram';
    targetTable = 'tasks';
  } else if (isProjectDepth(command) || isTaskDepth(command)) {
    extension = isProjectDepth(command)
      ? await executeProjectDepth(tx, ownerId, command, now, revision, subCommandRunner(operationId, (sub) => executeCommandEffect(tx, ownerId, sub, subActor, clock, true)))
      : await executeTaskDepth(tx, ownerId, command, now, revision, subCommandRunner(operationId, (sub) => executeCommandEffect(tx, ownerId, sub, subActor, clock, true)));
    ({ entityId, projectId, eventType } = extension);
    targetType = command.type.startsWith('view.')
      ? 'view'
      : command.type.startsWith('task.batch')
        ? 'batch'
        : isProjectDepth(command)
          ? 'project'
          : 'task';
    targetTable = 'tasks';
  } else if (
    command.type === 'stage.create' ||
    command.type === 'stage.update' ||
    command.type === 'stage.reorder' ||
    command.type === 'stage.delete' ||
    command.type === 'milestone.create' ||
    command.type === 'milestone.update' ||
    command.type === 'milestone.delete'
  ) {
    ({ entityId, projectId, before, targetType, targetTable, eventType, effects, studyEffects } =
      await executeStructure(tx, ownerId, command, now));
  } else if (
    command.type === 'followup.create' ||
    command.type === 'followup.update' ||
    command.type === 'followup.delete'
  ) {
    targetType = 'followup';
    targetTable = 'followups';
    if (command.type === 'followup.create') {
      if (command.projectId !== null)
        await entity(tx, 'projects', ownerId, scope, command.projectId);
      entityId = randomUUID();
      projectId = command.projectId;
      eventType = 'followup.created';
      await tx.query(
        `INSERT INTO followups(id,owner_id,scope,project_id,title,interval_days,next_check_date,external_due_date,source,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)`,
        [
          entityId,
          ownerId,
          scope,
          projectId,
          command.title,
          command.intervalDays,
          command.nextCheckDate,
          command.externalDueDate,
          actor.source,
          now,
        ],
      );
      await applyFollowupExtras(tx, entityId, command, null, now);
    } else {
      before = await entity(
        tx,
        'followups',
        ownerId,
        scope,
        command.followupId,
        command.expectedVersion,
      );
      entityId = before.id;
      projectId = before.project_id ?? null;
      const open =
        (
          await tx.query(
            `SELECT 1 FROM tasks WHERE owner_id=$1 AND scope=$2 AND followup_id=$3 AND status NOT IN ('completed','cancelled') AND deleted_at IS NULL AND archived_at IS NULL`,
            [ownerId, scope, entityId],
          )
        ).rows.length > 0;
      if (open && (command.type === 'followup.delete' || command.status === 'resolved'))
        throw new DomainError(
          'DEPENDENCY_CONFLICT',
          'Conclua ou exclua a checagem aberta antes de encerrar este acompanhamento.',
        );
      if (command.type === 'followup.delete') {
        eventType = 'followup.deleted';
        await tx.query(
          'UPDATE followups SET deleted_at=$2,updated_at=$2,version=version+1 WHERE id=$1',
          [entityId, now],
        );
      } else {
        if (open && command.projectId !== projectId)
          throw new DomainError(
            'DEPENDENCY_CONFLICT',
            'Trate a checagem aberta antes de mudar o projeto do acompanhamento.',
          );
        const previousDate =
          before.next_check_date instanceof Date
            ? before.next_check_date.toISOString().slice(0, 10)
            : String(before.next_check_date);
        if (open && command.nextCheckDate !== previousDate)
          throw new DomainError(
            'DEPENDENCY_CONFLICT',
            'A checagem já está aberta. Altere o prazo na tarefa; a próxima data será calculada ao concluí-la.',
          );
        if (command.projectId !== null)
          await entity(tx, 'projects', ownerId, scope, command.projectId);
        projectId = command.projectId;
        eventType = 'followup.updated';
        await tx.query(
          `UPDATE followups SET project_id=$2,title=$3,interval_days=$4,next_check_date=$5,external_due_date=$6,status=$7,version=version+1,updated_at=$8,source=$9 WHERE id=$1`,
          [
            entityId,
            projectId,
            command.title,
            command.intervalDays,
            command.nextCheckDate,
            command.externalDueDate,
            command.status,
            now,
            actor.source,
          ],
        );
        await applyFollowupExtras(tx, entityId, command, before as unknown as { interval_days: number }, now);
      }
    }
  } else if (command.type.startsWith('project.')) {
    targetType = 'project';
    targetTable = 'projects';
    if (command.type === 'project.create') {
      entityId = projectId = randomUUID();
      eventType = 'project.created';
      const details =
        command.details === undefined ? null : parseProjectCreateDetails(command.details);
      await tx.query(
        `INSERT INTO projects(id,owner_id,scope,name,outcome,created_at,updated_at,position${details ? ',criteria,description,lifecycle,target_precision,target_value' : ''}) VALUES($1,$2,$3,$4,$5,$6,$6,(SELECT count(*) FROM projects WHERE owner_id=$2 AND scope=$3 AND deleted_at IS NULL)${details ? ',$7,$8,$9,$10,$11' : ''})`,
        [
          entityId,
          ownerId,
          scope,
          command.name,
          command.outcome ?? '',
          now,
          ...(details
            ? [
                details.criteria,
                details.description,
                details.lifecycle,
                details.targetPrecision,
                details.targetValue,
              ]
            : []),
        ],
      );
    } else if (
      command.type === 'project.update' ||
      command.type === 'project.delete' ||
      command.type === 'project.reorder'
    ) {
      before = await entity(
        tx,
        'projects',
        ownerId,
        scope,
        command.projectId,
        command.expectedVersion,
      );
      entityId = projectId = before.id;
      if (command.type === 'project.update') {
        eventType = 'project.updated';
        await tx.query(
          'UPDATE projects SET name=$2,outcome=$3,version=version+1,updated_at=$4 WHERE id=$1',
          [entityId, command.name ?? before.name, command.outcome ?? before.outcome, now],
        );
      } else if (command.type === 'project.delete') {
        await assertPreparationTargetDeletion(tx, ownerId, scope, 'project', entityId);
        if (
          (
            await tx.query(
              'SELECT 1 FROM project_relations WHERE owner_id=$1 AND scope=$2 AND (from_project_id=$3 OR to_project_id=$3) AND deleted_at IS NULL LIMIT 1',
              [ownerId, scope, entityId],
            )
          ).rows.length
        )
          throw new DomainError(
            'DEPENDENCY_CONFLICT',
            'Remova as relações deste projeto antes de excluir.',
          );
        if (
          (
            await tx.query(
              'SELECT 1 FROM project_stages WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL UNION ALL SELECT 1 FROM project_milestones WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL LIMIT 1',
              [ownerId, scope, entityId],
            )
          ).rows.length
        )
          throw new DomainError(
            'DEPENDENCY_CONFLICT',
            'Remova as etapas e os marcos deste projeto antes de excluir.',
          );
        if (
          (
            await tx.query(
              'SELECT 1 FROM followups WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL LIMIT 1',
              [ownerId, scope, entityId],
            )
          ).rows.length
        )
          throw new DomainError(
            'DEPENDENCY_CONFLICT',
            'Mova ou exclua os acompanhamentos deste projeto antes de excluir.',
          );
        if (
          (
            await tx.query(
              'SELECT 1 FROM tasks WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND deleted_at IS NULL LIMIT 1',
              [ownerId, scope, entityId],
            )
          ).rows.length
        )
          throw new DomainError(
            'DEPENDENCY_CONFLICT',
            'Remova ou mova as tarefas deste projeto antes de excluir.',
          );
        eventType = 'project.deleted';
        await tx.query(
          'UPDATE projects SET deleted_at=$2,updated_at=$2,version=version+1 WHERE id=$1',
          [entityId, now],
        );
        await order(tx, 'projects', ownerId, scope, now);
      } else {
        eventType = 'project.reordered';
        await order(tx, 'projects', ownerId, scope, now, undefined, {
          id: entityId,
          position: command.position,
        });
        await tx.query('UPDATE projects SET version=version+1,updated_at=$2 WHERE id=$1', [
          entityId,
          now,
        ]);
      }
    } else throw new DomainError('VALIDATION_ERROR', 'Comando de projeto inválido.');
  } else if (command.type === 'activity.update' || command.type === 'activity.delete') {
    targetType = 'activity';
    targetTable = 'task_activity';
    before = await entity(
      tx,
      'task_activity',
      ownerId,
      scope,
      command.activityId,
      command.expectedVersion,
    );
    const task = await entity(tx, 'tasks', ownerId, scope, before.task_id!);
    entityId = before.id;
    projectId = task.project_id ?? null;
    activityId = before.id;
    if (command.type === 'activity.update') {
      eventType = 'activity.updated';
      const kind = command.kind ?? before.kind;
      if (kind === 'complete' && before.kind !== 'complete')
        await assertAction(tx, ownerId, scope, task.id, true);
      const note = text(
        command.note ?? before.note,
        'Registro de progresso',
        2000,
        kind === 'progress',
      );
      await tx.query(
        'UPDATE task_activity SET kind=$2,note=$3,version=version+1,updated_at=$4 WHERE id=$1',
        [entityId, kind, note, now],
      );
    } else {
      eventType = 'activity.deleted';
      await tx.query(
        'UPDATE task_activity SET deleted_at=$2,updated_at=$2,version=version+1 WHERE id=$1',
        [entityId, now],
      );
    }
    await recomputeTask(tx, ownerId, scope, task.id, now);
  } else if (command.type === 'task.create') {
    // TAR-01: o prazo é opcional; nunca se atribui a data de hoje.
    targetType = 'task';
    targetTable = 'tasks';
    if (command.projectId !== null) await entity(tx, 'projects', ownerId, scope, command.projectId);
    entityId = randomUUID();
    projectId = command.projectId;
    eventType = 'task.created';
    await tx.query(
      `INSERT INTO tasks(id,owner_id,scope,project_id,title,created_at,updated_at,position,due_date,planned_date) VALUES($1,$2,$3,$4,$5,$6,$6,(SELECT count(*) FROM tasks WHERE owner_id=$2 AND scope=$3 AND project_id IS NOT DISTINCT FROM $4::uuid AND deleted_at IS NULL),$7,$8)`,
      [entityId, ownerId, scope, projectId, command.title, now, command.dueDate, command.plannedDate ?? null],
    );
    if (command.inbox)
      await tx.query("UPDATE tasks SET status='inbox',state_status='inbox' WHERE id=$1", [entityId]);
    await applyTaskPlan(tx, ownerId, scope, entityId, command, true);
  } else {
    if (!('taskId' in command))
      throw new DomainError('VALIDATION_ERROR', 'Comando de tarefa inválido.');
    targetType = 'task';
    targetTable = 'tasks';
    before = await entity(tx, 'tasks', ownerId, scope, command.taskId, command.expectedVersion);
    entityId = before.id;
    projectId = before.project_id ?? null;
    if (command.type === 'task.progress') {
      await assertTaskStudyRelations(tx, ownerId, scope, entityId);
      if (command.kind === 'complete' && command.resolveChecklist)
        await tx.query(
          'UPDATE task_checklist SET done=true WHERE owner_id=$1 AND scope=$2 AND task_id=$3 AND subtask_id IS NULL AND NOT done',
          [ownerId, scope, entityId],
        );
      await assertAction(tx, ownerId, scope, entityId, command.kind === 'complete');
      eventType = command.kind === 'complete' ? 'task.completed' : 'task.progress_recorded';
      const status = nextTaskStatus(
        before.status!,
        before.version,
        command.expectedVersion,
        command.kind,
      );
      activityId = randomUUID();
      await tx.query('UPDATE tasks SET status=$2,version=version+1,updated_at=$3 WHERE id=$1', [
        entityId,
        status,
        now,
      ]);
      await tx.query(
        'INSERT INTO task_activity(id,owner_id,scope,task_id,operation_id,kind,note,created_at,updated_at,recorded_revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8,$9)',
        [
          activityId,
          ownerId,
          scope,
          entityId,
          operationId,
          command.kind,
          command.note,
          now,
          revision,
        ],
      );
      await settleFollowupTask(tx, ownerId, scope, entityId, before.status!, clock);
      await settleStudyTask(tx, ownerId, scope, entityId, before.status!, clock);
      await settleRecurrenceTask(tx, ownerId, scope, entityId, before.status!, clock);
    } else if (command.type === 'task.configure') {
      eventType = 'task.updated';
      await applyTaskPlan(tx, ownerId, scope, entityId, command);
      await tx.query('UPDATE tasks SET version=version+1,updated_at=$2 WHERE id=$1', [
        entityId,
        now,
      ]);
      // TAR-02: planejar uma tarefa da Entrada é processá-la; ela sai da Entrada.
      if (before.status === 'inbox')
        await tx.query("UPDATE tasks SET status='open',state_status='open' WHERE id=$1", [entityId]);
    } else if (command.type === 'task.stage') {
      eventType = 'task.updated';
      await assignStage(
        tx,
        ownerId,
        scope,
        entityId,
        projectId,
        before.stage_id ?? null,
        command.stageId,
        now,
      );
    } else if (command.type === 'task.update') {
      eventType = 'task.updated';
      await tx.query('UPDATE tasks SET title=$2,version=version+1,updated_at=$3 WHERE id=$1', [
        entityId,
        command.title,
        now,
      ]);
    } else if (command.type === 'task.delete') {
      if (command.cascade) {
        // Coleta a tarefa e todas as subtarefas descendentes no mesmo âmbito.
        const descendantRows = (
          await tx.query<{ id: string; stage_id: string | null; archived_at: unknown; status: string }>(
            `WITH RECURSIVE tree AS (
               SELECT id, stage_id, archived_at, status FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL
               UNION ALL
               SELECT c.id, c.stage_id, c.archived_at, c.status FROM tasks c JOIN tree p ON c.parent_task_id=p.id
               WHERE c.owner_id=$1 AND c.scope=$2 AND c.deleted_at IS NULL
             ) SELECT id, stage_id, archived_at, status FROM tree`,
            [ownerId, scope, entityId],
          )
        ).rows;
        const allIds = descendantRows.map((r) => r.id);
        const activeFocus = await tx.query(
          "SELECT 1 FROM focus_executions WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND status IN ('active','paused','recovery_required') LIMIT 1",
          [ownerId, scope, allIds],
        );
        if (activeFocus.rows.length)
          throw new DomainError(
            'INVALID_STATE',
            'Encerre ou descarte a sessão de foco em andamento vinculada a esta tarefa ou suas subtarefas antes de excluir.',
          );
        await tx.query(
          'DELETE FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[])',
          [ownerId, scope, allIds],
        );
        await tx.query(
          `DELETE FROM task_dependencies
           WHERE owner_id=$1 AND scope=$2
             AND (
               (task_id=ANY($3::uuid[]) AND NOT (depends_on_id=ANY($3::uuid[])))
               OR (depends_on_id=ANY($3::uuid[]) AND NOT (task_id=ANY($3::uuid[])))
             )`,
          [ownerId, scope, allIds],
        );
        await tx.query(
          'UPDATE study_blocks SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND deleted_at IS NULL',
          [ownerId, scope, allIds, now],
        );
        await tx.query(
          `UPDATE study_sessions SET task_id=NULL, data=jsonb_set(data, '{taskId}', 'null'::jsonb, true), updated_at=$4, version=version+1
           WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) AND deleted_at IS NULL`,
          [ownerId, scope, allIds, now],
        );
        await tx.query(
          'UPDATE tasks SET deleted_at=$4, updated_at=$4, version=version+1 WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[]) AND deleted_at IS NULL',
          [ownerId, scope, allIds, now],
        );
        for (const item of descendantRows) {
          await pauseDeletedCheck(tx, ownerId, scope, item.id, now);
          if (!item.archived_at && !['completed', 'cancelled'].includes(item.status))
            await pauseStudyTask(tx, ownerId, scope, item.id, now);
          await touchStage(tx, ownerId, scope, item.stage_id ?? null, now);
        }
        await order(tx, 'tasks', ownerId, scope, now, projectId);
        eventType = 'task.deleted';
      } else {
        await assertPreparationTargetDeletion(tx, ownerId, scope, 'task', entityId);
        await assertUnlinked(tx, ownerId, scope, entityId);
        eventType = 'task.deleted';
        await tx.query(
          'UPDATE tasks SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND id=$3',
          [ownerId, scope, entityId, now],
        );
        await order(tx, 'tasks', ownerId, scope, now, projectId);
        await pauseDeletedCheck(tx, ownerId, scope, entityId, now);
        if (!before.archived_at && !['completed', 'cancelled'].includes(before.status!))
          await pauseStudyTask(tx, ownerId, scope, entityId, now);
        await touchStage(tx, ownerId, scope, before.stage_id ?? null, now);
      }
    } else if (command.type === 'task.reopen') {
      await assertFollowupReopen(tx, ownerId, scope, entityId);
      await assertStudyTaskReopen(tx, ownerId, scope, entityId);
      if (before.status === 'completed') await releaseRecurrenceSuccessor(tx, ownerId, scope, entityId, now);
      if (before.status !== 'completed')
        throw new DomainError('INVALID_STATE', 'Somente uma tarefa concluída pode ser reaberta.');
      eventType = 'task.reopened';
      await tx.query(
        "UPDATE tasks SET status='open',state_status='open',state_revision=$3,version=version+1,updated_at=$2 WHERE id=$1",
        [entityId, now, revision],
      );
      await assertReactivation(tx, ownerId, scope, entityId);
      await settleFollowupTask(tx, ownerId, scope, entityId, before.status!, clock);
      await settleStudyTask(tx, ownerId, scope, entityId, before.status!, clock);
    } else if (command.type === 'task.move') {
      if (before.study_program_id && command.projectId !== projectId)
        throw new DomainError(
          'DEPENDENCY_CONFLICT',
          'A prática conserva o projeto do programa. Crie outro programa para mudar esse vínculo.',
        );
      if (before.followup_id && command.projectId !== projectId)
        throw new DomainError(
          'DEPENDENCY_CONFLICT',
          'Esta tarefa pertence a um acompanhamento. Trate a checagem e altere o projeto na regra.',
        );
      if (command.projectId !== null)
        await entity(tx, 'projects', ownerId, scope, command.projectId);
      eventType = 'task.moved';
      await tx.query(
        'UPDATE tasks SET project_id=$2,stage_id=CASE WHEN project_id IS NOT DISTINCT FROM $2::uuid THEN stage_id ELSE NULL END,position=(SELECT count(*) FROM tasks WHERE owner_id=$3 AND scope=$4 AND project_id IS NOT DISTINCT FROM $2::uuid AND deleted_at IS NULL AND id<>$1),version=version+1,updated_at=$5 WHERE id=$1',
        [entityId, command.projectId, ownerId, scope, now],
      );
      assertTaskGraph(await readTasks(tx, ownerId, scope));
      if (projectId !== command.projectId) {
        await touchStage(tx, ownerId, scope, before.stage_id ?? null, now);
        await tx.query(
          'UPDATE task_activity SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND task_id=$3',
          [ownerId, scope, entityId, now],
        );
        await order(tx, 'tasks', ownerId, scope, now, projectId);
      }
      projectId = command.projectId;
      await order(tx, 'tasks', ownerId, scope, now, projectId, {
        id: entityId,
        position: command.position,
      });
    } else {
      eventType = 'task.reordered';
      await order(tx, 'tasks', ownerId, scope, now, projectId, {
        id: entityId,
        position: command.position,
      });
      await tx.query('UPDATE tasks SET version=version+1,updated_at=$2 WHERE id=$1', [
        entityId,
        now,
      ]);
    }
  }
  if (targetType === 'task' && command.type !== 'task.delete' && !command.type.startsWith('task.recurrence.') && entityId)
    await assertTaskStudyRelations(tx, ownerId, scope, entityId);
  await assertLearningSchedule(tx, ownerId, command, now, scheduleBefore);
  await assertLinkedStudyTaskPlans(tx, ownerId, command, linkedStudyPlansBefore);
  const eventId = randomUUID();
  await tx.query(
    `INSERT INTO command_receipts(owner_id,scope,operation_id,request_hash,command_type,entity_id,revision,created_at,source,actor_id,credential_id,guide_run_id,activity_id,preparation) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      ownerId,
      scope,
      operationId,
      hash,
      command.type,
      entityId,
      revision,
      now,
      actor.source,
      actor.actorId,
      actor.credentialId ?? null,
      guideRunId ?? null,
      activityId ?? null,
      preparation ? JSON.stringify(preparation) : null,
    ],
  );
  await tx.query(
    'INSERT INTO domain_events(id,owner_id,scope,operation_id,event_type,entity_id,project_id,revision,occurred_at,source,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [
      eventId,
      ownerId,
      scope,
      operationId,
      eventType,
      entityId,
      projectId,
      revision,
      now,
      actor.source,
      actor.actorId,
    ],
  );
  const after = extension
    ? null
    : (await tx.query<Entity>(`SELECT * FROM ${targetTable} WHERE id=$1`, [entityId])).rows[0];
  const studyProgramsAfter = studyProgramsBefore.length
    ? (
        await tx.query(
          'SELECT * FROM study_programs WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[]) ORDER BY id',
          [ownerId, scope, studyProgramsBefore.map((row) => row.id)],
        )
      ).rows
    : [];
  const auditBeforeRaw = extension ? extension.before : audit(before);
  const auditAfterRaw = extension
    ? extension.after
    : {
        ...audit(after),
        ...(command.type === 'project.create' && command.details
          ? {
              details: {
                criteria: after?.criteria,
                description: after?.description,
                lifecycle: after?.lifecycle,
                targetPrecision: after?.target_precision,
                targetValue: after?.target_value,
              },
            }
          : {}),
        ...(effects.length ? { reassignedTasks: effects } : {}),
        ...(studyEffects.length ? { reassignedStudyPrograms: studyEffects } : {}),
      };
  const beforeVersion = extractAuditVersion(auditBeforeRaw);
  const afterVersion = extractAuditVersion(auditAfterRaw);
  const auditMeta = {
    correlationId: actor.correlationId ?? operationId,
    beforeVersion,
    afterVersion,
    outcome: 'succeeded' as const,
  };
  const auditBefore = sanitizeAuditPayload(
    studyProgramsBefore.length
      ? {
          ...(auditBeforeRaw as Record<string, unknown> | null),
          studyPrograms: studyProgramsBefore,
        }
      : auditBeforeRaw,
  );
  const afterWithPrograms = studyProgramsBefore.length
    ? { ...(auditAfterRaw as Record<string, unknown> | null), studyPrograms: studyProgramsAfter }
    : auditAfterRaw;
  const auditAfter =
    afterWithPrograms && typeof afterWithPrograms === 'object' && !Array.isArray(afterWithPrograms)
      ? { ...(sanitizeAuditPayload(afterWithPrograms) as Record<string, unknown>), _auditMeta: auditMeta }
      : { value: sanitizeAuditPayload(afterWithPrograms), _auditMeta: auditMeta };
  await tx.query(
    'INSERT INTO mutation_audit(owner_id,operation_id,target_type,before_state,after_state) VALUES($1,$2,$3,$4,$5)',
    [ownerId, operationId, targetType, JSON.stringify(auditBefore), JSON.stringify(auditAfter)],
  );
  return {
    receipt: {
      operationId,
      commandType: command.type,
      entityId,
      revision,
      createdAt: now,
      replayed: false,
      source: actor.source,
      actorId: actor.actorId,
      ...(guideRunId ? { guideRunId } : {}),
      ...(activityId ? { activityId } : {}),
      ...(preparation ? { preparation } : {}),
    },
    event: {
      id: eventId,
      type: eventType,
      entityId,
      projectId,
      operationId,
      revision,
      occurredAt: now,
      source: actor.source,
      actorId: actor.actorId,
    },
  };
}
