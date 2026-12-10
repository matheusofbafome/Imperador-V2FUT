// G7 — Entrada serverless (Vercel Function, runtime Node). Usada por `v1/api/index.ts`.
// - A store é criada UMA vez por instância e reaproveitada nas invocações quentes; sem `listen`.
// - Modo hospedado obrigatório (V1_MODE=hosted, V1_RUNTIME=serverless); PostgreSQL gerenciado com
//   `instanceLock: 'none'` + `serialization: 'database'` (várias instâncias) e `migrations: 'verify'`
//   (a migração é passo separado: scripts/migrate.mjs).
// - Rotas: /internal/cron/tick (cron-route.ts) e /api/* (o mesmo tratamento HTTP do servidor local,
//   via createRequestHandler). Qualquer outra coisa → 404 (o estático é servido pelo Vercel).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequestHandler } from './app';
import type { AtenaProvider } from './atena-openai';
import { ConfigError, loadServerConfig, type ServerConfig } from './config';
import { createCronRoute } from './cron-route';
import type { PgModule } from './db-driver';
import { createHostedAuth } from './hosted-auth';
import { runLibraryFileMaintenance } from './library-files';
import { createRequestLogger } from './logger';
import { runScheduledWork } from './notices';
import type { ObjectStorage } from './object-storage';
import { createStore, type Store } from './store';
import { createSupabaseStorage } from './supabase-storage';

/**
 * Trabalho periódico único: a MESMA função do tick do servidor contínuo (G1, notices.ts —
 * reconciliação + geração de avisos, sem duplicar avisos entre instâncias). Nada é duplicado aqui.
 */
export async function scheduledWork(store: Store): Promise<void> {
  await runScheduledWork(store);
}

export interface ServerlessInstance {
  config: ServerConfig;
  store: Store;
  /** Implementação de arquivos privados (Supabase Storage) quando configurada. LIGAÇÃO G3. */
  objectStorage: ObjectStorage | null;
  handle(request: IncomingMessage, response: ServerResponse): Promise<void>;
  close(): Promise<void>;
}

export interface ServerlessDeps {
  loadPg?: () => Promise<PgModule>;
  atenaProvider?: AtenaProvider;
  clock?: () => Date;
  fetch?: typeof fetch;
  log?: (message: string) => void;
}

const REWRITE_PARAM = 'v1_path';
/** Captura nomeada do vercel.json: a plataforma a anexa à query reescrita e ela nunca é do cliente. */
const CAPTURE_PARAM = 'v1p';

/**
 * O vercel.json reescreve /api/* e /internal/* para a Function `/api/index?v1_path=<caminho original>`.
 * Se a plataforma entregar a URL reescrita, o caminho original é restaurado; se entregar a original, o
 * parâmetro (se houver) é descartado. Só /api/ e /internal/ são aceitos como caminho restaurado.
 */
export function restoreOriginalUrl(rawUrl: string | undefined): string {
  const raw = rawUrl ?? '/';
  if (!raw.startsWith('/') || raw.startsWith('//')) return raw;
  const url = new URL(raw, 'http://function.invalid');
  const original = url.searchParams.get(REWRITE_PARAM);
  url.searchParams.delete(REWRITE_PARAM);
  url.searchParams.delete(CAPTURE_PARAM);
  let pathname = url.pathname;
  if ((pathname === '/api/index' || pathname === '/api') && original !== null) {
    const candidate = original.startsWith('/') ? original : `/${original}`;
    if (!/^\/(api|internal)\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/.test(candidate) || candidate.includes('//') || /(^|\/)\.\.?(\/|$)/.test(candidate))
      return '/api/__caminho-invalido';
    pathname = candidate;
  }
  const query = url.searchParams.toString();
  return `${pathname}${query ? `?${query}` : ''}`;
}

function replyJson(response: ServerResponse, status: number, body: Record<string, string>): void {
  if (response.headersSent) {
    response.end();
    return;
  }
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(payload),
  });
  response.end(payload);
}

/** Resolve quando a resposta termina (o handler HTTP da app não devolve promessa). */
function finished(response: ServerResponse): Promise<void> {
  if (response.writableEnded || response.destroyed) return Promise.resolve();
  return new Promise((resolve) => {
    response.once('finish', resolve);
    response.once('close', resolve);
  });
}

export async function createServerlessInstance(
  env: Record<string, string | undefined> = process.env,
  deps: ServerlessDeps = {},
): Promise<ServerlessInstance> {
  const log = deps.log ?? ((message: string) => console.error(message));
  const config = loadServerConfig(env, '');
  if (config.runtime !== 'serverless' || !config.hosted || config.database.kind !== 'postgres')
    throw new ConfigError(['A entrada serverless exige V1_RUNTIME=serverless, V1_MODE=hosted e DATABASE_URL.']);
  for (const warning of config.warnings) log(`Aviso: ${warning}`);
  const store = await createStore({
    database: config.database,
    serialization: 'database',
    instanceLock: 'none',
    migrations: 'verify',
    loadPg: deps.loadPg,
    atenaProvider: deps.atenaProvider,
    clock: deps.clock,
  });
  try {
    const auth = createHostedAuth(
      store,
      {
        secretKey: config.hosted.secretKey,
        sessionIdleMinutes: config.hosted.sessionIdleMinutes,
        sessionAbsoluteHours: config.hosted.sessionAbsoluteHours,
        requireMfa: config.hosted.requireMfa,
      },
      deps.clock,
    );
    // Idempotente e serializado no banco: partidas a frio simultâneas não duplicam a credencial.
    const created = await auth.bootstrap(config.hosted.initialPasswordHash);
    if (created === 'created')
      log('Credencial humana inicial registrada. Remova V1_HOSTED_INITIAL_PASSWORD_HASH do ambiente.');
    const objectStorage = config.objectStorage
      ? createSupabaseStorage({ ...config.objectStorage, fetch: deps.fetch })
      : null;
    const app = createRequestHandler(
      {
        store,
        hosted: { auth, publicOrigin: config.hosted.publicOrigin, trustProxy: config.hosted.trustProxy },
        ...(objectStorage ? { objectStorage } : {}),
        requestLog: createRequestLogger({ secretKey: config.hosted.secretKey, mode: 'hosted' }),
      },
      {},
    );
    // O mesmo trabalho periódico do servidor contínuo + a manutenção da lixeira de arquivos (G3).
    const cron = createCronRoute({
      secret: config.cronSecret,
      run: async () => {
        await scheduledWork(store);
        if (objectStorage) await runLibraryFileMaintenance(store, objectStorage);
      },
      log,
    });
    return {
      config,
      store,
      objectStorage,
      async handle(request, response) {
        request.url = restoreOriginalUrl(request.url);
        if (await cron(request, response)) return;
        if (!request.url.startsWith('/api/')) {
          replyJson(response, 404, { code: 'ROUTE_NOT_FOUND', message: 'Este endereço não existe.' });
          return;
        }
        const done = finished(response);
        app(request, response);
        await done;
      },
      async close() {
        app.dispose();
        await store.close();
      },
    };
  } catch (error) {
    await store.close().catch(() => undefined);
    throw error;
  }
}

let instance: Promise<ServerlessInstance> | undefined;

/** Handler padrão da Function: instância única por processo, recriada se a criação falhar. */
export async function handleServerless(request: IncomingMessage, response: ServerResponse): Promise<void> {
  let current: ServerlessInstance;
  try {
    instance ??= createServerlessInstance().catch((error) => {
      instance = undefined;
      throw error;
    });
    current = await instance;
  } catch (error) {
    // ConfigError não contém segredos; outros erros podem conter detalhes do driver: só o tipo vai ao log.
    console.error(error instanceof ConfigError || (error as Error)?.name === 'SchemaNotReadyError'
      ? (error as Error).message
      : `Falha ao iniciar a Function da V1 (${(error as Error)?.name ?? 'erro'}).`);
    replyJson(response, 503, {
      code: 'SERVICE_UNAVAILABLE',
      message: 'Serviço temporariamente indisponível. Tente novamente em instantes.',
    });
    return;
  }
  await current.handle(request, response);
}
