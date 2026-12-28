import { createHash, randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type { OperationSource, Scope, TaskStatus } from '@imperador/contracts';
import type {
  PreparationResourceCommand,
  PreparationResourceEvent,
  PreparationResourcesState,
  Reference,
  ReferenceLink,
  ReferenceTarget,
  StudyProgram,
  StudyProgramInput,
  StudySubject,
} from '@imperador/contracts/src/preparation-resources';
import { DomainError } from '@imperador/domain';
import { profileDay } from '@imperador/domain/src/followups';
import { isRestDay } from '@imperador/domain';
import { studyPolicy } from './study-calendar';
import {
  dayAfter,
  nextStudyDate,
  programOptionalFields,
  normalizedSubjectName,
  parseReferenceInput,
  parseStudyProgramInput,
  parseStudySubjectInput,
} from '@imperador/domain/src/preparation-resources';
import { assertTaskDetailsAfterChange } from './task-depth';
import { projectTargetBoundary } from '@imperador/domain/src/project-depth';
import { iso, type Queryable } from './read-model';

type Stamp = Date | string | null;
interface BaseRow extends Record<string, unknown> {
  id: string;
  owner_id: string;
  scope: Scope;
  version: number;
  archived_at: Stamp;
  deleted_at: Stamp;
  created_at: Date | string;
  updated_at: Date | string;
}
interface ReferenceRow extends BaseRow {
  title: string;
  kind: 'url' | 'text';
  locator: string;
  excerpt: string;
  provenance: string;
  atena_allowed: boolean;
}
interface SubjectRow extends BaseRow {
  name: string;
  objective: string;
  weekly_plan?: StudySubject['weeklyPlan'] | null;
  tags?: string[] | null;
  related_subject_ids?: string[] | null;
  normalized_name: string;
}
interface ProgramRow extends BaseRow {
  subject_id: string;
  project_id: string | null;
  stage_id: string | null;
  title: string;
  goal: string;
  start_date: string | Date;
  end_date: string | Date | null;
  weekdays: number[];
  minutes: number;
  time: string | null;
  status: StudyProgram['status'];
  interval_days?: number | null;
  weekly_minutes?: number | null;
  sessions_per_week?: number | null;
  pauses?: StudyProgram['pauses'] | null;
  skip_dates?: string[] | null;
  overdue_policy?: StudyProgram['overduePolicy'] | null;
  next_date: string | Date | null;
  generation: number;
  source: OperationSource;
  active_task_id?: string | null;
}
interface StudyTaskRow extends BaseRow {
  project_id: string | null;
  stage_id: string | null;
  status: TaskStatus;
  study_subject_id: string | null;
  study_program_id: string | null;
  study_occurrence_date: string | Date | null;
  study_occurrence: number | null;
}
export interface PreparationResourceResult {
  entityId: string;
  projectId: string | null;
  eventType: PreparationResourceEvent;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}
const fail = (code: ConstructorParameters<typeof DomainError>[0], message: string): never => {
  throw new DomainError(code, message);
};
/** Segunda a domingo (datas civis) da semana que contém `day`. */
function weekBounds(day: string): [string, string] {
  const d = new Date(`${day}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  const start = new Date(d.getTime() - back * 86_400_000);
  return [start.toISOString().slice(0, 10), new Date(start.getTime() + 6 * 86_400_000).toISOString().slice(0, 10)];
}
const civil = (value: unknown): string | null =>
  value == null
    ? null
    : value instanceof Date
      ? value.toISOString().slice(0, 10)
      : String(value).slice(0, 10);
const personal = (scope: Scope) => {
  if (scope !== 'pessoal') fail('VALIDATION_ERROR', 'Estudos pertencem ao âmbito pessoal.');
};
const active = (row: BaseRow) => {
  if (row.archived_at || row.deleted_at)
    fail('INVALID_STATE', 'Restaure o registro antes de usá-lo.');
};
const targets: Record<ReferenceTarget, { table: string; column: string }> = {
  project: { table: 'projects', column: 'project_id' },
  task: { table: 'tasks', column: 'task_id' },
  milestone: { table: 'project_milestones', column: 'milestone_id' },
  subject: { table: 'study_subjects', column: 'subject_id' },
  program: { table: 'study_programs', column: 'program_id' },
};
async function load<T extends BaseRow>(
  tx: Queryable,
  owner: string,
  scope: Scope,
  table: string,
  id: string,
  version?: number,
): Promise<T> {
  const row = (
    await tx.query<T>(
      `SELECT * FROM ${table} WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL`,
      [owner, scope, id],
    )
  ).rows[0];
  if (!row) fail('NOT_FOUND', 'Registro não encontrado neste âmbito.');
  if (version !== undefined && row.version !== version)
    fail('VERSION_CONFLICT', 'O registro mudou. Confira a versão atual.');
  return row;
}
async function project(tx: Queryable, owner: string, scope: Scope, id: string) {
  const row = await load<BaseRow & { lifecycle: string }>(tx, owner, scope, 'projects', id);
  active(row);
  if (row.lifecycle === 'completed')
    fail('INVALID_STATE', 'Reabra o projeto antes de preparar novos vínculos.');
  return row;
}
async function subjectName(tx: Queryable, owner: string, name: string, except?: string) {
  const found = (
    await tx.query<{ id: string }>(
      `SELECT id FROM study_subjects WHERE owner_id=$1 AND normalized_name=$2 AND archived_at IS NULL AND deleted_at IS NULL AND ($3::uuid IS NULL OR id<>$3::uuid)`,
      [owner, normalizedSubjectName(name), except ?? null],
    )
  ).rows[0];
  if (found)
    fail(
      'DEPENDENCY_CONFLICT',
      'Esta matéria já existe. Use o registro atual para conservar um único histórico.',
    );
}
async function stage(
  tx: Queryable,
  owner: string,
  scope: Scope,
  projectId: string | null,
  stageId: string | null,
) {
  if (!stageId) return;
  if (!projectId) fail('VALIDATION_ERROR', 'A etapa exige um projeto.');
  const row = await load<BaseRow & { project_id: string }>(
    tx,
    owner,
    scope,
    'project_stages',
    stageId,
  );
  if (row.project_id !== projectId)
    fail('DEPENDENCY_CONFLICT', 'A etapa pertence a outro projeto.');
}
async function linkSubject(
  tx: Queryable,
  owner: string,
  scope: Scope,
  subjectId: string,
  projectId: string,
  stamp: string,
) {
  const snapshot = async () => ({
    id: subjectId,
    version: (await load<SubjectRow>(tx, owner, scope, 'study_subjects', subjectId)).version,
    projectIds: (
      await tx.query<{ project_id: string }>(
        'SELECT project_id FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 ORDER BY project_id',
        [owner, scope, subjectId],
      )
    ).rows.map((row) => row.project_id),
  });
  const before = await snapshot();
  const inserted = await tx.query(
    `INSERT INTO study_subject_projects(owner_id,scope,subject_id,project_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING subject_id`,
    [owner, scope, subjectId, projectId],
  );
  if (inserted.rows.length)
    await tx.query(
      'UPDATE study_subjects SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, subjectId, stamp],
    );
  return { before, after: await snapshot() };
}
function reference(row: ReferenceRow): Reference {
  return {
    id: row.id,
    scope: row.scope,
    title: row.title,
    kind: row.kind,
    locator: row.locator,
    excerpt: row.excerpt,
    provenance: row.provenance,
    atenaAllowed: row.atena_allowed,
    version: row.version,
    archivedAt: row.archived_at ? iso(row.archived_at) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}
function subject(row: SubjectRow): StudySubject {
  return {
    id: row.id,
    scope: 'pessoal',
    name: row.name,
    objective: row.objective,
    weeklyPlan: row.weekly_plan ?? [],
    tags: row.tags ?? [],
    relatedSubjectIds: row.related_subject_ids ?? [],
    version: row.version,
    archivedAt: row.archived_at ? iso(row.archived_at) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}
function program(row: ProgramRow): StudyProgram {
  return {
    id: row.id,
    scope: 'pessoal',
    title: row.title,
    subjectId: row.subject_id,
    projectId: row.project_id,
    stageId: row.stage_id,
    goal: row.goal,
    startDate: civil(row.start_date)!,
    endDate: civil(row.end_date),
    weekdays: row.weekdays,
    minutes: row.minutes,
    time: row.time,
    intervalDays: row.interval_days ?? null,
    weeklyMinutes: row.weekly_minutes ?? null,
    sessionsPerWeek: row.sessions_per_week ?? null,
    pauses: row.pauses ?? [],
    skipDates: row.skip_dates ?? [],
    overduePolicy: row.overdue_policy ?? 'skip',
    status: row.status,
    archivedAt: row.archived_at ? iso(row.archived_at) : null,
    version: row.version,
    activeTaskId: row.active_task_id ?? null,
    nextDate: civil(row.next_date),
    generation: row.generation,
    generationIssue: null,
    source: row.source,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}
export async function readPreparationResources(
  tx: Queryable,
  owner: string,
  scope: Scope,
  now: Date = new Date(),
): Promise<PreparationResourcesState> {
  const references = (
    await tx.query<ReferenceRow>(
      'SELECT * FROM knowledge_references WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ORDER BY title,id',
      [owner, scope],
    )
  ).rows.map(reference);
  const links = (
    await tx.query<{
      id: string;
      reference_id: string;
      project_id: string | null;
      task_id: string | null;
      milestone_id: string | null;
      subject_id: string | null;
      program_id: string | null;
    }>('SELECT * FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 ORDER BY id', [
      owner,
      scope,
    ])
  ).rows;
  const referenceLinks: ReferenceLink[] = links.map((row) => {
    const targetType = (Object.keys(targets) as ReferenceTarget[]).find(
      (type) => row[targets[type].column as keyof typeof row] !== null,
    )!;
    return {
      id: row.id,
      scope,
      referenceId: row.reference_id,
      targetType,
      targetId: row[targets[targetType].column as keyof typeof row]!,
    };
  });
  if (scope !== 'pessoal')
    return { references, referenceLinks, subjects: [], subjectProjects: [], studyPrograms: [] };
  const subjects = (
    await tx.query<SubjectRow>(
      'SELECT * FROM study_subjects WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL ORDER BY name,id',
      [owner, scope],
    )
  ).rows.map(subject);
  const subjectProjects = (
    await tx.query<PreparationResourcesState['subjectProjects'][number]>(
      'SELECT subject_id AS "subjectId",project_id AS "projectId",scope FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 ORDER BY subject_id,project_id',
      [owner, scope],
    )
  ).rows;
  const programRows = (
    await tx.query<ProgramRow>(
      `SELECT p.*,(SELECT t.id FROM tasks t WHERE t.owner_id=p.owner_id AND t.scope=p.scope AND t.study_program_id=p.id AND t.status NOT IN ('completed','cancelled') AND t.deleted_at IS NULL AND t.archived_at IS NULL ORDER BY t.study_occurrence_date DESC LIMIT 1) AS active_task_id FROM study_programs p WHERE p.owner_id=$1 AND p.scope=$2 AND p.deleted_at IS NULL ORDER BY p.title,p.id`,
      [owner, scope],
    )
  ).rows;
  const studyPrograms: StudyProgram[] = [];
  for (const row of programRows) {
    const current = program(row);
    const today = profileDay(now);
    if (
      !current.activeTaskId &&
      current.nextDate &&
      !nextStudyDate(current, current.nextDate > today ? current.nextDate : today)
    )
      current.nextDate = null;
    studyPrograms.push({
      ...current,
      generationIssue: await studyGenerationIssue(tx, owner, row, today),
    });
  }
  return { references, referenceLinks, subjects, subjectProjects, studyPrograms };
}

/** Caller owns a transaction and workspace lock. No receipt is created: the enclosing command owns it. */
export async function createProgramOccurrence(
  tx: Transaction,
  owner: string,
  programId: string,
  now: Date,
  _options?: { seedNext?: boolean },
): Promise<{ taskId: string; after: Record<string, unknown> } | null> {
  const scope = 'pessoal',
    rule = await load<ProgramRow>(tx, owner, scope, 'study_programs', programId);
  if (rule.status !== 'active' || rule.archived_at || rule.next_date === null) return null;
  const parent = (
    await tx.query<{ blocked: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM projects p WHERE $3::uuid IS NOT NULL AND p.owner_id=$1 AND p.scope=$2 AND p.id=$3 AND (p.archived_at IS NOT NULL OR p.deleted_at IS NOT NULL OR p.lifecycle IN ('paused','abandoned','completed'))) OR EXISTS(SELECT 1 FROM study_subjects s WHERE s.owner_id=$1 AND s.scope=$2 AND s.id=$4 AND (s.archived_at IS NOT NULL OR s.deleted_at IS NOT NULL)) AS blocked`,
      [owner, scope, rule.project_id, rule.subject_id],
    )
  ).rows[0];
  if (parent.blocked) return null;
  const open = (
    await tx.query(
      `SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND study_program_id=$3 AND status NOT IN ('completed','cancelled') AND deleted_at IS NULL AND archived_at IS NULL AND study_occurrence_date>=$4::date`,
      [owner, scope, rule.id, profileDay(now)],
    )
  ).rows.length;
  // EST-07: uma ocorrência atrasada permanece pendente no histórico, mas não paralisa o programa.
  if (open) return null;
  const today = profileDay(now);
  let minimum = civil(rule.next_date)! > today ? civil(rule.next_date)! : today;
  const latest = (
    await tx.query<{ day: string | null }>(
      "SELECT to_char(max(study_occurrence_date),'YYYY-MM-DD') AS day FROM tasks WHERE owner_id=$1 AND scope=$2 AND study_program_id=$3",
      [owner, scope, rule.id],
    )
  ).rows[0].day;
  if (latest) {
    const next = dayAfter(latest);
    if (!next) return null;
    if (next > minimum) minimum = next;
  }
  const prog = program(rule);
  let date = nextStudyDate(prog, minimum);
  // EST-06: teto de sessões por semana e meta semanal (política weekly_only) empurram a prática para a semana seguinte.
  let minutes = rule.minutes;
  for (let guard = 0; date && guard < 10; guard++) {
    if (!prog.sessionsPerWeek && prog.overduePolicy !== 'weekly_only') break;
    const [weekStart, weekEnd] = weekBounds(date);
    const used = (
      await tx.query<{ n: string; m: string }>(
        "SELECT count(*) AS n, coalesce(sum(estimate_minutes),0) AS m FROM tasks WHERE owner_id=$1 AND scope=$2 AND study_program_id=$3 AND status<>'cancelled' AND deleted_at IS NULL AND study_occurrence_date BETWEEN $4::date AND $5::date",
        [owner, scope, rule.id, weekStart, weekEnd],
      )
    ).rows[0];
    const full =
      (prog.sessionsPerWeek && Number(used.n) >= prog.sessionsPerWeek) ||
      (prog.overduePolicy === 'weekly_only' && prog.weeklyMinutes && Number(used.m) >= prog.weeklyMinutes);
    if (!full) {
      if (prog.overduePolicy === 'weekly_only' && prog.weeklyMinutes)
        minutes = Math.max(5, Math.min(rule.minutes, prog.weeklyMinutes - Number(used.m)));
      break;
    }
    const after = dayAfter(weekEnd);
    date = after ? nextStudyDate(prog, after) : null;
  }
  if (!date) return null;
  const p = rule.project_id
    ? (
        await tx.query<{
          target_precision: 'none' | 'day' | 'month' | 'year';
          target_value: string | null;
        }>(
          'SELECT target_precision,target_value FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3',
          [owner, scope, rule.project_id],
        )
      ).rows[0]
    : null;
  const boundary = p ? projectTargetBoundary(p.target_precision, p.target_value) : null;
  if (boundary && date > boundary) return null;
  const historical = (
    await tx.query(
      'SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND study_program_id=$3 AND study_occurrence_date=$4',
      [owner, scope, rule.id, date],
    )
  ).rows.length;
  if (historical)
    fail('DEPENDENCY_CONFLICT', 'Esta data de prática já tem histórico. Revise o programa.');
  await stage(tx, owner, scope, rule.project_id, rule.stage_id);
  // EST-07: ocorrência atrasada fica no histórico como pulada; o programa segue sem dívida retroativa.
  // Política de atraso (EST-07): skip/weekly_only pulam; keep mantém pendente; reschedule move a mais recente
  // para a nova data; redistribute soma os minutos atrasados à nova prática.
  const overdue = (
    await tx.query<{ id: string; estimate_minutes: number | null; day: string }>(
      `SELECT id,estimate_minutes,to_char(study_occurrence_date,'YYYY-MM-DD') AS day FROM tasks WHERE owner_id=$1 AND scope=$2 AND study_program_id=$3 AND status NOT IN ('completed','cancelled') AND deleted_at IS NULL AND archived_at IS NULL AND study_occurrence_date<$4::date ORDER BY study_occurrence_date DESC`,
      [owner, scope, rule.id, today],
    )
  ).rows;
  const policy = prog.overduePolicy;
  const toCancel = policy === 'keep' ? [] : policy === 'reschedule' ? overdue.slice(1) : overdue;
  if (policy === 'redistribute')
    minutes = Math.min(240, minutes + overdue.reduce((sum, t) => sum + (t.estimate_minutes ?? 0), 0));
  const skipped: string[] = [];
  for (const t of toCancel) {
    await tx.query(
      `UPDATE tasks SET status='cancelled',state_status='cancelled',version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3`,
      [owner, scope, t.id, now.toISOString()],
    );
    skipped.push(t.id);
  }
  const taskId = randomUUID(),
    stamp = now.toISOString(),
    occurrence = rule.generation + 1;
  // Fixed overlaps stay visible as an unscheduled practice; never silently pick another time.
  let time = rule.time;
  if (time) {
    const start = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    if (start + minutes > 1440) time = null;
  }
  if (time) {
    const start = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    const clash = (
      await tx.query(
        `SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND archived_at IS NULL AND status NOT IN ('completed','cancelled') AND planned_date=$3 AND planned_time IS NOT NULL AND estimate_minutes IS NOT NULL AND (split_part(planned_time,':',1)::integer*60+split_part(planned_time,':',2)::integer)<$4 AND $5<(split_part(planned_time,':',1)::integer*60+split_part(planned_time,':',2)::integer+estimate_minutes) LIMIT 1`,
        [owner, scope, date, start + minutes, start],
      )
    ).rows.length;
    if (clash) time = null;
  }
  if (policy === 'reschedule' && overdue.length) {
    const moved = overdue[0];
    await tx.query(
      `UPDATE tasks SET due_date=$4,planned_date=$4,planned_time=$5,planning_flexible=$6,study_occurrence_date=$4,version=version+1,updated_at=$7 WHERE owner_id=$1 AND scope=$2 AND id=$3`,
      [owner, scope, moved.id, date, time, !time, now.toISOString()],
    );
    await assertTaskDetailsAfterChange(tx, owner, scope, moved.id);
    await tx.query(
      'UPDATE study_programs SET next_date=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, rule.id, date, now.toISOString()],
    );
    return {
      taskId: moved.id,
      after: {
        id: moved.id,
        rescheduledFrom: moved.day,
        ...(skipped.length ? { skippedOverdueTaskIds: skipped } : {}),
        studyProgramId: rule.id,
        plannedDate: date,
        plannedTime: time,
        scheduleConflict: rule.time !== null && time === null,
      },
    };
  }
  await tx.query(
    `INSERT INTO tasks(id,owner_id,scope,project_id,stage_id,title,due_date,due_kind,planned_date,planned_time,estimate_minutes,planning_flexible,study_subject_id,study_program_id,study_occurrence_date,study_occurrence,created_at,updated_at,position) VALUES($1,$2,$3,$4,$5,$6,$7,'target',$7,$8,$9,$10,$11,$12,$7,$13,$14,$14,(SELECT count(*) FROM tasks WHERE owner_id=$2 AND scope=$3 AND project_id IS NOT DISTINCT FROM $4 AND deleted_at IS NULL))`,
    [
      taskId,
      owner,
      scope,
      rule.project_id,
      rule.stage_id,
      rule.title,
      date,
      time,
      minutes,
      !time,
      rule.subject_id,
      rule.id,
      occurrence,
      stamp,
    ],
  );
  await assertTaskDetailsAfterChange(tx, owner, scope, taskId);
  await tx.query(
    'UPDATE study_programs SET generation=$4,next_date=$5,version=version+1,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3',
    [owner, scope, rule.id, occurrence, date, stamp],
  );
  if (rule.stage_id)
    await tx.query(
      'UPDATE project_stages SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, rule.stage_id, stamp],
    );
  return {
    taskId,
    after: {
      id: taskId,
      version: 1,
      ...(skipped.length ? { skippedOverdueTaskIds: skipped } : {}),
      projectId: rule.project_id,
      stageId: rule.stage_id,
      studySubjectId: rule.subject_id,
      studyProgramId: rule.id,
      occurrence,
      dueDate: date,
      plannedDate: date,
      plannedTime: time,
      estimateMinutes: minutes,
      scheduleConflict: rule.time !== null && time === null,
    },
  };
}

export async function executePreparationResource(
  tx: Transaction,
  owner: string,
  command: PreparationResourceCommand,
  now: string,
  revision: number,
  source: OperationSource = 'user',
): Promise<PreparationResourceResult> {
  const scope = command.scope;
  let entityId = '',
    projectId: string | null = null,
    before: Record<string, unknown> | null = null,
    after: Record<string, unknown> | null = null;
  let eventType: PreparationResourceEvent;
  let linkedSubject: Awaited<ReturnType<typeof linkSubject>> | null = null;
  if (command.type.startsWith('reference.')) {
    const c = command as Extract<PreparationResourceCommand, { type: `reference.${string}` }>;
    entityId = c.type === 'reference.create' ? randomUUID() : c.referenceId;
    const row =
      c.type === 'reference.create'
        ? null
        : await load<ReferenceRow>(
            tx,
            owner,
            scope,
            'knowledge_references',
            entityId,
            c.expectedVersion,
          );
    before = row ? { ...reference(row) } : null;
    if (c.type === 'reference.create' || c.type === 'reference.update') {
      if (row) active(row);
      const input = parseReferenceInput(
        Object.fromEntries(
          ['title', 'kind', 'locator', 'excerpt', 'provenance', 'atenaAllowed'].map((key) => [
            key,
            c[key as keyof typeof c],
          ]),
        ),
      );
      if (c.type === 'reference.create')
        await tx.query(
          `INSERT INTO knowledge_references(id,owner_id,scope,title,kind,locator,excerpt,provenance,atena_allowed,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)`,
          [
            entityId,
            owner,
            scope,
            input.title,
            input.kind,
            input.locator,
            input.excerpt,
            input.provenance,
            input.atenaAllowed,
            now,
          ],
        );
      else
        await tx.query(
          'UPDATE knowledge_references SET title=$4,kind=$5,locator=$6,excerpt=$7,provenance=$8,atena_allowed=$9,version=version+1,updated_at=$10 WHERE owner_id=$1 AND scope=$2 AND id=$3',
          [
            owner,
            scope,
            entityId,
            input.title,
            input.kind,
            input.locator,
            input.excerpt,
            input.provenance,
            input.atenaAllowed,
            now,
          ],
        );
    } else if (c.type === 'reference.link' || c.type === 'reference.unlink') {
      const { table, column } = targets[c.targetType];
      const oldLinks = (
        await tx.query(
          'SELECT * FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND reference_id=$3',
          [owner, scope, entityId],
        )
      ).rows;
      before = { ...before, links: oldLinks };
      if (c.type === 'reference.link') {
        active(row!);
        const target = await load<BaseRow & { project_id?: string }>(
          tx,
          owner,
          scope,
          table,
          c.targetId,
        );
        active(target);
        projectId = c.targetType === 'project' ? c.targetId : (target.project_id ?? null);
        if (projectId) await project(tx, owner, scope, projectId);
        await tx.query(
          `INSERT INTO knowledge_reference_links(id,owner_id,scope,reference_id,${column}) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
          [randomUUID(), owner, scope, entityId, c.targetId],
        );
      } else {
        const target = await load<BaseRow & { project_id?: string }>(
          tx,
          owner,
          scope,
          table,
          c.targetId,
        );
        projectId = c.targetType === 'project' ? c.targetId : (target.project_id ?? null);
        await tx.query(
          `DELETE FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND reference_id=$3 AND ${column}=$4`,
          [owner, scope, entityId, c.targetId],
        );
      }
      await tx.query(
        'UPDATE knowledge_references SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, scope, entityId, now],
      );
    } else {
      if (
        c.type === 'reference.delete' &&
        (
          await tx.query(
            'SELECT 1 FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND reference_id=$3 LIMIT 1',
            [owner, scope, entityId],
          )
        ).rows.length
      )
        fail(
          'DEPENDENCY_CONFLICT',
          'Remova os vínculos ou arquive a referência para preservar seu uso.',
        );
      await tx.query(
        `UPDATE knowledge_references SET ${c.type === 'reference.delete' ? 'deleted_at=$4' : c.type === 'reference.archive' ? 'archived_at=$4' : 'archived_at=NULL'},version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3`,
        [owner, scope, entityId, now],
      );
    }
    const events = {
      create: 'reference.created',
      update: 'reference.updated',
      archive: 'reference.archived',
      restore: 'reference.restored',
      delete: 'reference.deleted',
      link: 'reference.linked',
      unlink: 'reference.unlinked',
    } as const;
    eventType = events[c.type.slice('reference.'.length) as keyof typeof events];
    if (c.type !== 'reference.delete')
      after = {
        ...reference(await load<ReferenceRow>(tx, owner, scope, 'knowledge_references', entityId)),
        links: (
          await tx.query(
            'SELECT * FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND reference_id=$3',
            [owner, scope, entityId],
          )
        ).rows,
      };
  } else if (command.type.startsWith('subject.')) {
    personal(scope);
    const c = command as Extract<PreparationResourceCommand, { type: `subject.${string}` }>;
    entityId = c.type === 'subject.create' ? randomUUID() : c.subjectId;
    const row =
      c.type === 'subject.create'
        ? null
        : await load<SubjectRow>(tx, owner, scope, 'study_subjects', entityId, c.expectedVersion);
    before = row
      ? {
          ...subject(row),
          projects: (
            await tx.query(
              'SELECT project_id FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND subject_id=$3',
              [owner, scope, entityId],
            )
          ).rows,
        }
      : null;
    if (c.type === 'subject.create' || c.type === 'subject.update') {
      if (row) active(row);
      const input = parseStudySubjectInput({
        name: c.name,
        objective: c.objective,
        ...(c.weeklyPlan !== undefined ? { weeklyPlan: c.weeklyPlan } : {}),
        ...(c.tags !== undefined ? { tags: c.tags } : {}),
        ...(c.relatedSubjectIds !== undefined ? { relatedSubjectIds: c.relatedSubjectIds } : {}),
      });
      if (input.relatedSubjectIds?.length) {
        if (input.relatedSubjectIds.includes(entityId)) fail('VALIDATION_ERROR', 'Uma matéria não se relaciona consigo mesma.');
        const found = (
          await tx.query(
            'SELECT 1 FROM study_subjects WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[]) AND deleted_at IS NULL',
            [owner, scope, input.relatedSubjectIds],
          )
        ).rows.length;
        if (found !== input.relatedSubjectIds.length)
          fail('DEPENDENCY_CONFLICT', 'Matéria relacionada inexistente.');
      }
      await subjectName(tx, owner, input.name, entityId);
      if (c.type === 'subject.create')
        await tx.query(
          'INSERT INTO study_subjects(id,owner_id,scope,name,normalized_name,objective,created_at,updated_at,weekly_plan,tags,related_subject_ids) VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8::jsonb,$9::jsonb,$10::jsonb)',
          [
            entityId,
            owner,
            scope,
            input.name,
            normalizedSubjectName(input.name),
            input.objective,
            now,
            JSON.stringify(input.weeklyPlan ?? []),
            JSON.stringify(input.tags ?? []),
            JSON.stringify(input.relatedSubjectIds ?? []),
          ],
        );
      else
        await tx.query(
          'UPDATE study_subjects SET name=$4,normalized_name=$5,objective=$6,version=version+1,updated_at=$7,weekly_plan=coalesce($8::jsonb,weekly_plan),tags=coalesce($9::jsonb,tags),related_subject_ids=coalesce($10::jsonb,related_subject_ids) WHERE owner_id=$1 AND scope=$2 AND id=$3',
          [
            owner,
            scope,
            entityId,
            input.name,
            normalizedSubjectName(input.name),
            input.objective,
            now,
            input.weeklyPlan ? JSON.stringify(input.weeklyPlan) : null,
            input.tags ? JSON.stringify(input.tags) : null,
            input.relatedSubjectIds ? JSON.stringify(input.relatedSubjectIds) : null,
          ],
        );
    } else if (c.type === 'subject.project.link' || c.type === 'subject.project.unlink') {
      projectId = c.projectId;
      if (c.type === 'subject.project.link') {
        active(row!);
        await project(tx, owner, scope, c.projectId);
        await linkSubject(tx, owner, scope, entityId, c.projectId, now);
      } else {
        await load<BaseRow>(tx, owner, scope, 'projects', c.projectId);
        const used = (
          await tx.query(
            `SELECT 1 FROM study_programs WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND project_id=$4 AND deleted_at IS NULL UNION ALL SELECT 1 FROM tasks WHERE owner_id=$1 AND scope=$2 AND study_subject_id=$3 AND project_id=$4 AND deleted_at IS NULL LIMIT 1`,
            [owner, scope, entityId, c.projectId],
          )
        ).rows.length;
        if (used)
          fail(
            'DEPENDENCY_CONFLICT',
            'Este vínculo sustenta práticas ou histórico. Preserve-o enquanto esses registros existirem.',
          );
        await tx.query(
          'DELETE FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND project_id=$4',
          [owner, scope, entityId, c.projectId],
        );
        await tx.query(
          'UPDATE study_subjects SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
          [owner, scope, entityId, now],
        );
      }
    } else {
      if (c.type === 'subject.restore') await subjectName(tx, owner, row!.name, entityId);
      if (c.type === 'subject.delete') {
        if (c.cascade) {
          await tx.query(
            'DELETE FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND subject_id=$3',
            [owner, scope, entityId],
          );
          await tx.query(
            'DELETE FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND subject_id=$3',
            [owner, scope, entityId],
          );
          const taskRows = (
            await tx.query<{ id: string }>(
              `SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL
               AND (study_subject_id=$3 OR id IN (
                 SELECT b.task_id FROM study_blocks b
                 JOIN study_curricula c ON c.id=b.curriculum_id AND c.owner_id=b.owner_id
                 WHERE b.owner_id=$1 AND b.scope=$2 AND c.subject_id=$3 AND b.task_id IS NOT NULL AND b.deleted_at IS NULL
               ))`,
              [owner, scope, entityId],
            )
          ).rows;
          const taskIds = taskRows.map((r) => r.id);
          if (taskIds.length) {
            await tx.query(
              'DELETE FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND (task_id=ANY($3::uuid[]) OR depends_on_id=ANY($3::uuid[]))',
              [owner, scope, taskIds],
            );
            await tx.query(
              'DELETE FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[])',
              [owner, scope, taskIds],
            );
            await tx.query(
              'UPDATE tasks SET parent_task_id=NULL, deleted_at=$4, updated_at=$4, version=version+1 WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[]) AND deleted_at IS NULL',
              [owner, scope, taskIds, now],
            );
          }
          await tx.query(
            `UPDATE study_blocks SET deleted_at=$4,updated_at=$4,version=version+1
             WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL
               AND curriculum_id IN (SELECT id FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL)`,
            [owner, scope, entityId, now],
          );
          await tx.query(
            `UPDATE study_activities SET deleted_at=$4,updated_at=$4,version=version+1
             WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL
               AND curriculum_id IN (SELECT id FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL)`,
            [owner, scope, entityId, now],
          );
          await tx.query(
            'UPDATE study_curricula SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
            [owner, scope, entityId, now],
          );
          await tx.query(
            'UPDATE study_programs SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
            [owner, scope, entityId, now],
          );
          await tx.query(
            'UPDATE study_materials SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
            [owner, scope, entityId, now],
          );
          await tx.query(
            'UPDATE study_reviews SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
            [owner, scope, entityId, now],
          );
          await tx.query(
            'UPDATE study_evaluations SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
            [owner, scope, entityId, now],
          );
          await tx.query(
            'UPDATE study_sessions SET deleted_at=$4,updated_at=$4,version=version+1 WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
            [owner, scope, entityId, now],
          );
        } else {
          const used = (
            await tx.query(
              `SELECT 1 FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 UNION ALL SELECT 1 FROM tasks WHERE owner_id=$1 AND scope=$2 AND study_subject_id=$3 UNION ALL SELECT 1 FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 LIMIT 1`,
              [owner, scope, entityId],
            )
          ).rows.length;
          if (used)
            fail(
              'DEPENDENCY_CONFLICT',
              'A matéria possui vínculos ou histórico. Arquive para preservá-los.',
            );
        }
      }
      if (c.type === 'subject.archive') {
        before = {
          ...before,
          programs: (
            await tx.query(
              'SELECT * FROM study_programs WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
              [owner, scope, entityId],
            )
          ).rows,
        };
        await tx.query(
          "UPDATE study_programs SET status=CASE WHEN status='completed' THEN status ELSE 'paused' END,version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL",
          [owner, scope, entityId, now],
        );
      }
      await tx.query(
        `UPDATE study_subjects SET ${c.type === 'subject.delete' ? 'deleted_at=$4' : c.type === 'subject.archive' ? 'archived_at=$4' : 'archived_at=NULL'},version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3`,
        [owner, scope, entityId, now],
      );
    }
    const events = {
      create: 'subject.created',
      update: 'subject.updated',
      archive: 'subject.archived',
      restore: 'subject.restored',
      delete: 'subject.deleted',
      'project.link': 'subject.project_linked',
      'project.unlink': 'subject.project_unlinked',
    } as const;
    eventType = events[c.type.slice('subject.'.length) as keyof typeof events];
    if (c.type !== 'subject.delete')
      after = {
        ...subject(await load<SubjectRow>(tx, owner, scope, 'study_subjects', entityId)),
        projects: (
          await tx.query(
            'SELECT project_id FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND subject_id=$3',
            [owner, scope, entityId],
          )
        ).rows,
        ...(c.type === 'subject.archive'
          ? {
              programs: (
                await tx.query(
                  'SELECT * FROM study_programs WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND deleted_at IS NULL',
                  [owner, scope, entityId],
                )
              ).rows,
            }
          : {}),
      };
  } else if (command.type === 'task.study') {
    personal(scope);
    entityId = command.taskId;
    const row = await load<StudyTaskRow>(
      tx,
      owner,
      scope,
      'tasks',
      entityId,
      command.expectedVersion,
    );
    active(row);
    projectId = row.project_id;
    if (projectId) await project(tx, owner, scope, projectId);
    if (row.study_program_id)
      fail(
        'DEPENDENCY_CONFLICT',
        'Esta prática pertence a um programa. Preserve o vínculo ou revise o programa.',
      );
    before = { id: row.id, version: row.version, subjectId: row.study_subject_id };
    if (command.subjectId) {
      active(await load<SubjectRow>(tx, owner, scope, 'study_subjects', command.subjectId));
      if (projectId)
        linkedSubject = await linkSubject(tx, owner, scope, command.subjectId, projectId, now);
    }
    await tx.query(
      'UPDATE tasks SET study_subject_id=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, entityId, command.subjectId, now],
    );
    after = { id: entityId, version: row.version + 1, subjectId: command.subjectId };
    eventType = 'task.study_linked';
  } else {
    personal(scope);
    const c = command as Extract<PreparationResourceCommand, { type: `studyProgram.${string}` }>;
    entityId = c.type === 'studyProgram.create' ? randomUUID() : c.programId;
    const row =
      c.type === 'studyProgram.create'
        ? null
        : await load<ProgramRow>(tx, owner, scope, 'study_programs', entityId, c.expectedVersion);
    before = row ? { ...program(row) } : null;
    projectId = row?.project_id ?? null;
    let occurrence: { taskId: string; after: Record<string, unknown> } | null = null;
    if (c.type === 'studyProgram.create' || c.type === 'studyProgram.update') {
      if (row) active(row);
      const input = parseStudyProgramInput(
        Object.fromEntries(
          [
            'title',
            'subjectId',
            'projectId',
            'stageId',
            'goal',
            'startDate',
            'endDate',
            'weekdays',
            'minutes',
            'time',
            ...programOptionalFields,
          ]
            .filter((key) => c[key as keyof typeof c] !== undefined)
            .map((key) => [key, c[key as keyof typeof c]]),
        ),
      );
      if (input.projectId) await project(tx, owner, scope, input.projectId);
      active(await load<SubjectRow>(tx, owner, scope, 'study_subjects', input.subjectId));
      await stage(tx, owner, scope, input.projectId, input.stageId);
      projectId = input.projectId;
      if (
        row &&
        (row.subject_id !== input.subjectId ||
          row.project_id !== input.projectId ||
          row.stage_id !== input.stageId)
      )
        fail(
          'DEPENDENCY_CONFLICT',
          'Matéria, projeto e etapa identificam este programa. Crie outro programa para mudar esses vínculos.',
        );
      if (input.projectId)
        linkedSubject = await linkSubject(tx, owner, scope, input.subjectId, input.projectId, now);
      const latest = (
        await tx.query<{ day: string | null }>(
          "SELECT to_char(max(study_occurrence_date),'YYYY-MM-DD') AS day FROM tasks WHERE owner_id=$1 AND scope=$2 AND study_program_id=$3",
          [owner, scope, entityId],
        )
      ).rows[0]?.day;
      const minimum = latest ? dayAfter(latest) : profileDay(new Date(now));
      const merged = {
        intervalDays: input.intervalDays !== undefined ? input.intervalDays : (row?.interval_days ?? null),
        weeklyMinutes: input.weeklyMinutes !== undefined ? input.weeklyMinutes : (row?.weekly_minutes ?? null),
        sessionsPerWeek: input.sessionsPerWeek !== undefined ? input.sessionsPerWeek : (row?.sessions_per_week ?? null),
        pauses: input.pauses ?? row?.pauses ?? [],
        skipDates: input.skipDates ?? row?.skip_dates ?? [],
        overduePolicy: input.overduePolicy ?? row?.overdue_policy ?? 'skip',
      };
      const next = minimum ? nextStudyDate({ ...input, ...merged }, minimum) : null;
      if (c.type === 'studyProgram.create')
        await tx.query(
          `INSERT INTO study_programs(id,owner_id,scope,subject_id,project_id,stage_id,title,goal,start_date,end_date,weekdays,minutes,time,next_date,source,created_at,updated_at,interval_days,weekly_minutes,sessions_per_week,pauses,skip_dates,overdue_policy) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16,$17,$18,$19,$20::jsonb,$21::jsonb,$22)`,
          [
            entityId,
            owner,
            scope,
            input.subjectId,
            input.projectId,
            input.stageId,
            input.title,
            input.goal,
            input.startDate,
            input.endDate,
            input.weekdays,
            input.minutes,
            input.time,
            next,
            source,
            now,
            merged.intervalDays,
            merged.weeklyMinutes,
            merged.sessionsPerWeek,
            JSON.stringify(merged.pauses),
            JSON.stringify(merged.skipDates),
            merged.overduePolicy,
          ],
        );
      else
        await tx.query(
          'UPDATE study_programs SET title=$4,goal=$5,start_date=$6,end_date=$7,weekdays=$8,minutes=$9,time=$10,next_date=$11,version=version+1,updated_at=$12,interval_days=$13,weekly_minutes=$14,sessions_per_week=$15,pauses=$16::jsonb,skip_dates=$17::jsonb,overdue_policy=$18 WHERE owner_id=$1 AND scope=$2 AND id=$3',
          [
            owner,
            scope,
            entityId,
            input.title,
            input.goal,
            input.startDate,
            input.endDate,
            input.weekdays,
            input.minutes,
            input.time,
            next,
            now,
            merged.intervalDays,
            merged.weeklyMinutes,
            merged.sessionsPerWeek,
            JSON.stringify(merged.pauses),
            JSON.stringify(merged.skipDates),
            merged.overduePolicy,
          ],
        );
      if (c.type === 'studyProgram.create' && input.stageId)
        await tx.query(
          'UPDATE project_stages SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
          [owner, scope, input.stageId, now],
        );
      occurrence = await createProgramOccurrence(tx, owner, entityId, new Date(now));
    } else {
      const open = (
        await tx.query(
          "SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND study_program_id=$3 AND status NOT IN ('completed','cancelled') AND archived_at IS NULL AND deleted_at IS NULL",
          [owner, scope, entityId],
        )
      ).rows.length;
      if (
        (c.type === 'studyProgram.delete' ||
          (c.type === 'studyProgram.state' && c.status === 'completed')) &&
        open
      )
        fail(
          'DEPENDENCY_CONFLICT',
          'Trate a prática aberta antes de encerrar ou excluir o programa.',
        );
      if (
        c.type === 'studyProgram.delete' &&
        (
          await tx.query(
            'SELECT 1 FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND program_id=$3',
            [owner, scope, entityId],
          )
        ).rows.length
      )
        fail('DEPENDENCY_CONFLICT', 'Desvincule as referências antes de excluir.');
      if (c.type === 'studyProgram.state') {
        active(row!);
        if (c.status === 'active') {
          if (row!.project_id) await project(tx, owner, scope, row!.project_id);
          active(await load<SubjectRow>(tx, owner, scope, 'study_subjects', row!.subject_id));
        }
        await tx.query(
          'UPDATE study_programs SET status=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3',
          [owner, scope, entityId, c.status, now],
        );
        if (c.status === 'active')
          occurrence = await createProgramOccurrence(tx, owner, entityId, new Date(now));
      } else {
        await tx.query(
          `UPDATE study_programs SET ${c.type === 'studyProgram.delete' ? 'deleted_at=$4' : c.type === 'studyProgram.archive' ? "archived_at=$4,status=CASE WHEN status='completed' THEN status ELSE 'paused' END" : 'archived_at=NULL'},version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3`,
          [owner, scope, entityId, now],
        );
        if (c.type === 'studyProgram.delete' && row?.stage_id)
          await tx.query(
            'UPDATE project_stages SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
            [owner, scope, row.stage_id, now],
          );
      }
    }
    const events = {
      create: 'studyProgram.created',
      update: 'studyProgram.updated',
      state: 'studyProgram.state_changed',
      archive: 'studyProgram.archived',
      restore: 'studyProgram.restored',
      delete: 'studyProgram.deleted',
    } as const;
    eventType = events[c.type.slice('studyProgram.'.length) as keyof typeof events];
    if (c.type !== 'studyProgram.delete')
      after = {
        ...program(await load<ProgramRow>(tx, owner, scope, 'study_programs', entityId)),
        ...(occurrence ? { createdTask: occurrence.after } : {}),
      };
  }
  if (linkedSubject) {
    before = { ...before, linkedSubject: linkedSubject.before };
    after = { ...after, linkedSubject: linkedSubject.after };
  }
  void revision;
  return { entityId, projectId, eventType, before, after };
}

/** Derived presentation state: observing a blocked program never mutates its rule. */
async function studyGenerationIssue(
  tx: Queryable,
  owner: string,
  row: ProgramRow,
  today: string,
): Promise<string | null> {
  if (row.archived_at || row.status !== 'active') return null;
  const p = row.project_id
    ? (
        await tx.query<{
          lifecycle: string;
          archived_at: Stamp;
          deleted_at: Stamp;
          target_precision: 'none' | 'day' | 'month' | 'year';
          target_value: string | null;
        }>(
          'SELECT lifecycle,archived_at,deleted_at,target_precision,target_value FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3',
          [owner, row.scope, row.project_id],
        )
      ).rows[0]
    : null;
  const s = (
    await tx.query<{ archived_at: Stamp; deleted_at: Stamp }>(
      'SELECT archived_at,deleted_at FROM study_subjects WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, row.scope, row.subject_id],
    )
  ).rows[0];
  if (
    row.project_id &&
    (!p || p.archived_at || p.deleted_at || p.lifecycle === 'paused' || p.lifecycle === 'abandoned' || p.lifecycle === 'completed')
  )
    return 'Geração suspensa pelo estado do projeto.';
  if (!s || s.archived_at || s.deleted_at) return 'Geração suspensa pela matéria indisponível.';
  if (row.active_task_id && row.time) {
    const task = (
      await tx.query<{ planned_time: string | null }>(
        'SELECT planned_time FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, row.scope, row.active_task_id],
      )
    ).rows[0];
    if (task && task.planned_time !== row.time)
      return 'A prática está criada, mas seu horário precisa de revisão. Nenhuma faixa alternativa foi reservada.';
  }
  if (row.active_task_id) return null;
  const next = civil(row.next_date),
    date = next ? nextStudyDate(program(row), next > today ? next : today) : null;
  if (!date) return 'Não há próxima prática no período. Revise as datas do programa.';
  const boundary = p ? projectTargetBoundary(p.target_precision, p.target_value) : null;
  if (boundary && date > boundary)
    return 'A próxima prática ultrapassa a meta do projeto. Revise a meta ou o programa.';
  return null;
}

/** The same guard is used after task movement, stage changes and task-plan changes. */
export async function assertTaskStudyRelations(
  tx: Queryable,
  owner: string,
  scope: Scope,
  taskId: string,
): Promise<void> {
  const row = await load<StudyTaskRow>(tx, owner, scope, 'tasks', taskId);
  if (!row.study_subject_id && !row.study_program_id) return;
  personal(scope);
  const s = await load<SubjectRow>(tx, owner, scope, 'study_subjects', row.study_subject_id!);
  if (!row.archived_at && !['completed', 'cancelled'].includes(row.status)) active(s);
  if (row.project_id) {
    const linked = (
      await tx.query(
        'SELECT 1 FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND subject_id=$3 AND project_id=$4',
        [owner, scope, row.study_subject_id, row.project_id],
      )
    ).rows.length;
    if (!linked)
      fail('DEPENDENCY_CONFLICT', 'Vincule a matéria ao projeto antes de mover esta prática.');
  }
  if (row.study_program_id) {
    const p = (
      await tx.query<ProgramRow>(
        'SELECT * FROM study_programs WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, scope, row.study_program_id],
      )
    ).rows[0];
    if (
      !p ||
      p.project_id !== row.project_id ||
      p.subject_id !== row.study_subject_id ||
      p.stage_id !== row.stage_id
    )
      fail(
        'DEPENDENCY_CONFLICT',
        'A prática conserva matéria, projeto e etapa do programa. Para outro conjunto de vínculos, crie um novo programa.',
      );
  }
}
export async function assertStudyTaskReopen(
  tx: Queryable,
  owner: string,
  scope: Scope,
  taskId: string,
): Promise<void> {
  const row = await load<StudyTaskRow>(tx, owner, scope, 'tasks', taskId);
  if (!row.study_subject_id) return;
  active(await load<SubjectRow>(tx, owner, scope, 'study_subjects', row.study_subject_id));
  if (!row.study_program_id) return;
  const p = await load<ProgramRow>(tx, owner, scope, 'study_programs', row.study_program_id);
  active(p);
  const other = (
    await tx.query(
      "SELECT id FROM tasks WHERE owner_id=$1 AND scope=$2 AND study_program_id=$3 AND id<>$4 AND status NOT IN ('completed','cancelled') AND archived_at IS NULL AND deleted_at IS NULL LIMIT 1",
      [owner, scope, p.id, taskId],
    )
  ).rows.length;
  if (p.status === 'completed' || row.study_occurrence !== p.generation || other)
    fail(
      'DEPENDENCY_CONFLICT',
      'Esta prática já tem ocorrência posterior ou programa encerrado. Preserve o histórico e revise o programa.',
    );
}
/** Completion records only a future schedule; it never creates study time or completes the program. */
export async function settleStudyTask(
  tx: Transaction,
  owner: string,
  scope: Scope,
  taskId: string,
  previous: TaskStatus,
  now: Date,
): Promise<void> {
  const row = await load<StudyTaskRow>(tx, owner, scope, 'tasks', taskId);
  if (!row.study_program_id || row.status !== 'completed' || previous === 'completed') return;
  const p = await load<ProgramRow>(tx, owner, scope, 'study_programs', row.study_program_id);
  const today = profileDay(now),
    original = civil(row.study_occurrence_date)!,
    minimum = dayAfter(today > original ? today : original);
  const next = minimum ? nextStudyDate(program(p), minimum) : null;
  await tx.query(
    'UPDATE study_programs SET next_date=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3',
    [owner, scope, p.id, next, now.toISOString()],
  );
}
/** Cancelling, archiving or deleting a practice pauses its rule; restoring the task never resumes it. */
export async function pauseStudyTask(
  tx: Transaction,
  owner: string,
  scope: Scope,
  taskId: string,
  now: string,
): Promise<void> {
  await tx.query(
    `UPDATE study_programs p SET status=CASE WHEN p.status='completed' THEN p.status ELSE 'paused' END,version=p.version+1,updated_at=$4 FROM tasks t WHERE t.owner_id=$1 AND t.scope=$2 AND t.id=$3 AND p.id=t.study_program_id AND p.owner_id=t.owner_id AND p.scope=t.scope AND p.deleted_at IS NULL`,
    [owner, scope, taskId, now],
  );
}
/** Stage deletion may transfer programs together with their tasks; it cannot leave a deleted stage referenced. */
export async function transferStudyStage(
  tx: Transaction,
  owner: string,
  scope: Scope,
  stageId: string,
  destination: string | null,
  now: string,
): Promise<
  Array<{
    id: string;
    before: { version: number; stageId: string | null };
    after: { version: number; stageId: string | null };
  }>
> {
  const programs = (
    await tx.query<ProgramRow>(
      'SELECT * FROM study_programs WHERE owner_id=$1 AND scope=$2 AND stage_id=$3',
      [owner, scope, stageId],
    )
  ).rows;
  for (const p of programs) await stage(tx, owner, scope, p.project_id, destination);
  const changed = await tx.query<{ id: string; version: number; stage_id: string | null }>(
    'UPDATE study_programs SET stage_id=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND stage_id=$3 RETURNING id,version,stage_id',
    [owner, scope, stageId, destination, now],
  );
  if (programs.length && destination)
    await tx.query(
      'UPDATE project_stages SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, destination, now],
    );
  return changed.rows.map((row) => ({
    id: row.id,
    before: { version: programs.find((before) => before.id === row.id)!.version, stageId },
    after: { version: row.version, stageId: row.stage_id },
  }));
}
/** Called before soft deletion of project/task/milestone. Shared sources/subjects are never cascaded. */
export async function assertPreparationTargetDeletion(
  tx: Queryable,
  owner: string,
  scope: Scope,
  kind: 'project' | 'task' | 'milestone',
  id: string,
): Promise<void> {
  const column = targets[kind].column;
  if (
    (
      await tx.query(
        `SELECT 1 FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND ${column}=$3 LIMIT 1`,
        [owner, scope, id],
      )
    ).rows.length
  )
    fail(
      'DEPENDENCY_CONFLICT',
      'Remova os vínculos de referência antes de excluir. A fonte será preservada.',
    );
  if (
    kind === 'project' &&
    (
      await tx.query(
        'SELECT 1 FROM study_subject_projects WHERE owner_id=$1 AND scope=$2 AND project_id=$3 LIMIT 1',
        [owner, scope, id],
      )
    ).rows.length
  )
    fail(
      'DEPENDENCY_CONFLICT',
      'O projeto possui vínculos com Estudos. Desvincule os registros ou arquive o projeto.',
    );
}
/** Local scheduler; caller serializes the workspace. A generated occurrence owns one receipt/event/revision. */
export async function reconcileStudyPrograms(
  tx: Transaction,
  owner: string,
  scope: Scope,
  now: Date,
): Promise<number> {
  // Calendário único: sem política salva, nenhum dia é descanso; a geração segue a política do dono.
  if (scope !== 'pessoal' || isRestDay(await studyPolicy(tx, owner), profileDay(now))) return 0;
  await tx.query(
    'SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2 FOR UPDATE',
    [owner, scope],
  );
  let count = 0;
  let cursorDate: string | null = null,
    cursorId: string | null = null;
  while (count < 50) {
    const rows: ProgramRow[] = (
      await tx.query<ProgramRow>(
        `SELECT p.* FROM study_programs p WHERE p.owner_id=$1 AND p.scope=$2 AND p.status='active' AND p.archived_at IS NULL AND p.deleted_at IS NULL AND p.next_date IS NOT NULL AND ($3::date IS NULL OR (p.next_date,p.id)>($3::date,$4::uuid)) AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.owner_id=p.owner_id AND t.scope=p.scope AND t.study_program_id=p.id AND t.status NOT IN ('completed','cancelled') AND t.archived_at IS NULL AND t.deleted_at IS NULL AND t.study_occurrence_date>=$5::date) ORDER BY p.next_date,p.id LIMIT 50 FOR UPDATE`,
        [owner, scope, cursorDate, cursorId, profileDay(now)],
      )
    ).rows;
    if (!rows.length) break;
    for (const row of rows) {
      cursorDate = civil(row.next_date);
      cursorId = row.id;
      const result = await createProgramOccurrence(tx, owner, row.id, now);
      if (!result) continue;
      count++;
      const operation = randomUUID(),
        stamp = now.toISOString();
      const revision = (
        await tx.query<{ revision: number }>(
          'UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope=$2 RETURNING revision',
          [owner, scope],
        )
      ).rows[0].revision;
      const hash = createHash('sha256')
        .update(
          JSON.stringify({
            programId: row.id,
            generation: row.generation + 1,
            taskId: result.taskId,
          }),
        )
        .digest('hex');
      await tx.query(
        `INSERT INTO command_receipts(owner_id,scope,operation_id,request_hash,command_type,entity_id,revision,created_at,source,actor_id) VALUES($1,$2,$3,$4,'task.create',$5,$6,$7,$8,'automation:study-program')`,
        [owner, scope, operation, hash, result.taskId, revision, stamp, row.source],
      );
      await tx.query(
        `INSERT INTO domain_events(id,owner_id,scope,operation_id,event_type,entity_id,project_id,revision,occurred_at,source,actor_id) VALUES($1,$2,$3,$4,'task.created',$5,$6,$7,$8,$9,'automation:study-program')`,
        [
          randomUUID(),
          owner,
          scope,
          operation,
          result.taskId,
          row.project_id,
          revision,
          stamp,
          row.source,
        ],
      );
      await tx.query(
        `INSERT INTO mutation_audit(owner_id,operation_id,target_type,before_state,after_state) VALUES($1,$2,'task',$3,$4)`,
        [
          owner,
          operation,
          JSON.stringify({ program: program(row) }),
          JSON.stringify({
            task: result.after,
            program: program(await load<ProgramRow>(tx, owner, scope, 'study_programs', row.id)),
          }),
        ],
      );
      if (count === 50) break;
    }
    if (rows.length < 50) break;
  }
  return count;
}
