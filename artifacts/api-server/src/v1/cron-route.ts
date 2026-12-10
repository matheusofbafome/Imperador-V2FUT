// G7 — Rota interna do Cron (Vercel Cron → Function). Fora de /api/v1 e fora do contrato do Dot.
// - Caminho fixo: /internal/cron/tick. O Vercel Cron chama com GET (conferir na documentação oficial);
//   POST também é aceito para disparo manual controlado.
// - Só com `Authorization: Bearer <CRON_SECRET>`; comparação em tempo constante (hash SHA-256 dos dois
//   lados + timingSafeEqual). Sem segredo configurado, a rota não existe (404).
// - Executa a MESMA função periódica do servidor contínuo (sem duplicar lógica). Resposta sem dados.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const CRON_PATH = '/internal/cron/tick';

export interface CronRouteOptions {
  /** CRON_SECRET do ambiente; ausente → rota desativada. */
  secret?: string;
  /** Trabalho periódico (ver scheduledWork em serverless.ts). */
  run: () => Promise<unknown>;
  /** Registro sem dados sensíveis (padrão: console.error). */
  log?: (message: string) => void;
}

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

export function bearerMatches(header: string | string[] | undefined, secret: string): boolean {
  if (typeof header !== 'string') return false;
  const match = /^Bearer ([\x21-\x7e]{1,1024})$/.exec(header);
  // Os dois lados viram 32 bytes: o tempo não depende do tamanho nem do conteúdo do valor enviado.
  const provided = digest(match ? match[1] : '');
  const ok = timingSafeEqual(provided, digest(secret));
  return ok && match !== null;
}

function reply(response: ServerResponse, status: number, body: Record<string, string>, extra: Record<string, string> = {}) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(payload),
    ...extra,
  });
  response.end(payload);
}

/** Devolve `true` quando o pedido era da rota de Cron (respondido aqui); `false` para seguir adiante. */
export function createCronRoute({ secret, run, log = (m) => console.error(m) }: CronRouteOptions) {
  let running: Promise<unknown> | null = null;
  return async function cronRoute(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    const path = (request.url ?? '').split('?')[0];
    if (path !== CRON_PATH && !path.startsWith('/internal/')) return false;
    if (path !== CRON_PATH || !secret) {
      reply(response, 404, { code: 'ROUTE_NOT_FOUND', message: 'Este endereço não existe.' });
      return true;
    }
    if (request.method !== 'GET' && request.method !== 'POST') {
      reply(response, 405, { code: 'METHOD_NOT_ALLOWED', message: 'Use GET ou POST.' }, { allow: 'GET, POST' });
      return true;
    }
    if (!bearerMatches(request.headers.authorization, secret)) {
      reply(response, 401, { code: 'INVALID_CREDENTIAL', message: 'Credencial do agendador ausente ou inválida.' });
      return true;
    }
    request.resume(); // descarta corpo eventual sem lê-lo
    // Na mesma instância, disparos sobrepostos aguardam a execução em andamento (sem rodar duas vezes).
    const own = !running;
    running ??= run().finally(() => {
      running = null;
    });
    try {
      await running;
      reply(response, 200, { status: own ? 'ok' : 'ok-em-andamento' });
    } catch {
      log('Cron: não foi possível concluir o trabalho periódico. Nova tentativa no próximo disparo.');
      reply(response, 503, { code: 'CRON_FAILED', message: 'Trabalho periódico não concluído; nova tentativa no próximo disparo.' });
    }
    return true;
  };
}
