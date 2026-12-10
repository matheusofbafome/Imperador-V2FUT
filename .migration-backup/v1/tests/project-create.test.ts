import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test, { after, before } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { ProjectCreateDetails } from '@imperador/contracts';
import { DomainError, parseCommandRequest, parseProjectCreateDetails } from '@imperador/domain';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';

const valid: ProjectCreateDetails = {
  criteria: 'Entrega revisada com evidência.',
  description: 'Projeto fictício para verificar a criação atômica.',
  lifecycle: 'active',
  targetPrecision: 'month',
  targetValue: '2028-02',
};
const base = {
  type: 'project.create',
  scope: 'pessoal',
  name: 'Entrega fictícia',
  outcome: 'Resultado verificável',
} as const;
const invalid = (error: unknown) =>
  error instanceof DomainError && error.code === 'VALIDATION_ERROR';
const parse = (command: unknown, operationId: string = randomUUID()) =>
  parseCommandRequest({ operationId, command });
const projectPath = '/api/v1/projects?scope=pessoal';

async function fixture() {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-project-create-'));
  const clock = () => new Date('2026-12-03T10:00:00Z');
  let store = await createStore({ dataDir: directory, clock });
  const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
  await store.registerDotCredential(token);
  let server = createApp({ store });
  let url = '';
  const listen = async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  const stop = async () => {
    if (server.listening)
      await new Promise<void>((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
  };
  await listen();
  return {
    get store() {
      return store;
    },
    async call(
      method: string,
      path: string,
      body?: unknown,
      options: { operationId?: string; auth?: boolean } = {},
    ) {
      const response = await fetch(`${url}${path}`, {
        method,
        headers: {
          ...(options.auth === false ? {} : { Authorization: `Bearer ${token}` }),
          ...(method === 'GET' ? {} : { 'Idempotency-Key': options.operationId ?? randomUUID() }),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return {
        status: response.status,
        headers: response.headers,
        body: (await response.json()) as any,
      };
    },
    async database(change: (db: PGlite) => Promise<void>) {
      await stop();
      await store.close();
      try {
        const db = await PGlite.create(join(directory, 'postgres'), { relaxedDurability: false });
        try {
          await change(db);
        } finally {
          await db.close();
        }
      } finally {
        store = await createStore({ dataDir: directory, clock });
        server = createApp({ store });
        await listen();
      }
    },
    async close() {
      await stop();
      await store.close();
      assert.equal(dirname(resolve(directory)), root);
      assert.ok(basename(directory).startsWith('imperador-project-create-'));
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
let f: Awaited<ReturnType<typeof fixture>>;
before(async () => {
  f = await fixture();
});
after(async () => {
  await f?.close();
});

test('criação simples conserva representação e hash antigos; organização compartilha o parser puro', () => {
  const operationId = randomUUID();
  const request = parse(base, operationId);
  assert.deepEqual(request, { operationId, command: base });
  assert.equal(Object.hasOwn(request.command, 'details'), false);
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  assert.equal(hash(request.command), hash(base));
  const input = {
    ...valid,
    criteria: '  Critério verificável  ',
    description: '  Contexto\nrealista  ',
  };
  const details = parseProjectCreateDetails(input);
  assert.equal(details.criteria, 'Critério verificável');
  assert.equal(details.description, 'Contexto\nrealista');
  assert.equal(input.criteria, '  Critério verificável  ');
  const created = parse({ ...base, details: input }).command;
  assert.equal(created.type, 'project.create');
  if (created.type !== 'project.create') assert.fail('Tipo incorreto.');
  assert.deepEqual(created.details, details);
  const projectId = randomUUID();
  const configured = parse({
    type: 'project.configure',
    scope: 'pessoal',
    projectId,
    expectedVersion: 1,
    ...input,
  }).command;
  assert.deepEqual(configured, {
    type: 'project.configure',
    scope: 'pessoal',
    projectId,
    expectedVersion: 1,
    ...details,
  });
});

test('detalhes recusam conclusão, campos estranhos, coerção e datas inexistentes nas duas entradas', () => {
  const bad = [
    null,
    [],
    {},
    { ...valid, criteria: undefined },
    { ...valid, criteria: 1 },
    { ...valid, description: 'x'.repeat(2001) },
    { ...valid, description: '\u0001texto' },
    { ...valid, lifecycle: 'completed' },
    { ...valid, lifecycle: ['active'] },
    { ...valid, targetPrecision: ['month'] },
    { ...valid, targetPrecision: 'week' },
    { ...valid, targetPrecision: 'day', targetValue: '2027-02-29' },
    { ...valid, targetPrecision: 'day', targetValue: '2028-04-31' },
    { ...valid, targetPrecision: 'day', targetValue: '0000-01-01' },
    { ...valid, targetPrecision: 'month', targetValue: '2028-13' },
    { ...valid, targetPrecision: 'year', targetValue: '0000' },
    { ...valid, targetPrecision: 'year', targetValue: 2028 },
    { ...valid, targetPrecision: 'none', targetValue: '2028' },
    { ...valid, targetValue: null },
    { ...valid, source: 'user' },
    { ...valid, archivedAt: '2026-12-03T00:00:00Z' },
    { ...valid, projectId: randomUUID() },
  ];
  for (const details of bad) {
    assert.throws(() => parseProjectCreateDetails(details), invalid);
    assert.throws(() => parse({ ...base, details }), invalid);
    // projectId is forbidden inside creation details but is a legitimate configure field.
    if (details && !Array.isArray(details) && !Object.hasOwn(details, 'projectId'))
      assert.throws(
        () =>
          parse({
            type: 'project.configure',
            scope: 'pessoal',
            projectId: randomUUID(),
            expectedVersion: 1,
            ...details,
          }),
        invalid,
      );
  }
  for (const [targetPrecision, targetValue] of [
    ['none', null],
    ['day', '2028-02-29'],
    ['month', '2028-02'],
    ['year', '2028'],
  ] as const)
    assert.equal(
      parseProjectCreateDetails({ ...valid, targetPrecision, targetValue }).targetValue,
      targetValue,
    );
  assert.throws(() => parse({ ...base, source: 'dot' }), invalid);
  assert.throws(() => parse({ ...base, details: valid, stages: [] }), invalid);
});

test('OpenAPI publica os mesmos detalhes opcionais em REST e no comando', async () => {
  const doc = JSON.parse(
    await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'),
  );
  const schemas = doc.components.schemas;
  assert.deepEqual(schemas.ProjectCreate.required, ['name']);
  assert.equal(schemas.ProjectCreate.additionalProperties, false);
  assert.equal(
    schemas.ProjectCreate.properties.details.$ref,
    '#/components/schemas/ProjectCreateDetails',
  );
  assert.equal(schemas.ProjectCreateDetails.$ref, '#/components/schemas/ProjectConfigure');
  assert.deepEqual(schemas.ProjectConfigure.required, [
    'criteria',
    'description',
    'lifecycle',
    'targetPrecision',
    'targetValue',
  ]);
  assert.deepEqual(schemas.ProjectConfigure.properties.lifecycle.enum, [
    'planned',
    'active',
    'paused',
    'abandoned',
  ]);
  assert.equal(schemas.ProjectConfigure.additionalProperties, false);
  const command = schemas.CommandRequest.properties.command.oneOf.find(
    (item: any) => item.properties.type.const === 'project.create',
  );
  assert.deepEqual(command.required, ['type', 'scope', 'name']);
  assert.deepEqual(command.properties.details, schemas.ProjectCreate.properties.details);
});

test('POST autenticado cria opcional/completo em uma versão, recibo e evento, com isolamento de âmbito', async () => {
  const identity = await f.call('GET', '/api/v1/identity');
  assert.equal(identity.body.actorId, 'agent:dot');
  assert.equal(identity.body.source, 'dot');
  const before = await f.store.getState(f.store.owner.id, 'pessoal');
  const old = await f.call('POST', projectPath, {
    name: 'Projeto simples',
    outcome: 'Resultado simples',
  });
  assert.equal(old.status, 201);
  const read = await f.call('GET', `/api/v1/projects/${old.body.receipt.entityId}?scope=pessoal`);
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('etag'), '"1"');
  assert.equal(read.body.criteria, '');
  assert.equal(read.body.description, '');
  assert.equal(read.body.lifecycle, 'planned');
  assert.equal(read.body.targetPrecision, 'none');
  assert.equal(read.body.targetValue, null);
  assert.equal(read.body.archivedAt, null);
  const operationId = randomUUID();
  const result = await f.call(
    'POST',
    projectPath,
    { name: base.name, outcome: base.outcome, details: valid },
    { operationId },
  );
  assert.equal(result.status, 201);
  assert.equal(result.body.receipt.commandType, 'project.create');
  assert.equal(result.body.receipt.source, 'dot');
  assert.equal(result.body.receipt.actorId, 'agent:dot');
  const full = await f.call(
    'GET',
    `/api/v1/projects/${result.body.receipt.entityId}?scope=pessoal`,
  );
  assert.equal(full.status, 200);
  for (const [key, value] of Object.entries(valid)) assert.equal(full.body[key], value);
  assert.equal(full.body.version, 1);
  assert.equal(full.body.createdAt, full.body.updatedAt);
  assert.equal(
    (await f.call('GET', `/api/v1/projects/${full.body.id}?scope=profissional`)).status,
    404,
  );
  const state = await f.store.getState(f.store.owner.id, 'pessoal');
  assert.equal(state.revision, before.revision + 2);
  assert.equal(state.projects.length, before.projects.length + 2);
  for (const key of ['tasks', 'stages', 'milestones', 'activities'] as const)
    assert.deepEqual(state[key], before[key]);
  const events = await f.store.getEvents(f.store.owner.id, 'pessoal', before.revision);
  assert.equal(events.items.length, 2);
  assert.ok(
    events.items.every((event) => event.type === 'project.created' && event.source === 'dot'),
  );
  const professional = await f.call('POST', '/api/v1/projects?scope=profissional', {
    name: 'Projeto profissional fictício',
    outcome: 'Resultado separado',
    details: { ...valid, lifecycle: 'paused', targetPrecision: 'year', targetValue: '2028' },
  });
  assert.equal(professional.status, 201);
  assert.equal(
    (await f.call('GET', `/api/v1/projects/${professional.body.receipt.entityId}?scope=pessoal`))
      .status,
    404,
  );
});

test('Dot recupera criação simultânea e resposta perdida sem duplicar; conteúdo diferente conflita', async () => {
  const operationId = randomUUID();
  const body = { name: 'Criação repetida', outcome: 'Uma única identidade', details: valid };
  const before = await f.store.getState(f.store.owner.id, 'pessoal');
  const responses = await Promise.all([
    f.call('POST', projectPath, body, { operationId }),
    f.call(
      'POST',
      projectPath,
      {
        details: {
          targetValue: valid.targetValue,
          targetPrecision: valid.targetPrecision,
          lifecycle: valid.lifecycle,
          description: valid.description,
          criteria: valid.criteria,
        },
        outcome: body.outcome,
        name: body.name,
      },
      { operationId },
    ),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201]);
  assert.equal(responses[0].body.receipt.entityId, responses[1].body.receipt.entityId);
  const recovered = await f.call('GET', `/api/v1/receipts/${operationId}?scope=pessoal`);
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.receipt.entityId, responses[0].body.receipt.entityId);
  const replay = await f.call('POST', '/api/commands', {
    operationId,
    command: { type: 'project.create', scope: 'pessoal', ...body },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.receipt.replayed, true);
  const changed = await f.call(
    'POST',
    projectPath,
    { ...body, details: { ...valid, targetValue: '2028-03' } },
    { operationId },
  );
  assert.equal(changed.status, 409);
  assert.equal(changed.body.code, 'IDEMPOTENCY_CONFLICT');
  const state = await f.store.getState(f.store.owner.id, 'pessoal');
  assert.equal(state.projects.length, before.projects.length + 1);
  assert.equal(state.revision, before.revision + 1);
  assert.equal(
    (await f.store.getEvents(f.store.owner.id, 'pessoal', before.revision)).items.length,
    1,
  );
  const oldOperation = randomUUID();
  const oldBody = { name: 'Compatibilidade', outcome: 'Pedido antigo preservado' };
  assert.equal(
    (await f.call('POST', projectPath, oldBody, { operationId: oldOperation })).status,
    201,
  );
  assert.equal(
    (await f.call('POST', projectPath, oldBody, { operationId: oldOperation })).status,
    200,
  );
});

test('API recusa detalhes inválidos e origem forjada sem persistir projeto, revisão ou recibo', async () => {
  const before = await f.store.getState(f.store.owner.id, 'pessoal');
  const bad = [
    { details: { ...valid, lifecycle: 'completed' } },
    { details: { ...valid, targetPrecision: 'day', targetValue: '2027-02-29' } },
    { details: { ...valid, targetPrecision: 'none', targetValue: '2028-02' } },
    { details: { ...valid, source: 'user' } },
    { details: { ...valid, criteria: 5 } },
    { details: { ...valid, description: 'x'.repeat(2001) } },
    { details: null },
    { details: {} },
    { source: 'user' },
    { ownerId: randomUUID() },
    { stages: [] },
  ];
  for (const extra of bad) {
    const operationId = randomUUID();
    const response = await f.call(
      'POST',
      projectPath,
      { name: base.name, outcome: base.outcome, ...extra },
      { operationId },
    );
    assert.equal(response.status, 400);
    assert.equal(response.body.code, 'VALIDATION_ERROR');
    assert.equal(
      (await f.call('GET', `/api/v1/receipts/${operationId}?scope=pessoal`)).status,
      404,
    );
  }
  const unsigned = await f.call(
    'POST',
    projectPath,
    { name: base.name, outcome: base.outcome, details: valid },
    { auth: false },
  );
  assert.equal(unsigned.status, 401);
  assert.deepEqual(await f.store.getState(f.store.owner.id, 'pessoal'), before);
  assert.equal(
    (await f.store.getEvents(f.store.owner.id, 'pessoal', before.revision)).items.length,
    0,
  );
});

test('falha após inserção reverte projeto, detalhes, revisão, evento e recibo; retry confirma tudo', async () => {
  const ownerId = f.store.owner.id;
  const snapshot = async (db: PGlite) =>
    (
      await db.query(
        `SELECT
    (SELECT count(*)::integer FROM projects WHERE owner_id=$1) AS projects,
    (SELECT count(*)::integer FROM command_receipts WHERE owner_id=$1) AS receipts,
    (SELECT count(*)::integer FROM domain_events WHERE owner_id=$1) AS events,
    (SELECT count(*)::integer FROM mutation_audit WHERE owner_id=$1) AS audits,
    (SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope='pessoal') AS revision`,
        [ownerId],
      )
    ).rows;
  let original: unknown;
  await f.database(async (db) => {
    original = await snapshot(db);
    // The audit is written after the project, receipt and event. This fails the same transaction.
    await db.exec(`CREATE FUNCTION test_fail_project_create_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'synthetic project creation audit failure'; END; $$;
      CREATE TRIGGER test_fail_project_create_audit BEFORE INSERT ON mutation_audit
      FOR EACH ROW EXECUTE FUNCTION test_fail_project_create_audit();`);
  });
  const operationId = randomUUID();
  const details: ProjectCreateDetails = {
    ...valid,
    lifecycle: 'paused',
    targetPrecision: 'day',
    targetValue: '2028-02-29',
  };
  const body = { name: 'Projeto com recuperação', outcome: 'Uma gravação integral', details };
  const before = await f.store.getState(ownerId, 'pessoal');
  const failed = await f.call('POST', projectPath, body, { operationId });
  assert.equal(failed.status, 503);
  assert.equal(failed.body.code, 'LOCAL_STORAGE_UNAVAILABLE');
  assert.equal((await f.call('GET', `/api/v1/receipts/${operationId}?scope=pessoal`)).status, 404);
  assert.deepEqual(await f.store.getState(ownerId, 'pessoal'), before);
  await f.database(async (db) => {
    assert.deepEqual(await snapshot(db), original);
    await db.exec(
      'DROP TRIGGER test_fail_project_create_audit ON mutation_audit; DROP FUNCTION test_fail_project_create_audit();',
    );
  });
  const retried = await f.call('POST', projectPath, body, { operationId });
  assert.equal(retried.status, 201);
  assert.equal(retried.body.receipt.replayed, false);
  const current = await f.call(
    'GET',
    `/api/v1/projects/${retried.body.receipt.entityId}?scope=pessoal`,
  );
  assert.equal(current.body.version, 1);
  for (const [key, value] of Object.entries(details)) assert.equal(current.body[key], value);
  await f.database(async (db) => {
    const audit = await db.query<{
      before_state: unknown;
      after_state: { details: ProjectCreateDetails };
    }>(
      'SELECT before_state,after_state FROM mutation_audit WHERE owner_id=$1 AND operation_id=$2',
      [ownerId, operationId],
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].before_state, null);
    assert.deepEqual(audit.rows[0].after_state.details, details);
    const receipt = await db.query<{ source: string; actor_id: string }>(
      'SELECT source,actor_id FROM command_receipts WHERE owner_id=$1 AND operation_id=$2',
      [ownerId, operationId],
    );
    assert.deepEqual(receipt.rows, [{ source: 'dot', actor_id: 'agent:dot' }]);
  });
  assert.equal((await f.call('POST', projectPath, body, { operationId })).status, 200);
});
