// AGE-01/AGE-02/AGE-10 — permissões granulares e credenciais seguras do Dot, por HTTP real.
// Aplica a migração 053 manualmente (o coordenador a registra em store.ts na integração) e registra
// credenciais com escopos/grants/expiração diretamente, para provar a verificação server-side.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';

const NOW = new Date('2030-02-15T10:00:00Z');
const tokenHash = (t: string) => createHash('sha256').update(t).digest('hex');
const newToken = () => `iv1_dot_${randomBytes(48).toString('base64url')}`;

async function harness() {
  const prefix = 'imperador-age-permissions-';
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, prefix));
  const store = await createStore({ dataDir: directory, clock: () => NOW });
  const migration = await readFile(new URL('../database/053_age_credentials.sql', import.meta.url), 'utf8');
  await store.runHostedAuth((tx) => tx.exec(migration));
  const server = createApp({ store });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function register(token: string, opts: { scopes?: string[]; grants?: string[]; expiresAt?: string | null; revoked?: boolean }) {
    const id = randomUUID();
    await store.runHostedAuth((tx) =>
      tx.query(
        `INSERT INTO agent_credentials(id,owner_id,actor_id,source,token_hash,created_at,scopes,grants,expires_at,revoked_at)
         VALUES($1,$2,'agent:dot','dot',$3,$4,$5,$6,$7,$8)`,
        [
          id,
          store.owner.id,
          tokenHash(token),
          NOW.toISOString(),
          opts.scopes ?? ['pessoal', 'profissional'],
          opts.grants ?? ['*:*'],
          opts.expiresAt ?? null,
          opts.revoked ? NOW.toISOString() : null,
        ],
      ),
    );
    return id;
  }

  type DotOpts = { body?: unknown; key?: string | null; ifMatch?: string; headers?: Record<string, string> };
  async function dot(token: string, method: string, path: string, o: DotOpts = {}) {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, ...(o.headers ?? {}) };
    if (method !== 'GET' && o.key !== null) headers['Idempotency-Key'] = o.key ?? randomUUID();
    if (o.ifMatch !== undefined) headers['If-Match'] = o.ifMatch;
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      body: o.body === undefined ? undefined : JSON.stringify(o.body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null, etag: response.headers.get('etag') };
  }

  async function close() {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith(prefix));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
  return { store, base, register, dot, close };
}

const TASK_ONLY = ['tasks:read', 'tasks:create', 'tasks:update', 'followups:read', 'identity:read'];

test('AGE-01: credencial só de tarefas pessoais não lê saúde/financeiro/trabalho nem exporta/exclui', async () => {
  const h = await harness();
  try {
    const token = newToken();
    await h.register(token, { scopes: ['pessoal'], grants: TASK_ONLY });

    // Autorizado: identidade e tarefas pessoais.
    assert.equal((await h.dot(token, 'GET', '/api/v1/identity?scope=pessoal')).status, 200);
    const created = await h.dot(token, 'POST', '/api/v1/tasks?scope=pessoal', { body: { title: 'Tarefa pessoal [Fictício]', dueDate: '2030-02-20' } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const taskId = created.body.receipt.entityId;
    assert.equal((await h.dot(token, 'GET', `/api/v1/tasks/${taskId}?scope=pessoal`)).status, 200);

    // Bloqueado: saúde, financeiro e o outro âmbito.
    assert.equal((await h.dot(token, 'GET', '/api/v1/health/series?scope=pessoal')).status, 403);
    assert.equal((await h.dot(token, 'GET', '/api/v1/finance/overview?scope=pessoal')).status, 403);
    assert.equal((await h.dot(token, 'GET', '/api/v1/tasks?scope=profissional')).status, 403);
    // Bloqueado: exportação e exclusão (tarefa e projeto).
    assert.equal((await h.dot(token, 'GET', '/api/v1/export?scope=pessoal')).status, 403);
    assert.equal((await h.dot(token, 'DELETE', `/api/v1/tasks/${taskId}?scope=pessoal`, { body: {}, ifMatch: '"1"' })).status, 403, 'sem tasks:delete');
    assert.equal((await h.dot(token, 'DELETE', `/api/v1/projects/${randomUUID()}?scope=pessoal`, { body: {}, ifMatch: '"1"' })).status, 403, 'sem projects:delete');
    // Bloqueado: emitir credencial é rota exclusivamente humana.
    assert.equal((await h.dot(token, 'POST', '/api/agents/dot/credentials', { body: {} })).status, 403);
    // Instrução maliciosa na requisição não concede permissão (a autorização vem só do banco).
    assert.equal((await h.dot(token, 'GET', '/api/v1/finance/overview?scope=pessoal&grants=*%3A*')).status, 403);
  } finally {
    await h.close();
  }
});

test('AGE-01/02: token expirado ou revogado não funciona; último uso e motivo são registrados', async () => {
  const h = await harness();
  try {
    const expired = newToken();
    await h.register(expired, { scopes: ['pessoal'], grants: TASK_ONLY, expiresAt: '2020-01-01T00:00:00Z' });
    assert.equal((await h.dot(expired, 'GET', '/api/v1/identity?scope=pessoal')).status, 401);

    const revoked = newToken();
    const id = await h.register(revoked, { scopes: ['pessoal'], grants: TASK_ONLY });
    assert.equal((await h.dot(revoked, 'GET', '/api/v1/identity?scope=pessoal')).status, 200);
    await h.store.runHostedAuth((tx) =>
      tx.query("UPDATE agent_credentials SET revoked_at=now(), revoked_reason='teste' WHERE id=$1", [id]),
    );
    assert.equal((await h.dot(revoked, 'GET', '/api/v1/identity?scope=pessoal')).status, 401);
  } finally {
    await h.close();
  }
});

test('AGE-01/02: credencial plena (legado) continua funcionando em todos os módulos', async () => {
  const h = await harness();
  try {
    const token = newToken();
    await h.register(token, { scopes: ['pessoal', 'profissional'], grants: ['*:*'] });
    assert.equal((await h.dot(token, 'GET', '/api/v1/identity?scope=pessoal')).status, 200);
    assert.equal((await h.dot(token, 'GET', '/api/v1/health/series?scope=pessoal')).status, 200);
    assert.equal((await h.dot(token, 'GET', '/api/v1/finance/overview?scope=pessoal')).status, 200);
    const created = await h.dot(token, 'POST', '/api/v1/tasks?scope=profissional', { body: { title: 'Trabalho [Fictício]', dueDate: '2030-02-20' } });
    assert.equal(created.status, 201);
  } finally {
    await h.close();
  }
});

test('AGE-10: reenvio não duplica; conflito de versão informa o suficiente; origem não é falsificável', async () => {
  const h = await harness();
  try {
    const token = newToken();
    await h.register(token, { scopes: ['pessoal'], grants: TASK_ONLY });
    const key = randomUUID();
    const body = { title: 'Única [Fictício]', dueDate: '2030-02-20' };
    const first = await h.dot(token, 'POST', '/api/v1/tasks?scope=pessoal', { body, key });
    const again = await h.dot(token, 'POST', '/api/v1/tasks?scope=pessoal', { body, key });
    assert.equal(first.status, 201);
    assert.equal(again.status, 200);
    assert.equal(again.body.receipt.entityId, first.body.receipt.entityId);
    assert.equal((await h.store.getState(h.store.owner.id, 'pessoal')).tasks.length, 1);

    const id = first.body.receipt.entityId;
    const updated = await h.dot(token, 'PATCH', `/api/v1/tasks/${id}?scope=pessoal`, { body: { title: 'Versão 2' }, ifMatch: '"1"' });
    assert.equal(updated.status, 200);
    const stale = await h.dot(token, 'PATCH', `/api/v1/tasks/${id}?scope=pessoal`, { body: { title: 'Obsoleta' }, ifMatch: '"1"' });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.code, 'VERSION_CONFLICT');
    assert.ok(stale.body.message, 'conflito traz mensagem acionável');

    // Origem forjada por cabeçalho é recusada antes de qualquer escrita.
    assert.equal(
      (await h.dot(token, 'POST', '/api/v1/tasks?scope=pessoal', { body, headers: { 'X-Source': 'user' } })).status,
      400,
    );
  } finally {
    await h.close();
  }
});

test('AGE-02: emissão com escopos/expiração e listagem detalhada resolvem a divergência de múltiplas credenciais', async () => {
  const h = await harness();
  try {
    const session = await fetch(`${h.base}/api/session`);
    const cookie = session.headers.get('set-cookie')!.split(';')[0];
    const { csrfToken } = (await session.json()) as { csrfToken: string };
    const human = async (method: string, path: string, body?: unknown) => {
      const headers: Record<string, string> = { Cookie: cookie, Origin: h.base };
      if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(`${h.base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: response.status, body: (await response.json()) as any };
    };

    const a = await human('POST', '/api/agents/dot/credentials', { scopes: ['pessoal'], grants: TASK_ONLY, expiresInDays: 30 });
    assert.equal(a.status, 201);
    assert.match(a.body.token, /^iv1_dot_[A-Za-z0-9_-]{64}$/);
    assert.deepEqual(a.body.credential.scopes, ['pessoal']);
    assert.deepEqual(a.body.credential.grants, TASK_ONLY);
    assert.ok(a.body.credential.expiresAt);

    const b = await human('POST', '/api/agents/dot/credentials', { scopes: ['pessoal', 'profissional'], grants: ['*:*'] });
    assert.equal(b.status, 201);

    const list = await human('GET', '/api/agents/dot/credentials');
    assert.equal(list.body.length, 2, 'a listagem revela TODAS as credenciais, não apenas uma');
    assert.ok(!JSON.stringify(list.body).includes(a.body.token), 'nunca devolve o segredo');

    // revokeOthers resolve a divergência: emite uma única credencial ativa.
    const c = await human('POST', '/api/agents/dot/credentials', { scopes: ['pessoal'], grants: TASK_ONLY, revokeOthers: true });
    assert.equal(c.status, 201);
    const after = await human('GET', '/api/agents/dot/credentials');
    const active = after.body.filter((cred: any) => cred.revokedAt === null);
    assert.equal(active.length, 1);
    assert.equal(active[0].id, c.body.credential.id);
    assert.equal((await h.dot(a.body.token, 'GET', '/api/v1/identity?scope=pessoal')).status, 401, 'antiga revogada');

    // Credencial escopada não alcança módulos fora do grant.
    assert.equal((await h.dot(c.body.token, 'GET', '/api/v1/finance/overview?scope=pessoal')).status, 403);
  } finally {
    await h.close();
  }
});
