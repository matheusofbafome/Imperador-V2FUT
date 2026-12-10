// Item 4 — Dot opera a Pomodoro / Lazer inteiro por HTTP real (dados fictícios), com CAS, idempotência e origem.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { rotFocStoreAt } from './rot-foc-fixture';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

let now = Date.parse('2030-02-15T09:00:00Z');
const advance = (minutes: number) => {
  now += minutes * 60_000;
};

test('Dot: inicia, alterna, sinaliza, confirma lacuna, finaliza, descarta e relata por HTTP', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-focus-http-'));
  const store = await rotFocStoreAt(directory, () => new Date(now));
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
      const url = `${base}/api/v1/focus${path}${path.includes('?') ? '&' : '?'}scope=${options.scope ?? 'pessoal'}`;
      const response = await fetch(url, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
      const body = (await response.json()) as any;
      if (response.ok) calls.push({ method, path: `/api/v1/focus${path.split('?')[0]}` });
      return { status: response.status, body, etag: response.headers.get('etag') };
    }
    const ok = async (r: Promise<{ status: number; body: any; etag: string | null }>, status = 201) => {
      const value = await r;
      assert.equal(value.status, status, JSON.stringify(value.body));
      return value;
    };
    const started = (await ok(call('POST', '/executions', { body: { activity: 'free', taskId: null, label: '[Fictício] Escrita', focusMinutes: 25, breakMinutes: 5 } }))).body;
    assert.equal(started.receipt.source, 'dot');
    const id = started.receipt.entityId;
    assert.equal((await call('POST', '/executions', { body: { activity: 'leisure', taskId: null, label: '[Fictício] Música', focusMinutes: 25, breakMinutes: 5 }, scope: 'profissional' })).status, 409, 'uma execução por pessoa');
    const other = (await ok(call('GET', '/active', { scope: 'profissional' }), 200)).body;
    assert.deepEqual([other.execution, other.otherScope], [null, true]);
    advance(2);
    await ok(call('POST', `/executions/${id}/heartbeat`, { body: {}, ifMatch: '"1"' }));
    advance(2);
    await ok(call('POST', `/executions/${id}/transition`, { body: { to: 'interruption', note: 'Porta' }, ifMatch: '"1"' }));
    assert.equal((await call('POST', `/executions/${id}/transition`, { body: { to: 'leisure', note: '' }, ifMatch: '"2"' })).status, 400);
    advance(25);
    const detail = await ok(call('GET', `/executions/${id}`), 200);
    assert.equal(detail.etag, '"2"'); // ARQ-03: o pulso não muda a versão
    assert.equal(detail.body.gapSeconds, 1500);
    assert.equal((await call('POST', `/executions/${id}/finish`, { body: {}, ifMatch: '"2"' })).status, 409, 'lacuna exige confirmação');
    await ok(call('POST', `/executions/${id}/confirm-gap`, { body: { countedMinutes: 1, note: 'Atendi a porta' }, ifMatch: '"2"' }));
    advance(1);
    await ok(call('POST', `/executions/${id}/finish`, { body: {}, ifMatch: '"3"' }));
    const report = (await ok(call('GET', '/report?from=2030-02-15&to=2030-02-15'), 200)).body;
    assert.deepEqual(report.totals, { focusSeconds: 240, breakSeconds: 0, interruptionSeconds: 120, leisureSeconds: 0, unmeasuredSeconds: 1440 });
    const leisure = (await ok(call('POST', '/executions', { body: { activity: 'leisure', taskId: null, label: '[Fictício] Música', focusMinutes: 25, breakMinutes: 5 } }))).body.receipt.entityId;
    await ok(call('POST', `/executions/${leisure}/discard`, { body: {}, ifMatch: '"1"' }));
    assert.equal((await ok(call('GET', '/active'), 200)).body.execution, null);

    // FOC-05: corrigir o tipo de um trecho de execução finalizada; FOC-06: tempo lançado à mão.
    const finished = await ok(call('GET', `/executions/${id}`), 200);
    await ok(call('POST', `/executions/${id}/reclassify`, { body: { segmentIndex: 0, to: 'short_break', note: 'Era pausa' }, ifMatch: finished.etag! }));
    const manual = await ok(call('POST', '/manual', { body: { activity: 'free', taskId: null, label: '[Fictício] Leitura sem cronômetro', date: '2030-02-14', minutes: 45, note: '' } }));
    assert.equal(manual.body.receipt.entityId.length, 36);
    assert.equal((await call('POST', '/manual', { body: { activity: 'free', taskId: null, label: 'x', date: '2030-02-20', minutes: 10, note: '' } })).status, 400, 'nunca futuro');
    const week = (await ok(call('GET', '/report?from=2030-02-14&to=2030-02-15&activity=free'), 200)).body;
    assert.equal(week.days[0].focusSeconds, 2700);

    const document = JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'));
    assertHttpCoverage('focus', calls, document);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-focus-http-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
