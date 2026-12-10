import { readFile as readContract } from 'node:fs/promises';
// G1 — avisos persistidos (agendador idempotente) e fontes novas do calendário. Dados fictícios.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { inQuietWindow, noticeCandidates, parseNoticeCommand } from '@imperador/domain';
import { createApp } from '../apps/api/src/app';
import { runScheduledWork } from '../apps/api/src/notices';
import { createStore } from '../apps/api/src/store';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';
import { applyCurrentSchema } from './schema';

test('regras puras: janela de silêncio, comandos e descanso', () => {
  const quiet = { quietStart: '22:00', quietEnd: '07:00' };
  assert.equal(inQuietWindow('23:30', quiet), true);
  assert.equal(inQuietWindow('06:59', quiet), true);
  assert.equal(inQuietWindow('07:00', quiet), false);
  assert.equal(inQuietWindow('12:00', { quietStart: '12:00', quietEnd: '14:00' }), true);
  assert.equal(inQuietWindow('12:00', { quietStart: null, quietEnd: null }), false);
  assert.throws(() =>
    parseNoticeCommand({ type: 'noticeSettings.save', scope: 'pessoal', expectedVersion: 0, quietStart: '22:00', quietEnd: null, mutedKinds: [] }),
  );
  assert.throws(() =>
    parseNoticeCommand({ type: 'noticeSettings.save', scope: 'pessoal', expectedVersion: 0, quietStart: null, quietEnd: null, mutedKinds: ['x'] }),
  );
  assert.throws(() => parseNoticeCommand({ type: 'notice.snooze', scope: 'pessoal', id: randomUUID(), expectedVersion: 1, until: 'amanhã' }));
  const base = { sourceId: randomUUID(), occurrenceKey: 'due', time: null, minutes: null, done: false, projected: false, linkedTaskId: null };
  const calendar = [
    { ...base, sourceType: 'task' as const, kind: 'deadline' as const, date: '2030-02-09', title: 'A', dueKind: 'target' as const },
    { ...base, sourceId: randomUUID(), sourceType: 'task' as const, kind: 'deadline' as const, date: '2030-02-09', title: 'B', dueKind: 'external' as const },
    { ...base, sourceId: randomUUID(), sourceType: 'routine' as const, kind: 'routine' as const, date: '2030-02-09', title: 'R', dueKind: null },
  ];
  const rest = noticeCandidates({ scope: 'pessoal', today: '2030-02-09', rest: true, muted: [], calendar, reviewsDue: 2 });
  assert.deepEqual(rest.map((c) => c.title), ['Prazo: B']);
  const work = noticeCandidates({ scope: 'pessoal', today: '2030-02-09', rest: false, muted: ['routine_today'], calendar, reviewsDue: 2 });
  assert.deepEqual(work.map((c) => c.kind).sort(), ['review_due', 'task_due', 'task_due']);
});

test('restrição UNIQUE impede o mesmo gatilho duas vezes (duas instâncias)', async () => {
  const db = new PGlite();
  try {
    await applyCurrentSchema(db);
    const owner = randomUUID();
    await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, '[Fictício]']);
    await db.query("INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal')", [owner]);
    const insert = () =>
      db.query(
        `INSERT INTO notices(id,owner_id,scope,kind,trigger_key,title,body,source_type,source_id,link,occurrence_date,generated_at,updated_at)
         VALUES($1,$2,'pessoal','review_due','review_due:2030-02-04','Revisões','1','study_review',NULL,'/estudos/revisoes','2030-02-04',now(),now())
         ON CONFLICT ON CONSTRAINT notices_one_per_trigger DO NOTHING RETURNING id`,
        [randomUUID(), owner],
      );
    const [a, b] = await Promise.all([insert(), insert()]);
    assert.equal(a.rows.length + b.rows.length, 1);
    await assert.rejects(
      db.query(
        `INSERT INTO notices(id,owner_id,scope,kind,trigger_key,title,body,source_type,link,occurrence_date,generated_at,updated_at)
         VALUES($1,$2,'pessoal','review_due','review_due:2030-02-04','x','','study_review','/x','2030-02-04',now(),now())`,
        [randomUUID(), owner],
      ),
    );
  } finally {
    await db.close();
  }
});

test('agendador + caixa de avisos + calendário com marcos e foco, via HTTP do Dot', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-g1-notices-'));
  // 2030-02-04 é segunda-feira; 08:00Z = 09:00 em Madri.
  let now = new Date('2030-02-04T08:00:00Z');
  const store = await createStore({ dataDir: directory, clock: () => now });
  const server = createApp({ store });
  const calls: SuccessfulHttpCall[] = [];
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await store.registerDotCredential(token);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function call(method: string, path: string, options: { body?: unknown; ifMatch?: string; key?: string; scope?: string } = {}) {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (method !== 'GET') headers['Idempotency-Key'] = options.key ?? randomUUID();
      if (options.ifMatch !== undefined) headers['If-Match'] = options.ifMatch;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const url = `${base}/api/v1${path}${path.includes('?') ? '&' : '?'}scope=${options.scope ?? 'pessoal'}`;
      const response = await fetch(url, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
      const body = (await response.json()) as any;
      if (response.ok) calls.push({ method, path: `/api/v1${path.split('?')[0]}` });
      return { status: response.status, body, etag: response.headers.get('etag') };
    }
    const owner = store.owner.id;
    const run = async (command: unknown) => (await store.execute(owner, { operationId: randomUUID(), command })).receipt.entityId;
    const due = await run({ type: 'task.create', scope: 'pessoal', projectId: null, title: '[Fictício] Enviar relatório', dueDate: '2030-02-04' });
    await run({ type: 'task.create', scope: 'pessoal', projectId: null, title: '[Fictício] Longe', dueDate: '2030-02-20' });
    await run({ type: 'task.create', scope: 'profissional', projectId: null, title: '[Fictício] Profissional', dueDate: '2030-02-04' });
    const project = await run({
      type: 'project.create',
      scope: 'pessoal',
      name: '[Fictício] Horta',
      outcome: '[Fictício] Horta produzindo',
      details: { criteria: 'Colheita', description: '', lifecycle: 'active', targetPrecision: 'none', targetValue: null },
    });
    const milestone = await run({ type: 'milestone.create', scope: 'pessoal', projectId: project, title: '[Fictício] Canteiro pronto', criteria: 'Pronto', dueDate: '2030-02-05' });
    const focus = await run({ type: 'focus.start', scope: 'pessoal', activity: 'free', taskId: null, label: '[Fictício] Leitura', focusMinutes: 25, breakMinutes: 5 });
    now = new Date('2030-02-04T08:02:00Z');
    await run({ type: 'focus.finish', scope: 'pessoal', executionId: focus, expectedVersion: 1 });

    // Calendário: marco e foco registrado entram pelos próprios IDs; âmbito não mistura.
    const calendar = (await call('GET', '/calendar?from=2030-02-03&to=2030-02-09')).body;
    const m = calendar.items.find((i: any) => i.kind === 'milestone');
    assert.equal(m.sourceId, milestone);
    assert.equal(m.date, '2030-02-05');
    const f = calendar.items.find((i: any) => i.kind === 'focus');
    assert.equal(f.sourceId, focus);
    assert.equal(f.time, '09:00');
    assert.equal(f.minutes, 2);
    assert.equal(f.projected, false);
    const pro = (await call('GET', '/calendar?from=2030-02-03&to=2030-02-09', { scope: 'profissional' })).body;
    assert.ok(pro.items.every((i: any) => i.kind !== 'milestone' && i.kind !== 'focus'));

    // Antes do agendador: nada; depois: prazo de hoje e marco de amanhã; repetir não duplica.
    assert.equal((await call('GET', '/notices')).body.lastRunAt, null);
    const first = await runScheduledWork(store, now);
    assert.equal(first.created, 3);
    const again = await runScheduledWork(store, now);
    assert.equal(again.created, 0);
    const [x, y] = await Promise.all([store.generateNotices(now), store.generateNotices(now)]);
    assert.equal(x.created + y.created, 0);
    const list = (await call('GET', '/notices')).body;
    assert.equal(list.activeCount, 2);
    assert.equal(list.timezone, 'Europe/Madrid');
    assert.ok(list.lastRunAt);
    const task = list.items.find((n: any) => n.kind === 'task_due');
    assert.equal(task.sourceId, due);
    assert.equal(task.link, `/tarefas/${due}`);
    assert.ok(list.items.some((n: any) => n.kind === 'milestone_due' && n.sourceId === milestone));
    assert.equal((await call('GET', '/notices', { scope: 'profissional' })).body.activeCount, 1);

    // Adiar com If-Match e idempotência; sem If-Match → 428; versão velha → 409.
    const key = randomUUID();
    const until = '2030-02-04T12:00:00.000Z';
    assert.equal((await call('POST', `/notices/${task.id}/snooze`, { body: { until } })).status, 428);
    const snoozed = await call('POST', `/notices/${task.id}/snooze`, { body: { until }, ifMatch: '"1"', key });
    assert.equal(snoozed.status, 201);
    assert.equal(snoozed.body.receipt.source, 'dot');
    assert.equal((await call('POST', `/notices/${task.id}/snooze`, { body: { until }, ifMatch: '"1"', key })).status, 200);
    assert.equal((await call('POST', `/notices/${task.id}/snooze`, { body: { until }, ifMatch: '"1"' })).status, 409);
    assert.equal((await call('POST', `/notices/${task.id}/snooze`, { body: { until: '2030-01-01T00:00:00Z' }, ifMatch: '"2"' })).status, 400);
    let after = (await call('GET', '/notices')).body;
    assert.equal(after.activeCount, 1);
    assert.equal(after.snoozedCount, 1);
    now = new Date('2030-02-04T12:30:00Z');
    after = (await call('GET', '/notices')).body;
    assert.equal(after.activeCount, 2);

    // Dispensar; o gatilho não volta a gerar aviso.
    assert.equal((await call('POST', `/notices/${task.id}/dismiss`, { body: {}, ifMatch: '"2"' })).status, 201);
    assert.equal((await runScheduledWork(store, now)).created, 0);
    assert.equal((await call('GET', '/notices?status=dismissed')).body.items.length, 1);

    // Preferências: silenciar marcos esconde o aviso; janela de silêncio adia a geração.
    const settings = await call('GET', '/notice-settings');
    assert.equal(settings.etag, '"0"');
    const saved = await call('PUT', '/notice-settings', {
      body: { quietStart: '13:00', quietEnd: '07:00', mutedKinds: ['milestone_due'] },
      ifMatch: '"0"',
    });
    assert.equal(saved.status, 201);
    assert.equal((await call('GET', '/notices')).body.activeCount, 0);
    await run({ type: 'task.create', scope: 'pessoal', projectId: null, title: '[Fictício] Novo prazo', dueDate: '2030-02-05' });
    now = new Date('2030-02-04T20:00:00Z');
    const silent = await runScheduledWork(store, now);
    assert.deepEqual(silent.skipped, [{ scope: 'pessoal', reason: 'quiet_window' }]);
    now = new Date('2030-02-05T08:00:00Z');
    assert.equal((await runScheduledWork(store, now)).created, 1);
    assertHttpCoverage('g1', calls, JSON.parse(await readContract(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8')));
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
