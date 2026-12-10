import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test, { before, after } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { DomainError, referenceSchedulingPolicy } from '@imperador/domain';
import {
  parseStudiesCommand,
  parseStudiesQuery,
  parseStudyEvaluationInput,
  parseStudyPreviewRequest,
} from '../packages/domain/src/studies';
import { parsePreparationResource } from '../packages/domain/src/preparation-resources';
import { executePreparationResource } from '../apps/api/src/preparation-resources';
import { executeStudies, previewStudies, readStudies } from '../apps/api/src/studies';
import type {
  CurriculumActivity,
  StudyCurriculum,
  StudyPage,
  StudySession,
  StudyReview,
  StudyMaterial,
  StudyBlock,
  StudyOverview,
} from '../packages/contracts/src/studies';
let db: PGlite;
before(async () => {
  db = await PGlite.create();
  const dir = new URL('../database/', import.meta.url);
  for (const file of (await readdir(dir))
    // Full current schema: the product always migrates to the latest version (Item 3 reads scheduling_policies).
    .filter((x) => /^\d+.*\.sql$/.test(x))
    .sort())
    await db.exec(await readFile(new URL(file, dir), 'utf8'));
});
after(async () => {
  await db?.close();
});
const now = new Date('2030-02-04T12:00:00Z');
const isError = (code: string) => (error: unknown) =>
  error instanceof DomainError && error.code === code;
async function fixture() {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, 'Estudos sintéticos']);
  await db.query(
    "INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')",
    [owner],
  );
  const resource = async (raw: unknown) => {
    const c = parsePreparationResource(raw);
    assert.ok(c);
    return db.transaction(async (tx) => {
      const revision = (
        await tx.query<{ revision: number }>(
          "UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal' RETURNING revision",
          [owner],
        )
      ).rows[0].revision;
      return executePreparationResource(tx, owner, c, now.toISOString(), revision, 'user');
    });
  };
  const subject = (await resource({ type: 'subject.create', scope: 'pessoal', name: 'Álgebra' }))
    .entityId;
  const reference = (
    await resource({
      type: 'reference.create',
      scope: 'pessoal',
      title: 'Fonte sintética',
      kind: 'text',
      locator: 'Origem declarada',
      excerpt: 'Texto original único',
    })
  ).entityId;
  const command = async (raw: unknown, clock = now) => {
    const c = parseStudiesCommand(raw);
    assert.ok(c);
    return db.transaction(async (tx) => {
      const revision = (
        await tx.query<{ revision: number }>(
          "UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal' RETURNING revision",
          [owner],
        )
      ).rows[0].revision;
      return executeStudies(tx, owner, c, clock.toISOString(), revision, 'user');
    });
  };
  const query = async (collection: string, filters: object = {}) =>
    readStudies(db, owner, 'pessoal', parseStudiesQuery({ collection, ...filters }), now);
  const preview = async (kind: 'content' | 'replan', request: unknown) =>
    previewStudies(db, owner, 'pessoal', parseStudyPreviewRequest({ kind, request }), now);
  const apply = async (kind: 'content' | 'replan', request: object) => {
    const p = await preview(kind, request);
    return command({
      type: 'studyCurriculum.' + kind,
      scope: 'pessoal',
      ...request,
      fingerprint: p.fingerprint,
      expectedRevision: p.revision,
    });
  };
  const curriculum = async (n = 3) => {
    const result = await command({
      type: 'studyCurriculum.create',
      scope: 'pessoal',
      subjectId: subject,
      title: 'Currículo sintético',
      referenceId: reference,
      activities: Array.from({ length: n }, (_, i) => ({
        title: 'Atividade ' + i,
        kind: 'lesson',
        pages: [i + 1],
        referenceIds: [reference],
        originalDate: '2030-02-04',
      })),
    });
    return result.entityId;
  };
  return { owner, subject, reference, command, resource, query, preview, apply, curriculum };
}
// L1 (A10): heartbeats tolerate up to 20 minutes (hidden tab); recovery only beyond that.
const STUDY_GAP = 20 * 60_000;
test('studies domain rejects invented measurements, malformed score and ambiguous partial reports', () => {
  assert.throws(
    () =>
      parseStudiesCommand({
        type: 'studySession.record',
        scope: 'pessoal',
        subjectId: randomUUID(),
        topic: 'Teste',
        date: '2030-02-04',
        seconds: 0,
      }),
    isError('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseStudyEvaluationInput({
        subjectId: randomUUID(),
        title: 'Prova',
        performedOn: '2030-02-04',
        result: 'Resultado',
        score: 0,
        maxScore: null,
      }),
    isError('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseStudiesCommand({
        type: 'studyActivity.report',
        scope: 'pessoal',
        curriculumId: randomUUID(),
        expectedVersion: 1,
        activityIds: [randomUUID()],
        status: 'partial',
        performedOn: '2030-02-04',
        completedPart: 'Parte A',
      }),
    isError('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseStudiesCommand({
        type: 'studyReview.create',
        scope: 'pessoal',
        subjectId: randomUUID(),
        mode: 'fsrs',
        title: 'Tópico',
        plannedDate: '2030-02-04',
        fsrs: {},
      }),
    isError('VALIDATION_ERROR'),
  );
});
test('materials reuse reference identity, normalize search and enforce owner and uniqueness', async () => {
  const f = await fixture();
  const created = await f.command({
    type: 'studyMaterial.create',
    scope: 'pessoal',
    subjectId: f.subject,
    referenceId: f.reference,
    course: 'Álgebra',
    module: 'Funções',
    pages: [2, 3],
  });
  const page = (await f.query('materials', {
    search: 'algebra funcoes',
  })) as StudyPage<StudyMaterial>;
  assert.equal(page.total, 1);
  assert.equal(page.items[0].referenceId, f.reference);
  assert.equal(page.items[0].referenceTitle, 'Fonte sintética');
  await assert.rejects(
    () =>
      f.command({
        type: 'studyMaterial.create',
        scope: 'pessoal',
        subjectId: f.subject,
        referenceId: f.reference,
      }),
    isError('DEPENDENCY_CONFLICT'),
  );
  const other = await fixture();
  await assert.rejects(
    () =>
      other.command({
        type: 'studyMaterial.create',
        scope: 'pessoal',
        subjectId: other.subject,
        referenceId: f.reference,
      }),
    isError('NOT_FOUND'),
  );
  assert.equal(
    ((await other.query('materials', { id: created.entityId })) as StudyPage<StudyMaterial>).total,
    0,
  );
  const source = (
    await db.query<{ excerpt: string }>('SELECT excerpt FROM knowledge_references WHERE id=$1', [
      f.reference,
    ])
  ).rows[0];
  assert.equal(source.excerpt, 'Texto original único');
});
test('long curricula paginate with stable identities and append deltas without omitting existing content', async () => {
  const f = await fixture(),
    id = await f.curriculum(240),
    first = (await f.query('activities', {
      curriculumId: id,
      pageSize: 100,
    })) as StudyPage<CurriculumActivity>;
  assert.equal(first.total, 240);
  assert.equal(first.items.length, 100);
  assert.ok(first.nextCursor);
  const second = (await f.query('activities', {
    curriculumId: id,
    pageSize: 100,
    cursor: first.nextCursor,
  })) as StudyPage<CurriculumActivity>;
  assert.equal(second.items[0].position, 100);
  assert.equal(new Set([...first.items, ...second.items].map((x) => x.id)).size, 200);
  await f.apply('content', {
    curriculumId: id,
    expectedVersion: 1,
    sourceHash: null,
    activities: [
      { title: 'Nova atividade', kind: 'exercise', pages: [300], referenceIds: [f.reference] },
    ],
    removeIds: [],
  });
  assert.equal(
    ((await f.query('activities', { curriculumId: id })) as StudyPage<CurriculumActivity>).total,
    241,
  );
  await assert.rejects(
    () => f.query('activities', { curriculumId: id, pageSize: 100, cursor: first.nextCursor }),
    isError('VERSION_CONFLICT'),
  );
  const overview = await f.query('overview');
  assert.ok('completedSessions' in overview);
  assert.equal(overview.completedSessions, 0);
  assert.equal(overview.measuredSeconds, 0);
});
test('curriculum reports preserve factual history, do not create time, and protect editorial evidence', async () => {
  const f = await fixture(),
    id = await f.curriculum(),
    page = (await f.query('activities', { curriculumId: id })) as StudyPage<CurriculumActivity>,
    a = page.items[0];
  const report = await f.command({
    type: 'studyActivity.report',
    scope: 'pessoal',
    curriculumId: id,
    expectedVersion: 1,
    activityIds: [a.id],
    status: 'partial',
    performedOn: '2030-02-04',
    completedPart: 'Primeira parte',
    pendingPart: 'Segunda parte',
  });
  const changed = await f.preview('content', {
    curriculumId: id,
    expectedVersion: 2,
    sourceHash: null,
    activities: [{ id: a.id, title: 'Texto alterado', kind: 'lesson' }],
    removeIds: [],
  });
  assert.match(changed.changes[0].reason!, /preservado/);
  await assert.rejects(
    () =>
      f.preview('content', {
        curriculumId: id,
        expectedVersion: 2,
        sourceHash: null,
        activities: [],
        removeIds: [a.id],
      }),
    isError('DEPENDENCY_CONFLICT'),
  );
  await assert.rejects(
    () =>
      f.command({
        type: 'studyActivity.report',
        scope: 'pessoal',
        curriculumId: id,
        expectedVersion: 2,
        activityIds: [a.id],
        status: 'not_done',
        performedOn: '2030-02-04',
      }),
    isError('INVALID_STATE'),
  );
  await f.command({
    type: 'studyActivity.report',
    scope: 'pessoal',
    curriculumId: id,
    expectedVersion: 2,
    activityIds: [a.id],
    status: 'not_done',
    performedOn: '2030-02-04',
    correctsReportId: report.entityId,
  });
  assert.equal(((await f.query('reports', { curriculumId: id })) as StudyPage<unknown>).total, 2);
  assert.equal(((await f.query('sessions')) as StudyPage<unknown>).total, 0);
});
test('replan preview is read-only, preserves identity, respects weekends and supports guarded undo', async () => {
  const f = await fixture(),
    id = await f.curriculum(),
    items = ((await f.query('activities', { curriculumId: id })) as StudyPage<CurriculumActivity>)
      .items;
  // Descanso configurado (sábado e domingo): o replanejamento respeita o fim de semana.
  await db.query(
    "INSERT INTO scheduling_policies(owner_id, policy, version, source, created_at, updated_at) VALUES($1, $2::jsonb, 1, 'user', now(), now())",
    [f.owner, JSON.stringify(referenceSchedulingPolicy())],
  );
  const request = {
    curriculumId: id,
    expectedVersion: 1,
    moves: [
      { activityIds: items.map((x) => x.id), date: '2030-02-05', time: '10:00', minutes: 90 },
    ],
  };
  const preview = await f.preview('replan', request);
  assert.equal(((await f.query('blocks')) as StudyPage<unknown>).total, 0);
  assert.equal(preview.newEndDate, '2030-02-05');
  await assert.rejects(
    () => f.preview('replan', { ...request, moves: [{ ...request.moves[0], date: '2030-02-09' }] }),
    isError('VALIDATION_ERROR'),
  );
  const result = await f.apply('replan', request);
  assert.equal(
    ((await f.query('blocks')) as StudyPage<StudyBlock>).items[0].activityIds[0],
    items[0].id,
  );
  await f.command({
    type: 'studyCurriculum.undo',
    scope: 'pessoal',
    id: result.entityId,
    expectedVersion: 1,
  });
  assert.equal(((await f.query('blocks', { status: 'planned' })) as StudyPage<unknown>).total, 0);
  await assert.rejects(
    () =>
      f.command({
        type: 'studyCurriculum.undo',
        scope: 'pessoal',
        id: result.entityId,
        expectedVersion: 1,
      }),
    isError('VERSION_CONFLICT'),
  );
});
test('replanning only pending work leaves performed activity outside schedule and rejects stale preview', async () => {
  const f = await fixture(),
    id = await f.curriculum(),
    items = ((await f.query('activities', { curriculumId: id })) as StudyPage<CurriculumActivity>)
      .items;
  await f.command({
    type: 'studyActivity.report',
    scope: 'pessoal',
    curriculumId: id,
    expectedVersion: 1,
    activityIds: [items[0].id],
    status: 'done',
    performedOn: '2030-02-04',
  });
  const request = {
    curriculumId: id,
    expectedVersion: 2,
    moves: [{ activityIds: [items[1].id], date: '2030-02-05', time: null, minutes: null }],
  };
  await assert.rejects(
    () =>
      f.preview('replan', {
        ...request,
        moves: [{ ...request.moves[0], activityIds: [items[0].id] }],
      }),
    isError('DEPENDENCY_CONFLICT'),
  );
  const preview = await f.preview('replan', request);
  await f.command({
    type: 'studyMaterial.create',
    scope: 'pessoal',
    subjectId: f.subject,
    referenceId: f.reference,
  });
  await assert.rejects(
    () =>
      f.command({
        type: 'studyCurriculum.replan',
        scope: 'pessoal',
        ...request,
        fingerprint: preview.fingerprint,
        expectedRevision: preview.revision,
      }),
    isError('VERSION_CONFLICT'),
  );
  assert.equal(((await f.query('blocks')) as StudyPage<unknown>).total, 0);
});
test('measured sessions require recovery for gaps and never count pauses or complete a task', async () => {
  const f = await fixture(),
    started = await f.command({
      type: 'studySession.start',
      scope: 'pessoal',
      subjectId: f.subject,
      topic: 'Funções',
    });
  await assert.rejects(
    () =>
      f.command({
        type: 'studySession.start',
        scope: 'pessoal',
        subjectId: f.subject,
        topic: 'Outro',
      }),
    isError('INVALID_STATE'),
  );
  const pulse = await f.command(
    { type: 'studySession.heartbeat', scope: 'pessoal', id: started.entityId, expectedVersion: 1 },
    new Date(now.valueOf() + 10000),
  );
  assert.equal((pulse.after as StudySession).effectiveSeconds, 10);
  const recover = await f.command(
    { type: 'studySession.heartbeat', scope: 'pessoal', id: started.entityId, expectedVersion: 2 },
    new Date(now.valueOf() + 90000 + STUDY_GAP),
  );
  assert.equal((recover.after as StudySession).status, 'recovery_required');
  assert.equal((recover.after as StudySession).effectiveSeconds, 10);
  await f.command(
    {
      type: 'studySession.confirmRecovery',
      scope: 'pessoal',
      id: started.entityId,
      expectedVersion: 3,
      seconds: 20,
      note: 'Tempo efetivamente realizado',
    },
    new Date(now.valueOf() + 91000 + STUDY_GAP),
  );
  await f.command(
    { type: 'studySession.resume', scope: 'pessoal', id: started.entityId, expectedVersion: 4 },
    new Date(now.valueOf() + 120000 + STUDY_GAP),
  );
  await f.command(
    {
      type: 'studySession.finish',
      scope: 'pessoal',
      id: started.entityId,
      expectedVersion: 5,
      note: 'Finalizado',
    },
    new Date(now.valueOf() + 130000 + STUDY_GAP),
  );
  const item = ((await f.query('sessions', { id: started.entityId })) as StudyPage<StudySession>)
    .items[0];
  assert.equal(item.effectiveSeconds, 40);
  assert.equal(item.measuredSeconds, 20);
  assert.equal(item.confirmedSeconds, 20);
  assert.equal(item.status, 'completed');
  await f.command({
    type: 'studySession.correct',
    scope: 'pessoal',
    id: item.id,
    expectedVersion: 6,
    seconds: 35,
    reason: 'Corrigir intervalo confirmado',
    previousCorrectionId: null,
  });
  const overview = await f.query('overview');
  assert.ok('completedSessions' in overview);
  assert.equal(overview.completedSessions, 1);
  assert.equal(overview.correctedSeconds, -5);
});
test('manual sessions keep date and declared seconds without fabricated start timestamps', async () => {
  const f = await fixture(),
    session = await f.command({
      type: 'studySession.record',
      scope: 'pessoal',
      subjectId: f.subject,
      topic: 'Leitura realizada',
      date: '2030-02-01',
      seconds: 900,
    });
  const data = session.after as StudySession;
  assert.equal(data.measurementMode, 'reported');
  assert.equal(data.startedAt, null);
  assert.equal(data.finishedAt, null);
  assert.equal(data.confirmedSeconds, 900);
  assert.equal(data.measuredSeconds, 0);
  await assert.rejects(
    () =>
      f.command({
        type: 'studySession.record',
        scope: 'pessoal',
        subjectId: f.subject,
        topic: 'Futuro',
        date: '2030-02-05',
        seconds: 900,
      }),
    isError('VALIDATION_ERROR'),
  );
});
test('evaluations distinguish zero from absence and a review keeps one open origin', async () => {
  const f = await fixture();
  const evaluation = await f.command({
    type: 'studyEvaluation.create',
    scope: 'pessoal',
    subjectId: f.subject,
    title: 'Exercícios',
    performedOn: '2030-02-04',
    result: 'Nenhuma resposta correta',
    score: 0,
    maxScore: 10,
    evidence: 'Correção manual',
  });
  assert.equal((evaluation.after as { score: number }).score, 0);
  const review = await f.command({
    type: 'studyReview.create',
    scope: 'pessoal',
    subjectId: f.subject,
    evaluationId: evaluation.entityId,
    mode: 'manual',
    title: 'Retomar exercícios',
    plannedDate: '2030-02-05',
  });
  await assert.rejects(
    () =>
      f.command({
        type: 'studyReview.create',
        scope: 'pessoal',
        subjectId: f.subject,
        evaluationId: evaluation.entityId,
        mode: 'manual',
        title: 'Duplicada',
        plannedDate: '2030-02-05',
      }),
    isError('DEPENDENCY_CONFLICT'),
  );
  await f.command({
    type: 'studyReview.record',
    scope: 'pessoal',
    id: review.entityId,
    expectedVersion: 1,
    rating: null,
    response: 'Revi as soluções',
    reviewedAt: '2030-02-04T12:00:00Z',
    nextDate: null,
  });
  assert.equal(
    ((await f.query('reviews', { id: review.entityId })) as StudyPage<StudyReview>).items[0].status,
    'closed',
  );
  assert.equal(
    ((await f.query('review-logs', { reviewId: review.entityId })) as StudyPage<unknown>).total,
    1,
  );
  assert.equal(((await f.query('sessions')) as StudyPage<unknown>).total, 0);
});
test('FSRS review persists algorithm parameters and real response atomically without inventing hours', async () => {
  const f = await fixture(),
    created = await f.command({
      type: 'studyReview.create',
      scope: 'pessoal',
      subjectId: f.subject,
      mode: 'fsrs',
      title: 'Equação',
      prompt: 'Resolva x+2=5',
      answer: 'x=3',
      plannedDate: '2030-02-04',
    });
  const saved = await f.command(
    {
      type: 'studyReview.record',
      scope: 'pessoal',
      id: created.entityId,
      expectedVersion: 1,
      rating: 3,
      response: '3',
      reviewedAt: '2030-02-04T12:00:10Z',
      nextDate: null,
    },
    new Date(now.valueOf() + 10000),
  );
  const card = saved.after as StudyReview;
  assert.equal(card.fsrs?.algorithm, 'FSRS-7');
  assert.equal(card.fsrs?.packageVersion, '6.0.1');
  assert.equal(card.repetitions, 1);
  assert.equal(card.fsrs?.lastReviewAt, '2030-02-04T12:00:10.000Z');
  assert.ok(Array.isArray(card.fsrs?.config.weights));
  await assert.rejects(
    () =>
      f.command(
        {
          type: 'studyReview.record',
          scope: 'pessoal',
          id: created.entityId,
          expectedVersion: 1,
          rating: 3,
          response: '3',
          reviewedAt: '2030-02-04T12:00:10Z',
          nextDate: null,
        },
        new Date(now.valueOf() + 10000),
      ),
    isError('VERSION_CONFLICT'),
  );
  assert.equal(
    ((await f.query('review-logs', { reviewId: created.entityId })) as StudyPage<unknown>).total,
    1,
  );
  assert.equal(((await f.query('sessions')) as StudyPage<unknown>).total, 0);
});
test('a 6200-activity curriculum edits its last delta without truncation and returns bounded pages', async () => {
  const f = await fixture(),
    curriculumId = await f.curriculum(0),
    rows = Array.from({ length: 6200 }, (_, position) => ({
      id: randomUUID(),
      position,
      data: {
        curriculumId,
        position,
        title: 'Conteúdo sintético ' + position,
        kind: 'lesson',
        pages: [(position % 400) + 1],
        referenceIds: [],
        originalDate: null,
        sourceHash: null,
        status: 'unknown',
        completedPart: '',
        pendingPart: '',
        reportId: null,
        performedOn: null,
        planned: false,
      },
    }));
  await db.query(
    `INSERT INTO study_activities(id,owner_id,scope,curriculum_id,position,status,data,created_at,updated_at) SELECT r.id,$1,'pessoal',$2,r.position,'unknown',r.data,$3,$3 FROM jsonb_to_recordset($4::jsonb) AS r(id uuid,position integer,data jsonb)`,
    [f.owner, curriculumId, now.toISOString(), JSON.stringify(rows)],
  );
  const first = (await f.query('activities', {
    curriculumId,
    pageSize: 100,
  })) as StudyPage<CurriculumActivity>;
  assert.equal(first.total, 6200);
  assert.equal(first.items.length, 100);
  await f.apply('content', {
    curriculumId,
    expectedVersion: 1,
    sourceHash: null,
    activities: [
      {
        id: rows[6199].id,
        title: 'Último conteúdo revisado',
        kind: 'lesson',
        pages: [200],
        referenceIds: [],
      },
    ],
    removeIds: [],
  });
  const stored = (
    await db.query<{ total: number; ids: string[] }>(
      'SELECT count(*)::integer total,array_agg(id::text ORDER BY position) ids FROM study_activities WHERE owner_id=$1 AND curriculum_id=$2 AND deleted_at IS NULL',
      [f.owner, curriculumId],
    )
  ).rows[0];
  assert.equal(stored.total, 6200);
  assert.deepEqual(
    stored.ids,
    rows.map((r) => r.id),
  );
  assert.equal(
    ((await f.query('activities', { id: rows[6199].id })) as StudyPage<CurriculumActivity>).items[0]
      .title,
    'Último conteúdo revisado',
  );
  assert.equal(
    ((await f.query('activities', { id: rows[0].id })) as StudyPage<CurriculumActivity>).items[0]
      .title,
    'Conteúdo sintético 0',
  );
});
test('editorial insertions preserve the declared order at shared anchors and heartbeat leaves unrelated cursors valid', async () => {
  const f = await fixture(),
    curriculumId = await f.curriculum(),
    initial = ((await f.query('activities', { curriculumId })) as StudyPage<CurriculumActivity>)
      .items;
  await f.apply('content', {
    curriculumId,
    expectedVersion: 1,
    sourceHash: null,
    activities: [
      { title: 'A', kind: 'lesson', afterId: null },
      { title: 'B', kind: 'lesson', afterId: null },
      { title: 'C', kind: 'lesson', afterId: initial[0].id },
      { title: 'D', kind: 'lesson', afterId: initial[0].id },
    ],
    removeIds: [],
  });
  const all = ((await f.query('activities', { curriculumId })) as StudyPage<CurriculumActivity>)
    .items;
  assert.deepEqual(
    all.map((a) => a.title),
    ['A', 'B', 'Atividade 0', 'C', 'D', 'Atividade 1', 'Atividade 2'],
  );
  const first = (await f.query('activities', {
      curriculumId,
      pageSize: 2,
    })) as StudyPage<CurriculumActivity>,
    session = await f.command({
      type: 'studySession.start',
      scope: 'pessoal',
      subjectId: f.subject,
      topic: 'Leitura',
    });
  await f.command(
    { type: 'studySession.heartbeat', scope: 'pessoal', id: session.entityId, expectedVersion: 1 },
    new Date(now.valueOf() + 10000),
  );
  const next = (await f.query('activities', {
    curriculumId,
    pageSize: 2,
    cursor: first.nextCursor,
  })) as StudyPage<CurriculumActivity>;
  assert.equal(next.items[0].id, initial[0].id);
});
test('active sessions protect their blocks; archived curricula stop reserving slots and totals share their scope', async () => {
  const f = await fixture(),
    curriculumId = await f.curriculum(),
    items = ((await f.query('activities', { curriculumId })) as StudyPage<CurriculumActivity>)
      .items;
  await f.apply('replan', {
    curriculumId,
    expectedVersion: 1,
    moves: [
      { activityIds: items.map((x) => x.id), date: '2030-02-04', time: '14:00', minutes: 30 },
    ],
  });
  const block = ((await f.query('blocks', { curriculumId })) as StudyPage<StudyBlock>).items[0],
    session = await f.command({
      type: 'studySession.start',
      scope: 'pessoal',
      subjectId: f.subject,
      blockId: block.id,
      topic: 'Sessão do bloco',
    });
  await assert.rejects(
    () =>
      f.command({
        type: 'studyActivity.report',
        scope: 'pessoal',
        curriculumId,
        expectedVersion: 2,
        activityIds: [items[0].id],
        status: 'done',
        performedOn: '2030-02-04',
      }),
    isError('INVALID_STATE'),
  );
  await f.command(
    {
      type: 'studySession.finish',
      scope: 'pessoal',
      id: session.entityId,
      expectedVersion: 1,
      note: '',
    },
    new Date(now.valueOf() + 10000),
  );
  await f.command({
    type: 'studyActivity.report',
    scope: 'pessoal',
    curriculumId,
    expectedVersion: 2,
    activityIds: [items[0].id],
    status: 'done',
    performedOn: '2030-02-04',
  });
  await f.command({
    type: 'studyCurriculum.archive',
    scope: 'pessoal',
    id: curriculumId,
    expectedVersion: 3,
  });
  const totals = await f.query('overview');
  assert.ok('activities' in totals);
  assert.equal(totals.activities, 0);
  assert.equal(totals.doneActivities, 0);
  assert.equal(
    ((await f.query('blocks', { status: 'planned' })) as StudyPage<StudyBlock>).total,
    0,
  );
  const second = await f.curriculum(),
    other = (
      (await f.query('activities', { curriculumId: second })) as StudyPage<CurriculumActivity>
    ).items;
  await f.apply('replan', {
    curriculumId: second,
    expectedVersion: 1,
    moves: [
      { activityIds: other.map((x) => x.id), date: '2030-02-04', time: '14:00', minutes: 30 },
    ],
  });
});
test('replanning refuses to invert the curriculum while leaving already performed items untouched', async () => {
  const f = await fixture(),
    curriculumId = await f.curriculum(),
    items = ((await f.query('activities', { curriculumId })) as StudyPage<CurriculumActivity>)
      .items;
  await assert.rejects(
    () =>
      f.preview('replan', {
        curriculumId,
        expectedVersion: 1,
        moves: [
          { activityIds: [items[0].id], date: '2030-02-06', time: '10:00', minutes: 20 },
          { activityIds: [items[1].id], date: '2030-02-05', time: '10:00', minutes: 20 },
        ],
      }),
    isError('DEPENDENCY_CONFLICT'),
  );
  await assert.rejects(
    () =>
      f.preview('replan', {
        curriculumId,
        expectedVersion: 1,
        moves: [
          { activityIds: [items[0].id], date: '2030-02-05', time: '15:00', minutes: 20 },
          { activityIds: [items[1].id], date: '2030-02-05', time: '10:00', minutes: 20 },
        ],
      }),
    isError('DEPENDENCY_CONFLICT'),
  );
});
test('manual review chronology uses actual review time even when writes share a timestamp', async () => {
  const f = await fixture(),
    created = await f.command(
      {
        type: 'studyReview.create',
        scope: 'pessoal',
        subjectId: f.subject,
        mode: 'manual',
        title: 'Revisão',
        plannedDate: '2030-02-04',
      },
      new Date(now.valueOf() - 60000),
    );
  const input = {
    type: 'studyReview.record',
    scope: 'pessoal',
    id: created.entityId,
    rating: null,
    response: 'Revisado',
    nextDate: '2030-02-05',
  };
  await f.command({ ...input, expectedVersion: 1, reviewedAt: '2030-02-04T11:59:10Z' });
  await f.command({ ...input, expectedVersion: 2, reviewedAt: '2030-02-04T11:59:40Z' });
  await assert.rejects(
    () => f.command({ ...input, expectedVersion: 3, reviewedAt: '2030-02-04T11:59:30Z' }),
    isError('INVALID_STATE'),
  );
});
test('reported study may reference an already completed task without reopening or changing it', async () => {
  const f = await fixture(),
    taskId = randomUUID();
  await db.query(
    "INSERT INTO tasks(id,owner_id,scope,project_id,title,status,state_status,due_date,study_subject_id,created_at,updated_at,position) VALUES($1,$2,'pessoal',NULL,'Tarefa já concluída','completed','completed','2030-02-01',$3,$4,$4,0)",
    [taskId, f.owner, f.subject, now.toISOString()],
  );
  const result = await f.command({
    type: 'studySession.record',
    scope: 'pessoal',
    subjectId: f.subject,
    taskId,
    topic: 'Estudo anterior',
    date: '2030-02-01',
    seconds: 120,
  });
  assert.equal((result.after as StudySession).measurementMode, 'reported');
  assert.equal(
    (await db.query<{ status: string }>('SELECT status FROM tasks WHERE id=$1', [taskId])).rows[0]
      .status,
    'completed',
  );
  await assert.rejects(
    () =>
      f.command({
        type: 'studySession.start',
        scope: 'pessoal',
        subjectId: f.subject,
        taskId,
        topic: 'Novo estudo',
      }),
    isError('INVALID_STATE'),
  );
});
test('Now counts exactly the due queue (rest days included) and omits archived-origin reviews while retaining history', async () => {
  const f = await fixture(),
    evaluation = await f.command({
      type: 'studyEvaluation.create',
      scope: 'pessoal',
      subjectId: f.subject,
      title: 'Prova',
      performedOn: '2030-02-04',
      result: 'Resultado observado',
    });
  await f.command({
    type: 'studyReview.create',
    scope: 'pessoal',
    subjectId: f.subject,
    evaluationId: evaluation.entityId,
    mode: 'manual',
    title: 'Revisar',
    plannedDate: '2030-02-04',
  });
  let overview = await f.query('overview');
  assert.ok('dueReviews' in overview);
  assert.equal(overview.dueReviews, 1);
  // Descanso configurado (sábado e domingo): o sábado omite as revisões devidas.
  await db.query(
    "INSERT INTO scheduling_policies(owner_id, policy, version, source, created_at, updated_at) VALUES($1, $2::jsonb, 1, 'user', now(), now())",
    [f.owner, JSON.stringify(referenceSchedulingPolicy())],
  );
  const rest = await readStudies(
    db,
    f.owner,
    'pessoal',
    parseStudiesQuery({ collection: 'overview' }),
    new Date('2030-02-09T12:00:00Z'),
  );
  assert.ok('dueReviews' in rest);
  // L1 (A12): o indicador é a própria fila (dueAt <= agora); um atraso não some no fim de semana.
  assert.equal(rest.dueReviews, 1);
  await f.command({
    type: 'studyEvaluation.archive',
    scope: 'pessoal',
    id: evaluation.entityId,
    expectedVersion: 1,
  });
  overview = await f.query('overview');
  assert.ok('dueReviews' in overview);
  assert.equal(overview.dueReviews, 0);
  assert.equal(((await f.query('reviews')) as StudyPage<unknown>).total, 1);
});

test('program reservations end at the project horizon without blocking later unrelated study',async()=>{
 const f=await fixture(),projectId=randomUUID();
 await db.query("INSERT INTO projects(id,owner_id,scope,name,outcome,lifecycle,target_precision,target_value,created_at,updated_at,position) VALUES($1,$2,'pessoal','Projeto de referência','Resultado próprio','active','day','2030-02-05',$3,$3,0)",[projectId,f.owner,now.toISOString()]);
 await f.resource({type:'subject.project.link',scope:'pessoal',subjectId:f.subject,expectedVersion:1,projectId});
 await f.resource({type:'studyProgram.create',scope:'pessoal',subjectId:f.subject,projectId,stageId:null,title:'Prática até a meta',goal:'Resultado declarado',startDate:'2030-02-04',endDate:null,weekdays:[1,2,3,4,5],minutes:30,time:'10:00'});
 const curriculumId=await f.curriculum(),items=(await f.query('activities',{curriculumId}) as StudyPage<CurriculumActivity>).items;
 await assert.rejects(()=>f.preview('replan',{curriculumId,expectedVersion:1,moves:[{activityIds:[items[0].id],date:'2030-02-05',time:'10:00',minutes:30}]}),isError('DEPENDENCY_CONFLICT'));
 const preview=await f.preview('replan',{curriculumId,expectedVersion:1,moves:[{activityIds:[items[0].id],date:'2030-02-06',time:'10:00',minutes:30}]});
 assert.equal(preview.newEndDate,'2030-02-06');
});

test('free study session dispenses a subject and requires one to link a task or block', async () => {
  const f = await fixture();
  assert.throws(
    () =>
      parseStudiesCommand({
        type: 'studySession.start',
        scope: 'pessoal',
        subjectId: null,
        taskId: randomUUID(),
        topic: 'Tema livre',
      }),
    isError('VALIDATION_ERROR'),
  );
  const started = await f.command({
    type: 'studySession.start',
    scope: 'pessoal',
    subjectId: null,
    topic: 'Estudo livre sintético',
  });
  assert.equal((started.after as StudySession).subjectId, null);
  const overview = (await f.query('overview')) as StudyOverview;
  assert.equal(overview.activeSession?.subjectId, null);
  assert.ok(
    overview.agenda?.today.items.some((i) => i.kind === 'session' && i.sessionId === started.entityId),
  );
});

test('overview agenda lists sessions, blocks, reviews and the weekly plan for today and tomorrow', async () => {
  const f = await fixture();
  const plannedSubject = (
    await f.resource({
      type: 'subject.create',
      scope: 'pessoal',
      name: 'História',
      objective: '',
      weeklyPlan: [
        { weekday: 1, minutes: 45 },
        { weekday: 2, minutes: 30 },
      ],
    })
  ).entityId;
  await f.command({
    type: 'studyReview.create',
    scope: 'pessoal',
    subjectId: f.subject,
    mode: 'manual',
    title: 'Revisar hoje',
    plannedDate: '2030-02-04',
  });
  const curriculumId = await f.curriculum(),
    items = (await f.query('activities', { curriculumId }) as StudyPage<CurriculumActivity>).items;
  await f.apply('replan', {
    curriculumId,
    expectedVersion: 1,
    moves: [{ activityIds: [items[0].id], date: '2030-02-04', time: '10:00', minutes: 30 }],
  });
  const overview = (await f.query('overview')) as StudyOverview;
  assert.ok(overview.agenda);
  const today = overview.agenda!.today,
    tomorrow = overview.agenda!.tomorrow;
  assert.equal(today.restDay, false);
  assert.ok(today.items.some((i) => i.kind === 'block'), 'bloco de hoje ausente');
  assert.ok(today.items.some((i) => i.kind === 'review'), 'revisão de hoje ausente');
  assert.ok(
    today.items.some((i) => i.kind === 'plan' && i.subjectId === plannedSubject && i.minutes === 45),
    'cronograma de hoje ausente',
  );
  assert.ok(
    tomorrow.items.some((i) => i.kind === 'plan' && i.subjectId === plannedSubject && i.minutes === 30),
    'cronograma de amanhã ausente',
  );
});
