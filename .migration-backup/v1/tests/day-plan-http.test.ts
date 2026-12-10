// Item 3 — Dot operates the Central, calendar, policy and replanning over real HTTP (fictitious data).
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import type { Command, SchedulingPolicy } from '@imperador/contracts';
import { emptyTaskDetails, referenceSchedulingPolicy } from '@imperador/domain';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

// 2030-02-04 is a Monday; 08:00Z = 09:00 in Madrid.
const NOW = new Date('2030-02-04T08:00:00Z');

test('Dot: Central, calendário, preferências e replanejamento com CAS, idempotência e Desfazer protegido', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-day-plan-http-'));
  const store = await createStore({ dataDir: directory, clock: () => NOW });
  const server = createApp({ store });
  const calls: SuccessfulHttpCall[] = [];
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await store.registerDotCredential(token);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function call(
      method: string,
      path: string,
      options: { body?: unknown; ifMatch?: string; key?: string; scope?: string } = {},
    ) {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (method !== 'GET') headers['Idempotency-Key'] = options.key ?? randomUUID();
      if (options.ifMatch !== undefined) headers['If-Match'] = options.ifMatch;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const url = `${base}/api/v1${path}${path.includes('?') ? '&' : '?'}scope=${options.scope ?? 'pessoal'}`;
      const response = await fetch(url, {
        method,
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });
      const body = (await response.json()) as any;
      if (response.ok) calls.push({ method, path: `/api/v1${path.split('?')[0]}` });
      return { status: response.status, body, etag: response.headers.get('etag') };
    }
    const owner = store.owner.id;
    const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
    const createTask = async (title: string, dueDate: string, estimateMinutes: number | null) =>
      (await run({ type: 'task.create', scope: 'pessoal', projectId: null, title, dueDate, estimateMinutes }))
        .receipt.entityId;
    const { waitingReason: _w, archivedAt: _a, ...details } = emptyTaskDetails();
    const plan = async (taskId: string, patch: Partial<typeof details>) => {
      const version = (await store.getState(owner, 'pessoal')).tasks.find((t) => t.id === taskId)!.version;
      await run({ type: 'task.details', scope: 'pessoal', taskId, expectedVersion: version, ...details, ...patch });
    };

    // Policy: unconfigured until saved; reference offered, never applied.
    const initial = await call('GET', '/scheduling-policy');
    assert.equal(initial.status, 200);
    assert.equal(initial.body.policy, null);
    assert.equal(initial.body.version, 0);
    assert.deepEqual(initial.body.reference, referenceSchedulingPolicy());
    assert.equal((await call('GET', '/day/overview')).body.capacity.state, 'unconfigured');
    const policy: SchedulingPolicy = { ...referenceSchedulingPolicy(), breakMinutes: 30 };
    const key = randomUUID();
    const saved = await call('PUT', '/scheduling-policy', { body: { policy }, ifMatch: '"0"', key });
    assert.equal(saved.status, 201);
    assert.equal(saved.body.receipt.source, 'dot');
    assert.equal((await call('PUT', '/scheduling-policy', { body: { policy }, ifMatch: '"0"', key })).status, 200);
    assert.equal((await call('PUT', '/scheduling-policy', { body: { policy }, ifMatch: '"0"' })).status, 409);
    assert.equal(
      (await call('PUT', '/scheduling-policy', { body: { policy }, ifMatch: '"1"', scope: 'profissional' })).status,
      400,
    );
    const stored = await call('GET', '/scheduling-policy');
    assert.equal(stored.etag, '"1"');
    assert.deepEqual(stored.body.policy, policy);

    // Tasks (fictitious): one to replan, one external deadline today, one profissional.
    const late = await createTask('Revisar rascunho', '2030-02-15', 60);
    await plan(late, { plannedDate: '2030-02-01', plannedTime: '10:00' });
    const urgent = await createTask('Enviar proposta', MONDAY_DUE, null);
    await plan(urgent, { dueKind: 'external', dueSource: 'Cliente fictício', dueTime: '18:00' });
    await run({ type: 'task.create', scope: 'profissional', projectId: null, title: 'Profissional', dueDate: '2030-02-04' });

    const overview = (await call('GET', '/day/overview')).body;
    assert.equal(overview.policyConfigured, true);
    assert.deepEqual(
      overview.priorities.map((p: { title: string; reason: string }) => [p.title, p.reason]),
      [
        ['Enviar proposta', 'due_today_external'],
        ['Revisar rascunho', 'needs_replan'],
      ],
    );
    assert.equal(overview.nextAction.title, 'Enviar proposta');
    assert.equal((await call('GET', '/day/overview', { scope: 'profissional' })).body.capacity.workMinutes, 0);

    const calendar = (await call('GET', '/calendar?from=2030-02-01&to=2030-02-15')).body;
    assert.ok(calendar.items.some((i: any) => i.sourceId === late && i.kind === 'execution' && i.date === '2030-02-01'));
    assert.ok(calendar.items.some((i: any) => i.sourceId === urgent && i.kind === 'deadline'));
    assert.equal((await call('GET', '/calendar?from=2030-02-01&to=2030-06-01')).status, 400);

    // Rest day is refused for automatic and manual replanning without a dated exception.
    assert.equal((await call('POST', '/day-plan/preview', { body: { day: '2030-02-09', taskIds: [late] } })).status, 400);

    // Preview → apply (exactly the preview) → replay → stale apply refused.
    const preview = (await call('POST', '/day-plan/preview', { body: { day: '2030-02-05', taskIds: [late, urgent] } })).body;
    assert.equal(preview.moves.length, 1);
    assert.equal(preview.moves[0].timeKept, true);
    assert.deepEqual(preview.skipped.map((s: any) => s.reason), ['BEYOND_EXTERNAL_DEADLINE']);
    const apply = {
      day: preview.day,
      fingerprint: preview.fingerprint,
      moves: preview.moves.map((m: any) => ({ taskId: m.taskId, expectedVersion: m.expectedVersion, ...m.after })),
    };
    const applyKey = randomUUID();
    const applied = await call('POST', '/day-plan/replans', { body: apply, key: applyKey });
    assert.equal(applied.status, 201);
    assert.equal((await call('POST', '/day-plan/replans', { body: apply, key: applyKey })).status, 200);
    assert.equal((await call('POST', '/day-plan/replans', { body: apply })).status, 409);
    const batchId = applied.body.receipt.entityId;
    const batch = await call('GET', `/day-plan/replans/${batchId}`);
    assert.equal(batch.etag, '"1"');
    assert.equal(batch.body.status, 'applied');
    // CEN-07: histórico recuperável de replanejamentos (aplicados e desfeitos).
    const history = await call('GET', '/day-plan/replans');
    assert.equal(history.status, 200);
    assert.ok(history.body.items.some((item: any) => item.id === batchId && item.status === 'applied'));
    assert.equal(history.body.items[0].id, batchId, 'o mais recente vem primeiro');
    let moved = (await store.getState(owner, 'pessoal')).tasks.find((t) => t.id === late)!;
    assert.deepEqual([moved.plannedDate, moved.plannedTime], ['2030-02-05', '10:00']);

    // Undo restores identity and the original slot.
    const undone = await call('POST', `/day-plan/replans/${batchId}/undo`, { body: {}, ifMatch: '"1"' });
    assert.equal(undone.status, 201, JSON.stringify(undone.body));
    moved = (await store.getState(owner, 'pessoal')).tasks.find((t) => t.id === late)!;
    assert.deepEqual([moved.plannedDate, moved.plannedTime], ['2030-02-01', '10:00']);
    assert.equal((await call('POST', `/day-plan/replans/${batchId}/undo`, { body: {}, ifMatch: '"2"' })).status, 409);
    // O histórico preserva o estado desfeito, sem apagar o registro.
    assert.equal((await call('GET', '/day-plan/replans')).body.items.find((item: any) => item.id === batchId).status, 'undone');

    // Protected undo: a later edit blocks it instead of being overwritten.
    const second = (await call('POST', '/day-plan/preview', { body: { day: '2030-02-06', taskIds: [late] } })).body;
    const secondBatch = (
      await call('POST', '/day-plan/replans', {
        body: {
          day: second.day,
          fingerprint: second.fingerprint,
          moves: second.moves.map((m: any) => ({ taskId: m.taskId, expectedVersion: m.expectedVersion, ...m.after })),
        },
      })
    ).body.receipt.entityId;
    await plan(late, { plannedDate: '2030-02-07', plannedTime: '11:00' });
    const refused = await call('POST', `/day-plan/replans/${secondBatch}/undo`, { body: {}, ifMatch: '"1"' });
    assert.equal(refused.status, 409);
    moved = (await store.getState(owner, 'pessoal')).tasks.find((t) => t.id === late)!;
    assert.deepEqual([moved.plannedDate, moved.plannedTime], ['2030-02-07', '11:00']);

    // Configured rest days and dated manual exceptions drive the task schedule rule.
    const sundayOnly = { ...policy, restDays: [0], restDayExceptions: [{ date: '2030-02-10', reason: 'Entrega fictícia' }] };
    assert.equal((await call('PUT', '/scheduling-policy', { body: { policy: sundayOnly }, ifMatch: '"1"' })).status, 201);
    await plan(late, { plannedDate: '2030-02-09', plannedTime: null }); // Saturday is now a working day
    await plan(late, { plannedDate: '2030-02-10', plannedTime: null }); // Sunday allowed by the dated exception
    await assert.rejects(plan(late, { plannedDate: '2030-02-17', plannedTime: null }));

    const document = JSON.parse(
      await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'),
    );
    assertHttpCoverage('dayPlan', calls, document);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-day-plan-http-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
const MONDAY_DUE = '2030-02-04';
