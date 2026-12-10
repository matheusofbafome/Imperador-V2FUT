import { randomUUID } from 'node:crypto';
import { classifyCardEdit } from './study-card-edit';
import type { Transaction } from '@electric-sql/pglite';
import type { OperationSource } from '@imperador/contracts';
import type {
  StudiesCommand,
  StudyEvaluation,
  StudyEvaluationInput,
  StudyReview,
  StudyReviewInput,
  StudyReviewGeneration,
  StudyReviewLog,
  StudiesEvent,
} from '@imperador/contracts/src/studies';
import { effectiveStudyConfig, readStudySettings } from './study-settings';
import { readReviewEligibilityContext, reviewEligibility } from './study-review-eligibility';
import { effectiveTimeZoneName } from './timezone';
import { studyPolicy, studyRestDay, studyToday } from './study-calendar';
import { createFsrsState, advanceFsrsState, fsrsPlannedDate } from './studies-fsrs';
import {
  failStudy,
  studyActive,
  studyEntity,
  studyInsert,
  studyLoad,
  studyParent,
  studySave,
  type StudiesExecutionResult,
} from './studies-storage';
import type { Queryable } from './read-model';
import { parseStudyEvaluationInput } from '@imperador/domain';

const evaluationInput = (c: StudyEvaluationInput): StudyEvaluationInput => ({
  ...(c.sessionId!==undefined?{sessionId:c.sessionId}:{}),
  ...(c.responses!==undefined?{responses:c.responses}:{}),
  ...(c.preparation!==undefined?{preparation:c.preparation}:{}),
  subjectId: c.subjectId,
  curriculumId: c.curriculumId,
  referenceId: c.referenceId,
  title: c.title,
  performedOn: c.performedOn,
  result: c.result,
  evidence: c.evidence,
  score: c.score,
  maxScore: c.maxScore,
  reviewTopics: c.reviewTopics,
  ...(c.phase ? { phase: c.phase } : {}),
  ...(c.kind ? { kind: c.kind } : {}),
  ...(c.topicWeights ? { topicWeights: c.topicWeights } : {}),
  ...(c.targetScore !== undefined ? { targetScore: c.targetScore } : {}),
  ...(c.questions != null ? { questions: c.questions, correct: c.correct } : {}),
  ...(c.difficulties ? { difficulties: c.difficulties } : {}),
});
const reviewInput = (c: StudyReviewInput): StudyReviewInput => ({
  ...(c.questionId!==undefined?{questionId:c.questionId}:{}),
  subjectId: c.subjectId,
  referenceId: c.referenceId,
  sessionId: c.sessionId,
  evaluationId: c.evaluationId,
  mode: c.mode,
  title: c.title,
  prompt: c.prompt,
  answer: c.answer,
  plannedDate: c.plannedDate,
  ...(c.cardType ? { cardType: c.cardType } : {}),
  ...(c.activityId !== undefined ? { activityId: c.activityId } : {}),
  ...(c.tags ? { tags: c.tags } : {}),
  ...(c.origin ? { origin: c.origin } : {}),
});
async function links(
  tx: Queryable,
  owner: string,
  subjectId: string | null,
  referenceId: string | null,
  sessionId: string | null,
  evaluationId: string | null,
) {
  await studyParent(tx, owner, 'study_subjects', subjectId);
  // EST-02: cartão sem matéria não se prende a avaliação (sempre tem matéria) e aceita sessão ainda não classificada ou já classificada depois.
  if (subjectId === null && evaluationId)
    failStudy('DEPENDENCY_CONFLICT', 'Uma avaliação pertence a uma matéria: escolha a matéria do cartão.');
  await studyParent(tx, owner, 'knowledge_references', referenceId);
  for (const [table, id] of [
    ['study_sessions', sessionId],
    ['study_evaluations', evaluationId],
  ] as const)
    if (id) {
      const row = await studyLoad(tx, owner, table, id);
      studyActive(row);
      if (subjectId !== null && row.subject_id !== subjectId)
        failStudy('DEPENDENCY_CONFLICT', 'A origem precisa pertencer à mesma matéria.');
      if (table === 'study_sessions' && row.status !== 'completed')
        failStudy('INVALID_STATE', 'A revisão deve se basear em uma sessão encerrada.');
    }
}
/** L1: hoje e descanso pela política salva (calendário único), sem sábado/domingo fixos. */
async function reviewDate(tx: Queryable, owner: string, date: string, now: Date) {
  const policy = await studyPolicy(tx, owner);
  if (date < (await studyToday(tx, owner, now)) || studyRestDay(policy, date))
    failStudy('VALIDATION_ERROR', 'Escolha uma data útil a partir de hoje.');
}
/**
 * F2 — transforma o que foi estudado (atividades relatadas ou de uma sessão encerrada) em cartões FSRS.
 * Atividades que já têm revisão aberta são puladas; nada existente é alterado.
 */
async function generateStudyReviews(
  tx: Transaction,
  owner: string,
  c: Extract<StudiesCommand, { type: 'studyReview.generate' }>,
  now: Date,
): Promise<StudiesExecutionResult> {
  await reviewDate(tx, owner, c.plannedDate, now);
  await studyParent(tx, owner, 'study_subjects', c.subjectId);
  let sessionActivities: string[] = [],
    session: Awaited<ReturnType<typeof studyLoad>> | null = null;
  if (c.sessionId) {
    session = await studyLoad(tx, owner, 'study_sessions', c.sessionId);
    studyActive(session);
    if ((session.subject_id ?? null) !== c.subjectId)
      failStudy('DEPENDENCY_CONFLICT', 'A sessão precisa pertencer à mesma matéria (ou ambas sem matéria).');
    if (session.status !== 'completed')
      failStudy('INVALID_STATE', 'Gere revisões a partir de uma sessão encerrada.');
    sessionActivities = (session.data.activityIds as string[] | undefined) ?? [];
  }
  const selected = c.activityIds.length ? c.activityIds : sessionActivities;
  const activities = selected.length
    ? (
        await tx.query<{
          id: string;
          status: string;
          data: Record<string, unknown>;
          curriculum_id: string;
          subject_id: string;
          curriculum_reference: string | null;
        }>(
          `SELECT a.id,a.status,a.data,a.curriculum_id,c.subject_id,c.reference_id curriculum_reference FROM study_activities a
           JOIN study_curricula c ON c.owner_id=a.owner_id AND c.id=a.curriculum_id
           WHERE a.owner_id=$1 AND a.scope='pessoal' AND a.id=ANY($2::uuid[]) AND a.deleted_at IS NULL AND c.deleted_at IS NULL`,
          [owner, selected],
        )
      ).rows
    : [];
  if (activities.length !== selected.length)
    failStudy('NOT_FOUND', 'Uma atividade escolhida não foi encontrada.');
  const ordered = selected.map((id) => activities.find((a) => a.id === id)!);
  for (const activity of ordered) {
    if (activity.subject_id !== c.subjectId)
      failStudy('DEPENDENCY_CONFLICT', 'As atividades precisam pertencer à mesma matéria.');
    if (!['done', 'partial'].includes(activity.status) && !sessionActivities.includes(activity.id))
      failStudy(
        'DEPENDENCY_CONFLICT',
        'Gere revisões apenas do que foi estudado: atividades relatadas ou da sessão encerrada.',
      );
  }
  const open = new Set(
    (
      await tx.query<{ key: string }>(
        `SELECT coalesce(data->>'activityId','session:'||coalesce(session_id::text,'')) AS key FROM study_reviews
         WHERE owner_id=$1 AND scope='pessoal' AND subject_id IS NOT DISTINCT FROM $2::uuid AND status<>'closed' AND archived_at IS NULL AND deleted_at IS NULL`,
        [owner, c.subjectId],
      )
    ).rows.map((row) => row.key),
  );
  const activeReference = async (id: string | null | undefined) => {
    if (!id) return null;
    const row = (
      await tx.query(
        "SELECT 1 FROM knowledge_references WHERE owner_id=$1 AND scope='pessoal' AND id=$2 AND archived_at IS NULL AND deleted_at IS NULL",
        [owner, id],
      )
    ).rows[0];
    return row ? id : null;
  };
  const drafts: Array<{ activityId: string | null; curriculumId: string | null; input: StudyReviewInput }> = [];
  const skipped: Array<{ activityId: string; title: string; reason: string }> = [];
  for (const activity of ordered) {
    const title = String(activity.data.title ?? 'Atividade estudada');
    if (open.has(activity.id)) {
      skipped.push({ activityId: activity.id, title, reason: 'Já tem revisão aberta.' });
      continue;
    }
    const pages = (activity.data.pages as number[] | undefined) ?? [];
    const references = (activity.data.referenceIds as string[] | undefined) ?? [];
    drafts.push({
      activityId: activity.id,
      curriculumId: activity.curriculum_id,
      input: {
        subjectId: c.subjectId,
        referenceId:
          (await activeReference(references[0])) ?? (await activeReference(activity.curriculum_reference)),
        sessionId: c.sessionId,
        evaluationId: null,
        mode: 'fsrs',
        title: Array.from(title).slice(0, 200).join(''),
        prompt: `Recupere sem consultar: ${title}${pages.length ? ` (p. ${pages.join(', ')})` : ''}`.slice(0, 4000),
        answer: String(activity.data.completedPart ?? '').slice(0, 8000),
        plannedDate: c.plannedDate,
      },
    });
  }
  if (!ordered.length && session) {
    if (open.has('session:' + session.id))
      failStudy('DEPENDENCY_CONFLICT', 'Esta sessão já tem uma revisão aberta.');
    const topic = String(session.data.topic ?? 'Sessão de estudo');
    drafts.push({
      activityId: null,
      curriculumId: (session.data.curriculumId as string | null) ?? null,
      input: {
        subjectId: c.subjectId,
        referenceId: await activeReference(session.reference_id),
        sessionId: session.id,
        evaluationId: null,
        mode: 'fsrs',
        title: Array.from(topic).slice(0, 200).join(''),
        prompt: `Recupere sem consultar: ${topic}`.slice(0, 4000),
        answer: String(session.data.note ?? '').slice(0, 8000),
        plannedDate: c.plannedDate,
      },
    });
  }
  if (!drafts.length)
    failStudy('DEPENDENCY_CONFLICT', 'Tudo o que foi escolhido já tem revisão aberta.');
  const created: StudyReview[] = [];
  const settings = await readStudySettings(tx, owner);
  for (const draft of drafts) {
    const fsrs = await createFsrsState(now, {
      desiredRetention: effectiveStudyConfig(settings, draft.input.subjectId).desiredRetention,
    });
    const row = await studyInsert(
      tx,
      owner,
      'study_reviews',
      {
        ...draft.input,
        activityId: draft.activityId,
        curriculumId: draft.curriculumId,
        status: 'active',
        fsrs,
        dueAt: fsrs.dueAt,
        repetitions: 0,
      },
      {
        subject_id: draft.input.subjectId,
        reference_id: draft.input.referenceId,
        session_id: draft.input.sessionId,
        evaluation_id: null,
        status: 'active',
        planned_date: draft.input.plannedDate,
      },
      now,
    );
    created.push(studyEntity<StudyReview>(row));
  }
  return {
    entityId: created[0].id,
    projectId: null,
    eventType: 'studyReview.generated',
    before: null,
    after: { created, skipped } satisfies StudyReviewGeneration,
  };
}
export async function executeStudyEvidence(
  tx: Transaction,
  owner: string,
  command: StudiesCommand,
  now: Date,
  source: OperationSource,
): Promise<StudiesExecutionResult> {
  if (command.type.startsWith('studyEvaluation.')) {
    const c = command as Extract<StudiesCommand, { type: `studyEvaluation.${string}` }>,
      creating = c.type === 'studyEvaluation.create';
    const row = creating
      ? null
      : await studyLoad(tx, owner, 'study_evaluations', c.id, c.expectedVersion);
    let data = row?.data ?? {},
      columns: Record<string, unknown> = {},
      eventType: StudiesEvent;
    if (c.type === 'studyEvaluation.create' || c.type === 'studyEvaluation.update') {
      const input = parseStudyEvaluationInput({...evaluationInput(c),
        ...(c.responses===undefined&&row?.data.responses!==undefined?{responses:row.data.responses}:{}),
        ...(c.preparation===undefined&&row?.data.preparation!==undefined?{preparation:row.data.preparation}:{}),
        ...(c.sessionId===undefined&&row?.data.sessionId!==undefined?{sessionId:row.data.sessionId}:{})});
      // EST-25: prova futura (planned) pode ter data futura; a realizada precisa ter acontecido.
      if (input.phase !== 'planned' && input.performedOn > (await studyToday(tx, owner, now)))
        failStudy('VALIDATION_ERROR', 'A avaliação precisa ter acontecido.');
      if (input.phase === 'planned' && row && row.data.phase !== 'planned')
        failStudy('INVALID_STATE', 'Uma avaliação já registrada não volta a ser planejada.');
      await studyParent(tx, owner, 'study_subjects', input.subjectId);
      await studyParent(tx, owner, 'knowledge_references', input.referenceId);
      if (row) {
        studyActive(row);
        if (row.subject_id !== input.subjectId)
          failStudy('INVALID_STATE', 'A avaliação conserva sua matéria original.');
      }
      if (input.curriculumId) {
        const curriculum = await studyLoad(tx, owner, 'study_curricula', input.curriculumId);
        studyActive(curriculum);
        if (curriculum.subject_id !== input.subjectId)
          failStudy(
            'DEPENDENCY_CONFLICT',
            'Avaliação e currículo precisam pertencer à mesma matéria.',
          );
      }
      if(input.sessionId){const session=await studyLoad(tx,owner,'study_sessions',input.sessionId);studyActive(session);if(session.subject_id!==input.subjectId||session.status!=='completed')failStudy('DEPENDENCY_CONFLICT','Vincule uma sessão concluída da mesma matéria; o tempo continua registrado somente nela.');}
      for(const question of input.responses??[])if(question.activityId){const activity=await studyLoad(tx,owner,'study_activities',question.activityId);studyActive(activity);const curriculum=await studyLoad(tx,owner,'study_curricula',String(activity.curriculum_id));if(curriculum.subject_id!==input.subjectId||(input.curriculumId&&activity.curriculum_id!==input.curriculumId))failStudy('DEPENDENCY_CONFLICT','A questão precisa referenciar uma atividade do currículo e da matéria da avaliação.');}
      if(row){const linked=(await tx.query<{question_id:string;activity_id:string|null}>(`SELECT data->>'questionId' question_id,data->>'activityId' activity_id FROM study_reviews WHERE owner_id=$1 AND evaluation_id=$2 AND data->>'questionId' IS NOT NULL AND deleted_at IS NULL`,[owner,row.id])).rows;const questions=new Map((input.responses??[]).map(q=>[q.id,q]));if(linked.some(q=>!questions.has(q.question_id)||(q.activity_id&&questions.get(q.question_id)!.activityId!==q.activity_id)))failStudy('DEPENDENCY_CONFLICT','Uma questão tem revisão vinculada. Preserve sua identidade e atividade ao retificar a avaliação.');}
      data = { ...input };
      columns = {
        subject_id: input.subjectId,
        curriculum_id: input.curriculumId,
        reference_id: input.referenceId,
      };
      eventType = creating ? 'studyEvaluation.created' : 'studyEvaluation.updated';
    } else if (c.type === 'studyEvaluation.archive') {
      columns.archived_at = now.toISOString();
      eventType = 'studyEvaluation.archived';
    } else {
      await studyParent(tx, owner, 'study_subjects', row!.subject_id!);
      columns.archived_at = null;
      eventType = 'studyEvaluation.restored';
    }
    const after = row
      ? await studySave(tx, owner, 'study_evaluations', row, data, columns, now)
      : await studyInsert(tx, owner, 'study_evaluations', data, columns, now);
    return {
      entityId: after.id,
      projectId: null,
      eventType,
      before: row ? studyEntity<StudyEvaluation>(row) : null,
      after: studyEntity<StudyEvaluation>(after),
    };
  }
  if (command.type === 'studyReview.generate') return generateStudyReviews(tx, owner, command, now);
  const c = command as Exclude<
    Extract<StudiesCommand, { type: `studyReview.${string}` }>,
    { type: 'studyReview.generate' }
  >;
  if (c.type === 'studyReview.create') {
    const input = reviewInput(c);
    await reviewDate(tx, owner, input.plannedDate, now);
    await links(tx, owner, input.subjectId, input.referenceId, input.sessionId, input.evaluationId);
      if(input.questionId){if(!input.evaluationId)failStudy('VALIDATION_ERROR','Escolha a avaliação de origem da questão.');const evaluation=await studyLoad(tx,owner,'study_evaluations',input.evaluationId!);const question=(evaluation.data.responses as Array<{id:string;activityId:string|null}>|undefined)?.find(q=>q.id===input.questionId);if(!question)failStudy('DEPENDENCY_CONFLICT','Questão não encontrada nesta avaliação.');if(input.activityId&&question!.activityId!==input.activityId)failStudy('DEPENDENCY_CONFLICT','A atividade da revisão difere da questão.');}
    if (
      input.evaluationId &&
      (
        await tx.query(
            "SELECT 1 FROM study_reviews WHERE owner_id=$1 AND scope='pessoal' AND evaluation_id=$2 AND (data->>'questionId') IS NOT DISTINCT FROM $3::text AND status<>'closed' AND archived_at IS NULL AND deleted_at IS NULL",
            [owner, input.evaluationId, input.questionId??null],
        )
      ).rows.length
    )
      failStudy('DEPENDENCY_CONFLICT', 'Esta avaliação já tem uma revisão aberta.');
    // EST-22: a atividade de origem é conferida, mas não limita o número de cartões sobre ela.
    let curriculumId: string | null = null;
    if (input.activityId) {
      const owner_ = (
        await tx.query<{ curriculum_id: string; subject_id: string }>(
          "SELECT a.curriculum_id,c.subject_id FROM study_activities a JOIN study_curricula c ON c.id=a.curriculum_id AND c.owner_id=a.owner_id WHERE a.owner_id=$1 AND a.id=$2 AND a.deleted_at IS NULL",
          [owner, input.activityId],
        )
      ).rows[0];
      if (!owner_ || owner_.subject_id !== input.subjectId)
        failStudy('DEPENDENCY_CONFLICT', 'A atividade não pertence a esta matéria.');
      curriculumId = owner_.curriculum_id;
    }
    const fsrs =
        input.mode === 'fsrs'
          ? await createFsrsState(now, {
              desiredRetention: effectiveStudyConfig(await readStudySettings(tx, owner), input.subjectId)
                .desiredRetention,
            })
          : null,
      data = {
        ...input,
        ...(curriculumId ? { curriculumId } : {}),
        // Sugestão de IA nunca nasce como fato acadêmico validado.
        validated: input.origin !== 'ai_suggestion',
        status: 'active',
        fsrs,
        dueAt: fsrs?.dueAt ?? input.plannedDate + 'T12:00:00.000Z',
        repetitions: 0,
      };
    const row = await studyInsert(
      tx,
      owner,
      'study_reviews',
      data,
      {
        subject_id: input.subjectId,
        reference_id: input.referenceId,
        session_id: input.sessionId,
        evaluation_id: input.evaluationId,
        status: 'active',
        planned_date: input.plannedDate,
      },
      now,
    );
    return {
      entityId: row.id,
      projectId: null,
      eventType: 'studyReview.created',
      before: null,
      after: studyEntity<StudyReview>(row),
    };
  }
  const row = await studyLoad(tx, owner, 'study_reviews', c.id, c.expectedVersion),
    before = studyEntity<StudyReview>(row),
    review = structuredClone(before);
  let columns: Record<string, unknown> = {},
    eventType: StudiesEvent,
    log: StudyReviewLog | undefined,
    algorithmLog: Record<string, unknown> | undefined;
  if (c.type === 'studyReview.archive') {
    columns.archived_at = now.toISOString();
    eventType = 'studyReview.archived';
  } else if (c.type === 'studyReview.restore') {
    await links(
      tx,
      owner,
      review.subjectId,
      review.referenceId,
      review.sessionId,
      review.evaluationId,
    );
    columns.archived_at = null;
    eventType = 'studyReview.restored';
  } else {
    studyActive(row);
    await links(
      tx,
      owner,
      review.subjectId,
      review.referenceId,
      review.sessionId,
      review.evaluationId,
    );
    if (c.type === 'studyReview.update') {
      const edit = classifyCardEdit(review, c);
      if (review.mode === 'fsrs' && review.repetitions > 0 && edit === 'substantial')
        failStudy(
          'INVALID_STATE',
          'Esta mudança altera o conceito do cartão. Crie um novo cartão e preserve o histórico de memória deste.',
        );
      // EST-23: correção, melhoria ou complemento preservam o estado de memória; guarda o texto anterior.
      if (edit !== 'none' && edit !== 'substantial' && review.repetitions > 0)
        review.contentEdits = [
          ...(review.contentEdits ?? []),
          { at: now.toISOString(), kind: edit, prompt: review.prompt, answer: review.answer },
        ];
      // Only a content edit validates an AI suggestion; deferring its date is not a review.
      if (review.validated === false && edit !== 'none') review.validated = true;
      if (review.mode === 'fsrs' && !c.prompt.trim() && !c.answer.trim())
        failStudy('VALIDATION_ERROR', 'Cartão FSRS: preencha a pergunta ou o conteúdo (resposta).');
      await reviewDate(tx, owner, c.plannedDate, now);
      Object.assign(review, {
        title: c.title,
        prompt: c.prompt,
        answer: c.answer,
        plannedDate: c.plannedDate,
      });
      if (review.mode === 'manual') review.dueAt = c.plannedDate + 'T12:00:00.000Z';
      eventType = 'studyReview.updated';
    } else if (c.type === 'studyReview.state') {
      review.status = c.status;
      eventType = 'studyReview.state_changed';
    } else if (c.type === 'studyReview.record') {
      if (review.status !== 'active')
        failStudy('INVALID_STATE', 'Reative a revisão antes de registrar uma resposta.');
      const instant = new Date(c.reviewedAt);
      if (instant > now || instant.valueOf() < Date.parse(review.createdAt))
        failStudy('VALIDATION_ERROR', 'O instante real deve estar entre a criação e agora.');
      const eligibility = reviewEligibility(review, await readReviewEligibilityContext(tx, owner, instant));
      if (!eligibility.canReview) failStudy('INVALID_STATE', eligibility.message!);
      const prior = (
        await tx.query<{ created_at: Date | string; data: { reviewedAt: string } }>(
          "SELECT data,created_at FROM study_review_logs WHERE owner_id=$1 AND scope='pessoal' AND review_id=$2 ORDER BY (data->>'reviewedAt')::timestamptz DESC,created_at DESC,id DESC LIMIT 1",
          [owner, review.id],
        )
      ).rows[0];
      if (prior && instant.valueOf() <= Date.parse(prior.data.reviewedAt))
        failStudy('INVALID_STATE', 'A revisão precisa ocorrer depois da resposta anterior.');
      if (review.mode === 'fsrs') {
        if (c.rating === null || c.nextDate !== null || !review.fsrs)
          failStudy(
            'VALIDATION_ERROR',
            'No FSRS, informe a lembrança; a próxima data é calculada no servidor.',
          );
        const result = await advanceFsrsState(review.fsrs!, c.rating!, instant);
        review.fsrs = result.state;
        algorithmLog = result.log;
        review.dueAt = result.state.dueAt;
        review.plannedDate = fsrsPlannedDate(result.state.dueAt, await studyPolicy(tx, owner), await effectiveTimeZoneName(tx, owner));
      } else {
        if (c.rating !== null)
          failStudy('VALIDATION_ERROR', 'Uma revisão manual não recebe nota de algoritmo.');
        if (c.nextDate) {
          await reviewDate(tx, owner, c.nextDate, now);
          review.plannedDate = c.nextDate;
          review.dueAt = c.nextDate + 'T12:00:00.000Z';
        } else review.status = 'closed';
      }
      review.repetitions++;
      eventType = 'studyReview.recorded';
      log = {
        id: randomUUID(),
        reviewId: review.id,
        rating: c.rating,
        response: c.response,
        reviewedAt: instant.toISOString(),
        before,
        after: { ...review, version: review.version + 1, updatedAt: now.toISOString() },
        source,
      };
      await tx.query(
        "INSERT INTO study_review_logs(id,owner_id,scope,review_id,data,created_at) VALUES($1,$2,'pessoal',$3,$4::jsonb,$5)",
        [log.id, owner, review.id, JSON.stringify({ ...log, algorithmLog }), now.toISOString()],
      );
    } else return failStudy('VALIDATION_ERROR', 'Operação de revisão desconhecida.');
  }
  if (
    review.evaluationId &&
    review.status !== 'closed' &&
    columns.archived_at !== now.toISOString()
  ) {
    const conflict = (
      await tx.query(
        "SELECT 1 FROM study_reviews WHERE owner_id=$1 AND scope='pessoal' AND evaluation_id=$2 AND id<>$3 AND (data->>'questionId') IS NOT DISTINCT FROM $4::text AND status<>'closed' AND archived_at IS NULL AND deleted_at IS NULL",
        [owner, review.evaluationId, review.id, review.questionId ?? null],
      )
    ).rows;
    if (conflict.length)
      failStudy('DEPENDENCY_CONFLICT', 'Esta avaliação já tem outra revisão aberta.');
  }
  const after = await studySave(
    tx,
    owner,
    'study_reviews',
    row,
    review,
    { ...columns, status: review.status, planned_date: review.plannedDate },
    now,
  );
  return {
    entityId: row.id,
    projectId: null,
    eventType,
    before,
    after: { ...studyEntity<StudyReview>(after), ...(log ? { log } : {}) },
  };
}
