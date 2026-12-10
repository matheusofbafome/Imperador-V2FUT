// EST-02/058: cartão de revisão sem matéria (subject_id null) — criação, fila, FSRS e geração de sessão livre.
// Banco PGlite temporário com o schema atual; dados fictícios.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, after } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { parseStudiesCommand, parseStudiesQuery } from '../packages/domain/src/studies';
import { parsePreparationResource } from '../packages/domain/src/preparation-resources';
import { referenceSchedulingPolicy } from '../packages/domain/src/day-plan';
import { executePreparationResource } from '../apps/api/src/preparation-resources';
import { executeStudies, readStudies } from '../apps/api/src/studies';
import { DomainError } from '@imperador/domain';
import type { StudyOverview, StudyPage, StudyReview } from '../packages/contracts/src/studies';
import { applyCurrentSchema } from './schema';

let db: PGlite;
before(async () => {
  db = await PGlite.create();
  await applyCurrentSchema(db);
});
after(async () => {
  await db?.close();
});
// Segunda-feira 04/02/2030, 12h UTC; terça é dia de descanso.
const monday = new Date('2030-02-04T12:00:00Z');
const isError = (code: string) => (error: unknown) => error instanceof DomainError && error.code === code;

async function fixture() {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] EST cartão sem matéria']);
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

test('cartão avulso sem matéria: criado, entra na fila, FSRS funciona e resposta é registrada', async () => {
  const f = await fixture();
  const card = await f.command({
    type: 'studyReview.create', scope: 'pessoal', subjectId: null, mode: 'fsrs',
    title: '[Fictício] Lema de física', prompt: 'Qual a fórmula da energia?', answer: 'E = mc²', plannedDate: '2030-02-04',
  });
  assert.ok(card.entityId);
  const read = async () => ((await f.query('reviews', { id: card.entityId })) as StudyPage<StudyReview>).items[0];
  const item = await read();
  assert.equal(item.subjectId, null, 'cartão nasce sem matéria');
  assert.ok(item.fsrs, 'FSRS criado mesmo sem matéria');
  assert.ok(item.nextIntervals, 'prévia de intervalo disponível');
  assert.equal(item.nextIntervals.length, 4);
  // a fila do dia e a visão geral enxergam o cartão sem matéria
  const queue = (await f.query('reviews', { status: 'active', due: 'now' })) as StudyPage<StudyReview>;
  assert.equal(queue.items.length, 1);
  assert.equal(queue.items[0].subjectId, null);
  const overview = (await f.query('overview')) as StudyOverview;
  assert.equal(overview.dueReviews, 1, 'visão geral conta o cartão sem matéria');
  assert.equal(overview.reviewLoad?.newDueNow, 1);
  // responder o cartão sem matéria avança o FSRS sem quebrar
  const t = new Date(monday.valueOf() + 1000);
  await f.command({ type: 'studyReview.record', scope: 'pessoal', id: card.entityId, expectedVersion: item.version, rating: 3, response: '', reviewedAt: t.toISOString(), nextDate: null }, t);
  const after = await read();
  assert.equal(after.repetitions, 1);
  assert.ok(after.fsrs);
});

test('filtro por matéria ignora os cartões sem matéria; sessão de tema livre gera cartões sem matéria', async () => {
  const f = await fixture();
  const subject = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] História' })).entityId;
  await f.command({ type: 'studyReview.create', scope: 'pessoal', subjectId: subject, mode: 'fsrs', title: '[Fictício] Roma', prompt: 'Capital?', answer: 'Roma', plannedDate: '2030-02-04' });
  await f.command({ type: 'studyReview.create', scope: 'pessoal', subjectId: null, mode: 'fsrs', title: '[Fictício] Lema', prompt: 'Lema?', answer: 'Nunca desistir', plannedDate: '2030-02-04' });
  // filtrar por matéria só devolve o cartão da matéria (não lança erro)
  const bySubject = (await f.query('reviews', { subjectId: subject, status: 'active' })) as StudyPage<StudyReview>;
  assert.equal(bySubject.items.length, 1);
  assert.equal(bySubject.items[0].subjectId, subject);
  // a fila geral mantém os dois cartões
  const all = (await f.query('reviews', { status: 'active', due: 'now' })) as StudyPage<StudyReview>;
  assert.equal(all.items.length, 2);
  assert.ok(all.items.some((r) => r.subjectId === null));
  assert.ok(all.items.some((r) => r.subjectId === subject));
  // cartão sem matéria não se prende a avaliação (que sempre tem matéria)
  await assert.rejects(
    f.command({ type: 'studyReview.create', scope: 'pessoal', subjectId: null, mode: 'fsrs', title: 'x', prompt: 'p?', answer: 'r', plannedDate: '2030-02-04', evaluationId: randomUUID() }),
    isError('DEPENDENCY_CONFLICT'),
  );
  // sessão de tema livre (sem matéria) gera cartões ainda sem matéria
  const session = await f.command({ type: 'studySession.record', scope: 'pessoal', subjectId: null, topic: '[Fictício] Tema livre', date: '2030-02-04', seconds: 600 });
  const gen = await f.command({ type: 'studyReview.generate', scope: 'pessoal', subjectId: null, sessionId: session.entityId, activityIds: [], plannedDate: '2030-02-04' });
  assert.ok(gen.entityId);
  const after = (await f.query('reviews', { status: 'active' })) as StudyPage<StudyReview>;
  const fromSession = after.items.find((r) => r.sessionId === session.entityId);
  assert.ok(fromSession, 'sessão livre virou cartão');
  assert.equal(fromSession.subjectId, null);
});
