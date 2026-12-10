// EST-22/23: cartões granulares e edição segura (dados fictícios).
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
import { DomainError } from '@imperador/domain';
import type { StudyPage, StudyReview } from '../packages/contracts/src/studies';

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

const isError = (code: string) => (error: unknown) => error instanceof DomainError && error.code === code;
test('vários cartões independentes sobre o mesmo assunto; lacunas e IA exigem regras próprias', async () => {
  const f = await fixture();
  const subject = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Biologia' })).entityId;
  const base = { type: 'studyReview.create', scope: 'pessoal', subjectId: subject, mode: 'fsrs', plannedDate: '2030-02-04' };
  const a = await f.command({ ...base, title: '[Fictício] Mitose', prompt: 'Fase em que os cromossomos alinham?', answer: 'Metáfase', cardType: 'qa', tags: ['celula'] });
  const b = await f.command({ ...base, title: '[Fictício] Mitose', prompt: 'Fase em que as cromátides se separam?', answer: 'Anáfase', cardType: 'qa' });
  assert.notEqual(a.entityId, b.entityId, 'mesmo título e assunto não são deduplicados');
  assert.throws(() => parseStudiesCommand({ ...base, title: 'x', prompt: 'sem marcação', cardType: 'cloze' }), isError('VALIDATION_ERROR'));
  const cloze = await f.command({ ...base, title: '[Fictício] Lacuna', prompt: 'A {{c1::mitocôndria}} produz ATP.', answer: '', cardType: 'cloze' });
  assert.ok(cloze.entityId);
  const ai = await f.command({ ...base, title: '[Fictício] IA', prompt: 'Pergunta sugerida?', answer: 'Resposta sugerida', origin: 'ai_suggestion' });
  const read = async (id: string) => ((await f.query('reviews', { id })) as StudyPage<StudyReview>).items[0];
  assert.equal((await read(ai.entityId)).validated, false, 'sugestão de IA nasce não validada');
  assert.equal((await read(a.entityId)).validated, true);
  const edited = await f.command({ type: 'studyReview.update', scope: 'pessoal', id: ai.entityId, expectedVersion: 1, title: '[Fictício] IA', prompt: 'Pergunta sugerida?', answer: 'Resposta revisada por mim', plannedDate: '2030-02-04' });
  assert.ok(edited.entityId);
  assert.equal((await read(ai.entityId)).validated, true, 'a revisão humana valida');
});

test('edição segura: erro de digitação e complemento preservam o histórico; mudança de conceito é recusada', async () => {
  const f = await fixture();
  const subject = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Química' })).entityId;
  const card = await f.command({ type: 'studyReview.create', scope: 'pessoal', subjectId: subject, mode: 'fsrs', title: '[Fictício] Água', prompt: 'Qual a fórmula da água?', answer: 'H2O é a fórmula', plannedDate: '2030-02-04' });
  const t = new Date(monday.valueOf() + 1000);
  await f.command({ type: 'studyReview.record', scope: 'pessoal', id: card.entityId, expectedVersion: 1, rating: 3, response: '', reviewedAt: t.toISOString(), nextDate: null }, t);
  const read = async () => ((await f.query('reviews', { id: card.entityId })) as StudyPage<StudyReview>).items[0];
  let v = (await read()).version;
  const update = (prompt: string, answer: string) =>
    f.command({ type: 'studyReview.update', scope: 'pessoal', id: card.entityId, expectedVersion: v, title: '[Fictício] Água', prompt, answer, plannedDate: '2030-02-04' }, t);
  await update('Qual a fórmula da água?', 'H2O é a fórmula.');
  let r = await read();
  v = r.version;
  assert.equal(r.repetitions, 1, 'o histórico de memória permanece');
  assert.equal(r.contentEdits?.at(-1)?.kind, 'typo');
  await update('Qual a fórmula da água?', 'H2O é a fórmula. Dois hidrogênios e um oxigênio.');
  r = await read();
  v = r.version;
  assert.equal(r.contentEdits?.at(-1)?.kind, 'complement');
  assert.ok(r.fsrs, 'estado FSRS intacto');
  await assert.rejects(update('Qual o ponto de fusão do ferro?', 'Cerca de 1538 graus'), isError('INVALID_STATE'));
});
