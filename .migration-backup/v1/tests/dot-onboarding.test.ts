import assert from 'node:assert/strict';
import { assertHttpCoverage } from './http-coverage';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command, CommandResult, OnboardingActionResult, Scope } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { createApp } from '../apps/api/src/app';
import { provisionDotAccess } from '../apps/api/src/dot-credential';
import type { TrustedActor } from '../apps/api/src/executor';
import { createStore } from '../apps/api/src/store';

const command = (value: Command, guideRunId?: string) => ({
  operationId: randomUUID(),
  command: value,
  ...(guideRunId ? { guideRunId } : {}),
});
const project = (scope: Scope = 'pessoal', name = 'Projeto de teste'): Command => ({
  type: 'project.create',
  scope,
  name,
  outcome: 'Resultado observável de um teste fictício.',
});
const errorCode = (code: string) => (error: unknown) =>
  error instanceof DomainError && error.code === code;
const successfulCalls: Array<{ method: string; path: string }> = [];

async function fixture(prepare?: (directory: string) => Promise<void>) {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-v1-dot-test-'));
  if (prepare) await prepare(directory);
  let store = await createStore({ dataDir: directory });
  return {
    directory,
    get store() {
      return store;
    },
    async restart() {
      await store.close();
      store = await createStore({ dataDir: directory });
    },
    async dispose() {
      await store.close();
      assert.equal(dirname(resolve(directory)), root);
      assert.ok(basename(directory).startsWith('imperador-v1-dot-test-'));
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
async function agent(f: Awaited<ReturnType<typeof fixture>>) {
  const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
  const metadata = await f.store.registerDotCredential(token);
  const actor = await f.store.authenticateAgent(token);
  assert.ok(actor);
  return { token, metadata, actor };
}
async function withHttp(f: Awaited<ReturnType<typeof fixture>>, token?: string) {
  const server = createApp({ store: f.store });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    base,
    async call(
      method: string,
      path: string,
      body?: unknown,
      options: { version?: number; operationId?: string; headers?: Record<string, string> } = {},
    ) {
      const headers: Record<string, string> = {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      };
      if (method !== 'GET') headers['Idempotency-Key'] = options.operationId ?? randomUUID();
      if (options.version !== undefined) headers['If-Match'] = `"${options.version}"`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(`${base}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (response.ok)
        successfulCalls.push({ method: method.toLowerCase(), path: new URL(path, base).pathname });
      return {
        status: response.status,
        headers: response.headers,
        body: (await response.json()) as any,
      };
    },
    async close() {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

test('evolução PostgreSQL 1 → 4 preserva conteúdo, identidade e replay antigo', async () => {
  const ownerId = randomUUID(),
    projectId = randomUUID(),
    operationId = randomUUID();
  const originalCommand = project();
  const f = await fixture(async (directory) => {
    const pg = await PGlite.create(join(directory, 'postgres'));
    try {
      await pg.exec(
        await readFile(new URL('../database/001_initial.sql', import.meta.url), 'utf8'),
      );
      await pg.transaction(async (tx) => {
        await tx.query('INSERT INTO owners(id,name) VALUES($1,$2)', [
          ownerId,
          'Proprietário fictício',
        ]);
        await tx.query('INSERT INTO local_identity(owner_id) VALUES($1)', [ownerId]);
        await tx.query(
          "INSERT INTO workspace_revisions(owner_id,scope,revision) VALUES($1,'pessoal',1),($1,'profissional',0)",
          [ownerId],
        );
        await tx.query(
          "INSERT INTO projects(id,owner_id,scope,name,outcome,created_at) VALUES($1,$2,'pessoal',$3,$4,'2026-01-02T10:00:00Z')",
          [projectId, ownerId, 'Projeto de teste', 'Resultado observável de um teste fictício.'],
        );
        await tx.query(
          "INSERT INTO command_receipts(owner_id,scope,operation_id,request_hash,command_type,entity_id,revision,created_at) VALUES($1,'pessoal',$2,$3,'project.create',$4,1,'2026-01-02T10:00:00Z')",
          [
            ownerId,
            operationId,
            createHash('sha256').update(JSON.stringify(originalCommand)).digest('hex'),
            projectId,
          ],
        );
        await tx.query(
          "INSERT INTO domain_events(id,owner_id,scope,operation_id,event_type,entity_id,project_id,revision,occurred_at) VALUES($1,$2,'pessoal',$3,'project.created',$4,$4,1,'2026-01-02T10:00:00Z')",
          [randomUUID(), ownerId, operationId, projectId],
        );
      });
    } finally {
      await pg.close();
    }
  });
  try {
    assert.equal(f.store.owner.id, ownerId);
    const state = await f.store.getState(ownerId, 'pessoal');
    assert.equal(state.projects[0].id, projectId);
    assert.equal(state.projects[0].createdAt, '2026-01-02T10:00:00.000Z');
    assert.equal(state.projects[0].position, 0);
    const replay = await f.store.execute(ownerId, { operationId, command: originalCommand });
    assert.equal(replay.receipt.replayed, true);
    assert.equal(replay.receipt.source, 'user');
    await f.restart();
    assert.deepEqual(await f.store.getState(ownerId, 'pessoal'), state);
  } finally {
    await f.dispose();
  }
});

test('credencial Dot: arquivo privado, hash somente, rotação e revogação efetivas', async () => {
  const f = await fixture();
  try {
    const output = join(f.directory, 'secret', 'credential.json');
    const metadata = await provisionDotAccess({ store: f.store, outputPath: output });
    const artifact = JSON.parse(await readFile(output, 'utf8')) as { token: string };
    assert.equal(JSON.stringify(metadata).includes(artifact.token), false);
    const principal = await f.store.authenticateAgent(artifact.token);
    assert.equal(principal?.actorId, 'agent:dot');
    const other = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    const rotated = await f.store.registerDotCredential(other, metadata.id);
    assert.equal(await f.store.authenticateAgent(artifact.token), null);
    assert.ok(await f.store.authenticateAgent(other));
    await assert.rejects(
      f.store.execute(f.store.owner.id, command(project()), principal!),
      errorCode('UNAUTHORIZED'),
    );
    await f.restart();
    assert.ok(await f.store.authenticateAgent(other));
    await f.store.revokeDotCredential(rotated.id);
    assert.equal(await f.store.authenticateAgent(other), null);
    await f.store.close();
    const pg = await PGlite.create(join(f.directory, 'postgres'));
    try {
      const values = await pg.query('SELECT * FROM agent_credentials');
      assert.equal(JSON.stringify(values.rows).includes(artifact.token), false);
      assert.equal(JSON.stringify(values.rows).includes(other), false);
      assert.equal(values.rows.length, 2);
    } finally {
      await pg.close();
    }
  } finally {
    await f.dispose();
  }
});

test('API Dot: CRUD, reorder/move, conclusão, reabertura e correção recalculam o mesmo estado', async () => {
  const f = await fixture();
  const a = await agent(f);
  const http = await withHttp(f, a.token);
  const scope = '?scope=pessoal';
  try {
    assert.deepEqual((await http.call('GET', '/api/v1/identity')).body, {
      ownerId: f.store.owner.id,
      actorId: 'agent:dot',
      source: 'dot',
      mode: 'local',
    });
    const createProject = await http.call('POST', `/api/v1/projects${scope}`, {
      name: 'Pesquisa',
      outcome: 'Concluir a comparação.',
    });
    assert.equal(createProject.status, 201);
    assert.equal(createProject.body.receipt.source, 'dot');
    const p = createProject.body.receipt.entityId as string;
    const human = await http.call('GET', '/api/session', undefined, {
      headers: { Authorization: '' },
    });
    const humanHeaders = {
      Authorization: '',
      Cookie: human.headers.get('set-cookie')!.split(';')[0],
      Origin: 'http://127.0.0.1:8761',
      'X-CSRF-Token': human.body.csrfToken,
    };
    const crossChannel = await http.call(
      'POST',
      '/api/commands',
      {
        operationId: createProject.body.receipt.operationId,
        command: {
          type: 'project.create',
          scope: 'pessoal',
          name: 'Pesquisa',
          outcome: 'Concluir a comparação.',
        },
      },
      { headers: humanHeaders },
    );
    assert.equal(crossChannel.body.receipt.replayed, true);
    assert.equal(
      crossChannel.body.receipt.source,
      'dot',
      'Recuperar pela interface não converte autoria Dot em humana.',
    );
    assert.equal(
      (
        await http.call(
          'GET',
          `/api/receipts/${createProject.body.receipt.operationId}?scope=pessoal`,
          undefined,
          { headers: humanHeaders },
        )
      ).body.receipt.entityId,
      p,
    );
    assert.equal(
      (await http.call('GET', '/api/state?scope=pessoal', undefined, { headers: humanHeaders }))
        .body.projects.length,
      1,
    );
    const readProject = await http.call('GET', `/api/v1/projects/${p}${scope}`);
    assert.equal(readProject.headers.get('etag'), '"1"');
    const operationId = randomUUID();
    const edited = await http.call(
      'PATCH',
      `/api/v1/projects/${p}${scope}`,
      { name: 'Pesquisa revisada' },
      { version: 1, operationId },
    );
    assert.equal(edited.status, 200);
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/projects/${p}${scope}`,
          { name: 'Pesquisa revisada' },
          { version: 1, operationId },
        )
      ).body.receipt.replayed,
      true,
    );
    const p2 = (
      await http.call('POST', `/api/v1/projects${scope}`, {
        name: 'Segundo projeto',
        outcome: 'Receber uma tarefa movida.',
      })
    ).body.receipt.entityId as string;
    assert.equal(
      (
        await http.call(
          'POST',
          `/api/v1/projects/${p2}/reorder${scope}`,
          { position: 0 },
          { version: 1 },
        )
      ).status,
      200,
    );
    assert.equal((await http.call('GET', `/api/v1/projects${scope}`)).body.items[0].id, p2);
    const t = (
      await http.call('POST', `/api/v1/tasks${scope}`, {
        dueDate: '2026-12-18',
        projectId: p,
        title: 'Comparar fontes',
      })
    ).body.receipt.entityId as string;
    const t2 = (
      await http.call('POST', `/api/v1/tasks${scope}`, {
        dueDate: '2026-12-18',
        projectId: p,
        title: 'Verificar conclusão',
      })
    ).body.receipt.entityId as string;
    assert.equal(
      (
        await http.call(
          'POST',
          `/api/v1/tasks/${t2}/reorder${scope}`,
          { position: 0 },
          { version: 1 },
        )
      ).status,
      200,
    );
    let task = (await http.call('GET', `/api/v1/tasks/${t}${scope}`)).body;
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/tasks/${t}${scope}`,
          { title: 'Comparar três fontes' },
          { version: task.version },
        )
      ).status,
      200,
    );
    task = (await http.call('GET', `/api/v1/tasks/${t}${scope}`)).body;
    const progress = await http.call(
      'POST',
      `/api/v1/task-activities${scope}`,
      { taskId: t, kind: 'progress', note: 'Primeira fonte analisada.' },
      { version: task.version },
    );
    const activityId = progress.body.receipt.activityId as string;
    assert.equal(progress.status, 201);
    assert.equal(
      (await http.call('GET', `/api/v1/task-activities/${activityId}${scope}`)).body.source,
      'dot',
    );
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/task-activities/${activityId}${scope}`,
          { kind: 'complete', note: '' },
          { version: 1 },
        )
      ).status,
      200,
    );
    task = (await http.call('GET', `/api/v1/tasks/${t}${scope}`)).body;
    assert.equal(task.status, 'completed');
    assert.equal(
      (await http.call('POST', `/api/v1/tasks/${t}/reopen${scope}`, {}, { version: task.version }))
        .status,
      200,
    );
    task = (await http.call('GET', `/api/v1/tasks/${t}${scope}`)).body;
    assert.equal(task.status, 'open');
    assert.equal(
      (
        await http.call(
          'POST',
          `/api/v1/tasks/${t}/move${scope}`,
          { projectId: p2, position: 0 },
          { version: task.version },
        )
      ).status,
      200,
    );
    assert.equal(
      (await http.call('GET', `/api/v1/task-activities/${activityId}${scope}`)).body.projectId,
      p2,
    );
    assert.equal(
      (await http.call('GET', `/api/v1/task-activities/${activityId}${scope}`)).body.version,
      3,
    );
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/task-activities/${activityId}${scope}`,
          { note: 'Versão anterior ao movimento.' },
          { version: 2 },
        )
      ).status,
      409,
    );
    task = (await http.call('GET', `/api/v1/tasks/${t}${scope}`)).body;
    const done = await http.call(
      'POST',
      `/api/v1/tasks/${t}/complete${scope}`,
      {},
      { version: task.version },
    );
    assert.equal(done.status, 200);
    const newActivity = done.body.receipt.activityId as string;
    assert.equal(
      (
        await http.call('DELETE', `/api/v1/task-activities/${newActivity}${scope}`, undefined, {
          version: 1,
        })
      ).status,
      200,
    );
    task = (await http.call('GET', `/api/v1/tasks/${t}${scope}`)).body;
    assert.equal(
      task.status,
      'open',
      'Conclusão anterior à reabertura não volta a concluir automaticamente.',
    );
    const p2row = (await http.call('GET', `/api/v1/projects/${p2}${scope}`)).body;
    assert.equal(
      (
        await http.call('DELETE', `/api/v1/projects/${p2}${scope}`, undefined, {
          version: p2row.version,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await http.call('DELETE', `/api/v1/tasks/${t}${scope}`, undefined, {
          version: task.version,
        })
      ).status,
      200,
    );
    assert.equal((await http.call('GET', `/api/v1/tasks/${t}${scope}`)).status, 404);
    assert.equal(
      (await http.call('GET', `/api/v1/task-activities/${activityId}${scope}`)).status,
      404,
    );
    assert.equal(
      (
        await http.call('DELETE', `/api/v1/projects/${p2}${scope}`, undefined, {
          version: p2row.version,
        })
      ).status,
      200,
    );
    const feed = await http.call('GET', `/api/v1/activity${scope}&source=dot&limit=2`);
    assert.equal(feed.body.items.length, 2);
    assert.equal(feed.body.nextCursor, 2);
    const next = await http.call('GET', `/api/v1/activity${scope}&after=2&source=dot&limit=100`);
    assert.ok(
      next.body.items.every(
        (event: { revision: number; source: string }) =>
          event.revision > 2 && event.source === 'dot',
      ),
    );
    const receipt = await http.call(
      'GET',
      `/api/v1/receipts/${createProject.body.receipt.operationId}${scope}`,
    );
    assert.equal(receipt.body.event.id, createProject.body.event.id);
    assert.ok(
      (await http.call('GET', `/api/v1/tasks${scope}`)).body.items.some(
        (item: { id: string }) => item.id === t2,
      ),
    );
    assert.equal((await http.call('GET', `/api/v1/task-activities${scope}`)).body.items.length, 0);
  } finally {
    await http.close();
    await f.dispose();
  }
});

test('API rejeita fonte forjada, token revogado, versão ausente e âmbito incorreto', async () => {
  const f = await fixture();
  const a = await agent(f);
  const http = await withHttp(f, a.token);
  try {
    assert.equal(
      (
        await http.call('POST', '/api/v1/projects?scope=pessoal', {
          name: 'Falso',
          outcome: 'Teste',
          source: 'user',
        })
      ).status,
      400,
    );
    assert.equal((await http.call('GET', '/api/session')).status, 403);
    const p = (
      await http.call('POST', '/api/v1/projects?scope=pessoal', {
        name: 'Isolamento',
        outcome: 'Teste de âmbito.',
      })
    ).body.receipt.entityId as string;
    assert.equal(
      (await http.call('PATCH', `/api/v1/projects/${p}?scope=pessoal`, { name: 'Sem versão' }))
        .status,
      428,
    );
    assert.equal((await http.call('GET', `/api/v1/projects/${p}?scope=profissional`)).status, 404);
    assert.equal(
      (
        await http.call('POST', '/api/v1/tasks?scope=profissional', {
          dueDate: '2026-12-18',
          projectId: p,
          title: 'Vínculo indevido',
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await http.call('POST', '/api/onboarding/actions', {
          operationId: randomUUID(),
          scope: 'pessoal',
          expectedRevision: 0,
          action: 'start',
        })
      ).status,
      403,
    );
    await f.store.revokeDotCredential(a.metadata.id);
    assert.equal((await http.call('GET', '/api/v1/identity')).status, 401);
    assert.equal((await f.store.getState(f.store.owner.id, 'pessoal')).revision, 1);
  } finally {
    await http.close();
    await f.dispose();
  }
});

test('onboarding: GET somente leitura, defer/start/pause/resume, CAS e idempotência', async () => {
  const f = await fixture();
  const owner = f.store.owner.id;
  try {
    const initial = await f.store.getOnboarding(owner, 'pessoal');
    assert.equal(initial.id, null);
    assert.equal(initial.revision, 0);
    assert.deepEqual(await f.store.getOnboarding(owner, 'pessoal'), initial);
    const defer = {
      operationId: randomUUID(),
      scope: 'pessoal',
      expectedRevision: 0,
      action: 'defer',
    };
    const deferred = await f.store.actOnboarding(owner, defer);
    assert.equal(deferred.state.invitationDismissed, true);
    assert.equal((await f.store.actOnboarding(owner, defer)).replayed, true);
    const start = await f.store.actOnboarding(owner, {
      operationId: randomUUID(),
      scope: 'pessoal',
      expectedRevision: 1,
      action: 'start',
    });
    assert.equal(start.state.status, 'in_progress');
    const requests = ['pause', 'defer'].map((action) => ({
      operationId: randomUUID(),
      scope: 'pessoal',
      expectedRevision: start.state.revision,
      action,
    }));
    const race = await Promise.allSettled(
      requests.map((input) => f.store.actOnboarding(owner, input)),
    );
    assert.equal(race.filter((result) => result.status === 'fulfilled').length, 1);
    assert.ok(
      errorCode('VERSION_CONFLICT')(
        (race.find((result) => result.status === 'rejected') as PromiseRejectedResult).reason,
      ),
    );
    const paused = await f.store.getOnboarding(owner, 'pessoal');
    assert.equal(paused.status, 'paused');
    const resumed = await f.store.actOnboarding(owner, {
      operationId: randomUUID(),
      scope: 'pessoal',
      expectedRevision: paused.revision,
      action: 'resume',
    });
    assert.equal(resumed.state.id, start.state.id);
    assert.equal((await f.store.getOnboarding(owner, 'profissional')).id, null);
    await assert.rejects(f.store.getOnboarding(randomUUID(), 'pessoal'), errorCode('UNAUTHORIZED'));
    await assert.rejects(
      f.store.actOnboarding(owner, { ...defer, action: 'finish' }),
      errorCode('IDEMPOTENCY_CONFLICT'),
    );
    await f.restart();
    assert.deepEqual(await f.store.getOnboarding(owner, 'pessoal'), resumed.state);
    assert.equal((await f.store.getState(owner, 'pessoal')).revision, 0);
  } finally {
    await f.dispose();
  }
});

test('onboarding reconstrói resposta perdida e só conclui por fatos humanos válidos', async () => {
  const f = await fixture();
  const owner = f.store.owner.id;
  const a = await agent(f);
  try {
    const started = await f.store.actOnboarding(owner, {
      operationId: randomUUID(),
      scope: 'pessoal',
      expectedRevision: 0,
      action: 'start',
    });
    const run = started.state.id!;
    const finish = (revision: number, observedWorkspaceRevision: number) =>
      f.store.actOnboarding(owner, {
        operationId: randomUUID(),
        scope: 'pessoal',
        expectedRevision: revision,
        action: 'finish',
        observedWorkspaceRevision,
      });
    await assert.rejects(finish(1, 0), errorCode('ONBOARDING_INCOMPLETE'));
    await assert.rejects(
      f.store.execute(owner, command(project(), run), a.actor),
      errorCode('FORBIDDEN_ACTION'),
    );
    await assert.rejects(
      f.store.execute(owner, command(project('profissional'), run)),
      errorCode('NOT_FOUND'),
    );
    const p = await f.store.execute(owner, command(project(), run));
    const t = await f.store.execute(
      owner,
      command(
        {
          dueDate: '2026-12-18',
          type: 'task.create',
          scope: 'pessoal',
          projectId: p.receipt.entityId,
          title: 'Minha primeira ação',
        },
        run,
      ),
    );
    const dotProgress = await f.store.execute(
      owner,
      command({
        type: 'task.progress',
        scope: 'pessoal',
        taskId: t.receipt.entityId,
        expectedVersion: 1,
        kind: 'progress',
        note: 'Registro do operador.',
      }),
      a.actor,
    );
    assert.equal((await f.store.getOnboarding(owner, 'pessoal')).progressOperationId, null);
    await assert.rejects(
      finish(1, dotProgress.receipt.revision),
      errorCode('ONBOARDING_INCOMPLETE'),
    );
    await f.store.actOnboarding(owner, {
      operationId: randomUUID(),
      scope: 'pessoal',
      expectedRevision: 1,
      action: 'pause',
    });
    const progressRequest = command(
      {
        type: 'task.progress',
        scope: 'pessoal',
        taskId: t.receipt.entityId,
        expectedVersion: 2,
        kind: 'progress',
        note: 'Eu executei a primeira parte.',
      },
      run,
    );
    const progress = await f.store.execute(owner, progressRequest);
    const staged = await f.store.getOnboarding(owner, 'pessoal');
    assert.equal(
      staged.progressOperationId,
      progress.receipt.operationId,
      'Mesmo sem segundo POST visual, o recibo confirma a etapa.',
    );
    assert.equal(staged.status, 'paused');
    assert.equal((await f.store.execute(owner, progressRequest)).receipt.replayed, true);
    const resumed = await f.store.actOnboarding(owner, {
      operationId: randomUUID(),
      scope: 'pessoal',
      expectedRevision: staged.revision,
      action: 'resume',
    });
    await assert.rejects(
      finish(resumed.state.revision, progress.receipt.revision + 999),
      errorCode('ONBOARDING_INCOMPLETE'),
    );
    await assert.rejects(
      finish(resumed.state.revision, progress.receipt.revision - 1),
      errorCode('ONBOARDING_INCOMPLETE'),
    );
    const completed = await finish(resumed.state.revision, progress.receipt.revision);
    assert.equal(completed.state.status, 'completed');
    assert.ok(completed.state.completedAt);
    const again = await f.store.actOnboarding(owner, {
      operationId: randomUUID(),
      scope: 'pessoal',
      expectedRevision: completed.state.revision,
      action: 'resume',
    });
    assert.deepEqual(again.state, completed.state);
    await f.restart();
    assert.deepEqual(await f.store.getOnboarding(owner, 'pessoal'), completed.state);
  } finally {
    await f.dispose();
  }
});

test('correção/exclusão Dot invalida prova humana sem apagar os IDs do percurso', async () => {
  const f = await fixture();
  const owner = f.store.owner.id;
  const a = await agent(f);
  try {
    const run = (
      await f.store.actOnboarding(owner, {
        operationId: randomUUID(),
        scope: 'pessoal',
        expectedRevision: 0,
        action: 'start',
      })
    ).state.id!;
    const p = await f.store.execute(owner, command(project(), run));
    const t = await f.store.execute(
      owner,
      command(
        {
          dueDate: '2026-12-18',
          type: 'task.create',
          scope: 'pessoal',
          projectId: p.receipt.entityId,
          title: 'Ação humana',
        },
        run,
      ),
    );
    const progress = await f.store.execute(
      owner,
      command(
        {
          type: 'task.progress',
          scope: 'pessoal',
          taskId: t.receipt.entityId,
          expectedVersion: 1,
          kind: 'progress',
          note: 'Registro humano inicial.',
        },
        run,
      ),
    );
    await f.store.execute(
      owner,
      command({
        type: 'activity.update',
        scope: 'pessoal',
        activityId: progress.receipt.activityId!,
        expectedVersion: 1,
        note: 'Texto corrigido pelo operador.',
      }),
      a.actor,
    );
    assert.equal((await f.store.getState(owner, 'pessoal')).activities[0].source, 'dot');
    assert.equal((await f.store.getOnboarding(owner, 'pessoal')).progressOperationId, null);
    const restored = await f.store.execute(
      owner,
      command({
        type: 'activity.update',
        scope: 'pessoal',
        activityId: progress.receipt.activityId!,
        expectedVersion: 2,
        note: 'Correção confirmada pela pessoa.',
      }),
    );
    const restoredGuide = await f.store.getOnboarding(owner, 'pessoal');
    assert.equal(restoredGuide.progressOperationId, progress.receipt.operationId);
    assert.equal(restoredGuide.requiredWorkspaceRevision, restored.receipt.revision);
    await assert.rejects(
      f.store.actOnboarding(owner, {
        operationId: randomUUID(),
        scope: 'pessoal',
        expectedRevision: restoredGuide.revision,
        action: 'finish',
        observedWorkspaceRevision: progress.receipt.revision,
      }),
      errorCode('ONBOARDING_INCOMPLETE'),
    );
    await f.store.execute(
      owner,
      command({
        type: 'activity.delete',
        scope: 'pessoal',
        activityId: progress.receipt.activityId!,
        expectedVersion: 3,
      }),
      a.actor,
    );
    const task = (await f.store.getState(owner, 'pessoal')).tasks[0];
    await f.store.execute(
      owner,
      command({
        type: 'task.delete',
        scope: 'pessoal',
        taskId: task.id,
        expectedVersion: task.version,
      }),
      a.actor,
    );
    const state = await f.store.getOnboarding(owner, 'pessoal');
    assert.equal(state.projectId, p.receipt.entityId);
    assert.equal(state.taskId, t.receipt.entityId);
    assert.equal(state.progressOperationId, null);
    await assert.rejects(
      f.store.actOnboarding(owner, {
        operationId: randomUUID(),
        scope: 'pessoal',
        expectedRevision: state.revision,
        action: 'finish',
        observedWorkspaceRevision: 6,
      }),
      errorCode('ONBOARDING_INCOMPLETE'),
    );
  } finally {
    await f.dispose();
  }
});

test('HTTP humano mantém CSRF e recupera ações do percurso sem fonte declarada', async () => {
  const f = await fixture();
  const http = await withHttp(f);
  try {
    const session = await http.call('GET', '/api/session');
    const headers = {
      Cookie: session.headers.get('set-cookie')!.split(';')[0],
      Origin: 'http://127.0.0.1:8761',
      'X-CSRF-Token': session.body.csrfToken,
    };
    const input = {
      operationId: randomUUID(),
      scope: 'pessoal',
      expectedRevision: 0,
      action: 'start',
    };
    assert.equal(
      (
        await http.call('POST', '/api/onboarding/actions', input, {
          headers: { ...headers, 'X-CSRF-Token': '' },
        })
      ).status,
      403,
    );
    const response = await http.call('POST', '/api/onboarding/actions', input, { headers });
    assert.equal(response.status, 200);
    assert.equal(response.body.state.status, 'in_progress');
    const replay = await http.call('POST', '/api/onboarding/actions', input, { headers });
    assert.equal(replay.body.replayed, true);
    assert.equal(
      (await http.call('GET', '/api/onboarding?scope=pessoal', undefined, { headers })).body.id,
      response.body.state.id,
    );
    assert.equal(
      (
        await http.call(
          'POST',
          '/api/onboarding/actions',
          { ...input, operationId: randomUUID(), source: 'user' },
          { headers },
        )
      ).status,
      400,
    );
  } finally {
    await http.close();
    await f.dispose();
  }
});

test('Dot configura planejamento com versões, idempotência e origem de servidor', async () => {
  const f = await fixture();
  const access = await agent(f);
  const http = await withHttp(f, access.token);
  try {
    const created = await http.call('POST', '/api/v1/tasks?scope=pessoal', {
      title: 'Preparar uma entrega',
      priority: 'high',
      dueDate: '2026-12-17',
      estimateMinutes: 45,
    });
    assert.equal(created.status, 201);
    const id = created.body.receipt.entityId;
    const body = {
      priority: 'normal',
      dueDate: '2026-12-18',
      estimateMinutes: null,
      parentTaskId: null,
      dependencyIds: [],
    };
    const operationId = randomUUID();
    const changed = await http.call('PATCH', `/api/v1/tasks/${id}/planning?scope=pessoal`, body, {
      version: 1,
      operationId,
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.receipt.source, 'dot');
    assert.equal(
      (
        await http.call('PATCH', `/api/v1/tasks/${id}/planning?scope=pessoal`, body, {
          version: 1,
          operationId,
        })
      ).body.receipt.replayed,
      true,
    );
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/tasks/${id}/planning?scope=pessoal`,
          { ...body, source: 'user' },
          { version: 2 },
        )
      ).status,
      400,
    );
    assert.equal(
      (await http.call('PATCH', `/api/v1/tasks/${id}/planning?scope=pessoal`, body, { version: 1 }))
        .status,
      409,
    );
    assert.equal(
      (
        await http.call('PATCH', `/api/v1/tasks/${id}/planning?scope=profissional`, body, {
          version: 2,
        })
      ).status,
      404,
    );
    assert.equal(
      (await http.call('GET', `/api/v1/tasks/${id}?scope=pessoal`)).body.estimateMinutes,
      null,
    );
    assert.equal(
      (await http.call('GET', '/api/v1/tasks?scope=pessoal&query=ENTREGA&priority=normal')).body
        .items.length,
      1,
    );
    assert.equal(
      (await http.call('GET', '/api/v1/tasks?scope=pessoal&priority=high')).body.items.length,
      0,
    );
    assert.equal(
      (await http.call('GET', '/api/v1/tasks?scope=pessoal&priority=invalid')).status,
      400,
    );
    await f.store.revokeDotCredential(access.metadata.id);
    assert.equal(
      (await http.call('PATCH', `/api/v1/tasks/${id}/planning?scope=pessoal`, body, { version: 2 }))
        .status,
      401,
    );
  } finally {
    await http.close();
    await f.dispose();
  }
});

test('Dot gerencia acompanhamentos, aceita tarefa sem prazo e preserva autoria, versão e idempotência', async () => {
  const f = await fixture();
  const a = await agent(f);
  const http = await withHttp(f, a.token);
  try {
    // TAR-01: o prazo é opcional; data inexistente continua recusada.
    assert.equal(
      (await http.call('POST', '/api/v1/tasks?scope=pessoal', { title: 'Sem prazo', dueDate: '2026-02-31' })).status,
      400,
    );
    assert.equal(
      (await http.call('POST', '/api/v1/tasks?scope=pessoal', { title: 'Sem prazo' })).status,
      201,
    );
    const body = {
      title: 'Espera fictícia',
      projectId: null,
      intervalDays: 7,
      nextCheckDate: '2099-12-01',
      externalDueDate: null,
    };
    const op = randomUUID();
    const created = await http.call('POST', '/api/v1/followups?scope=pessoal', body, {
      operationId: op,
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.receipt.source, 'dot');
    const id = created.body.receipt.entityId;
    assert.equal(
      (await http.call('POST', '/api/v1/followups?scope=pessoal', body, { operationId: op })).body
        .receipt.replayed,
      true,
    );
    assert.equal((await http.call('GET', '/api/v1/followups?scope=pessoal')).body.items.length, 1);
    assert.equal(
      (await http.call('GET', `/api/v1/followups/${id}?scope=profissional`)).status,
      404,
    );
    assert.equal(
      (await http.call('GET', `/api/v1/followups/${id}?scope=pessoal`)).headers.get('etag'),
      '"1"',
    );
    const patch = { ...body, intervalDays: 15, status: 'paused' };
    assert.equal(
      (await http.call('PATCH', `/api/v1/followups/${id}?scope=pessoal`, patch)).status,
      428,
    );
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/followups/${id}?scope=pessoal`,
          { ...patch, source: 'user' },
          { version: 1 },
        )
      ).status,
      400,
    );
    assert.equal(
      (await http.call('PATCH', `/api/v1/followups/${id}?scope=pessoal`, patch, { version: 1 }))
        .status,
      200,
    );
    assert.equal(
      (await http.call('PATCH', `/api/v1/followups/${id}?scope=pessoal`, patch, { version: 1 }))
        .status,
      409,
    );
    assert.equal(
      (
        await http.call('DELETE', `/api/v1/followups/${id}?scope=pessoal`, undefined, {
          version: 2,
        })
      ).status,
      200,
    );
    assert.equal((await http.call('GET', '/api/v1/followups?scope=pessoal')).body.items.length, 0);
    await f.store.revokeDotCredential(a.metadata.id);
    assert.equal((await http.call('GET', '/api/v1/followups?scope=pessoal')).status, 401);
  } finally {
    await http.close();
    await f.dispose();
  }
});
test('Dot opera etapas e marcos com vínculo, versão e evidência', async () => {
  const f = await fixture();
  const a = await agent(f);
  const http = await withHttp(f, a.token);
  try {
    const scope = '?scope=pessoal';
    const p = (
      await http.call('POST', '/api/v1/projects' + scope, {
        name: 'Etapas fictícias',
        outcome: 'Entrega verificável',
      })
    ).body.receipt.entityId;
    const created = await http.call('POST', '/api/v1/project-stages' + scope, {
      projectId: p,
      name: 'Preparação',
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.receipt.source, 'dot');
    const id = created.body.receipt.entityId;
    assert.equal((await http.call('GET', '/api/v1/project-stages' + scope)).body.items.length, 1);
    assert.equal(
      (await http.call('GET', `/api/v1/project-stages/${id}${scope}`)).headers.get('etag'),
      '"1"',
    );
    assert.equal(
      (await http.call('GET', `/api/v1/project-stages/${id}?scope=profissional`)).status,
      404,
    );
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/project-stages/${id}${scope}`,
          { name: 'Pesquisa' },
          { version: 1 },
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await http.call(
          'POST',
          `/api/v1/project-stages/${id}/reorder${scope}`,
          { position: 0 },
          { version: 2 },
        )
      ).status,
      200,
    );
    const task = (
      await http.call('POST', '/api/v1/tasks' + scope, {
        projectId: p,
        title: 'Ler fonte',
        dueDate: '2026-12-18',
      })
    ).body.receipt.entityId;
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/tasks/${task}/stage${scope}`,
          { stageId: id },
          { version: 1 },
        )
      ).status,
      200,
    );
    const stage = (await http.call('GET', `/api/v1/project-stages/${id}${scope}`)).body;
    assert.equal(
      (
        await http.call(
          'DELETE',
          `/api/v1/project-stages/${id}${scope}`,
          { destinationStageId: null },
          { version: stage.version },
        )
      ).status,
      200,
    );
    assert.equal((await http.call('GET', `/api/v1/tasks/${task}${scope}`)).body.stageId, null);
    const m = await http.call('POST', '/api/v1/project-milestones' + scope, {
      projectId: p,
      title: 'Revisão',
      criteria: 'Duas fontes',
      dueDate: null,
    });
    assert.equal(m.status, 201);
    const mid = m.body.receipt.entityId;
    assert.equal(
      (await http.call('GET', '/api/v1/project-milestones' + scope)).body.items.length,
      1,
    );
    assert.equal(
      (await http.call('GET', `/api/v1/project-milestones/${mid}${scope}`)).headers.get('etag'),
      '"1"',
    );
    const patch = {
      title: 'Revisão',
      criteria: 'Duas fontes',
      dueDate: '2026-12-18',
      evidence: 'Revisão documentada.',
      status: 'achieved',
    };
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/project-milestones/${mid}${scope}`,
          { ...patch, evidence: '' },
          { version: 1 },
        )
      ).status,
      400,
    );
    assert.equal(
      (await http.call('PATCH', `/api/v1/project-milestones/${mid}${scope}`, patch, { version: 1 }))
        .status,
      200,
    );
    assert.equal(
      (
        await http.call('DELETE', `/api/v1/project-milestones/${mid}${scope}`, undefined, {
          version: 2,
        })
      ).status,
      200,
    );
    await f.store.revokeDotCredential(a.metadata.id);
    assert.equal((await http.call('GET', '/api/v1/project-stages' + scope)).status, 401);
  } finally {
    await http.close();
    await f.dispose();
  }
});
test('Dot: fechamento de Projetos/Tarefas com revisão, arquivo, molde, checklist, vistas e lote protegido', async () => {
  const f = await fixture();
  const access = await agent(f);
  const http = await withHttp(f, access.token);
  const scope = '?scope=pessoal';
  const state = () => f.store.getState(f.store.owner.id, 'pessoal');
  const get = async (path: string) => {
    const r = await http.call('GET', `/api/v1/${path}${scope}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  const mutate = async (
    method: string,
    path: string,
    body: unknown,
    expected?: number,
    operationId?: string,
  ) => {
    const r = await http.call(method, `/api/v1/${path}${scope}`, body, {
      version: expected,
      operationId,
    });
    assert.ok(r.status === 200 || r.status === 201, `${method} ${path}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.receipt.source, 'dot');
    assert.equal(r.body.receipt.actorId, 'agent:dot');
    return r.body as CommandResult;
  };
  const pv = async (id: string) => (await get(`projects/${id}`)).version as number;
  const tv = async (id: string) => (await get(`tasks/${id}`)).version as number;
  try {
    const p = (
      await mutate('POST', 'projects', {
        name: 'Entrega de teste',
        outcome: 'Resultado documentado',
      })
    ).receipt.entityId;
    const q = (
      await mutate('POST', 'projects', {
        name: 'Estrutura de referência',
        outcome: 'Molde verificável',
      })
    ).receipt.entityId;
    const configure = {
      criteria: 'Revisão registrada',
      description: 'Ensaio com dados fictícios',
      lifecycle: 'active',
      targetPrecision: 'month',
      targetValue: '2026-12',
    };
    await mutate('PATCH', `projects/${p}/details`, configure, await pv(p));
    const stage = (await mutate('POST', 'project-stages', { projectId: q, name: 'Preparar' }))
      .receipt.entityId;
    const milestone = (
      await mutate('POST', 'project-milestones', {
        projectId: q,
        title: 'Entrega validada',
        criteria: 'Recibo',
        dueDate: '2026-12-10',
      })
    ).receipt.entityId;
    const preview = await get(`projects/${q}/structure`);
    const structure = {
      sourceProjectId: q,
      reviewRevision: preview.revision,
      stageIds: [stage],
      milestoneIds: [milestone],
    };
    const applyKey = randomUUID(),
      applyVersion = await pv(p);
    await mutate('POST', `projects/${p}/structure`, structure, applyVersion, applyKey);
    const replay = await mutate(
      'POST',
      `projects/${p}/structure`,
      structure,
      applyVersion,
      applyKey,
    );
    assert.equal(replay.receipt.replayed, true);
    assert.equal((await state()).milestones.filter((m) => m.projectId === p).length, 1);
    const t = (
      await mutate('POST', 'tasks', {
        projectId: p,
        title: 'Preparar documento',
        dueDate: '2026-12-18',
        estimateMinutes: 30,
      })
    ).receipt.entityId;
    let review = await get(`projects/${p}/review`);
    const stale = review.revision;
    await mutate('PATCH', `tasks/${t}`, { title: 'Preparar documento revisado' }, await tv(t));
    const completion = {
      reviewRevision: stale,
      criteriaChecked: true,
      evidence: 'Registro de revisão explícita',
      acknowledgePending: true,
    };
    assert.equal(
      (
        await http.call('POST', `/api/v1/projects/${p}/complete${scope}`, completion, {
          version: await pv(p),
        })
      ).status,
      409,
    );
    review = await get(`projects/${p}/review`);
    completion.reviewRevision = review.revision;
    await mutate('POST', `projects/${p}/complete`, completion, await pv(p));
    assert.equal((await state()).tasks.find((x) => x.id === t)!.status, 'open');
    assert.equal((await state()).activities.length, 0);
    review = await get(`projects/${p}/review`);
    await mutate('POST', `projects/${p}/archive`, { reviewRevision: review.revision }, await pv(p));
    assert.equal(
      (
        await http.call(
          'POST',
          `/api/v1/tasks/${t}/complete${scope}`,
          { note: '' },
          { version: await tv(t) },
        )
      ).status,
      409,
    );
    await mutate('POST', `projects/${p}/restore`, {}, await pv(p));
    await mutate('POST', `projects/${p}/reopen`, {}, await pv(p));
    const relation = (
      await mutate(
        'POST',
        `projects/${p}/relations`,
        { toProjectId: q, relationType: 'depends_on' },
        await pv(p),
      )
    ).receipt.entityId;
    await get(`projects/${p}/relations`);
    await get('project-relations');
    await get(`project-relations/${relation}`);
    assert.equal(
      (
        await http.call(
          'POST',
          `/api/v1/projects/${q}/relations${scope}`,
          { toProjectId: p, relationType: 'depends_on' },
          { version: await pv(q) },
        )
      ).status,
      409,
    );
    await mutate('DELETE', `project-relations/${relation}`, {}, 1);
    for (const status of ['inbox', 'waiting', 'cancelled', 'open'])
      await mutate(
        'PATCH',
        `tasks/${t}/state`,
        { status, waitingReason: status === 'waiting' ? 'Aguardando documento' : '' },
        await tv(t),
      );
    const details = {
      dueKind: 'external',
      dueSource: 'Edital de teste',
      dueTime: '18:00',
      plannedDate: '2026-12-10',
      plannedTime: '10:00',
      planningFlexible: false,
      restDayException: '',
    };
    await mutate('PATCH', `tasks/${t}/details`, details, await tv(t));
    await mutate('POST', `tasks/${t}/checklist`, { text: 'Conferir referências' }, await tv(t));
    const checklist = await get(`tasks/${t}/checklist`);
    const item = checklist.items[0].id;
    await get(`tasks/${t}/checklist/${item}`);
    await mutate(
      'PATCH',
      `tasks/${t}/checklist/${item}`,
      { text: 'Conferir duas referências', done: false },
      await tv(t),
    );
    const convertKey = randomUUID(),
      convertVersion = await tv(t);
    await mutate(
      'POST',
      `tasks/${t}/checklist/${item}/convert`,
      { dueDate: '2026-12-11' },
      convertVersion,
      convertKey,
    );
    assert.equal(
      (
        await mutate(
          'POST',
          `tasks/${t}/checklist/${item}/convert`,
          { dueDate: '2026-12-11' },
          convertVersion,
          convertKey,
        )
      ).receipt.replayed,
      true,
    );
    assert.equal((await state()).tasks.filter((x) => x.parentTaskId === t).length, 1);
    await mutate('POST', `tasks/${t}/checklist`, { text: 'Remover este item' }, await tv(t));
    const disposable = (await get(`tasks/${t}/checklist`)).items.find(
      (x: any) => x.text === 'Remover este item',
    );
    await mutate('DELETE', `tasks/${t}/checklist/${disposable.id}`, {}, await tv(t));
    const child = (await state()).tasks.find((x) => x.parentTaskId === t)!;
    await mutate(
      'POST',
      `tasks/${child.id}/complete`,
      { note: 'Referências verificadas' },
      await tv(child.id),
    );
    await mutate('POST', `tasks/${t}/archive`, {}, await tv(t));
    await mutate('POST', `tasks/${t}/restore`, {}, await tv(t));
    const saved = {
      name: 'Prioridades',
      view: 'kanban',
      filters: {
        collection: 'all',
        status: 'all',
        projectId: p,
        priority: 'all',
        query: '',
        records: 'active',
      },
    };
    const view = (await mutate('POST', 'task-views', saved)).receipt.entityId;
    await get('task-views');
    await get(`task-views/${view}`);
    await mutate('PATCH', `task-views/${view}`, { ...saved, name: 'Execução', view: 'list' }, 1);
    await mutate('DELETE', `task-views/${view}`, {}, 2);
    const batch = (
      await mutate('POST', 'task-batches', {
        items: [{ taskId: t, expectedVersion: await tv(t) }],
        patch: { priority: 'high' },
      })
    ).receipt.entityId;
    await get('task-batches');
    await get(`task-batches/${batch}`);
    await mutate('POST', `task-batches/${batch}/undo`, {}, 1);
    assert.equal((await get(`tasks/${t}`)).priority, 'none');
    const protectedBatch = (
      await mutate('POST', 'task-batches', {
        items: [{ taskId: t, expectedVersion: await tv(t) }],
        patch: { priority: 'urgent' },
      })
    ).receipt.entityId;
    await mutate('PATCH', `tasks/${t}`, { title: 'Alteração posterior preservada' }, await tv(t));
    assert.equal(
      (
        await http.call(
          'POST',
          `/api/v1/task-batches/${protectedBatch}/undo${scope}`,
          {},
          { version: 1 },
        )
      ).status,
      200,
      'TAR-09: o desfazer reverte só os campos do lote e preserva edição independente posterior',
    );
    assert.equal((await get(`tasks/${t}`)).priority, 'none');
    assert.equal((await get(`tasks/${t}`)).title, 'Alteração posterior preservada');
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/tasks/${t}/state?scope=profissional`,
          { status: 'open', waitingReason: '' },
          { version: await tv(t) },
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await http.call(
          'PATCH',
          `/api/v1/tasks/${t}/details${scope}`,
          { ...details, source: 'user' },
          { version: await tv(t) },
        )
      ).status,
      400,
    );
    const events = await f.store.getEvents(f.store.owner.id, 'pessoal', 0, 100, 'dot');
    assert.ok(events.items.some((e) => e.type === 'project.completed'));
    assert.ok(events.items.some((e) => e.type === 'checklist.converted'));
    assert.ok(events.items.every((e) => e.source === 'dot' && e.actorId === 'agent:dot'));
  } finally {
    await http.close();
    await f.dispose();
  }
});

test('OpenAPI local: 320 operações particionadas; as 79 do núcleo têm sucesso HTTP nesta suíte', async () => {
  const document = JSON.parse(
    await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'),
  ) as any;
  assert.equal(document.openapi, '3.1.0');
  const operationIds = new Set<string>();
  let count = 0;
  for (const [path, methods] of Object.entries(document.paths) as Array<
    [string, Record<string, any>]
  >) {
    for (const [method, operation] of Object.entries(methods)) {
      count += 1;
      // Autenticação hospedada (F4) só existe no modo hospedado; todo o resto é local.
      assert.equal(
        operation['x-implementation-status'],
        path.startsWith('/api/auth/') ? 'implemented-hosted' : 'implemented-local',
        `${method.toUpperCase()} ${path}`,
      );
      assert.equal(operationIds.has(operation.operationId), false);
      operationIds.add(operation.operationId);
    }
  }
  assert.equal(count, 322);
  assertHttpCoverage('core', successfulCalls, document);
  function visit(value: unknown) {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (key === '$ref') {
        assert.equal(typeof child, 'string');
        const parts = (child as string).slice(2).split('/');
        assert.ok(
          parts.reduce((current: any, part) => current?.[part], document),
          `Referência ausente: ${String(child)}`,
        );
      } else visit(child);
    }
  }
  visit(document);
});
