// EST-21: retenção desejada configurável, grupos, previsão de volume (dados fictícios).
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

test('retenção por grupo vai para o cartão e a previsão de volume aparece no overview', async () => {
  const f = await fixture();
  const bio = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Biologia' })).entityId;
  const his = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] História' })).entityId;
  const empty = (await f.query('overview')) as StudyOverview;
  assert.equal(empty.settings?.desiredRetention, 0.9);
  assert.equal(empty.settings?.newCardsPerDay, 20);
  await f.command({
    type: 'studySettings.save', scope: 'pessoal', desiredRetention: 0.85, newCardsPerDay: 10, maxReviewsPerDay: 100,
    groups: [{ id: 'g1', name: 'Exatas', desiredRetention: 0.95, newCardsPerDay: 5, subjectIds: [bio] }],
  });
  const make = (subjectId: string) =>
    f.command({ type: 'studyReview.create', scope: 'pessoal', subjectId, mode: 'fsrs', title: '[Fictício] Cartão', prompt: 'P?', answer: 'R', plannedDate: '2030-02-04' });
  const a = await make(bio);
  const b = await make(his);
  const retention = async (id: string) =>
    Number((await db.query<{ r: string }>("SELECT data->'fsrs'->'config'->>'desiredRetention' r FROM study_reviews WHERE id=$1", [id])).rows[0].r);
  assert.equal(await retention(a.entityId), 0.95, 'grupo sobrepõe o padrão');
  assert.equal(await retention(b.entityId), 0.85, 'padrão global do usuário');
  const overview = (await f.query('overview')) as StudyOverview;
  assert.equal(overview.settings?.version, 1);
  assert.equal(overview.reviewLoad?.newDueNow, 2);
  assert.ok(Array.isArray(overview.reviewLoad?.forecast));
  assert.ok(Array.isArray(overview.subjectProgress));
  assert.throws(() => parseStudiesCommand({ type: 'studySettings.save', scope: 'pessoal', desiredRetention: 0.5, newCardsPerDay: 1, maxReviewsPerDay: null, groups: [] }));
});

test('EST-04: matéria guarda etiquetas e relação interdisciplinar; edição sem os campos preserva', async () => {
  const f = await fixture();
  const a = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Física' })).entityId;
  const b = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Cálculo', tags: ['exatas', 'exatas', 'base'], relatedSubjectIds: [a] })).entityId;
  const read = async (id: string) =>
    (await db.query<{ tags: string[]; related_subject_ids: string[]; version: number }>('SELECT tags,related_subject_ids,version FROM study_subjects WHERE id=$1', [id])).rows[0];
  let row = await read(b);
  assert.deepEqual(row.tags, ['exatas', 'base']);
  assert.deepEqual(row.related_subject_ids, [a]);
  await f.resource({ type: 'subject.update', scope: 'pessoal', subjectId: b, expectedVersion: row.version, name: '[Fictício] Cálculo I', objective: '' });
  row = await read(b);
  assert.deepEqual(row.tags, ['exatas', 'base'], 'edição sem tags preserva');
  await assert.rejects(f.resource({ type: 'subject.update', scope: 'pessoal', subjectId: b, expectedVersion: row.version, name: '[Fictício] Cálculo I', objective: '', relatedSubjectIds: [b] }));
});
