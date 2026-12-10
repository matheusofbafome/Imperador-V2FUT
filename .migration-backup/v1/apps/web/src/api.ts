import type { ApiError } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';

export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(url: string, init?: RequestInit, timeoutMs = 15000): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    signal: init?.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    let problem: ApiError = {
      code: 'request_failed',
      message: 'Não foi possível concluir o pedido.',
    };
    try {
      problem = await response.json();
    } catch {
      /* Preserve the HTTP status when an intermediary returns HTML. */
    }
    // Modo hospedado: sessão expirada/ausente leva de volta à tela de entrada (o portão escuta o evento).
    if (response.status === 401 && problem.code === 'LOGIN_REQUIRED')
      window.dispatchEvent(new CustomEvent('imperador:login-required'));
    throw new RequestError(response.status, problem.code, problem.message);
  }
  return response.json() as Promise<T>;
}

export function messageOf(error: unknown): string {
  return error instanceof RequestError || error instanceof DomainError
    ? error.message
    : 'Não foi possível acessar os dados locais. Verifique se o servidor está aberto.';
}
