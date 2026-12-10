// F2 — ciclo de revisão espaçada ponta a ponta e atualização seletiva de currículo protegendo o estudado.
// Banco PGlite em memória com o esquema atual; dados fictícios.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test, { after, before } from 'node:test';
import { assertHttpCoverage } from './http-coverage';
import { PGlite } from '@electric-sql/pglite';
import { DomainError } from '@imperador/domain';
import {
  parseCurriculumOutline,
  parseStudiesCommand,
  parseStudiesQuery,
  parseStudyPreviewRequest,
} from '../packages/domain/src/studies';
import { parsePreparationResource } from '../packages/domain/src/preparation-resources';
import { executePreparationResource } from '../apps/api/src/preparation-resources';
import { executeStudies, previewStudies, readStudies } from '../apps/api/src/studies';
import type {
  CurriculumActivity,
  StudyCurriculum,
  StudyPage,
  StudyPreview,
  StudyReview,
  StudyReviewGeneration,
  StudyReviewLog,
  StudySession,
} from '../packages/contracts/src/studies';
import { applyCurrentSchema } from './schema';

let db: PGlite;
before(async () => {
  db = await PGlite.create();
  await applyCurrentSchema(db);
});
after(async () => {
  await db?.close();
});
// 2030-02-04 é segunda-feira.
const now = new Date('2030-02-04T12:00:00Z');
const isError = (code: string) => (error: unknown) =>
  error instanceof DomainError && error.code === code;

async function fixture() {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] Estudos F2']);
  await db.query(
    "INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')",
    [owner],
  );
  const bump = async (tx: { query: PGlite['query'] }) =>
    (
      await tx.query<{ revision: number }>(
        "UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal' RETURNING revision",
        [owner],
      )
    ).rows[0].revision;
  const resource = async (raw: unknown) => {
    const c = parsePreparationResource(raw);
    assert.ok(c);
    return db.transaction(async (tx) =>
      executePreparationResource(tx, owner, c, now.toISOString(), await bump(tx), 'user'),
    );
  };
  const subject = (
    await resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Física' })
  ).entityId;
  const command = async (raw: unknown, clock = now) => {
    const c = parseStudiesCommand(raw);
    assert.ok(c);
    return db.transaction(async (tx) =>
      executeStudies(tx, owner, c, clock.toISOString(), await bump(tx), 'user'),
    );
  };
  const query = async <T>(collection: string, filters: object = {}, clock = now) =>
    (await readStudies(
      db,
      owner,
      'pessoal',
      parseStudiesQuery({ collection, ...filters }),
      clock,
    )) as StudyPage<T>;
  const preview = async (kind: 'content' | 'import', request: unknown) =>
    previewStudies(
      db,
      owner,
      'pessoal',
      parseStudyPreviewRequest({ kind, request }),
      now,
    ) as Promise<StudyPreview>;
  return { owner, subject, command, query, preview };
}

test('domínio: nova versão colada vira itens com tipo e páginas opcionais', () => {
  const items = parseCurriculumOutline(
    '1. Aula de abertura | aula | p. 3-5\n\n- Lista de exercícios | exercícios\nLeitura livre',
  );
  assert.deepEqual(items, [
    { title: 'Aula de abertura', kind: 'lesson', pages: [3, 4, 5] },
    { title: 'Lista de exercícios', kind: 'exercise', pages: null },
    { title: 'Leitura livre', kind: null, pages: null },
  ]);
  assert.throws(() => parseCurriculumOutline('Aula | desconhecido'), isError('VALIDATION_ERROR'));
  assert.throws(() => parseCurriculumOutline('  \n '), isError('VALIDATION_ERROR'));
  assert.throws(
    () =>
      parseStudiesCommand({
        type: 'studyReview.generate',
        scope: 'pessoal',
        subjectId: randomUUID(),
        plannedDate: '2030-02-04',
      }),
    isError('VALIDATION_ERROR'),
  );
});

test('ciclo FSRS: gera do estudado, fila do dia, notas Again/Good reagendam e histórico fica registrado', async () => {
  const f = await fixture();
  const curriculumId = (
    await f.command({
      type: 'studyCurriculum.create',
      scope: 'pessoal',
      subjectId: f.subject,
      title: '[Fictício] Mecânica',
      activities: ['Cinemática', 'Dinâmica', 'Energia'].map((title, i) => ({
        title,
        kind: 'lesson',
        pages: [i + 1],
        referenceIds: [],
        originalDate: null,
      })),
    })
  ).entityId;
  const activities = (await f.query<CurriculumActivity>('activities', { curriculumId })).items;
  await f.command({
    type: 'studyActivity.report',
    scope: 'pessoal',
    curriculumId,
    expectedVersion: 1,
    activityIds: [activities[0].id],
    status: 'done',
    performedOn: '2030-02-04',
    completedPart: 'Velocidade e aceleração',
  });
  await assert.rejects(
    f.command({
      type: 'studyReview.generate',
      scope: 'pessoal',
      subjectId: f.subject,
      activityIds: [activities[2].id],
      plannedDate: '2030-02-04',
    }),
    isError('DEPENDENCY_CONFLICT'),
    'não estudado não vira revisão',
  );
  const generated = await f.command({
    type: 'studyReview.generate',
    scope: 'pessoal',
    subjectId: f.subject,
    activityIds: [activities[0].id],
    plannedDate: '2030-02-04',
  });
  assert.equal(generated.eventType, 'studyReview.generated');
  const created = (generated.after as StudyReviewGeneration).created;
  assert.equal(created.length, 1);
  assert.equal(created[0].mode, 'fsrs');
  assert.equal(created[0].activityId, activities[0].id);
  assert.equal(created[0].answer, 'Velocidade e aceleração');
  await assert.rejects(
    f.command({
      type: 'studyReview.generate',
      scope: 'pessoal',
      subjectId: f.subject,
      activityIds: [activities[0].id],
      plannedDate: '2030-02-04',
    }),
    isError('DEPENDENCY_CONFLICT'),
    'revisão aberta não é duplicada',
  );
  const session = (
    await f.command({
      type: 'studySession.record',
      scope: 'pessoal',
      subjectId: f.subject,
      topic: '[Fictício] Vetores',
      date: '2030-02-04',
      seconds: 1200,
      note: 'Soma de vetores',
    })
  ).after as StudySession;
  const fromSession = (
    await f.command({
      type: 'studyReview.generate',
      scope: 'pessoal',
      subjectId: f.subject,
      sessionId: session.id,
      plannedDate: '2030-02-04',
    })
  ).after as StudyReviewGeneration;
  assert.equal(fromSession.created[0].title, '[Fictício] Vetores');
  assert.equal(fromSession.created[0].sessionId, session.id);

  const queue = await f.query<StudyReview>('reviews', { status: 'active', to: '2030-02-04' });
  assert.equal(queue.total, 2, 'fila do dia');
  const later = new Date('2030-02-04T12:05:00Z');
  const good = await f.command(
    {
      type: 'studyReview.record',
      scope: 'pessoal',
      id: created[0].id,
      expectedVersion: 1,
      rating: 3,
      response: 'Lembrei das fórmulas',
      reviewedAt: later.toISOString(),
      nextDate: null,
    },
    later,
  );
  const afterGood = good.after as StudyReview & { log: StudyReviewLog };
  assert.equal(afterGood.repetitions, 1);
  assert.ok(afterGood.dueAt > later.toISOString());
  assert.equal(afterGood.log.rating, 3);
  const again = await f.command(
    {
      type: 'studyReview.record',
      scope: 'pessoal',
      id: fromSession.created[0].id,
      expectedVersion: 1,
      rating: 1,
      response: '',
      reviewedAt: later.toISOString(),
      nextDate: null,
    },
    later,
  );
  const afterAgain = again.after as StudyReview;
  assert.ok(afterAgain.fsrs && afterAgain.dueAt < afterGood.dueAt, 'Again volta antes que Good');
  const logs = await f.query<StudyReviewLog>('review-logs', { reviewId: created[0].id });
  assert.equal(logs.total, 1);
  assert.equal(logs.items[0].source, 'user');
});

test('atualização seletiva: prévia de diferenças protege o estudado e aplica só o selecionado', async () => {
  const f = await fixture();
  const curriculumId = (
    await f.command({
      type: 'studyCurriculum.create',
      scope: 'pessoal',
      subjectId: f.subject,
      title: '[Fictício] Óptica',
      activities: ['Reflexão', 'Refração', 'Lentes', 'Espelhos'].map((title, i) => ({
        title,
        kind: 'lesson',
        pages: [i + 1],
        referenceIds: [],
        originalDate: null,
      })),
    })
  ).entityId;
  const [reflexao, refracao, lentes, espelhos] = (
    await f.query<CurriculumActivity>('activities', { curriculumId })
  ).items;
  await f.command({
    type: 'studyActivity.report',
    scope: 'pessoal',
    curriculumId,
    expectedVersion: 1,
    activityIds: [reflexao.id],
    status: 'done',
    performedOn: '2030-02-04',
  });
  const outline = [
    'Reflexão | p. 9',
    'Refração',
    'Lentes | leitura',
    'Instrumentos ópticos | exercícios | p. 5-6',
  ].join('\n');
  const diff = await f.preview('import', { curriculumId, outline });
  assert.equal(diff.kind, 'import');
  const byTitle = (title: string) =>
    diff.entries!.find((e) => (e.after ?? e.before)!.title === title)!;
  assert.equal(byTitle('Reflexão').action, 'changed');
  assert.equal(byTitle('Reflexão').protected, true);
  assert.equal(byTitle('Reflexão').activity, null, 'protegido não gera mudança aplicável');
  assert.equal(byTitle('Refração').action, 'unchanged');
  assert.equal(byTitle('Lentes').action, 'changed');
  assert.equal(byTitle('Instrumentos ópticos').action, 'added');
  assert.equal(byTitle('Instrumentos ópticos').activity!.afterId, lentes.id);
  assert.equal(byTitle('Espelhos').action, 'removed');
  assert.equal(byTitle('Espelhos').protected, false);
  assert.ok(diff.warnings.some((w) => w.includes('ficam como estão')));

  // Seleção: aceita Lentes e a nova atividade; mantém Espelhos (remoção não selecionada).
  const curriculum = (await f.query<StudyCurriculum>('curricula', { id: curriculumId })).items[0];
  const request = {
    curriculumId,
    expectedVersion: curriculum.version,
    sourceHash: null,
    activities: [byTitle('Lentes').activity, byTitle('Instrumentos ópticos').activity],
    removeIds: [],
  };
  const confirmed = await f.preview('content', request);
  await f.command({
    type: 'studyCurriculum.content',
    scope: 'pessoal',
    ...request,
    fingerprint: confirmed.fingerprint,
    expectedRevision: confirmed.revision,
  });
  const result = (await f.query<CurriculumActivity>('activities', { curriculumId })).items;
  assert.deepEqual(
    result.map((a) => a.title),
    ['Reflexão', 'Refração', 'Lentes', 'Instrumentos ópticos', 'Espelhos'],
  );
  assert.deepEqual(result[0].pages, [1], 'concluída intacta');
  assert.equal(result[0].status, 'done');
  assert.equal(result[2].kind, 'reading');
  assert.deepEqual(result[3].pages, [5, 6]);
  assert.equal(result[4].id, espelhos.id);
  assert.equal(result[1].id, refracao.id);

  // Relato parcial passa a proteger a atividade contra remoção.
  await f.command({
    type: 'studyActivity.report',
    scope: 'pessoal',
    curriculumId,
    expectedVersion: curriculum.version + 1,
    activityIds: [espelhos.id],
    status: 'partial',
    performedOn: '2030-02-04',
    completedPart: 'Planos',
    pendingPart: 'Côncavos',
  });
  const refreshed = (await f.query<StudyCurriculum>('curricula', { id: curriculumId })).items[0];
  const second = await f.preview('import', {
    curriculumId,
    outline: 'Reflexão\nRefração\nLentes | leitura\nInstrumentos ópticos | exercícios | p. 5-6',
  });
  const removal = second.entries!.find((e) => e.activityId === espelhos.id)!;
  assert.equal(removal.action, 'removed');
  assert.equal(removal.protected, true);
  assert.equal(removal.reason, 'Tem relato de realização.');
  await assert.rejects(
    f.preview('content', {
      curriculumId,
      expectedVersion: refreshed.version,
      sourceHash: null,
      activities: [],
      removeIds: [espelhos.id],
    }),
    isError('DEPENDENCY_CONFLICT'),
  );
});

test('Dot: gera revisões e compara nova versão de currículo por HTTP com recibo e origem', async () => {
  const { randomBytes } = await import('node:crypto');
  const { mkdtemp, realpath, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { basename, dirname, join, resolve } = await import('node:path');
  const { createApp } = await import('../apps/api/src/app');
  const { createStore } = await import('../apps/api/src/store');
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-f2-studies-http-'));
  const store = await createStore({ dataDir: directory, clock: () => now }),
    server = createApp({ store });
  const calls: Array<{ method: string; path: string }> = [];
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await store.registerDotCredential(token);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
    const call = async (method: string, path: string, body?: unknown, key = randomUUID()) => {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      };
      if (method !== 'GET') headers['Idempotency-Key'] = key;
      const response = await fetch(`${base}/api/v1${path}?scope=pessoal`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const data = (await response.json()) as any;
      if (response.ok) calls.push({ method, path: '/api/v1' + path });
      return { status: response.status, body: data };
    };
    const owner = store.owner.id;
    const run = (command: Record<string, unknown>) =>
      store.execute(owner, {
        operationId: randomUUID(),
        command: { scope: 'pessoal', ...command } as never,
      });
    const subjectId = (await run({ type: 'subject.create', name: '[Fictício] Química' })).receipt
      .entityId;
    const curriculumId = (
      await run({
        type: 'studyCurriculum.create',
        subjectId,
        title: '[Fictício] Orgânica',
        activities: [
          { title: 'Alcanos', kind: 'lesson', pages: [], referenceIds: [], originalDate: null },
        ],
      })
    ).receipt.entityId;
    const activity = (
      (await store.queryStudies(owner, 'pessoal', {
        collection: 'activities',
        curriculumId,
      })) as StudyPage<CurriculumActivity>
    ).items[0];
    await run({
      type: 'studyActivity.report',
      curriculumId,
      expectedVersion: 1,
      activityIds: [activity.id],
      status: 'done',
      performedOn: '2030-02-04',
      completedPart: '',
      pendingPart: '',
      note: '',
      correctsReportId: null,
    });
    const key = randomUUID();
    const generated = await call(
      'POST',
      '/study/reviews/generate',
      { subjectId, activityIds: [activity.id], plannedDate: '2030-02-04' },
      key,
    );
    assert.equal(generated.status, 201, JSON.stringify(generated.body));
    assert.equal(generated.body.receipt.source, 'dot');
    const replay = await call(
      'POST',
      '/study/reviews/generate',
      { subjectId, activityIds: [activity.id], plannedDate: '2030-02-04' },
      key,
    );
    assert.equal(replay.body.receipt.replayed, true);
    assert.equal(
      (
        await call('POST', '/study/reviews/generate', {
          subjectId,
          activityIds: [activity.id],
          plannedDate: '2030-02-04',
        })
      ).status,
      409,
    );
    const diff = await call('POST', `/study/curricula/${curriculumId}/import-preview`, {
      outline: 'Alcanos | p. 2\nAlcenos',
    });
    assert.equal(diff.status, 200, JSON.stringify(diff.body));
    assert.equal(diff.body.entries[0].protected, true);
    assert.equal(diff.body.entries[1].action, 'added');
    assert.equal(
      (await call('POST', `/study/curricula/${curriculumId}/import-preview`, { outline: '' }))
        .status,
      400,
    );
    assertHttpCoverage('studiesF2', calls, JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8')));
    assert.ok(calls.length >= 3);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-f2-studies-http-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
