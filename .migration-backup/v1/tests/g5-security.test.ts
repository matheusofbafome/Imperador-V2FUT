// G5 — Segurança hospedada: bloqueio de conta sem negação de serviço longa, break-glass de console,
// logs estruturados sem dados sensíveis. Bancos temporários (mkdtemp) e dados [Fictício].
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  ACCOUNT_THROTTLE,
  CLIENT_THROTTLE,
  createHostedAuth,
  hashPassword,
  throttleDelayMs,
} from '../apps/api/src/hosted-auth';
import { createRequestLogger, routeLabel } from '../apps/api/src/logger';
import { createStore } from '../apps/api/src/store';
import { confirmationCode, resetAccess } from '../scripts/reset-access.mjs';

const PASSWORD = '[Fictício] Frase-Longa 2030';
const NEW_PASSWORD = '[Fictício] Nova-Frase 2031';

test('bloqueio: conta só com atraso curto (≤ 15 min, nunca 24 h); cliente pune quem erra', () => {
  assert.equal(throttleDelayMs(ACCOUNT_THROTTLE, ACCOUNT_THROTTLE.limit - 1), 0);
  assert.equal(throttleDelayMs(ACCOUNT_THROTTLE, ACCOUNT_THROTTLE.limit), 30_000);
  for (const failures of [11, 15, 40, 1000, 10 ** 9])
    assert.ok(throttleDelayMs(ACCOUNT_THROTTLE, failures) <= 15 * 60 * 1000, `conta com ${failures} falhas`);
  assert.equal(throttleDelayMs(CLIENT_THROTTLE, CLIENT_THROTTLE.limit), 15 * 60 * 1000);
  assert.equal(throttleDelayMs(CLIENT_THROTTLE, 100), 24 * 60 * 60 * 1000);
  assert.ok(CLIENT_THROTTLE.limit < ACCOUNT_THROTTLE.limit, 'o cliente é limitado primeiro');
});

async function hostedFixture() {
  const root = await realpath(tmpdir());
  const dir = await mkdtemp(join(root, 'imperador-g5-sec-'));
  let now = new Date('2030-06-01T10:00:00Z');
  const clock = () => now;
  const store = await createStore({ dataDir: dir, clock });
  const auth = createHostedAuth(store, { secretKey: randomBytes(32), sessionIdleMinutes: 30, sessionAbsoluteHours: 12, requireMfa: false }, clock);
  await auth.bootstrap(await hashPassword(PASSWORD));
  return {
    dir,
    store,
    auth,
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
    dispose: async () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
  };
}

test('ataque distribuído contra a conta: o dono espera no máximo 15 min, mesmo após 40 falhas', async () => {
  const f = await hostedFixture();
  try {
    for (let i = 0; i < 40; i += 1) {
      await f.auth.login({ password: `errada ${i} [Fictício]` }, `203.0.113.${i % 250}`).catch(() => undefined);
      f.advance(1000);
    }
    const blocked = await f.auth.login({ password: PASSWORD }, '198.51.100.1').catch((e) => e);
    if (blocked?.status === 429) assert.ok(blocked.retryAfterSeconds <= 15 * 60, `Retry-After ${blocked.retryAfterSeconds}s`);
    f.advance(15 * 60 * 1000 + 1000);
    const ok = await f.auth.login({ password: PASSWORD }, '198.51.100.1');
    assert.ok(ok.sessionId, 'o dono entra após o atraso curto');
  } finally {
    await f.store.close();
    await f.dispose();
  }
});

test('break-glass: plano sem alteração, confirmação amarrada, servidor aberto recusado, auditoria e revogação', async () => {
  const f = await hostedFixture();
  try {
    const session = await f.auth.login({ password: PASSWORD }, '198.51.100.2');
    const target = { kind: 'pglite', dataDir: f.dir };
    const hash = await hashPassword(NEW_PASSWORD);
    // Servidor "em execução" (store aberto): bloqueio de instância impede o break-glass.
    await assert.rejects(resetAccess({ target, disableMfa: true }), /Pare o servidor/);
    await f.store.close();

    await assert.rejects(resetAccess({ target }), /ao menos uma ação/);
    await assert.rejects(resetAccess({ target, setPasswordHash: 'scrypt$1$1$1$x$y' }), /inválido/);
    const plan = await resetAccess({ target, setPasswordHash: hash, disableMfa: true });
    assert.equal(plan.status, 'planned');
    assert.match(plan.code, /^REDEFINIR-[0-9A-F]{8}$/);
    assert.ok(!JSON.stringify(plan).includes(hash), 'o hash nunca aparece no plano');
    await assert.rejects(resetAccess({ target, setPasswordHash: hash, disableMfa: true, confirm: 'REDEFINIR-00000000' }), /incorreto/);
    // Código de outro conjunto de ações não serve.
    await assert.rejects(resetAccess({ target, disableMfa: true, confirm: plan.code }), /incorreto/);
    assert.equal(confirmationCode('a', 'b', ['x', 'y']), confirmationCode('a', 'b', ['y', 'x']));

    const done = await resetAccess({ target, setPasswordHash: hash, disableMfa: true, confirm: plan.code });
    assert.equal(done.status, 'done');
    assert.equal(done.revokedSessions, 1);

    const store = await createStore({ dataDir: f.dir });
    try {
      const auth = createHostedAuth(store, { secretKey: randomBytes(32), sessionIdleMinutes: 30, sessionAbsoluteHours: 12, requireMfa: false });
      assert.equal(await auth.authenticate(session.sessionId), null, 'sessão anterior revogada');
      await assert.rejects(auth.login({ password: PASSWORD }, null), /inválidos/);
      assert.ok((await auth.login({ password: NEW_PASSWORD }, null)).sessionId, 'nova senha vale');
      const events = await store.runHostedAuth((tx) =>
        tx.query<{ event_type: string; source: string }>("SELECT event_type, source FROM hosted_auth_events WHERE source='console' ORDER BY id"),
      );
      assert.deepEqual(
        events.rows.map((r) => r.event_type),
        ['access.reset', 'throttle.cleared', 'sessions.revoked'],
      );
    } finally {
      await store.close();
    }
  } finally {
    await f.dispose();
  }
});

test('logs estruturados: JSON por linha, id de correlação, sem corpo/cookie/token/consulta/UUID, IP só como HMAC', async () => {
  const lines: string[] = [];
  const logger = createRequestLogger({ secretKey: randomBytes(32), sink: { write: (l) => lines.push(l) }, mode: 'hosted' });
  const server = createServer((req, res) => {
    const trace = logger.begin(req, res, '203.0.113.50');
    if (req.url?.startsWith('/falha')) trace.fail(Object.assign(new Error('SELECT segredo FROM x'), { code: 'XX000' }));
    res.statusCode = req.url?.startsWith('/falha') ? 503 : 200;
    res.end('{}');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const port = (server.address() as AddressInfo).port;
  const send = (path: string, headers: Record<string, string> = {}) =>
    new Promise<Record<string, string | string[] | undefined>>((done, fail) => {
      const req = httpRequest({ host: '127.0.0.1', port, path, method: 'POST', headers, agent: false }, (res) => {
        res.resume();
        res.on('end', () => done(res.headers));
      });
      req.on('error', fail);
      req.end('{"password":"[Fictício] segredo"}');
    });
  try {
    const id = '00000000-1111-4222-8333-444444444444';
    const headers = await send(`/api/v1/tasks/${id}?scope=pessoal&query=sigilo`, {
      Cookie: '__Host-imperador_v1=COOKIESECRETO',
      Authorization: 'Bearer TOKENSECRETO',
      'Content-Type': 'application/json',
    });
    assert.match(String(headers['x-request-id']), /^[0-9a-f-]{36}$/);
    await send('/falha', { 'X-Request-Id': 'corr-12345678' });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(lines.length, 2);
    const [first, second] = lines.map((l) => JSON.parse(l));
    assert.equal(first.route, '/api/v1/tasks/:id');
    assert.equal(first.status, 200);
    assert.equal(first.level, 'info');
    assert.match(first.client, /^[0-9a-f]{32}$/);
    assert.equal(second.id, 'corr-12345678', 'id de correlação recebido é preservado');
    assert.equal(second.level, 'error');
    assert.deepEqual(second.error, { type: 'Error', code: 'XX000' });
    const all = lines.join('');
    for (const secret of ['COOKIESECRETO', 'TOKENSECRETO', 'segredo', 'sigilo', 'pessoal', id, '203.0.113.50'])
      assert.ok(!all.includes(secret), `não registra ${secret}`);
    assert.ok(lines.every((l) => l.endsWith('\n') && !l.slice(0, -1).includes('\n')));
    assert.equal(routeLabel('/api/v1/receipts/12345678?x=1'), '/api/v1/receipts/:id');
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
});
