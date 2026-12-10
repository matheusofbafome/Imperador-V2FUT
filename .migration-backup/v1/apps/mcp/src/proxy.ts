// Ponte MCP — proxy HTTP para a API do Imperador V1. Monta a URL, valida a operação contra o
// contrato Dot (allow-list), exige o âmbito declarado pelo contrato, injeta Idempotency-Key/If-Match
// e repassa o token recebido. Nunca registra o token em log. As regras de negócio, as permissões e a
// idempotência pertencem à API; aqui só se garante que o pedido chegue completo e identificável.
import { randomUUID } from 'node:crypto';
import type { Contract, Method } from './contract';

export interface ToolArgs {
  path: string;
  method: Method;
  pathParams?: Record<string, string | number>;
  query?: Record<string, string | number | boolean | string[]>;
  body?: unknown;
  /** Vira If-Match nas alterações (controle otimista de versão da API). */
  version?: number;
  /**
   * Identificador estável do pedido (UUID). Repetir a mesma escrita com a mesma chave devolve o resultado
   * já confirmado, sem criar outro registro; a mesma chave com conteúdo diferente é rejeitada pela API.
   * Sem ela, cada chamada recebe uma chave nova (e a devolve no resultado).
   */
  idempotencyKey?: string;
}

export interface ProxyOptions {
  contract: Contract;
  baseUrl: string;
  token?: string;
  /** Se definido, só estes métodos HTTP são aceitos (modo de URL secreta: somente leitura por padrão). */
  allowedMethods?: Method[];
  /** operationIds liberados além de `allowedMethods` (piloto de escrita com lista explícita). */
  allowedOperations?: string[];
  /** Tempo máximo de espera pela API. */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export const DEFAULT_TIMEOUT_MS = 25_000;

/** Rotas exclusivas da sessão humana, recusadas explicitamente mesmo que o contrato mudasse. */
const DENY_PATH_PREFIXES = ['/api/auth', '/api/agents', '/api/session', '/api/internal'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ErrorKind =
  | 'validation'
  | 'permission'
  | 'blocked'
  | 'not_found'
  | 'version_conflict'
  | 'idempotency_conflict'
  | 'conflict'
  | 'transient'
  | 'rejected';

export interface ProxyErrorOptions {
  kind?: ErrorKind;
  code?: string;
  field?: string;
  retryable?: boolean;
  /** Chave usada na tentativa (para repetir exatamente o mesmo pedido). */
  idempotencyKey?: string;
}

/** Erro antes de uma resposta HTTP (validação local, bloqueio, rede, tempo esgotado): vira isError no tool. */
export class ProxyError extends Error {
  readonly kind: ErrorKind;
  readonly code: string;
  readonly field?: string;
  readonly retryable: boolean;
  readonly idempotencyKey?: string;
  constructor(message: string, options: ProxyErrorOptions = {}) {
    super(message);
    this.kind = options.kind ?? 'validation';
    this.code = options.code ?? 'BRIDGE_VALIDATION';
    this.field = options.field;
    this.retryable = options.retryable ?? false;
    this.idempotencyKey = options.idempotencyKey;
  }
}

/** Extrai o token de `Authorization: Bearer <token>` (ou de um valor já sem o prefixo). */
export function extractBearerToken(authorization: string | undefined): string | undefined {
  if (!authorization) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  return (match ? match[1] : authorization.trim()) || undefined;
}

/** Substitui {param} e anexa a query, devolvendo a URL final. */
function buildUrl(
  baseUrl: string,
  path: string,
  pathParams: Record<string, string | number> | undefined,
  query: ToolArgs['query'],
): string {
  let resolved = path;
  for (const [key, value] of Object.entries(pathParams ?? {})) {
    if (!resolved.includes(`{${key}}`))
      throw new ProxyError(`pathParams contém "${key}" que não aparece no caminho ${path}.`, { field: 'pathParams' });
    resolved = resolved.split(`{${key}}`).join(encodeURIComponent(String(value)));
  }
  if (resolved.includes('{') || resolved.includes('}'))
    throw new ProxyError(`Faltam pathParams para completar o caminho ${path}.`, { field: 'pathParams' });
  const url = new URL(resolved, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (Array.isArray(value)) for (const item of value) url.searchParams.append(key, String(item));
    else if (value !== undefined && value !== null) url.searchParams.append(key, String(value));
  }
  return url.toString();
}

function summarize(payload: unknown, limit = 20000): string {
  const text =
    payload === undefined || payload === null ? '' : JSON.stringify(payload, null, 2);
  return text.length > limit ? `${text.slice(0, limit)}\n… (truncado)` : text;
}

export interface ProxyResponse {
  status: number;
  /** Texto de compatibilidade: `HTTP <status>` + corpo. */
  text: string;
  /** Corpo já interpretado (JSON) ou o texto bruto quando não for JSON; null se vazio. */
  body: unknown;
  /** Chave usada no pedido (somente escritas). */
  idempotencyKey?: string;
}

/** Executa a operação contra a API. Lança ProxyError para erros de validação, bloqueio, rede ou tempo. */
export async function callApi(args: ToolArgs, options: ProxyOptions): Promise<ProxyResponse> {
  const { contract, baseUrl, token, allowedMethods, allowedOperations, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch } = options;
  const method = args.method.toLowerCase() as Method;

  if (!['get', 'post', 'put', 'patch', 'delete'].includes(method))
    throw new ProxyError(`Método inválido "${args.method}". Use get/post/put/patch/delete.`, { field: 'method' });
  if (!args.path.startsWith('/')) throw new ProxyError('path deve começar com "/".', { field: 'path' });
  if (DENY_PATH_PREFIXES.some((prefix) => args.path === prefix || args.path.startsWith(`${prefix}/`)))
    throw new ProxyError(`Caminho bloqueado (rota da sessão humana): ${args.path}.`, { kind: 'blocked', code: 'BRIDGE_BLOCKED', field: 'path' });

  const key = `${method} ${args.path}`;
  const operation = contract.operations.get(key);
  if (!operation)
    throw new ProxyError(
      `Operação fora do contrato Dot: ${method.toUpperCase()} ${args.path}. Use um caminho listado na descrição da ferramenta.`,
      { kind: 'blocked', code: 'BRIDGE_BLOCKED', field: 'path' },
    );
  if (allowedMethods && !allowedMethods.includes(method) && !allowedOperations?.includes(operation.operationId))
    throw new ProxyError(
      `${method.toUpperCase()} ${args.path} não é permitido neste endereço da ponte (métodos permitidos: ${allowedMethods.join(', ').toUpperCase()}).`,
      { kind: 'blocked', code: 'BRIDGE_BLOCKED', field: 'method' },
    );

  // Âmbito: o contrato o declara obrigatório; a ponte nunca escolhe um por conta própria.
  if (operation.scopeRequired) {
    const scope = args.query?.scope;
    if (scope !== 'pessoal' && scope !== 'profissional')
      throw new ProxyError('Informe query.scope como "pessoal" ou "profissional"; nenhum âmbito é escolhido automaticamente.', {
        field: 'scope',
      });
  }

  let idempotencyKey: string | undefined;
  if (method !== 'get') {
    if (args.idempotencyKey !== undefined && !UUID.test(args.idempotencyKey))
      throw new ProxyError('idempotencyKey deve ser um UUID (ex.: 3f2b8c1e-5d4a-4b7e-9a10-2c6d8e4f1a70).', { field: 'idempotencyKey' });
    idempotencyKey = (args.idempotencyKey ?? randomUUID()).toLowerCase();
  }

  const url = buildUrl(baseUrl, args.path, args.pathParams, args.query);
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (args.body !== undefined) headers['content-type'] = 'application/json';
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
  if (args.version !== undefined) headers['if-match'] = `"${args.version}"`;

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: method.toUpperCase(),
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      ...(args.body === undefined ? {} : { body: JSON.stringify(args.body) }),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    const retry = idempotencyKey
      ? ` A escrita pode ter sido confirmada: repita a mesma chamada com idempotencyKey ${idempotencyKey} para obter o resultado sem duplicar.`
      : '';
    throw new ProxyError(
      `${timedOut ? 'A API não respondeu a tempo.' : 'Falha de rede ao chamar a API.'}${retry}`,
      { kind: 'transient', code: timedOut ? 'BRIDGE_TIMEOUT' : 'BRIDGE_NETWORK', retryable: true, idempotencyKey },
    );
  }

  const rawBody = await response.text();
  let parsed: unknown;
  try {
    parsed = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    parsed = undefined;
  }
  const text = `HTTP ${response.status}\n${parsed !== undefined ? summarize(parsed) : rawBody || '(sem corpo)'}`;
  return { status: response.status, text, body: parsed !== undefined ? parsed : rawBody || null, idempotencyKey };
}
