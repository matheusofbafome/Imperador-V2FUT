// G5 — Camada db-driver pelo protocolo PostgreSQL REAL: driver `pg` → TCP 127.0.0.1:8781–8785 →
// pglite-socket → PGlite em memória. Sem servidor oficial, sem private/, dados [Fictício].
// Rodar sozinho: node scripts/test-pg.mjs --only tests/pg/g5-pg-store.test.ts
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { INSTANCE_LOCK_KEY, openDatabase, parsePostgresUrl } from '../../apps/api/src/db-driver';
import { createStore } from '../../apps/api/src/store';
import { applyCurrentSchema } from '../schema';
import { startPgRouter, startPgSocket, startupDatabase } from './harness';

const clock = () => new Date('2030-03-01T10:00:00Z');
const target = (url: string) => parsePostgresUrl(url, { requireTls: false, poolMax: 3 });

async function catalog(query: (sql: string) => Promise<{ rows: unknown[] }>) {
  const columns = await query(
    `SELECT table_name, column_name, data_type, is_nullable, column_default
       FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name, column_name`,
  );
  const constraints = await query(
    `SELECT conrelid::regclass::text AS rel, conname, pg_get_constraintdef(oid) AS def
       FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1, 2`,
  );
  const functions = await query(`SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY 1`);
  return { columns: columns.rows, constraints: constraints.rows, functions: functions.rows };
}

test('harness: URL só em loopback, sem TLS, porta G5; StartupMessage roteável', async () => {
  const handle = await startPgSocket();
  try {
    assert.ok(handle.port >= 8781 && handle.port <= 8785, 'porta reservada à G5');
    const parsed = target(handle.url);
    assert.equal(parsed.host, '127.0.0.1');
    assert.equal(parsed.tls, null);
    assert.throws(() => parsePostgresUrl(handle.url, { requireTls: true }), /verify-full/, 'nunca aceito no modo hospedado');
  } finally {
    await handle.stop();
  }
  const startup = Buffer.alloc(64);
  const body = Buffer.from('user\0postgres\0database\0h9\0\0');
  startup.writeInt32BE(8 + body.length, 0);
  startup.writeInt32BE(196608, 4);
  body.copy(startup, 8);
  assert.deepEqual(startupDatabase(startup.subarray(0, 8 + body.length)), { database: 'h9', length: 8 + body.length });
  assert.equal(startupDatabase(startup.subarray(0, 6)), null);
});

test('pg real: migrações 001–033 idênticas às do PGlite direto (colunas, restrições, funções)', async () => {
  const handle = await startPgSocket();
  const reference = new PGlite();
  try {
    const store = await createStore({ database: target(handle.url), clock });
    try {
      const version = await handle.db.query<{ version: number }>('SELECT version FROM schema_version WHERE singleton=true');
      assert.equal(version.rows[0].version, 33);
    } finally {
      await store.close();
    }
    await applyCurrentSchema(reference);
    const viaPg = await catalog((sql) => handle.db.query(sql));
    const direct = await catalog((sql) => reference.query(sql));
    assert.ok(viaPg.columns.length > 300, `catálogo completo (${viaPg.columns.length} colunas)`);
    assert.deepEqual(viaPg, direct, 'migrações pelo driver pg produzem o mesmo schema que o PGlite');
  } finally {
    await reference.close();
    await handle.stop();
  }
});

test('pg real: tipos devolvidos iguais aos do PGlite (int8, numeric, date, timestamptz, json, arrays, bytea)', async () => {
  const handle = await startPgSocket();
  try {
    const opened = await openDatabase(target(handle.url));
    try {
      const sql = `SELECT 42::int8 AS i8, 9007199254740993::int8 AS big, 12.50::numeric AS num, 1.5::float8 AS f8,
        DATE '2030-03-05' AS d, TIMESTAMPTZ '2030-03-05 10:00:00+00' AS ts, '{"a":[1,2]}'::jsonb AS j,
        ARRAY['x','y']::text[] AS arr, ARRAY[1,2]::int4[] AS ints, true AS b, '\\x0102'::bytea AS bin,
        NULL::text AS nothing, count(*) AS cnt FROM (VALUES (1),(2)) v(x)`;
      const viaPg = (await opened.db.query<Record<string, unknown>>(sql)).rows[0];
      const direct = (await handle.db.query<Record<string, unknown>>(sql)).rows[0];
      for (const key of Object.keys(direct)) {
        const a = viaPg[key];
        const b = direct[key];
        const norm = (v: unknown) => (v instanceof Uint8Array ? [...v] : v instanceof Date ? v.toISOString() : v);
        assert.deepEqual(norm(a), norm(b), `coluna ${key}: pg=${String(a)} pglite=${String(b)}`);
      }
      // Parâmetros: o pg converte array JS em literal de array PostgreSQL.
      const params = await opened.db.query<{ t: string[]; j: unknown }>('SELECT $1::text[] AS t, $2::jsonb AS j', [
        ['a', 'b'],
        JSON.stringify([1, 2]),
      ]);
      assert.deepEqual(params.rows[0], { t: ['a', 'b'], j: [1, 2] });
      // Divergência registrada: array JS direto num parâmetro jsonb falha no pg (no PGlite funciona).
      await assert.rejects(opened.db.query('SELECT $1::jsonb AS j', [[1, 2]]), /json/);
      assert.deepEqual((await handle.db.query<{ j: unknown }>('SELECT $1::jsonb AS j', [[1, 2]])).rows[0].j, [1, 2]);
    } finally {
      await opened.db.close();
    }
  } finally {
    await handle.stop();
  }
});

test('pg real: idempotência, conflito de versão (409), rollback e advisory lock de instância', async () => {
  const handle = await startPgSocket();
  try {
    const store = await createStore({ database: target(handle.url), clock });
    const owner = store.owner.id;
    try {
      // Advisory lock de instância presente enquanto aberta.
      const locks = await handle.db.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND objid=$1 AND granted",
        [INSTANCE_LOCK_KEY],
      );
      assert.equal(locks.rows[0].n, 1, 'pg_try_advisory_lock de sessão concedido');

      const operationId = randomUUID();
      const create = {
        type: 'project.create',
        scope: 'pessoal',
        name: '[Fictício] Projeto pg',
        outcome: 'Provar o protocolo real.',
      } as Command;
      const first = await store.execute(owner, { operationId, command: create });
      const again = await store.execute(owner, { operationId, command: create });
      assert.equal(first.receipt.replayed, false);
      assert.equal(again.receipt.replayed, true, 'mesma operação → recibo repetido, sem duplicar');
      assert.equal(again.receipt.entityId, first.receipt.entityId);
      await assert.rejects(
        store.execute(owner, { operationId, command: { ...create, name: '[Fictício] Outro' } as Command }),
        (error: DomainError) => error.code === 'IDEMPOTENCY_CONFLICT',
      );
      const projectId = first.receipt.entityId;
      await store.execute(owner, {
        operationId: randomUUID(),
        command: { type: 'project.update', scope: 'pessoal', projectId, expectedVersion: 1, name: '[Fictício] Renomeado' } as Command,
      });
      await assert.rejects(
        store.execute(owner, {
          operationId: randomUUID(),
          command: { type: 'project.update', scope: 'pessoal', projectId, expectedVersion: 1, name: '[Fictício] Atrasado' } as Command,
        }),
        (error: DomainError) => error.code === 'VERSION_CONFLICT',
      );
      // Concorrência: duas edições simultâneas com a mesma versão → exatamente uma vence.
      const results = await Promise.allSettled(
        ['A', 'B'].map((suffix) =>
          store.execute(owner, {
            operationId: randomUUID(),
            command: { type: 'project.update', scope: 'pessoal', projectId, expectedVersion: 2, name: `[Fictício] ${suffix}` } as Command,
          }),
        ),
      );
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.equal(
        (results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.code,
        'VERSION_CONFLICT',
      );
      const state = await store.getState(owner, 'pessoal');
      assert.equal(state.projects.length, 1);
      assert.equal(state.projects[0].version, 3);
      assert.equal(typeof state.revision, 'number');

      // Rollback: erro dentro da transação não deixa resíduo.
      await assert.rejects(
        store.runHostedAuth(async (tx) => {
          await tx.query('INSERT INTO hosted_login_throttle (key_hash, failures, window_started_at) VALUES ($1, 1, now())', ['b'.repeat(64)]);
          throw new Error('falha simulada');
        }),
        /falha simulada/,
      );
      const residue = await handle.db.query<{ n: number }>('SELECT count(*)::int AS n FROM hosted_login_throttle');
      assert.equal(residue.rows[0].n, 0);
      // Erro de SQL também reverte (transação abortada pelo servidor, conexão devolvida limpa).
      await assert.rejects(store.runHostedAuth((tx) => tx.query('SELECT * FROM tabela_inexistente_g5')), /tabela_inexistente_g5/);
      assert.equal((await store.getState(owner, 'pessoal')).projects.length, 1, 'pool segue utilizável');
    } finally {
      await store.close();
    }
    const after = await handle.db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND objid=$1",
      [INSTANCE_LOCK_KEY],
    );
    assert.equal(after.rows[0].n, 0, 'advisory lock liberado no fechamento');
  } finally {
    await handle.stop();
  }
});

test('roteador: bancos separados por nome numa só porta, reabertura preserva dados, instâncias encerradas', async () => {
  const router = await startPgRouter();
  try {
    const a = await router.acquire('dir-a');
    const b = await router.acquire('dir-b');
    assert.notEqual(a.url, b.url);
    const storeA = await createStore({ database: target(a.url), clock });
    const storeB = await createStore({ database: target(b.url), clock });
    await storeA.execute(storeA.owner.id, {
      operationId: randomUUID(),
      command: { type: 'project.create', scope: 'pessoal', name: '[Fictício] Só em A', outcome: 'Isolamento.' } as Command,
    });
    assert.equal((await storeB.getState(storeB.owner.id, 'pessoal')).projects.length, 0, 'B não enxerga A');
    const ownerA = storeA.owner.id;
    await storeA.close();
    await storeB.close();
    await a.release();
    await b.release();
    assert.equal(router.liveInstances(), 0);
    const reopened = await router.acquire('dir-a');
    const storeA2 = await createStore({ database: target(reopened.url), clock });
    assert.equal(storeA2.owner.id, ownerA, 'mesma identidade após reabrir');
    assert.equal((await storeA2.getState(ownerA, 'pessoal')).projects.length, 1);
    await storeA2.close();
    await reopened.release();
  } finally {
    await router.stop();
  }
});
