// G5 — Auditoria adversarial do roteador /api/v1/: métodos e caminhos fora do contrato OpenAPI são
// recusados com 404/405 e não alcançam handlers (nenhum recibo, evento ou revisão nova). Banco temporário.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createApp } from '../apps/api/src/app';
import { GENERIC_OPERATIONS } from '../apps/api/src/generic-routes';
import { createStore } from '../apps/api/src/store';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const contract = JSON.parse(readFileSync(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8')) as {
  paths: Record<string, Record<string, unknown>>;
};
const GENERIC = /^\/api\/v1\/(projects|tasks|task-activities|followups|project-stages|project-milestones)(?:\/(\{[^}]+\}))?(?:\/(reorder|move|complete|reopen|planning|stage))?$/;

function declared(path: string) {
  return new Set(Object.keys(contract.paths[path] ?? {}).map((m) => m.toUpperCase()));
}

test('roteador genérico: lista fechada = exatamente as operações do contrato com esse formato', () => {
  const fromContract = new Set<string>();
  for (const path of Object.keys(contract.paths)) {
    const match = GENERIC.exec(path);
    if (!match) continue;
    for (const method of declared(path))
      if ((METHODS as readonly string[]).includes(method))
        fromContract.add(`${method} ${match[1]}${match[2] ? '/{id}' : ''}${match[3] ? `/${match[3]}` : ''}`);
  }
  assert.deepEqual([...GENERIC_OPERATIONS].sort(), [...fromContract].sort());
});

test('roteador /api/v1/: fora do contrato → 404/405, sem efeito colateral', async () => {
  const root = await realpath(tmpdir());
  const dir = await mkdtemp(join(root, 'imperador-g5-router-'));
  const store = await createStore({ dataDir: dir, clock: () => new Date('2030-05-01T10:00:00Z') });
  const server = createApp({ store });
  try {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const port = (server.address() as AddressInfo).port;
    const { token } = await store.issueDotCredential();
    const before = await store.getEvents(store.owner.id, 'pessoal');
    const call = async (method: string, path: string) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}${path.includes('?') ? '&' : '?'}scope=pessoal`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': randomUUID(),
          'If-Match': '"1"',
          ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
        },
        body: method === 'GET' ? undefined : '{}',
      });
      await response.arrayBuffer();
      return response.status;
    };
    const fill = (template: string) => template.replace(/\{[^}]+\}/g, () => randomUUID());
    const deviations: string[] = [];
    let probes = 0;
    // 1) Todo caminho do contrato com cada método NÃO declarado.
    for (const template of Object.keys(contract.paths).filter((p) => p.startsWith('/api/v1/'))) {
      const allowed = declared(template);
      for (const method of METHODS) {
        if (allowed.has(method)) continue;
        probes += 1;
        const status = await call(method, fill(template));
        if (status !== 404 && status !== 405) deviations.push(`${method} ${template} → ${status}`);
      }
    }
    // 2) Formatos do roteador genérico sem operação no contrato (ações em recursos errados, sem id etc.).
    const resources = ['projects', 'tasks', 'task-activities', 'followups', 'project-stages', 'project-milestones'];
    const actions = ['', 'reorder', 'move', 'complete', 'reopen', 'planning', 'stage'];
    for (const resource of resources)
      for (const withId of [false, true])
        for (const action of actions) {
          const template = `/api/v1/${resource}${withId ? '/{id}' : ''}${action ? `/${action}` : ''}`;
          if (contract.paths[template]) continue; // já coberto acima
          for (const method of METHODS) {
            probes += 1;
            const status = await call(method, fill(template));
            if (status !== 404 && status !== 405) deviations.push(`${method} ${template} → ${status}`);
          }
        }
    // 3) Caminhos inexistentes.
    for (const path of ['/api/v1/', '/api/v1/inexistente', `/api/v1/tasks/${randomUUID()}/a/b`, '/api/v1/receipts', '/api/v1/identity/x'])
      for (const method of METHODS) {
        probes += 1;
        const status = await call(method, path);
        if (status !== 404 && status !== 405) deviations.push(`${method} ${path} → ${status}`);
      }
    assert.ok(probes > 200, `sondagens: ${probes}`);
    assert.deepEqual(deviations, [], `desvios do contrato:\n${deviations.join('\n')}`);
    const after = await store.getEvents(store.owner.id, 'pessoal');
    assert.equal(after.items.length, before.items.length, 'nenhum evento novo');
    assert.equal(after.revision, before.revision, 'revisão inalterada');
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
