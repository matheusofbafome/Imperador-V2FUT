import { randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type { Scope } from '@imperador/contracts';
import type {
  TaskBatchField,
  TaskBatchUndoReport,
  TaskDepthCommand,
  TaskDepthEvent,
  TaskDepthState,
} from '@imperador/contracts/src/task-depth';
import { DomainError } from '@imperador/domain';
import { assertTaskSchedule, type ScheduledTask } from '@imperador/domain/src/task-depth';
import { ownerRestCalendar } from './day-plan';
import { assertFollowupReopen, pauseDeletedCheck } from './followups';
import { touchStage } from './project-structure';
import {
  assertStudyTaskReopen,
  assertTaskStudyRelations,
  pauseStudyTask,
} from './preparation-resources';
import type { SubCommandRunner } from './task-subcommand';
import {
  executeTaskRecurrence,
  isRecurrenceCommand,
  readTaskRecurrences,
  releaseRecurrenceSuccessor,
  settleRecurrenceTask,
} from './task-recurrence';

type Queryable = Pick<Transaction, 'query'>;
interface TaskRow extends Record<string, unknown> {
  id: string;
  owner_id: string;
  scope: Scope;
  project_id: string | null;
  stage_id: string | null;
  parent_task_id: string | null;
  followup_id: string | null;
  title: string;
  status: string;
  version: number;
  priority: string;
  due_date: unknown;
  estimate_minutes: number | null;
  waiting_reason: string;
  due_kind: ScheduledTask['dueKind'];
  due_source: string;
  notes: string;
  due_time: string | null;
  planned_date: unknown;
  planned_time: string | null;
  planning_flexible: boolean;
  rest_day_exception: string;
  archived_at: unknown;
  deleted_at: unknown;
  state_revision: number;
  state_status: string;
}
interface GenericRow extends Record<string, unknown> {
  id: string;
  version: number;
}
export interface TaskDepthResult {
  entityId: string;
  projectId: string | null;
  eventType: TaskDepthEvent;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}
const conflict = (message: string): never => {
  throw new DomainError('DEPENDENCY_CONFLICT', message);
};
function version(row: GenericRow, expected: number): void {
  if (row.version !== expected)
    throw new DomainError(
      'VERSION_CONFLICT',
      'O registro mudou. Releia a versão atual antes de alterar.',
    );
}
const civil = (value: unknown) =>
  value === null || value === undefined
    ? null
    : value instanceof Date
      ? value.toISOString().slice(0, 10)
      : String(value).slice(0, 10);
const instant = (value: unknown) =>
  value === null || value === undefined
    ? null
    : value instanceof Date
      ? value.toISOString()
      : String(value);
function scheduled(row: TaskRow): ScheduledTask {
  return {
    id: row.id,
    scope: row.scope,
    status: row.status,
    dueDate: civil(row.due_date),
    estimateMinutes: row.estimate_minutes,
    waitingReason: row.waiting_reason,
    dueKind: row.due_kind,
    dueSource: row.due_source,
    dueTime: row.due_time,
    plannedDate: civil(row.planned_date),
    plannedTime: row.planned_time,
    planningFlexible: row.planning_flexible,
    restDayException: row.rest_day_exception,
    archivedAt: instant(row.archived_at),
  };
}
async function tasks(tx: Queryable, owner: string, scope: Scope): Promise<TaskRow[]> {
  return (
    await tx.query<TaskRow>(
      'SELECT * FROM tasks WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ORDER BY id',
      [owner, scope],
    )
  ).rows;
}
function target(rows: TaskRow[], id: string, expected?: number): TaskRow {
  const row = rows.find((item) => item.id === id);
  if (!row) throw new DomainError('NOT_FOUND', 'Tarefa não encontrada neste âmbito.');
  if (expected !== undefined) version(row, expected);
  return row;
}
function trace(row: TaskRow): Record<string, unknown> {
  return {
    id: row.id,
    version: row.version,
    project_id: row.project_id,
    stage_id: row.stage_id,
    status: row.status,
    priority: row.priority,
    waiting_reason: row.waiting_reason,
    due_date: civil(row.due_date),
    due_kind: row.due_kind,
    due_source: row.due_source,
    notes: row.notes,
    due_time: row.due_time,
    estimate_minutes: row.estimate_minutes,
    planning_flexible: row.planning_flexible,
    rest_day_exception: row.rest_day_exception,
    planned_date: civil(row.planned_date),
    planned_time: row.planned_time,
    archived_at: instant(row.archived_at),
    state_revision: row.state_revision,
    state_status: row.state_status,
  };
}
function active(row: TaskRow): boolean {
  return !row.archived_at && !['completed', 'cancelled'].includes(row.status);
}
function editable(row: TaskRow): void {
  if (row.archived_at) conflict('Restaure a tarefa antes de alterá-la.');
}
function assertTransition(before: TaskRow, after: TaskRow, all: TaskRow[]): void {
  editable(before);
  if (before.status === 'completed' && before.status !== after.status)
    conflict('Use Reabrir para alterar a situação de uma tarefa concluída.');
  if (after.status === 'waiting' && !after.waiting_reason.trim())
    conflict('Informe o motivo da espera.');
  if (active(after) && !active(before) && after.parent_task_id) {
    const parent = target(all, after.parent_task_id);
    if (!active(parent))
      conflict('Reabra e restaure a tarefa principal antes de retomar a subtarefa.');
  }
  if (
    !active(after) &&
    active(before) &&
    all.some((child) => child.parent_task_id === after.id && active(child))
  )
    conflict('Resolva as subtarefas abertas antes de cancelar ou arquivar a tarefa principal.');
}
export async function assertTaskDetailsAfterChange(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
): Promise<void> {
  const rows = await tasks(tx, owner, scope);
  assertTaskSchedule(scheduled(target(rows, id)), rows.map(scheduled), await ownerRestCalendar(tx, owner));
}
export async function assertChecklistComplete(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
): Promise<void> {
  if (
    (
      await tx.query(
        'SELECT 1 FROM task_checklist WHERE owner_id=$1 AND scope=$2 AND task_id=$3 AND subtask_id IS NULL AND required AND NOT done LIMIT 1',
        [owner, scope, id],
      )
    ).rows.length
  )
    conflict('Conclua ou revise os itens pendentes do checklist antes de concluir a tarefa.');
}
export async function assertChecklistRelation(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
  parentId: string | null,
): Promise<void> {
  const links = await tx.query<{ task_id: string }>(
    'SELECT task_id FROM task_checklist WHERE owner_id=$1 AND scope=$2 AND subtask_id=$3',
    [owner, scope, id],
  );
  if (links.rows.some((link) => link.task_id !== parentId))
    conflict('A subtarefa convertida mantém o vínculo com o checklist original.');
}
async function touch(tx: Queryable, row: TaskRow, now: string): Promise<void> {
  await tx.query(
    'UPDATE tasks SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
    [row.owner_id, row.scope, row.id, now],
  );
}
async function taskResult(
  tx: Queryable,
  owner: string,
  scope: Scope,
  before: TaskRow,
  eventType: TaskDepthEvent,
): Promise<TaskDepthResult> {
  await assertTaskStudyRelations(tx, owner, scope, before.id);
  return {
    entityId: before.id,
    projectId: before.project_id,
    eventType,
    before: trace(before),
    after: trace(target(await tasks(tx, owner, scope), before.id)),
  };
}
async function guard(
  tx: Queryable,
  owner: string,
  scope: Scope,
  ids: string[],
): Promise<Record<string, unknown>> {
  const related = await tx.query(
    `SELECT id,version,parent_task_id,project_id,stage_id,status,deleted_at,archived_at FROM tasks WHERE owner_id=$1 AND scope=$2 AND
    (id=ANY($3::uuid[]) OR parent_task_id=ANY($3::uuid[]) OR id IN(SELECT parent_task_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) OR
    id IN(SELECT depends_on_id FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[])) OR
    id IN(SELECT task_id FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND depends_on_id=ANY($3::uuid[])) OR
    followup_id IN(SELECT followup_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) OR
    study_program_id IN(SELECT study_program_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[]))) ORDER BY id`,
    [owner, scope, ids],
  );
  const links = await tx.query(
    'SELECT task_id,depends_on_id FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND (task_id=ANY($3::uuid[]) OR depends_on_id=ANY($3::uuid[])) ORDER BY task_id,depends_on_id',
    [owner, scope, ids],
  );
  const checklist = await tx.query(
    'SELECT id,task_id,subtask_id,done,required,text,position FROM task_checklist WHERE owner_id=$1 AND scope=$2 AND (task_id=ANY($3::uuid[]) OR subtask_id=ANY($3::uuid[])) ORDER BY id',
    [owner, scope, ids],
  );
  const followups = await tx.query(
    'SELECT id,version,generation,status,deleted_at FROM followups WHERE owner_id=$1 AND scope=$2 AND id IN(SELECT followup_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) ORDER BY id',
    [owner, scope, ids],
  );
  const projects = await tx.query(
    'SELECT id,version,deleted_at FROM projects WHERE owner_id=$1 AND scope=$2 AND id IN(SELECT project_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) ORDER BY id',
    [owner, scope, ids],
  );
  const stages = await tx.query(
    'SELECT id,version,deleted_at FROM project_stages WHERE owner_id=$1 AND scope=$2 AND id IN(SELECT stage_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) ORDER BY id',
    [owner, scope, ids],
  );
  const studyPrograms = await tx.query(
    'SELECT id,version,generation,status,archived_at,deleted_at FROM study_programs WHERE owner_id=$1 AND scope=$2 AND id IN(SELECT study_program_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) ORDER BY id',
    [owner, scope, ids],
  );
  const studySubjects = await tx.query(
    'SELECT id,version,archived_at,deleted_at FROM study_subjects WHERE owner_id=$1 AND scope=$2 AND id IN(SELECT study_subject_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) ORDER BY id',
    [owner, scope, ids],
  );
  const subjectProjects = await tx.query(
    'SELECT subject_id,project_id FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND subject_id IN(SELECT study_subject_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) ORDER BY subject_id,project_id',
    [owner, scope, ids],
  );
  const studySessions = await tx.query(
    'SELECT id,version,status,task_id,block_id,subject_id FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) ORDER BY id',
    [owner, scope, ids],
  );
  const studyBlocks = await tx.query(
    'SELECT id,version,status,task_id,curriculum_id,date FROM study_blocks WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) ORDER BY id',
    [owner, scope, ids],
  );
  return {
    tasks: related.rows,
    links: links.rows,
    checklist: checklist.rows,
    followups: followups.rows,
    projects: projects.rows,
    stages: stages.rows,
    // Older batches without study links retain their exact guard shape.
    ...(studyPrograms.rows.length ? { studyPrograms: studyPrograms.rows } : {}),
    ...(studySubjects.rows.length ? { studySubjects: studySubjects.rows } : {}),
    ...(subjectProjects.rows.length ? { subjectProjects: subjectProjects.rows } : {}),
    ...(studySessions.rows.length ? { studySessions: studySessions.rows } : {}),
    ...(studyBlocks.rows.length ? { studyBlocks: studyBlocks.rows } : {}),
  };
}
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
// TAR-09: o lote registra, por tarefa e por grupo de campos, o valor anterior e o valor aplicado.
// O desfazer reverte apenas os grupos cujo valor atual ainda é o aplicado pelo lote; o que mudou
// de forma independente depois é preservado e relatado. Lotes anteriores (sem `changes`) mantêm o
// desfazer integral com guarda de vínculos.
const BATCH_GROUPS: Record<TaskBatchField, string[]> = {
  status: ['status', 'waiting_reason'],
  priority: ['priority'],
  plan: ['planned_date', 'planned_time', 'planning_flexible', 'rest_day_exception'],
  deadline: ['due_date', 'due_time', 'due_kind', 'due_source'],
  archive: ['archived_at'],
  location: ['project_id', 'stage_id'],
};
type GroupValues = Record<string, unknown>;
type BatchChanges = Record<string, Partial<Record<TaskBatchField, { before: GroupValues; after: GroupValues }>>>;
const normalized = (column: string, value: unknown): unknown =>
  column.endsWith('_date')
    ? civil(value)
    : column === 'archived_at'
      ? instant(value)
      : (value ?? null);
function groupValues(row: TaskRow, field: TaskBatchField): GroupValues {
  return Object.fromEntries(BATCH_GROUPS[field].map((column) => [column, normalized(column, row[column])]));
}
function diffGroups(before: TaskRow, after: TaskRow): BatchChanges[string] {
  const changes: BatchChanges[string] = {};
  for (const field of Object.keys(BATCH_GROUPS) as TaskBatchField[]) {
    const a = groupValues(before, field);
    const b = groupValues(after, field);
    if (canonical(a) !== canonical(b)) changes[field] = { before: a, after: b };
  }
  return changes;
}
async function writeBatchRow(
  tx: Queryable,
  owner: string,
  scope: Scope,
  row: TaskRow,
  now: string,
  statusRevision: number | null,
): Promise<void> {
  await tx.query(
    `UPDATE tasks SET status=$4,waiting_reason=$5,priority=$6,due_date=$7,due_time=$8,due_kind=$9,due_source=$10,
      planned_date=$11,planned_time=$12,planning_flexible=$13,rest_day_exception=$14,archived_at=$15,project_id=$16,stage_id=$17,
      position=CASE WHEN project_id IS DISTINCT FROM $16::uuid THEN (SELECT count(*) FROM tasks x WHERE x.owner_id=$1 AND x.scope=$2 AND x.project_id IS NOT DISTINCT FROM $16::uuid AND x.deleted_at IS NULL AND x.id<>$3) ELSE position END,
      version=version+1,updated_at=$18,
      state_revision=CASE WHEN $19 THEN $20 ELSE state_revision END,state_status=CASE WHEN $19 THEN $4 ELSE state_status END
      WHERE owner_id=$1 AND scope=$2 AND id=$3`,
    [
      owner,
      scope,
      row.id,
      row.status,
      row.waiting_reason,
      row.priority,
      civil(row.due_date),
      row.due_time,
      row.due_kind,
      row.due_source,
      civil(row.planned_date),
      row.planned_time,
      row.planning_flexible,
      row.rest_day_exception,
      instant(row.archived_at),
      row.project_id,
      row.stage_id,
      now,
      statusRevision !== null,
      statusRevision ?? 0,
    ],
  );
}
/** Integridade de hierarquia entre linhas já com a alteração aplicada. */
function assertHierarchy(rows: TaskRow[], ids: string[]): void {
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const id of ids) {
    const task = byId.get(id)!;
    const parent = task.parent_task_id ? byId.get(task.parent_task_id) : undefined;
    if (parent && parent.project_id !== task.project_id)
      conflict('A subtarefa e a tarefa principal devem permanecer no mesmo projeto.');
    for (const child of rows)
      if (child.parent_task_id === id && child.project_id !== task.project_id)
        conflict('As subtarefas devem permanecer no mesmo projeto da tarefa principal.');
  }
}
async function batchSideEffects(
  tx: Transaction,
  owner: string,
  scope: Scope,
  old: TaskRow,
  next: TaskRow,
  now: string,
): Promise<void> {
  if (active(next) && !active(old)) {
    await assertFollowupReopen(tx, owner, scope, old.id);
    await assertStudyTaskReopen(tx, owner, scope, old.id);
    await releaseRecurrenceSuccessor(tx, owner, scope, old.id, now);
  }
}
async function executeBatch(
  tx: Transaction,
  owner: string,
  command: Extract<TaskDepthCommand, { type: 'task.batch' | 'task.batch.undo' }>,
  now: string,
  revision: number,
  sub?: SubCommandRunner,
): Promise<TaskDepthResult> {
  const scope = command.scope;
  if (command.type === 'task.batch.undo') return undoBatch(tx, owner, command, now, revision);
  const rows = await tasks(tx, owner, scope);
  const before = command.items.map((item) => ({
    ...target(rows, item.taskId, item.expectedVersion),
  }));
  if (command.patch.status === 'completed')
    return executeBatchComplete(tx, owner, command, before, now, revision, sub);
  const p = command.patch;
  if (p.archived !== undefined && Object.keys(p).length > 1)
    throw new DomainError('VALIDATION_ERROR', 'Arquivar ou restaurar não se combina com outras alterações no mesmo lote.');
  if (p.projectId !== undefined && p.projectId !== null) {
    const project = (
      await tx.query<{ archived_at: unknown; lifecycle: string }>(
        'SELECT archived_at,lifecycle FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
        [owner, scope, p.projectId],
      )
    ).rows[0];
    if (!project) throw new DomainError('NOT_FOUND', 'Projeto não encontrado neste âmbito.');
    if (project.archived_at || project.lifecycle === 'completed')
      conflict('Restaure ou reabra o projeto de destino antes de mover tarefas para ele.');
  }
  const updates = new Map(
    before.map((row) => {
      const next: TaskRow = { ...row };
      if (p.status !== undefined) {
        next.status = p.status;
        next.waiting_reason = p.status === 'waiting' ? p.waitingReason! : '';
      }
      if (p.priority !== undefined) next.priority = p.priority;
      if (p.plannedDate !== undefined) {
        next.planned_date = p.plannedDate;
        if (p.plannedDate === null) {
          next.planned_time = null;
          next.planning_flexible = false;
          next.rest_day_exception = '';
        }
      }
      if (p.dueDate !== undefined) {
        next.due_date = p.dueDate;
        if (p.dueDate === null) {
          next.due_time = null;
          next.due_kind = 'unspecified';
          next.due_source = '';
        }
      }
      if (p.archived !== undefined) next.archived_at = p.archived ? now : null;
      if (p.projectId !== undefined && p.projectId !== row.project_id) {
        if (row.study_program_id)
          conflict('A prática conserva o projeto do programa. Crie outro programa para mudar esse vínculo.');
        if (row.followup_id)
          conflict('Esta tarefa pertence a um acompanhamento. Altere o projeto na regra.');
        next.project_id = p.projectId;
        next.stage_id = null;
      }
      return [row.id, next];
    }),
  );
  const after = rows.map((row) => updates.get(row.id) ?? row);
  const ids = before.map((row) => row.id);
  for (const old of before) {
    const next = updates.get(old.id)!;
    if (p.archived === undefined) assertTransition(old, next, after);
    else if (p.archived) {
      if (old.archived_at) conflict('Esta tarefa já está arquivada.');
      if (after.some((child) => child.parent_task_id === old.id && active(child)))
        conflict('Resolva ou arquive as subtarefas antes de arquivar a tarefa principal.');
    } else {
      if (!old.archived_at) conflict('Esta tarefa já está disponível.');
      if (active(next) && next.parent_task_id && !active(target(after, next.parent_task_id)))
        conflict('Restaure e reabra a tarefa principal primeiro.');
    }
    assertTaskSchedule(scheduled(next), after.map(scheduled), await ownerRestCalendar(tx, owner));
    await batchSideEffects(tx, owner, scope, old, next, now);
  }
  assertHierarchy(after, ids);
  const cancelledIds =
    p.status === 'cancelled' || p.archived === true
      ? before.filter((row) => active(row)).map((row) => row.id)
      : [];
  const followups = (
    await tx.query<GenericRow>(
      'SELECT id,version,status,last_checked_date FROM followups WHERE owner_id=$1 AND scope=$2 AND id IN(SELECT followup_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) ORDER BY id',
      [owner, scope, cancelledIds],
    )
  ).rows;
  const studyPrograms = (
    await tx.query<GenericRow>(
      'SELECT id,version,status FROM study_programs WHERE owner_id=$1 AND scope=$2 AND id IN(SELECT study_program_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) ORDER BY id',
      [owner, scope, cancelledIds],
    )
  ).rows;
  for (const row of updates.values()) {
    const old = target(rows, row.id);
    await writeBatchRow(tx, owner, scope, row, now, p.status !== undefined ? revision : null);
    if (!active(row) && active(old)) {
      await pauseDeletedCheck(tx, owner, scope, row.id, now);
      await pauseStudyTask(tx, owner, scope, row.id, now);
      if (row.status === 'cancelled') await settleRecurrenceTask(tx, owner, scope, row.id, old.status, new Date(now));
    }
    if (old.stage_id && row.stage_id !== old.stage_id) await touchStage(tx, owner, scope, old.stage_id, now);
    await assertTaskStudyRelations(tx, owner, scope, row.id);
  }
  return finishBatch(tx, owner, scope, ids, before, rows, followups, studyPrograms, p.status !== undefined, command.patch, now);
}
/** Grava o lote (before_state, changes, after_guard) e devolve o resultado. */
async function finishBatch(
  tx: Transaction,
  owner: string,
  scope: Scope,
  ids: string[],
  before: TaskRow[],
  _rows: TaskRow[],
  followups: GenericRow[],
  studyPrograms: GenericRow[],
  changedStatus: boolean,
  patch: object,
  now: string,
): Promise<TaskDepthResult> {
  const current = await tasks(tx, owner, scope);
  const changes: BatchChanges = {};
  for (const old of before) {
    const next = target(current, old.id);
    const diff = diffGroups(old, next);
    if (Object.keys(diff).length) changes[old.id] = diff;
  }
  const id = randomUUID();
  const afterGuard = await guard(tx, owner, scope, ids);
  await tx.query(
    'INSERT INTO task_batches(id,owner_id,scope,task_ids,before_state,after_guard,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [
      id,
      owner,
      scope,
      ids,
      JSON.stringify({ tasks: before, followups, studyPrograms, changedStatus, changes }),
      JSON.stringify(afterGuard),
      now,
    ],
  );
  return {
    entityId: id,
    projectId: null,
    eventType: 'task.batch_applied',
    before: {
      tasks: before.map(trace),
      followups,
      ...(studyPrograms.length ? { studyPrograms } : {}),
    },
    after: {
      id,
      version: 1,
      patch,
      tasks: current.filter((row) => ids.includes(row.id)).map(trace),
      followups: afterGuard.followups,
      ...(afterGuard.studyPrograms ? { studyPrograms: afterGuard.studyPrograms } : {}),
    },
  };
}

async function undoBatch(
  tx: Transaction,
  owner: string,
  command: Extract<TaskDepthCommand, { type: 'task.batch.undo' }>,
  now: string,
  revision: number,
): Promise<TaskDepthResult> {
  const scope = command.scope;
  const batch = (
    await tx.query<
      GenericRow & {
        task_ids: string[];
        before_state: {
          tasks: TaskRow[];
          followups: GenericRow[];
          studyPrograms?: GenericRow[];
          changedStatus: boolean;
          changes?: BatchChanges;
        };
        after_guard: Record<string, unknown>;
        undone_at: unknown;
      }
    >('SELECT * FROM task_batches WHERE owner_id=$1 AND scope=$2 AND id=$3 FOR UPDATE', [
      owner,
      scope,
      command.batchId,
    ])
  ).rows[0];
  if (!batch) throw new DomainError('NOT_FOUND', 'Lote não encontrado neste âmbito.');
  version(batch, command.expectedVersion);
  if (batch.undone_at) conflict('Este lote já foi desfeito.');
  if (!batch.before_state.changes) return undoLegacyBatch(tx, owner, scope, batch, now, revision);
  const changes = batch.before_state.changes;
  const rows = await tasks(tx, owner, scope);
  const reverted: Array<{ taskId: string; field: TaskBatchField }> = [];
  const skipped: Array<{ taskId: string; field: TaskBatchField }> = [];
  const nextRows = new Map<string, TaskRow>();
  for (const [taskId, groups] of Object.entries(changes)) {
    const current = rows.find((row) => row.id === taskId);
    if (!current) {
      for (const field of Object.keys(groups) as TaskBatchField[]) skipped.push({ taskId, field });
      continue;
    }
    const next: TaskRow = { ...current };
    for (const [field, saved] of Object.entries(groups) as Array<
      [TaskBatchField, { before: GroupValues; after: GroupValues }]
    >) {
      if (canonical(groupValues(current, field)) === canonical(saved.after)) {
        Object.assign(next, saved.before);
        reverted.push({ taskId, field });
      } else skipped.push({ taskId, field });
    }
    if (reverted.some((item) => item.taskId === taskId)) nextRows.set(taskId, next);
  }
  if (Object.keys(changes).length && !reverted.length)
    conflict(
      'Todas as tarefas do lote foram alteradas depois dele. Preserve essas alterações e revise individualmente.',
    );
  const after = rows.map((row) => nextRows.get(row.id) ?? row);
  const rest = await ownerRestCalendar(tx, owner);
  for (const [taskId, next] of nextRows) {
    const current = target(rows, taskId);
    assertTaskSchedule(scheduled(next), after.map(scheduled), rest);
    if (active(next) && !active(current) && next.parent_task_id && !active(target(after, next.parent_task_id)))
      conflict('Restaure e reabra a tarefa principal antes de desfazer.');
    if (!active(next) && active(current) && after.some((child) => child.parent_task_id === taskId && active(child)))
      conflict('Resolva as subtarefas abertas antes de desfazer.');
    await batchSideEffects(tx, owner, scope, current, next, now);
  }
  assertHierarchy(after, [...nextRows.keys()]);
  const statusReverted = new Set(reverted.filter((item) => item.field === 'status').map((item) => item.taskId));
  const savedGuard = batch.after_guard as { followups?: GenericRow[]; studyPrograms?: GenericRow[] };
  for (const [taskId, next] of nextRows) {
    const current = target(rows, taskId);
    const oldStage = current.stage_id;
    await writeBatchRow(tx, owner, scope, next, now, statusReverted.has(taskId) ? revision : null);
    if (oldStage && next.stage_id !== oldStage) await touchStage(tx, owner, scope, oldStage, now);
    await assertTaskStudyRelations(tx, owner, scope, taskId);
  }
  const touchedFollowups = new Set(
    rows.filter((row) => statusReverted.has(row.id) && row.followup_id).map((row) => row.followup_id as string),
  );
  const currentGuard = await guard(tx, owner, scope, batch.task_ids);
  for (const saved of batch.before_state.followups) {
    const recorded = savedGuard.followups?.find((item) => item.id === saved.id);
    const live = (currentGuard.followups as GenericRow[]).find((item) => item.id === saved.id);
    if (touchedFollowups.has(saved.id) && recorded && live) {
      // Regra derivada alterada depois do lote: não a sobrescreve nem a deixa incoerente com a tarefa.
      if (live.version !== recorded.version || live.generation !== recorded.generation)
        conflict('O acompanhamento mudou depois do lote. Preserve essa alteração e revise individualmente.');
      await tx.query(
        'UPDATE followups SET status=$4,last_checked_date=$5,version=version+1,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, scope, saved.id, saved.status, civil(saved.last_checked_date), now],
      );
    }
  }
  const touchedPrograms = new Set(
    rows.filter((row) => statusReverted.has(row.id) && row.study_program_id).map((row) => row.study_program_id as string),
  );
  for (const saved of batch.before_state.studyPrograms ?? []) {
    const recorded = savedGuard.studyPrograms?.find((item) => item.id === saved.id);
    const live = ((currentGuard.studyPrograms ?? []) as GenericRow[]).find((item) => item.id === saved.id);
    if (touchedPrograms.has(saved.id) && recorded && live) {
      if (live.version !== recorded.version)
        conflict('A prática mudou depois do lote. Preserve essa alteração e revise individualmente.');
      await tx.query(
        'UPDATE study_programs SET status=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, scope, saved.id, saved.status, now],
      );
    }
  }
  const report: TaskBatchUndoReport = { revertedTasks: nextRows.size, reverted, skipped };
  await tx.query(
    'UPDATE task_batches SET undone_at=$4,version=version+1,undo_report=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3',
    [owner, scope, batch.id, now, JSON.stringify(report)],
  );
  const restored = await tasks(tx, owner, scope);
  return {
    entityId: batch.id,
    projectId: null,
    eventType: 'task.batch_undone',
    before: {
      id: batch.id,
      version: batch.version,
      tasks: rows.filter((row) => batch.task_ids.includes(row.id)).map(trace),
      followups: currentGuard.followups,
    },
    after: {
      id: batch.id,
      version: batch.version + 1,
      undoneAt: now,
      undoReport: report,
      tasks: restored.filter((row) => batch.task_ids.includes(row.id)).map(trace),
    },
  };
}

/** Lotes gravados antes da TAR-09: desfazer integral, bloqueado por qualquer mudança posterior. */
async function undoLegacyBatch(
  tx: Transaction,
  owner: string,
  scope: Scope,
  batch: GenericRow & {
    task_ids: string[];
    before_state: { tasks: TaskRow[]; followups: GenericRow[]; studyPrograms?: GenericRow[]; changedStatus: boolean };
    after_guard: Record<string, unknown>;
  },
  now: string,
  revision: number,
): Promise<TaskDepthResult> {
  const currentGuard = await guard(tx, owner, scope, batch.task_ids);
  if (canonical(currentGuard) !== canonical(batch.after_guard))
    conflict(
      'Tarefas ou vínculos mudaram depois do lote. Preserve essas alterações e revise individualmente.',
    );
  const rows = await tasks(tx, owner, scope);
  const after = rows.map(
    (row) => batch.before_state.tasks.find((saved) => saved.id === row.id) ?? row,
  );
  for (const saved of batch.before_state.tasks) {
    assertTaskSchedule(scheduled(saved), after.map(scheduled), await ownerRestCalendar(tx, owner));
    if (active(saved) && !active(target(rows, saved.id))) {
      await assertFollowupReopen(tx, owner, scope, saved.id);
      await assertStudyTaskReopen(tx, owner, scope, saved.id);
    }
  }
  for (const saved of batch.before_state.tasks)
    await tx.query(
      `UPDATE tasks SET status=$4,waiting_reason=$5,priority=$6,planned_date=$7,planned_time=$8,
      planning_flexible=$9,rest_day_exception=$10,version=version+1,updated_at=$11,
      state_revision=CASE WHEN $12 THEN $13 ELSE state_revision END,state_status=CASE WHEN $12 THEN $4 ELSE state_status END
      WHERE owner_id=$1 AND scope=$2 AND id=$3`,
      [
        owner,
        scope,
        saved.id,
        saved.status,
        saved.waiting_reason,
        saved.priority,
        civil(saved.planned_date),
        saved.planned_time,
        saved.planning_flexible,
        saved.rest_day_exception,
        now,
        batch.before_state.changedStatus,
        revision,
      ],
    );
  for (const saved of batch.before_state.followups)
    await tx.query(
      'UPDATE followups SET status=$4,last_checked_date=$5,version=version+1,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, saved.id, saved.status, civil(saved.last_checked_date), now],
    );
  for (const saved of batch.before_state.studyPrograms ?? [])
    await tx.query(
      'UPDATE study_programs SET status=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, saved.id, saved.status, now],
    );
  for (const saved of batch.before_state.tasks)
    await assertTaskStudyRelations(tx, owner, scope, saved.id);
  await tx.query(
    'UPDATE task_batches SET undone_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND id=$3',
    [owner, scope, batch.id, now],
  );
  const restored = await tasks(tx, owner, scope);
  return {
    entityId: batch.id,
    projectId: null,
    eventType: 'task.batch_undone',
    before: {
      id: batch.id,
      version: batch.version,
      tasks: rows.filter((row) => batch.task_ids.includes(row.id)).map(trace),
      followups: currentGuard.followups,
      ...(currentGuard.studyPrograms ? { studyPrograms: currentGuard.studyPrograms } : {}),
    },
    after: {
      id: batch.id,
      version: batch.version + 1,
      undoneAt: now,
      tasks: restored.filter((row) => batch.task_ids.includes(row.id)).map(trace),
      followups: (await guard(tx, owner, scope, batch.task_ids)).followups,
      ...((batch.before_state.studyPrograms?.length ?? 0) > 0
        ? { studyPrograms: (await guard(tx, owner, scope, batch.task_ids)).studyPrograms }
        : {}),
    },
  };
}

/**
 * Conclui cada tarefa do lote como `task.progress { kind: 'complete' }`: cada efeito derivado
 * recebe recibo, evento e auditoria próprios (mesma transação, mesma origem), sem nota individual.
 * O lote registra `before_state` para Desfazer, que neutraliza a conclusão via `state_revision`
 * e preserva o histórico (o registro de conclusão permanece, como em `task.reopen`).
 */
async function executeBatchComplete(
  tx: Transaction,
  owner: string,
  command: Extract<TaskDepthCommand, { type: 'task.batch' }>,
  before: TaskRow[],
  now: string,
  _revision: number,
  sub?: SubCommandRunner,
): Promise<TaskDepthResult> {
  const scope = command.scope;
  const ids = before.map((row) => row.id);
  // Captura antes das sub-operações para o Desfazer restaurar acompanhamentos e práticas.
  const followups = (
    await tx.query<GenericRow>(
      'SELECT id,version,status,last_checked_date FROM followups WHERE owner_id=$1 AND scope=$2 AND id IN(SELECT followup_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) ORDER BY id',
      [owner, scope, ids],
    )
  ).rows;
  const studyPrograms = (
    await tx.query<GenericRow>(
      'SELECT id,version,status FROM study_programs WHERE owner_id=$1 AND scope=$2 AND id IN(SELECT study_program_id FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])) ORDER BY id',
      [owner, scope, ids],
    )
  ).rows;
  if (!sub) throw new DomainError('INVALID_STATE', 'A conclusão em lote precisa do executor de operações.');
  for (const item of command.items)
    await sub({
      type: 'task.progress',
      scope,
      taskId: item.taskId,
      expectedVersion: item.expectedVersion,
      kind: 'complete',
      note: '',
    });
  return finishBatch(tx, owner, scope, ids, before, [], followups, studyPrograms, true, command.patch, now);
}

/** Caller authenticates, locks the workspace revision and commits receipt/event/audit in this transaction. */
export async function executeTaskDepth(
  tx: Transaction,
  owner: string,
  command: TaskDepthCommand,
  now: string,
  revision: number,
  sub?: SubCommandRunner,
): Promise<TaskDepthResult> {
  const scope = command.scope;
  if (command.type === 'task.batch' || command.type === 'task.batch.undo')
    return executeBatch(tx, owner, command, now, revision, sub);
  if (isRecurrenceCommand(command)) return executeTaskRecurrence(tx, owner, command, now);
  if (
    command.type === 'view.create' ||
    command.type === 'view.update' ||
    command.type === 'view.delete'
  ) {
    const created = command.type === 'view.create';
    const id = created ? randomUUID() : command.viewId;
    const before = created
      ? null
      : (
          await tx.query<GenericRow>(
            'SELECT * FROM task_saved_views WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL FOR UPDATE',
            [owner, scope, id],
          )
        ).rows[0];
    if (!created && !before)
      throw new DomainError('NOT_FOUND', 'Vista não encontrada neste âmbito.');
    if (!created) version(before!, command.expectedVersion);
    if (
      command.type !== 'view.delete' &&
      command.filters.projectId &&
      !(
        await tx.query(
          'SELECT 1 FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
          [owner, scope, command.filters.projectId],
        )
      ).rows.length
    )
      conflict('O projeto do filtro não pertence a este âmbito.');
    if (command.type === 'view.create') {
      const count = (
        await tx.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM task_saved_views WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL',
          [owner, scope],
        )
      ).rows[0].n;
      if (count >= 40) conflict('Use até 40 vistas por âmbito.');
      await tx.query(
        'INSERT INTO task_saved_views(id,owner_id,scope,name,view,filters,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7)',
        [id, owner, scope, command.name, command.view, JSON.stringify(command.filters), now],
      );
    } else if (command.type === 'view.update')
      await tx.query(
        'UPDATE task_saved_views SET name=$4,view=$5,filters=$6,version=version+1,updated_at=$7 WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, scope, id, command.name, command.view, JSON.stringify(command.filters), now],
      );
    else
      await tx.query(
        'UPDATE task_saved_views SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, scope, id, now],
      );
    const after = (
      await tx.query<GenericRow>(
        'SELECT id,version,name,view,filters,deleted_at FROM task_saved_views WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, scope, id],
      )
    ).rows[0];
    return {
      entityId: id,
      projectId: null,
      eventType:
        command.type === 'view.create'
          ? 'view.created'
          : command.type === 'view.update'
            ? 'view.updated'
            : 'view.deleted',
      before: before
        ? {
            id,
            version: before.version,
            name: before.name,
            view: before.view,
            filters: before.filters,
          }
        : null,
      after,
    };
  }
  const rows = await tasks(tx, owner, scope);
  const before = target(rows, command.taskId, command.expectedVersion);
  if (command.type === 'task.restore') {
    if (!before.archived_at) conflict('Esta tarefa já está disponível.');
    const next = { ...before, archived_at: null };
    if (active(next)) {
      if (next.parent_task_id && !active(target(rows, next.parent_task_id)))
        conflict('Restaure e reabra a tarefa principal primeiro.');
      await assertFollowupReopen(tx, owner, scope, before.id);
      await assertStudyTaskReopen(tx, owner, scope, before.id);
      await releaseRecurrenceSuccessor(tx, owner, scope, before.id, now);
    }
    assertTaskSchedule(scheduled(next), rows.map(scheduled), await ownerRestCalendar(tx, owner));
    await tx.query(
      'UPDATE tasks SET archived_at=NULL,version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, before.id, now],
    );
    return taskResult(tx, owner, scope, before, 'task.restored');
  }
  editable(before);
  if (command.type === 'task.archive') {
    if (rows.some((child) => child.parent_task_id === before.id && active(child)))
      conflict('Resolva ou arquive as subtarefas antes de arquivar a tarefa principal.');
    await tx.query(
      'UPDATE tasks SET archived_at=$4,version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, before.id, now],
    );
    if (active(before)) {
      await pauseDeletedCheck(tx, owner, scope, before.id, now);
      await pauseStudyTask(tx, owner, scope, before.id, now);
    }
    return taskResult(tx, owner, scope, before, 'task.archived');
  }
  if (command.type === 'task.state') {
    const next = { ...before, status: command.status, waiting_reason: command.waitingReason };
    assertTransition(
      before,
      next,
      rows.map((row) => (row.id === next.id ? next : row)),
    );
    if (active(next) && !active(before)) {
      await assertFollowupReopen(tx, owner, scope, before.id);
      await assertStudyTaskReopen(tx, owner, scope, before.id);
      await releaseRecurrenceSuccessor(tx, owner, scope, before.id, now);
    }
    assertTaskSchedule(scheduled(next), rows.map(scheduled), await ownerRestCalendar(tx, owner));
    await tx.query(
      'UPDATE tasks SET status=$4,waiting_reason=$5,state_revision=$7,state_status=$4,version=version+1,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, before.id, command.status, command.waitingReason, now, revision],
    );
    if (command.status === 'cancelled' && before.status !== 'cancelled') {
      await pauseDeletedCheck(tx, owner, scope, before.id, now);
      await pauseStudyTask(tx, owner, scope, before.id, now);
      await settleRecurrenceTask(tx, owner, scope, before.id, before.status, new Date(now));
    }
    return taskResult(tx, owner, scope, before, 'task.state_changed');
  }
  if (command.type === 'task.details') {
    const next = { ...scheduled(before), ...command };
    assertTaskSchedule(next, rows.map(scheduled), await ownerRestCalendar(tx, owner));
    await tx.query(
      `UPDATE tasks SET due_kind=$4,due_source=$5,due_time=$6,planned_date=$7,planned_time=$8,planning_flexible=$9,rest_day_exception=$10,version=version+1,updated_at=$11,notes=COALESCE($12,notes) WHERE owner_id=$1 AND scope=$2 AND id=$3`,
      [
        owner,
        scope,
        before.id,
        command.dueKind,
        command.dueSource,
        command.dueTime,
        command.plannedDate,
        command.plannedTime,
        command.planningFlexible,
        command.restDayException,
        now,
        command.notes ?? null,
      ],
    );
    return taskResult(tx, owner, scope, before, 'task.details_changed');
  }
  if (!active(before)) conflict('Reabra a tarefa antes de alterar seu checklist.');
  const checklist = (
    await tx.query<{ id: string; text: string; done: boolean; required: boolean; subtask_id: string | null }>(
      'SELECT * FROM task_checklist WHERE owner_id=$1 AND scope=$2 AND task_id=$3 ORDER BY position,id FOR UPDATE',
      [owner, scope, before.id],
    )
  ).rows;
  let convertedTask: Record<string, unknown> | null = null;
  if (command.type === 'checklist.create') {
    if (checklist.length >= 100) conflict('Use até 100 itens no checklist de uma tarefa.');
    if (checklist.length >= 100) conflict('Use até 100 itens no checklist.');
    await tx.query(
      `INSERT INTO task_checklist(id,owner_id,scope,task_id,text,required,position) VALUES($1,$2,$3,$4,$5,$6,(SELECT COALESCE(max(position)+1,0) FROM task_checklist WHERE owner_id=$2 AND scope=$3 AND task_id=$4))`,
      [randomUUID(), owner, scope, before.id, command.text, command.required ?? false],
    );
  } else {
    const item = checklist.find((entry) => entry.id === command.itemId);
    if (!item) throw new DomainError('NOT_FOUND', 'Item do checklist não encontrado nesta tarefa.');
    if (item.subtask_id)
      conflict('O item foi convertido. Use a subtarefa vinculada para alterar sua execução.');
    if (command.type === 'checklist.update')
      await tx.query(
        'UPDATE task_checklist SET text=$4,done=$5,required=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, scope, item.id, command.text, command.done, command.required ?? item.required],
      );
    else if (command.type === 'checklist.delete')
      await tx.query('DELETE FROM task_checklist WHERE owner_id=$1 AND scope=$2 AND id=$3', [
        owner,
        scope,
        item.id,
      ]);
    else {
      if (item.done)
        conflict(
          'Reabra o item antes de convertê-lo em subtarefa. A conversão não inventa execução.',
        );
      if (before.parent_task_id)
        conflict('Subtarefas têm um único nível. Converta itens de uma tarefa principal.');
      if (Array.from(item.text).length > 180)
        throw new DomainError(
          'VALIDATION_ERROR',
          'Encurte o item para até 180 caracteres antes de convertê-lo em tarefa.',
        );
      const id = randomUUID();
      await tx.query(
        `INSERT INTO tasks(id,owner_id,scope,project_id,stage_id,parent_task_id,title,due_date,created_at,updated_at,position)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,(SELECT count(*) FROM tasks WHERE owner_id=$2 AND scope=$3 AND project_id IS NOT DISTINCT FROM $4::uuid AND deleted_at IS NULL))`,
        [
          id,
          owner,
          scope,
          before.project_id,
          before.stage_id,
          before.id,
          item.text,
          command.dueDate,
          now,
        ],
      );
      await tx.query(
        'UPDATE task_checklist SET subtask_id=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, scope, item.id, id],
      );
      await touchStage(tx, owner, scope, before.stage_id, now);
      convertedTask = {
        id,
        title: item.text,
        project_id: before.project_id,
        stage_id: before.stage_id,
        parent_task_id: before.id,
        due_date: command.dueDate,
        status: 'open',
        version: 1,
        created_at: now,
      };
    }
  }
  await touch(tx, before, now);
  const result = await taskResult(
    tx,
    owner,
    scope,
    before,
    command.type === 'checklist.create'
      ? 'checklist.created'
      : command.type === 'checklist.update'
        ? 'checklist.updated'
        : command.type === 'checklist.delete'
          ? 'checklist.deleted'
          : 'checklist.converted',
  );
  return {
    ...result,
    before: { ...result.before, checklist },
    after: {
      ...result.after,
      checklist: (
        await tx.query(
          'SELECT id,text,done,required,subtask_id,position FROM task_checklist WHERE owner_id=$1 AND scope=$2 AND task_id=$3 ORDER BY position,id',
          [owner, scope, before.id],
        )
      ).rows,
      ...(convertedTask ? { convertedTask } : {}),
    },
  };
}
export async function readTaskDepth(
  tx: Queryable,
  owner: string,
  scope: Scope,
): Promise<TaskDepthState> {
  const checklist = (
    await tx.query<TaskDepthState['checklist'][number]>(
      `SELECT c.id,c.task_id AS "taskId",c.scope,c.text,
    CASE WHEN c.subtask_id IS NULL THEN c.done ELSE child.status='completed' END AS done,c.required,c.subtask_id AS "subtaskId",c.position
    FROM task_checklist c JOIN tasks t ON t.id=c.task_id AND t.owner_id=c.owner_id AND t.scope=c.scope
    LEFT JOIN tasks child ON child.id=c.subtask_id AND child.owner_id=c.owner_id AND child.scope=c.scope
    WHERE c.owner_id=$1 AND c.scope=$2 AND t.deleted_at IS NULL ORDER BY c.task_id,c.position,c.id`,
      [owner, scope],
    )
  ).rows;
  const savedViews = (
    await tx.query<TaskDepthState['savedViews'][number]>(
      'SELECT id,scope,name,view,filters,version,created_at AS "createdAt",updated_at AS "updatedAt" FROM task_saved_views WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ORDER BY name,id',
      [owner, scope],
    )
  ).rows;
  const batches = (
    await tx.query<
      Omit<TaskDepthState['batches'][number], 'fields'> & { changes: BatchChanges | null }
    >(
      `SELECT id,scope,task_ids AS "taskIds",version,created_at AS "createdAt",undone_at AS "undoneAt",undo_report AS "undoReport",before_state->'changes' AS changes FROM task_batches WHERE owner_id=$1 AND scope=$2 ORDER BY created_at DESC,id DESC LIMIT 50`,
      [owner, scope],
    )
  ).rows;
  return {
    checklist,
    savedViews: savedViews.map((row) => ({
      ...row,
      createdAt: instant(row.createdAt)!,
      updatedAt: instant(row.updatedAt)!,
    })),
    batches: batches.map(({ changes, ...row }) => ({
      ...row,
      createdAt: instant(row.createdAt)!,
      undoneAt: instant(row.undoneAt),
      undoReport: row.undoReport ?? null,
      fields: [
        ...new Set(Object.values(changes ?? {}).flatMap((groups) => Object.keys(groups))),
      ].sort() as TaskBatchField[],
    })),
    recurrences: await readTaskRecurrences(tx, owner, scope),
  };
}
