import type { Transaction } from '@electric-sql/pglite';
import { readTaskDepth } from './task-depth';
import { readPreparationResources } from './preparation-resources';
import type { ProjectRelation, ProjectCompletion } from '@imperador/contracts';
import type {
  CommandResult,
  DomainEvent,
  Project,
  ProjectStage,
  ProjectMilestone,
  Scope,
  Task,
  TaskActivity,
  WorkspaceState,
  Followup,
} from '@imperador/contracts';
export type Queryable = Pick<Transaction, 'query'>;
export const iso = (value: string | Date) => new Date(value).toISOString();
/** ACO (migração 045): enquanto o banco não tiver as colunas novas, devolve os valores padrão. */
export async function followupColumnsReady(tx: Queryable): Promise<boolean> {
  const { rows } = await tx.query(
    "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.followups') AND attname = 'recurrence_mode' AND NOT attisdropped",
  );
  return rows.length > 0;
}
export async function followupContextColumnsReady(tx: Queryable): Promise<boolean> {
  const { rows } = await tx.query(
    "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.followups') AND attname = 'responsible' AND NOT attisdropped",
  );
  return rows.length > 0;
}
const followupExtSelect = (ready: boolean, contextReady: boolean) =>
  (ready
    ? `f.interval_unit AS "intervalUnit",COALESCE(f.interval_value,f.interval_days) AS "intervalValue",f.recurrence_mode AS "recurrenceMode",f.next_check_time AS "nextCheckTime",to_char(f.resolved_date,'YYYY-MM-DD') AS "resolvedDate",f.paused_reason AS "pausedReason",`
    : `'days'::text AS "intervalUnit",f.interval_days AS "intervalValue",'after_contact'::text AS "recurrenceMode",NULL::text AS "nextCheckTime",NULL::text AS "resolvedDate",NULL::text AS "pausedReason",`) +
  (contextReady
    ? `f.responsible,f.contact,f.next_step AS "nextStep",`
    : `''::text AS responsible,''::text AS contact,''::text AS "nextStep",`);
export interface ReceiptRow {
  operation_id: string;
  command_type: CommandResult['receipt']['commandType'];
  entity_id: string;
  revision: number;
  created_at: string | Date;
  request_hash: string;
  scope: Scope;
  event_id: string;
  event_type: DomainEvent['type'];
  project_id: string | null;
  occurred_at: string | Date;
  source: 'user' | 'atena' | 'dot';
  actor_id: string;
  credential_id: string | null;
  guide_run_id: string | null;
  activity_id: string | null;
  preparation: CommandResult['receipt']['preparation'] | null;
}
export const receiptQuery = `SELECT r.*, e.id AS event_id, e.event_type, e.project_id, e.occurred_at
  FROM command_receipts r JOIN domain_events e ON e.owner_id = r.owner_id AND e.operation_id = r.operation_id
  WHERE r.owner_id = $1 AND r.operation_id = $2`;
export function resultFromRow(row: ReceiptRow, replayed: boolean): CommandResult {
  return {
    receipt: {
      operationId: row.operation_id,
      commandType: row.command_type,
      entityId: row.entity_id,
      revision: row.revision,
      createdAt: iso(row.created_at),
      replayed,
      source: row.source,
      actorId: row.actor_id,
      ...(row.guide_run_id ? { guideRunId: row.guide_run_id } : {}),
      ...(row.activity_id ? { activityId: row.activity_id } : {}),
      ...(row.preparation ? { preparation: row.preparation } : {}),
    },
    event: {
      id: row.event_id,
      type: row.event_type,
      entityId: row.entity_id,
      projectId: row.project_id,
      operationId: row.operation_id,
      revision: row.revision,
      occurredAt: iso(row.occurred_at),
      source: row.source,
      actorId: row.actor_id,
    },
  };
}
export async function readState(
  tx: Queryable,
  ownerId: string,
  scope: Scope,
  now: Date = new Date(),
): Promise<WorkspaceState> {
  const params = [ownerId, scope];
  const revision = await tx.query<{ revision: number }>(
    'SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2',
    params,
  );
  const projects = await tx.query<Project>(
    'SELECT id, scope, name, outcome, criteria, description, lifecycle, target_precision AS "targetPrecision", target_value AS "targetValue", archived_at AS "archivedAt", version, position, created_at AS "createdAt", updated_at AS "updatedAt" FROM projects WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ORDER BY position, id',
    params,
  );
  const tasks = await readTasks(tx, ownerId, scope);
  const activities = await tx.query<TaskActivity>(
    `SELECT a.id, a.task_id AS "taskId", t.project_id AS "projectId", a.scope, a.kind, a.note, a.version, a.created_at AS "createdAt", a.updated_at AS "updatedAt", COALESCE(last.source,r.source) AS source, COALESCE(last.actor_id,r.actor_id) AS "actorId"
    FROM task_activity a JOIN tasks t ON t.id=a.task_id JOIN command_receipts r ON r.owner_id=a.owner_id AND r.operation_id=a.operation_id
    LEFT JOIN LATERAL (SELECT e.source,e.actor_id FROM domain_events e WHERE e.owner_id=a.owner_id AND e.scope=a.scope AND e.entity_id=a.id AND e.event_type IN ('activity.updated','activity.deleted') ORDER BY e.revision DESC LIMIT 1) last ON true
    WHERE a.owner_id=$1 AND a.scope=$2 AND a.deleted_at IS NULL AND t.deleted_at IS NULL ORDER BY a.recorded_revision, a.id`,
    params,
  );
  return {
    ...(await readTaskDepth(tx, ownerId, scope)),
    ...(await readPreparationResources(tx, ownerId, scope, now)),
    relations: (
      await tx.query<ProjectRelation>(
        `SELECT id,scope,from_project_id AS "fromProjectId",to_project_id AS "toProjectId",type,strength,version,created_at AS "createdAt",updated_at AS "updatedAt" FROM project_relations WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ORDER BY created_at,id`,
        params,
      )
    ).rows.map((r) => ({ ...r, createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt) })),
    completions: (
      await tx.query<ProjectCompletion>(
        `SELECT id,scope,project_id AS "projectId",criteria,evidence,mode,jsonb_build_object('tasks',pending_tasks,'milestones',pending_milestones,'dependencies',pending_dependencies) AS pending,confirmed_at AS "confirmedAt",recorded_revision AS "recordedRevision" FROM project_completions WHERE owner_id=$1 AND scope=$2 ORDER BY recorded_revision,id`,
        params,
      )
    ).rows.map((r) => ({ ...r, confirmedAt: iso(r.confirmedAt) })),
    revision: revision.rows[0].revision,
    stages: (
      await tx.query<ProjectStage>(
        'SELECT id,project_id AS "projectId",scope,name,position,version,created_at AS "createdAt",updated_at AS "updatedAt" FROM project_stages WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ORDER BY project_id,position,id',
        params,
      )
    ).rows.map((row) => ({ ...row, createdAt: iso(row.createdAt), updatedAt: iso(row.updatedAt) })),
    milestones: (
      await tx.query<ProjectMilestone>(
        `SELECT id,project_id AS "projectId",scope,title,criteria,evidence,to_char(due_date,'YYYY-MM-DD') AS "dueDate",status,version,created_at AS "createdAt",updated_at AS "updatedAt" FROM project_milestones WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ORDER BY project_id,due_date,created_at,id`,
        params,
      )
    ).rows.map((row) => ({ ...row, createdAt: iso(row.createdAt), updatedAt: iso(row.updatedAt) })),
    followups: (
      await tx.query<Followup>(
        `SELECT ${followupExtSelect(await followupColumnsReady(tx), await followupContextColumnsReady(tx))}f.id,f.scope,f.project_id AS "projectId",f.title,f.interval_days AS "intervalDays",to_char(f.next_check_date,'YYYY-MM-DD') AS "nextCheckDate",to_char(f.external_due_date,'YYYY-MM-DD') AS "externalDueDate",to_char(f.last_checked_date,'YYYY-MM-DD') AS "lastCheckedDate",f.status,f.version,f.created_at AS "createdAt",f.updated_at AS "updatedAt",(SELECT t.id FROM tasks t WHERE t.owner_id=f.owner_id AND t.scope=f.scope AND t.followup_id=f.id AND t.deleted_at IS NULL AND t.status NOT IN ('completed','cancelled') AND t.archived_at IS NULL) AS "activeTaskId" FROM followups f WHERE f.owner_id=$1 AND f.scope=$2 AND f.deleted_at IS NULL ORDER BY f.next_check_date,f.id`,
        params,
      )
    ).rows.map((row) => ({ ...row, createdAt: iso(row.createdAt), updatedAt: iso(row.updatedAt) })),
    projects: projects.rows.map((row) => ({
      ...row,
      archivedAt: row.archivedAt ? iso(row.archivedAt) : null,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt!),
    })),
    tasks: tasks.map((row) => ({
      ...row,
      archivedAt: row.archivedAt ? iso(row.archivedAt) : null,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    activities: activities.rows.map((row) => ({
      ...row,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt!),
    })),
  };
}

export async function readTasks(tx: Queryable, ownerId: string, scope: Scope): Promise<Task[]> {
  return (
    await tx.query<Task>(
      `SELECT t.id, t.project_id AS "projectId", t.stage_id AS "stageId", t.followup_id AS "followupId", t.scope, t.title, t.status, t.version, t.position,
    t.created_at AS "createdAt", t.updated_at AS "updatedAt", t.priority, to_char(t.due_date,'YYYY-MM-DD') AS "dueDate",
    t.study_subject_id AS "studySubjectId",t.study_program_id AS "studyProgramId",to_char(t.study_occurrence_date,'YYYY-MM-DD') AS "studyOccurrenceDate",
    t.estimate_minutes AS "estimateMinutes", t.parent_task_id AS "parentTaskId",
    t.notes, t.waiting_reason AS "waitingReason", t.due_kind AS "dueKind", t.due_source AS "dueSource", t.due_time AS "dueTime", to_char(t.planned_date,'YYYY-MM-DD') AS "plannedDate", t.planned_time AS "plannedTime", t.planning_flexible AS "planningFlexible", t.rest_day_exception AS "restDayException", t.archived_at AS "archivedAt",
    ARRAY(SELECT d.depends_on_id FROM task_dependencies d WHERE d.owner_id=t.owner_id AND d.scope=t.scope AND d.task_id=t.id ORDER BY d.depends_on_id) AS "dependencyIds"
    FROM tasks t WHERE t.owner_id=$1 AND t.scope=$2 AND t.deleted_at IS NULL ORDER BY t.project_id,t.position,t.id`,
      [ownerId, scope],
    )
  ).rows;
}
