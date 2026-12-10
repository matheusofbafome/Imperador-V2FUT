// SAU-01..06 — Saúde: sono preciso (sem arredondar a 15), lote de fatores e limite clínico.
// Dados [Fictício]; banco temporário. Migração 051 aplicada antes do uso (pode ainda não estar no store).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command, HealthCheckin, HealthFactorSeries } from '@imperador/contracts';
import { DomainError, parseHealthCommand } from '@imperador/domain';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

// 2030-02-15 é sexta-feira.
const NOW = new Date('2030-02-15T10:00:00Z');
const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;

/** Abre um store novo já com a migração 051 aplicada (sem registrar a versão no store). */
async function storeAt051(directory: string) {
  await (await createStore({ dataDir: directory, clock: () => NOW })).close();
  const raw = await PGlite.create(join(directory, 'postgres'));
  await raw.exec(
    (await readFile(new URL('../database/051_sau_saude.sql', import.meta.url), 'utf8')).replace(
      /UPDATE schema_version[^\n]*\n?/,
      '',
    ),
  );
  await raw.close();
  return createStore({ dataDir: directory, clock: () => NOW });
}

test('domínio SAU-03: sono em minutos precisos e lote de fatores validado', () => {
  const base = {
    type: 'healthCheckin.create', scope: 'pessoal', date: '2030-02-10',
    mood: null, energy: null, sleepMinutes: null, trainingMinutes: null, note: '',
  };
  assert.ok(parseHealthCommand({ ...base, sleepMinutes: 427 }), '427 min (7h07) é aceito');
  assert.throws(() => parseHealthCommand({ ...base, sleepMinutes: 1441 }), code('VALIDATION_ERROR'));
  const a = randomUUID(),
    b = randomUUID();
  const batch = parseHealthCommand({
    type: 'healthFactorDay.batch', scope: 'pessoal', date: '2030-02-15',
    entries: [{ factorId: a, present: true }, { factorId: b, present: null }],
  });
  assert.equal(batch?.type, 'healthFactorDay.batch');
  assert.throws(
    () => parseHealthCommand({ type: 'healthFactorDay.batch', scope: 'pessoal', date: '2030-02-15', entries: [] }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () => parseHealthCommand({
      type: 'healthFactorDay.batch', scope: 'pessoal', date: '2030-02-15',
      entries: [{ factorId: a, present: true }, { factorId: a, present: false }],
    }),
    code('VALIDATION_ERROR'),
    'fator repetido recusado',
  );
  assert.throws(
    () => parseHealthCommand({
      type: 'healthFactorDay.batch', scope: 'pessoal', date: '2030-02-15',
      entries: [{ factorId: a, present: 'sim' }],
    }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () => parseHealthCommand({
      type: 'healthFactorDay.batch', scope: 'profissional', date: '2030-02-15',
      entries: [{ factorId: a, present: true }],
    }),
    code('VALIDATION_ERROR'),
  );
});

test('store SAU: sono preciso persiste e lote marca vários fatores numa operação', async (t) => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-sau-'));
  const store = await storeAt051(directory);
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(root));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const owner = store.owner.id;
  const run = (command: Record<string, unknown>) =>
    store.execute(owner, { operationId: randomUUID(), command: { scope: 'pessoal', ...command } as Command });

  // Sono preciso: 427 minutos (7h07) sobrevivem ao banco após a migração 051.
  await run({ type: 'healthCheckin.create', date: '2030-02-15', mood: null, energy: 3, sleepMinutes: 427, trainingMinutes: null, note: '' });
  const checkins = (await store.queryHealth(owner, 'pessoal', {
    view: 'checkins', from: '2030-02-15', to: '2030-02-15',
  })) as HealthCheckin[];
  assert.equal(checkins[0].sleepMinutes, 427);

  // Lote: vários fatores presentes/ausentes numa única operação.
  const a = (await run({ type: 'healthFactor.create', name: '[Fictício] Dormiu cedo', description: '' })).receipt.entityId;
  const b = (await run({ type: 'healthFactor.create', name: '[Fictício] Água suficiente', description: '' })).receipt.entityId;
  const result = await run({
    type: 'healthFactorDay.batch', date: '2030-02-15',
    entries: [{ factorId: a, present: true }, { factorId: b, present: false }],
  });
  assert.equal(result.event.type, 'healthFactorDay.batched');
  const series = (await store.queryHealth(owner, 'pessoal', {
    view: 'factorSeries', from: '2030-02-15', to: '2030-02-15',
  })) as HealthFactorSeries;
  assert.deepEqual(series.factors.find((f) => f.id === a)!.states, [true]);
  assert.deepEqual(series.factors.find((f) => f.id === b)!.states, [false]);
  // "sem registro" (null) limpa; dia futuro recusado no lote.
  await run({
    type: 'healthFactorDay.batch', date: '2030-02-15',
    entries: [{ factorId: a, present: null }],
  });
  const afterClear = (await store.queryHealth(owner, 'pessoal', {
    view: 'factorSeries', from: '2030-02-15', to: '2030-02-15',
  })) as HealthFactorSeries;
  assert.deepEqual(afterClear.factors.find((f) => f.id === a)!.states, [null]);
  await assert.rejects(
    run({ type: 'healthFactorDay.batch', date: '2030-02-16', entries: [{ factorId: a, present: true }] }),
    code('VALIDATION_ERROR'),
  );
});

test('Dot SAU: opera lote e sono preciso por HTTP com origem auditada', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-sau-http-'));
  const store = await storeAt051(directory);
  const server = createApp({ store });
  const calls: SuccessfulHttpCall[] = [];
  try {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const session = await fetch(`${base}/api/session`);
    const cookie = session.headers.get('set-cookie')!.split(';')[0];
    const { csrfToken } = (await session.json()) as { csrfToken: string };
    async function call(method: string, path: string, options: { body?: unknown; key?: string } = {}) {
      const headers: Record<string, string> = { Cookie: cookie, Origin: base };
      if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
      if (method !== 'GET') headers['Idempotency-Key'] = options.key ?? randomUUID();
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const url = `${base}/api/v1/health${path}${path.includes('?') ? '&' : '?'}scope=pessoal`;
      const response = await fetch(url, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
      const body = (await response.json()) as any;
      if (response.ok) calls.push({ method, path: `/api/v1/health${path.split('?')[0]}` });
      return { status: response.status, body };
    }

    // Sono preciso via HTTP (427 min) — antes de 051 o banco recusava.
    const checkin = await call('POST', '/checkins', {
      body: { date: '2030-02-15', mood: 'good', energy: 4, sleepMinutes: 427, trainingMinutes: null, note: '' },
    });
    assert.equal(checkin.status, 201, JSON.stringify(checkin.body));
    assert.equal(checkin.body.receipt.source, 'user');

    const a = (await call('POST', '/factors', { body: { name: '[Fictício] Dormiu cedo' } })).body.receipt.entityId;
    const b = (await call('POST', '/factors', { body: { name: '[Fictício] Água suficiente' } })).body.receipt.entityId;
    const batch = await call('POST', '/factor-days/batch', {
      body: { date: '2030-02-15', entries: [{ factorId: a, present: true }, { factorId: b, present: false }] },
    });
    assert.equal(batch.status, 201, JSON.stringify(batch.body));
    assert.equal(batch.body.event.type, 'healthFactorDay.batched');
    assert.equal(batch.body.receipt.source, 'user');

    const series = await call('GET', '/factor-series?from=2030-02-15&to=2030-02-15');
    assert.deepEqual(series.body.factors.map((f: any) => f.states[0]).sort(), [false, true]);

    assertHttpCoverage('healthBatch', calls, JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8')));
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-sau-http-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
