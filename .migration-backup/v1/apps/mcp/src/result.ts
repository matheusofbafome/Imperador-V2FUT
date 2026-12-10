// Ponte MCP — resultados estruturados. Toda chamada devolve `structuredContent` (com esquema de saída) e o
// mesmo texto de antes em `content`, para clientes que só leem texto. Erros HTTP e erros locais ficam
// sinalizados com `isError: true`, com tipo, código, mensagem e campo quando existirem. Nada de
// credencial, cabeçalho ou corpo do pedido é devolvido.
import { z } from 'zod';
import { ProxyError, type ErrorKind, type ProxyResponse } from './proxy';

/** Acima disto o corpo estruturado é omitido (o texto truncado continua disponível). */
export const MAX_STRUCTURED_CHARS = 200_000;

const ERROR_KINDS = [
  'validation',
  'permission',
  'blocked',
  'not_found',
  'version_conflict',
  'idempotency_conflict',
  'conflict',
  'transient',
  'rejected',
] as const satisfies readonly ErrorKind[];

export const outputShape = {
  ok: z.boolean().describe('true quando a API confirmou a operação (HTTP 2xx).'),
  status: z.number().int().nullable().describe('Status HTTP da API; null quando o pedido nem chegou a ela.'),
  data: z.unknown().optional().describe('Corpo JSON da resposta da API (listas, recibo, etc.).'),
  error: z
    .object({
      kind: z.enum(ERROR_KINDS).describe(
        'validation = corrija o pedido; permission = sem acesso; blocked = a ponte não permite; not_found; ' +
          'version_conflict = leia de novo e use a versão atual; idempotency_conflict = chave já usada com outro conteúdo; ' +
          'conflict = outro conflito de estado; transient = pode repetir; rejected = recusa sem classificação.',
      ),
      code: z.string().describe('Código da API (ex.: VALIDATION_ERROR, VERSION_CONFLICT) ou BRIDGE_* da ponte.'),
      message: z.string(),
      field: z.string().optional().describe('Campo do pedido a que o erro se refere, quando informado.'),
      retryable: z.boolean().describe('true quando repetir a mesma chamada (mesma idempotencyKey) é seguro e pode funcionar.'),
      hint: z.string().optional(),
    })
    .optional(),
  idempotencyKey: z.string().optional().describe('Chave usada na escrita; reenvie-a para repetir o pedido sem duplicar.'),
  replayed: z.boolean().optional().describe('true quando a API devolveu um resultado já confirmado para esta chave.'),
  truncated: z.boolean().optional().describe('true quando o corpo era grande demais e `data` foi omitido.'),
} satisfies z.ZodRawShape;

export type ToolOutcome = {
  ok: boolean;
  status: number | null;
  data?: unknown;
  error?: {
    kind: ErrorKind;
    code: string;
    message: string;
    field?: string;
    retryable: boolean;
    hint?: string;
  };
  idempotencyKey?: string;
  replayed?: boolean;
  truncated?: boolean;
};

export interface CallToolResult {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: ToolOutcome;
  isError?: boolean;
}

/** Remove de qualquer texto devolvido ao cliente o que se parece com credencial ou endereço de banco. */
export function redact(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [removido]')
    .replace(/iv1_[A-Za-z0-9_-]{6,}/g, '[credencial removida]')
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[endereço removido]');
}

function kindForStatus(status: number, code: string): ErrorKind {
  if (status === 401 || status === 403) return 'permission';
  if (status === 404) return 'not_found';
  if (status === 409)
    return code === 'VERSION_CONFLICT' ? 'version_conflict' : code === 'IDEMPOTENCY_CONFLICT' ? 'idempotency_conflict' : 'conflict';
  if (status === 429 || status >= 500) return 'transient';
  if (status === 400 || status === 422) return 'validation';
  return 'rejected';
}

function hintFor(kind: ErrorKind, write: boolean): string | undefined {
  switch (kind) {
    case 'validation':
      return 'Corrija o pedido (veja field e message) e repita.';
    case 'version_conflict':
      return 'A versão mudou: leia o registro de novo (get) e repita com a version atual.';
    case 'idempotency_conflict':
      return 'Esta idempotencyKey já foi usada com outro conteúdo. Reenvie exatamente o pedido original ou use uma chave nova para um pedido novo.';
    case 'transient':
      return write
        ? 'Repita a mesma chamada com a mesma idempotencyKey: se a escrita já foi confirmada, a API devolve o resultado sem duplicar.'
        : 'Repita a chamada em instantes.';
    case 'blocked':
      return 'A ponte não permite esta operação neste endereço; use um endereço com a permissão necessária.';
    case 'permission':
      return 'A credencial não tem acesso a esta operação ou está ausente, inválida ou revogada.';
    default:
      return undefined;
  }
}

function plainObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Resultado de uma resposta HTTP da API (2xx = sucesso; 4xx/5xx = erro da ferramenta). */
export function resultFromResponse(response: ProxyResponse): CallToolResult {
  const ok = response.status >= 200 && response.status < 300;
  const body = plainObject(response.body);
  const outcome: ToolOutcome = { ok, status: response.status };
  if (response.idempotencyKey) outcome.idempotencyKey = response.idempotencyKey;

  if (ok) {
    const serialized = JSON.stringify(response.body ?? null);
    if (serialized.length > MAX_STRUCTURED_CHARS) outcome.truncated = true;
    else outcome.data = response.body ?? null;
    const receipt = plainObject(body?.receipt);
    if (receipt?.replayed === true) outcome.replayed = true;
    return { content: [{ type: 'text', text: response.text }], structuredContent: outcome };
  }

  const code = typeof body?.code === 'string' ? body.code : `HTTP_${response.status}`;
  const kind = kindForStatus(response.status, code);
  const message =
    typeof body?.message === 'string' && body.message
      ? body.message
      : `A API recusou a operação (HTTP ${response.status}).`;
  const field = typeof body?.field === 'string' ? body.field : undefined;
  outcome.error = {
    kind,
    code: redact(code),
    message: redact(message),
    ...(field ? { field: redact(field) } : {}),
    retryable: kind === 'transient',
    ...(hintFor(kind, response.idempotencyKey !== undefined) ? { hint: hintFor(kind, response.idempotencyKey !== undefined) } : {}),
  };
  return { content: [{ type: 'text', text: redact(response.text) }], structuredContent: outcome, isError: true };
}

/** Resultado de um erro anterior à resposta (validação local, bloqueio, rede, tempo esgotado). */
export function resultFromError(error: unknown): CallToolResult {
  const proxy = error instanceof ProxyError ? error : null;
  const kind: ErrorKind = proxy?.kind ?? 'transient';
  const message = proxy ? proxy.message : 'Falha inesperada na ponte MCP.';
  const outcome: ToolOutcome = {
    ok: false,
    status: null,
    error: {
      kind,
      code: proxy?.code ?? 'BRIDGE_ERROR',
      message: redact(message),
      ...(proxy?.field ? { field: proxy.field } : {}),
      retryable: proxy?.retryable ?? false,
      ...(hintFor(kind, proxy?.idempotencyKey !== undefined) ? { hint: hintFor(kind, proxy?.idempotencyKey !== undefined) } : {}),
    },
    ...(proxy?.idempotencyKey ? { idempotencyKey: proxy.idempotencyKey } : {}),
  };
  return { content: [{ type: 'text', text: redact(message) }], structuredContent: outcome, isError: true };
}
