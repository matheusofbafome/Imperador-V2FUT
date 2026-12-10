// Item 5 — Preparação para conexão real do Dot: token pela sessão humana (exibido uma vez), revogação,
// acesso por túnel restrito ao bearer e ao /api/v1, e openapi.json limpo e sincronizado.
import assert from 'node:assert/strict';
import { readFile, mkdtemp, realpath, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import { exportDotOpenApi, HUMAN_ONLY, reachableSchemas, validateServer } from '../scripts/export-dot-openapi.mjs';

const NOW = new Date('2030-02-15T10:00:00Z');
const TUNNEL = 'https://dot-tunel.exemplo.invalid';

function raw(port: number, path: string, headers: Record<string, string>): Promise<{ status: number; body: any }> {
  return new Promise((done, fail) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method: 'GET', headers }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => done({ status: res.statusCode!, body: text ? JSON.parse(text) : null }));
    });
    req.on('error', fail);
    req.end();
  });
}

test('token agent:dot: emitido pela sessão humana, usado, listado sem segredo e revogado; túnel restrito', async () => {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-dot-connection-'));
  const store = await createStore({ dataDir: directory, clock: () => NOW });
  const server = createApp({ store, agentPublicOrigin: TUNNEL });
  try {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;
    const session = await fetch(`${base}/api/session`);
    const cookie = session.headers.get('set-cookie')!.split(';')[0];
    const { csrfToken } = (await session.json()) as { csrfToken: string };
    const human = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { Cookie: cookie, Origin: base, ...(method === 'GET' ? {} : { 'X-CSRF-Token': csrfToken }), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: (await response.json()) as any, cache: response.headers.get('cache-control') };
    };
    const issued = await human('POST', '/api/agents/dot/credentials', {});
    assert.equal(issued.status, 201);
    assert.equal(issued.cache, 'no-store');
    assert.match(issued.body.token, /^iv1_dot_[A-Za-z0-9_-]{64}$/);
    const token = issued.body.token as string;
    const identity = await fetch(`${base}/api/v1/identity?scope=pessoal`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(((await identity.json()) as any).source, 'dot');
    const listed = await human('GET', '/api/agents/dot/credentials');
    assert.equal(listed.body.length, 1);
    assert.ok(!JSON.stringify(listed.body).includes(token), 'a listagem nunca devolve o segredo');
    assert.equal((await human('POST', '/api/agents/dot/credentials', { token: 'x' })).status, 400, 'o servidor gera o token');

    // Tunnel: bearer required, /api/v1 only, no browser traits.
    assert.equal((await raw(port, '/api/v1/identity?scope=pessoal', { Host: new URL(TUNNEL).host })).status, 401);
    const remote = await raw(port, '/api/v1/identity?scope=pessoal', { Host: new URL(TUNNEL).host, Authorization: `Bearer ${token}` });
    assert.equal(remote.status, 200);
    assert.equal(remote.body.actorId, 'agent:dot');
    assert.equal((await raw(port, '/api/session', { Host: new URL(TUNNEL).host, Authorization: `Bearer ${token}` })).status, 404);
    assert.equal((await raw(port, '/api/agents/dot/credentials', { Host: new URL(TUNNEL).host, Authorization: `Bearer ${token}` })).status, 404);
    assert.equal((await raw(port, '/api/v1/identity?scope=pessoal', { Host: new URL(TUNNEL).host, Authorization: `Bearer ${token}`, Origin: TUNNEL })).status, 403);
    assert.equal((await raw(port, '/api/v1/identity?scope=pessoal', { Host: 'outro.exemplo.invalid', Authorization: `Bearer ${token}` })).status, 403);

    // Rotation and revocation.
    const rotated = await human('POST', '/api/agents/dot/credentials', { replacesId: issued.body.credential.id });
    assert.equal(rotated.status, 201);
    assert.equal((await fetch(`${base}/api/v1/identity?scope=pessoal`, { headers: { Authorization: `Bearer ${token}` } })).status, 401, 'rotação revoga o anterior');
    const revoked = await human('POST', `/api/agents/dot/credentials/${rotated.body.credential.id}/revoke`, {});
    assert.equal(revoked.status, 200);
    assert.ok(revoked.body.revokedAt);
    assert.equal((await fetch(`${base}/api/v1/identity?scope=pessoal`, { headers: { Authorization: `Bearer ${rotated.body.token}` } })).status, 401);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-dot-connection-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('openapi.json do Dot: sincronizado, sem rotas humanas, sem schemas órfãos e referências íntegras', async () => {
  const local = JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'));
  const file = JSON.parse(await readFile(new URL('../packages/contracts/openapi.json', import.meta.url), 'utf8'));
  assert.deepEqual(file, exportDotOpenApi(local), 'rode node scripts/export-dot-openapi.mjs');
  assert.equal(local.info.version, '1.14.0');
  assert.equal(Object.keys(local.components.schemas).length, reachableSchemas(local).size, 'local sem schemas órfãos');
  assert.equal(Object.keys(file.components.schemas).length, reachableSchemas(file).size, 'exportado sem schemas órfãos');
  const methods = ['get', 'post', 'put', 'patch', 'delete'];
  const ops = Object.values(file.paths as Record<string, Record<string, any>>).flatMap((item) => methods.filter((m) => item[m]).map((m) => item[m]));
  assert.equal(ops.length, 258);
  assert.ok(ops.every((op) => op.operationId && !HUMAN_ONLY.has(op.operationId)));
  assert.ok(ops.every((op) => !(op.parameters ?? []).some((p: any) => p.name === 'X-CSRF-Token')));
  assert.deepEqual(Object.keys(file.components.securitySchemes), ['DotBearer']);
  assert.deepEqual(file.security, [{ DotBearer: [] }]);
  const text = JSON.stringify(file);
  for (const ref of text.matchAll(/"#\/components\/schemas\/([^"]+)"/g)) assert.ok(file.components.schemas[ref[1]], ref[1]);
  assert.equal(exportDotOpenApi(local, TUNNEL).servers[0].url, TUNNEL);
  assert.throws(() => validateServer('http://exemplo.invalid'));
  assert.throws(() => validateServer('https://exemplo.invalid/api'));
});
