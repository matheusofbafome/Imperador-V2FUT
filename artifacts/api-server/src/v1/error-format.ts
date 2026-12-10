// V2 — Padronização segura de erros para REST e MCP (sem vazamento de detalhes internos ou sensíveis).
import type { ApiError } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';

export interface StructuredErrorLike {
  status: number;
  code: string;
  message: string;
  field?: string;
  operation?: string;
  retryable?: boolean;
  retryAfterSeconds?: number;
}

export interface FormattedHttpError {
  status: number;
  body: ApiError;
  headers?: Record<string, string>;
}

const CONFLICT_DOMAIN_CODES = new Set([
  'VERSION_CONFLICT',
  'TASK_COMPLETED',
  'IDEMPOTENCY_CONFLICT',
  'DEPENDENCY_CONFLICT',
  'ONBOARDING_INCOMPLETE',
  'INVALID_STATE',
]);

export function domainErrorHttpStatus(code: DomainError['code']): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN_ACTION') return 403;
  if (CONFLICT_DOMAIN_CODES.has(code)) return 409;
  return 400;
}

export function isDomainErrorRetryable(error: DomainError): boolean {
  if (error.retryable !== undefined) return error.retryable;
  return error.code === 'VERSION_CONFLICT';
}

export function isHttpStatusRetryable(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

/**
 * Formata qualquer erro capturado na fronteira HTTP em um `ApiError` estável e seguro.
 * Erros inesperados nunca expõem `error.message`, stack traces, SQL ou credenciais.
 */
export function formatHttpError(
  error: unknown,
  operation?: string,
  knownStructured?: StructuredErrorLike | null,
): FormattedHttpError {
  if (knownStructured) {
    const retryable = knownStructured.retryable ?? isHttpStatusRetryable(knownStructured.status);
    const body: ApiError = {
      code: knownStructured.code,
      message: knownStructured.message,
      ...(knownStructured.field ? { field: knownStructured.field } : {}),
      ...(knownStructured.operation ?? operation ? { operation: knownStructured.operation ?? operation } : {}),
      retryable,
      ...(knownStructured.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: knownStructured.retryAfterSeconds }
        : {}),
    };
    return {
      status: knownStructured.status,
      body,
      ...(knownStructured.retryAfterSeconds !== undefined
        ? { headers: { 'Retry-After': String(knownStructured.retryAfterSeconds) } }
        : {}),
    };
  }

  if (error instanceof DomainError) {
    const status = domainErrorHttpStatus(error.code);
    const body: ApiError = {
      code: error.code,
      message: error.message,
      ...(error.field ? { field: error.field } : {}),
      ...(error.operation ?? operation ? { operation: error.operation ?? operation } : {}),
      retryable: isDomainErrorRetryable(error),
    };
    return { status, body };
  }

  return {
    status: 503,
    body: {
      code: 'LOCAL_STORAGE_UNAVAILABLE',
      message:
        'Não foi possível confirmar a operação no banco local. Consulte o recibo antes de tentar novamente.',
      ...(operation ? { operation } : {}),
      retryable: true,
    },
  };
}

/**
 * Formata erros de execução de ferramenta MCP com o mesmo contrato `ApiError` da API REST,
 * mantendo o campo `error` para retrocompatibilidade com clientes MCP existentes.
 */
export function formatMcpToolError(
  error: unknown,
  toolName: string,
): ApiError & { error: string } {
  const operation = `mcp:${toolName}`;
  if (error instanceof DomainError) {
    const body: ApiError = {
      code: error.code,
      message: error.message,
      ...(error.field ? { field: error.field } : {}),
      operation: error.operation ?? operation,
      retryable: isDomainErrorRetryable(error),
    };
    return { ...body, error: body.message };
  }

  return {
    code: 'INTERNAL_ERROR',
    message: 'Não foi possível concluir a operação solicitada no servidor MCP. Tente novamente.',
    operation,
    retryable: true,
    error: 'Não foi possível concluir a operação solicitada no servidor MCP. Tente novamente.',
  };
}
