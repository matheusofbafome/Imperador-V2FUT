// EST-05/06/07: programa sem projeto, em fim de semana, e ocorrência atrasada que não paralisa (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test, { before, after } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { parsePreparationResource } from '../packages/domain/src/preparation-resources';
import { executePreparationResource, reconcileStudyPrograms } from '../apps/api/src/preparation-resources';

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
const monday = new Date('2030-02-04T12:00:00Z');

test('programa sem projeto, no fim de semana; atraso fica no histórico e não paralisa nem gera retroativos', async () => {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] EST programas']);
  await db.query("INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')", [owner]);
  const command = async (raw: unknown, clock = monday) => {
    const c = parsePreparationResource(raw);
    assert.ok(c);
    return db.transaction(async (tx) => {
      const revision = (await tx.query<{ revision: number }>("UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal' RETURNING revision", [owner])).rows[0].revision;
      return executePreparationResource(tx, owner, c, clock.toISOString(), revision, 'user');
    });
  };
  const subject = (await command({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Inglês' })).entityId;
  await command({
    type: 'studyProgram.create', scope: 'pessoal', title: '[Fictício] Inglês 30 min', subjectId: subject,
    projectId: null, stageId: null, goal: '', startDate: '2030-02-04', endDate: null, weekdays: [6, 0], minutes: 30, time: null,
  });
  const dates = async () =>
    (await db.query<{ d: string; s: string }>("SELECT to_char(study_occurrence_date,'YYYY-MM-DD') d, status s FROM tasks WHERE owner_id=$1 ORDER BY study_occurrence_date", [owner])).rows;
  assert.deepEqual((await dates()).map((r) => r.d), ['2030-02-09'], 'primeira ocorrência cai no sábado, sem projeto');
  const tasks = (await db.query<{ project_id: string | null }>('SELECT project_id FROM tasks WHERE owner_id=$1', [owner])).rows;
  assert.equal(tasks[0].project_id, null);
  // Ausência de 10 dias: a ocorrência de 09/02 ficou atrasada e aberta.
  const later = new Date('2030-02-19T12:00:00Z');
  const made = await db.transaction((tx) => reconcileStudyPrograms(tx, owner, 'pessoal', later));
  assert.equal(made, 1, 'o programa continua gerando, sem centenas de tarefas retroativas');
  const rows = await dates();
  assert.deepEqual(rows.map((r) => r.d), ['2030-02-09', '2030-02-23'], 'a atrasada permanece no histórico; a próxima vem do dia atual');
  assert.equal(rows[0].s, 'cancelled', 'a atrasada vira ocorrência pulada, sem apagar o registro');
  assert.equal(rows[1].s === 'cancelled' || rows[1].s === 'completed', false);
  assert.equal(await db.transaction((tx) => reconcileStudyPrograms(tx, owner, 'pessoal', later)), 0);
});
