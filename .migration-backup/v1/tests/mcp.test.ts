// Ponte MCP — aceite: contrato agrupado em ~12 domínios e proxy Streamable HTTP funcional
// (tools/list + tools/call de leitura/escrita contra um stub local, com repasse do token e
// recusa de rotas fora do contrato Dot). Dados fictícios; nenhuma API real ou banco é tocado.
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { loadContract } from '../apps/mcp/src/contract';
import { createBridge, createLocalRequestHandler } from '../apps/mcp/src/server';

interface ToolResult {
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  return (await client.callTool({ name, arguments: args })) as unknown as ToolResult;
}

function textOf(result: ToolResult): string {
  return (result.content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n');
}

interface Captured {
  method: string | undefined;
  path: string;
  authorization: string | undefined;
  idempotencyKey: string | undefined;
  ifMatch: string | undefined;
}

function startStub(): Promise<{ server: Server; baseUrl: string; requests: Captured[] }> {
  const requests: Captured[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      requests.push({
        method: req.method,
        path: req.url ?? '',
        authorization: req.headers.authorization,
        idempotencyKey: req.headers['idempotency-key'] as string | undefined,
        ifMatch: req.headers['if-match'] as string | undefined,
      });
      const url = new URL(req.url ?? '/', 'http://stub.invalid');
      if (req.method === 'GET' && url.pathname === '/api/v1/projects') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ items: [{ id: 'p-1', title: 'Projeto fictício' }], revision: 3 }));
      } else if (req.method === 'POST' && url.pathname === '/api/v1/projects') {
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id: 'p-2', title: JSON.parse(raw || '{}').title ?? 'sem título' }));
      } else {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ code: 'ROUTE_NOT_FOUND' }));
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}`, requests });
    });
  });
}

async function startMCP(baseUrl: string): Promise<{ server: Server; url: string }> {
  const bridge = await createBridge({ baseUrl, envToken: undefined });
  const server = createServer(createLocalRequestHandler(bridge));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return { server, url: `http://127.0.0.1:${port}/mcp` };
}

test('contrato Dot: 258 operações agrupadas em 9 domínios, sem órfãos e com allow-list', () => {
  const contract = loadContract();
  assert.equal(contract.totalOperations, 258);
  assert.equal(contract.domains.length, 9);
  const names = contract.domains.map((domain) => domain.name);
  assert.deepEqual(
    names,
    ['central', 'calendar', 'projects', 'tasks', 'followups', 'studies', 'finance', 'focus', 'general'],
  );
  for (const domain of contract.domains) {
    assert.ok(domain.operations.length > 0, `domínio ${domain.name} sem operações`);
    assert.ok(domain.description.includes('Caminhos disponíveis:'), `${domain.name} sem lista de caminhos`);
  }
  assert.ok(contract.allowed.has('get /api/v1/projects'));
  assert.ok(contract.allowed.has('post /api/v1/projects'));
  assert.ok(contract.allowed.has('get /api/state'));
  assert.ok(!contract.allowed.has('get /api/auth/login'), 'rota de auth não pertence ao contrato Dot');
  assert.ok(!contract.allowed.has('get /api/session'), 'rota da sessão humana não pertence ao contrato Dot');
});

test('ponte MCP: tools/list com 9 domínios (+ task) e tools/call de leitura/escrita com repasse de token', async () => {
  const stub = await startStub();
  const mcp = await startMCP(stub.baseUrl);
  const client = new Client({ name: 'teste-ponte', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(mcp.url), {
    requestInit: { headers: { Authorization: 'Bearer iv1_dot_teste_ficticio' } },
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 10);
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      ['calendar', 'central', 'finance', 'focus', 'followups', 'general', 'projects', 'studies', 'task', 'tasks'],
    );

    // Leitura: listProject via GET /api/v1/projects.
    const read = await call(client, 'projects', { path: '/api/v1/projects', method: 'get', query: { scope: 'pessoal' } });
    assert.equal(read.isError, undefined);
    const readText = textOf(read);
    assert.match(readText, /HTTP 200/);
    assert.match(readText, /Projeto fictício/);
    assert.equal(stub.requests[0].authorization, 'Bearer iv1_dot_teste_ficticio');

    // Escrita: createProject via POST /api/v1/projects — exige Idempotency-Key e If-Match.
    const write = await call(client, 'projects', {
      path: '/api/v1/projects',
      method: 'post',
      query: { scope: 'pessoal' },
      body: { title: 'Novo projeto' },
      version: 0,
    });
    assert.equal(write.isError, undefined);
    const writeRequest = stub.requests[1];
    assert.equal(writeRequest.method, 'POST');
    assert.match(writeRequest.idempotencyKey ?? '', /^[0-9a-f-]{36}$/);
    assert.equal(writeRequest.ifMatch, '"0"');
    assert.equal(writeRequest.authorization, 'Bearer iv1_dot_teste_ficticio');
    const writeText = textOf(write);
    assert.match(writeText, /HTTP 201/);

    // Recusa de rota da sessão humana mesmo quando o modelo pede explicitamente.
    const blocked = await call(client, 'general', { path: '/api/auth/login', method: 'post', body: {} });
    assert.equal(blocked.isError, true);
    const blockedText = textOf(blocked);
    assert.match(blockedText, /Caminho bloqueado|fora do contrato Dot/);
  } finally {
    await client.close().catch(() => undefined);
    await new Promise<void>((done) => mcp.server.close(() => done()));
    await new Promise<void>((done) => stub.server.close(() => done()));
  }
});

test('endereço secreto: só leitura, sem Saúde/Financeiro/geral, token do servidor e 404 para segredo errado', async () => {
  const stub = await startStub();
  const secret = 'segredo-ficticio-de-teste-com-mais-de-32-caracteres';
  const saved = { ...process.env };
  process.env.V1_PUBLIC_ORIGIN = stub.baseUrl;
  process.env.V1_MCP_URL_SECRET = secret;
  process.env.V1_MCP_SECRET_TOKEN = 'iv1_dot_token_do_servidor_ficticio';
  delete process.env.V1_MCP_SECRET_METHODS;
  delete process.env.V1_MCP_SECRET_EXCLUDE;
  delete process.env.TOKEN_DOT;
  const { default: handler } = await import('../apps/mcp/api/index');
  const server = createServer((req, res) => void handler(req, res));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/mcp`;
  const opened: Client[] = [];
  try {
    // Segredo errado e ausência de segredo configurado são indistinguíveis: 404.
    const wrong = await fetch(`${base}?s=errado`, { method: 'POST' });
    assert.equal(wrong.status, 404);

    const client = new Client({ name: 'teste-segredo', version: '1.0.0' });
    opened.push(client);
    // O cabeçalho do cliente é ignorado: vale o token do servidor.
    const transport = new StreamableHTTPClientTransport(new URL(`${base}?s=${secret}`), {
      requestInit: { headers: { Authorization: 'Bearer iv1_dot_do_cliente_nao_deve_valer' } },
    });
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      ['calendar', 'central', 'focus', 'followups', 'projects', 'studies', 'task', 'tasks'],
      'finance e general ficam de fora por padrão',
    );
    const read = await call(client, 'projects', { path: '/api/v1/projects', method: 'get', query: { scope: 'pessoal' } });
    assert.equal(read.isError, undefined);
    assert.match(textOf(read), /HTTP 200/);
    assert.equal(stub.requests[0].authorization, 'Bearer iv1_dot_token_do_servidor_ficticio');
    const write = await call(client, 'projects', { path: '/api/v1/projects', method: 'post', query: { scope: 'pessoal' }, body: { title: 'x' }, version: 0 });
    assert.equal(write.isError, true);
    assert.match(textOf(write), /não é permitido neste endereço/);
    assert.equal(stub.requests.length, 1, 'a escrita recusada não chega à API');
    await client.close().catch(() => undefined);

    // Sem token configurado no servidor, o endereço secreto não existe (nunca cai no modo aberto).
    delete process.env.V1_MCP_SECRET_TOKEN;
    const off = await fetch(`${base}?s=${secret}`, { method: 'POST' });
    assert.equal(off.status, 404);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
    for (const open of opened) await open.close().catch(() => undefined);
    await new Promise<void>((done) => server.close(() => done()));
    await new Promise<void>((done) => stub.server.close(() => done()));
  }
});
