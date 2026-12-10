// ARQ-08: sessão local sobrevive a reinício (persistida em arquivo) e o endpoint de identidade informa
// o modo real (local/hospedado), não um 'local' fixo. Dados fictícios, banco temporário.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { createHostedAuth, hashPassword } from '../apps/api/src/hosted-auth';
import { createStore } from '../apps/api/src/store';

const ORIGIN = 'https://imperador.exemplo.invalid';
const HOST = 'imperador.exemplo.invalid';

interface Reply {
  status: number;
  body: any;
  cookie: string;
}
function raw(port: number, method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<Reply> {
  return new Promise((done, fail) => {
    const req = httpRequest(
      { host: '127.0.0.1', port, path, method, headers: { ...headers } },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          const sc = res.headers['set-cookie'];
          const cookie = (Array.isArray(sc) ? sc[0] : (sc ?? '')).split(';')[0];
          done({ status: res.statusCode!, body: text ? JSON.parse(text) : null, cookie });
        });
      },
    );
    req.on('error', fail);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

test('sessão local persiste entre reinícios do servidor', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-arq08-local-'));
  let store: Awaited<ReturnType<typeof createStore>> | null = null;
  let server: Server | null = null;
  const closeAll = async () => {
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    server = null;
    if (store) await store.close();
    store = null;
  };
  try {
    store = await createStore({ dataDir: directory });
    server = createApp({ store });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;

    const first = await raw(port, 'GET', '/api/session');
    assert.equal(first.status, 200);
    assert.equal(first.body.mode, 'local');
    const cookie = first.cookie;
    const csrf = first.body.csrfToken as string;
    assert.match(cookie, /^imperador_v1_session=/);

    const identity = await raw(port, 'GET', '/api/v1/identity', { Cookie: cookie });
    assert.equal(identity.status, 200);
    assert.equal(identity.body.mode, 'local');

    await closeAll();

    // Reinicia no mesmo diretório: a sessão anterior continua válida com o MESMO csrfToken.
    store = await createStore({ dataDir: directory });
    server = createApp({ store });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const port2 = (server.address() as AddressInfo).port;
    const resumed = await raw(port2, 'GET', '/api/session', { Cookie: cookie });
    assert.equal(resumed.status, 200, 'sessão sobrevive ao reinício');
    assert.equal(resumed.body.csrfToken, csrf, 'csrfToken preservado');
  } finally {
    await closeAll();
    await rm(directory, { recursive: true, force: true });
  }
});

test('modo hospedado: identidade devolve mode "hosted"', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-arq08-hosted-'));
  const store = await createStore({ dataDir: directory });
  const auth = createHostedAuth(store, {
    secretKey: randomBytes(32),
    sessionIdleMinutes: 30,
    sessionAbsoluteHours: 12,
    requireMfa: false,
  });
  await auth.bootstrap(await hashPassword('[Ficticio] Senha-Forte-2030'));
  const server = createApp({ store, hosted: { auth, publicOrigin: ORIGIN, trustProxy: true } });
  try {
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    const login = await raw(port, 'POST', '/api/auth/login', { Host: HOST, Origin: ORIGIN, 'Content-Type': 'application/json' }, JSON.stringify({ password: '[Ficticio] Senha-Forte-2030' }));
    assert.equal(login.status, 200);
    const issued = await raw(
      port,
      'POST',
      '/api/agents/dot/credentials',
      { Host: HOST, Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: login.cookie, 'X-CSRF-Token': login.body.csrfToken },
      '{}',
    );
    assert.equal(issued.status, 201);
    const identity = await raw(port, 'GET', '/api/v1/identity?scope=pessoal', { Host: HOST, Authorization: `Bearer ${issued.body.token}` });
    assert.equal(identity.status, 200);
    assert.equal(identity.body.mode, 'hosted');
    assert.equal(identity.body.actorId, 'agent:dot');
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
