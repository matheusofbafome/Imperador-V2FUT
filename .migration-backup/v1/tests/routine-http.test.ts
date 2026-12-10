// Item 4 — Dot opera a Rotina inteira por HTTP real (dados fictícios), com CAS, idempotência e origem.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { rotFocStoreAt } from './rot-foc-fixture';
import { referenceSchedulingPolicy } from '@imperador/domain';
import type { Command } from '@imperador/contracts';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

// 2030-02-15 é sexta-feira.
const NOW = new Date('2030-02-15T10:00:00Z');

test('Dot: regras, ocorrências (feito, adiado, pulado, desfazer), revisão e isolamento por HTTP', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-routine-http-'));
  const store = await rotFocStoreAt(directory, () => NOW);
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
      const url = `${base}/api/v1/routines${path}${path.includes('?') ? '&' : '?'}scope=${options.scope ?? 'pessoal'}`;
      const response = await fetch(url, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
      const body = (await response.json()) as any;
      if (response.ok) calls.push({ method, path: `/api/v1/routines${path.split('?')[0]}` });
      return { status: response.status, body, etag: response.headers.get('etag') };
    }
    const ok = async (r: Promise<{ status: number; body: any; etag: string | null }>, status = 201) => {
      const value = await r;
      assert.equal(value.status, status, JSON.stringify(value.body));
      return value;
    };
    const rule = {
      title: '[Fictício] Leitura',
      kind: 'habit',
      steps: [],
      minutes: 20,
      time: '21:00',
      recurrence: { startDate: '2030-02-11', untilDate: null, excludedDates: ['2030-02-12'], weekly: { interval: 1, weekdays: [1, 2, 3, 4, 5] }, monthly: null },
      quantityUnit: 'páginas',
      quantityTarget: 10,
    };
    const created = (await ok(call('POST', '', { body: rule }))).body;
    assert.equal(created.receipt.source, 'user');
    const id = created.receipt.entityId;
    await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: { type: 'schedulingPolicy.save', scope: 'pessoal', expectedVersion: 0, policy: referenceSchedulingPolicy() } as Command,
    });
    assert.equal((await call('POST', '', { body: rule, scope: 'profissional' })).status, 400, 'Rotina é pessoal');
    assert.equal((await call('POST', '', { body: { ...rule, type: 'x' } })).status, 400);
    const detail = await ok(call('GET', `/${id}`), 200);
    assert.equal(detail.etag, '"1"');
    await ok(call('PATCH', `/${id}`, { body: { ...rule, minutes: 25 }, ifMatch: '"1"' }));
    assert.equal((await call('PATCH', `/${id}`, { body: rule, ifMatch: '"1"' })).status, 409);
    assert.equal((await ok(call('GET', ''), 200)).body.length, 1);

    // Ocorrências: feito hoje (If-Match "0"), replay idempotente, adiar e pular.
    const key = randomUUID();
    const done = { state: 'done', completedSteps: [], quantity: 12, note: '' };
    await ok(call('PUT', `/${id}/occurrences/2030-02-15`, { body: done, ifMatch: '"0"', key }));
    assert.equal((await ok(call('PUT', `/${id}/occurrences/2030-02-15`, { body: done, ifMatch: '"0"', key }), 200)).body.receipt.replayed, true);
    assert.equal((await call('PUT', `/${id}/occurrences/2030-02-12`, { body: done, ifMatch: '"0"' })).status, 400, 'data excluída');
    await ok(call('POST', `/${id}/occurrences/2030-02-14/postpone`, { body: { date: '2030-02-18', time: null }, ifMatch: '"0"' }));
    assert.equal((await call('POST', `/${id}/occurrences/2030-02-13/postpone`, { body: { date: '2030-02-17', time: null }, ifMatch: '"0"' })).status, 409, 'domingo é descanso');
    await ok(call('PUT', `/${id}/occurrences/2030-02-13`, { body: { state: 'skipped', completedSteps: [], quantity: null, note: '' }, ifMatch: '"0"' }));
    await ok(call('DELETE', `/${id}/occurrences/2030-02-13`, { body: {}, ifMatch: '"1"' }));
    const monday = (await ok(call('GET', '/day?date=2030-02-18'), 200)).body;
    assert.equal(monday.plannedMinutes, 45, 'prevista (25, regra nova) + adiada (20: o dia original 14/02 foi planejado pela regra anterior, ROT-05)');
    const review = (await ok(call('GET', '/review'), 200)).body;
    assert.deepEqual(
      { planned: review.lines[0].planned, done: review.lines[0].done, postponed: review.lines[0].postponed, skipped: review.lines[0].skipped, unrecorded: review.lines[0].unrecorded },
      { planned: 4, done: 1, postponed: 1, skipped: 0, unrecorded: 2 },
    );
    // Calendário unificado projeta a Rotina com a identidade (regra, dia original).
    const calendar = await fetch(`${base}/api/v1/calendar?scope=pessoal&from=2030-02-18&to=2030-02-18`, { headers: { Cookie: cookie, Origin: base } });
    const items = ((await calendar.json()) as any).items.filter((i: any) => i.kind === 'routine');
    assert.deepEqual(items.map((i: any) => i.occurrenceKey).sort(), ['2030-02-14', '2030-02-18']);

    await ok(call('POST', `/${id}/pause`, { body: {}, ifMatch: '"2"' }));
    await ok(call('POST', `/${id}/resume`, { body: {}, ifMatch: '"3"' }));
    await ok(call('POST', `/${id}/archive`, { body: {}, ifMatch: '"4"' }));
    assert.equal((await call('PUT', `/${id}/occurrences/2030-02-11`, { body: done, ifMatch: '"0"' })).status, 409, 'arquivada');
    await ok(call('POST', `/${id}/restore`, { body: {}, ifMatch: '"5"' }));
    assert.equal((await call('GET', '', { scope: 'profissional' })).status, 400);

    const document = JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'));
    assertHttpCoverage('routine', calls, document);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-routine-http-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
