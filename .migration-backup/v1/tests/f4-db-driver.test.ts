// Item 6 — Camada de driver: PGlite continua padrão; PostgreSQL via DATABASE_URL usa o pacote `pg`
// carregado dinamicamente. Aqui o PostgreSQL é simulado por um "driver falso" com a interface do pg
// (Pool/connect/query/release/end, parâmetros convertidos como o pg converte) apoiado em PGlite em
// memória. O teste real contra um PostgreSQL gerenciado é etapa de HOMOLOGAÇÃO (docs/Hospedagem.md).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command } from '@imperador/contracts';
import {
  describeTarget,
  loadPgModule,
  openDatabase,
  parsePostgresUrl,
  pgliteCompatibleParser,
  type DatabaseTarget,
  type PgModule,
  type PgQueryResult,
} from '../apps/api/src/db-driver';
import { createStore } from '../apps/api/src/store';

const URL_OK = 'postgresql://imperador_app:[FICTICIA-senha]@db.exemplo.invalid:5432/imperador_v1?sslmode=verify-full';

/** Conversão de parâmetros equivalente ao prepareValue do pg (tudo vira texto, arrays viram literal PG). */
function pgPrepare(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Uint8Array) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value))
    return `{${value
      .map((item) => (item === null ? 'NULL' : Array.isArray(item) ? pgPrepare(item) : `"${String(pgPrepare(item)).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`))
      .join(',')}}`;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

interface FakeState {
  configs: Record<string, unknown>[];
  statements: string[];
  ended: boolean;
  released: number;
  connected: number;
}

function fakePg(db: PGlite, state: FakeState): PgModule {
  const run = async (text: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
    const sql = typeof text === 'string' ? text : text.text;
    const params = typeof text === 'string' ? values : text.values;
    state.statements.push(sql.trim().split(/\s+/).slice(0, 3).join(' '));
    if (params === undefined) {
      // Protocolo simples: vários comandos, devolve um resultado por comando (um só → objeto).
      const out = (await db.exec(sql)).map((r) => ({ rows: r.rows, rowCount: r.affectedRows ?? 0, fields: r.fields }));
      return out.length === 1 ? out[0] : out;
    }
    const r = await db.query(sql, params.map(pgPrepare));
    return { rows: r.rows, rowCount: r.affectedRows ?? 0, fields: r.fields } satisfies PgQueryResult;
  };
  class Pool {
    constructor(config: Record<string, unknown>) {
      state.configs.push(config);
    }
    async connect() {
      if (state.ended) throw new Error('pool encerrado');
      state.connected += 1;
      return { query: run, release: () => void (state.released += 1) };
    }
    async query(config: { text: string; values?: unknown[] }) {
      return (await run(config)) as PgQueryResult;
    }
    async end() {
      state.ended = true;
    }
    on() {
      return this;
    }
  }
  return { Pool };
}

test('DATABASE_URL: TLS verificado obrigatório no modo hospedado, mensagens sem senha', () => {
  const target = parsePostgresUrl(URL_OK, { requireTls: true });
  assert.equal(target.kind, 'postgres');
  assert.equal(target.host, 'db.exemplo.invalid');
  assert.equal(target.database, 'imperador_v1');
  assert.deepEqual(target.tls, { rejectUnauthorized: true, ca: undefined, checkHostname: true });
  assert.equal(parsePostgresUrl(URL_OK.replace('verify-full', 'verify-ca'), { requireTls: true }).tls?.checkHostname, false);
  assert.ok(!describeTarget(target).includes('FICTICIA'), 'descrição sem credenciais');
  for (const bad of [
    URL_OK.replace('?sslmode=verify-full', ''),
    URL_OK.replace('verify-full', 'require'),
    URL_OK.replace('verify-full', 'prefer'),
    URL_OK.replace('verify-full', 'disable'),
  ])
    assert.throws(
      () => parsePostgresUrl(bad, { requireTls: true }),
      (error: Error) => /verify-full/.test(error.message) && !error.message.includes('FICTICIA'),
    );
  assert.throws(() => parsePostgresUrl('mysql://x@h/db', { requireTls: false }), /postgres:\/\//);
  assert.throws(() => parsePostgresUrl(`${URL_OK}&options=-c%20x`, { requireTls: true }), /não suportado/);
  assert.throws(() => parsePostgresUrl('postgres://h.exemplo.invalid/db?sslmode=verify-full', { requireTls: true }), /usuário/);
  assert.throws(() => parsePostgresUrl('postgres://u@h.exemplo.invalid/db?sslmode=disable', { requireTls: false }), /loopback/);
  // Desenvolvimento com PostgreSQL local: sem TLS apenas no loopback e fora do modo hospedado.
  assert.equal(parsePostgresUrl('postgres://u:p@127.0.0.1:5432/v1', { requireTls: false }).tls, null);
  assert.throws(() => parsePostgresUrl('postgres://u:p@127.0.0.1:5432/v1', { requireTls: true }), /verify-full/);
  assert.throws(() => parsePostgresUrl('não é url', { requireTls: true }), (e: Error) => /não é exibido/.test(e.message));
});

test('certificado da autoridade lido de arquivo PEM; arquivo inválido recusado', async () => {
  const root = await realpath(tmpdir());
  const dir = await mkdtemp(join(root, 'imperador-f4-ca-'));
  try {
    const good = join(dir, 'ca.pem');
    const bad = join(dir, 'ruim.pem');
    await writeFile(good, '-----BEGIN CERTIFICATE-----\nRklDVElDSU8=\n-----END CERTIFICATE-----\n');
    await writeFile(bad, 'não é PEM');
    assert.match(parsePostgresUrl(URL_OK, { requireTls: true, caFile: good }).tls!.ca!, /BEGIN CERTIFICATE/);
    assert.throws(() => parsePostgresUrl(URL_OK, { requireTls: true, caFile: bad }), /PEM/);
    assert.throws(() => parsePostgresUrl(URL_OK, { requireTls: true, caFile: join(dir, 'ausente.pem') }), /certificado/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('pacote pg ausente: falha clara ao abrir DATABASE_URL (sem instalar nada)', async () => {
  let installed = true;
  try {
    await loadPgModule();
  } catch (error) {
    installed = false;
    assert.match((error as Error).message, /"pg"\) não está instalado/);
    assert.match((error as Error).message, /aprovação/);
  }
  if (!installed) {
    const target = parsePostgresUrl(URL_OK, { requireTls: true });
    await assert.rejects(() => openDatabase(target), /não está instalado/);
    await assert.rejects(() => createStore({ database: target }), /não está instalado/);
  }
});

test('tipos: parser compatível com o PGlite (int8 → number seguro, datas → Date)', () => {
  const parse = pgliteCompatibleParser();
  assert.equal(parse(20)('42'), 42);
  assert.equal(parse(20)('9007199254740993'), 9007199254740993n);
  assert.equal((parse(1082)('2026-12-06') as Date).toISOString(), '2026-12-06T00:00:00.000Z');
  assert.equal((parse(1184)('2026-12-06 10:00:00+00') as Date).toISOString(), '2026-12-06T10:00:00.000Z');
  assert.equal(parse(1700)('12.50'), '12.50', 'numeric permanece texto, como no PGlite');
});

test('PostgreSQL (driver falso): migrações 001–030 pelo mesmo caminho, operações reais, advisory lock e rollback', async () => {
  const backing = new PGlite();
  const state: FakeState = { configs: [], statements: [], ended: false, released: 0, connected: 0 };
  const pg = fakePg(backing, state);
  const target: DatabaseTarget = parsePostgresUrl(URL_OK, { requireTls: true, poolMax: 3 });
  const store = await createStore({ database: target, loadPg: async () => pg, clock: () => new Date('2030-03-01T10:00:00Z') });
  try {
    const config = state.configs[0];
    assert.equal(config.host, 'db.exemplo.invalid');
    assert.equal(config.max, 3);
    assert.deepEqual(config.ssl, { rejectUnauthorized: true }, 'TLS com verificação de certificado');
    assert.equal(typeof (config.types as { getTypeParser: unknown }).getTypeParser, 'function');
    assert.ok(state.statements.some((s) => s.startsWith('SELECT pg_try_advisory_lock')), 'bloqueio de instância');
    const version = await backing.query<{ version: number }>('SELECT version FROM schema_version WHERE singleton = true');
    assert.equal(version.rows[0].version, 60, 'todas as migrações aplicadas pelo adaptador');
    const plpgsql = await backing.query<{ n: number }>("SELECT count(*)::integer AS n FROM pg_proc WHERE proname IN ('imperador_allow','hosted_auth_events_append_only')");
    assert.equal(plpgsql.rows[0].n, 2, 'corpos plpgsql ($$) executados pelo protocolo simples');
    assert.ok(state.statements.includes('BEGIN') && state.statements.includes('COMMIT'));

    const owner = store.owner.id;
    const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
    const project = await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Projeto no PostgreSQL', outcome: 'Validar o adaptador.' } as Command);
    assert.equal(project.receipt.replayed, false);
    await run({ type: 'task.create', scope: 'pessoal', projectId: project.receipt.entityId, title: '[Fictício] Tarefa vinculada', dueDate: '2030-03-05' } as Command);
    const workspace = await store.getState(owner, 'pessoal');
    assert.equal(workspace.projects.length, 1);
    assert.equal(workspace.tasks.length, 1);
    const events = await store.getEvents(owner, 'pessoal');
    assert.ok(events.items.length >= 2);
    assert.equal(typeof events.revision, 'number', 'int8/inteiros chegam como number');
    const issued = await store.issueDotCredential();
    assert.equal((await store.authenticateAgent(issued.token))?.actorId, 'agent:dot');
    await store.revokeDotCredential(issued.credential.id);
    assert.equal(await store.authenticateAgent(issued.token), null);

    // Rollback: erro dentro da transação desfaz tudo e libera a conexão.
    const releasedBefore = state.released;
    await assert.rejects(
      store.runHostedAuth(async (tx) => {
        await tx.query("INSERT INTO hosted_login_throttle (key_hash, failures, window_started_at) VALUES ($1, 1, now())", ['a'.repeat(64)]);
        throw new Error('falha simulada');
      }),
      /falha simulada/,
    );
    assert.equal((await backing.query<{ n: number }>('SELECT count(*)::integer AS n FROM hosted_login_throttle')).rows[0].n, 0);
    assert.equal(state.released, releasedBefore + 1);
    assert.ok(state.statements.includes('ROLLBACK'));

    // Segunda instância no mesmo banco: o advisory lock (sessão já detentora no PGlite compartilhado
    // não serve de prova) é simulado devolvendo ok=false.
    const busy: PgModule = {
      Pool: class {
        async connect() {
          return { query: async () => ({ rows: [{ ok: false }], rowCount: 1 }), release: () => undefined };
        }
        async query() {
          return { rows: [], rowCount: 0 };
        }
        async end() {}
      } as unknown as PgModule['Pool'],
    };
    await assert.rejects(createStore({ database: target, loadPg: async () => busy }), /Outra instância/);
  } finally {
    await store.close();
    assert.equal(state.ended, true, 'pool encerrado no fechamento');
    await backing.close();
  }
});

test('PGlite continua padrão: dataDir sem DATABASE_URL abre, bloqueia segunda instância e libera ao fechar', async () => {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-f4-pglite-'));
  try {
    const store = await createStore({ dataDir: directory });
    await assert.rejects(createStore({ dataDir: directory }), /já estão abertos/);
    await store.close();
    const again = await createStore({ database: { kind: 'pglite', dataDir: directory } });
    await again.close();
    await assert.rejects(createStore({ dataDir: '' }), /diretório local dedicado/);
    await assert.rejects(createStore({ dataDir: 'postgres://x' }), /diretório local dedicado/);
  } finally {
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-f4-pglite-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('pacote pg instalado: expõe a interface usada pela camada (Pool e analisadores de tipo), sem conectar', async () => {
  const pg = await loadPgModule();
  assert.equal(typeof pg.Pool, 'function');
  assert.equal(typeof pg.types?.getTypeParser, 'function');
});
