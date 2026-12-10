// F2 — fatores presente/ausente da Saúde: domínio puro, store e HTTP do Dot. Dados fictícios, banco temporário.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { Command, HealthFactor, HealthFactorSeries } from '@imperador/contracts';
import { DomainError, healthFactorSeries, parseHealthCommand } from '@imperador/domain';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

const NOW = new Date('2030-02-15T10:00:00Z');
const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;

async function temporaryStore(prefix: string) {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, prefix));
  const store = await createStore({ dataDir: directory, clock: () => NOW });
  return {
    store,
    async close() {
      await store.close();
      assert.equal(dirname(resolve(directory)), root);
      assert.ok(basename(directory).startsWith(prefix));
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

test('domínio: comandos de fator validados e série descritiva sem tratar lacuna como ausente', () => {
  const id = randomUUID();
  assert.ok(
    parseHealthCommand({
      type: 'healthFactor.create',
      scope: 'pessoal',
      name: '[Fictício] Café após 16h',
      description: '',
    }),
  );
  assert.throws(
    () =>
      parseHealthCommand({
        type: 'healthFactor.create',
        scope: 'pessoal',
        name: '  ',
        description: '',
      }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseHealthCommand({
        type: 'healthFactor.create',
        scope: 'profissional',
        name: 'x',
        description: '',
      }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseHealthCommand({
        type: 'healthFactorDay.set',
        scope: 'pessoal',
        factorId: id,
        date: '2030-02-15',
        present: 'sim',
        expectedVersion: null,
      }),
    code('VALIDATION_ERROR'),
  );
  const series = healthFactorSeries({
    from: '2030-02-13',
    to: '2030-02-15',
    factors: [
      { id: 'a', name: 'A', archived: false },
      { id: 'b', name: 'B', archived: false },
    ],
    days: [
      {
        factorId: 'a',
        date: '2030-02-13',
        present: true,
        version: 1,
        recordedAt: '',
        source: 'user',
      },
      {
        factorId: 'b',
        date: '2030-02-13',
        present: true,
        version: 1,
        recordedAt: '',
        source: 'user',
      },
      {
        factorId: 'a',
        date: '2030-02-14',
        present: false,
        version: 2,
        recordedAt: '',
        source: 'user',
      },
      {
        factorId: 'b',
        date: '2030-02-15',
        present: true,
        version: 1,
        recordedAt: '',
        source: 'user',
      },
    ],
  });
  assert.deepEqual(series.factors[0].states, [true, false, null]);
  assert.equal(series.factors[0].unrecordedDays, 1);
  assert.deepEqual(series.cooccurrence, [
    { firstId: 'a', secondId: 'b', bothPresent: 1, bothRecorded: 1 },
  ]);
});

test('store: cadastra, marca, corrige, limpa, arquiva e consulta série com CAS', async () => {
  const { store, close } = await temporaryStore('imperador-f2-health-');
  try {
    const owner = store.owner.id;
    const run = (command: Record<string, unknown>) =>
      store.execute(owner, {
        operationId: randomUUID(),
        command: { scope: 'pessoal', ...command } as Command,
      });
    const factor = (
      await run({
        type: 'healthFactor.create',
        name: '[Fictício] Dormiu após 23h',
        description: '',
      })
    ).receipt.entityId;
    const other = (
      await run({
        type: 'healthFactor.create',
        name: '[Fictício] Café após 16h',
        description: 'Marcação pessoal',
      })
    ).receipt.entityId;
    await assert.rejects(
      run({ type: 'healthFactor.create', name: '[fictício] dormiu após 23h ', description: '' }),
      code('DEPENDENCY_CONFLICT'),
    );
    await run({
      type: 'healthFactorDay.set',
      factorId: factor,
      date: '2030-02-14',
      present: true,
      expectedVersion: null,
    });
    await run({
      type: 'healthFactorDay.set',
      factorId: other,
      date: '2030-02-14',
      present: true,
      expectedVersion: null,
    });
    await assert.rejects(
      run({
        type: 'healthFactorDay.set',
        factorId: factor,
        date: '2030-02-14',
        present: false,
        expectedVersion: null,
      }),
      code('VERSION_CONFLICT'),
      'dia já marcado exige versão',
    );
    await run({
      type: 'healthFactorDay.set',
      factorId: factor,
      date: '2030-02-14',
      present: false,
      expectedVersion: 1,
    });
    await assert.rejects(
      run({
        type: 'healthFactorDay.set',
        factorId: factor,
        date: '2030-02-16',
        present: true,
        expectedVersion: null,
      }),
      code('VALIDATION_ERROR'),
      'futuro recusado',
    );
    await run({
      type: 'healthFactorDay.set',
      factorId: factor,
      date: '2030-02-15',
      present: true,
      expectedVersion: null,
    });
    await run({
      type: 'healthFactorDay.clear',
      factorId: factor,
      date: '2030-02-15',
      expectedVersion: 1,
    });
    await run({
      type: 'healthFactorDay.set',
      factorId: factor,
      date: '2030-02-15',
      present: true,
      expectedVersion: 2,
    });
    const series = (await store.queryHealth(owner, 'pessoal', {
      view: 'factorSeries',
      from: '2030-02-13',
      to: '2030-02-15',
    })) as HealthFactorSeries;
    const first = series.factors.find((f) => f.id === factor)!;
    assert.deepEqual(first.states, [null, false, true]);
    assert.deepEqual(first.versions, [null, 2, 3]);
    assert.equal(series.cooccurrence[0].bothPresent, 0);
    assert.equal(series.cooccurrence[0].bothRecorded, 1);
    await run({ type: 'healthFactor.archive', factorId: other, expectedVersion: 1 });
    await assert.rejects(
      run({
        type: 'healthFactorDay.set',
        factorId: other,
        date: '2030-02-15',
        present: true,
        expectedVersion: null,
      }),
      code('INVALID_STATE'),
    );
    const active = (await store.queryHealth(owner, 'pessoal', {
      view: 'factors',
    })) as HealthFactor[];
    assert.deepEqual(
      active.map((f) => f.id),
      [factor],
    );
    const withArchived = (await store.queryHealth(owner, 'pessoal', {
      view: 'factorSeries',
      from: '2030-02-13',
      to: '2030-02-15',
    })) as HealthFactorSeries;
    assert.equal(withArchived.factors.length, 2, 'arquivado com marcações permanece na série');
    await run({ type: 'healthFactor.restore', factorId: other, expectedVersion: 2 });
    await run({
      type: 'healthFactor.update',
      factorId: factor,
      expectedVersion: 1,
      name: '[Fictício] Dormiu depois das 23h',
      description: '',
    });
    await assert.rejects(
      store.queryHealth(owner, 'profissional', { view: 'factors' }),
      code('VALIDATION_ERROR'),
    );
  } finally {
    await close();
  }
});

test('Dot: opera fatores por HTTP com Idempotency-Key, If-Match e origem auditada', async () => {
  const { store, close } = await temporaryStore('imperador-f2-health-http-');
  const server = createApp({ store });
  const calls: SuccessfulHttpCall[] = [];
  try {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const session = await fetch(`${base}/api/session`);
    const cookie = session.headers.get('set-cookie')!.split(';')[0];
    const { csrfToken } = (await session.json()) as { csrfToken: string };
    async function call(
      method: string,
      path: string,
      options: { body?: unknown; ifMatch?: string; key?: string } = {},
    ) {
      const headers: Record<string, string> = { Cookie: cookie, Origin: base };
      if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
      if (method !== 'GET') headers['Idempotency-Key'] = options.key ?? randomUUID();
      if (options.ifMatch !== undefined) headers['If-Match'] = options.ifMatch;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const url = `${base}/api/v1/health${path}${path.includes('?') ? '&' : '?'}scope=pessoal`;
      const response = await fetch(url, {
        method,
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });
      const body = (await response.json()) as any;
      if (response.ok) calls.push({ method, path: `/api/v1/health${path.split('?')[0]}` });
      return { status: response.status, body, etag: response.headers.get('etag') };
    }
    const key = randomUUID();
    const created = await call('POST', '/factors', {
      body: { name: '[Fictício] Tela antes de dormir' },
      key,
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.receipt.source, 'user');
    const replay = await call('POST', '/factors', {
      body: { name: '[Fictício] Tela antes de dormir' },
      key,
    });
    assert.equal(replay.body.receipt.replayed, true);
    const id = created.body.receipt.entityId;
    const detail = await call('GET', `/factors/${id}`);
    assert.equal(detail.etag, '"1"');
    assert.equal(
      (await call('PATCH', `/factors/${id}`, { body: { name: '[Fictício] Tela à noite' } })).status,
      428,
    );
    assert.equal(
      (
        await call('PATCH', `/factors/${id}`, {
          body: { name: '[Fictício] Tela à noite', description: '' },
          ifMatch: '"1"',
        })
      ).status,
      201,
    );
    assert.equal(
      (await call('PUT', `/factors/${id}/days/2030-02-14`, { body: { present: true } })).status,
      201,
    );
    assert.equal(
      (await call('PUT', `/factors/${id}/days/2030-02-14`, { body: { present: false } })).status,
      409,
    );
    assert.equal(
      (
        await call('PUT', `/factors/${id}/days/2030-02-14`, {
          body: { present: false },
          ifMatch: '"1"',
        })
      ).status,
      201,
    );
    const series = await call('GET', '/factor-series?from=2030-02-13&to=2030-02-15');
    assert.deepEqual(series.body.factors[0].states, [null, false, null]);
    assert.equal(
      (await call('DELETE', `/factors/${id}/days/2030-02-14`, { body: {}, ifMatch: '"2"' })).status,
      201,
    );
    assert.equal((await call('GET', '/factors')).body.length, 1);
    assert.equal(
      (await call('POST', `/factors/${id}/archive`, { body: {}, ifMatch: '"2"' })).status,
      201,
    );
    assert.equal((await call('GET', '/factors?archived=archived')).body.length, 1);
    assert.equal(
      (await call('POST', `/factors/${id}/restore`, { body: {}, ifMatch: '"3"' })).status,
      201,
    );
    const events = await store.getEvents(store.owner.id, 'pessoal', 0, 50);
    assert.ok(
      events.items.some((e: any) => e.type === 'healthFactorDay.recorded' && e.source === 'user'),
    );
    assertHttpCoverage('healthFactors', calls, JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8')));
    assert.ok(calls.length >= 9);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await close();
  }
});
