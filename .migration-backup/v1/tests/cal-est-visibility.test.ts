// CAL/CEN/EST: sessões de estudo realizadas no Calendário e revisões na Central do dia (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test, { before, after } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { parseStudiesCommand } from '../packages/domain/src/studies';
import { parsePreparationResource } from '../packages/domain/src/preparation-resources';
import { referenceSchedulingPolicy } from '../packages/domain/src/day-plan';
import { executePreparationResource } from '../apps/api/src/preparation-resources';
import { executeStudies } from '../apps/api/src/studies';
import { readCalendar, readDayOverview } from '../apps/api/src/day-plan';

let db: PGlite;
before(async () => {
  db = await PGlite.create();
  const dir = new URL('../database/', import.meta.url);
  for (const file of (await readdir(dir)).filter((x) => /^\d+.*\.sql$/.test(x)).sort()) await db.exec(await readFile(new URL(file, dir), 'utf8'));
});
after(async () => {
  await db?.close();
});
const monday = new Date('2030-02-04T12:00:00Z');

test('sessão de estudo concluída aparece no calendário; revisões entram na Central sem ocupar capacidade', async () => {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] CAL estudo']);
  await db.query("INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')", [owner]);
  await db.query(
    "INSERT INTO scheduling_policies(owner_id,policy,version,source,created_at,updated_at) VALUES($1,$2::jsonb,1,'user',$3,$3)",
    [owner, JSON.stringify({ ...referenceSchedulingPolicy(), timezone: 'America/Sao_Paulo', restDays: [] }), monday.toISOString()],
  );
  const bump = async (tx: { query: PGlite['query'] }) =>
    (await tx.query<{ revision: number }>("UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal' RETURNING revision", [owner])).rows[0].revision;
  const study = async (raw: unknown, clock = monday) => {
    const c = parseStudiesCommand(raw);
    assert.ok(c);
    return db.transaction(async (tx) => executeStudies(tx, owner, c, clock.toISOString(), await bump(tx), 'user'));
  };
  const rc = parsePreparationResource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Química' });
  assert.ok(rc);
  const subject = (await db.transaction(async (tx) => executePreparationResource(tx, owner, rc, monday.toISOString(), await bump(tx), 'user'))).entityId;

  const started = await study({ type: 'studySession.start', scope: 'pessoal', subjectId: subject, taskId: null, blockId: null, referenceId: null, topic: 'Ligações' });
  let version = 1,
    clock = monday;
  for (let minute = 15; minute <= 45; minute += 15) {
    clock = new Date(monday.valueOf() + minute * 60_000);
    version = ((await study({ type: 'studySession.heartbeat', scope: 'pessoal', id: started.entityId, expectedVersion: version }, clock)).after as { version: number }).version;
  }
  await study({ type: 'studySession.finish', scope: 'pessoal', id: started.entityId, expectedVersion: version, note: '' }, clock);

  // Três cartões: dois vencidos/hoje, um daqui a 3 dias, um fora da janela de 7 dias.
  for (const [i, plannedDate] of ['2030-02-04', '2030-02-04', '2030-02-07', '2030-02-20'].entries())
    await study({ type: 'studyReview.create', scope: 'pessoal', subjectId: subject, mode: 'fsrs', title: `[Fictício] Cartão ${i}`, prompt: 'P?', answer: 'R', plannedDate });

  // Um cartão passa a vencido (ontem): a validação do comando não aceita criar no passado.
  await db.query("UPDATE study_reviews SET planned_date='2030-02-03' WHERE owner_id=$1 AND id=(SELECT id FROM study_reviews WHERE owner_id=$1 AND data->>'title'='[Fictício] Cartão 0')", [owner]);
  const calendar = await db.transaction((tx) => readCalendar(tx, owner, 'pessoal', '2030-02-04', '2030-02-04', monday));
  const session = calendar.items.find((item) => item.sourceType === 'study_session');
  assert.ok(session, 'sessão concluída no calendário');
  assert.equal(session.done, true);
  assert.equal(session.minutes, 45);
  assert.equal(session.title, 'Estudo: [Fictício] Química');
  assert.equal(session.sourceId, started.entityId);

  const before = await db.transaction((tx) => readDayOverview(tx, owner, 'pessoal', monday));
  assert.deepEqual(before.studyReviews, { due: 2, upcoming: 1, upcomingDays: 7, estimatedMinutes: 1 });
  const profissional = await db.transaction((tx) => readDayOverview(tx, owner, 'profissional', monday));
  assert.equal(profissional.studyReviews, undefined, 'revisões só no Pessoal');
  assert.equal(before.capacity.occupiedMinutes, 0, 'revisão não é compromisso fixo');
});
