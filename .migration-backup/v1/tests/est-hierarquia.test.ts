// EST-08: hierarquia, estimativa e dependências de atividade pela prévia de conteúdo (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test, { before, after } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { DomainError } from '@imperador/domain';
import { parseStudiesCommand, parseStudiesQuery, parseStudyPreviewRequest } from '../packages/domain/src/studies';
import { parsePreparationResource } from '../packages/domain/src/preparation-resources';
import { executePreparationResource } from '../apps/api/src/preparation-resources';
import { executeStudies, previewStudies, readStudies } from '../apps/api/src/studies';
import type { CurriculumActivity, StudyPage } from '../packages/contracts/src/studies';

let db: PGlite;
before(async () => {
  db = await PGlite.create();
  const dir = new URL('../database/', import.meta.url);
  for (const file of (await readdir(dir)).filter((x) => /^\d+.*\.sql$/.test(x)).sort()) {
    try {
      await db.exec(await readFile(new URL(file, dir), 'utf8'));
    } catch (error) {
      // Migrações de outras frentes (041+) em andamento não devem derrubar os testes de Estudos (038-040).
      if (parseInt(file, 10) <= 40) throw error;
    }
  }
});
after(async () => {
  await db?.close();
});
const now = new Date('2030-02-04T12:00:00Z');

test('hierarquia e estimativa persistem; dependência fora do currículo ou em ciclo é recusada', async () => {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] EST hierarquia']);
  await db.query("INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')", [owner]);
  const revise = (tx: { query: PGlite['query'] }) =>
    tx.query<{ revision: number }>("UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal' RETURNING revision", [owner]);
  const subject = (
    await db.transaction(async (tx) => {
      const c = parsePreparationResource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Química' });
      assert.ok(c);
      return executePreparationResource(tx, owner, c, now.toISOString(), (await revise(tx)).rows[0].revision, 'user');
    })
  ).entityId;
  const command = async (raw: unknown) => {
    const c = parseStudiesCommand(raw);
    assert.ok(c);
    return db.transaction(async (tx) => executeStudies(tx, owner, c, now.toISOString(), (await revise(tx)).rows[0].revision, 'user'));
  };
  const created = await command({
    type: 'studyCurriculum.create', scope: 'pessoal', subjectId: subject, title: '[Fictício] Currículo', referenceId: null,
    activities: [
      { title: 'Módulo 1', kind: 'lesson', pages: [], referenceIds: [], level: 0 },
      { title: 'Aula 1.1', kind: 'lesson', pages: [], referenceIds: [], level: 1, estimateMinutes: 45 },
    ],
  });
  const read = async () =>
    ((await readStudies(db, owner, 'pessoal', parseStudiesQuery({ collection: 'activities', curriculumId: created.entityId }), now)) as StudyPage<CurriculumActivity>).items;
  const [root, leaf] = await read();
  assert.equal(leaf.level, 1);
  assert.equal(leaf.estimateMinutes, 45);
  const content = (activities: object[]) => ({
    curriculumId: created.entityId, expectedVersion: 1, sourceHash: null, activities, removeIds: [],
  });
  const preview = (request: object) => previewStudies(db, owner, 'pessoal', parseStudyPreviewRequest({ kind: 'content', request }), now);
  const base = { kind: 'lesson', pages: [], referenceIds: [] };
  await assert.rejects(
    () => preview(content([{ ...base, id: leaf.id, title: leaf.title, dependsOn: [randomUUID()] }])),
    (e) => e instanceof DomainError,
  );
  await assert.rejects(
    () =>
      preview(
        content([
          { ...base, id: root.id, title: root.title, dependsOn: [leaf.id] },
          { ...base, id: leaf.id, title: leaf.title, dependsOn: [root.id] },
        ]),
      ),
    (e) => e instanceof DomainError && /ciclo/.test(e.message),
  );
  const ok = await preview(content([{ ...base, id: leaf.id, title: leaf.title, level: 1, estimateMinutes: 60, dependsOn: [root.id] }]));
  assert.equal(ok.changes.length, 1);
  // EST-10: arquivar tira da lista e preserva a linha (histórico); remover e arquivar juntos é recusado.
  await assert.rejects(
    () => preview({ ...content([]), removeIds: [leaf.id], archiveIds: [leaf.id] }),
    (e) => e instanceof DomainError,
  );
  const archive = { ...content([]), archiveIds: [leaf.id] };
  const p = await preview(archive);
  assert.ok(p.warnings.some((w) => /arquivadas/.test(w)));
  await command({ type: 'studyCurriculum.content', scope: 'pessoal', ...archive, fingerprint: p.fingerprint, expectedRevision: p.revision });
  assert.deepEqual((await read()).map((x) => x.id), [root.id]);
  const row = (await db.query<{ archived_at: string | null; deleted_at: string | null }>('SELECT archived_at,deleted_at FROM study_activities WHERE id=$1', [leaf.id])).rows[0];
  assert.ok(row.archived_at && !row.deleted_at, 'arquivada, não apagada');
});
