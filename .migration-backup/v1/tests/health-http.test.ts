// Item 4 — Dot opera a Saúde inteira por HTTP real (dados fictícios), com CAS, idempotência e origem.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

// 2030-02-15 é sexta-feira.
const NOW = new Date('2030-02-15T10:00:00Z');

test('Dot: registra, edita, remove e lê séries com lacunas por HTTP', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-health-http-'));
  const store = await createStore({ dataDir: directory, clock: () => NOW });
  const server = createApp({ store });
  const calls: SuccessfulHttpCall[] = [];
  try {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const session = await fetch(`${base}/api/session`);
    const cookie = session.headers.get('set-cookie')!.split(';')[0];
    const { csrfToken } = (await session.json()) as { csrfToken: string };
    async function call(method: string, path: string, options: { body?: unknown; ifMatch?: string; key?: string; scope?: string } = {}) {
      const headers: Record<string, string> = { Cookie: cookie, Origin: base };
      if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
      if (method !== 'GET') headers['Idempotency-Key'] = options.key ?? randomUUID();
      if (options.ifMatch !== undefined) headers['If-Match'] = options.ifMatch;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const url = `${base}/api/v1/health${path}${path.includes('?') ? '&' : '?'}scope=${options.scope ?? 'pessoal'}`;
      const response = await fetch(url, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
      const body = (await response.json()) as any;
      if (response.ok) calls.push({ method, path: `/api/v1/health${path.split('?')[0]}` });
      return { status: response.status, body, etag: response.headers.get('etag') };
    }
    const ok = async (r: Promise<{ status: number; body: any; etag: string | null }>, status = 201) => {
      const value = await r;
      assert.equal(value.status, status, JSON.stringify(value.body));
      return value;
    };
    const entry = { date: '2030-02-14', mood: 'good', energy: 4, sleepMinutes: 465, trainingMinutes: null, note: '' };
    const created = (await ok(call('POST', '/checkins', { body: entry }))).body;
    assert.equal(created.receipt.source, 'user');
    const id = created.receipt.entityId;
    assert.equal((await call('POST', '/checkins', { body: entry, scope: 'profissional' })).status, 400, 'Saúde é pessoal');
    assert.equal((await call('POST', '/checkins', { body: { ...entry, mood: null, energy: null, sleepMinutes: null } })).status, 400, 'ao menos um campo');
    const detail = await ok(call('GET', `/checkins/${id}`), 200);
    assert.equal(detail.etag, '"1"');
    await ok(call('PATCH', `/checkins/${id}`, { body: { ...entry, trainingMinutes: 40 }, ifMatch: '"1"' }));
    assert.equal((await call('PATCH', `/checkins/${id}`, { body: entry, ifMatch: '"1"' })).status, 409);
    const other = (await ok(call('POST', '/checkins', { body: { ...entry, date: '2030-02-15', sleepMinutes: null, mood: null } }))).body.receipt.entityId;
    const series = (await ok(call('GET', '/series?from=2030-02-13&to=2030-02-15'), 200)).body;
    assert.deepEqual(series.sleepHours, [null, 7.75, null]);
    assert.deepEqual(series.trainingMinutes, [null, 40, null]);
    assert.deepEqual(series.energy, [null, 4, 4]);
    assert.equal((await ok(call('GET', '/checkins'), 200)).body.length, 2);
    await ok(call('DELETE', `/checkins/${other}`, { body: {}, ifMatch: '"1"' }));
    assert.equal((await call('GET', '/series', { scope: 'profissional' })).status, 400);

    const document = JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'));
    assertHttpCoverage('health', calls, document);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-health-http-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
