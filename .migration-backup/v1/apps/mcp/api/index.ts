// Function do Vercel (runtime Node.js) da ponte MCP, espelhando o padrão de v1/api/index.ts.
// Expõe o Streamable HTTP em /api/mcp (cliente com cabeçalho Authorization: Bearer) e em
// /api/mcp/<segredo> (clientes que só oferecem OAuth ou "sem autenticação", como o ChatGPT).
//
// Endereço secreto: o segredo (V1_MCP_URL_SECRET, ≥ 32 caracteres) autentica o ENDEREÇO e o token Dot
// fica só no servidor (V1_MCP_SECRET_TOKEN). Por padrão o endereço é SOMENTE LEITURA e exclui Saúde,
// Financeiro e o domínio geral (exportações): quem obtiver a URL não ganha escrita nem dados sensíveis.
// Ampliar exige variáveis explícitas: V1_MCP_SECRET_METHODS (ex.: get,post,patch) e V1_MCP_SECRET_EXCLUDE.
// Piloto de escrita sem abrir métodos inteiros: V1_MCP_SECRET_OPERATIONS lista operationIds liberados além da
// leitura (ex.: createTask,updateTask). Vazio por padrão: nada é liberado sem essa lista explícita.
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Method } from '../src/contract';
import { createBridge, type Bridge, type BridgeScope } from '../src/server';

let instance: Promise<Bridge> | undefined;

function bridge(): Promise<Bridge> {
  // envToken vazio: o fallback TOKEN_DOT do modo local nunca vale na Function pública.
  instance ??= createBridge({ envToken: '' }).catch((error) => {
    instance = undefined;
    throw error;
  });
  return instance;
}

const METHODS: Method[] = ['get', 'post', 'put', 'patch', 'delete'];

function list(value: string | undefined, fallback: string[]): string[] {
  const items = (value ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
  return items.length ? items : fallback;
}

/** operationIds distinguem maiúsculas de minúsculas (ex.: createTask). */
function operationList(value: string | undefined): string[] {
  return (value ?? '').split(',').map((item) => item.trim()).filter((item) => /^[A-Za-z][A-Za-z0-9]{1,63}$/.test(item));
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Escopo do endereço secreto, ou null se o recurso não estiver configurado com segurança. */
function secretScope(env: NodeJS.ProcessEnv = process.env): { secret: string; scope: BridgeScope } | null {
  const secret = env.V1_MCP_URL_SECRET?.trim();
  const token = env.V1_MCP_SECRET_TOKEN?.trim();
  if (!secret || secret.length < 32 || !token) return null;
  const allowedMethods = list(env.V1_MCP_SECRET_METHODS, ['get']).filter((m): m is Method => METHODS.includes(m as Method));
  if (allowedMethods.length === 0) return null;
  return { secret, scope: { token, allowedMethods, allowedOperations: operationList(env.V1_MCP_SECRET_OPERATIONS), excludedDomains: list(env.V1_MCP_SECRET_EXCLUDE, ['health', 'finance', 'general']) } };
}

function notFound(response: ServerResponse): void {
  const body = JSON.stringify({ code: 'ROUTE_NOT_FOUND', message: 'Este endereço não existe.' });
  response.writeHead(404, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) });
  response.end(body);
}

export default async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://function.invalid');
  const supplied = url.searchParams.get('s');
  if (supplied === null) {
    await (await bridge()).handleRequest(request, response);
    return;
  }
  // Endereço secreto: qualquer falha (não configurado, segredo errado) é um 404 indistinguível.
  const configured = secretScope();
  if (!configured || !safeEqual(supplied, configured.secret)) {
    notFound(response);
    return;
  }
  url.searchParams.delete('s');
  request.url = `${url.pathname}${url.search}`;
  await (await bridge()).handleRequest(request, response, configured.scope);
}
