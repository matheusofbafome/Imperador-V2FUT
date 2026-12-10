// Ponte MCP — aceite das tarefas com campos explícitos, resultados estruturados e reenvio sem duplicatas.
// Roda a ponte contra a API REAL com banco temporário (PGlite) e dados fictícios: a idempotência, o conflito de
// versão e a validação de âmbito são os da API, não de um stub. Nenhum banco principal, deploy ou importação.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../apps/api/src/app';
import { createStore, type Store } from '../apps/api/src/store';
import { loadContract } from '../apps/mcp/src/contract';
import { createBridge, type BridgeScope } from '../apps/mcp/src/server';
import { externalIdempotencyKey } from '../apps/mcp/src/task-tool';

const NOW = new Date('2030-02-15T10:00:00Z');
const DUE = '2030-03-01';

interface Outcome {
  ok: boolean;
  status: number | null;
  data?: any;
  error?: { kind: string; code: string; message: string; field?: string; retryable: boolean; hint?: string };
  idempotencyKey?: string;
  replayed?: boolean;
}
interface Called {
  isError: boolean;
  text: string;
  out: Outcome | undefined;
}

let directory: string;
let store: Store;
let api: Server;
let apiBase: string;
let dotToken: string;
const bridges: Server[] = [];
const clients: Client[] = [];

async function issueDotToken(base: string): Promise<string> {
  const session = await fetch(`${base}/api/session`);
  const cookie = session.headers.get('set-cookie')!.split(';')[0];
  const { csrfToken } = (await session.json()) as { csrfToken: string };
  const issued = await fetch(`${base}/api/agents/dot/credentials`, {
    method: 'POST',
    headers: { Cookie: cookie, Origin: base, 'X-CSRF-Token': csrfToken, 'Content-Type': 'application/json' },
    body: '{}',
  });
  assert.equal(issued.status, 201);
  return ((await issued.json()) as { token: string }).token;
}

/** Sobe a ponte (com ou sem escopo restrito) e devolve um cliente MCP conectado a ela. */
async function connect(scope?: BridgeScope, extra: { fetchImpl?: typeof fetch; token?: string } = {}): Promise<Client> {
  const bridge = await createBridge({ baseUrl: apiBase, envToken: undefined, ...(extra.fetchImpl ? { fetchImpl: extra.fetchImpl } : {}) });
  const server = createServer((req, res) => void bridge.handleRequest(req, res, scope));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  bridges.push(server);
  const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  const client = new Client({ name: 'teste-tarefas', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${extra.token ?? dotToken}` } } }),
  );
  clients.push(client);
  return client;
}

/** Chama uma ferramenta; entrada inválida pode virar erro JSON-RPC ou isError, e as duas formas são "recusa". */
async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Called> {
  try {
    const result = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content?: Array<{ type: string; text?: string }>;
      structuredContent?: Outcome;
    };
    const text = (result.content ?? []).map((block) => block.text ?? '').join('\n');
    return { isError: result.isError === true, text, out: result.structuredContent };
  } catch (error) {
    return { isError: true, text: error instanceof Error ? error.message : String(error), out: undefined };
  }
}

const listTitles = (called: Called) => (called.out?.data?.items as Array<{ title: string }>).map((item) => item.title).sort();

before(async () => {
  directory = await mkdtemp(join(await realpath(tmpdir()), 'imperador-mcp-tarefas-'));
  store = await createStore({ dataDir: directory, clock: () => NOW });
  api = createApp({ store });
  await new Promise<void>((done) => api.listen(0, '127.0.0.1', done));
  apiBase = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  dotToken = await issueDotToken(apiBase);
});

after(async () => {
  for (const client of clients) await client.close().catch(() => undefined);
  for (const server of bridges) await new Promise<void>((done) => server.close(() => done()));
  await new Promise<void>((done) => api.close(() => done()));
  await store.close();
  await rm(directory, { recursive: true, force: true });
});

test('leitura nos dois âmbitos: cada âmbito só enxerga as próprias tarefas, com resultado estruturado', async () => {
  const client = await connect();
  const personal = await call(client, 'task', { action: 'create', scope: 'pessoal', title: '[Fictício] Consulta pessoal', dueDate: DUE });
  const work = await call(client, 'task', { action: 'create', scope: 'profissional', title: '[Fictício] Relatório do trabalho', dueDate: DUE });
  assert.equal(personal.isError, false, personal.text);
  assert.equal(work.isError, false, work.text);
  assert.equal(personal.out?.ok, true);
  assert.equal(personal.out?.status, 201);

  const listPersonal = await call(client, 'task', { action: 'list', scope: 'pessoal' });
  const listWork = await call(client, 'task', { action: 'list', scope: 'profissional' });
  assert.deepEqual(listTitles(listPersonal), ['[Fictício] Consulta pessoal']);
  assert.deepEqual(listTitles(listWork), ['[Fictício] Relatório do trabalho']);
  assert.equal(listPersonal.out?.ok, true);
  assert.match(listPersonal.text, /^HTTP 200/, 'o texto de compatibilidade continua igual');

  // Clientes atuais (ferramenta genérica) seguem funcionando, agora também com structuredContent.
  const generic = await call(client, 'tasks', { path: '/api/v1/tasks', method: 'get', query: { scope: 'profissional' } });
  assert.deepEqual(listTitles(generic), ['[Fictício] Relatório do trabalho']);
});

test('âmbito ausente ou inválido é recusado, nunca escolhido em silêncio', async () => {
  const client = await connect();
  const before = (await call(client, 'task', { action: 'list', scope: 'pessoal' })).out?.data.items.length;

  const missing = await call(client, 'task', { action: 'create', title: '[Fictício] Sem âmbito', dueDate: DUE });
  assert.equal(missing.isError, true);
  assert.match(missing.text, /scope/i);
  const invalid = await call(client, 'task', { action: 'create', scope: 'familia', title: '[Fictício] Âmbito inválido', dueDate: DUE });
  assert.equal(invalid.isError, true);
  assert.match(invalid.text, /scope|pessoal|profissional/i);

  // Ferramenta genérica: a ponte recusa antes de chamar a API e diz qual campo.
  const noScope = await call(client, 'tasks', { path: '/api/v1/tasks', method: 'get' });
  assert.equal(noScope.isError, true);
  assert.equal(noScope.out?.status, null, 'não chegou à API');
  assert.equal(noScope.out?.error?.kind, 'validation');
  assert.equal(noScope.out?.error?.field, 'scope');
  const badScope = await call(client, 'tasks', { path: '/api/v1/tasks', method: 'get', query: { scope: 'todos' } });
  assert.equal(badScope.out?.error?.field, 'scope');

  assert.equal((await call(client, 'task', { action: 'list', scope: 'pessoal' })).out?.data.items.length, before, 'nada foi criado');
});

test('erro da API vira erro MCP estruturado (isError, tipo, código, mensagem), sem credenciais', async () => {
  const client = await connect();
  // 400 da própria API (título vazio, prazo ausente): antes chegava sem isError.
  const invalid = await call(client, 'tasks', { path: '/api/v1/tasks', method: 'post', query: { scope: 'pessoal' }, body: { title: '' } });
  assert.equal(invalid.isError, true);
  assert.equal(invalid.out?.ok, false);
  assert.equal(invalid.out?.status, 400);
  assert.equal(invalid.out?.error?.kind, 'validation');
  assert.equal(invalid.out?.error?.code, 'VALIDATION_ERROR');
  assert.ok(invalid.out?.error?.message);
  assert.equal(invalid.out?.error?.retryable, false);
  assert.match(invalid.text, /^HTTP 400/, 'texto de compatibilidade preservado');

  const missing = await call(client, 'task', { action: 'update', scope: 'pessoal', taskId: '3f2b8c1e-5d4a-4b7e-9a10-2c6d8e4f1a70', title: 'Fantasma', version: 1 });
  assert.equal(missing.isError, true);
  assert.equal(missing.out?.error?.kind, 'not_found');

  // Sem permissão: token inválido → permission.
  const stranger = await connect(undefined, { token: 'iv1_dot_token_invalido_ficticio_0123456789' });
  const denied = await call(stranger, 'task', { action: 'list', scope: 'pessoal' });
  assert.equal(denied.isError, true);
  assert.equal(denied.out?.error?.kind, 'permission');
  assert.equal(denied.out?.status, 401);
  for (const called of [invalid, missing, denied]) {
    assert.ok(!JSON.stringify(called).includes(dotToken), 'o token nunca aparece no resultado');
    assert.ok(!/Bearer\s+iv1_/.test(JSON.stringify(called)));
  }
});

test('conexão de leitura bloqueia escrita; o piloto libera só as operações listadas (sem exclusão)', async () => {
  const readOnly = await connect({ token: dotToken, allowedMethods: ['get'], excludedDomains: ['health', 'finance', 'general'] });
  const read = await call(readOnly, 'task', { action: 'list', scope: 'pessoal' });
  assert.equal(read.isError, false);
  const totalBefore = read.out?.data.items.length;

  const blocked = await call(readOnly, 'task', { action: 'create', scope: 'pessoal', title: '[Fictício] Não deve existir', dueDate: DUE });
  assert.equal(blocked.isError, true);
  assert.equal(blocked.out?.error?.kind, 'blocked');
  assert.equal(blocked.out?.error?.code, 'BRIDGE_BLOCKED');
  assert.equal(blocked.out?.status, null);
  assert.equal((await call(readOnly, 'task', { action: 'list', scope: 'pessoal' })).out?.data.items.length, totalBefore, 'a API não recebeu a escrita');

  const pilot = await connect({ token: dotToken, allowedMethods: ['get'], allowedOperations: ['createTask', 'updateTask'], excludedDomains: ['health', 'finance', 'general'] });
  const created = await call(pilot, 'task', { action: 'create', scope: 'pessoal', title: '[Fictício] Piloto cria', dueDate: DUE });
  assert.equal(created.isError, false, created.text);
  const list = await call(pilot, 'task', { action: 'list', scope: 'pessoal', query: 'Piloto' });
  const item = list.out?.data.items[0];
  const edited = await call(pilot, 'task', { action: 'update', scope: 'pessoal', taskId: item.id, title: '[Fictício] Piloto edita', version: item.version });
  assert.equal(edited.isError, false, edited.text);
  // Exclusão e outras escritas continuam bloqueadas, mesmo na ferramenta genérica.
  const del = await call(pilot, 'tasks', { path: '/api/v1/tasks/{id}', method: 'delete', pathParams: { id: item.id }, query: { scope: 'pessoal' }, version: item.version + 1 });
  assert.equal(del.out?.error?.kind, 'blocked');
  const other = await call(pilot, 'projects', { path: '/api/v1/projects', method: 'post', query: { scope: 'pessoal' }, body: { title: 'x' } });
  assert.equal(other.out?.error?.kind, 'blocked');
  assert.equal((await call(pilot, 'task', { action: 'list', scope: 'pessoal', query: 'Piloto edita' })).out?.data.items.length, 1, 'a tarefa não foi excluída');
});

test('repetir a mesma escrita com a mesma chave cria uma única tarefa', async () => {
  const client = await connect();
  const key = '3f2b8c1e-5d4a-4b7e-9a10-2c6d8e4f1a70';
  const input = { action: 'create', scope: 'profissional', title: '[Fictício] Enviar proposta', dueDate: DUE, priority: 'high', idempotencyKey: key };
  const first = await call(client, 'task', input);
  const second = await call(client, 'task', input);
  assert.equal(first.isError, false, first.text);
  assert.equal(second.isError, false, second.text);
  assert.equal(first.out?.idempotencyKey, key);
  assert.equal(second.out?.idempotencyKey, key);
  assert.notEqual(first.out?.replayed, true);
  assert.equal(second.out?.replayed, true, 'a API devolveu o resultado já confirmado');
  assert.equal(second.out?.data.receipt.entityId ?? second.out?.data.receipt.operationId, first.out?.data.receipt.entityId ?? first.out?.data.receipt.operationId);
  const found = await call(client, 'task', { action: 'list', scope: 'profissional', query: 'Enviar proposta' });
  assert.equal(found.out?.data.items.length, 1, 'uma única tarefa');

  // Chave reutilizada com conteúdo diferente é rejeitada e não altera nada.
  const different = await call(client, 'task', { ...input, title: '[Fictício] Outro conteúdo' });
  assert.equal(different.isError, true);
  assert.equal(different.out?.status, 409);
  assert.equal(different.out?.error?.kind, 'idempotency_conflict');
  assert.equal(different.out?.error?.code, 'IDEMPOTENCY_CONFLICT');
  assert.equal((await call(client, 'task', { action: 'list', scope: 'profissional', query: 'Outro conteúdo' })).out?.data.items.length, 0);

  // Sem chave informada, a ponte gera uma e a devolve (para repetir depois de um timeout).
  const auto = await call(client, 'task', { action: 'create', scope: 'profissional', title: '[Fictício] Chave automática', dueDate: DUE });
  assert.match(auto.out?.idempotencyKey ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  const retry = await call(client, 'task', { action: 'create', scope: 'profissional', title: '[Fictício] Chave automática', dueDate: DUE, idempotencyKey: auto.out?.idempotencyKey });
  assert.equal(retry.out?.replayed, true);
  assert.equal((await call(client, 'task', { action: 'list', scope: 'profissional', query: 'Chave automática' })).out?.data.items.length, 1);

  // Chave malformada: recusada antes de chegar à API.
  const bad = await call(client, 'tasks', { path: '/api/v1/tasks', method: 'post', query: { scope: 'pessoal' }, body: { title: 'x', dueDate: DUE }, idempotencyKey: 'nao-e-uuid' });
  assert.equal(bad.out?.error?.field, 'idempotencyKey');
});

test('conflito de versão: If-Match antigo é rejeitado e a versão atual funciona', async () => {
  const client = await connect();
  await call(client, 'task', { action: 'create', scope: 'pessoal', title: '[Fictício] Versão original', dueDate: DUE });
  const item = (await call(client, 'task', { action: 'list', scope: 'pessoal', query: 'Versão original' })).out?.data.items[0];
  const renamed = await call(client, 'task', { action: 'update', scope: 'pessoal', taskId: item.id, title: '[Fictício] Versão renomeada', version: item.version });
  assert.equal(renamed.isError, false, renamed.text);
  const stale = await call(client, 'task', { action: 'update', scope: 'pessoal', taskId: item.id, title: '[Fictício] Versão velha', version: item.version });
  assert.equal(stale.isError, true);
  assert.equal(stale.out?.status, 409);
  assert.equal(stale.out?.error?.kind, 'version_conflict');
  assert.equal(stale.out?.error?.code, 'VERSION_CONFLICT');
  assert.match(stale.out?.error?.hint ?? '', /versão/i);
  const current = (await call(client, 'task', { action: 'list', scope: 'pessoal', query: 'Versão renomeada' })).out?.data.items[0];
  assert.ok(current.version > item.version);
  const ok = await call(client, 'task', { action: 'update', scope: 'pessoal', taskId: item.id, title: '[Fictício] Versão final', version: current.version });
  assert.equal(ok.isError, false, ok.text);
});

test('externalRef: deduplica pelo id de origem dentro do âmbito, nunca pelo título', async () => {
  const client = await connect();
  const ref = { source: 'ticktick', id: 'tt-fict-0001' };
  const first = await call(client, 'task', { action: 'create', scope: 'pessoal', title: '[Fictício] Importada', dueDate: DUE, externalRef: ref });
  const again = await call(client, 'task', { action: 'create', scope: 'pessoal', title: '[Fictício] Importada', dueDate: DUE, externalRef: ref });
  assert.equal(first.isError, false, first.text);
  assert.equal(again.out?.replayed, true);
  assert.equal(first.out?.idempotencyKey, externalIdempotencyKey('ticktick', 'pessoal', 'tt-fict-0001'));
  assert.equal((await call(client, 'task', { action: 'list', scope: 'pessoal', query: 'Importada' })).out?.data.items.length, 1);

  // O título é livre: outro título com o MESMO id não cria duplicata (é conflito explícito), e o título igual com id novo cria.
  const retitled = await call(client, 'task', { action: 'create', scope: 'pessoal', title: '[Fictício] Importada renomeada', dueDate: DUE, externalRef: ref });
  assert.equal(retitled.out?.error?.kind, 'idempotency_conflict');
  const sameTitleNewId = await call(client, 'task', { action: 'create', scope: 'pessoal', title: '[Fictício] Importada', dueDate: DUE, externalRef: { source: 'ticktick', id: 'tt-fict-0002' } });
  assert.equal(sameTitleNewId.isError, false, sameTitleNewId.text);
  assert.equal((await call(client, 'task', { action: 'list', scope: 'pessoal', query: 'Importada' })).out?.data.items.length, 2);

  // Mesmo id de origem em outro âmbito é outro registro.
  const other = await call(client, 'task', { action: 'create', scope: 'profissional', title: '[Fictício] Importada', dueDate: DUE, externalRef: ref });
  assert.equal(other.isError, false, other.text);
  assert.notEqual(other.out?.replayed, true);
  assert.notEqual(externalIdempotencyKey('ticktick', 'pessoal', 'x'), externalIdempotencyKey('ticktick', 'profissional', 'x'));

  const both = await call(client, 'task', { action: 'create', scope: 'pessoal', title: 'x', dueDate: DUE, externalRef: ref, idempotencyKey: '3f2b8c1e-5d4a-4b7e-9a10-2c6d8e4f1a70' });
  assert.equal(both.isError, true, 'externalRef e idempotencyKey juntos são ambíguos');
});

test('falha transitória e timeout: erro estruturado repetível, com a chave para reenviar', async () => {
  const unavailable = await connect(undefined, {
    fetchImpl: (async () => new Response(JSON.stringify({ code: 'LOCAL_STORAGE_UNAVAILABLE', message: 'Indisponível. Bearer iv1_dot_segredo_ficticio_123456 postgresql://u:p@h/db' }), { status: 503, headers: { 'content-type': 'application/json' } })) as typeof fetch,
  });
  const key = '9b1d2c3e-4f5a-4b6c-8d7e-0a1b2c3d4e5f';
  const flaky = await call(unavailable, 'task', { action: 'create', scope: 'pessoal', title: '[Fictício] Instável', dueDate: DUE, idempotencyKey: key });
  assert.equal(flaky.isError, true);
  assert.equal(flaky.out?.error?.kind, 'transient');
  assert.equal(flaky.out?.error?.retryable, true);
  assert.equal(flaky.out?.idempotencyKey, key);
  assert.match(flaky.out?.error?.hint ?? '', /mesma idempotencyKey/);
  assert.ok(!/iv1_dot_segredo|postgresql:\/\/u:p/.test(JSON.stringify(flaky)), 'credenciais e endereços de banco são removidos');

  const timedOut = await connect(undefined, {
    fetchImpl: (async () => {
      throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    }) as typeof fetch,
  });
  const lost = await call(timedOut, 'task', { action: 'create', scope: 'pessoal', title: '[Fictício] Sem resposta', dueDate: DUE, idempotencyKey: key });
  assert.equal(lost.out?.error?.kind, 'transient');
  assert.equal(lost.out?.error?.code, 'BRIDGE_TIMEOUT');
  assert.equal(lost.out?.status, null);
  assert.equal(lost.out?.idempotencyKey, key, 'a chave volta para o cliente repetir o mesmo pedido');
});

test('esquemas da ferramenta task acompanham o contrato real da API (sem deriva) e a saída é tipada', async () => {
  const contract = JSON.parse(await readFile(new URL('../packages/contracts/openapi.json', import.meta.url), 'utf8'));
  const client = await connect();
  const { tools } = await client.listTools();
  assert.equal(tools.length, 10, '9 domínios + a ferramenta task');
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    ['calendar', 'central', 'finance', 'focus', 'followups', 'general', 'projects', 'studies', 'task', 'tasks'],
  );
  const task = tools.find((tool) => tool.name === 'task')!;
  const props = (task.inputSchema as any).properties as Record<string, any>;
  assert.deepEqual([...(task.inputSchema as any).required].sort(), ['action', 'scope'], 'scope é obrigatório no esquema');
  assert.deepEqual(props.scope.enum, ['pessoal', 'profissional']);

  const create = contract.components.schemas.TaskCreate;
  for (const name of Object.keys(create.properties)) assert.ok(name in props, `TaskCreate.${name} ausente na ferramenta`);
  assert.deepEqual(create.required.sort(), ['title']);
  assert.deepEqual(props.priority.enum.filter((v: string) => v !== 'all'), create.properties.priority.enum);
  assert.equal(props.title.maxLength, create.properties.title.maxLength);
  assert.equal(props.estimateMinutes.anyOf?.[0]?.maximum ?? props.estimateMinutes.maximum, create.properties.estimateMinutes.maximum);

  const patch = contract.components.schemas.TaskPatch;
  for (const name of Object.keys(patch.properties)) assert.ok(name in props, `TaskPatch.${name} ausente`);

  const listParams = contract.paths['/api/v1/tasks'].get.parameters as Array<{ name: string; schema: { enum?: string[] } }>;
  for (const param of listParams) {
    assert.ok(param.name in props, `listTask.${param.name} ausente`);
    if (param.schema.enum && param.name !== 'scope') assert.deepEqual(props[param.name].enum, param.schema.enum, `enum de ${param.name}`);
  }
  assert.ok(!JSON.stringify(props).includes('delete'), 'sem exclusão nesta ferramenta');

  // Todas as ferramentas declaram esquema de saída; o operationId das três operações existe no contrato.
  for (const tool of tools) assert.ok(tool.outputSchema, `${tool.name} sem outputSchema`);
  const ops = loadContract().operations;
  for (const key of ['get /api/v1/tasks', 'post /api/v1/tasks', 'patch /api/v1/tasks/{id}']) assert.ok(ops.has(key), key);
});
