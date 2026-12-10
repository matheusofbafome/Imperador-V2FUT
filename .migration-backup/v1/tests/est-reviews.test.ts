// EST-19/20: vencimento em dia de descanso, horário da próxima disponibilidade e fila (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test, { before, after } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { parseStudiesCommand, parseStudiesQuery } from '../packages/domain/src/studies';
import { parsePreparationResource } from '../packages/domain/src/preparation-resources';
import { referenceSchedulingPolicy } from '../packages/domain/src/day-plan';
import { executePreparationResource } from '../apps/api/src/preparation-resources';
import { executeStudies, readStudies } from '../apps/api/src/studies';
import type { StudyOverview, StudyPage, StudyReview } from '../packages/contracts/src/studies';

let db: PGlite;
before(async () => {
  db = await PGlite.create();
  const dir = new URL('../database/', import.meta.url);
  for (const file of (await readdir(dir)).filter((x) => /^\d+.*\.sql$/.test(x)).sort())
    try {
      await db.exec(await readFile(new URL(file, dir), 'utf8'));
    } catch (error) {
      // Migrações de outras frentes (041+) em andamento não devem derrubar os testes de Estudos (038-040).
      if (parseInt(file, 10) <= 40) throw error;
    }
});
after(async () => {
  await db?.close();
});
// Segunda-feira 04/02/2030, 12h UTC (9h em São Paulo). Terça é dia de descanso.
const monday = new Date('2030-02-04T12:00:00Z');
async function fixture() {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] EST revisões']);
  await db.query("INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')", [owner]);
  await db.query(
    "INSERT INTO scheduling_policies(owner_id,policy,version,source,created_at,updated_at) VALUES($1,$2::jsonb,1,'user',$3,$3)",
    [owner, JSON.stringify({ ...referenceSchedulingPolicy(), timezone: 'America/Sao_Paulo', restDays: [2] }), monday.toISOString()],
  );
  const bump = async (tx: { query: PGlite['query'] }) =>
    (await tx.query<{ revision: number }>("UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal' RETURNING revision", [owner])).rows[0].revision;
  const resource = async (raw: unknown) => {
    const c = parsePreparationResource(raw);
    assert.ok(c);
    return db.transaction(async (tx) => executePreparationResource(tx, owner, c, monday.toISOString(), await bump(tx), 'user'));
  };
  const command = async (raw: unknown, clock = monday) => {
    const c = parseStudiesCommand(raw);
    assert.ok(c);
    return db.transaction(async (tx) => executeStudies(tx, owner, c, clock.toISOString(), await bump(tx), 'user'));
  };
  const query = async (collection: string, filters: object = {}, clock = monday) =>
    readStudies(db, owner, 'pessoal', parseStudiesQuery({ collection, ...filters }), clock);
  return { owner, resource, command, query };
}

test('vencimento em dia de descanso: vencido, adiado por preferência e revisável voluntariamente', async () => {
  const f = await fixture();
  const subject = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Biologia' })).entityId;
  const card = await f.command({
    type: 'studyReview.create', scope: 'pessoal', subjectId: subject, mode: 'fsrs',
    title: '[Fictício] Célula', prompt: 'Organela da respiração?', answer: 'Mitocôndria', plannedDate: '2030-02-04',
  });
  // Vencimento algorítmico numa terça (descanso), apresentação deslocada para quarta.
  await db.query(
    "UPDATE study_reviews SET planned_date='2030-02-06', data=jsonb_set(jsonb_set(data,'{dueAt}','\"2030-02-05T15:00:00.000Z\"'),'{plannedDate}','\"2030-02-06\"') WHERE id=$1",
    [card.entityId],
  );
  const tuesday = new Date('2030-02-05T16:00:00Z');
  const overview = (await f.query('overview', {}, tuesday)) as StudyOverview;
  assert.equal(overview.dueReviews, 0, 'contador de hoje não inclui o adiado');
  assert.equal(overview.deferredReviews, 1, 'o adiado é informado, não escondido');
  // A fila por vencimento real enxerga o cartão e informa a data de apresentação.
  const queue = (await f.query('reviews', { status: 'active', due: 'now' }, tuesday)) as StudyPage<StudyReview>;
  assert.equal(queue.items.length, 1);
  assert.equal(queue.items[0].plannedDate, '2030-02-06');
  assert.equal(queue.items[0].dueAt, '2030-02-05T15:00:00.000Z');
  // Revisão voluntária no descanso é aceita e não reescreve o histórico anterior.
  const done = await f.command(
    { type: 'studyReview.record', scope: 'pessoal', id: card.entityId, expectedVersion: queue.items[0].version, rating: 3, response: '', reviewedAt: tuesday.toISOString(), nextDate: null },
    tuesday,
  );
  assert.ok(done.entityId);
  const after = (await f.query('overview', {}, tuesday)) as StudyOverview;
  assert.equal(after.deferredReviews, 0);
});

test('próxima disponibilidade: horário exato do próximo cartão e fila "later" ordenada', async () => {
  const f = await fixture();
  const subject = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] História' })).entityId;
  const ids: string[] = [];
  for (const title of ['A', 'B'])
    ids.push((await f.command({
      type: 'studyReview.create', scope: 'pessoal', subjectId: subject, mode: 'fsrs',
      title: `[Fictício] ${title}`, prompt: 'P?', answer: 'R', plannedDate: '2030-02-04',
    })).entityId);
  const clock = new Date(monday.valueOf() + 1000);
  const answered = await f.command(
    { type: 'studyReview.record', scope: 'pessoal', id: ids[0], expectedVersion: 1, rating: 1, response: '', reviewedAt: clock.toISOString(), nextDate: null },
    clock,
  );
  // O cartão B continua vencido: sem próxima espera enquanto houver fila.
  const one = (await f.query('overview', {}, clock)) as StudyOverview;
  assert.equal(one.dueReviews, 1);
  // Responder B também: a fila esvazia e a próxima disponibilidade é o menor dueAt futuro.
  const clock2 = new Date(monday.valueOf() + 2000);
  await f.command(
    { type: 'studyReview.record', scope: 'pessoal', id: ids[1], expectedVersion: 1, rating: 1, response: '', reviewedAt: clock2.toISOString(), nextDate: null },
    clock2,
  );
  const empty = (await f.query('overview', {}, new Date(monday.valueOf() + 3000))) as StudyOverview;
  assert.equal(empty.dueReviews, 0);
  const later = (await f.query('reviews', { status: 'active', due: 'later' }, new Date(monday.valueOf() + 3000))) as StudyPage<StudyReview>;
  assert.equal(later.items.length, 2);
  assert.ok(later.items[0].dueAt <= later.items[1].dueAt);
  assert.equal(empty.nextReviewAt, new Date(later.items[0].dueAt).toISOString());
  assert.ok(Date.parse(empty.nextReviewAt!) > monday.valueOf() + 3000);
  assert.ok(answered.entityId);
});

test('EST-20: leitura de um cartão FSRS ativo expõe a prévia do próximo intervalo por nota', async () => {
  const f = await fixture();
  const subject = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Física' })).entityId;
  const card = await f.command({
    type: 'studyReview.create', scope: 'pessoal', subjectId: subject, mode: 'fsrs',
    title: '[Fictício] Força', prompt: 'Segunda lei de Newton?', answer: 'F = m·a', plannedDate: '2030-02-04',
  });
  const page = (await f.query('reviews', { id: card.entityId })) as StudyPage<StudyReview>;
  const item = page.items[0];
  assert.ok(item.nextIntervals, 'cartão ativo FSRS traz a prévia');
  assert.equal(item.nextIntervals.length, 4);
  assert.deepEqual(item.nextIntervals.map((i) => i.rating), [1, 2, 3, 4]);
  for (const interval of item.nextIntervals) assert.ok(interval.intervalDays >= 0);
});
