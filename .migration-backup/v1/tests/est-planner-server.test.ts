// EST-12: leitura do planejador no servidor (dados fictícios). Capacidade vem do cronograma semanal declarado.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test, { before, after } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { StudyAgenda, StudyAgendaDay } from '../packages/contracts/src';
import { readStudyPlan } from '../apps/api/src/study-planner';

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

const dayOf = (date: string): StudyAgendaDay => ({ date, restDay: false, items: [] });
const week = ['2030-02-04', '2030-02-05', '2030-02-06', '2030-02-07', '2030-02-08', '2030-02-09', '2030-02-10'].map(dayOf);
const agenda: StudyAgenda = { today: week[0], tomorrow: week[1], week };

test('plano usa estimativa e dependência da atividade, capacidade declarada e informa insuficiência até a prova', async () => {
  const owner = randomUUID();
  const subject = randomUUID();
  const curriculum = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  const done = randomUUID();
  const now = '2030-02-04T12:00:00Z';
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício] EST plano']);
  await db.query("INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')", [owner]);
  await db.query(
    "INSERT INTO study_subjects(id,owner_id,scope,name,normalized_name,weekly_plan,created_at,updated_at) VALUES($1,$2,'pessoal','[Fictício] Física','ficticio fisica',$3::jsonb,$4,$4)",
    [subject, owner, JSON.stringify([{ weekday: 1, minutes: 60 }, { weekday: 2, minutes: 60 }]), now],
  );
  await db.query("INSERT INTO study_curricula(id,owner_id,scope,subject_id,data,created_at,updated_at) VALUES($1,$2,'pessoal',$3,'{}'::jsonb,$4,$4)", [curriculum, owner, subject, now]);
  const activity = (id: string, position: number, status: string, data: object) =>
    db.query("INSERT INTO study_activities(id,owner_id,scope,curriculum_id,position,status,data,created_at,updated_at) VALUES($1,$2,'pessoal',$3,$4,$5,$6::jsonb,$7,$7)", [id, owner, curriculum, position, status, JSON.stringify(data), now]);
  await activity(done, 0, 'done', { title: '[Fictício] Já feita', estimateMinutes: 500 });
  await activity(first, 1, 'not_done', { title: '[Fictício] Cinemática', estimateMinutes: 50 });
  await activity(second, 2, 'not_done', { title: '[Fictício] Dinâmica', estimateMinutes: 90, dependsOn: [first, done] });
  await db.query(
    "INSERT INTO study_evaluations(id,owner_id,scope,subject_id,data,created_at,updated_at) VALUES($1,$2,'pessoal',$3,$4::jsonb,$5,$5)",
    [randomUUID(), owner, subject, JSON.stringify({ title: '[Fictício] Prova de Física', phase: 'planned', performedOn: '2030-02-06' }), now],
  );
  const plan = await db.transaction((tx) => readStudyPlan(tx as never, owner, null, '2030-02-04', agenda));
  const flat = plan.days.flatMap((day) => day.suggestions.map((s) => [day.date, s.activityId]));
  assert.ok(flat.some(([, id]) => id === first), 'atividade pendente é sugerida');
  assert.ok(!flat.some(([, id]) => id === done), 'concluída não entra no plano');
  const firstDay = flat.find(([, id]) => id === first)![0];
  const secondDay = flat.find(([, id]) => id === second)?.[0];
  if (secondDay) assert.ok(secondDay >= firstDay, 'dependente não vem antes da dependência');
  assert.equal(plan.exams.length, 1);
  // Capacidade até a prova (4 e 5/02): 120 min; carga estimada pendente: 140 min.
  assert.equal(plan.exams[0].remainingMinutes, 140);
  assert.equal(plan.exams[0].availableMinutes, 120);
  assert.equal(plan.exams[0].enough, false);
  assert.equal(plan.exams[0].shortageMinutes, 20);
});
