import { randomUUID } from 'node:crypto';
import { textSimilarity } from './study-card-edit';
import type { Transaction } from '@electric-sql/pglite';
import type { OperationSource, Task } from '@imperador/contracts';
import type {
  CurriculumActivity,
  CurriculumActivityInput,
  StudiesCommand,
  StudyBlock,
  StudyContentRequest,
  StudyCurriculum,
  StudyPreview,
  StudyReplanRequest,
  StudyReport,
  StudiesEvent,
  StudyReplanBatch,
} from '@imperador/contracts/src/studies';
import type { StudyPreviewRequest } from '@imperador/domain/src/studies';
import { isRestDay, restCalendar } from '@imperador/domain';
import { assertTaskSchedule } from '@imperador/domain/src/task-depth';
import { projectTargetBoundary } from '@imperador/domain/src/project-depth';
import { readTasks, type Queryable } from './read-model';
import type { SubCommandRunner } from './task-subcommand';
import { studyPolicy, studyToday } from './study-calendar';
import { assertReviewRevision } from './review-revision';
import {
  assertStudyProjectSubject,
  assertStudyReferences,
  civil,
  failStudy,
  stamp,
  studyActive,
  studyEntity,
  studyHash,
  studyInsert,
  studyLoad,
  studyParent,
  studyRevision,
  studySave,
  type StudyRow,
  type StudiesExecutionResult,
} from './studies-storage';

export async function curriculumRows(tx: Queryable, owner: string, id: string) {
  return (
    await tx.query<StudyRow>(
      "SELECT * FROM study_activities WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2 AND deleted_at IS NULL AND archived_at IS NULL ORDER BY position,id",
      [owner, id],
    )
  ).rows;
}
async function blocks(tx: Queryable, owner: string, id: string) {
  return (
    await tx.query<StudyRow>(
      "SELECT * FROM study_blocks WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2 AND status='planned' AND deleted_at IS NULL ORDER BY date,id",
      [owner, id],
    )
  ).rows;
}
async function editableCurriculum(tx: Queryable, owner: string, id: string, version?: number) {
  const row = await studyLoad(tx, owner, 'study_curricula', id, version);
  studyActive(row);
  await assertStudyProjectSubject(tx, owner, row.subject_id!, row.project_id ?? null);
  return row;
}
async function noActiveSession(tx: Queryable, owner: string, curriculumId: string) {
  const found = (
    await tx.query(
      "SELECT 1 FROM study_sessions WHERE owner_id=$1 AND scope='pessoal' AND data->>'curriculumId'=$2 AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL LIMIT 1",
      [owner, curriculumId],
    )
  ).rows;
  if (found.length)
    failStudy('INVALID_STATE', 'Resolva a sessão deste conteúdo antes de mudar sua programação.');
}
const minute = (value: string) => {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
};
export async function assertStudySlotAvailable(
  tx: Queryable,
  owner: string,
  date: string,
  time: string | null,
  minutes: number | null,
  exceptCurriculum?: string,
  planned: StudyBlock[] = [],
  exceptTaskIds: string[] = [],
) {
  if (isRestDay(await studyPolicy(tx, owner), date))
    failStudy(
      'VALIDATION_ERROR',
      'A programação de estudos respeita o descanso configurado na política.',
    );
  if (!time || minutes === null) return;
  const start = minute(time),
    end = start + minutes;
  const tasks = (
    await tx.query<{ id: string }>(
      `SELECT id FROM tasks WHERE owner_id=$1 AND scope='pessoal' AND planned_date=$2 AND planned_time IS NOT NULL AND estimate_minutes IS NOT NULL AND deleted_at IS NULL AND archived_at IS NULL AND status NOT IN ('completed','cancelled') AND NOT(id=ANY($5::uuid[])) AND (split_part(planned_time,':',1)::integer*60+split_part(planned_time,':',2)::integer)<$3 AND $4<(split_part(planned_time,':',1)::integer*60+split_part(planned_time,':',2)::integer+estimate_minutes) LIMIT 1`,
      [owner, date, end, start, exceptTaskIds],
    )
  ).rows;
  if (tasks.length)
    failStudy('DEPENDENCY_CONFLICT', 'Este horário coincide com uma tarefa programada.');
  const occupied = (
    await tx.query<StudyRow>(
      `SELECT b.* FROM study_blocks b JOIN study_curricula c ON c.owner_id=b.owner_id AND c.scope=b.scope AND c.id=b.curriculum_id JOIN study_subjects s ON s.owner_id=c.owner_id AND s.scope=c.scope AND s.id=c.subject_id LEFT JOIN projects p ON p.owner_id=c.owner_id AND p.scope=c.scope AND p.id=c.project_id WHERE b.owner_id=$1 AND b.scope='pessoal' AND b.date=$2 AND b.status='planned' AND b.deleted_at IS NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL AND s.deleted_at IS NULL AND s.archived_at IS NULL AND (p.id IS NULL OR (p.deleted_at IS NULL AND p.archived_at IS NULL AND p.lifecycle NOT IN ('paused','abandoned','completed'))) AND ($3::uuid IS NULL OR b.curriculum_id<>$3::uuid)`,
      [owner, date, exceptCurriculum ?? null],
    )
  ).rows.map((row) => studyEntity<StudyBlock>(row));
  if (
    [...occupied, ...planned.filter((x) => x.date === date)].some(
      (b) =>
        b.time &&
        (b.remainingMinutes ?? b.reservedMinutes) !== null &&
        minute(b.time) < end &&
        start < minute(b.time) + (b.remainingMinutes ?? b.reservedMinutes ?? 0),
    )
  )
    failStudy('DEPENDENCY_CONFLICT', 'Este horário coincide com outro bloco de estudo.');
  const programs = (
    await tx.query<{ id: string; time: string; minutes: number; target_precision:'none'|'day'|'month'|'year'|null; target_value:string|null }>(
      `SELECT p.id,p.time,p.minutes,j.target_precision,j.target_value FROM study_programs p LEFT JOIN projects j ON j.owner_id=p.owner_id AND j.scope=p.scope AND j.id=p.project_id JOIN study_subjects s ON s.owner_id=p.owner_id AND s.scope=p.scope AND s.id=p.subject_id WHERE p.owner_id=$1 AND p.scope='pessoal' AND p.status='active' AND p.archived_at IS NULL AND p.deleted_at IS NULL AND s.archived_at IS NULL AND s.deleted_at IS NULL AND (j.id IS NULL OR (j.archived_at IS NULL AND j.deleted_at IS NULL AND j.lifecycle NOT IN ('paused','abandoned','completed'))) AND p.start_date<=$2 AND (p.end_date IS NULL OR p.end_date>=$2) AND extract(dow from $2::date)::integer=ANY(p.weekdays) AND p.time IS NOT NULL`,
      [owner, date],
    )
  ).rows;
  if (programs.some((p) => {
    const boundary=p.target_precision?projectTargetBoundary(p.target_precision,p.target_value):null;
    return (!boundary||date<=boundary)&&minute(p.time)<end&&start<minute(p.time)+p.minutes;
  }))
    failStudy('DEPENDENCY_CONFLICT', 'Este horário está reservado por um programa de estudo.');
}
async function projectBoundary(
  tx: Queryable,
  owner: string,
  projectId: string | null,
  date: string,
) {
  if (!projectId) return;
  const row = await studyParent(tx, owner, 'projects', projectId);
  const target = projectTargetBoundary(
    row!.target_precision as 'none' | 'day' | 'month' | 'year',
    row!.target_value as string | null,
  );
  if (target && date > target)
    failStudy(
      'DEPENDENCY_CONFLICT',
      'O bloco ultrapassa a meta temporal do projeto. Revise a meta antes de programar.',
    );
}
function activityData(
  input: CurriculumActivityInput,
  curriculumId: string,
  position: number,
  sourceHash: string | null,
) {
  return {
    curriculumId,
    position,
    title: input.title,
    kind: input.kind,
    pages: input.pages,
    referenceIds: input.referenceIds,
    originalDate: input.originalDate,
    ...(input.level !== undefined ? { level: input.level } : {}),
    ...(input.estimateMinutes != null ? { estimateMinutes: input.estimateMinutes } : {}),
    ...(input.dependsOn?.length ? { dependsOn: input.dependsOn } : {}),
    ...(input.notes ? { notes: input.notes } : {}),
    sourceHash,
    status: 'unknown',
    completedPart: '',
    pendingPart: '',
    reportId: null,
    performedOn: null,
    planned: false,
  };
}
async function syncReferences(tx: Transaction, owner: string, id: string, referenceIds: string[]) {
  await tx.query(
    "DELETE FROM study_activity_references WHERE owner_id=$1 AND scope='pessoal' AND activity_id=$2",
    [owner, id],
  );
  for (const ref of referenceIds)
    await tx.query(
      "INSERT INTO study_activity_references(owner_id,scope,activity_id,reference_id) VALUES($1,'pessoal',$2,$3)",
      [owner, id, ref],
    );
}
export async function createCurriculum(
  tx: Transaction,
  owner: string,
  c: Extract<StudiesCommand, { type: 'studyCurriculum.create' }>,
  now: Date,
): Promise<StudiesExecutionResult> {
  await assertStudyProjectSubject(tx, owner, c.subjectId, c.projectId);
  await assertStudyReferences(tx, owner, [
    ...(c.referenceId ? [c.referenceId] : []),
    ...c.activities.flatMap((a) => a.referenceIds),
  ]);
  if (c.activities.some((a) => a.id !== undefined || a.afterId !== undefined))
    failStudy('VALIDATION_ERROR', 'As identidades iniciais são atribuídas pelo servidor.');
  const data = {
    subjectId: c.subjectId,
    projectId: c.projectId,
    referenceId: c.referenceId,
    title: c.title,
    sourceHash: c.sourceHash,
    contentRevision: 1,
  };
  const row = await studyInsert(
    tx,
    owner,
    'study_curricula',
    data,
    { subject_id: c.subjectId, project_id: c.projectId, reference_id: c.referenceId },
    now,
  );
  const activities: unknown[] = [];
  for (const [position, input] of c.activities.entries()) {
    const item = await studyInsert(
      tx,
      owner,
      'study_activities',
      activityData(input, row.id, position, c.sourceHash),
      { curriculum_id: row.id, position, status: 'unknown' },
      now,
    );
    await syncReferences(tx, owner, item.id, input.referenceIds);
    activities.push(studyEntity(item));
  }
  return {
    entityId: row.id,
    projectId: c.projectId,
    eventType: 'studyCurriculum.created',
    before: null,
    after: { ...studyEntity<StudyCurriculum>(row), activities },
  };
}
/**
 * Cronograma na matéria (EST-28): agenda uma atividade e gera a tarefa vinculada, sem exigir projeto/programa/currículo.
 * A matéria ganha um currículo interno transparente ("Cronograma", marcado com data->>'schedule'='true').
 */
export async function scheduleStudyActivity(
  tx: Transaction,
  owner: string,
  c: Extract<StudiesCommand, { type: 'studyActivity.schedule' }>,
  now: Date,
): Promise<StudiesExecutionResult> {
  await studyParent(tx, owner, 'study_subjects', c.subjectId);
  const existing = c.activityId ? await studyLoad(tx, owner, 'study_activities', c.activityId) : null;
  if (existing) {
    studyActive(existing);
    if (existing.status === 'done') failStudy('INVALID_STATE', 'Retifique a atividade concluída antes de reagendar.');
  }
  let curriculum = existing ? await editableCurriculum(tx, owner, existing.curriculum_id!) : (
    await tx.query<StudyRow>(
      "SELECT * FROM study_curricula WHERE owner_id=$1 AND scope='pessoal' AND subject_id=$2 AND data->>'schedule'='true' AND deleted_at IS NULL AND archived_at IS NULL LIMIT 1",
      [owner, c.subjectId],
    )
  ).rows[0];
  if (curriculum && curriculum.subject_id !== c.subjectId)
    failStudy('DEPENDENCY_CONFLICT', 'A atividade pertence a outra matéria.');
  if (!curriculum) {
    curriculum = await studyInsert(
      tx,
      owner,
      'study_curricula',
      { subjectId: c.subjectId, projectId: null, referenceId: null, title: 'Cronograma', sourceHash: null, contentRevision: 1, schedule: true },
      { subject_id: c.subjectId, project_id: null, reference_id: null },
      now,
    );
  }
  let activityId = c.activityId;
  if (!activityId) {
    const position = Number(
      (
        await tx.query<{ p: number }>(
          "SELECT coalesce(max(position),0)+1 AS p FROM study_activities WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2",
          [owner, curriculum.id],
        )
      ).rows[0].p,
    );
    const item = await studyInsert(
      tx,
      owner,
      'study_activities',
      activityData(
        { title: c.title, kind: c.kind, pages: [], referenceIds: [], originalDate: c.date, estimateMinutes: c.minutes, notes: c.notes },
        curriculum.id,
        position,
        null,
      ),
      { curriculum_id: curriculum.id, position, status: 'unknown' },
      now,
    );
    activityId = item.id;
  } else {
    const linked = (await tx.query<StudyRow>(
      "SELECT b.* FROM study_blocks b JOIN study_block_activities a ON a.block_id=b.id AND a.owner_id=b.owner_id WHERE b.owner_id=$1 AND a.activity_id=$2 AND b.deleted_at IS NULL AND b.status='planned' ORDER BY b.created_at,b.id",
      [owner, activityId],
    )).rows;
    if (linked.length) {
      const block = studyEntity<StudyBlock>(linked[0]);
      if (linked.length === 1 && block.date === c.date && block.time === c.time && block.plannedMinutes === c.minutes)
        return { entityId: activityId!, projectId: curriculum.project_id ?? null, eventType: 'studyActivity.scheduled', before: { activityId, blockId: block.id, taskId: block.taskId }, after: { activityId, blockId: block.id, taskId: block.taskId } };
      failStudy('DEPENDENCY_CONFLICT', 'A atividade já está planejada. Reagende a tarefa ou o bloco existente.');
    }
  }
  await projectBoundary(tx, owner, curriculum.project_id ?? null, c.date);
  await noActiveSession(tx, owner, curriculum.id);
  await assertStudySlotAvailable(tx, owner, c.date, c.time, c.minutes);
  const taskId = randomUUID();
  await tx.query(
    `INSERT INTO tasks(id,owner_id,scope,project_id,stage_id,title,due_date,due_kind,planned_date,planned_time,estimate_minutes,planning_flexible,study_subject_id,study_program_id,created_at,updated_at,position) VALUES($1,$2,'pessoal',$10,NULL,$3,NULL,'target',$4,$5,$6,$7,$8,NULL,$9,$9,(SELECT count(*) FROM tasks WHERE owner_id=$2 AND scope='pessoal' AND deleted_at IS NULL))`,
    [taskId, owner, existing?.data.title ?? c.title, c.date, c.time, c.minutes, !c.time, c.subjectId, now.toISOString(), curriculum.project_id ?? null],
  );
  const block = await studyInsert(
    tx,
    owner,
    'study_blocks',
    { curriculumId: curriculum.id, subjectId: c.subjectId, taskId, status: 'planned', activityIds: [activityId], date: c.date, time: c.time, plannedMinutes: c.minutes, reservedMinutes: c.minutes, remainingMinutes: c.minutes },
    { curriculum_id: curriculum.id, subject_id: c.subjectId, task_id: taskId, date: c.date, status: 'planned' },
    now,
  );
  await tx.query(
    "INSERT INTO study_block_activities(owner_id,scope,curriculum_id,block_id,activity_id) VALUES($1,'pessoal',$2,$3,$4)",
    [owner, curriculum.id, block.id, activityId],
  );
  return {
    entityId: activityId,
    projectId: curriculum.project_id ?? null,
    eventType: 'studyActivity.scheduled',
    before: null,
    after: { curriculumId: curriculum.id, activityId, blockId: block.id, taskId },
  };
}

/**
 * Atividades com progresso, relato, sessão, revisão ou avaliação agregada: nunca são alteradas ou removidas
 * por mudança de conteúdo. Devolve o motivo legível de cada proteção.
 */
export async function protectedStudyActivities(
  tx: Queryable,
  owner: string,
  curriculumId: string,
  activities: StudyRow[],
): Promise<Map<string, string>> {
  const reasons = new Map<string, string>();
  for (const a of activities) {
    if (a.status === 'done') reasons.set(a.id, 'Atividade concluída.');
    else if (a.data.reportId !== null) reasons.set(a.id, 'Tem relato de realização.');
  }
  const evidence = (
    await tx.query<{ data: Record<string, unknown> }>(
      "SELECT data FROM study_sessions WHERE owner_id=$1 AND scope='pessoal' AND data->>'curriculumId'=$2 AND status<>'discarded' AND (data->>'effectiveSeconds')::integer>0",
      [owner, curriculumId],
    )
  ).rows;
  for (const row of evidence)
    for (const id of (row.data.activityIds as string[]) ?? [])
      if (!reasons.has(id)) reasons.set(id, 'Tem sessão de estudo registrada.');
  const ids = activities.map((a) => a.id);
  if (ids.length) {
    const reviewed = (
      await tx.query<{ id: string }>(
        "SELECT DISTINCT data->>'activityId' id FROM study_reviews WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND data ? 'activityId' AND data->>'activityId'=ANY($2::text[])",
        [owner, ids],
      )
    ).rows;
    for (const row of reviewed)
      if (!reasons.has(row.id)) reasons.set(row.id, 'Tem revisão espaçada vinculada.');
  }
  const aggregate =
    (
      await tx.query(
        "SELECT 1 FROM study_evaluations WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2 AND deleted_at IS NULL LIMIT 1",
        [owner, curriculumId],
      )
    ).rows.length > 0;
  if (aggregate)
    for (const a of activities)
      if (!reasons.has(a.id)) reasons.set(a.id, 'O currículo tem avaliação registrada.');
  return reasons;
}
type TaskPlanSnapshot = Pick<Task, 'id' | 'version' | 'plannedDate' | 'plannedTime' | 'planningFlexible' | 'restDayException' | 'estimateMinutes'>;
const taskPlanSnapshot = (task: Task): TaskPlanSnapshot => ({ id: task.id, version: task.version, plannedDate: task.plannedDate, plannedTime: task.plannedTime, planningFlexible: task.planningFlexible, restDayException: task.restDayException, estimateMinutes: task.estimateMinutes });
interface Compiled {
  preview: StudyPreview;
  curriculum: StudyRow;
  before: StudyRow[];
  after: StudyBlock[];
  activities: StudyRow[];
  taskPlans?: Array<{ before: TaskPlanSnapshot; after: TaskPlanSnapshot }>;
  content?: Array<{
    id: string;
    data: Record<string, unknown>;
    old: StudyRow | null;
    removed: boolean;
    archived?: boolean;
  }>;
}
export async function compileStudyPreview(
  tx: Queryable,
  owner: string,
  input: Exclude<StudyPreviewRequest, { kind: 'import' }>,
  now: Date,
  revisionOverride?: number,
): Promise<Compiled> {
  const request = input.request,
    curriculum = await editableCurriculum(tx, owner, request.curriculumId, request.expectedVersion);
  await noActiveSession(tx, owner, curriculum.id);
  const activities = await curriculumRows(tx, owner, curriculum.id),
    before = await blocks(tx, owner, curriculum.id),
    revision = revisionOverride ?? (await studyRevision(tx, owner));
  const preview: StudyPreview = {
    kind: input.kind,
    curriculumId: curriculum.id,
    revision,
    fingerprint: studyHash({ input, revision }),
    changes: [],
    warnings: [],
    newEndDate: null,
  };
  if (input.kind === 'replan') {
    const request = input.request,
      selected = new Set(request.moves.flatMap((m) => m.activityIds)),
      map = new Map(activities.map((a) => [a.id, a]));
    for (const id of selected) {
      const activity = map.get(id);
      if (!activity || activity.status === 'done')
        failStudy('DEPENDENCY_CONFLICT', 'Selecione apenas atividades pendentes deste currículo.');
    }
    const linked = before.map((row) => studyEntity<StudyBlock>(row)).filter((b) => b.taskId && b.activityIds.some((id) => selected.has(id)));
    for (const block of linked) {
      const moves = request.moves.filter((m) => m.activityIds.some((id) => block.activityIds.includes(id)));
      if (moves.length !== 1 || moves[0].activityIds.length !== block.activityIds.length || moves[0].activityIds.some((id) => !block.activityIds.includes(id)))
        failStudy('DEPENDENCY_CONFLICT', 'Replaneje o bloco inteiro para preservar sua tarefa vinculada.');
    }
    const tasks = await readTasks(tx, owner, 'pessoal');
    const linkedTasks = tasks.filter((t) => linked.some((b) => b.taskId === t.id));
    if (linked.some((b) => !linkedTasks.some((t) => t.id === b.taskId && !t.archivedAt && !['completed', 'cancelled'].includes(t.status))))
      failStudy('DEPENDENCY_CONFLICT', 'Restaure ou reabra a tarefa vinculada antes de replanejar o bloco.');
    const movedTaskIds = linkedTasks.map((t) => t.id);
    const taskPlans: NonNullable<Compiled['taskPlans']> = [];
    const after: StudyBlock[] = [];
    for (const block of before) {
      const prior = studyEntity<StudyBlock>(block),
        remaining = prior.activityIds.filter((id) => !selected.has(id));
      if (prior.category === 'fixed' && remaining.length !== prior.activityIds.length)
        failStudy(
          'DEPENDENCY_CONFLICT',
          'Compromisso fixo não é remanejado por replanejamento; altere a categoria do bloco antes.',
        );
      if (!remaining.length) continue;
      after.push({
        ...prior,
        activityIds: remaining,
        ...(remaining.length !== prior.activityIds.length
          ? {
              remainingMinutes: null,
              reservedMinutes: prior.remainingMinutes ?? prior.reservedMinutes,
            }
          : {}),
      });
    }
    for (const [index, move] of request.moves.entries()) {
      if (move.date < (await studyToday(tx, owner, now)))
        failStudy(
          'VALIDATION_ERROR',
          'Replaneje a partir de hoje; datas de realização pertencem ao relato.',
        );
      await projectBoundary(tx, owner, curriculum.project_id ?? null, move.date);
      await assertStudySlotAvailable(
        tx,
        owner,
        move.date,
        move.time,
        move.minutes,
        curriculum.id,
        after,
        movedTaskIds,
      );
      const prior = linked.find((b) => b.activityIds.includes(move.activityIds[0]));
      const next: StudyBlock = {
        ...(prior ?? {}),
        id: prior?.id ?? 'new:' + index,
        scope: 'pessoal',
        version: prior?.version ?? 1,
        archivedAt: null,
        createdAt: prior?.createdAt ?? now.toISOString(),
        updatedAt: prior?.updatedAt ?? now.toISOString(),
        curriculumId: curriculum.id,
        subjectId: curriculum.subject_id!,
        activityIds: move.activityIds,
        date: move.date,
        time: move.time,
        plannedMinutes: move.minutes,
        remainingMinutes: move.minutes,
        reservedMinutes: null,
        taskId: prior?.taskId ?? null,
        status: 'planned',
        ...(move.category ? { category: move.category } : {}),
      };
      after.push(next);
      if (prior?.taskId) {
        const beforeTask = taskPlanSnapshot(linkedTasks.find((t) => t.id === prior.taskId)!);
        const afterTask = { ...beforeTask, plannedDate: move.date, plannedTime: move.time, estimateMinutes: move.minutes };
        if (studyHash(beforeTask) !== studyHash(afterTask)) taskPlans.push({ before: beforeTask, after: afterTask });
      }
    }
    const assigned = new Map(
      after.flatMap((block) => block.activityIds.map((id) => [id, block] as const)),
    );
    let latestDate = '',
      latestTime = '';
    for (const activity of activities) {
      const block = assigned.get(activity.id);
      if (!block) continue;
      if (
        block.date < latestDate ||
        (block.date === latestDate && block.time !== null && latestTime && block.time < latestTime)
      )
        failStudy(
          'DEPENDENCY_CONFLICT',
          'A programação deve preservar a ordem das atividades pendentes.',
        );
      if (block.date !== latestDate) {
        latestDate = block.date;
        latestTime = '';
      }
      if (block.time) latestTime = block.time;
    }
    for (const block of after)
      block.activityIds.sort((a, b) => Number(map.get(a)!.position) - Number(map.get(b)!.position));
    preview.changes = before.map((row) => ({
      id: row.id,
      before: studyEntity(row),
      after: after.find((b) => b.id === row.id) ?? null,
    }));
    preview.changes.push(
      ...after
        .filter((b) => b.id.startsWith('new:'))
        .map((b) => ({ id: b.id, before: null, after: b })),
    );
    if (after.some((b) => b.remainingMinutes === null))
      preview.warnings.push(
        'Estimativas desconhecidas permanecem distintas de zero; reservas anteriores de partes restantes são preservadas.',
      );
    preview.newEndDate =
      after
        .map((b) => b.date)
        .sort()
        .at(-1) ?? null;
    if (taskPlans.length) {
      const finalTasks = tasks.map((t) => ({ ...t, ...taskPlans.find((p) => p.after.id === t.id)?.after }));
      const rest = restCalendar(await studyPolicy(tx, owner));
      for (const plan of taskPlans) assertTaskSchedule(finalTasks.find((t) => t.id === plan.after.id)!, finalTasks, rest);
      preview.warnings.push('As tarefas vinculadas acompanham os blocos; prazos e relatos anteriores são preservados.');
    }
    return { preview, curriculum, before, after, activities, taskPlans };
  }
  const requestContent = input.request,
    map = new Map(activities.map((a) => [a.id, a])),
    remove = new Set(requestContent.removeIds),
    archive = new Set(requestContent.archiveIds ?? []);
  if ([...archive].some((id) => remove.has(id)))
    failStudy('VALIDATION_ERROR', 'Uma atividade não pode ser removida e arquivada juntas.');
  if (requestContent.activities.some((a) => a.id && (remove.has(a.id) || archive.has(a.id))))
    failStudy(
      'VALIDATION_ERROR',
      'Uma atividade não pode ser editada e removida na mesma operação.',
    );
  const result: Array<{
    id: string;
    data: Record<string, unknown>;
    old: StudyRow | null;
    removed: boolean;
    archived?: boolean;
  }> = activities.map((old) => ({ id: old.id, data: { ...old.data }, old, removed: false }));
  const protectedIds = new Set(
    (await protectedStudyActivities(tx, owner, curriculum.id, activities)).keys(),
  );
  await assertStudyReferences(
    tx,
    owner,
    requestContent.activities.flatMap((a) => a.referenceIds),
  );
  for (const id of remove) {
    const old = map.get(id);
    if (!old) failStudy('NOT_FOUND', 'Uma atividade removida não pertence a este currículo.');
    if (protectedIds.has(id))
      failStudy('DEPENDENCY_CONFLICT', 'Atividades com relato ou evidência devem ser preservadas.');
    result.find((item) => item.id === id)!.removed = true;
    preview.changes.push({ id, before: studyEntity(old!), after: null });
  }
  for (const id of archive) {
    const old = map.get(id);
    if (!old) failStudy('NOT_FOUND', 'Uma atividade arquivada não pertence a este currículo.');
    const entry = result.find((item) => item.id === id)!;
    entry.removed = true;
    entry.archived = true;
    preview.changes.push({ id, before: studyEntity(old!), after: null });
  }
  if (archive.size)
    preview.warnings.push(
      'Atividades arquivadas saem das listas e do plano, mas relatos, sessões e evidências continuam no histórico.',
    );
  const insertedTails = new Map<string | null, string>();
  // EST-10: correções de título e metadados (mesmo tipo e páginas) não desprogramam o bloco.
  const keepPlanned = new Set<string>();
  for (const [index, inputActivity] of requestContent.activities.entries()) {
    const old = inputActivity.id ? map.get(inputActivity.id) : null;
    if (inputActivity.id && !old)
      failStudy('NOT_FOUND', 'Uma atividade editada não pertence a este currículo.');
    if (old) {
      if (inputActivity.afterId !== undefined)
        failStudy('VALIDATION_ERROR', 'A ordem relativa de atividades existentes é preservada.');
      const next = {
        ...old.data,
        title: inputActivity.title,
        kind: inputActivity.kind,
        pages: inputActivity.pages,
        referenceIds: inputActivity.referenceIds,
        originalDate: old.data.originalDate,
        // EST-08: campos ausentes preservam o valor atual; estimateMinutes null limpa.
        ...(inputActivity.level !== undefined ? { level: inputActivity.level } : {}),
        ...(inputActivity.estimateMinutes !== undefined
          ? { estimateMinutes: inputActivity.estimateMinutes }
          : {}),
        ...(inputActivity.dependsOn !== undefined ? { dependsOn: inputActivity.dependsOn } : {}),
        ...(inputActivity.notes !== undefined ? { notes: inputActivity.notes } : {}),
        sourceHash: requestContent.sourceHash,
      };
      if (inputActivity.dependsOn?.some((dep) => dep === old.id || !map.has(dep)))
        failStudy('DEPENDENCY_CONFLICT', 'Dependência inválida: use outras atividades deste currículo.');
      const changed =
        studyHash({ ...next, sourceHash: null }) !== studyHash({ ...old.data, sourceHash: null });
      if (protectedIds.has(old.id)) {
        // EST-10: correção de título e metadados não destroem a identidade nem as evidências; mudança
        // substancial (tipo diferente ou título muito diferente) exige nova atividade.
        const substantial =
          next.kind !== old.data.kind ||
          (next.title !== old.data.title &&
            textSimilarity(String(old.data.title), next.title) < 0.8);
        if (substantial || !changed) {
          preview.changes.push({
            id: old.id,
            before: studyEntity(old),
            after: studyEntity(old),
            reason: substantial
              ? 'Conteúdo com evidência preservado: a mudança é substancial; crie uma nova atividade e mantenha esta no histórico.'
              : 'Conteúdo com evidência preservado.',
          });
          continue;
        }
        if (next.title !== old.data.title)
          (next as Record<string, unknown>).titleHistory = [
            ...(((old.data.titleHistory as unknown[]) ?? []) as unknown[]),
            { title: old.data.title },
          ];
      }
      result.find((item) => item.id === old.id)!.data = next;
      if (
        next.kind === old.data.kind &&
        JSON.stringify(next.pages) === JSON.stringify(old.data.pages) &&
        (next.title === old.data.title || textSimilarity(String(old.data.title), next.title) >= 0.8)
      )
        keepPlanned.add(old.id);
      if (changed)
        preview.changes.push({
          id: old.id,
          before: studyEntity(old),
          after: { ...studyEntity<Record<string, unknown>>(old), ...next },
        });
    } else {
      const id = 'new:' + index,
        next = activityData(inputActivity, curriculum.id, 0, requestContent.sourceHash),
        entry = { id, data: next as Record<string, unknown>, old: null, removed: false };
      if (inputActivity.afterId === undefined) result.push(entry);
      else {
        const anchor = insertedTails.get(inputActivity.afterId) ?? inputActivity.afterId;
        if (anchor === null) result.unshift(entry);
        else {
          const at = result.findIndex((x) => x.id === anchor && !x.removed);
          if (at < 0) failStudy('NOT_FOUND', 'A posição de inserção não existe.');
          result.splice(at + 1, 0, entry);
        }
        insertedTails.set(inputActivity.afterId, id);
      }
      preview.changes.push({ id, before: null, after: next });
    }
  }
  // EST-08: dependências só apontam para atividades que permanecem e não formam ciclos.
  {
    const live = new Map(result.filter((x) => !x.removed).map((x) => [x.id, x]));
    const deps = (id: string) => ((live.get(id)?.data.dependsOn as string[] | undefined) ?? []);
    for (const id of live.keys())
      if (deps(id).some((dep) => !live.has(dep)))
        failStudy('DEPENDENCY_CONFLICT', 'Uma dependência aponta para atividade removida ou inexistente.');
    const state = new Map<string, 1 | 2>();
    const visit = (id: string): void => {
      if (state.get(id) === 2) return;
      if (state.get(id) === 1) failStudy('DEPENDENCY_CONFLICT', 'As dependências formam um ciclo.');
      state.set(id, 1);
      for (const dep of deps(id)) visit(dep);
      state.set(id, 2);
    };
    for (const id of live.keys()) visit(id);
  }
  let position = 0;
  for (const item of result) if (!item.removed) item.data.position = position++;
  const changedIds = new Set(
    preview.changes.filter((x) => !x.reason && !keepPlanned.has(x.id)).map((x) => x.id),
  );
  const after = before
    .map((row) => studyEntity<StudyBlock>(row))
    .map((block) => ({
      ...block,
      activityIds: block.activityIds.filter((id) => !changedIds.has(id)),
    }))
    .filter((block) => block.activityIds.length);
  if (changedIds.size)
    preview.warnings.push(
      'Conteúdo novo ou alterado fica sem programação. Durações restantes não são calculadas pela quantidade de atividades.',
    );
  return { preview, curriculum, before, after, activities, content: result };
}
async function replaceBlocks(
  tx: Transaction,
  owner: string,
  curriculum: StudyRow,
  before: StudyRow[],
  after: StudyBlock[],
  now: Date,
) {
  await tx.query(
    "DELETE FROM study_block_activities WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2",
    [owner, curriculum.id],
  );
  const result: StudyBlock[] = [];
  for (const row of before) {
    const next = after.find((b) => b.id === row.id);
    if (!next) {
      await studySave(
        tx,
        owner,
        'study_blocks',
        row,
        { ...row.data, status: 'cancelled' },
        { status: 'cancelled' },
        now,
      );
      continue;
    }
    if (studyHash(studyEntity(row)) === studyHash(next)) result.push(next);
    else
      result.push(
        studyEntity(
          await studySave(
            tx,
            owner,
            'study_blocks',
            row,
            next,
            { date: next.date, status: 'planned' },
            now,
          ),
        ),
      );
  }
  for (const item of after.filter((b) => b.id.startsWith('new:'))) {
    const { id, ...data } = item;
    result.push(
      studyEntity(
        await studyInsert(
          tx,
          owner,
          'study_blocks',
          data,
          {
            curriculum_id: curriculum.id,
            subject_id: curriculum.subject_id,
            task_id: null,
            date: item.date,
            status: 'planned',
          },
          now,
        ),
      ),
    );
  }
  for (const block of result)
    for (const activityId of block.activityIds)
      await tx.query(
        "INSERT INTO study_block_activities(owner_id,scope,curriculum_id,block_id,activity_id) VALUES($1,'pessoal',$2,$3,$4)",
        [owner, curriculum.id, block.id, activityId],
      );
  return result;
}
/** Use the existing task executor so authorization, schedule invariants and audit remain shared. */
async function applyLinkedTaskPlans(tx: Transaction, owner: string, plans: TaskPlanSnapshot[], sub?: SubCommandRunner) {
  if (!plans.length) return [];
  if (!sub) failStudy('INVALID_STATE', 'Replanejar tarefas vinculadas precisa do executor de operações.');
  const task = async (id: string) => {
    const found = (await readTasks(tx, owner, 'pessoal')).find((t) => t.id === id);
    if (!found) failStudy('NOT_FOUND', 'Tarefa vinculada não encontrada.');
    return found!;
  };
  const details = async (current: Task, plan: Pick<TaskPlanSnapshot, 'plannedDate' | 'plannedTime' | 'planningFlexible' | 'restDayException'>) => sub!({
    type: 'task.details', scope: 'pessoal', taskId: current.id, expectedVersion: current.version,
    dueKind: current.dueKind, dueSource: current.dueSource, dueTime: current.dueTime, ...plan,
  });
  // Clear only the participating reservations inside this transaction, so swaps do not collide
  // with their own previous slots. No intermediate state becomes visible outside the transaction.
  for (const plan of plans) {
    const current = await task(plan.id);
    await details(current, { plannedDate: null, plannedTime: null, planningFlexible: false, restDayException: '' });
  }
  const result: TaskPlanSnapshot[] = [];
  for (const plan of plans) {
    let current = await task(plan.id);
    if (current.estimateMinutes !== plan.estimateMinutes) {
      await sub!({ type: 'task.configure', scope: 'pessoal', taskId: current.id, expectedVersion: current.version,
        priority: current.priority, dueDate: current.dueDate, estimateMinutes: plan.estimateMinutes, parentTaskId: current.parentTaskId, dependencyIds: current.dependencyIds });
      current = await task(plan.id);
    }
    await details(current, { plannedDate: plan.plannedDate, plannedTime: plan.plannedTime, planningFlexible: plan.planningFlexible, restDayException: plan.restDayException });
    result.push(taskPlanSnapshot(await task(plan.id)));
  }
  return result;
}
export async function executeCurriculum(
  tx: Transaction,
  owner: string,
  command: StudiesCommand,
  now: Date,
  revision: number,
  source: OperationSource,
  sub?: SubCommandRunner,
): Promise<StudiesExecutionResult> {
  if (command.type === 'studyCurriculum.create') return createCurriculum(tx, owner, command, now);
  if (command.type === 'studyActivity.report') {
    const c = command,
      curriculum = await editableCurriculum(tx, owner, c.curriculumId, c.expectedVersion),
      rows = await curriculumRows(tx, owner, c.curriculumId),
      chosen = c.activityIds.map((id) => rows.find((r) => r.id === id));
    await noActiveSession(tx, owner, curriculum.id);
    if (chosen.some((x) => !x)) failStudy('NOT_FOUND', 'Atividade não encontrada neste currículo.');
    const linkedBlocks = (await tx.query<StudyRow>(
      "SELECT * FROM study_blocks WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2 AND deleted_at IS NULL AND archived_at IS NULL",
      [owner, curriculum.id],
    )).rows;
    const taskUpdates = c.taskUpdates ?? [];
    for (const decision of taskUpdates) {
      const linked = linkedBlocks.filter((b) => b.task_id === decision.taskId && (b.data.activityIds as string[]).some((id) => c.activityIds.includes(id)));
      if (!linked.length) failStudy('DEPENDENCY_CONFLICT', 'A tarefa não está vinculada às atividades deste relato.');
      if (decision.action === 'complete' && linked.some((b) => (b.data.activityIds as string[]).some((id) => !c.activityIds.includes(id) && rows.find((a) => a.id === id)?.status !== 'done')))
        failStudy('DEPENDENCY_CONFLICT', 'A tarefa ainda inclui outras atividades pendentes.');
    }
    const sessionRow = c.sessionId ? await studyLoad(tx, owner, 'study_sessions', c.sessionId) : null;
    if (sessionRow) {
      if (sessionRow.status !== 'completed' || sessionRow.data.curriculumId !== curriculum.id || chosen.some((a) => !(sessionRow.data.activityIds as string[]).includes(a!.id)))
        failStudy('DEPENDENCY_CONFLICT', 'O resultado não corresponde às atividades da sessão encerrada.');
      if ((sessionRow.data.outcome as { status?: string } | undefined)?.status === 'recorded')
        failStudy('INVALID_STATE', 'Esta sessão já tem resultado registrado. Retifique o relato existente.');
    }
    if (c.performedOn > (await studyToday(tx, owner, now)))
      failStudy('VALIDATION_ERROR', 'Registre somente realizações já ocorridas.');
    if (c.correctsReportId) {
      const prior = (
        await tx.query<{ data: StudyReport }>(
          "SELECT data FROM study_reports WHERE owner_id=$1 AND scope='pessoal' AND id=$2 AND curriculum_id=$3",
          [owner, c.correctsReportId, curriculum.id],
        )
      ).rows[0];
      if (
        !prior ||
        chosen.some(
          (x) => x!.data.reportId !== c.correctsReportId || !prior.data.activityIds.includes(x!.id),
        )
      )
        failStudy('VERSION_CONFLICT', 'Retifique o relato vigente das atividades selecionadas.');
    } else if (
      chosen.some(
        (x) =>
          (x!.status === 'done' && c.status !== 'done') ||
          (x!.status === 'partial' && c.status === 'not_done'),
      )
    )
      failStudy('INVALID_STATE', 'A alteração de um fato anterior exige retificação explícita.');
    const id = randomUUID(),
      report: StudyReport = {
        id,
        curriculumId: curriculum.id,
        activityIds: c.activityIds,
        status: c.status,
        performedOn: c.performedOn,
        completedPart: c.completedPart,
        pendingPart: c.pendingPart,
        ...(c.pagesStudied ? { pagesStudied: c.pagesStudied } : {}),
        note: c.note,
        correctsReportId: c.correctsReportId,
        source,
        createdAt: now.toISOString(),
      };
    const before = chosen.map((row) => studyEntity(row!));
    await tx.query(
      "INSERT INTO study_reports(id,owner_id,scope,curriculum_id,data,created_at) VALUES($1,$2,'pessoal',$3,$4::jsonb,$5)",
      [id, owner, curriculum.id, JSON.stringify(report), now.toISOString()],
    );
    for (const row of chosen) {
      const data = {
        ...row!.data,
        status: c.status,
        completedPart: c.completedPart,
        pendingPart: c.pendingPart,
        reportId: id,
        performedOn: c.performedOn,
        ...(c.pagesStudied
          ? { pagesStudied: [...new Set([...((row!.data.pagesStudied as number[] | undefined) ?? []), ...c.pagesStudied])].sort((a, b) => a - b) }
          : {}),
      };
      await studySave(tx, owner, 'study_activities', row!, data, { status: c.status }, now);
    }
    const priorBlocks = await blocks(tx, owner, curriculum.id),
      selected = new Set(c.activityIds);
    if (c.status !== 'done' && c.correctsReportId) {
      const tasks = await readTasks(tx, owner, 'pessoal');
      const assigned = new Set(priorBlocks.flatMap((b) => b.data.activityIds as string[]));
      // Reuse the most recent historical association. Correcting a result never creates a task.
      for (const block of [...linkedBlocks].sort((a, b) => (stamp(b.updated_at) ?? '').localeCompare(stamp(a.updated_at) ?? ''))) {
        const linkedTask = tasks.find((t) => t.id === block.task_id);
        const activeTask = linkedTask && !linkedTask.archivedAt && !['completed', 'cancelled'].includes(linkedTask.status);
        const reopening = taskUpdates.some((u) => u.action === 'reopen' && u.taskId === block.task_id);
        const activityIds = (block.data.activityIds as string[]).filter((id) => !assigned.has(id) && (selected.has(id) || rows.find((a) => a.id === id)?.status !== 'done'));
        if (block.status === 'cancelled' && (activeTask || reopening) && activityIds.some((id) => selected.has(id))) {
          priorBlocks.push({ ...block, data: { ...block.data, activityIds } });
          for (const id of activityIds) assigned.add(id);
        }
      }
    }
    // EST-16: reagendar o restante move os blocos da atividade parcial para a nova data.
    if (c.rescheduleOn && c.rescheduleOn < (await studyToday(tx, owner, now)))
      failStudy('VALIDATION_ERROR', 'Escolha uma data de hoje em diante para o restante.');
    const afterBlocks = priorBlocks
      .map((row) => studyEntity<StudyBlock>(row))
      .map((block) => {
        if (!block.activityIds.some((id) => selected.has(id))) return block;
        if (c.rescheduleOn) {
          if (block.taskId)
            failStudy('DEPENDENCY_CONFLICT', 'O bloco está ligado a uma tarefa; registre o relato e use a prévia de replanejamento do currículo.');
          return { ...block, date: c.rescheduleOn, time: null, remainingMinutes: null, reservedMinutes: block.remainingMinutes ?? block.reservedMinutes };
        }
        return {
          ...block,
          status: 'planned' as const,
          activityIds:
            c.status === 'done'
              ? block.activityIds.filter((id) => !selected.has(id))
              : block.activityIds,
          remainingMinutes: null,
          reservedMinutes: block.remainingMinutes ?? block.reservedMinutes,
        };
      })
      .filter((block) => block.activityIds.length);
    await replaceBlocks(tx, owner, curriculum, priorBlocks, afterBlocks, now);
    if (taskUpdates.length && !sub) failStudy('INVALID_STATE', 'Este relato precisa do executor de operações.');
    for (const decision of taskUpdates) {
      if (decision.action === 'reopen')
        await sub!({ type: 'task.reopen', scope: 'pessoal', taskId: decision.taskId, expectedVersion: decision.expectedVersion });
      else
        await sub!({ type: 'task.progress', scope: 'pessoal', taskId: decision.taskId, expectedVersion: decision.expectedVersion, kind: decision.action === 'complete' ? 'complete' : 'progress', note: decision.note, ...(decision.resolveChecklist !== undefined ? { resolveChecklist: decision.resolveChecklist } : {}) });
    }
    if (sessionRow)
      await studySave(tx, owner, 'study_sessions', sessionRow, { ...sessionRow.data, outcome: { status: 'recorded', reportId: id } }, {}, now);
    const after = await studySave(
      tx,
      owner,
      'study_curricula',
      curriculum,
      curriculum.data,
      {},
      now,
    );
    return {
      entityId: id,
      projectId: curriculum.project_id ?? null,
      eventType: 'studyActivity.reported' as StudiesEvent,
      before,
      after: { report, curriculum: studyEntity(after) },
    };
  }
  if (command.type === 'studyCurriculum.content' || command.type === 'studyCurriculum.replan') {
    const c = command,
      kind = c.type.endsWith('.content') ? 'content' : 'replan',
      request =
        kind === 'content'
          ? {
              curriculumId: c.curriculumId,
              expectedVersion: c.expectedVersion,
              sourceHash: (c as StudyContentRequest).sourceHash,
              activities: (c as StudyContentRequest).activities,
              removeIds: (c as StudyContentRequest).removeIds,
              ...((c as StudyContentRequest).archiveIds?.length
                ? { archiveIds: (c as StudyContentRequest).archiveIds }
                : {}),
            }
          : {
              curriculumId: c.curriculumId,
              expectedVersion: c.expectedVersion,
              moves: (c as StudyReplanRequest).moves,
            };
    await assertReviewRevision(tx, owner, 'pessoal', c.expectedRevision, revision - 1);
    const compiled = await compileStudyPreview(
      tx,
      owner,
      { kind, request } as Exclude<StudyPreviewRequest, { kind: 'import' }>,
      now,
      c.expectedRevision,
    );
    if (compiled.preview.fingerprint !== c.fingerprint)
      failStudy('VERSION_CONFLICT', 'A prévia não corresponde ao pedido atual.');
    const { curriculum } = compiled;
    if (kind === 'content') {
      if (
        !compiled.content!.some(
          (item) => item.removed || !item.old || studyHash(item.data) !== studyHash(item.old.data),
        ) &&
        (c as StudyContentRequest).sourceHash === curriculum.data.sourceHash
      )
        return {
          entityId: curriculum.id,
          projectId: curriculum.project_id ?? null,
          eventType: 'studyCurriculum.content_updated',
          before: studyEntity(curriculum),
          after: { ...studyEntity<Record<string, unknown>>(curriculum), unchanged: true },
        };
      for (const item of compiled.content!) {
        if (item.removed) {
          await studySave(
            tx,
            owner,
            'study_activities',
            item.old!,
            item.old!.data,
            item.archived ? { archived_at: now.toISOString() } : { deleted_at: now.toISOString() },
            now,
          );
          continue;
        }
        if (item.old) {
          if (studyHash(item.old.data) !== studyHash(item.data)) {
            await studySave(
              tx,
              owner,
              'study_activities',
              item.old,
              item.data,
              { position: item.data.position },
              now,
            );
            await syncReferences(tx, owner, item.id, item.data.referenceIds as string[]);
          }
        } else {
          const row = await studyInsert(
            tx,
            owner,
            'study_activities',
            item.data,
            { curriculum_id: curriculum.id, position: item.data.position, status: 'unknown' },
            now,
          );
          await syncReferences(tx, owner, row.id, item.data.referenceIds as string[]);
        }
      }
      const afterBlocks = await replaceBlocks(
          tx,
          owner,
          curriculum,
          compiled.before,
          compiled.after,
          now,
        ),
        after = await studySave(
          tx,
          owner,
          'study_curricula',
          curriculum,
          {
            ...curriculum.data,
            sourceHash: (c as StudyContentRequest).sourceHash,
            contentRevision: Number(curriculum.data.contentRevision) + 1,
          },
          {},
          now,
        );
      return {
        entityId: curriculum.id,
        projectId: curriculum.project_id ?? null,
        eventType: 'studyCurriculum.content_updated' as StudiesEvent,
        before: {
          curriculum: studyEntity(curriculum),
          activities: compiled.activities.map(studyEntity),
        },
        after: {
          curriculum: studyEntity(after),
          changes: compiled.preview.changes,
          blocks: afterBlocks,
        },
      };
    }
    const updatedTasks = await applyLinkedTaskPlans(tx, owner, (compiled.taskPlans ?? []).map((p) => p.after), sub);
    const afterBlocks = await replaceBlocks(
        tx,
        owner,
        curriculum,
        compiled.before,
        compiled.after,
        now,
      ),
      after = await studySave(tx, owner, 'study_curricula', curriculum, curriculum.data, {}, now),
      id = randomUUID();
    const journal = {
      id,
      curriculumId: curriculum.id,
      createdAt: now.toISOString(),
      undoneAt: null,
      version: 1,
      before: compiled.before.map((row) => studyEntity<StudyBlock>(row)),
      after: afterBlocks,
      curriculumVersion: after.version,
      taskPlans: (compiled.taskPlans ?? []).map((p) => ({ before: p.before, after: updatedTasks.find((t) => t.id === p.before.id)! })),
    };
    await tx.query(
      "INSERT INTO study_replans(id,owner_id,scope,curriculum_id,data,created_at) VALUES($1,$2,'pessoal',$3,$4::jsonb,$5)",
      [id, owner, curriculum.id, JSON.stringify(journal), now.toISOString()],
    );
    return {
      entityId: id,
      projectId: curriculum.project_id ?? null,
      eventType: 'studyCurriculum.replanned' as StudiesEvent,
      before: journal.before,
      after: journal,
    };
  }
  if (command.type === 'studyCurriculum.undo') {
    const c = command,
      row = (
        await tx.query<{
          id: string;
          curriculum_id: string;
          data: StudyReplanBatch & { curriculumVersion: number; taskPlans?: Array<{ before: TaskPlanSnapshot; after: TaskPlanSnapshot }> };
          version: number;
          undone_at: unknown;
        }>("SELECT * FROM study_replans WHERE owner_id=$1 AND scope='pessoal' AND id=$2", [
          owner,
          c.id,
        ])
      ).rows[0];
    if (!row) failStudy('NOT_FOUND', 'Replanejamento não encontrado.');
    if (row!.version !== c.expectedVersion || row!.undone_at)
      failStudy('VERSION_CONFLICT', 'Este replanejamento mudou ou já foi desfeito.');
    const journal = row!.data,
      curriculum = await editableCurriculum(
        tx,
        owner,
        row!.curriculum_id,
        journal.curriculumVersion,
      );
    await noActiveSession(tx, owner, curriculum.id);
    const current = await blocks(tx, owner, curriculum.id),
      currentData = current.map((row) => studyEntity<StudyBlock>(row));
    if (
      studyHash(currentData.sort((a, b) => a.id.localeCompare(b.id))) !==
      studyHash([...journal.after].sort((a, b) => a.id.localeCompare(b.id)))
    )
      failStudy('VERSION_CONFLICT', 'A programação mudou depois desta operação.');
    const sessions = (
      await tx.query(
        "SELECT 1 FROM study_sessions WHERE owner_id=$1 AND scope='pessoal' AND data->>'curriculumId'=$2 AND created_at>=$3 AND status<>'discarded' LIMIT 1",
        [owner, curriculum.id, journal.createdAt],
      )
    ).rows;
    if (sessions.length)
      failStudy(
        'VERSION_CONFLICT',
        'Há execução posterior. Preserve o histórico e replaneje novamente.',
      );
    const taskPlans = journal.taskPlans ?? [];
    const currentTasks = await readTasks(tx, owner, 'pessoal');
    for (const plan of taskPlans) {
      const currentTask = currentTasks.find((t) => t.id === plan.after.id);
      if (!currentTask || studyHash(taskPlanSnapshot(currentTask)) !== studyHash(plan.after))
        failStudy('VERSION_CONFLICT', 'Uma tarefa vinculada mudou depois deste replanejamento.');
    }
    const checked: StudyBlock[] = [];
    for (const item of journal.before) {
      await assertStudySlotAvailable(
        tx,
        owner,
        item.date,
        item.time,
        item.remainingMinutes ?? item.reservedMinutes,
        curriculum.id,
        checked,
        journal.before.flatMap((b) => b.taskId ? [b.taskId] : []),
      );
      await projectBoundary(tx, owner, curriculum.project_id ?? null, item.date);
      checked.push(item);
    }
    await applyLinkedTaskPlans(tx, owner, taskPlans.map((p) => p.before), sub);
    await tx.query(
      "DELETE FROM study_block_activities WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2",
      [owner, curriculum.id],
    );
    for (const item of current)
      await studySave(
        tx,
        owner,
        'study_blocks',
        item,
        { ...item.data, status: 'cancelled' },
        { status: 'cancelled' },
        now,
      );
    const restored: StudyBlock[] = [];
    for (const item of journal.before) {
      const original = await studyLoad(tx, owner, 'study_blocks', item.id);
      const saved = await studySave(
        tx,
        owner,
        'study_blocks',
        original,
        { ...item, status: 'planned' },
        { status: 'planned', date: item.date },
        now,
      );
      restored.push(studyEntity(saved));
      for (const activity of item.activityIds)
        await tx.query(
          "INSERT INTO study_block_activities(owner_id,scope,curriculum_id,block_id,activity_id) VALUES($1,'pessoal',$2,$3,$4)",
          [owner, curriculum.id, item.id, activity],
        );
    }
    await studySave(tx, owner, 'study_curricula', curriculum, curriculum.data, {}, now);
    const after = { ...journal, undoneAt: now.toISOString(), version: row!.version + 1 };
    await tx.query(
      'UPDATE study_replans SET data=$3::jsonb,version=version+1,undone_at=$4 WHERE owner_id=$1 AND id=$2',
      [owner, c.id, JSON.stringify(after), now.toISOString()],
    );
    return {
      entityId: c.id,
      projectId: curriculum.project_id ?? null,
      eventType: 'studyCurriculum.undone' as StudiesEvent,
      before: journal.after,
      after: { ...after, restored },
    };
  }
  if (command.type === 'studyActivity.delete') {
    const c = command;
    const act = await studyLoad(tx, owner, 'study_activities', c.id, c.expectedVersion);
    const currId = String(act.curriculum_id ?? '');
    if (currId) await noActiveSession(tx, owner, currId);
    const soleBlocks = (
      await tx.query<{ id: string; task_id: string | null }>(
        `SELECT b.id, b.task_id FROM study_blocks b
         WHERE b.owner_id=$1 AND b.scope='pessoal' AND b.deleted_at IS NULL
           AND EXISTS(SELECT 1 FROM study_block_activities a WHERE a.owner_id=$1 AND a.block_id=b.id AND a.activity_id=$2)
           AND NOT EXISTS(SELECT 1 FROM study_block_activities a WHERE a.owner_id=$1 AND a.block_id=b.id AND a.activity_id<>$2)`,
        [owner, act.id],
      )
    ).rows;
    const sharedBlocks = (
      await tx.query<{ id: string }>(
        `SELECT b.id FROM study_blocks b
         WHERE b.owner_id=$1 AND b.scope='pessoal' AND b.deleted_at IS NULL
           AND EXISTS(SELECT 1 FROM study_block_activities a WHERE a.owner_id=$1 AND a.block_id=b.id AND a.activity_id=$2)
           AND EXISTS(SELECT 1 FROM study_block_activities a WHERE a.owner_id=$1 AND a.block_id=b.id AND a.activity_id<>$2)`,
        [owner, act.id],
      )
    ).rows;
    const linkedReviews = (
      await tx.query<{ id: string }>(
        "SELECT id FROM study_reviews WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND data->>'activityId'=$2",
        [owner, act.id],
      )
    ).rows;
    if (!c.cascade && (soleBlocks.length || sharedBlocks.length || linkedReviews.length)) {
      failStudy(
        'DEPENDENCY_CONFLICT',
        'Esta aula possui blocos planejados ou cartões de revisão vinculados. Confirme a exclusão em cascata para remover os vínculos juntos.',
      );
    }
    const isoNow = now.toISOString();
    await tx.query(
      "DELETE FROM study_block_activities WHERE owner_id=$1 AND scope='pessoal' AND activity_id=$2",
      [owner, act.id],
    );
    if (soleBlocks.length) {
      const blockIds = soleBlocks.map((b) => b.id);
      await tx.query(
        "UPDATE study_blocks SET deleted_at=$3,updated_at=$3,version=version+1 WHERE owner_id=$1 AND scope='pessoal' AND id=ANY($2::uuid[]) AND deleted_at IS NULL",
        [owner, blockIds, isoNow],
      );
      const taskIds = soleBlocks.map((b) => b.task_id).filter((t): t is string => Boolean(t));
      if (taskIds.length) {
        await tx.query(
          "DELETE FROM task_dependencies WHERE owner_id=$1 AND scope='pessoal' AND (task_id=ANY($2::uuid[]) OR depends_on_id=ANY($2::uuid[]))",
          [owner, taskIds],
        );
        await tx.query(
          "UPDATE tasks SET parent_task_id=NULL,deleted_at=$3,updated_at=$3,version=version+1 WHERE owner_id=$1 AND scope='pessoal' AND id=ANY($2::uuid[]) AND deleted_at IS NULL",
          [owner, taskIds, isoNow],
        );
      }
    }
    if (linkedReviews.length) {
      await tx.query(
        "UPDATE study_reviews SET deleted_at=$3,updated_at=$3,version=version+1 WHERE owner_id=$1 AND scope='pessoal' AND id=ANY($2::uuid[]) AND deleted_at IS NULL",
        [owner, linkedReviews.map((r) => r.id), isoNow],
      );
    }
    const after = await studySave(tx, owner, 'study_activities', act, act.data, { deleted_at: isoNow }, now);
    return {
      entityId: act.id,
      projectId: null,
      eventType: 'studyActivity.deleted' as StudiesEvent,
      before: studyEntity(act),
      after: studyEntity(after),
    };
  }
  const c = command as Extract<
      StudiesCommand,
      {
        type:
          | 'studyCurriculum.update'
          | 'studyCurriculum.archive'
          | 'studyCurriculum.restore'
          | 'studyCurriculum.delete';
      }
    >,
    row = await studyLoad(tx, owner, 'study_curricula', c.id, c.expectedVersion);
  await noActiveSession(tx, owner, row.id);
  let data = row.data,
    columns: Record<string, unknown> = {},
    eventType: StudiesEvent;
  if (c.type === 'studyCurriculum.update') {
    studyActive(row);
    await assertStudyProjectSubject(tx, owner, row.subject_id!, c.projectId);
    data = { ...data, title: c.title, projectId: c.projectId };
    columns.project_id = c.projectId;
    eventType = 'studyCurriculum.updated' as StudiesEvent;
  } else if (c.type === 'studyCurriculum.archive') {
    columns.archived_at = now.toISOString();
    eventType = 'studyCurriculum.archived';
  } else if (c.type === 'studyCurriculum.restore') {
    await assertStudyProjectSubject(tx, owner, row.subject_id!, row.project_id ?? null);
    columns.archived_at = null;
    eventType = 'studyCurriculum.restored';
  } else {
    const used = (
      await tx.query(
        'SELECT 1 FROM study_activities WHERE owner_id=$1 AND curriculum_id=$2 AND deleted_at IS NULL LIMIT 1',
        [owner, row.id],
      )
    ).rows;
    if (used.length && !(c as { cascade?: boolean }).cascade)
      failStudy(
        'DEPENDENCY_CONFLICT',
        'Arquive o currículo para preservar atividades e histórico.',
      );
    if ((c as { cascade?: boolean }).cascade) {
      const isoNow = now.toISOString();
      const taskIds = (
        await tx.query<{ task_id: string }>(
          "SELECT DISTINCT task_id FROM study_blocks WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2 AND task_id IS NOT NULL AND deleted_at IS NULL",
          [owner, row.id],
        )
      ).rows.map((r) => r.task_id);
      if (taskIds.length) {
        await tx.query(
          "DELETE FROM task_dependencies WHERE owner_id=$1 AND scope='pessoal' AND (task_id=ANY($2::uuid[]) OR depends_on_id=ANY($2::uuid[]))",
          [owner, taskIds],
        );
        await tx.query(
          "UPDATE tasks SET parent_task_id=NULL,deleted_at=$3,updated_at=$3,version=version+1 WHERE owner_id=$1 AND scope='pessoal' AND id=ANY($2::uuid[]) AND deleted_at IS NULL",
          [owner, taskIds, isoNow],
        );
      }
      await tx.query(
        `UPDATE study_reviews SET deleted_at=$3,updated_at=$3,version=version+1
         WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL
           AND data->>'activityId' IN (SELECT id::text FROM study_activities WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2 AND deleted_at IS NULL)`,
        [owner, row.id, isoNow],
      );
      await tx.query(
        "UPDATE study_evaluations SET deleted_at=$3,updated_at=$3,version=version+1 WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2 AND deleted_at IS NULL",
        [owner, row.id, isoNow],
      );
      await tx.query(
        "UPDATE study_blocks SET deleted_at=$3,updated_at=$3,version=version+1 WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2 AND deleted_at IS NULL",
        [owner, row.id, isoNow],
      );
      await tx.query(
        "UPDATE study_activities SET deleted_at=$3,updated_at=$3,version=version+1 WHERE owner_id=$1 AND scope='pessoal' AND curriculum_id=$2 AND deleted_at IS NULL",
        [owner, row.id, isoNow],
      );
    }
    columns.deleted_at = now.toISOString();
    eventType = 'studyCurriculum.deleted';
  }
  const after = await studySave(tx, owner, 'study_curricula', row, data, columns, now);
  return {
    entityId: row.id,
    projectId: row.project_id ?? null,
    eventType,
    before: studyEntity(row),
    after: studyEntity(after),
  };
}
