import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep, basename } from 'node:path';
import test, { type TestContext } from 'node:test';
import type {
  Command,
  StudyCurriculum,
  StudyPage,
  StudySession,
  StudyOverview,
  CurriculumActivity,
  KnowledgeSyncPreview,
} from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { createStore } from '../apps/api/src/store';

const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;
async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-learning-integration-'));
  let time = new Date('2030-02-04T10:00:00Z');
  const store = await createStore({ dataDir: directory, clock: () => time });
  t.after(async () => {
    await store.close();
    assert.ok(
      resolve(directory).startsWith(resolve(tmpdir()) + sep) &&
        basename(directory).startsWith('imperador-learning-integration-'),
    );
    await rm(directory, { recursive: true, force: true });
  });
  const run = (command: Command) =>
    store.execute(store.owner.id, { operationId: randomUUID(), command });
  const state = () => store.getState(store.owner.id, 'pessoal');
  const projectId = (
    await run({
      type: 'project.create',
      scope: 'pessoal',
      name: 'Pesquisa sintética',
      outcome: 'Demonstração',
      details: {
        criteria: 'Evidência conferida',
        description: '',
        lifecycle: 'active',
        targetPrecision: 'none',
        targetValue: null,
      },
    })
  ).receipt.entityId;
  const subjectId = (
    await run({
      type: 'subject.create',
      scope: 'pessoal',
      name: 'Tema sintético',
      objective: 'Estudar com evidência',
    })
  ).receipt.entityId;
  await run({
    type: 'subject.project.link',
    scope: 'pessoal',
    subjectId,
    projectId,
    expectedVersion: (await state()).subjects.find((s) => s.id === subjectId)!.version,
  });
  const referenceId = (
    await run({
      type: 'reference.create',
      scope: 'pessoal',
      title: 'Fonte sintética',
      kind: 'text',
      locator: 'Edição 1',
      excerpt: 'Conteúdo',
      provenance: 'Fixture',
      atenaAllowed: false,
    })
  ).receipt.entityId;
  const taskId = (
    await run({
      type: 'task.create',
      scope: 'pessoal',
      projectId,
      title: 'Prática sintética',
      dueDate: '2030-02-04',
    })
  ).receipt.entityId;
  await run({
    type: 'task.study',
    scope: 'pessoal',
    taskId,
    expectedVersion: (await state()).tasks.find((x) => x.id === taskId)!.version,
    subjectId,
  });
  return {
    store,
    run,
    state,
    projectId,
    subjectId,
    referenceId,
    taskId,
    advance: (seconds: number) => {
      time = new Date(time.getTime() + seconds * 1000);
    },
  };
}

test('currículo participa da revisão formal; conclusão reconhece pendências sem concluir atividades', async (t) => {
  const f = await fixture(t);
  await f.run({
    type: 'task.state',
    scope: 'pessoal',
    taskId: f.taskId,
    expectedVersion: (await f.state()).tasks[0].version,
    status: 'cancelled',
    waitingReason: '',
  });
  const created = await f.run({
    type: 'studyCurriculum.create',
    scope: 'pessoal',
    subjectId: f.subjectId,
    projectId: f.projectId,
    referenceId: f.referenceId,
    title: 'Sequência de conteúdo',
    sourceHash: null,
    activities: [
      {
        title: 'Ler introdução',
        kind: 'reading',
        pages: [1],
        referenceIds: [f.referenceId],
        originalDate: null,
      },
    ],
  });
  const review = await f.store.getProjectReview(f.store.owner.id, 'pessoal', f.projectId);
  assert.deepEqual(review.continuing.curricula, [
    { id: created.receipt.entityId, title: 'Sequência de conteúdo', pendingActivities: 1 },
  ]);
  const command: Command = {
    type: 'project.complete',
    scope: 'pessoal',
    projectId: f.projectId,
    expectedVersion: review.projectVersion,
    reviewRevision: review.revision,
    criteriaChecked: true,
    evidence: 'Resultado verificado',
    acknowledgePending: false,
  };
  await assert.rejects(f.run(command), code('DEPENDENCY_CONFLICT'));
  await f.run({ ...command, acknowledgePending: true });
  const curricula = (await f.store.queryStudies(f.store.owner.id, 'pessoal', {
    collection: 'curricula',
    id: created.receipt.entityId,
  })) as StudyPage<StudyCurriculum>;
  assert.equal(curricula.items[0].doneCount, 0);
});

test('fontes, matérias e projetos com evidências conservam identidade e recusam exclusão operacional', async (t) => {
  const f = await fixture(t);
  await f.run({
    type: 'studyCurriculum.create',
    scope: 'pessoal',
    subjectId: f.subjectId,
    projectId: f.projectId,
    referenceId: f.referenceId,
    title: 'Conteúdo vinculado',
    sourceHash: null,
    activities: [],
  });
  const s = await f.state();
  await assert.rejects(
    f.run({
      type: 'reference.delete',
      scope: 'pessoal',
      referenceId: f.referenceId,
      expectedVersion: s.references[0].version,
    }),
    code('DEPENDENCY_CONFLICT'),
  );
  await assert.rejects(
    f.run({
      type: 'subject.delete',
      scope: 'pessoal',
      subjectId: f.subjectId,
      expectedVersion: s.subjects[0].version,
    }),
    code('DEPENDENCY_CONFLICT'),
  );
  await assert.rejects(
    f.run({
      type: 'subject.project.unlink',
      scope: 'pessoal',
      subjectId: f.subjectId,
      expectedVersion: s.subjects[0].version,
      projectId: f.projectId,
    }),
    code('DEPENDENCY_CONFLICT'),
  );
  await f.run({
    type: 'reference.archive',
    scope: 'pessoal',
    referenceId: f.referenceId,
    expectedVersion: s.references[0].version,
  });
  assert.ok((await f.state()).references[0].archivedAt);
  assert.equal((await f.state()).references[0].id, f.referenceId);
});

test('sessão impede ruptura do vínculo; prioridade continua editável e encerrar não conclui tarefa', async (t) => {
  const f = await fixture(t);
  const initial = await f.state();
  const batch = await f.run({
    type: 'task.batch',
    scope: 'pessoal',
    items: [{ taskId: f.taskId, expectedVersion: initial.tasks[0].version }],
    patch: { priority: 'high' },
  });
  const started = await f.run({
    type: 'studySession.start',
    scope: 'pessoal',
    subjectId: f.subjectId,
    taskId: f.taskId,
    blockId: null,
    referenceId: f.referenceId,
    topic: 'Ler com atenção',
  });
  const sessionId = started.receipt.entityId;
  const s = await f.state();
  await assert.rejects(
    f.run({
      type: 'task.archive',
      scope: 'pessoal',
      taskId: f.taskId,
      expectedVersion: s.tasks[0].version,
    }),
    code('INVALID_STATE'),
  );
  const review = await f.store.getProjectReview(f.store.owner.id, 'pessoal', f.projectId);
  await assert.rejects(
    f.run({
      type: 'project.archive',
      scope: 'pessoal',
      projectId: f.projectId,
      expectedVersion: review.projectVersion,
      reviewRevision: review.revision,
    }),
    code('INVALID_STATE'),
  );
  // TAR-09: o desfazer reverte só o campo intocado (prioridade) e preserva o vínculo da sessão;
  // a mudança de vínculo posterior não bloqueia desfazer campos que não foram alterados.
  await f.run({
    type: 'task.batch.undo',
    scope: 'pessoal',
    batchId: batch.receipt.entityId,
    expectedVersion: 1,
  });
  const afterUndo = await f.state();
  await f.run({
    type: 'task.batch',
    scope: 'pessoal',
    items: [{ taskId: f.taskId, expectedVersion: afterUndo.tasks[0].version }],
    patch: { priority: 'low' },
  });
  f.advance(10);
  const getSession = async () =>
    (
      (await f.store.queryStudies(f.store.owner.id, 'pessoal', {
        collection: 'sessions',
        id: sessionId,
      })) as StudyPage<StudySession>
    ).items[0];
  await f.run({
    type: 'studySession.heartbeat',
    scope: 'pessoal',
    id: sessionId,
    expectedVersion: (await getSession()).version,
  });
  f.advance(5);
  await f.run({
    type: 'studySession.finish',
    scope: 'pessoal',
    id: sessionId,
    expectedVersion: (await getSession()).version,
    note: 'Registro encerrado conscientemente',
  });
  assert.equal((await getSession()).status, 'completed');
  assert.equal((await f.state()).tasks[0].status, 'open');
  assert.ok((await getSession()).effectiveSeconds > 0);
  const feed = await f.store.getEvents(f.store.owner.id, 'pessoal');
  assert.equal(
    feed.items.some((e) => e.type === 'studySession.heartbeat'),
    false,
  );
  assert.deepEqual(feed.items.find((e) => e.type === 'studySession.finished')?.record, {
    type: 'session',
    id: sessionId,
    label: 'Ler com atenção',
  });
  assert.deepEqual(feed.items.find((e) => e.type === 'reference.created')?.record, {
    type: 'reference',
    id: f.referenceId,
    label: 'Fonte sintética',
  });
});

test('reservas de estudo valem nos dois sentidos: detalhe, lote, programa e restauração são atômicos', async (t) => {
  const f = await fixture(t),
    scope = 'pessoal' as const;
  await f.run({
    type: 'task.configure',
    scope,
    taskId: f.taskId,
    expectedVersion: (await f.state()).tasks[0].version,
    priority: 'normal',
    dueDate: '2030-02-08',
    estimateMinutes: 60,
    parentTaskId: null,
    dependencyIds: [],
  });
  const curriculumId = (
    await f.run({
      type: 'studyCurriculum.create',
      scope,
      subjectId: f.subjectId,
      projectId: f.projectId,
      referenceId: null,
      title: 'Conteúdo reservado',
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
  const activity = (
    (await f.store.queryStudies(f.store.owner.id, scope, {
      collection: 'activities',
      curriculumId,
    })) as StudyPage<CurriculumActivity>
  ).items[0];
  const request = {
    curriculumId,
    expectedVersion: 1,
    moves: [{ activityIds: [activity.id], date: '2030-02-04', time: '10:00', minutes: 60 }],
  };
  const preview = await f.store.previewStudies(f.store.owner.id, scope, {
    kind: 'replan',
    request,
  });
  await f.run({
    type: 'studyCurriculum.replan',
    scope,
    ...request,
    fingerprint: preview.fingerprint,
    expectedRevision: preview.revision,
  });
  const details = async (date: string, time: string) => {
    const task = (await f.state()).tasks.find((x) => x.id === f.taskId)!;
    return f.run({
      type: 'task.details',
      scope,
      taskId: task.id,
      expectedVersion: task.version,
      dueKind: task.dueKind,
      dueSource: task.dueSource,
      dueTime: task.dueTime,
      plannedDate: date,
      plannedTime: time,
      planningFlexible: task.planningFlexible,
      restDayException: '',
    });
  };
  const unchanged = await f.state();
  await assert.rejects(details('2030-02-04', '10:15'), code('DEPENDENCY_CONFLICT'));
  assert.deepEqual(await f.state(), unchanged);
  await details('2030-02-05', '10:15');
  const beforeBatch = await f.state();
  await assert.rejects(
    f.run({
      type: 'task.batch',
      scope,
      items: [{ taskId: f.taskId, expectedVersion: beforeBatch.tasks[0].version }],
      patch: { plannedDate: '2030-02-04' },
    }),
    code('DEPENDENCY_CONFLICT'),
  );
  assert.deepEqual(await f.state(), beforeBatch);
  await assert.rejects(
    f.run({
      type: 'studyProgram.create',
      scope,
      subjectId: f.subjectId,
      projectId: f.projectId,
      title: 'Prática concorrente',
      weekdays: [1],
      time: '10:30',
      minutes: 30,
      stageId: null,
      goal: 'Prática sintética',
      startDate: '2030-02-04',
      endDate: '2030-02-04',
    }),
    code('DEPENDENCY_CONFLICT'),
  );
  assert.deepEqual(await f.state(), beforeBatch);
  const getCurriculum = async () =>
    (
      (await f.store.queryStudies(f.store.owner.id, scope, {
        collection: 'curricula',
        id: curriculumId,
        archived: 'all',
      })) as StudyPage<StudyCurriculum>
    ).items[0];
  await f.run({
    type: 'studyCurriculum.archive',
    scope,
    id: curriculumId,
    expectedVersion: (await getCurriculum()).version,
  });
  await details('2030-02-04', '10:15');
  const archived = await getCurriculum();
  await assert.rejects(
    f.run({
      type: 'studyCurriculum.restore',
      scope,
      id: curriculumId,
      expectedVersion: archived.version,
    }),
    code('DEPENDENCY_CONFLICT'),
  );
  assert.deepEqual(await getCurriculum(), archived);
  await details('2030-02-05', '10:15');
  const secondId = (
    await f.run({
      type: 'studyCurriculum.create',
      scope,
      subjectId: f.subjectId,
      projectId: f.projectId,
      referenceId: null,
      title: 'Outra reserva',
      sourceHash: null,
      activities: [
        {
          title: 'Outro conteúdo',
          kind: 'lesson',
          pages: [],
          referenceIds: [],
          originalDate: null,
        },
      ],
    })
  ).receipt.entityId;
  const secondActivity = (
    (await f.store.queryStudies(f.store.owner.id, scope, {
      collection: 'activities',
      curriculumId: secondId,
    })) as StudyPage<CurriculumActivity>
  ).items[0];
  const secondRequest = {
    curriculumId: secondId,
    expectedVersion: 1,
    moves: [{ activityIds: [secondActivity.id], date: '2030-02-04', time: '10:00', minutes: 60 }],
  };
  const secondPreview = await f.store.previewStudies(f.store.owner.id, scope, {
    kind: 'replan',
    request: secondRequest,
  });
  await f.run({
    type: 'studyCurriculum.replan',
    scope,
    ...secondRequest,
    fingerprint: secondPreview.fingerprint,
    expectedRevision: secondPreview.revision,
  });
  await assert.rejects(
    f.run({
      type: 'studyCurriculum.restore',
      scope,
      id: curriculumId,
      expectedVersion: archived.version,
    }),
    code('DEPENDENCY_CONFLICT'),
  );
  assert.deepEqual(await getCurriculum(), archived);
});

test('prévia aceita somente pulsos auditados entre leitura e aplicação; pausa continua invalidando', async (t) => {
  const f = await fixture(t),
    scope = 'pessoal' as const;
  const sessionId = (
    await f.run({
      type: 'studySession.start',
      scope,
      subjectId: f.subjectId,
      taskId: null,
      blockId: null,
      referenceId: null,
      topic: 'Cronômetro independente',
    })
  ).receipt.entityId;
  const session = async () =>
    (
      (await f.store.queryStudies(f.store.owner.id, scope, {
        collection: 'sessions',
        id: sessionId,
      })) as StudyPage<StudySession>
    ).items[0];
  const pulse = async () => {
    f.advance(10);
    await f.run({
      type: 'studySession.heartbeat',
      scope,
      id: sessionId,
      expectedVersion: (await session()).version,
    });
  };
  const source = {
    version: 1 as const,
    sources: [
      {
        referenceId: f.referenceId,
        origin: { key: 'fonte-sintetica', path: 'fontes/guia.md', hash: 'a'.repeat(64) },
        fields: {
          title: 'Fonte revisada',
          excerpt: 'Conteúdo',
          locator: 'Edição 1',
          provenance: 'Fixture',
        },
      },
    ],
  };
  const preview = (await f.store.queryKnowledge(f.store.owner.id, scope, {
    view: 'sync-preview',
    package: source,
  })) as KnowledgeSyncPreview;
  const decisions = preview.records.flatMap((row) =>
    row.fields
      .filter((field) => field.changed)
      .map((field) => ({
        referenceId: row.referenceId,
        field: field.field,
        choice: 'source' as const,
      })),
  );
  await pulse();
  await f.run({
    type: 'knowledge.sync.apply',
    scope,
    package: source,
    previewHash: preview.previewHash,
    reviewRevision: preview.revision,
    decisions,
  });
  assert.equal(
    (await f.state()).references.find((r) => r.id === f.referenceId)!.title,
    'Fonte revisada',
  );
  const source2 = {
    ...source,
    sources: source.sources.map((s) => ({
      ...s,
      origin: { ...s.origin, hash: 'b'.repeat(64) },
      fields: { ...s.fields, title: 'Outra revisão' },
    })),
  };
  const old = (await f.store.queryKnowledge(f.store.owner.id, scope, {
    view: 'sync-preview',
    package: source2,
  })) as KnowledgeSyncPreview;
  await pulse();
  await f.run({
    type: 'studySession.pause',
    scope,
    id: sessionId,
    expectedVersion: (await session()).version,
  });
  await assert.rejects(
    f.run({
      type: 'knowledge.sync.apply',
      scope,
      package: source2,
      previewHash: old.previewHash,
      reviewRevision: old.revision,
      decisions: old.records.flatMap((row) =>
        row.fields
          .filter((field) => field.changed)
          .map((field) => ({
            referenceId: row.referenceId,
            field: field.field,
            choice: 'source' as const,
          })),
      ),
    }),
    code('VERSION_CONFLICT'),
  );
  await f.run({
    type: 'studySession.resume',
    scope,
    id: sessionId,
    expectedVersion: (await session()).version,
  });
  const curriculumId = (
    await f.run({
      type: 'studyCurriculum.create',
      scope,
      subjectId: f.subjectId,
      projectId: f.projectId,
      referenceId: null,
      title: 'Plano independente',
      sourceHash: null,
      activities: [
        {
          title: 'Estudar em outro horário',
          kind: 'lesson',
          pages: [],
          referenceIds: [],
          originalDate: null,
        },
      ],
    })
  ).receipt.entityId;
  const activity = (
    (await f.store.queryStudies(f.store.owner.id, scope, {
      collection: 'activities',
      curriculumId,
    })) as StudyPage<CurriculumActivity>
  ).items[0];
  const request = {
    curriculumId,
    expectedVersion: 1,
    moves: [{ activityIds: [activity.id], date: '2030-02-04', time: '12:00', minutes: 60 }],
  };
  const plan = await f.store.previewStudies(f.store.owner.id, scope, { kind: 'replan', request });
  await pulse();
  await f.run({
    type: 'studyCurriculum.replan',
    scope,
    ...request,
    fingerprint: plan.fingerprint,
    expectedRevision: plan.revision,
  });
  const review = await f.store.getProjectReview(f.store.owner.id, scope, f.projectId);
  await pulse();
  await f.run({
    type: 'project.complete',
    scope,
    projectId: f.projectId,
    expectedVersion: review.projectVersion,
    reviewRevision: review.revision,
    criteriaChecked: true,
    acknowledgePending: true,
    evidence: 'Resultado confirmado; pendências reconhecidas.',
  });
  assert.equal(
    (await f.state()).projects.find((p) => p.id === f.projectId)!.lifecycle,
    'completed',
  );
});

test('C01: tarefa com horário respeita reserva projetada de programa ainda não materializada', async (t) => {
  const f = await fixture(t),
    scope = 'pessoal' as const;
  await f.run({
    type: 'task.configure',
    scope,
    taskId: f.taskId,
    expectedVersion: (await f.state()).tasks[0].version,
    priority: 'normal',
    dueDate: '2030-03-01',
    estimateMinutes: 60,
    parentTaskId: null,
    dependencyIds: [],
  });
  // Segunda-feira: a 1ª ocorrência (04/02) vira tarefa; a de 11/02 fica só projetada.
  await f.run({
    type: 'studyProgram.create',
    scope,
    subjectId: f.subjectId,
    projectId: f.projectId,
    title: 'Prática semanal sintética',
    weekdays: [1],
    time: '10:00',
    minutes: 30,
    stageId: null,
    goal: 'Prática sintética',
    startDate: '2030-02-04',
    endDate: null,
  });
  const program = (await f.state()).studyPrograms[0];
  const materialized = (await f.state()).tasks.filter((x) => x.studyProgramId === program.id);
  assert.deepEqual(
    materialized.map((x) => x.studyOccurrenceDate),
    ['2030-02-04'],
  );
  const details = async (date: string, time: string) => {
    const task = (await f.state()).tasks.find((x) => x.id === f.taskId)!;
    return f.run({
      type: 'task.details',
      scope,
      taskId: task.id,
      expectedVersion: task.version,
      dueKind: task.dueKind,
      dueSource: task.dueSource,
      dueTime: task.dueTime,
      plannedDate: date,
      plannedTime: time,
      planningFlexible: task.planningFlexible,
      restDayException: '',
    });
  };
  // L1: a colisão projetada não bloqueia mais a gravação; vira aviso no overview de Estudos.
  await details('2030-02-11', '09:45');
  const overview = (await f.store.queryStudies(f.store.owner.id, scope, {
    collection: 'overview',
  })) as StudyOverview;
  assert.ok(
    overview.scheduleWarnings?.some((w) => w.kind === 'projected' && w.date === '2030-02-11'),
    `aviso projetado ausente: ${JSON.stringify(overview.scheduleWarnings)}`,
  );
  // Fora do intervalo, em dia sem ocorrência, ou sem horário: aceito.
  await details('2030-02-11', '10:30');
  await details('2030-02-12', '10:00');
  // Programa pausado deixa de projetar a reserva.
  await f.run({
    type: 'studyProgram.state',
    scope,
    programId: program.id,
    expectedVersion: (await f.state()).studyPrograms[0].version,
    status: 'paused',
  });
  await details('2030-02-11', '10:00');
});
