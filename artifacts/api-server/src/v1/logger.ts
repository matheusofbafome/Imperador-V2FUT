// G5 — Logs estruturados: uma linha JSON por evento em stdout (funciona igual no processo local, atrás
// de proxy e na Vercel Function). Nunca registra corpo, cookies, tokens, cabeçalhos de autenticação,
// parâmetros de consulta nem identificadores de registro (UUIDs viram ":id"). No modo hospedado o IP só
// aparece como HMAC-SHA-256 (chave derivada de V1_SECRET_KEY); no local, não aparece.
// Cada pedido recebe um id de correlação devolvido em `X-Request-Id`.
import { createHmac, hkdfSync, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface LogSink {
  write(line: string): void;
}
export interface RequestLogger {
  /** Inicia o rastro do pedido; a linha é escrita quando a resposta termina. */
  begin(request: IncomingMessage, response: ServerResponse, client: string | null): RequestTrace;
}
export interface RequestTrace {
  readonly id: string;
  /** Erro inesperado (não de domínio): registra só o tipo e o código técnico, nunca a mensagem. */
  fail(error: unknown): void;
}

const UUID = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g;
const INCOMING_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** Caminho sem consulta e sem identificadores (UUIDs e números longos viram ":id"). */
export function routeLabel(rawUrl: string | undefined): string {
  const path = (rawUrl ?? '').split('?')[0].split('#')[0].slice(0, 200);
  return path
    .replace(UUID, ':id')
    .split('/')
    .map((part) => (/^\d{4,}$/.test(part) || part.length > 48 ? ':id' : part))
    .join('/');
}

export function createRequestLogger(
  options: { secretKey?: Buffer; sink?: LogSink; clock?: () => Date; mode?: 'local' | 'hosted' } = {},
): RequestLogger {
  const sink = options.sink ?? { write: (line: string) => process.stdout.write(line) };
  const clock = options.clock ?? (() => new Date());
  const key = options.secretKey ? Buffer.from(hkdfSync('sha256', options.secretKey, Buffer.alloc(0), 'imperador-v1:log-client', 32)) : null;
  const emit = (entry: Record<string, unknown>) => sink.write(`${JSON.stringify(entry)}\n`);
  return {
    begin(request, response, client) {
      const incoming = request.headers['x-request-id'];
      const id = typeof incoming === 'string' && INCOMING_ID.test(incoming) ? incoming : randomUUID();
      if (!response.headersSent) response.setHeader('X-Request-Id', id);
      const started = process.hrtime.bigint();
      let failure: Record<string, unknown> | undefined;
      const base = {
        id,
        method: typeof request.method === 'string' && /^[A-Z]{3,7}$/.test(request.method) ? request.method : 'OTHER',
        route: routeLabel(request.url),
        ...(options.mode ? { mode: options.mode } : {}),
        ...(key && client ? { client: createHmac('sha256', key).update(client).digest('hex').slice(0, 32) } : {}),
      };
      let done = false;
      const finish = (aborted: boolean) => {
        if (done) return;
        done = true;
        const status = response.statusCode;
        emit({
          ts: clock().toISOString(),
          level: failure || status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
          msg: aborted ? 'request.aborted' : 'request',
          ...base,
          status,
          ms: Number((process.hrtime.bigint() - started) / 1000n) / 1000,
          ...(failure ? { error: failure } : {}),
        });
      };
      response.once('finish', () => finish(false));
      response.once('close', () => finish(!response.writableFinished));
      return {
        id,
        fail(error) {
          const name = error instanceof Error ? error.name : typeof error;
          const code = (error as { code?: unknown })?.code;
          failure = { type: /^[A-Za-z]{1,40}$/.test(name) ? name : 'Error', ...(typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code) ? { code } : {}) };
        },
      };
    },
  };
}
