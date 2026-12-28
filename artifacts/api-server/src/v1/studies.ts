import type { Transaction } from '@electric-sql/pglite';
import { readStudyPlan } from './study-planner';
import { readAdvancedStudies } from './advanced-studies';
import type { OperationSource, Scope } from '@imperador/contracts';
import type {
  StudiesCommand,
  StudiesQuery,
  StudiesResult,
  StudiesRecord,
  StudyMaterial,
  StudySession,
  StudyIndicators,
  StudyOverview,
  StudiesEvent,
  StudyBlock,
  StudyReview,
} from '@imperador/contracts/src/studies';
import { studySearchKey, type StudyPreviewRequest } from '@imperador/domain/src/studies';
import { DomainError } from '@imperador/domain';
import type { SubCommandRunner } from './task-subcommand';
import { effectiveTimeZoneName } from './timezone';
import { readReviewEligibilityContext, reviewEligibility } from './study-review-eligibility';
import { studyPolicy, studyToday } from './study-calendar';
import { readStudyAgenda, readStudyScheduleWarnings } from './studies-agenda';
import type { Queryable } from './read-model';
import { compileStudyPreview, createCurriculum, executeCurriculum, scheduleStudyActivity } from './studies-curriculum';
import { executeStudySession } from './studies-sessions';
import { executeStudyEvidence } from './studies-reviews';
import { readSubjectProgress, readStudyReviewLoad, readStudySettings, saveStudySettings } from './study-settings';
import { previewFsrsIntervals } from './studies-fsrs';
import { compileStudyImport } from './studies-import';
import {
  failStudy,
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
const personal = (scope: Scope) => {
  if (scope !== 'pessoal') failStudy('VALIDATION_ERROR', 'Estudos pertencem ao âmbito pessoal.');
};
export async function previewStudies(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: StudyPreviewRequest,
  now: Date | string = new Date(),
) {
  personal(scope);
  if (input.kind === 'import') return compileStudyImport(tx, owner, input.request);
  return (await compileStudyPreview(tx, owner, input, new Date(now))).preview;
}
const tables = {
  paths: 'study_paths',
  materials: 'study_materials',
  curricula: 'study_curricula',
  activities: 'study_activities',
  blocks: 'study_blocks',
  reports: 'study_reports',
  sessions: 'study_sessions',
  'session-corrections': 'study_session_corrections',
  evaluations: 'study_evaluations',
  reviews: 'study_reviews',
  'review-logs': 'study_review_logs',
  replans: 'study_replans',
} as const;
const history = new Set(['reports', 'session-corrections', 'review-logs', 'replans']);
/** EST-26: indicadores independentes; nunca combinados numa pontuação de "domínio". */
async function readStudyIndicators(
  tx: Queryable,
  owner: string,
  today: string,
  now: Date,
  activities: { activities: number; done: number },
) {
  const ev = (
    await tx.query<Record<string, string | number | null>>(
      `SELECT count(*) FILTER(WHERE data->>'phase'='planned')::integer planned,
 min(data->>'performedOn') FILTER(WHERE data->>'phase'='planned' AND data->>'performedOn'>=$2) next_on,
 count(*) FILTER(WHERE coalesce(data->>'phase','done')='done')::integer done,
 avg(((data->>'score')::numeric/(data->>'maxScore')::numeric)*100) FILTER(WHERE coalesce(data->>'phase','done')='done' AND data->>'score' IS NOT NULL) avg_pct,
 coalesce(sum((data->>'questions')::integer),0)::integer questions,
 coalesce(sum((data->>'correct')::integer),0)::integer correct
 FROM study_evaluations WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND archived_at IS NULL`,
      [owner, today],
    )
  ).rows[0];
  const logs = (
    await tx.query<Record<string, number>>(
      `SELECT count(*)::integer answered, count(*) FILTER(WHERE (data->>'rating')::integer=1)::integer again
 FROM study_review_logs WHERE owner_id=$1 AND scope='pessoal' AND (data->>'reviewedAt')::timestamptz>=$2::timestamptz-interval '30 days' AND data->>'rating' IS NOT NULL`,
      [owner, now.toISOString()],
    )
  ).rows[0];
  return {
    plannedEvaluations: Number(ev.planned),
    nextEvaluationOn: (ev.next_on as string | null) ?? null,
    doneEvaluations: Number(ev.done),
    averageScorePercent: ev.avg_pct === null ? null : Math.round(Number(ev.avg_pct) * 10) / 10,
    questions: Number(ev.questions),
    correct: Number(ev.correct),
    reviewsAnswered30d: Number(logs.answered),
    reviewsAgain30d: Number(logs.again),
    remainingActivities: Math.max(0, activities.activities - activities.done),
  } satisfies StudyIndicators;
}
/** EST-19/20: cartões vencidos adiados pelo descanso e próximo vencimento exato; mesma elegibilidade da fila. */
async function readReviewAvailability(tx: Queryable, owner: string, today: string, now: Date) {
  const base =
    "FROM study_reviews r LEFT JOIN study_subjects s ON s.id=r.subject_id AND s.owner_id=r.owner_id WHERE r.owner_id=$1 AND r.deleted_at IS NULL AND r.archived_at IS NULL AND r.status='active' AND (r.subject_id IS NULL OR (s.archived_at IS NULL AND s.deleted_at IS NULL))";
  const row = (
    await tx.query<{ deferred: number; next: string | Date | null }>(
      `SELECT count(*) FILTER(WHERE (r.data->>'dueAt')::timestamptz<=$3::timestamptz AND r.planned_date>$2)::integer deferred,
 min((r.data->>'dueAt')::timestamptz) FILTER(WHERE (r.data->>'dueAt')::timestamptz>$3::timestamptz) next ${base}`,
      [owner, today, now.toISOString()],
    )
  ).rows[0];
  return {
    deferredReviews: Number(row.deferred),
    nextReviewAt: row.next ? new Date(row.next).toISOString() : null,
  };
}
export async function readStudies(
  tx: Queryable,
  owner: string,
  scope: Scope,
  query: StudiesQuery,
  now: Date | string = new Date(),
): Promise<StudiesResult> {
  personal(scope);
  if(query.collection==='advanced')return readAdvancedStudies(tx,owner,query,new Date(now));
  const revision = await studyRevision(tx, owner);
  if (query.collection === 'overview') {
    const policy = await studyPolicy(tx, owner),
      today = await studyToday(tx, owner, now);
    const counts = (
      await tx.query<Record<string, unknown>>(
        `SELECT
   (SELECT count(*)::integer FROM study_materials WHERE owner_id=$1 AND deleted_at IS NULL AND archived_at IS NULL) materials,
   (SELECT count(*)::integer FROM study_curricula WHERE owner_id=$1 AND deleted_at IS NULL AND archived_at IS NULL) curricula,
   (SELECT count(*)::integer FROM study_activities a JOIN study_curricula c ON c.id=a.curriculum_id AND c.owner_id=a.owner_id WHERE a.owner_id=$1 AND a.deleted_at IS NULL AND a.archived_at IS NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL) activities,
   (SELECT count(*)::integer FROM study_activities a JOIN study_curricula c ON c.id=a.curriculum_id AND c.owner_id=a.owner_id WHERE a.owner_id=$1 AND a.deleted_at IS NULL AND a.archived_at IS NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL AND a.status='done') done,
   (SELECT count(*)::integer FROM study_activities a JOIN study_curricula c ON c.id=a.curriculum_id AND c.owner_id=a.owner_id WHERE a.owner_id=$1 AND a.deleted_at IS NULL AND a.archived_at IS NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL AND a.status='partial') partial,
   (SELECT count(*)::integer FROM study_reviews r LEFT JOIN study_subjects s ON s.id=r.subject_id AND s.owner_id=r.owner_id LEFT JOIN study_evaluations e ON e.owner_id=r.owner_id AND e.scope=r.scope AND e.id=r.evaluation_id LEFT JOIN knowledge_references k ON k.owner_id=r.owner_id AND k.scope=r.scope AND k.id=r.reference_id WHERE r.owner_id=$1 AND r.deleted_at IS NULL AND r.archived_at IS NULL AND r.status='active' AND r.planned_date<=$2 AND (r.data->>'dueAt')::timestamptz<=$3::timestamptz AND (r.subject_id IS NULL OR (s.archived_at IS NULL AND s.deleted_at IS NULL)) AND (r.evaluation_id IS NULL OR (e.archived_at IS NULL AND e.deleted_at IS NULL)) AND (r.reference_id IS NULL OR (k.archived_at IS NULL AND k.deleted_at IS NULL))) reviews,
   count(*)::integer sessions,coalesce(sum((data->>'measuredSeconds')::integer),0)::integer measured,
   coalesce(sum((data->>'confirmedSeconds')::integer),0)::integer confirmed,
   coalesce(sum((data->>'effectiveSeconds')::integer-(data->>'measuredSeconds')::integer-(data->>'confirmedSeconds')::integer),0)::integer corrected
   FROM study_sessions WHERE owner_id=$1 AND scope='pessoal' AND status='completed' AND deleted_at IS NULL`,
        [owner, today, new Date(now).toISOString()],
      )
    ).rows[0];
    const active = (
      await tx.query<StudyRow>(
        "SELECT * FROM study_sessions WHERE owner_id=$1 AND scope='pessoal' AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL LIMIT 1",
        [owner],
      )
    ).rows[0];
    const activeSession = active ? studyEntity<StudySession>(active) : null;
    const agenda = await readStudyAgenda(tx, owner, policy, new Date(now), activeSession);
    return {
      serverNow: new Date(now).toISOString(),
      today,
      timezoneEffective: await effectiveTimeZoneName(tx, owner),
      revision,
      activeSession,
      materials: Number(counts.materials),
      curricula: Number(counts.curricula),
      activities: Number(counts.activities),
      doneActivities: Number(counts.done),
      partialActivities: Number(counts.partial),
      measuredSeconds: Number(counts.measured),
      confirmedSeconds: Number(counts.confirmed),
      correctedSeconds: Number(counts.corrected),
      completedSessions: Number(counts.sessions),
      dueReviews: Number(counts.reviews),
      ...(await readReviewAvailability(tx, owner, today, new Date(now))),
      settings: await readStudySettings(tx, owner),
      subjectProgress: await readSubjectProgress(tx, owner),
      reviewLoad: await readStudyReviewLoad(tx, owner, today, new Date(now)),
      indicators: await readStudyIndicators(tx, owner, today, new Date(now), {
        activities: Number(counts.activities),
        done: Number(counts.done),
      }),
      agenda,
      plan: await readStudyPlan(tx, owner, policy, today, agenda, new Date(now)),
      lastSession: await readLastStudySession(tx, owner),
      scheduleWarnings: await readStudyScheduleWarnings(tx, owner, today),
    } satisfies StudyOverview;
  }
  const collection = query.collection,
    table = tables[collection],
    isHistory = history.has(collection),
    values: unknown[] = [owner],
    where = ['t.owner_id=$1', "t.scope='pessoal'"];
  const add = (sql: string, value: unknown) => {
    values.push(value);
    where.push(sql.replace('?', `$${values.length}`));
  };
  if (!isHistory) {
    where.push('t.deleted_at IS NULL');
    if (!query.id && query.archived !== 'all')
      where.push(`t.archived_at IS ${query.archived === 'archived' ? 'NOT ' : ''}NULL`);
  }
  if (collection === 'blocks' && !query.id && query.archived === 'active')
    where.push(
      "EXISTS(SELECT 1 FROM study_curricula c JOIN study_subjects s ON s.owner_id=c.owner_id AND s.scope=c.scope AND s.id=c.subject_id LEFT JOIN projects p ON p.owner_id=c.owner_id AND p.scope=c.scope AND p.id=c.project_id WHERE c.owner_id=t.owner_id AND c.id=t.curriculum_id AND c.deleted_at IS NULL AND c.archived_at IS NULL AND s.deleted_at IS NULL AND s.archived_at IS NULL AND (p.id IS NULL OR(p.deleted_at IS NULL AND p.archived_at IS NULL AND p.lifecycle NOT IN ('paused','abandoned','completed'))))",
    );
  if (query.id) add('t.id=?', query.id);
  const columns: Record<string, string[]> = {
    subjectId: ['paths', 'materials', 'curricula', 'blocks', 'sessions', 'evaluations', 'reviews'],
    curriculumId: ['activities', 'blocks', 'reports', 'evaluations', 'replans'],
    sessionId: ['session-corrections'],
    reviewId: ['review-logs'],
    referenceId: ['materials', 'curricula', 'sessions', 'evaluations', 'reviews'],
  };
  for (const [key, column] of [
    ['subjectId', 'subject_id'],
    ['curriculumId', 'curriculum_id'],
    ['sessionId', 'session_id'],
    ['reviewId', 'review_id'],
    ['referenceId', 'reference_id'],
  ] as const)
    if (query[key]) {
      if (columns[key].includes(collection)) add(`t.${column}=?`, query[key]);
      else if (collection === 'activities' && key === 'subjectId')
        add(
          't.curriculum_id IN(SELECT id FROM study_curricula WHERE owner_id=t.owner_id AND subject_id=?)',
          query[key],
        );
      else if (collection === 'activities' && key === 'referenceId')
        add(
          't.id IN(SELECT activity_id FROM study_activity_references WHERE owner_id=t.owner_id AND reference_id=?)',
          query[key],
        );
      else failStudy('VALIDATION_ERROR', 'Este filtro não pertence à coleção consultada.');
    }
  if (query.status) {
    if (['activities', 'blocks', 'sessions', 'reviews'].includes(collection))
      add('t.status=?', query.status);
    else failStudy('VALIDATION_ERROR', 'Esta coleção não possui estado de execução.');
  }
  if (query.outcomeStatus) {
    if (collection !== 'sessions') failStudy('VALIDATION_ERROR', 'O filtro de resultado pertence às sessões.');
    add("t.data->'outcome'->>'status'=?", query.outcomeStatus);
  }
  for (const key of ['course', 'module'] as const)
    if (query[key] !== undefined) {
      if (collection !== 'materials')
        failStudy('VALIDATION_ERROR', 'Curso e módulo filtram materiais.');
      add(`t.data->>'${key}'=?`, query[key]);
    }
  const dateExpr =
    collection === 'blocks' || collection === 'sessions'
      ? 't.date'
      : collection === 'reviews'
        ? 't.planned_date'
        : collection === 'evaluations'
          ? "(t.data->>'performedOn')::date"
          : 't.created_at::date';
  if (query.from) add(dateExpr + '>=?', query.from);
  if (query.to) add(dateExpr + '<=?', query.to);
  // L1 (A12): a fila de revisão usa o vencimento real do cartão (dueAt <= agora), não só o dia.
  if (query.due) {
    if (collection !== 'reviews') failStudy('VALIDATION_ERROR', 'O vencimento filtra revisões.');
    add(
      `(t.data->>'dueAt')::timestamptz${query.due === 'now' ? '<=' : '>'}?::timestamptz`,
      new Date(now).toISOString(),
    );
    if (query.due === 'now') add('t.planned_date<=?', await studyToday(tx, owner, now));
  }
  const joins =
    collection === 'materials'
      ? ' JOIN knowledge_references r ON r.owner_id=t.owner_id AND r.scope=t.scope AND r.id=t.reference_id'
      : '';
  if (collection === 'materials') where.push('r.deleted_at IS NULL');
  if (query.search) {
    const corpus =
      collection === 'materials'
        ? "r.title||' '||coalesce(t.data->>'course','')||' '||coalesce(t.data->>'module','')"
        : "coalesce(t.data->>'title','')||' '||coalesce(t.data->>'topic','')||' '||coalesce(t.data->>'result','')";
    for (const token of studySearchKey(query.search).split(/\s+/).filter(Boolean))
      add(`knowledge_search(${corpus}) LIKE ?`, '%' + token.replace(/[\\%_]/g, '\\$&') + '%');
  }
  const clause = where.join(' AND '),
    versionExpression = isHistory && collection !== 'replans' ? "''" : 't.version::text';
  const stats = (
      await tx.query<{ total: number; token: string }>(
        `SELECT count(*)::integer total,md5(coalesce(string_agg(t.id::text||':'||${versionExpression}${collection === 'materials' ? "||':'||r.version::text" : ''},',' ORDER BY t.id),'')) token FROM ${table} t${joins} WHERE ${clause}`,
        values,
      )
    ).rows[0],
    total = Number(stats.total);
  let offset = 0;
  const key = studyHash({ ...query, cursor: null });
  if (query.cursor) {
    try {
      const cursor = JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8'));
      if (cursor.token !== stats.token || cursor.key !== key)
        failStudy(
          'VERSION_CONFLICT',
          'Os registros deste recorte mudaram. Atualize a primeira página.',
        );
      if (!Number.isSafeInteger(cursor.offset) || cursor.offset < 0) throw Error();
      offset = cursor.offset;
    } catch (error) {
      if (error instanceof Error && 'code' in error) throw error;
      failStudy('VALIDATION_ERROR', 'Cursor de Estudos inválido.');
    }
  }
  const order =
    collection === 'reviews' && query.due === 'later'
      ? "(t.data->>'dueAt')::timestamptz,t.id"
      : collection === 'activities'
      ? 't.position,t.id'
      : collection === 'blocks'
        ? 't.date,t.id'
        : 't.created_at DESC,t.id';
  const extras =
    collection === 'materials'
      ? ',r.title reference_title'
      : collection === 'activities'
        ? ',EXISTS(SELECT 1 FROM study_block_activities b WHERE b.owner_id=t.owner_id AND b.activity_id=t.id) is_planned'
        : '';
  const rows = (
    await tx.query<StudyRow>(
      `SELECT t.*${extras} FROM ${table} t${joins} WHERE ${clause} ORDER BY ${order} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, query.id ? 1 : query.pageSize, offset],
    )
  ).rows;
  const items: StudiesRecord[] = [];
  for (const row of rows) {
    let data: Record<string, unknown> = isHistory ? { ...row.data, id: row.id } : studyEntity(row);
    if (collection === 'materials') data.referenceTitle = row.reference_title;
    if (collection === 'activities') data.planned = row.is_planned;
    if (collection === 'curricula') {
      const stats = (
        await tx.query<{ total: number; done: number; partial: number; unplanned: number }>(
          `SELECT count(*)::integer total,count(*) FILTER(WHERE a.status='done')::integer done,count(*) FILTER(WHERE a.status='partial')::integer partial,count(*) FILTER(WHERE a.status<>'done' AND NOT EXISTS(SELECT 1 FROM study_block_activities b WHERE b.owner_id=a.owner_id AND b.activity_id=a.id))::integer unplanned FROM study_activities a WHERE a.owner_id=$1 AND a.curriculum_id=$2 AND a.deleted_at IS NULL AND a.archived_at IS NULL`,
          [owner, row.id],
        )
      ).rows[0];
      data = {
        ...data,
        activityCount: stats.total,
        doneCount: stats.done,
        partialCount: stats.partial,
        unplannedCount: stats.unplanned,
      };
    }
    items.push(data as unknown as StudiesRecord);
  }
  if (collection === 'reviews' && items.length) {
    const context = await readReviewEligibilityContext(tx, owner, new Date(now));
    for (const item of items) {
      const review = item as StudyReview;
      review.eligibility = reviewEligibility(review, context);
    }
  }
  // EST-20: na leitura de um único cartão FSRS ativo, expõe a prévia do próximo intervalo por nota.
  if (collection === 'reviews' && query.id && items.length === 1) {
    const review = items[0] as StudyReview;
    if (review.mode === 'fsrs' && review.status === 'active' && review.fsrs) {
      try {
        review.nextIntervals = await previewFsrsIntervals(review.fsrs, new Date(now));
      } catch {
        // Estado de memória que não permite prévia não quebra a leitura do cartão.
      }
    }
  }
  return {
    items,
    total,
    revision,
    nextCursor:
      !query.id && offset + items.length < total
        ? Buffer.from(
            JSON.stringify({ key, token: stats.token, offset: offset + items.length }),
          ).toString('base64url')
        : null,
  };
}
export async function executeStudies(
  tx: Transaction,
  owner: string,
  command: StudiesCommand,
  nowInput: string | Date,
  revision: number,
  source: OperationSource = 'user',
  sub?: SubCommandRunner,
): Promise<StudiesExecutionResult> {
  personal(command.scope);
  const now = new Date(nowInput);
  if (command.type === 'studySettings.save') return saveStudySettings(tx, owner, command, now, source);
  if (command.type === 'studyActivity.schedule') return scheduleStudyActivity(tx, owner, command, now);
  if (command.type === 'studyCurriculum.create') return createCurriculum(tx, owner, command, now);
  if (command.type.startsWith('studyCurriculum.') || command.type === 'studyActivity.report' || command.type === 'studyActivity.delete')
    return executeCurriculum(tx, owner, command, now, revision, source, sub);
  if (command.type.startsWith('studySession.')) {
    const result = await executeStudySession(tx, owner, command, now, source);
    if (command.type === 'studySession.finish' && command.outcome) {
      if (!sub) failStudy('INVALID_STATE', 'Este resultado precisa do executor de operações.');
      const outcome = { ...command.outcome, sessionId: command.id };
      await tx.query('SAVEPOINT study_outcome');
      try {
        await sub!({ type: 'studyActivity.report', scope: 'pessoal', ...outcome });
        await tx.query('RELEASE SAVEPOINT study_outcome');
      } catch (error) {
        if (!(error instanceof DomainError)) throw error;
        await tx.query('ROLLBACK TO SAVEPOINT study_outcome');
        await tx.query('RELEASE SAVEPOINT study_outcome');
        const row = await studyLoad(tx, owner, 'study_sessions', command.id);
        await studySave(tx, owner, 'study_sessions', row, { ...row.data, outcome: { status: 'pending', error: { code: error.code, message: error.message }, request: outcome } }, {}, now);
      }
      result.after = studyEntity(await studyLoad(tx, owner, 'study_sessions', command.id));
    }
    return result;
  }
  if (command.type.startsWith('studyEvaluation.') || command.type.startsWith('studyReview.'))
    return executeStudyEvidence(tx, owner, command, now, source);
  const c = command as Extract<StudiesCommand, { type: `studyMaterial.${string}` }>,
    creating = c.type === 'studyMaterial.create',
    row = creating ? null : await studyLoad(tx, owner, 'study_materials', c.id, c.expectedVersion);
  let data = row?.data ?? {},
    columns: Record<string, unknown> = {},
    eventType: StudiesEvent;
  if (c.type === 'studyMaterial.create' || c.type === 'studyMaterial.update') {
    await studyParent(tx, owner, 'study_subjects', c.subjectId);
    const reference = await studyParent(tx, owner, 'knowledge_references', c.referenceId);
    if (row) {
      studyActive(row);
      if (row.subject_id !== c.subjectId || row.reference_id !== c.referenceId)
        failStudy(
          'INVALID_STATE',
          'O material conserva sua matéria e fonte. Crie outro vínculo para outra referência.',
        );
    }
    const duplicate = (
      await tx.query(
        "SELECT 1 FROM study_materials WHERE owner_id=$1 AND scope='pessoal' AND subject_id=$2 AND reference_id=$3 AND deleted_at IS NULL AND ($4::uuid IS NULL OR id<>$4::uuid)",
        [owner, c.subjectId, c.referenceId, row?.id ?? null],
      )
    ).rows;
    if (duplicate.length)
      failStudy(
        'DEPENDENCY_CONFLICT',
        'Esta fonte já está cadastrada na matéria. Edite o material existente.',
      );
    data = {
      subjectId: c.subjectId,
      referenceId: c.referenceId,
      course: c.course,
      module: c.module,
      pages: c.pages,
    };
    columns = { subject_id: c.subjectId, reference_id: c.referenceId };
    eventType = creating ? 'studyMaterial.created' : 'studyMaterial.updated';
  } else if (c.type === 'studyMaterial.archive') {
    columns.archived_at = now.toISOString();
    eventType = 'studyMaterial.archived';
  } else if (c.type === 'studyMaterial.restore') {
    await studyParent(tx, owner, 'study_subjects', row!.subject_id!);
    await studyParent(tx, owner, 'knowledge_references', row!.reference_id);
    columns.archived_at = null;
    eventType = 'studyMaterial.restored';
  } else {
    columns.deleted_at = now.toISOString();
    eventType = 'studyMaterial.deleted';
  }
  const after = row
    ? await studySave(tx, owner, 'study_materials', row, data, columns, now)
    : await studyInsert(tx, owner, 'study_materials', data, columns, now);
  return {
    entityId: after.id,
    projectId: null,
    eventType,
    before: row ? studyEntity<StudyMaterial>(row) : null,
    after: studyEntity<StudyMaterial>(after),
  };
}

async function readLastStudySession(tx: Queryable, owner: string) {
  const row = (
    await tx.query<{ id: string; subject_id: string; name: string; date: string; topic: string | null }>(
      `SELECT s.id,s.subject_id,u.name,s.date::text AS date,s.data->>'topic' AS topic
       FROM study_sessions s JOIN study_subjects u ON u.id=s.subject_id AND u.owner_id=s.owner_id
       WHERE s.owner_id=$1 AND s.scope='pessoal' AND s.status='completed' AND s.deleted_at IS NULL
       ORDER BY s.date DESC,s.updated_at DESC LIMIT 1`,
      [owner],
    )
  ).rows[0];
  return row
    ? { id: row.id, subjectId: row.subject_id, subjectName: row.name, topic: row.topic ?? '', date: row.date }
    : null;
}
