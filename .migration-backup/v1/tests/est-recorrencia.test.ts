// EST-06/07: intervalos, pausas, exceções, teto semanal e políticas de atraso (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test, { before, after } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { nextStudyDate, parsePreparationResource } from '../packages/domain/src/preparation-resources';
import { executePreparationResource, reconcileStudyPrograms } from '../apps/api/src/preparation-resources';

let db: PGlite;
before(async () => {
  db = await PGlite.create();
  const dir = new URL('../database/', import.meta.url);
  for (const file of (await readdir(dir)).filter((x) => /^\d+.*\.sql$/.test(x)).sort())
    try {
      await db.exec(await readFile(new URL(file, dir), 'utf8'));
    } catch (error) {
      if (parseInt(file, 10) <= 40) throw error;
    }
});
after(async () => {
  await db?.close();
});

test('nextStudyDate respeita intervalo, pausas, férias e exceções', () => {
  const base = { startDate: '2030-02-04', endDate: null, weekdays: [1] };
  assert.equal(nextStudyDate({ ...base, intervalDays: 3 }, '2030-02-05'), '2030-02-07');
  assert.equal(nextStudyDate({ ...base, weekdays: [0, 1, 2, 3, 4, 5, 6], pauses: [{ from: '2030-02-04', to: '2030-02-20', kind: 'vacation' }] }, '2030-02-04'), '2030-02-21');
  assert.equal(nextStudyDate({ ...base, skipDates: ['2030-02-11'] }, '2030-02-11'), '2030-02-18');
});

test('políticas de atraso e teto semanal', async () => {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] EST recorrência']);
  await db.query("INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')", [owner]);
  const run = async (raw: unknown, clock: Date) => {
    const c = parsePreparationResource(raw);
    assert.ok(c);
    return db.transaction(async (tx) => {
      const revision = (await tx.query<{ revision: number }>("UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal' RETURNING revision", [owner])).rows[0].revision;
      return executePreparationResource(tx, owner, c, clock.toISOString(), revision, 'user');
    });
  };
  const monday = new Date('2030-02-04T12:00:00Z');
  const subject = (await run({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Química' }, monday)).entityId;
  const rows = (program: string) =>
    db.query<{ d: string; s: string; m: number | null }>("SELECT to_char(study_occurrence_date,'YYYY-MM-DD') d, status s, estimate_minutes m FROM tasks WHERE owner_id=$1 AND study_program_id=$2 ORDER BY study_occurrence_date", [owner, program]).then((r) => r.rows);
  const make = async (title: string, extra: Record<string, unknown>) =>
    (await run({ type: 'studyProgram.create', scope: 'pessoal', title, subjectId: subject, projectId: null, stageId: null, goal: '', startDate: '2030-02-04', endDate: null, weekdays: [1, 2, 3, 4, 5, 6, 0], minutes: 30, time: null, ...extra }, monday)).entityId;
  const later = new Date('2030-02-19T12:00:00Z');
  const reconcile = () => db.transaction((tx) => reconcileStudyPrograms(tx, owner, 'pessoal', later));

  const keep = await make('[Fictício] keep', { overduePolicy: 'keep' });
  const redis = await make('[Fictício] redistribute', { overduePolicy: 'redistribute' });
  const resched = await make('[Fictício] reschedule', { overduePolicy: 'reschedule' });
  await reconcile();
  const k = await rows(keep);
  assert.deepEqual(k.map((r) => [r.d, r.s]), [['2030-02-04', 'open'], ['2030-02-19', 'open']], 'keep: atrasada permanece pendente');
  const r = await rows(redis);
  assert.equal(r[0].s, 'cancelled');
  assert.equal(r[1].m, 60, 'redistribute soma os minutos atrasados');
  const s = await rows(resched);
  assert.equal(s.length, 1, 'reschedule move a mesma tarefa');
  assert.equal(s[0].d, '2030-02-19');

  const capped = await make('[Fictício] teto', { sessionsPerWeek: 1, weeklyMinutes: 60 });
  assert.equal((await rows(capped)).length, 1);
  await db.transaction((tx) => reconcileStudyPrograms(tx, owner, 'pessoal', new Date('2030-02-06T12:00:00Z')));
  assert.deepEqual((await rows(capped)).map((x) => x.d), ['2030-02-04', '2030-02-11'], 'semana cheia empurra a prática para a semana seguinte');
});
