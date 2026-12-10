// L1 — Estudos (lapidação de vida real): cronograma semanal simples, agenda Hoje/Amanhã com o
// calendário único de descanso, fila FSRS por vencimento real, sessão livre e tolerância de aba oculta.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test, { before, after } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { DomainError } from '@imperador/domain';
import { parseStudiesCommand, parseStudiesQuery } from '../packages/domain/src/studies';
import {
  parsePreparationResource,
  parseStudyWeeklyPlan,
} from '../packages/domain/src/preparation-resources';
import { referenceSchedulingPolicy } from '../packages/domain/src/day-plan';
import { executePreparationResource } from '../apps/api/src/preparation-resources';
import { executeStudies, readStudies } from '../apps/api/src/studies';
import type { StudyOverview, StudyPage, StudyReview, StudySession } from '../packages/contracts/src/studies';
import type { StudySubject } from '../packages/contracts/src/preparation-resources';

let db: PGlite;
before(async () => {
  db = await PGlite.create();
  const dir = new URL('../database/', import.meta.url);
  for (const file of (await readdir(dir)).filter((x) => /^\d+.*\.sql$/.test(x)).sort())
    await db.exec(await readFile(new URL(file, dir), 'utf8'));
});
after(async () => {
  await db?.close();
});
// Segunda-feira, 04/02/2030, 12h UTC (9h em São Paulo).
const now = new Date('2030-02-04T12:00:00Z');
const isError = (code: string) => (error: unknown) =>
  error instanceof DomainError && error.code === code;

async function fixture(restDays: number[] = [2]) {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] Estudos L1']);
  await db.query(
    "INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')",
    [owner],
  );
  await db.query(
    "INSERT INTO scheduling_policies(owner_id,policy,version,source,created_at,updated_at) VALUES($1,$2::jsonb,1,'user',$3,$3)",
    [
      owner,
      JSON.stringify({ ...referenceSchedulingPolicy(), timezone: 'America/Sao_Paulo', restDays }),
      now.toISOString(),
    ],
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
  const command = async (raw: unknown, clock = now) => {
    const c = parseStudiesCommand(raw);
    assert.ok(c);
    return db.transaction(async (tx) =>
      executeStudies(tx, owner, c, clock.toISOString(), await bump(tx), 'user'),
    );
  };
  const query = async (collection: string, filters: object = {}, clock = now) =>
    readStudies(db, owner, 'pessoal', parseStudiesQuery({ collection, ...filters }), clock);
  return { owner, resource, command, query };
}

test('cronograma semanal simples: validação, criação e edição que preserva o plano ausente', async () => {
  assert.throws(() => parseStudyWeeklyPlan([{ weekday: 7, minutes: 30 }]), isError('VALIDATION_ERROR'));
  assert.throws(() => parseStudyWeeklyPlan([{ weekday: 1, minutes: 4 }]), isError('VALIDATION_ERROR'));
  assert.throws(
    () => parseStudyWeeklyPlan([{ weekday: 1, minutes: 30 }, { weekday: 1, minutes: 40 }]),
    isError('VALIDATION_ERROR'),
  );
  const f = await fixture();
  const created = await f.resource({
    type: 'subject.create',
    scope: 'pessoal',
    name: '[Fictício] Inglês',
    weeklyPlan: [
      { weekday: 3, minutes: 20 },
      { weekday: 1, minutes: 30 },
    ],
  });
  const plan = (created.after as unknown as StudySubject).weeklyPlan;
  assert.deepEqual(plan, [
    { weekday: 1, minutes: 30 },
    { weekday: 3, minutes: 20 },
  ]);
  const renamed = await f.resource({
    type: 'subject.update',
    scope: 'pessoal',
    subjectId: created.entityId,
    expectedVersion: 1,
    name: '[Fictício] Inglês técnico',
    objective: '',
  });
  assert.deepEqual((renamed.after as unknown as StudySubject).weeklyPlan, plan);
});

test('agenda Hoje/Amanhã usa o descanso da política (sem sáb/dom fixos) e mostra o cronograma', async () => {
  const f = await fixture([2]); // descanso só às terças
  const subject = (
    await f.resource({
      type: 'subject.create',
      scope: 'pessoal',
      name: '[Fictício] Física',
      weeklyPlan: [{ weekday: 1, minutes: 45 }],
    })
  ).entityId;
  const overview = (await f.query('overview')) as StudyOverview;
  assert.equal(overview.agenda?.today.date, '2030-02-04');
  assert.equal(overview.agenda?.today.restDay, false);
  assert.equal(overview.agenda?.tomorrow.date, '2030-02-05');
  assert.equal(overview.agenda?.tomorrow.restDay, true);
  const planned = overview.agenda!.today.items.find((item) => item.kind === 'plan');
  assert.equal(planned?.subjectId, subject);
  assert.equal(planned?.minutes, 45);
  // Sábado não é descanso nesta política: revisão manual pode ser planejada nele; terça é recusada.
  await f.command({
    type: 'studyReview.create',
    scope: 'pessoal',
    subjectId: subject,
    mode: 'manual',
    title: '[Fictício] Revisar no sábado',
    plannedDate: '2030-02-09',
  });
  await assert.rejects(
    f.command({
      type: 'studyReview.create',
      scope: 'pessoal',
      subjectId: subject,
      mode: 'manual',
      title: '[Fictício] Terça de descanso',
      plannedDate: '2030-02-05',
    }),
    isError('VALIDATION_ERROR'),
  );
});

test('fila FSRS por vencimento real: passo curto não reaparece antes de vencer', async () => {
  const f = await fixture([]);
  const subject = (
    await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Química' })
  ).entityId;
  const card = await f.command({
    type: 'studyReview.create',
    scope: 'pessoal',
    subjectId: subject,
    mode: 'fsrs',
    title: '[Fictício] Cartão',
    prompt: 'H2O?',
    answer: 'Água',
    plannedDate: '2030-02-04',
  });
  const due = async (clock: Date) =>
    ((await f.query('reviews', { status: 'active', to: '2030-02-04', due: 'now' }, clock)) as StudyPage<StudyReview>)
      .items.map((item) => item.id);
  assert.deepEqual(await due(now), [card.entityId]);
  const answered = new Date(now.valueOf() + 1000);
  await f.command(
    {
      type: 'studyReview.record',
      scope: 'pessoal',
      id: card.entityId,
      expectedVersion: 1,
      rating: 1,
      response: '[Fictício] Esqueci',
      reviewedAt: answered.toISOString(),
      nextDate: null,
    },
    answered,
  );
  const review = ((await f.query('reviews', { id: card.entityId })) as StudyPage<StudyReview>).items[0];
  assert.ok(Date.parse(review.dueAt) > answered.valueOf());
  assert.equal(review.plannedDate, '2030-02-04');
  assert.deepEqual(await due(new Date(answered.valueOf() + 2000)), []);
  assert.equal(((await f.query('overview', {}, new Date(answered.valueOf() + 2000))) as StudyOverview).dueReviews, 0);
  assert.deepEqual(await due(new Date(Date.parse(review.dueAt) + 1000)), [card.entityId]);
  assert.throws(() => parseStudiesQuery({ collection: 'reviews', due: 'ontem' }), isError('VALIDATION_ERROR'));
  await assert.rejects(f.query('sessions', { due: 'now' }), isError('VALIDATION_ERROR'));
});

test('sessão livre sem matéria e pulso após aba oculta (até 20 min) sem recuperação forçada', async () => {
  const f = await fixture([]);
  const started = await f.command({
    type: 'studySession.start',
    scope: 'pessoal',
    subjectId: null,
    topic: '[Fictício] Tema livre: leitura',
  });
  const pulse = await f.command(
    { type: 'studySession.heartbeat', scope: 'pessoal', id: started.entityId, expectedVersion: 1 },
    new Date(now.valueOf() + 5 * 60_000),
  );
  const session = pulse.after as StudySession;
  assert.equal(session.status, 'active');
  assert.equal(session.effectiveSeconds, 300);
  const late = await f.command(
    { type: 'studySession.heartbeat', scope: 'pessoal', id: started.entityId, expectedVersion: 2 },
    new Date(now.valueOf() + 5 * 60_000 + 21 * 60_000),
  );
  assert.equal((late.after as StudySession).status, 'recovery_required');
});
