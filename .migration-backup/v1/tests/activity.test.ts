import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import type { Scope } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';

async function fixture() {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-v1-activity-'));
  const store = await createStore({ dataDir: directory });
  const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
  const credential = await store.registerDotCredential(token);
  const actor = (await store.authenticateAgent(token))!;
  return {
    store,
    token,
    credential,
    actor,
    create(name: string, scope: Scope = 'pessoal', dot = false) {
      const request = {
        operationId: randomUUID(),
        command: {
          type: 'project.create' as const,
          scope,
          name,
          outcome: 'Resultado fictício verificável.',
        },
      };
      return { request, result: store.execute(store.owner.id, request, dot ? actor : undefined) };
    },
    async dispose() {
      await store.close();
      assert.equal(dirname(resolve(directory)), root);
      assert.ok(basename(directory).startsWith('imperador-v1-activity-'));
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

test('atividade pagina por revisão sem repetir, misturar âmbitos ou reter conteúdo excluído', async () => {
  const f = await fixture();
  try {
    const owner = f.store.owner.id;
    await f.create('Projeto um').result;
    const second = await f.create('Nome sensível fictício', 'pessoal', true).result;
    await f.create('Projeto três').result;
    await f.create('Projeto quatro', 'pessoal', true).result;
    await f.create('Registro profissional', 'profissional').result;
    const head = await f.store.getEvents(owner, 'pessoal', 0, 2, undefined, 'desc');
    assert.deepEqual(
      head.items.map((item) => item.revision),
      [4, 3],
    );
    assert.equal(head.nextCursor, 3);
    assert.equal(head.revision, 4);
    assert.equal(head.items[0].record?.label, 'Projeto quatro');
    const latest = f.create('Novo durante paginação', 'pessoal', true);
    await latest.result;
    await f.store.execute(owner, latest.request, f.actor);
    const older = await f.store.getEvents(owner, 'pessoal', head.nextCursor!, 2, undefined, 'desc');
    assert.deepEqual(
      older.items.map((item) => item.revision),
      [2, 1],
    );
    assert.equal(older.nextCursor, null);
    assert.equal(older.revision, 5);
    assert.equal(new Set([...head.items, ...older.items].map((item) => item.id)).size, 4);
    const incremental = await f.store.getEvents(owner, 'pessoal', 4);
    assert.deepEqual(
      incremental.items.map((item) => item.revision),
      [5],
    );
    await f.store.execute(
      owner,
      {
        operationId: randomUUID(),
        command: {
          type: 'project.delete',
          scope: 'pessoal',
          projectId: second.receipt.entityId,
          expectedVersion: 1,
        },
      },
      f.actor,
    );
    const beforeReads = await f.store.getState(owner, 'pessoal');
    const dot = await f.store.getEvents(owner, 'pessoal', 0, 100, 'dot', 'desc');
    assert.ok(
      dot.items
        .filter((item) => item.entityId === second.receipt.entityId)
        .every((item) => item.record === null),
    );
    assert.ok(!JSON.stringify(dot).includes('Nome sensível fictício'));
    assert.deepEqual(
      dot.items.map((item) => item.revision),
      [6, 5, 4, 2],
    );
    assert.ok(dot.items.every((item) => item.source === 'dot' && item.actorId === 'agent:dot'));
    assert.equal(dot.items[0].type, 'project.deleted');
    assert.ok(!JSON.stringify(dot).includes('Nome sensível fictício'));
    const professional = await f.store.getEvents(owner, 'profissional', 0, 100, undefined, 'desc');
    assert.equal(professional.items.length, 1);
    assert.ok(!dot.items.some((item) => item.id === professional.items[0].id));
    assert.equal(
      (await f.store.getEvents(owner, 'pessoal', 0, 100, 'atena', 'desc')).items.length,
      0,
    );
    await assert.rejects(
      f.store.getEvents(randomUUID(), 'pessoal'),
      (error: unknown) => error instanceof DomainError && error.code === 'UNAUTHORIZED',
    );
    await assert.rejects(f.store.getEvents(owner, 'pessoal', Number.MAX_SAFE_INTEGER + 1));
    assert.deepEqual(await f.store.getState(owner, 'pessoal'), beforeReads);
  } finally {
    await f.dispose();
  }
});

test('feed HTTP autentica, valida cursores e expõe o mesmo resultado para sessão humana e Dot', async () => {
  const f = await fixture();
  const server = createApp({ store: f.store });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const created = await f.create('API e navegador', 'pessoal', true).result;
    const feed = '/api/v1/activity?scope=pessoal&order=desc';
    assert.equal((await fetch(base + feed)).status, 401);
    const auth = { Authorization: `Bearer ${f.token}` };
    const response = await fetch(base + feed, { headers: auth });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.revision, 1);
    assert.equal(data.items[0].operationId, created.receipt.operationId);
    assert.equal(data.items[0].source, 'dot');
    const session = await fetch(base + '/api/session');
    const cookie = session.headers.get('set-cookie')!.split(';')[0];
    assert.deepEqual(
      await (await fetch(base + feed, { headers: { Cookie: cookie } })).json(),
      data,
    );
    for (const query of [
      'order=wrong',
      'order=desc&after=1',
      'before=1',
      'order=desc&before=0',
      'order=desc&before=',
      'limit=0',
      'limit=101',
      'after=1e2',
      'after=-1',
      'after=1.5',
      'after=1&after=2',
      'source=unknown',
      'scope=profissional',
      'ownerId=ignored',
    ]) {
      const result = await fetch(`${base}/api/v1/activity?scope=pessoal&${query}`, {
        headers: auth,
      });
      assert.equal(result.status, 400, query);
    }
    assert.equal(
      (
        await (
          await fetch(base + '/api/v1/activity?scope=profissional&order=desc', { headers: auth })
        ).json()
      ).items.length,
      0,
    );
    const unchanged = await f.store.getState(f.store.owner.id, 'pessoal');
    assert.equal(unchanged.revision, 1);
    await f.store.revokeDotCredential(f.credential.id);
    assert.equal((await fetch(base + feed, { headers: auth })).status, 401);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await f.dispose();
  }
});

test('vínculos do feed acompanham nomes, progresso e exclusão na leitura atual', async () => {
  const f = await fixture();
  try {
    const owner = f.store.owner.id;
    const p = await f.create('Projeto do vínculo atual').result;
    const task = await f.store.execute(owner, {
      operationId: randomUUID(),
      command: {
        dueDate: '2026-12-18',
        type: 'task.create',
        scope: 'pessoal',
        projectId: p.receipt.entityId,
        title: 'Nome anterior fictício',
      },
    });
    const taskId = task.receipt.entityId;
    const progress = await f.store.execute(owner, {
      operationId: randomUUID(),
      command: {
        type: 'task.progress',
        scope: 'pessoal',
        taskId,
        expectedVersion: 1,
        kind: 'progress',
        note: 'Texto reservado do teste de progresso.',
      },
    });
    await f.store.execute(owner, {
      operationId: randomUUID(),
      command: {
        type: 'activity.update',
        scope: 'pessoal',
        activityId: progress.receipt.activityId!,
        expectedVersion: 1,
        note: 'Correção reservada do teste.',
      },
    });
    let version = (await f.store.getState(owner, 'pessoal')).tasks[0].version;
    await f.store.execute(owner, {
      operationId: randomUUID(),
      command: {
        type: 'task.update',
        scope: 'pessoal',
        taskId,
        expectedVersion: version,
        title: 'Nome atual fictício',
      },
    });
    const current = await f.store.getEvents(owner, 'pessoal', 0, 100, undefined, 'desc');
    assert.ok(
      current.items
        .filter((item) => item.type !== 'project.created')
        .every(
          (item) => item.record?.id === taskId && item.record?.label === 'Nome atual fictício',
        ),
    );
    assert.ok(!JSON.stringify(current).includes('reservad'));
    version = (await f.store.getState(owner, 'pessoal')).tasks[0].version;
    await f.store.execute(owner, {
      operationId: randomUUID(),
      command: { type: 'task.delete', scope: 'pessoal', taskId, expectedVersion: version },
    });
    const removed = await f.store.getEvents(owner, 'pessoal', 0, 100, undefined, 'desc');
    assert.ok(
      removed.items
        .filter((item) => item.type !== 'project.created')
        .every((item) => item.record === null),
    );
    assert.ok(!JSON.stringify(removed).includes('Nome atual fictício'));
  } finally {
    await f.dispose();
  }
});
