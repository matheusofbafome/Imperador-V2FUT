// EST-25/26: provas planejadas, simulados e indicadores independentes (dados fictícios).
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
import type { StudyOverview } from '../packages/contracts/src/studies';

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
test('prova futura é planejada sem nota; realizada vira fato; indicadores ficam separados', async () => {
  const f = await fixture();
  const subject = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Matemática' })).entityId;
  const base = { scope: 'pessoal', subjectId: subject, title: '[Fictício] Prova 1', evidence: '' };
  assert.throws(() => parseStudiesCommand({ type: 'studyEvaluation.create', ...base, performedOn: '2030-02-20', result: '' }), isError('VALIDATION_ERROR'), 'realizada exige resultado');
  assert.throws(() => parseStudiesCommand({ type: 'studyEvaluation.create', ...base, performedOn: '2030-02-20', result: '', phase: 'planned', score: 5, maxScore: 10 }), isError('VALIDATION_ERROR'));
  const planned = await f.command({ type: 'studyEvaluation.create', ...base, performedOn: '2030-02-20', result: '', phase: 'planned', kind: 'exam', targetScore: 8, topicWeights: [{ topic: 'Álgebra', weight: 3 }, { topic: 'Geometria', weight: 1 }] });
  // Uma avaliação realizada no futuro continua recusada.
  await assert.rejects(f.command({ type: 'studyEvaluation.create', ...base, performedOn: '2030-02-20', result: 'x' }), isError('VALIDATION_ERROR'));
  let o = (await f.query('overview')) as StudyOverview;
  assert.equal(o.indicators?.plannedEvaluations, 1);
  assert.equal(o.indicators?.nextEvaluationOn, '2030-02-20');
  assert.equal(o.indicators?.doneEvaluations, 0);
  assert.equal(o.indicators?.averageScorePercent, null);
  // Simulado realizado, com acertos e erros.
  await f.command({ type: 'studyEvaluation.create', ...base, title: '[Fictício] Simulado', kind: 'mock', performedOn: '2030-02-04', result: 'Errei equações', score: 6, maxScore: 10, questions: 20, correct: 12, difficulties: 'Sistemas lineares' });
  o = (await f.query('overview')) as StudyOverview;
  assert.equal(o.indicators?.doneEvaluations, 1);
  assert.equal(o.indicators?.averageScorePercent, 60);
  assert.equal(o.indicators?.questions, 20);
  assert.equal(o.indicators?.correct, 12);
  assert.throws(() => parseStudiesCommand({ type: 'studyEvaluation.create', ...base, performedOn: '2030-02-04', result: 'x', questions: 5, correct: 6 }), isError('VALIDATION_ERROR'));
  // A prova planejada vira realizada no dia; depois não volta a ser planejada.
  const day = new Date('2030-02-20T15:00:00Z');
  const done = await f.command({ type: 'studyEvaluation.update', id: planned.entityId, expectedVersion: 1, ...base, performedOn: '2030-02-20', result: 'Fui bem', score: 9, maxScore: 10 }, day);
  assert.ok(done.entityId);
  await assert.rejects(f.command({ type: 'studyEvaluation.update', id: planned.entityId, expectedVersion: 2, ...base, performedOn: '2030-02-25', result: '', phase: 'planned' }, day), isError('INVALID_STATE'));
});
