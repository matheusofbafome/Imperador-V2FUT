import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command, CommandResult, LocalSession, Scope } from '@imperador/contracts';
import { DomainError, parseCommandRequest } from '@imperador/domain';
import { createApp } from '../apps/api/src/app';
import { createStore, type Store } from '../apps/api/src/store';

const request = (command: Command) => ({ operationId: randomUUID(), command });
const projectCommand = (scope: Scope = 'pessoal'): Command => ({
  type: 'project.create',
  scope,
  name: 'Pesquisa de materiais',
  outcome: 'Reunir e revisar três fontes para o primeiro estudo.',
});
const isError = (code: string) => (error: unknown) =>
  error instanceof DomainError && error.code === code;

async function fixture() {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-v1-test-'));
  let store = await createStore({ dataDir: directory });
  return {
    directory,
    get store() {
      return store;
    },
    async restart() {
      await store.close();
      store = await createStore({ dataDir: directory });
      return store;
    },
    async dispose() {
      await store.close();
      assert.equal(
        dirname(resolve(directory)),
        root,
        'Somente o diretório temporário deste teste pode ser removido.',
      );
      assert.ok(basename(directory).startsWith('imperador-v1-test-'));
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

async function createTask(store: Store, scope: Scope = 'pessoal') {
  const project = await store.execute(store.owner.id, request(projectCommand(scope)));
  const task = await store.execute(
    store.owner.id,
    request({
      dueDate: '2026-12-18',
      type: 'task.create',
      scope,
      projectId: project.receipt.entityId,
      title: 'Comparar as duas primeiras referências',
    }),
  );
  return { project, task };
}

async function listen(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
async function closeServer(server: Server) {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

test('validação pura: campos, limites, versões e intenção humana', () => {
  const valid = request(projectCommand());
  const reordered = {
    command: {
      outcome: '  Resultado observável  ',
      name: '  Primeiro projeto ',
      scope: 'pessoal',
      type: 'project.create',
    },
    operationId: valid.operationId.toUpperCase(),
  };
  assert.deepEqual(parseCommandRequest(reordered), {
    operationId: valid.operationId,
    command: {
      type: 'project.create',
      scope: 'pessoal',
      name: 'Primeiro projeto',
      outcome: 'Resultado observável',
    },
  });
  const invalid: unknown[] = [
    null,
    [],
    {},
    { ...valid, ownerId: randomUUID() },
    { ...valid, operationId: 'inválido' },
    request({ ...projectCommand(), name: ' ' } as Command),
    request({ ...projectCommand(), name: 'a'.repeat(121) } as Command),
    request({ ...projectCommand(), outcome: 'a'.repeat(2001) } as Command),
    request({ ...projectCommand(), scope: 'outro' } as unknown as Command),
    request({ ...projectCommand(), name: 'nome\u0000' } as Command),
    request({
      dueDate: '2026-12-18',
      type: 'task.create',
      scope: 'pessoal',
      projectId: randomUUID(),
      title: 'a'.repeat(181),
    }),
    request({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: randomUUID(),
      expectedVersion: 0,
      kind: 'progress',
      note: 'Registro real.',
    }),
    request({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: randomUUID(),
      expectedVersion: 1,
      kind: 'progress',
      note: ' ',
    }),
  ];
  for (const value of invalid)
    assert.throws(() => parseCommandRequest(value), isError('VALIDATION_ERROR'));
  assert.equal(
    parseCommandRequest(
      request({
        type: 'task.progress',
        scope: 'pessoal',
        taskId: randomUUID(),
        expectedVersion: 1,
        kind: 'complete',
        note: '',
      }),
    ).command.type,
    'task.progress',
  );
});

test('ciclo real vazio → projeto → tarefa → progresso → conclusão preserva identidades', async () => {
  const f = await fixture();
  try {
    const owner = f.store.owner.id;
    assert.deepEqual(await f.store.getState(owner, 'pessoal'), {
      references: [], referenceLinks: [], subjects: [], subjectProjects: [], studyPrograms: [],
      relations: [], completions: [], checklist: [], savedViews: [], batches: [], recurrences: [],
      revision: 0,
      stages: [],
      milestones: [],
      followups: [],
      projects: [],
      tasks: [],
      activities: [],
    });
    const { project, task } = await createTask(f.store);
    assert.equal(project.receipt.entityId, project.event.projectId);
    assert.equal(task.event.projectId, project.receipt.entityId);
    const progress = await f.store.execute(
      owner,
      request({
        type: 'task.progress',
        scope: 'pessoal',
        taskId: task.receipt.entityId,
        expectedVersion: 1,
        kind: 'progress',
        note: 'A primeira referência foi lida; falta comparar a segunda.',
      }),
    );
    assert.equal(progress.event.type, 'task.progress_recorded');
    assert.equal(progress.receipt.entityId, task.receipt.entityId);
    let state = await f.store.getState(owner, 'pessoal');
    assert.equal(state.tasks[0].status, 'in_progress');
    assert.equal(state.tasks[0].version, 2);
    assert.equal(state.activities.length, 1);
    const complete = request({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: task.receipt.entityId,
      expectedVersion: 2,
      kind: 'complete',
      note: '',
    });
    const done = await f.store.execute(owner, complete);
    assert.equal(done.event.type, 'task.completed');
    state = await f.store.getState(owner, 'pessoal');
    assert.equal(state.revision, 4);
    assert.equal(state.tasks[0].status, 'completed');
    assert.equal(state.tasks[0].version, 3);
    assert.equal(state.projects[0].version, 1);
    assert.equal(state.activities.length, 2);
    assert.notEqual(state.activities[1].id, task.receipt.entityId);
    await assert.rejects(
      f.store.execute(owner, request({ ...complete.command, expectedVersion: 3 } as Command)),
      isError('TASK_COMPLETED'),
    );
    assert.deepEqual(await f.store.getState(owner, 'pessoal'), state);
  } finally {
    await f.dispose();
  }
});

test('persistência em disco: dono, IDs, estados e recibo sobrevivem ao reinício', async () => {
  const f = await fixture();
  try {
    const originalOwner = { ...f.store.owner };
    const input = request(projectCommand());
    const saved = await f.store.execute(originalOwner.id, input);
    const before = await f.store.getState(originalOwner.id, 'pessoal');
    await f.restart();
    assert.deepEqual(f.store.owner, originalOwner);
    assert.deepEqual(await f.store.getState(originalOwner.id, 'pessoal'), before);
    const recovered = await f.store.getReceipt(originalOwner.id, 'pessoal', input.operationId);
    assert.deepEqual(recovered, { ...saved, receipt: { ...saved.receipt, replayed: true } });
    assert.equal((await f.store.execute(originalOwner.id, input)).receipt.replayed, true);
    assert.equal((await f.store.getState(originalOwner.id, 'pessoal')).projects.length, 1);
  } finally {
    await f.dispose();
  }
});

test('idempotência simultânea e colisão de operação não duplicam nem alteram o registro', async () => {
  const f = await fixture();
  try {
    const input = request(projectCommand());
    const results = await Promise.all([
      f.store.execute(f.store.owner.id, input),
      f.store.execute(f.store.owner.id, input),
      f.store.execute(f.store.owner.id, input),
    ]);
    assert.equal(new Set(results.map((result) => result.event.id)).size, 1);
    assert.equal(results.filter((result) => !result.receipt.replayed).length, 1);
    await assert.rejects(
      f.store.execute(f.store.owner.id, {
        ...input,
        command: { ...input.command, name: 'Outro projeto' },
      }),
      isError('IDEMPOTENCY_CONFLICT'),
    );
    await assert.rejects(
      f.store.execute(f.store.owner.id, {
        ...input,
        command: { ...input.command, scope: 'profissional' },
      }),
      isError('IDEMPOTENCY_CONFLICT'),
    );
    const state = await f.store.getState(f.store.owner.id, 'pessoal');
    assert.equal(state.revision, 1);
    assert.equal(state.projects.length, 1);
    assert.equal((await f.store.getState(f.store.owner.id, 'profissional')).revision, 0);
  } finally {
    await f.dispose();
  }
});

test('duas abas com a mesma versão: exatamente um progresso é confirmado', async () => {
  const f = await fixture();
  try {
    const { task } = await createTask(f.store);
    const inputs = ['Primeiro registro', 'Registro concorrente'].map((note) =>
      request({
        type: 'task.progress',
        scope: 'pessoal',
        taskId: task.receipt.entityId,
        expectedVersion: 1,
        kind: 'progress',
        note,
      }),
    );
    const results = await Promise.allSettled(
      inputs.map((input) => f.store.execute(f.store.owner.id, input)),
    );
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    const failure = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    assert.ok(isError('VERSION_CONFLICT')(failure.reason));
    const state = await f.store.getState(f.store.owner.id, 'pessoal');
    assert.equal(state.tasks[0].version, 2);
    assert.equal(state.activities.length, 1);
    assert.equal(state.revision, 3);
    const rejectedIndex = results.findIndex((result) => result.status === 'rejected');
    assert.equal(
      await f.store.getReceipt(f.store.owner.id, 'pessoal', inputs[rejectedIndex].operationId),
      null,
    );
  } finally {
    await f.dispose();
  }
});

test('dono e âmbito: leitura, vínculo, progresso e recibos permanecem separados', async () => {
  const f = await fixture();
  try {
    const { task, project } = await createTask(f.store);
    const owner = f.store.owner.id;
    const stranger = randomUUID();
    await assert.rejects(f.store.getState(stranger, 'pessoal'), isError('UNAUTHORIZED'));
    await assert.rejects(
      f.store.execute(stranger, request(projectCommand())),
      isError('UNAUTHORIZED'),
    );
    await assert.rejects(
      f.store.getReceipt(stranger, 'pessoal', project.receipt.operationId),
      isError('UNAUTHORIZED'),
    );
    await assert.rejects(
      f.store.execute(
        owner,
        request({
          dueDate: '2026-12-18',
          type: 'task.create',
          scope: 'profissional',
          projectId: project.receipt.entityId,
          title: 'Vínculo indevido',
        }),
      ),
      isError('NOT_FOUND'),
    );
    await assert.rejects(
      f.store.execute(
        owner,
        request({
          type: 'task.progress',
          scope: 'profissional',
          taskId: task.receipt.entityId,
          expectedVersion: 1,
          kind: 'complete',
          note: '',
        }),
      ),
      isError('NOT_FOUND'),
    );
    assert.equal(
      await f.store.getReceipt(owner, 'profissional', project.receipt.operationId),
      null,
    );
    const work = await f.store.execute(owner, request(projectCommand('profissional')));
    assert.equal(work.receipt.revision, 1);
    assert.equal((await f.store.getState(owner, 'pessoal')).revision, 2);
    assert.equal((await f.store.getState(owner, 'profissional')).projects.length, 1);
  } finally {
    await f.dispose();
  }
});

test('PostgreSQL impede vínculos cruzados e rollback inclui entidade, atividade, evento e recibo', async () => {
  const f = await fixture();
  try {
    const { task, project } = await createTask(f.store);
    const owner = f.store.owner.id;
    const before = await f.store.getState(owner, 'pessoal');
    await f.store.close();
    const pg = await PGlite.create(join(f.directory, 'postgres'));
    try {
      await assert.rejects(
        pg.query(
          "INSERT INTO tasks (id, owner_id, scope, project_id, title, created_at, updated_at, due_date) VALUES ($1, $2, $3, $4, $5, now(), now(), '2026-12-18')",
          [randomUUID(), owner, 'profissional', project.receipt.entityId, 'Referência cruzada'],
        ),
        (error: unknown) => (error as { code?: string }).code === '23503',
      );
      await pg.exec(`CREATE FUNCTION test_fail_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Injected failure after entity write'; END; $$;
        CREATE TRIGGER test_receipt_failure BEFORE INSERT ON command_receipts FOR EACH ROW EXECUTE FUNCTION test_fail_receipt();`);
    } finally {
      await pg.close();
    }
    await f.restart();
    const failed = request({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: task.receipt.entityId,
      expectedVersion: 1,
      kind: 'progress',
      note: 'Este registro deve sofrer rollback.',
    });
    await assert.rejects(f.store.execute(owner, failed), /Injected failure/);
    assert.deepEqual(await f.store.getState(owner, 'pessoal'), before);
    assert.equal(await f.store.getReceipt(owner, 'pessoal', failed.operationId), null);
    await f.store.close();
    const inspect = await PGlite.create(join(f.directory, 'postgres'));
    try {
      const counts = await inspect.query<{ receipts: number; events: number }>(
        'SELECT (SELECT count(*)::integer FROM command_receipts) AS receipts, (SELECT count(*)::integer FROM domain_events) AS events',
      );
      assert.deepEqual(counts.rows[0], { receipts: 2, events: 2 });
    } finally {
      await inspect.close();
    }
  } finally {
    await f.dispose();
  }
});

test('o diretório de dados recusa abertura simultânea e libera após close', async () => {
  const f = await fixture();
  try {
    await assert.rejects(createStore({ dataDir: f.directory }), /já estão abertos/);
    assert.equal((await f.store.getState(f.store.owner.id, 'pessoal')).revision, 0);
    await f.restart();
    assert.equal((await f.store.getState(f.store.owner.id, 'pessoal')).revision, 0);
  } finally {
    await f.dispose();
  }
});

test('HTTP local: sessão, CSRF, salvamento real e recuperação do recibo', async () => {
  const f = await fixture();
  const webOrigin = 'http://127.0.0.1:8761';
  const server = createApp({ store: f.store, webOrigin });
  const base = await listen(server);
  try {
    assert.equal((await fetch(`${base}/api/state?scope=pessoal`)).status, 401);
    const sessionResponse = await fetch(`${base}/api/session`);
    const session = (await sessionResponse.json()) as LocalSession;
    assert.equal(session.mode, 'local');
    assert.equal(session.owner.id, f.store.owner.id);
    const setCookie = sessionResponse.headers.get('set-cookie')!;
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    const cookie = setCookie.split(';')[0];
    const headers = {
      Cookie: cookie,
      Origin: webOrigin,
      'Content-Type': 'application/json',
      'X-CSRF-Token': session.csrfToken,
    };
    const sameSession = await fetch(`${base}/api/session`, { headers: { Cookie: cookie } });
    assert.equal(((await sameSession.json()) as LocalSession).csrfToken, session.csrfToken);
    const input = request(projectCommand());
    const post = (body: unknown, override: Record<string, string> = {}) =>
      fetch(`${base}/api/commands`, {
        method: 'POST',
        headers: { ...headers, ...override },
        body: JSON.stringify(body),
      });
    assert.equal((await post(input, { 'X-CSRF-Token': '' })).status, 403);
    assert.equal((await post(input, { Origin: 'https://example.invalid' })).status, 403);
    assert.equal((await post(input, { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await post({ ...input, ownerId: randomUUID() })).status, 400);
    const savedResponse = await post(input);
    assert.equal(savedResponse.status, 201);
    const saved = (await savedResponse.json()) as CommandResult;
    assert.equal(saved.receipt.replayed, false);
    const replay = await post(input);
    assert.equal(replay.status, 200);
    assert.equal(((await replay.json()) as CommandResult).receipt.replayed, true);
    const recovered = await fetch(`${base}/api/receipts/${input.operationId}?scope=pessoal`, {
      headers: { Cookie: cookie },
    });
    assert.equal(recovered.status, 200);
    assert.equal(((await recovered.json()) as CommandResult).event.id, saved.event.id);
    assert.equal(
      (
        await fetch(`${base}/api/receipts/${input.operationId}?scope=profissional`, {
          headers: { Cookie: cookie },
        })
      ).status,
      404,
    );
    assert.equal((await f.store.getState(f.store.owner.id, 'pessoal')).projects.length, 1);
  } finally {
    await closeServer(server);
    await f.dispose();
  }
});

test('HTTP bloqueia Host estranho, JSON inválido e corpo excessivo sem gravar', async () => {
  const f = await fixture();
  const server = createApp({ store: f.store });
  const base = await listen(server);
  try {
    const badHostStatus = await new Promise<number>((resolve) => {
      const req = httpRequest(
        `${base}/api/session`,
        { headers: { Host: 'attacker.invalid' } },
        (response) => {
          response.resume();
          resolve(response.statusCode!);
        },
      );
      req.end();
    });
    assert.equal(badHostStatus, 403);
    const response = await fetch(`${base}/api/session`);
    const session = (await response.json()) as LocalSession;
    const headers = {
      Cookie: response.headers.get('set-cookie')!.split(';')[0],
      Origin: 'http://127.0.0.1:8761',
      'Content-Type': 'application/json',
      'X-CSRF-Token': session.csrfToken,
    };
    assert.equal(
      (await fetch(`${base}/api/commands`, { method: 'POST', headers, body: '{invalid' })).status,
      400,
    );
    assert.equal(
      (await fetch(`${base}/api/commands`, { method: 'POST', headers, body: 'a'.repeat(524_289) }))
        .status,
      413,
    );
    const noOrigin = { ...headers } as Record<string, string>;
    delete noOrigin.Origin;
    assert.equal(
      (
        await fetch(`${base}/api/commands`, {
          method: 'POST',
          headers: noOrigin,
          body: JSON.stringify(request(projectCommand())),
        })
      ).status,
      403,
    );
    assert.equal((await f.store.getState(f.store.owner.id, 'pessoal')).revision, 0);
  } finally {
    await closeServer(server);
    await f.dispose();
  }
});
