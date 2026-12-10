// Ponte MCP — servidor Streamable HTTP para o ChatGPT/Dot. No modo stateless (exigido para
// Function do Vercel) o SDK exige UM transport novo por requisição; por isso cada requisição
// recebe um McpServer + transport próprios, enquanto o contrato (openapi.json) e o schema são
// carregados uma única vez. O token NÃO é armazenado: vem do cabeçalho Authorization de cada
// requisição (ou de TOKEN_DOT como fallback) e nunca é registrado em log.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { loadContract, type Contract } from './contract';
import type { Method } from './contract';
import { callApi, extractBearerToken, type ToolArgs } from './proxy';
import { outputShape, resultFromError, resultFromResponse } from './result';
import { planTaskCall, TASK_TOOL_DESCRIPTION, TASK_TOOL_DOMAIN, TASK_TOOL_NAME, taskToolInput, type TaskToolInput } from './task-tool';

const LOCAL_ORIGIN = 'http://127.0.0.1:8762';

/** Origem da API V1: V1_PUBLIC_ORIGIN (hospedado) ou o loopback local. Sem caminho/credenciais. */
export function resolveBaseUrl(): string {
  const origin = process.env.V1_PUBLIC_ORIGIN?.trim() || LOCAL_ORIGIN;
  return new URL(origin).origin.replace(/\/+$/, '');
}

const toolInputSchema = z.object({
  path: z.string().describe('Caminho completo da operação, ex.: /api/v1/projects ou /api/v1/projects/{id}.'),
  method: z.enum(['get', 'post', 'put', 'patch', 'delete']).describe('Método HTTP da operação.'),
  pathParams: z
    .record(z.string(), z.union([z.string(), z.number()]))
    .optional()
    .describe('Valores que substituem os {param} do caminho.'),
  query: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]))
    .optional()
    .describe('Parâmetros de consulta (query string).'),
  body: z.unknown().optional().describe('Corpo JSON da operação (escritas POST/PUT/PATCH).'),
  version: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe('Versão enviada como If-Match em alterações (use 0 para a primeira criação).'),
  idempotencyKey: z
    .string()
    .optional()
    .describe(
      'UUID estável do pedido (escritas). Para repetir a MESMA escrita após timeout ou perda da resposta, reenvie a mesma chave: a API devolve o resultado já confirmado sem duplicar; a mesma chave com conteúdo diferente é rejeitada. Sem ela, cada chamada usa uma chave nova (devolvida no resultado).',
    ),
});

export interface BridgeOptions {
  baseUrl?: string;
  /** Token de fallback quando a requisição não traz Authorization (opcional; nunca em log). */
  envToken?: string;
  fetchImpl?: typeof fetch;
  contract?: Contract;
  /** Tempo máximo de espera pela API (padrão 25 s). */
  timeoutMs?: number;
}

/** Escopo do endereço secreto: token fixo do servidor, métodos e domínios permitidos. Ignora o cabeçalho Authorization. */
export interface BridgeScope {
  token: string;
  allowedMethods: Method[];
  /** operationIds de escrita liberados explicitamente (piloto), além de allowedMethods. */
  allowedOperations?: string[];
  excludedDomains: string[];
}

export interface Bridge {
  contract: Contract;
  baseUrl: string;
  handleRequest(request: IncomingMessage, response: ServerResponse, scope?: BridgeScope): Promise<void>;
}

export async function createBridge(options: BridgeOptions = {}): Promise<Bridge> {
  const contract = options.contract ?? loadContract();
  const baseUrl = (options.baseUrl ?? resolveBaseUrl()).replace(/\/+$/, '');
  const envToken = options.envToken ?? (process.env.TOKEN_DOT?.trim() || undefined);
  const fetchImpl = options.fetchImpl;

  const execute = async (args: ToolArgs, token: string | undefined, scope?: BridgeScope) => {
    try {
      const response = await callApi(args, {
        contract,
        baseUrl,
        token,
        allowedMethods: scope?.allowedMethods,
        allowedOperations: scope?.allowedOperations,
        timeoutMs: options.timeoutMs,
        fetchImpl,
      });
      return resultFromResponse(response);
    } catch (error) {
      return resultFromError(error);
    }
  };
  const tokenOf = (extra: { authInfo?: { token?: string } }, scope?: BridgeScope) =>
    scope ? scope.token : (extractBearerToken(extra.authInfo?.token) ?? envToken);
  const makeToolHandler = (scope?: BridgeScope) => (args: unknown, extra: { authInfo?: { token?: string } }) =>
    execute(args as ToolArgs, tokenOf(extra, scope), scope);
  const makeTaskHandler = (scope?: BridgeScope) => (args: TaskToolInput, extra: { authInfo?: { token?: string } }) =>
    execute(planTaskCall(args), tokenOf(extra, scope), scope);

  const handleRequest = async (request: IncomingMessage, response: ServerResponse, scope?: BridgeScope): Promise<void> => {
    const token = scope ? scope.token : extractBearerToken(request.headers.authorization);
    const toolHandler = makeToolHandler(scope);
    const taskHandler = makeTaskHandler(scope);
    const server = new McpServer(
      { name: 'imperador-v1', version: contract.version },
      {
        instructions:
          'Ponte do Imperador V1: um tool por domínio (caminho + método + pathParams/query/body/version/idempotencyKey) e o tool task para tarefas com campos explícitos. O âmbito (pessoal ou profissional) é sempre obrigatório. Resultados trazem structuredContent; erros vêm com isError=true.',
      },
    );
    for (const domain of contract.domains) {
      if (scope?.excludedDomains.includes(domain.name)) continue;
      server.registerTool(
        domain.name,
        { title: domain.title, description: domain.description, inputSchema: toolInputSchema, outputSchema: outputShape },
        toolHandler,
      );
    }
    // Ferramenta com campos explícitos (listar/criar/atualizar tarefas); segue a exclusão do domínio 'tasks'.
    if (!scope?.excludedDomains.includes(TASK_TOOL_DOMAIN))
      server.registerTool(
        TASK_TOOL_NAME,
        { title: 'Tarefas (campos explícitos)', description: TASK_TOOL_DESCRIPTION, inputSchema: taskToolInput, outputSchema: outputShape },
        taskHandler,
      );
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless: um transport por requisição.
      enableJsonResponse: true,
    });
    if (token) {
      (request as IncomingMessage & { auth?: { token: string; clientId: string; scopes: string[] } }).auth =
        { token, clientId: 'dot', scopes: [] };
    }
    await server.connect(transport);
    await transport.handleRequest(request, response);
  };

  return { contract, baseUrl, handleRequest };
}

/** Responde um erro JSON simples (para rotas fora do /mcp no servidor local). */
function replyJson(response: ServerResponse, status: number, body: Record<string, unknown>) {
  if (response.headersSent) return;
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  response.end(payload);
}

/**
 * Handler do servidor local: encaminha só /mcp para a ponte e oferece /health.
 * O Cloudflare Quick Tunnel aponta para a porta deste servidor (http://127.0.0.1:8763).
 */
export function createLocalRequestHandler(bridge: Bridge) {
  return (request: IncomingMessage, response: ServerResponse): void => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
        'access-control-allow-headers': 'content-type, authorization, mcp-session-id, mcp-protocol-version',
        'access-control-max-age': '86400',
      });
      response.end();
      return;
    }
    if (url.pathname === '/health') {
      replyJson(response, 200, { ok: true, operations: bridge.contract.totalOperations, version: bridge.contract.version });
      return;
    }
    if (url.pathname !== '/mcp') {
      replyJson(response, 404, { code: 'ROUTE_NOT_FOUND', message: 'Endereço da ponte MCP: /mcp' });
      return;
    }
    void bridge.handleRequest(request, response);
  };
}
