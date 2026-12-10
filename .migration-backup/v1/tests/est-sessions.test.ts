// EST-02: sessão livre sem matéria/tópico prévio e classificação posterior (dados fictícios).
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
import type { StudySession } from '../packages/contracts/src/studies';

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

test('sessão livre começa sem matéria, é classificada depois e mantém o tempo', async () => {
  const f = await fixture();
  const started = await f.command({
    type: 'studySession.start', scope: 'pessoal', subjectId: null, taskId: null, blockId: null, referenceId: null, topic: 'Estudo livre',
  });
  let version = 1,
    t1 = monday;
  for (let minute = 15; minute <= 45; minute += 15) {
    t1 = new Date(monday.valueOf() + minute * 60_000);
    version = (
      (await f.command({ type: 'studySession.heartbeat', scope: 'pessoal', id: started.entityId, expectedVersion: version }, t1)).after as StudySession
    ).version;
  }
  const current = await f.command(
    { type: 'studySession.finish', scope: 'pessoal', id: started.entityId, expectedVersion: version, note: '' },
    t1,
  );
  const before = current.after as StudySession;
  assert.equal(before.subjectId, null);
  assert.equal(before.effectiveSeconds, 2700);
  const subject = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Física' })).entityId;
  const classified = await f.command(
    { type: 'studySession.classify', scope: 'pessoal', id: started.entityId, expectedVersion: before.version, subjectId: subject, topic: '[Fictício] Cinemática', taskId: null, referenceId: null },
    t1,
  );
  const after = classified.after as StudySession;
  assert.equal(after.subjectId, subject);
  assert.equal(after.topic, '[Fictício] Cinemática');
  assert.equal(after.effectiveSeconds, 2700, 'classificar não altera o tempo');
  const row = (await db.query<{ subject_id: string }>('SELECT subject_id FROM study_sessions WHERE id=$1', [started.entityId])).rows[0];
  assert.equal(row.subject_id, subject, 'a coluna indexada acompanha a classificação');
  // Voltar a "sem matéria" também é permitido (estudo livre continua válido).
  const back = await f.command(
    { type: 'studySession.classify', scope: 'pessoal', id: started.entityId, expectedVersion: after.version, subjectId: null, topic: 'Estudo livre', taskId: null, referenceId: null },
    t1,
  );
  assert.equal((back.after as StudySession).subjectId, null);
});

test('EST-14: duas abas/dispositivos não contam o mesmo tempo; intervalo incerto exige confirmação limitada', async () => {
  const f = await fixture();
  const started = await f.command({
    type: 'studySession.start', scope: 'pessoal', subjectId: null, taskId: null, blockId: null, referenceId: null, topic: 'Estudo livre',
  });
  const at = (min: number) => new Date(monday.valueOf() + min * 60_000);
  // Aba A e aba B leem a versão 1; ambas enviam pulso. Só uma vence (CAS); o tempo não dobra.
  const a = await f.command({ type: 'studySession.heartbeat', scope: 'pessoal', id: started.entityId, expectedVersion: 1 }, at(10));
  await assert.rejects(
    f.command({ type: 'studySession.heartbeat', scope: 'pessoal', id: started.entityId, expectedVersion: 1 }, at(10)),
    (error: unknown) => error instanceof DomainError && error.code === 'VERSION_CONFLICT',
  );
  const sa = a.after as StudySession;
  assert.equal(sa.effectiveSeconds, 600);
  // Pulso repetido no mesmo instante com a versão atual não acrescenta tempo.
  const again = await f.command({ type: 'studySession.heartbeat', scope: 'pessoal', id: started.entityId, expectedVersion: sa.version }, at(10));
  assert.equal((again.after as StudySession).effectiveSeconds, 600);
  // Silêncio de 28 min: nada é contado automaticamente; o usuário decide.
  const gap = await f.command({ type: 'studySession.heartbeat', scope: 'pessoal', id: started.entityId, expectedVersion: (again.after as StudySession).version }, at(38));
  const sg = gap.after as StudySession;
  assert.equal(sg.status, 'recovery_required');
  assert.equal(sg.effectiveSeconds, 600, 'o intervalo incerto não foi creditado');
  await assert.rejects(
    f.command({ type: 'studySession.confirmRecovery', scope: 'pessoal', id: started.entityId, expectedVersion: sg.version, seconds: 29 * 60, note: 'a mais' }, at(38)),
    (error: unknown) => error instanceof DomainError && error.code === 'VALIDATION_ERROR',
  );
  const ok = await f.command({ type: 'studySession.confirmRecovery', scope: 'pessoal', id: started.entityId, expectedVersion: sg.version, seconds: 20 * 60, note: 'li o PDF' }, at(38));
  const so = ok.after as StudySession;
  assert.equal(so.effectiveSeconds, 600 + 1200);
  assert.equal(so.status, 'paused');
});

test('EST-01: a semana tem 7 dias com cronograma por dia; hoje e amanhã permanecem', async () => {
  const f = await fixture();
  const subject = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Química', weeklyPlan: [{ weekday: 3, minutes: 40 }] })).entityId;
  const overview = (await f.query('overview')) as import('../packages/contracts/src/studies').StudyOverview;
  const week = overview.agenda!.week!;
  assert.equal(week.length, 7);
  assert.equal(week[0].date, overview.agenda!.today.date);
  assert.equal(week[1].date, overview.agenda!.tomorrow.date);
  // 04/02/2030 é segunda; quarta (weekday 3) é o terceiro dia.
  const wednesday = week[2].items.find((item) => item.subjectId === subject);
  assert.equal(wednesday?.minutes, 40);
  assert.equal(week[0].items.some((item) => item.subjectId === subject), false);
});

test('EST-02: classificação vincula currículo da própria matéria e recusa o de outra', async () => {
  const f = await fixture();
  const mk = async (name: string) => (await f.resource({ type: 'subject.create', scope: 'pessoal', name })).entityId;
  const a = await mk('[Fictício] Matéria A'),
    b = await mk('[Fictício] Matéria B');
  const cur = (
    await f.command({
      type: 'studyCurriculum.create', scope: 'pessoal', subjectId: a, title: '[Fictício] Currículo A', referenceId: null,
      activities: [{ title: 'Módulo 1', kind: 'lesson', pages: [], referenceIds: [], level: 0 }],
    })
  ).entityId;
  const started = await f.command({ type: 'studySession.start', scope: 'pessoal', subjectId: null, taskId: null, blockId: null, referenceId: null, topic: 'Estudo livre' });
  const ok = await f.command({ type: 'studySession.classify', scope: 'pessoal', id: started.entityId, expectedVersion: 1, subjectId: a, topic: 'Tópico', taskId: null, referenceId: null, curriculumId: cur });
  assert.equal((ok.after as StudySession).curriculumId, cur);
  await assert.rejects(
    f.command({ type: 'studySession.classify', scope: 'pessoal', id: started.entityId, expectedVersion: (ok.after as StudySession).version, subjectId: b, topic: 'Tópico', taskId: null, referenceId: null, curriculumId: cur }),
  );
});

test('EST-16: relato parcial guarda páginas estudadas; reagendar exige parcial e data não passada', async () => {
  const f = await fixture();
  const subject = (await f.resource({ type: 'subject.create', scope: 'pessoal', name: '[Fictício] Leitura' })).entityId;
  const created = await f.command({
    type: 'studyCurriculum.create', scope: 'pessoal', subjectId: subject, title: '[Fictício] Livro', referenceId: null,
    activities: [{ title: 'Capítulo 1', kind: 'reading', pages: [1, 2, 3, 4], referenceIds: [], level: 0 }],
  });
  const cur = created.entityId;
  const acts = (await f.query('activities', { curriculumId: cur })) as { items: Array<{ id: string }> };
  const version = async () => ((await f.query('curricula', { id: cur })) as { items: Array<{ version: number }> }).items[0].version;
  const base = { type: 'studyActivity.report', scope: 'pessoal', curriculumId: cur, activityIds: [acts.items[0].id], performedOn: '2030-02-04', note: '' };
  assert.throws(() => parseStudiesCommand({ ...base, expectedVersion: 1, status: 'done', completedPart: '', pendingPart: '', rescheduleOn: '2030-02-08' }));
  const out = await f.command({ ...base, expectedVersion: await version(), status: 'partial', completedPart: 'Páginas 1-2', pendingPart: 'Páginas 3-4', pagesStudied: [1, 2], rescheduleOn: '2030-02-08' });
  const report = (out.after as { report: { pagesStudied?: number[] } }).report;
  assert.deepEqual(report.pagesStudied, [1, 2]);
  await assert.rejects(f.command({ ...base, expectedVersion: await version(), status: 'partial', completedPart: 'a', pendingPart: 'b', rescheduleOn: '2030-02-01' }));
});
