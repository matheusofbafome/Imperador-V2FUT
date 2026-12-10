// G7 — Vercel + Supabase (preparação local, sem rede externa). Dados fictícios.
// Concorrência entre instâncias: duas stores independentes (pools `pg` reais) sobre o MESMO banco
// PGlite servido por @electric-sql/pglite-socket em 127.0.0.1:8786. Limitação honesta: o multiplexador
// do pglite-socket já serializa transações de conexões diferentes num único backend, então este teste
// prova correção funcional (sem corrupção/duplicação, idempotência e 409 preservados, sem deadlock) e
// que cada transação toma o advisory lock; a exclusão real do lock entre backends é etapa de
// homologação no PostgreSQL do Supabase (docs/Hospedagem.md, seção 11).
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { request as httpRequest, createServer, type Server } from 'node:http';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import type { Command } from '@imperador/contracts';
import { loadServerConfig, ConfigError } from '../apps/api/src/config';
import { bearerMatches, createCronRoute } from '../apps/api/src/cron-route';
import { loadPgModule, type DatabaseTarget, type PgModule, type SqlDatabase } from '../apps/api/src/db-driver';
import { hashPassword } from '../apps/api/src/hosted-auth';
import { createServerlessInstance, restoreOriginalUrl } from '../apps/api/src/serverless';
import { EXPECTED_SCHEMA_VERSION, TRANSACTION_LOCK_KEY, withDatabaseSerialization } from '../apps/api/src/serverless-db';
import { createStore } from '../apps/api/src/store';
import { createSupabaseStorage } from '../apps/api/src/supabase-storage';

const PORT = 8786;
const HTTP_PORT = 8787;
const target: DatabaseTarget = {
  kind: 'postgres',
  host: '127.0.0.1',
  port: PORT,
  database: 'postgres',
  user: 'postgres',
  password: '',
  tls: null,
  poolMax: 3,
  applicationName: 'g7-teste',
};
const noAtena = { configured: () => false, complete: async () => { throw new Error('sem provedor'); } } as never;

test('versão de schema exigida acompanha a última migração do diretório database/', () => {
  const latest = Math.max(...readdirSync(new URL('../database/', import.meta.url)).filter((f) => /^\d{3}_.*\.sql$/.test(f)).map((f) => Number(f.slice(0, 3))));
  assert.equal(EXPECTED_SCHEMA_VERSION, latest);
});

test('serialização database: toda transação começa por pg_advisory_xact_lock com chave própria', async () => {
  const seen: string[] = [];
  const fake = {
    kind: 'postgres',
    query: async () => ({ rows: [], fields: [] }),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ query: async (sql: string, params: unknown[]) => (seen.push(`${sql}|${params?.join(',')}`), { rows: [] }) }),
    close: async () => undefined,
  } as unknown as SqlDatabase;
  const wrapped = withDatabaseSerialization(fake);
  await wrapped.transaction(async (tx) => tx.query('SELECT 1'));
  assert.deepEqual(seen, [`SELECT pg_advisory_xact_lock($1)|${TRANSACTION_LOCK_KEY}`, 'SELECT 1|undefined']);
  assert.notEqual(TRANSACTION_LOCK_KEY, 1_231_906_865, 'diferente da chave do bloqueio de instância');
});

test('duas stores no mesmo PostgreSQL (pglite-socket): verify, idempotência, 409 e sem duplicação', async () => {
  const pglite = await PGlite.create();
  const server = new PGLiteSocketServer({ db: pglite, port: PORT, host: '127.0.0.1', maxConnections: 16 });
  await server.start();
  try {
    // Banco vazio + verify: recusa clara, nada criado.
    await assert.rejects(
      createStore({ database: target, instanceLock: 'none', serialization: 'database', migrations: 'verify', atenaProvider: noAtena }),
      /ainda não tem o schema da V1.*migrate\.mjs/s,
    );
    assert.equal((await pglite.query<{ n: string | null }>("SELECT to_regclass('public.schema_version')::text AS n")).rows[0].n, null);
    // Migração separada (mesmo caminho do migrate.mjs).
    const migrator = await createStore({ database: target, instanceLock: 'session', serialization: 'database', migrations: 'apply', atenaProvider: noAtena });
    await migrator.close();
    const open = () => createStore({ database: target, instanceLock: 'none', serialization: 'database', migrations: 'verify', atenaProvider: noAtena });
    const [a, b] = await Promise.all([open(), open()]);
    try {
      assert.equal(a.owner.id, b.owner.id, 'mesma identidade nas duas instâncias');
      const owner = a.owner.id;
      const operationId = randomUUID();
      const command = { type: 'project.create', scope: 'pessoal', name: '[Fictício] Projeto concorrente', outcome: 'Testar instâncias.' } as Command;
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) => (i % 2 ? a : b).execute(owner, { operationId, command })),
      );
      assert.equal(new Set(results.map((r) => r.receipt.entityId)).size, 1, 'um único projeto');
      assert.equal(results.filter((r) => !r.receipt.replayed).length, 1, 'uma execução, demais são reprises');
      const counts = await pglite.query<{ p: number; r: number }>(
        "SELECT (SELECT count(*)::int FROM projects) AS p, (SELECT count(*)::int FROM command_receipts WHERE operation_id=$1) AS r",
        [operationId],
      );
      assert.deepEqual(counts.rows[0], { p: 1, r: 1 });
      // Mesma revisão esperada nas duas instâncias: uma vence, a outra recebe conflito de versão (409).
      const project = (await a.getState(owner, 'pessoal')).projects[0] as { id: string; version: number };
      const update = (store: typeof a, name: string) =>
        store.execute(owner, {
          operationId: randomUUID(),
          command: { type: 'project.update', scope: 'pessoal', projectId: project.id, expectedVersion: project.version, name, outcome: 'Testar instâncias.' } as Command,
        });
      const settled = await Promise.allSettled([update(a, '[Fictício] Nome A'), update(b, '[Fictício] Nome B')]);
      assert.equal(settled.filter((s) => s.status === 'fulfilled').length, 1);
      const rejected = settled.find((s) => s.status === 'rejected') as PromiseRejectedResult;
      assert.equal((rejected.reason as { code?: string }).code, 'VERSION_CONFLICT');
      // Leituras e escritas cruzadas seguem consistentes.
      assert.equal((await b.getState(owner, 'pessoal')).projects.length, 1);
    } finally {
      await a.close();
      await b.close();
    }
    // Schema "atrás": verify recusa com a versão e a orientação de migração.
    await pglite.query('UPDATE schema_version SET version = version - 1 WHERE singleton = true');
    await assert.rejects(open(), /versão 59, mas esta aplicação exige a 60.*migrate\.mjs/s);
  } finally {
    await server.stop();
    await pglite.close();
  }
});

function call(path: string, headers: Record<string, string> = {}, method = 'GET') {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: HTTP_PORT, path, method, headers: { host: 'imperador.exemplo.invalid', ...headers } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('entrada serverless: instância única, rotas /api e /internal, Cron protegido, sem listen próprio', async () => {
  const pglite = await PGlite.create();
  const server = new PGLiteSocketServer({ db: pglite, port: PORT, host: '127.0.0.1', maxConnections: 16 });
  await server.start();
  const real = await loadPgModule();
  // A URL exige TLS verificado (como no Supabase); o driver de teste redireciona para o socket local.
  const loadPg = async (): Promise<PgModule> => ({
    ...real,
    Pool: class extends (real.Pool as unknown as new (c: Record<string, unknown>) => object) {
      constructor(config: Record<string, unknown>) {
        super({ ...config, host: '127.0.0.1', port: PORT, user: 'postgres', password: '', database: 'postgres', ssl: false });
      }
    } as unknown as PgModule['Pool'],
  });
  const migrator = await createStore({ database: target, migrations: 'apply', atenaProvider: noAtena });
  await migrator.close();
  const secret = 'cron-ficticio-'.padEnd(40, 'x');
  const env = {
    V1_MODE: 'hosted',
    V1_RUNTIME: 'serverless',
    V1_PUBLIC_ORIGIN: 'https://imperador.exemplo.invalid',
    DATABASE_URL: 'postgresql://imperador_app:FICTICIA@db.exemplo.invalid:5432/imperador_v1?sslmode=verify-full',
    DATABASE_POOL_MAX: '2',
    V1_SECRET_KEY: randomBytes(32).toString('base64'),
    V1_HOSTED_INITIAL_PASSWORD_HASH: await hashPassword('[Ficticia] senha-forte-de-teste-123'),
    V1_REQUIRE_MFA: 'false',
    CRON_SECRET: secret,
  };
  const instance = await createServerlessInstance(env, { loadPg, atenaProvider: noAtena, log: () => undefined });
  const http: Server = createServer((req, res) => void instance.handle(req, res));
  await new Promise<void>((r) => http.listen(HTTP_PORT, '127.0.0.1', r));
  try {
    assert.equal((await call('/api/health')).status, 200);
    assert.equal((await call('/api/index?v1_path=/api/health')).status, 200, 'URL reescrita pelo vercel.json');
    assert.equal((await call('/api/session')).status, 401, 'modo hospedado: login obrigatório');
    assert.equal((await call('/api/health', { host: 'outro.exemplo.invalid' })).status, 403, 'Host diferente da origem pública');
    assert.equal((await call('/internal/cron/tick')).status, 401);
    assert.equal((await call('/internal/cron/tick', { authorization: 'Bearer errado' })).status, 401);
    const tick = await call('/internal/cron/tick', { authorization: `Bearer ${secret}` });
    assert.equal(tick.status, 200, tick.body);
    assert.equal((await call('/internal/outra')).status, 404);
    assert.equal((await call('/qualquer')).status, 404);
    // Segunda instância (outra "Function") sobre o mesmo banco: abre, sem bloqueio de instância, e não recria a credencial.
    const second = await createServerlessInstance({ ...env, V1_HOSTED_INITIAL_PASSWORD_HASH: '' }, { loadPg, atenaProvider: noAtena, log: () => undefined });
    assert.equal(second.store.owner.id, instance.store.owner.id);
    assert.equal((await pglite.query<{ n: number }>('SELECT count(*)::int AS n FROM hosted_credentials')).rows[0].n, 1);
    await second.close();
  } finally {
    await new Promise<void>((r) => http.close(() => r()));
    await instance.close();
    await server.stop();
    await pglite.close();
  }
});

test('URL reescrita: só /api e /internal são restaurados; parâmetro interno descartado', () => {
  assert.equal(restoreOriginalUrl('/api/index?v1_path=/api/v1/tasks&scope=pessoal'), '/api/v1/tasks?scope=pessoal');
  assert.equal(restoreOriginalUrl('/api/v1/tasks?scope=pessoal&v1_path=/x'), '/api/v1/tasks?scope=pessoal');
  assert.equal(restoreOriginalUrl('/api/index?v1_path=/internal/cron/tick'), '/internal/cron/tick');
  assert.equal(restoreOriginalUrl('/api/index?v1_path=/api/auth/login&v1p=auth/login'), '/api/auth/login', 'captura anexada pela Vercel é descartada');
  assert.equal(restoreOriginalUrl('/api/index?v1_path=/etc/passwd'), '/api/__caminho-invalido');
  assert.equal(restoreOriginalUrl('/api/index?v1_path=/api/../internal/x'), '/api/__caminho-invalido');
});

test('Cron: sem segredo → 404; comparação em tempo constante; disparos sobrepostos rodam uma vez', async () => {
  assert.equal(bearerMatches('Bearer abc', 'abc'), true);
  assert.equal(bearerMatches('Bearer abd', 'abc'), false);
  assert.equal(bearerMatches('abc', 'abc'), false);
  assert.equal(bearerMatches(undefined, 'abc'), false);
  let runs = 0;
  let release!: () => void;
  const route = createCronRoute({ secret: 's'.repeat(32), run: () => (runs++, new Promise<void>((r) => (release = r))), log: () => undefined });
  const fakeRes = () => {
    const out = { status: 0, ended: false };
    return Object.assign(out, { writeHead: (s: number) => (out.status = s), end: () => (out.ended = true) });
  };
  const req = (url: string, auth?: string, method = 'GET') => ({ url, method, headers: auth ? { authorization: auth } : {}, resume() {} }) as never;
  const disabled = createCronRoute({ run: async () => undefined });
  const r0 = fakeRes();
  assert.equal(await disabled(req('/internal/cron/tick', 'Bearer x'), r0 as never), true);
  assert.equal(r0.status, 404);
  assert.equal(await route(req('/api/v1/x'), fakeRes() as never), false, 'outras rotas seguem para a API');
  const r405 = fakeRes();
  await route(req('/internal/cron/tick', `Bearer ${'s'.repeat(32)}`, 'DELETE'), r405 as never);
  assert.equal(r405.status, 405);
  const r1 = fakeRes(), r2 = fakeRes();
  const p1 = route(req('/internal/cron/tick', `Bearer ${'s'.repeat(32)}`), r1 as never);
  const p2 = route(req('/internal/cron/tick', `Bearer ${'s'.repeat(32)}`, 'POST'), r2 as never);
  await new Promise((r) => setTimeout(r, 10));
  release();
  await Promise.all([p1, p2]);
  assert.equal(runs, 1);
  assert.deepEqual([r1.status, r2.status], [200, 200]);
});

test('config: serverless exige hosted + PostgreSQL; Storage completo ou nada; CRON_SECRET forte', () => {
  const base = {
    V1_MODE: 'hosted',
    V1_PUBLIC_ORIGIN: 'https://imperador.exemplo.invalid',
    DATABASE_URL: 'postgresql://imperador_app:FICTICIA@db.exemplo.invalid:5432/imperador_v1?sslmode=verify-full',
    V1_SECRET_KEY: randomBytes(32).toString('base64'),
    V1_REQUIRE_MFA: 'true',
  };
  assert.equal(loadServerConfig({}, '/tmp/x').runtime, 'process', 'local inalterado');
  assert.throws(() => loadServerConfig({ V1_RUNTIME: 'serverless' }, '/tmp/x'), /exige V1_MODE=hosted/);
  assert.throws(() => loadServerConfig({ V1_RUNTIME: 'lambda' }, '/tmp/x'), /V1_RUNTIME deve ser/);
  assert.throws(() => loadServerConfig({ ...base, CRON_SECRET: 'curto' }, '/tmp/x'), /CRON_SECRET deve ter/);
  assert.throws(() => loadServerConfig({ ...base, SUPABASE_URL: 'https://ref.supabase.co' }, '/tmp/x'), /Supabase Storage incompleto/);
  const key = 'chave-de-servico-ficticia-0000000000';
  try {
    loadServerConfig({ ...base, SUPABASE_URL: 'http://ref.supabase.co/x', SUPABASE_STORAGE_BUCKET: 'A', SUPABASE_SERVICE_ROLE_KEY: key }, '/tmp/x');
    assert.fail('deveria recusar');
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    assert.equal(error.problems.length, 2);
    assert.ok(!error.message.includes(key), 'segredo nunca ecoado');
  }
  const ok = loadServerConfig(
    { ...base, V1_RUNTIME: 'serverless', CRON_SECRET: 'c'.repeat(40), SUPABASE_URL: 'https://ref.supabase.co', SUPABASE_STORAGE_BUCKET: 'imperador-arquivos', SUPABASE_SERVICE_ROLE_KEY: key },
    '/tmp/x',
  );
  assert.equal(ok.runtime, 'serverless');
  assert.deepEqual(ok.objectStorage, { kind: 'supabase', url: 'https://ref.supabase.co', bucket: 'imperador-arquivos', serviceRoleKey: key });
});

test('Supabase Storage (fetch simulado, sem rede): put/get/stat/delete, bucket privado, chave opaca', async () => {
  const calls: { method: string; url: string; headers: Record<string, string>; body?: unknown }[] = [];
  const objects = new Map<string, { bytes: Uint8Array; type: string }>();
  const fakeFetch = (async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    calls.push({ method: init.method!, url, headers, body: init.body });
    const path = new URL(url).pathname;
    if (init.method === 'POST') {
      objects.set(path.replace('/storage/v1/object/imperador-arquivos/', ''), { bytes: init.body as Uint8Array, type: headers['content-type'] });
      return new Response('{"Key":"x"}', { status: 200 });
    }
    if (init.method === 'DELETE') {
      for (const p of JSON.parse(String(init.body)).prefixes) objects.delete(p);
      return new Response('[]', { status: 200 });
    }
    const key = path.replace('/storage/v1/object/authenticated/imperador-arquivos/', '');
    const found = objects.get(key);
    if (!found) return new Response('{"statusCode":"404","error":"not_found"}', { status: 400 });
    return new Response(init.method === 'HEAD' ? null : (found.bytes as unknown as BodyInit), {
      status: 200,
      headers: { 'content-type': found.type, 'content-length': String(found.bytes.byteLength) },
    });
  }) as unknown as typeof fetch;
  const secret = 'chave-de-servico-ficticia-0000000000';
  const storage = createSupabaseStorage({ url: 'https://ref.supabase.co', bucket: 'imperador-arquivos', serviceRoleKey: secret, fetch: fakeFetch });
  const key = `biblioteca/${randomUUID()}`;
  const bytes = new TextEncoder().encode('[Fictício] conteúdo');
  await storage.put(key, bytes, 'application/pdf');
  assert.equal(calls[0].url, `https://ref.supabase.co/storage/v1/object/imperador-arquivos/${key}`);
  assert.equal(calls[0].headers.authorization, `Bearer ${secret}`);
  assert.equal(calls[0].headers['x-upsert'], 'true');
  const got = await storage.get(key);
  assert.deepEqual(got && [...got.bytes], [...bytes]);
  assert.equal(got?.contentType, 'application/pdf');
  assert.deepEqual(await storage.stat(key), { key, size: bytes.byteLength, contentType: 'application/pdf' });
  await storage.delete(key);
  assert.equal(await storage.get(key), null);
  assert.equal(await storage.stat(key), null);
  await storage.delete(key); // já ausente: não falha
  await assert.rejects(storage.put('../segredo.pdf', bytes, 'application/pdf'), /Chave de objeto inválida/);
  await assert.rejects(storage.put('Relatório Final.pdf', bytes, 'application/pdf'), /Chave de objeto inválida/);
  const failing = createSupabaseStorage({ url: 'https://ref.supabase.co', bucket: 'imperador-arquivos', serviceRoleKey: secret, fetch: (async () => new Response('erro', { status: 500 })) as unknown as typeof fetch });
  await assert.rejects(failing.get(key), (error: Error) => /HTTP 500/.test(error.message) && !error.message.includes(secret) && !error.message.includes(key));
  assert.throws(() => createSupabaseStorage({ url: 'http://ref.supabase.co', bucket: 'b1', serviceRoleKey: secret }), /https/);
});
