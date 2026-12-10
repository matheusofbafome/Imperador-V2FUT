import { randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type { OperationSource } from '@imperador/contracts';
import type {
  StudiesCommand,
  StudySession,
  StudySessionInput,
  StudiesEvent,
  StudySessionCorrection,
} from '@imperador/contracts/src/studies';
import { studyToday } from './study-calendar';
import {
  assertStudyProjectSubject,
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
import { assertAction } from './task-planning';

export async function assertSessionLinks(
  tx: Transaction,
  owner: string,
  input: StudySessionInput,
  historical = false,
): Promise<string | null> {
  if (input.subjectId) await studyParent(tx, owner, 'study_subjects', input.subjectId);
  await studyParent(tx, owner, 'knowledge_references', input.referenceId);
  let projectId: string | null = null;
  if (input.blockId) {
    const block = await studyLoad(tx, owner, 'study_blocks', input.blockId);
    studyActive(block);
    if ((!historical && block.status !== 'planned') || block.subject_id !== input.subjectId)
      failStudy('DEPENDENCY_CONFLICT', 'O bloco não está disponível nesta matéria.');
    const curriculum = await studyLoad(tx, owner, 'study_curricula', block.curriculum_id!);
    studyActive(curriculum);
    projectId = curriculum.project_id ?? null;
    await assertStudyProjectSubject(tx, owner, input.subjectId!, projectId);
    if (block.task_id && block.task_id !== input.taskId)
      failStudy('DEPENDENCY_CONFLICT', 'Preserve a tarefa vinculada ao bloco.');
    if (input.curriculumId && input.curriculumId !== block.curriculum_id)
      failStudy('DEPENDENCY_CONFLICT', 'Preserve o currículo vinculado ao bloco.');
    if (input.activityIds?.some((id) => !(block.data.activityIds as string[]).includes(id)))
      failStudy('DEPENDENCY_CONFLICT', 'A atividade não pertence ao bloco escolhido.');
  }
  if (input.curriculumId) {
    const curriculum = await studyLoad(tx, owner, 'study_curricula', input.curriculumId);
    studyActive(curriculum);
    if (curriculum.subject_id !== input.subjectId) failStudy('DEPENDENCY_CONFLICT', 'O currículo pertence a outra matéria.');
    projectId = curriculum.project_id ?? null;
    await assertStudyProjectSubject(tx, owner, input.subjectId!, projectId);
  }
  if (input.activityIds?.length) {
    const block = input.blockId ? await studyLoad(tx, owner, 'study_blocks', input.blockId) : null;
    const curriculumId = input.curriculumId ?? block?.curriculum_id;
    if (!curriculumId) failStudy('VALIDATION_ERROR', 'Escolha o currículo das atividades.');
    for (const id of input.activityIds) {
      const activity = await studyLoad(tx, owner, 'study_activities', id);
      studyActive(activity);
      if (activity.curriculum_id !== curriculumId) failStudy('DEPENDENCY_CONFLICT', 'A atividade pertence a outro currículo.');
    }
  }
  if (input.taskId) {
    const task = historical
      ? await studyLoad(tx, owner, 'tasks', input.taskId)
      : await studyParent(tx, owner, 'tasks', input.taskId);
    if (task!.study_subject_id && task!.study_subject_id !== input.subjectId)
      failStudy('DEPENDENCY_CONFLICT', 'A tarefa pertence a outra matéria.');
    if (projectId && task!.project_id !== projectId)
      failStudy('DEPENDENCY_CONFLICT', 'Tarefa e conteúdo pertencem a projetos diferentes.');
    projectId = task!.project_id ?? null;
    if (!historical) {
      await assertStudyProjectSubject(tx, owner, input.subjectId!, projectId);
      await assertAction(tx, owner, 'pessoal', input.taskId, false);
    }
  }
  return projectId;
}
const payload = (c: StudySessionInput): StudySessionInput => ({
  subjectId: c.subjectId,
  taskId: c.taskId,
  blockId: c.blockId,
  referenceId: c.referenceId,
  topic: c.topic,
  ...(c.curriculumId !== undefined ? { curriculumId: c.curriculumId } : {}),
  ...(c.activityIds !== undefined ? { activityIds: c.activityIds } : {}),
  ...(c.pomodoro !== undefined ? { pomodoro: c.pomodoro } : {}),
});
export const STUDY_HEARTBEAT_TOLERANCE_MS = 20 * 60_000;
function closeGap(session: StudySession, now: Date, forceRecovery = false) {
  if (session.status !== 'active' || !session.lastHeartbeatAt) return;
  const from = new Date(session.lastHeartbeatAt),
    delta = now.valueOf() - from.valueOf();
  if (delta < 0) failStudy('INVALID_STATE', 'O relógio retrocedeu. Recupere a sessão.');
  // L1 (A10): aba oculta é uso normal (PDF, vídeo, dicionário). O navegador espaça os pulsos, então
  // o intervalo pelo relógio do servidor é contado até 20 minutos; só além disso pede recuperação.
  if (forceRecovery || delta > STUDY_HEARTBEAT_TOLERANCE_MS) {
    session.status = 'recovery_required';
    session.resumedAt = null;
    session.recoveryFrom = from.toISOString();
    session.recoveryTo = now.toISOString();
    return;
  }
  const seconds = Math.floor(delta / 1000);
  if (seconds > 0) {
    const end = new Date(from.valueOf() + seconds * 1000).toISOString(),
      last = session.segments.at(-1);
    if (last?.measurement === 'measured' && last.endedAt === from.toISOString()) {
      last.endedAt = end;
      last.seconds += seconds;
    } else
      session.segments.push({
        id: randomUUID(),
        startedAt: from.toISOString(),
        endedAt: end,
        seconds,
        measurement: 'measured',
        note: '',
      });
    session.measuredSeconds += seconds;
    session.effectiveSeconds += seconds;
    session.lastHeartbeatAt = end;
  }
}
export async function executeStudySession(
  tx: Transaction,
  owner: string,
  command: StudiesCommand,
  now: Date,
  source: OperationSource,
): Promise<StudiesExecutionResult> {
  const c = command as Extract<StudiesCommand, { type: `studySession.${string}` }>,
    type = c.type;
  if (type === 'studySession.start' || type === 'studySession.record') {
    const input = payload(c),
      measured = type === 'studySession.start',
      projectId = await assertSessionLinks(tx, owner, input, !measured);
    if (
      measured &&
      (
        await tx.query(
          "SELECT 1 FROM study_sessions WHERE owner_id=$1 AND status IN ('active','paused','recovery_required') AND deleted_at IS NULL",
          [owner],
        )
      ).rows.length
    )
      failStudy('INVALID_STATE', 'Finalize ou descarte a sessão em andamento.');
    // Item 4: one measured execution per person (Pomodoro/Lazer included).
    if (
      measured &&
      (await tx.query<{ t: string | null }>("SELECT to_regclass('focus_executions')::text AS t")).rows[0]?.t &&
      (await tx.query("SELECT 1 FROM focus_executions WHERE owner_id=$1 AND status='active'", [owner])).rows.length
    )
      failStudy('INVALID_STATE', 'Há uma execução de foco ou lazer em andamento. Finalize-a antes de estudar.');
    const today = await studyToday(tx, owner, now),
      date = measured ? today : c.date;
    if (date > today)
      failStudy('VALIDATION_ERROR', 'Registre somente estudo já realizado.');
    const block = input.blockId ? await studyLoad(tx, owner, 'study_blocks', input.blockId) : null;
    const data = {
      ...input,
      curriculumId: block?.curriculum_id ?? input.curriculumId ?? null,
      activityIds: input.activityIds ?? block?.data.activityIds ?? [],
      date,
      status: measured ? 'active' : 'completed',
      measurementMode: measured ? 'measured' : 'reported',
      source,
      measuredSeconds: 0,
      confirmedSeconds: measured ? 0 : c.seconds,
      effectiveSeconds: measured ? 0 : c.seconds,
      startedAt: measured ? now.toISOString() : null,
      finishedAt: null,
      lastHeartbeatAt: measured ? now.toISOString() : null,
      resumedAt: measured ? now.toISOString() : null,
      pausedAt: null,
      recoveryFrom: null,
      recoveryTo: null,
      segments: [],
      note: measured ? '' : c.note,
      lastCorrectionId: null,
    };
    const row = await studyInsert(
      tx,
      owner,
      'study_sessions',
      data,
      {
        subject_id: input.subjectId,
        task_id: input.taskId,
        block_id: input.blockId,
        reference_id: input.referenceId,
        date,
        status: data.status,
      },
      now,
    );
    return {
      entityId: row.id,
      projectId,
      eventType: measured
        ? ('studySession.started' as StudiesEvent)
        : ('studySession.recorded' as StudiesEvent),
      before: null,
      after: studyEntity(row),
    };
  }
  const row = await studyLoad(tx, owner, 'study_sessions', c.id, c.expectedVersion),
    before = studyEntity<StudySession>(row),
    session = structuredClone(before);
  let eventType: StudiesEvent,
    projectId: string | null = null,
    correction: StudySessionCorrection | undefined;
  if (type === 'studySession.correct') {
    if (session.status !== 'completed')
      failStudy('INVALID_STATE', 'Apenas sessões encerradas podem ser retificadas.');
    if (c.previousCorrectionId !== session.lastCorrectionId)
      failStudy('VERSION_CONFLICT', 'A duração já foi corrigida. Reabra o histórico.');
    if (
      session.measurementMode === 'measured' &&
      session.startedAt &&
      session.finishedAt &&
      c.seconds > Math.ceil((Date.parse(session.finishedAt) - Date.parse(session.startedAt)) / 1000)
    )
      failStudy('VALIDATION_ERROR', 'A duração corrigida não cabe na sessão original.');
    correction = {
      id: randomUUID(),
      sessionId: session.id,
      previousCorrectionId: session.lastCorrectionId,
      previousSeconds: session.effectiveSeconds,
      seconds: c.seconds,
      reason: c.reason,
      source,
      createdAt: now.toISOString(),
    };
    await tx.query(
      "INSERT INTO study_session_corrections(id,owner_id,scope,session_id,data,created_at) VALUES($1,$2,'pessoal',$3,$4::jsonb,$5)",
      [correction.id, owner, session.id, JSON.stringify(correction), now.toISOString()],
    );
    session.effectiveSeconds = c.seconds;
    session.lastCorrectionId = correction.id;
    eventType = 'studySession.corrected';
  } else if (type === 'studySession.classify') {
    if (session.status === 'discarded')
      failStudy('INVALID_STATE', 'Sessão descartada não pode ser classificada.');
    if (session.blockId && c.subjectId !== session.subjectId)
      failStudy('DEPENDENCY_CONFLICT', 'A sessão vem de um bloco; preserve a matéria do bloco.');
    if (session.activityIds.length && (c.subjectId !== session.subjectId || (c.curriculumId !== undefined && c.curriculumId !== session.curriculumId)))
      failStudy('DEPENDENCY_CONFLICT', 'A sessão possui atividades registradas; preserve a matéria e o currículo de origem.');
    const next = {
      subjectId: c.subjectId,
      taskId: c.taskId,
      blockId: session.blockId,
      referenceId: c.referenceId,
      topic: c.topic,
      curriculumId: session.activityIds.length ? session.curriculumId : undefined,
      activityIds: session.activityIds,
    };
    projectId = await assertSessionLinks(tx, owner, next, true);
    // EST-02: currículo e projeto opcionais na classificação; sessão vinda de bloco preserva o currículo do bloco.
    let curriculumId = session.curriculumId ?? null;
    let linkedProject = session.projectId ?? null;
    if (!session.blockId) {
      if (c.curriculumId !== undefined) curriculumId = c.curriculumId;
      if (c.projectId !== undefined) linkedProject = c.projectId;
      if (!c.subjectId) {
        curriculumId = null;
        linkedProject = null;
      }
    }
    if (curriculumId && !session.blockId) {
      const curriculum = await studyLoad(tx, owner, 'study_curricula', curriculumId);
      studyActive(curriculum);
      if (curriculum.subject_id !== c.subjectId)
        failStudy('DEPENDENCY_CONFLICT', 'O currículo pertence a outra matéria.');
      if (curriculum.project_id && linkedProject && linkedProject !== curriculum.project_id)
        failStudy('DEPENDENCY_CONFLICT', 'Currículo e projeto escolhidos não combinam.');
      linkedProject = linkedProject ?? curriculum.project_id ?? null;
    }
    if (linkedProject) {
      await studyParent(tx, owner, 'projects', linkedProject);
      if (projectId && projectId !== linkedProject)
        failStudy('DEPENDENCY_CONFLICT', 'A tarefa pertence a outro projeto.');
    }
    projectId = projectId ?? linkedProject;
    Object.assign(session, {
      subjectId: c.subjectId,
      taskId: c.taskId,
      referenceId: c.referenceId,
      topic: c.topic,
      curriculumId,
      projectId: linkedProject,
    });
    eventType = 'studySession.classified';
  } else {
    if (session.status === 'completed' || session.status === 'discarded')
      failStudy('INVALID_STATE', 'Esta sessão já foi encerrada.');
    if (type === 'studySession.heartbeat') {
      if (session.status !== 'active')
        failStudy('INVALID_STATE', 'A sessão não está contando tempo.');
      closeGap(session, now);
      eventType = 'studySession.heartbeat' as StudiesEvent;
    } else if (type === 'studySession.pause') {
      if (session.status !== 'active') failStudy('INVALID_STATE', 'A sessão já está pausada.');
      closeGap(session, now);
      if (session.status === 'active') {
        session.status = 'paused';
        session.pausedAt = now.toISOString();
        session.resumedAt = null;
      }
      eventType = 'studySession.paused' as StudiesEvent;
    } else if (type === 'studySession.recover') {
      closeGap(session, now, true);
      eventType = 'studySession.recovered';
    } else if (type === 'studySession.confirmRecovery') {
      if (session.status !== 'recovery_required' || !session.recoveryFrom || !session.recoveryTo)
        failStudy('INVALID_STATE', 'Não existe intervalo incerto para confirmar.');
      if (
        c.seconds >
        Math.floor((Date.parse(session.recoveryTo!) - Date.parse(session.recoveryFrom!)) / 1000)
      )
        failStudy(
          'VALIDATION_ERROR',
          'Confirme somente o tempo realizado dentro do intervalo incerto.',
        );
      if (c.seconds > 0)
        session.segments.push({
          id: randomUUID(),
          startedAt: session.recoveryFrom!,
          endedAt: session.recoveryTo!,
          seconds: c.seconds,
          measurement: 'confirmed',
          note: c.note,
        });
      session.confirmedSeconds += c.seconds;
      session.effectiveSeconds += c.seconds;
      session.recoveryFrom = null;
      session.recoveryTo = null;
      session.status = 'paused';
      session.pausedAt = now.toISOString();
      session.resumedAt = null;
      session.lastHeartbeatAt = null;
      eventType = 'studySession.recovery_confirmed';
    } else if (type === 'studySession.resume') {
      if (session.status !== 'paused')
        failStudy('INVALID_STATE', 'Resolva o intervalo incerto antes de retomar.');
      projectId = await assertSessionLinks(tx, owner, session);
      session.status = 'active';
      session.pausedAt = null;
      session.resumedAt = now.toISOString();
      session.lastHeartbeatAt = now.toISOString();
      eventType = 'studySession.resumed' as StudiesEvent;
    } else if (type === 'studySession.finish') {
      closeGap(session, now);
      if (session.status === 'recovery_required')
        failStudy('INVALID_STATE', 'Recupere o intervalo incerto antes de encerrar.');
      if (session.effectiveSeconds < 1)
        failStudy('INVALID_STATE', 'A sessão ainda não contém tempo realizado.');
      session.status = 'completed';
      session.pausedAt = null;
      session.resumedAt = null;
      session.finishedAt = now.toISOString();
      session.lastHeartbeatAt = null;
      session.note = c.note;
      eventType = 'studySession.finished';
    } else if (type === 'studySession.discard') {
      session.status = 'discarded';
      session.pausedAt = null;
      session.resumedAt = null;
      session.finishedAt = now.toISOString();
      session.lastHeartbeatAt = null;
      session.recoveryFrom = null;
      session.recoveryTo = null;
      eventType = 'studySession.discarded';
    } else return failStudy('VALIDATION_ERROR', 'Operação de sessão desconhecida.');
  }
  const after = await studySave(
    tx,
    owner,
    'study_sessions',
    row,
    session,
    {
      status: session.status,
      ...(type === 'studySession.classify'
        ? { subject_id: session.subjectId, task_id: session.taskId, reference_id: session.referenceId }
        : {}),
    },
    now,
  );
  return {
    entityId: row.id,
    projectId,
    eventType,
    before,
    after: { ...studyEntity<StudySession>(after), ...(correction ? { correction } : {}) },
  };
}
