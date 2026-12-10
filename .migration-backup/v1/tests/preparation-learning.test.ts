import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import type {
  Command,
  CurriculumActivity,
  PreparedTask,
  ProjectPreparationDraft,
  ProjectPreparationPreview,
  Scope,
  StudyBlock,
  StudyCurriculum,
  StudyPage,
  StudySession,
} from '@imperador/contracts';
import { DomainError, emptyTaskDetails } from '@imperador/domain';
import { createStore } from '../apps/api/src/store';

const scope = 'pessoal' as const;
const errorCode = (code: string) => (error: unknown) =>
  error instanceof DomainError && error.code === code;
const details = {
  criteria: 'Resultado verificável',
  description: '',
  lifecycle: 'active' as const,
  targetPrecision: 'none' as const,
  targetValue: null,
};
const draft = (name = 'Novo projeto sintético'): ProjectPreparationDraft => ({
  project: { name, outcome: 'Resultado independente', details: { ...details } },
  stages: [],
  milestones: [],
  template: null,
  tasks: [],
  followups: [],
  relations: [],
  references: [],
  subjects: [],
  studyPrograms: [],
});
function plannedTask(
  date = '2030-02-04',
  time = '10:15',
  minutes: number | null = 30,
): PreparedTask {
  const { waitingReason: _reason, archivedAt: _archived, ...planning } = emptyTaskDetails();
  return {
    clientRef: 'first_task',
    title: 'Primeira ação',
    stageRef: null,
    dueDate: date,
    priority: 'normal',
    estimateMinutes: minutes,
    parentRef: null,
    dependencies: [],
    checklist: [],
    planning: { ...planning, plannedDate: date, plannedTime: time },
    subjectRef: null,
  };
}
const review = (preview: ProjectPreparationPreview) => ({
  revision: preview.revision,
  draftHash: preview.draftHash,
  reviewDay: preview.reviewDay,
  acknowledgedWarningIds: preview.warnings.map((warning) => warning.id),
});
async function fixture(t: TestContext) {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-preparation-learning-'));
  let time = new Date('2030-02-04T08:00:00Z');
  const store = await createStore({ dataDir: directory, clock: () => time });
  t.after(async () => {
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-preparation-learning-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const owner = store.owner.id;
  const run = (command: Command, operationId: string = randomUUID()) =>
    store.execute(owner, { operationId, command });
  const state = (which: Scope = scope) => store.getState(owner, which);
  const subjectId = (
    await run({ type: 'subject.create', scope, name: 'Tema da fixture', objective: 'Aprender' })
  ).receipt.entityId;
  const projectId = (
    await run({
      type: 'project.create',
      scope,
      name: 'Projeto da fixture',
      outcome: 'Estudar',
      details,
    })
  ).receipt.entityId;
  await run({ type: 'subject.project.link', scope, subjectId, projectId, expectedVersion: 1 });
  const query = <T>(collection: string, extra: Record<string, unknown> = {}) =>
    store.queryStudies(owner, scope, { collection, ...extra }) as Promise<StudyPage<T>>;
  const preview = (value: ProjectPreparationDraft, which: Scope = scope) =>
    store.previewProjectPreparation(owner, which, value);
  const prepare = (
    value: ProjectPreparationDraft,
    preview: ProjectPreparationPreview,
    operationId: string = randomUUID(),
    which: Scope = scope,
  ) =>
    run(
      { type: 'project.prepare', scope: which, draft: value, review: review(preview) },
      operationId,
    );
  const reserve = async (
    date = '2030-02-04',
    time: string | null = '10:00',
    minutes: number | null = 60,
  ) => {
    const curriculumId = (
      await run({
        type: 'studyCurriculum.create',
        scope,
        subjectId,
        projectId,
        referenceId: null,
        title: `Conteúdo ${date}`,
        sourceHash: null,
        activities: [
          {
            title: 'Primeiro conteúdo',
            kind: 'lesson',
            pages: [],
            referenceIds: [],
            originalDate: null,
          },
        ],
      })
    ).receipt.entityId;
    const activity = (await query<CurriculumActivity>('activities', { curriculumId })).items[0];
    const request = {
      curriculumId,
      expectedVersion: 1,
      moves: [{ activityIds: [activity.id], date, time, minutes }],
    };
    const plan = await store.previewStudies(owner, scope, { kind: 'replan', request });
    await run({
      type: 'studyCurriculum.replan',
      scope,
      ...request,
      fingerprint: plan.fingerprint,
      expectedRevision: plan.revision,
    });
    return { curriculumId, activityId: activity.id };
  };
  const programDraft = (): ProjectPreparationDraft => ({
    ...draft('Programa sintético'),
    subjects: [
      { clientRef: 'new_subject', kind: 'new', input: { name: 'Novo tema', objective: 'Prática' } },
    ],
    studyPrograms: [
      {
        clientRef: 'new_program',
        subjectRef: 'new_subject',
        title: 'Prática nova',
        stageRef: null,
        goal: 'Revisar',
        startDate: '2030-02-04',
        endDate: '2030-02-05',
        weekdays: [1, 2],
        minutes: 30,
        time: '10:15',
      },
    ],
  });
  return {
    store,
    owner,
    run,
    state,
    query,
    preview,
    prepare,
    reserve,
    programDraft,
    subjectId,
    projectId,
    advance(seconds: number) {
      time = new Date(time.getTime() + seconds * 1000);
    },
  };
}

test('preparação mantém a revisão global e não é alterada por pulsos leves de sessão após a prévia', async (t) => {
  const f = await fixture(t);
  const sessionId = (
    await f.run({
      type: 'studySession.start',
      scope,
      subjectId: f.subjectId,
      taskId: null,
      blockId: null,
      referenceId: null,
      topic: 'Sessão independente',
    })
  ).receipt.entityId;
  const session = async () => (await f.query<StudySession>('sessions', { id: sessionId })).items[0];
  const pulse = async () => {
    f.advance(10);
    return f.run({
      type: 'studySession.heartbeat',
      scope,
      id: sessionId,
      expectedVersion: (await session()).version,
    });
  };
  const value = draft();
  value.tasks = [plannedTask('2030-02-04', '14:00')];
  const p = await f.preview(value);
  await pulse();
  const heartbeat = await pulse();
  assert.equal(heartbeat.receipt.revision, p.revision, 'pulso leve: revisão intacta');
  const operationId = randomUUID();
  const saved = await f.prepare(value, p, operationId);
  assert.equal(saved.receipt.revision, p.revision + 1);
  assert.equal(saved.event.revision, saved.receipt.revision);
  assert.equal(saved.receipt.preparation?.firstTaskId, saved.receipt.preparation?.tasks.first_task);
  assert.equal((await f.state()).tasks.length, 1);
  assert.equal((await session()).status, 'active');
  await pulse();
  const replay = await f.prepare(value, p, operationId);
  assert.deepEqual(replay, { ...saved, receipt: { ...saved.receipt, replayed: true } });
  assert.equal((await f.state()).tasks.length, 1);

  const next = draft('Outra preparação');
  const beforePause = await f.preview(next);
  await pulse();
  await f.run({
    type: 'studySession.pause',
    scope,
    id: sessionId,
    expectedVersion: (await session()).version,
  });
  const unchanged = await f.state();
  const rejectedId = randomUUID();
  await assert.rejects(f.prepare(next, beforePause, rejectedId), errorCode('VERSION_CONFLICT'));
  assert.deepEqual(await f.state(), unchanged);
  assert.equal(await f.store.getReceipt(f.owner, scope, rejectedId), null);
});

test('bloco novo invalida a prévia antiga e a prévia atual aponta a colisão sem gravar parte do projeto', async (t) => {
  const f = await fixture(t);
  const value = draft();
  value.tasks = [plannedTask()];
  value.stages = [{ clientRef: 'stage', name: 'Organização' }];
  const clean = await f.preview(value);
  assert.deepEqual(clean.conflicts, []);
  await f.reserve();
  const unchanged = await f.state();
  const previousBlocks = await f.query<StudyBlock>('blocks');
  const staleId = randomUUID();
  await assert.rejects(f.prepare(value, clean, staleId), errorCode('VERSION_CONFLICT'));
  assert.equal(await f.store.getReceipt(f.owner, scope, staleId), null);
  const current = await f.preview(value);
  assert.ok(
    current.conflicts.some(
      (conflict) => conflict.code === 'STUDY_RESERVATION' && conflict.clientRef === 'first_task',
    ),
  );
  assert.deepEqual(await f.state(), unchanged);
  const blockedId = randomUUID();
  await assert.rejects(f.prepare(value, current, blockedId), errorCode('DEPENDENCY_CONFLICT'));
  assert.equal(await f.store.getReceipt(f.owner, scope, blockedId), null);
  assert.deepEqual(await f.state(), unchanged);
  assert.deepEqual(await f.query<StudyBlock>('blocks'), previousBlocks);

  value.tasks = [plannedTask('2030-02-04', '11:00')];
  const adjacent = await f.preview(value);
  assert.deepEqual(adjacent.conflicts, []);
  await f.prepare(value, adjacent);
  assert.equal((await f.state()).tasks[0].plannedTime, '11:00');
});

test('prévia compara a recorrência futura, e não apenas a primeira prática gerada', async (t) => {
  const f = await fixture(t);
  await f.reserve('2030-02-05');
  const value = f.programDraft();
  const p = await f.preview(value);
  assert.equal(p.occurrences[0].dueDate, '2030-02-04');
  assert.ok(
    p.conflicts.some(
      (conflict) => conflict.clientRef === 'new_program' && /2030-02-05/.test(conflict.message),
    ),
  );
  const unchanged = await f.state();
  const operationId = randomUUID();
  await assert.rejects(f.prepare(value, p, operationId), errorCode('DEPENDENCY_CONFLICT'));
  assert.deepEqual(await f.state(), unchanged);
  assert.equal(await f.store.getReceipt(f.owner, scope, operationId), null);
  assert.equal(unchanged.studyPrograms.length, 0);

  value.project.details = { ...details, targetPrecision: 'day', targetValue: '2030-02-04' };
  const bounded = await f.preview(value);
  assert.deepEqual(bounded.conflicts, []);
  assert.ok(bounded.warnings.some((warning) => warning.code === 'PROGRAM_TARGET_BOUNDARY'));
  await f.prepare(value, bounded);
  assert.equal((await f.state()).studyPrograms.length, 1);
  assert.equal((await f.state()).tasks[0].plannedDate, '2030-02-04');
});

test('arquivo e pausa suspendem reservas de blocos sem alterar sua data nem inventar duração', async (t) => {
  const f = await fixture(t);
  const { curriculumId } = await f.reserve();
  const value = draft();
  value.tasks = [plannedTask()];
  const hasConflict = async () =>
    (await f.preview(value)).conflicts.some((item) => item.code === 'STUDY_RESERVATION');
  assert.equal(await hasConflict(), true);
  const curriculum = async () =>
    (await f.query<StudyCurriculum>('curricula', { id: curriculumId, archived: 'all' })).items[0];
  await f.run({
    type: 'studyCurriculum.archive',
    scope,
    id: curriculumId,
    expectedVersion: (await curriculum()).version,
  });
  assert.equal(await hasConflict(), false);
  await f.run({
    type: 'studyCurriculum.restore',
    scope,
    id: curriculumId,
    expectedVersion: (await curriculum()).version,
  });
  assert.equal(await hasConflict(), true);
  const project = () =>
    f.state().then((state) => state.projects.find((item) => item.id === f.projectId)!);
  await f.run({
    type: 'project.configure',
    scope,
    projectId: f.projectId,
    expectedVersion: (await project()).version,
    ...details,
    lifecycle: 'paused',
  });
  assert.equal(await hasConflict(), false);
  await f.run({
    type: 'project.configure',
    scope,
    projectId: f.projectId,
    expectedVersion: (await project()).version,
    ...details,
  });
  assert.equal(await hasConflict(), true);
  assert.equal((await f.query<StudyBlock>('blocks', { curriculumId })).items[0].date, '2030-02-04');

  // Sem duração conhecida o domínio não aceita horário: o bloco fica só na data.
  const unknown = await f.reserve('2030-02-05', null, null);
  value.tasks = [plannedTask('2030-02-05')];
  assert.equal(await hasConflict(), false);
  const block = (await f.query<StudyBlock>('blocks', { curriculumId: unknown.curriculumId }))
    .items[0];
  assert.equal(block.remainingMinutes, null);
  assert.equal(block.reservedMinutes, null);
  value.tasks = [plannedTask('2030-02-04', '10:15', null)];
  assert.equal(await hasConflict(), false);
});

test('relato parcial conserva a reserva original e o âmbito profissional não herda blocos pessoais', async (t) => {
  const f = await fixture(t);
  const { curriculumId, activityId } = await f.reserve();
  const curriculum = (await f.query<StudyCurriculum>('curricula', { id: curriculumId })).items[0];
  await f.run({
    type: 'studyActivity.report',
    scope,
    curriculumId,
    expectedVersion: curriculum.version,
    activityIds: [activityId],
    status: 'partial',
    performedOn: '2030-02-04',
    completedPart: 'Parte lida',
    pendingPart: 'Exercícios',
    note: '',
    correctsReportId: null,
  });
  const block = (await f.query<StudyBlock>('blocks', { curriculumId })).items[0];
  assert.equal(block.remainingMinutes, null);
  assert.equal(block.reservedMinutes, 60);
  const value = draft();
  value.tasks = [plannedTask()];
  assert.ok((await f.preview(value)).conflicts.some((item) => item.code === 'STUDY_RESERVATION'));
  const professional = await f.preview(value, 'profissional');
  assert.deepEqual(professional.conflicts, []);
  const saved = await f.prepare(value, professional, randomUUID(), 'profissional');
  const ids = saved.receipt.preparation;
  assert.ok(ids?.firstTaskId);
  const personal = await f.state();
  const work = await f.state('profissional');
  assert.equal(personal.tasks.length, 0);
  assert.equal(work.tasks.length, 1);
  assert.equal(work.tasks[0].id, ids.firstTaskId);
  assert.ok(work.projects.some((item) => item.id === ids.projectId));
  assert.ok(!personal.projects.some((item) => item.id === ids.projectId));
});
