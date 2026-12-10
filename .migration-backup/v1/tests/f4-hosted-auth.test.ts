// Item 6 — Autenticação hospedada (desligada por padrão) sobre banco temporário (mkdtemp).
// Login com scrypt, cookie __Host- HttpOnly/Secure/SameSite=Strict, CSRF, limitação de tentativas,
// MFA TOTP com anti-repetição, expiração/rotação, auditoria sem segredos; Dot só por bearer;
// modo local inalterado. Todos os dados são fictícios.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { assertHttpCoverage } from './http-coverage';
import { createApp } from '../apps/api/src/app';
import { CLIENT_FAILURE_LIMIT, createHostedAuth, hashPassword } from '../apps/api/src/hosted-auth';
import { createStore, type Store } from '../apps/api/src/store';
import { totpAt } from '../apps/api/src/totp';

const ORIGIN = 'https://imperador.exemplo.invalid';
const HOST = 'imperador.exemplo.invalid';
const PASSWORD = '[Fictício] Frase-Longa 2030';
const NEW_PASSWORD = '[Fictício] Outra-Frase 2031';

interface Reply {
  status: number;
  body: any;
  headers: Record<string, string | string[] | undefined>;
}
const calls = new Set<string>();

function call(port: number, method: string, path: string, headers: Record<string, string> = {}, body?: unknown): Promise<Reply> {
  const template = path.split('?')[0];
  calls.add(`${method} ${template}`);
  const payload = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((done, fail) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          Host: HOST,
          ...(payload === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(payload)) }),
          ...headers,
        },
      },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => done({ status: res.statusCode!, body: text ? JSON.parse(text) : null, headers: res.headers }));
      },
    );
    req.on('error', fail);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

const cookieOf = (reply: Reply) => {
  const raw = reply.headers['set-cookie'];
  const first = Array.isArray(raw) ? raw[0] : raw;
  return first ?? '';
};

async function fixture(options: { requireMfa?: boolean } = {}) {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-f4-hosted-'));
  let now = new Date('2030-04-01T10:00:00Z');
  const clock = () => now;
  const store = await createStore({ dataDir: directory, clock });
  const auth = createHostedAuth(
    store,
    { secretKey: randomBytes(32), sessionIdleMinutes: 30, sessionAbsoluteHours: 12, requireMfa: options.requireMfa ?? false },
    clock,
  );
  assert.equal(await auth.bootstrap(await hashPassword(PASSWORD)), 'created');
  assert.equal(await auth.bootstrap(null), 'existing', 'idempotente após a criação');
  const server = createApp({ store, hosted: { auth, publicOrigin: ORIGIN, trustProxy: true } });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const port = (server.address() as AddressInfo).port;
  return {
    store,
    port,
    advance(ms: number) {
      now = new Date(now.getTime() + ms);
    },
    now: () => now,
    async login(extra: Record<string, unknown> = {}, ip = '198.51.100.10') {
      return call(port, 'POST', '/api/auth/login', { Origin: ORIGIN, 'X-Forwarded-For': ip }, { password: PASSWORD, ...extra });
    },
    async dispose() {
      await new Promise<void>((done) => (server as Server).close(() => done()));
      await store.close();
      assert.equal(dirname(resolve(directory)), root);
      assert.ok(basename(directory).startsWith('imperador-f4-hosted-'));
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

async function auditTypes(store: Store) {
  return store.runHostedAuth(async (tx) => {
    const rows = await tx.query<{ event_type: string; client_hash: string | null; source: string }>(
      'SELECT event_type, client_hash, source FROM hosted_auth_events ORDER BY id',
    );
    return rows.rows;
  });
}

test('modo local inalterado: rotas hospedadas não existem e a sessão continua local', async () => {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-f4-local-'));
  const store = await createStore({ dataDir: directory });
  const server = createApp({ store });
  try {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(login.status, 401);
    assert.equal(((await login.json()) as any).code, 'SESSION_REQUIRED', 'mesma resposta de antes');
    assert.equal((await fetch(`${base}/api/health`)).status, 401);
    const session = await fetch(`${base}/api/session`);
    assert.equal(session.status, 200);
    assert.equal(((await session.json()) as any).mode, 'local');
    assert.equal(session.headers.get('strict-transport-security'), null);
    assert.match(session.headers.get('set-cookie')!, /^imperador_v1_session=/);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('hospedado: login, cookie seguro, CSRF, Dot só por bearer, logout e auditoria sem segredos', async () => {
  const f = await fixture();
  try {
    const health = await call(f.port, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.deepEqual(health.body, { status: 'ok' });
    assert.match(String(health.headers['strict-transport-security']), /max-age=31536000/);
    assert.equal((await call(f.port, 'GET', '/api/session')).body.code, 'LOGIN_REQUIRED');
    assert.equal((await call(f.port, 'GET', '/api/state?scope=pessoal')).status, 401);
    assert.equal((await call(f.port, 'GET', '/api/session', { Host: 'outro.exemplo.invalid' })).status, 403, 'Host desconhecido');

    // Login: origem pública exata e JSON.
    assert.equal((await call(f.port, 'POST', '/api/auth/login', {}, { password: PASSWORD })).status, 403);
    assert.equal((await call(f.port, 'POST', '/api/auth/login', { Origin: 'https://atacante.exemplo.invalid' }, { password: PASSWORD })).status, 403);
    assert.equal(
      (await call(f.port, 'POST', '/api/auth/login', { Origin: ORIGIN, 'Content-Type': 'text/plain' }, JSON.stringify({ password: PASSWORD }))).status,
      415,
    );
    assert.equal((await call(f.port, 'POST', '/api/auth/login', { Origin: ORIGIN }, { password: PASSWORD, extra: 1 })).status, 400);
    const wrong = await f.login({ password: 'senha errada [Fictício]' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.code, 'INVALID_LOGIN');
    assert.equal(wrong.headers['set-cookie'], undefined);

    const ok = await f.login();
    assert.equal(ok.status, 200);
    const setCookie = cookieOf(ok);
    assert.match(setCookie, /^__Host-imperador_v1=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200$/);
    const cookie = setCookie.split(';')[0];
    const csrf = ok.body.csrfToken as string;
    assert.equal(ok.body.mfaSetupRequired, false);
    const session = await call(f.port, 'GET', '/api/session', { Cookie: cookie });
    assert.equal(session.status, 200);
    assert.equal(session.body.mode, 'hosted');
    assert.equal(session.body.csrfToken, csrf);
    assert.equal(session.headers['set-cookie'], undefined, 'GET /api/session não cria sessão no modo hospedado');

    // CSRF obrigatório nas escritas humanas.
    const command = { operationId: randomUUID(), command: { type: 'project.create', scope: 'pessoal', name: '[Fictício] Projeto hospedado', outcome: 'Testar o modo hospedado.' } };
    assert.equal((await call(f.port, 'POST', '/api/commands', { Cookie: cookie, Origin: ORIGIN }, command)).body.code, 'CSRF_INVALID');
    assert.equal((await call(f.port, 'POST', '/api/commands', { Cookie: cookie, 'X-CSRF-Token': csrf }, command)).body.code, 'INVALID_ORIGIN');
    assert.equal((await call(f.port, 'POST', '/api/commands', { Cookie: cookie, Origin: ORIGIN, 'X-CSRF-Token': csrf }, command)).status, 201);
    const security = await call(f.port, 'GET', '/api/auth/security', { Cookie: cookie });
    assert.equal(security.status, 200);
    assert.equal(security.body.mfaEnabled, false);

    // Dot: bearer emitido pela sessão humana, funciona na origem pública, não autentica pessoas.
    const issued = await call(f.port, 'POST', '/api/agents/dot/credentials', { Cookie: cookie, Origin: ORIGIN, 'X-CSRF-Token': csrf }, {});
    assert.equal(issued.status, 201);
    const bearer = { Authorization: `Bearer ${issued.body.token}` };
    const identity = await call(f.port, 'GET', '/api/v1/identity?scope=pessoal', bearer);
    assert.equal(identity.status, 200);
    assert.equal(identity.body.actorId, 'agent:dot');
    assert.equal((await call(f.port, 'POST', '/api/auth/login', { ...bearer, Origin: ORIGIN }, { password: PASSWORD })).status, 403);
    assert.equal((await call(f.port, 'GET', '/api/session', bearer)).status, 403);

    // Logout revoga e limpa o cookie.
    const out = await call(f.port, 'POST', '/api/auth/logout', { Cookie: cookie, Origin: ORIGIN, 'X-CSRF-Token': csrf }, {});
    assert.equal(out.status, 200);
    assert.match(cookieOf(out), /Max-Age=0/);
    assert.equal((await call(f.port, 'GET', '/api/session', { Cookie: cookie })).status, 401);

    const events = await auditTypes(f.store);
    assert.deepEqual(
      events.map((e) => e.event_type),
      ['credential.bootstrapped', 'login.failed', 'login.succeeded', 'logout'],
    );
    assert.ok(events.every((e) => e.source === 'user'));
    assert.ok(events.filter((e) => e.client_hash).every((e) => /^[0-9a-f]{64}$/.test(e.client_hash!)), 'IP só como HMAC');
    const dump = await f.store.runHostedAuth(async (tx) =>
      JSON.stringify([
        (await tx.query('SELECT * FROM hosted_credentials')).rows,
        (await tx.query('SELECT * FROM hosted_sessions')).rows,
        (await tx.query('SELECT * FROM hosted_auth_events')).rows,
        (await tx.query('SELECT * FROM hosted_login_throttle')).rows,
      ]),
    );
    for (const secret of [PASSWORD, cookie.split('=')[1], csrf, '198.51.100.10']) assert.ok(!dump.includes(secret), 'sem segredo em claro no banco');
    await assert.rejects(
      f.store.runHostedAuth((tx) => tx.query('DELETE FROM hosted_auth_events')),
      /somente de acréscimo/,
    );
  } finally {
    await f.dispose();
  }
});

test('hospedado: limitação de tentativas por cliente e por conta, com Retry-After', async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < CLIENT_FAILURE_LIMIT; i += 1)
      assert.equal((await f.login({ password: `errada ${i} [Fictício]` }, '203.0.113.7')).status, 401);
    const locked = await f.login({}, '203.0.113.7');
    assert.equal(locked.status, 429, 'cliente bloqueado mesmo com a senha certa');
    assert.equal(locked.body.code, 'LOGIN_LOCKED');
    assert.ok(Number(locked.headers['retry-after']) > 0);
    assert.equal((await f.login({}, '203.0.113.8')).status, 200, 'outro cliente segue (conta abaixo do limite)');
    // Conta: 10 falhas na janela bloqueiam qualquer cliente.
    for (let i = 0; i < 10; i += 1) await f.login({ password: `errada conta ${i} [Fictício]` }, `203.0.113.${20 + i}`);
    assert.equal((await f.login({}, '203.0.113.99')).status, 429);
    f.advance(16 * 60 * 1000);
    assert.equal((await f.login({}, '203.0.113.99')).status, 200, 'bloqueio expira');
  } finally {
    await f.dispose();
  }
});

test('hospedado: MFA TOTP (ativação revoga outras sessões, anti-repetição), expiração e troca de senha com rotação', async () => {
  const f = await fixture();
  try {
    const first = await f.login();
    const cookie = cookieOf(first).split(';')[0];
    const csrf = first.body.csrfToken as string;
    const other = cookieOf(await f.login()).split(';')[0];
    const write = { Cookie: cookie, Origin: ORIGIN, 'X-CSRF-Token': csrf };

    assert.equal((await call(f.port, 'POST', '/api/auth/mfa/enable', write, { code: '000000' })).body.code, 'MFA_SETUP_REQUIRED');
    assert.equal((await call(f.port, 'POST', '/api/auth/mfa/setup', write, { password: 'errada [Fictício]' })).status, 401);
    const setup = await call(f.port, 'POST', '/api/auth/mfa/setup', write, { password: PASSWORD });
    assert.equal(setup.status, 200);
    const secret = setup.body.secret as string;
    assert.match(setup.body.otpauthUri, /^otpauth:\/\/totp\//);
    assert.equal((await call(f.port, 'POST', '/api/auth/mfa/enable', write, { code: '000000' })).status, 401);
    const enabled = await call(f.port, 'POST', '/api/auth/mfa/enable', write, { code: totpAt(secret, f.now()) });
    assert.equal(enabled.status, 200);
    assert.equal(enabled.body.mfaEnabled, true);
    assert.equal((await call(f.port, 'GET', '/api/session', { Cookie: other })).status, 401, 'outras sessões revogadas');
    assert.equal((await call(f.port, 'GET', '/api/session', { Cookie: cookie })).status, 200, 'sessão atual preservada');
    const dump = await f.store.runHostedAuth(async (tx) => JSON.stringify((await tx.query('SELECT * FROM hosted_credentials')).rows));
    assert.ok(!dump.includes(secret), 'segredo TOTP cifrado no banco');

    const missing = await f.login();
    assert.equal(missing.status, 401);
    assert.equal(missing.body.code, 'MFA_REQUIRED');
    assert.equal((await f.login({ code: totpAt(secret, f.now()) })).status, 401, 'código já usado (anti-repetição)');
    f.advance(30_000);
    const withCode = await f.login({ code: totpAt(secret, f.now()) });
    assert.equal(withCode.status, 200);

    // Expiração por inatividade.
    f.advance(31 * 60 * 1000);
    assert.equal((await call(f.port, 'GET', '/api/session', { Cookie: cookie })).status, 401, 'expirada por inatividade');

    // Troca de senha: exige senha atual e TOTP, valida força, revoga tudo e emite cookie novo.
    const fresh = await f.login({ code: totpAt(secret, f.now()) });
    const freshCookie = cookieOf(fresh).split(';')[0];
    const freshWrite = { Cookie: freshCookie, Origin: ORIGIN, 'X-CSRF-Token': fresh.body.csrfToken };
    f.advance(30_000);
    assert.equal(
      (await call(f.port, 'POST', '/api/auth/password', freshWrite, { currentPassword: PASSWORD, newPassword: 'fraca', code: totpAt(secret, f.now()) })).body.code,
      'WEAK_PASSWORD',
    );
    const changed = await call(f.port, 'POST', '/api/auth/password', freshWrite, {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      code: totpAt(secret, f.now()),
    });
    assert.equal(changed.status, 200);
    const rotated = cookieOf(changed).split(';')[0];
    assert.notEqual(rotated, freshCookie);
    assert.equal((await call(f.port, 'GET', '/api/session', { Cookie: freshCookie })).status, 401, 'identificador anterior revogado');
    assert.equal((await call(f.port, 'GET', '/api/session', { Cookie: rotated })).status, 200);
    f.advance(30_000);
    assert.equal((await f.login({ code: totpAt(secret, f.now()) })).status, 401, 'senha antiga recusada');

    // Desativar MFA exige senha + código; expiração absoluta em 12 h.
    const rotatedWrite = { Cookie: rotated, Origin: ORIGIN, 'X-CSRF-Token': changed.body.csrfToken };
    f.advance(30_000);
    const disabled = await call(f.port, 'POST', '/api/auth/mfa/disable', rotatedWrite, { password: NEW_PASSWORD, code: totpAt(secret, f.now()) });
    assert.equal(disabled.status, 200);
    assert.equal(disabled.body.mfaEnabled, false);
    for (let i = 0; i < 25; i += 1) {
      f.advance(29 * 60 * 1000);
      await call(f.port, 'GET', '/api/session', { Cookie: rotated });
    }
    assert.equal((await call(f.port, 'GET', '/api/session', { Cookie: rotated })).status, 401, 'expiração absoluta');
    const types = (await auditTypes(f.store)).map((e) => e.event_type);
    for (const expected of ['mfa.setup_started', 'mfa.enabled', 'sessions.revoked', 'password.changed', 'mfa.disabled'])
      assert.ok(types.includes(expected), expected);
  } finally {
    await f.dispose();
  }
});

test('hospedado com V1_REQUIRE_MFA: sessão restrita até configurar o segundo fator', async () => {
  const f = await fixture({ requireMfa: true });
  try {
    const login = await f.login();
    assert.equal(login.body.mfaSetupRequired, true);
    const cookie = cookieOf(login).split(';')[0];
    const write = { Cookie: cookie, Origin: ORIGIN, 'X-CSRF-Token': login.body.csrfToken };
    assert.equal((await call(f.port, 'GET', '/api/state?scope=pessoal', { Cookie: cookie })).body.code, 'MFA_SETUP_REQUIRED');
    assert.equal((await call(f.port, 'GET', '/api/session', { Cookie: cookie })).status, 200);
    assert.equal((await call(f.port, 'GET', '/api/auth/security', { Cookie: cookie })).body.mfaRequired, true);
    const setup = await call(f.port, 'POST', '/api/auth/mfa/setup', write, { password: PASSWORD });
    await call(f.port, 'POST', '/api/auth/mfa/enable', write, { code: totpAt(setup.body.secret, f.now()) });
    assert.equal((await call(f.port, 'GET', '/api/state?scope=pessoal', { Cookie: cookie })).status, 200);
    f.advance(30_000);
    assert.equal(
      (await call(f.port, 'POST', '/api/auth/mfa/disable', write, { password: PASSWORD, code: totpAt(setup.body.secret, f.now()) })).body.code,
      'MFA_REQUIRED_BY_POLICY',
    );
  } finally {
    await f.dispose();
  }
});

test('cobertura HTTP das operações hospedadas', async () => {
  for (const op of [
    'GET /api/health',
    'POST /api/auth/login',
    'POST /api/auth/logout',
    'GET /api/auth/security',
    'POST /api/auth/mfa/setup',
    'POST /api/auth/mfa/enable',
    'POST /api/auth/mfa/disable',
    'POST /api/auth/password',
  ])
    assert.ok(calls.has(op), op);
  assertHttpCoverage(
    'hostedAuth',
    [...calls].map((entry) => ({ method: entry.split(' ')[0], path: entry.split(' ')[1] })),
    JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8')),
  );
});
