import { createServer } from "node:http";
import { fileURLToPath } from 'node:url';
import { createFrontendHandler } from './frontend-static';
import type { AddressInfo } from "node:net";
import { logger } from "./lib/logger";
import { createRequestHandler } from "./v1/app";
import { ConfigError, loadServerConfig } from "./v1/config";
import { describeTarget } from "./v1/db-driver";
import { createHostedAuth } from "./v1/hosted-auth";
import { createRequestLogger } from "./v1/logger";
import { createStore } from "./v1/store";
import { runScheduledWork } from "./v1/notices";
import { createDiskObjectStorage, localLibraryFilesDir } from "./v1/library-files-storage";
import { runLibraryFileMaintenance } from "./v1/library-files";
import { handleMcpRequest } from "./v1/mcp";
import { createMultiUserManager } from "./v1/multi-user";

const rawPort = process.env["PORT"];
if (!rawPort) {
  throw new Error("PORT environment variable is required but was not provided.");
}
const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Local execution binds only to loopback; hosted configuration validates database and auth.
const effectiveEnv: Record<string, string | undefined> = { ...process.env };
if ((effectiveEnv.V1_MODE ?? 'local') === 'local') {
  effectiveEnv.V1_WEB_ORIGIN ||= `http://127.0.0.1:${port}`;
}
effectiveEnv.V1_API_PORT = String(port);

// Normalize Replit-injected DATABASE_URL in deployments (e.g. Neon sslmode=require / channel_binding).
if (effectiveEnv.DATABASE_URL && (effectiveEnv.REPLIT_DEPLOYMENT || effectiveEnv.REPL_ID)) {
  try {
    const dbUrl = new URL(effectiveEnv.DATABASE_URL);
    for (const key of [...dbUrl.searchParams.keys()]) {
      if (!['sslmode', 'sslrootcert', 'application_name'].includes(key)) {
        dbUrl.searchParams.delete(key);
      }
    }
    const isInternal = ['127.0.0.1', 'localhost', '::1', '[::1]', 'helium'].includes(dbUrl.hostname);
    const sslmode = dbUrl.searchParams.get('sslmode');
    if (!isInternal && (!sslmode || sslmode === 'require' || sslmode === 'prefer')) {
      dbUrl.searchParams.set('sslmode', 'verify-full');
    }
    effectiveEnv.DATABASE_URL = dbUrl.toString();
  } catch {
    // Let loadServerConfig report invalid DATABASE_URL cleanly.
  }
}

let config;
try {
  config = loadServerConfig(effectiveEnv, fileURLToPath(new URL('../../../private/imperador-v2-data/', import.meta.url)));
} catch (error) {
  if (error instanceof ConfigError) {
    logger.error({ err: error }, error.message);
    process.exit(1);
  }
  throw error;
}

if (config.hosted) {
  effectiveEnv.MCP_PUBLIC_ORIGIN ||= config.hosted.publicOrigin;
  process.env.MCP_PUBLIC_ORIGIN ||= config.hosted.publicOrigin;
}

for (const warning of config.warnings) {
  logger.warn({ warning }, "Server config warning");
}

const useDatabaseSerialization =
  config.database.kind === 'postgres' && Boolean(effectiveEnv.REPLIT_DEPLOYMENT);
const store = await createStore({
  database: config.database,
  ...(useDatabaseSerialization
    ? { serialization: 'database' as const, instanceLock: 'none' as const }
    : {}),
});
const multiUser = await createMultiUserManager({ primaryStore: store, baseDatabase: config.database });
let hosted: Parameters<typeof createRequestHandler>[0]["hosted"];

try {
  if (config.hosted) {
    const auth = createHostedAuth(store, {
      secretKey: config.hosted.secretKey,
      sessionIdleMinutes: config.hosted.sessionIdleMinutes,
      sessionAbsoluteHours: config.hosted.sessionAbsoluteHours,
      requireMfa: config.hosted.requireMfa,
    });
    const created = await auth.bootstrap(config.hosted.initialPasswordHash);
    if (created === "created") {
      logger.info("Credencial humana inicial registrada.");
    }
    hosted = {
      auth,
      publicOrigin: config.hosted.publicOrigin,
      trustProxy: config.hosted.trustProxy,
    };
  }
} catch (error) {
  await store.close();
  throw error;
}

const filesDir = localLibraryFilesDir(
  effectiveEnv,
  config.database as { kind: string; dataDir?: string },
);
const objectStorage = filesDir ? createDiskObjectStorage(filesDir) : undefined;

const server = createServer();
const frontend = createFrontendHandler(fileURLToPath(new URL('../../imperador-cockpit/dist/public/', import.meta.url)));
const v1Handler = createRequestHandler(
  {
    store,
    multiUser,
    webOrigin: config.webOrigin,
    agentPublicOrigin: config.agentPublicOrigin,
    mcpPublicOrigin: effectiveEnv.MCP_PUBLIC_ORIGIN,
    hosted,
    objectStorage,
    requestLog:
      config.hosted || effectiveEnv.V1_LOG_REQUESTS === "true"
        ? createRequestLogger({ secretKey: config.hosted?.secretKey, mode: config.mode })
        : undefined,
  },
  { localPort: () => (server.address() as AddressInfo)?.port ?? port },
);

server.on("request", (req, res) => {
  if (req.method === "GET" && (req.url === "/api/healthz" || req.url === "/healthz")) {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }
  const reqPath = (req.url ?? "").split("?")[0];
  const userMcpMatch = /^\/api\/mcp\/u\/([a-z0-9-]+)$/.exec(reqPath);
  if (reqPath === "/api/mcp" || userMcpMatch) {
    void (async () => {
      const authHeader = req.headers.authorization;
      const bearerToken = authHeader ? /^Bearer ([A-Za-z0-9_-]+)$/.exec(authHeader)?.[1] : undefined;
      const target = await multiUser.resolveMcpTarget({
        slug: userMcpMatch?.[1],
        bearerToken,
      });
      if (!target) {
        res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32004, message: "Conta MCP não encontrada." } }));
        return;
      }
      await handleMcpRequest(req, res, target.store);
    })().catch((err) => {
      logger.error({ err }, "Erro inesperado no servidor MCP.");
      if (!res.writableEnded) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Erro interno no servidor MCP." } }));
      }
    });
    return;
  }
  void frontend(req,res).then(handled=>{if(!handled)v1Handler(req,res);}).catch(()=>{
    if(!res.headersSent)res.writeHead(500,{'Content-Type':'text/plain; charset=utf-8'});
    res.end('Não foi possível carregar a interface.');
  });
});

server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;
server.maxHeadersCount = 50;
server.on("close", () => v1Handler.dispose());

const filesTick = setInterval(() => {
  if (objectStorage) {
    void runLibraryFileMaintenance(store, objectStorage).catch((err) =>
      logger.error({ err }, "Não foi possível esvaziar a lixeira de arquivos."),
    );
  }
}, 60 * 60_000);
filesTick.unref();

let reconciling = false;
const tick = setInterval(async () => {
  if (reconciling) return;
  reconciling = true;
  try {
    await runScheduledWork(store);
  } catch (err) {
    logger.error({ err }, "Não foi possível atualizar acompanhamentos e avisos.");
  } finally {
    reconciling = false;
  }
}, 60_000);
tick.unref();

let ending: Promise<void> | undefined;
async function shutdown() {
  clearInterval(tick);
  clearInterval(filesTick);
  ending ??= (async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await multiUser.close();
    await store.close();
    process.exit(0);
  })();
  await ending;
}

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});

process.on('message', (message) => {
  if (typeof message === 'object' && message !== null && 'type' in message && message.type === 'shutdown') void shutdown();
});
server.listen(port, config.mode === "hosted" || Boolean(process.env.REPLIT_DEPLOYMENT) ? "0.0.0.0" : "127.0.0.1", () => {
  logger.info(
    { port, mode: config.mode, database: describeTarget(config.database) },
    "Imperador V2 API Server listening",
  );
  process.send?.({ type: "ready", port });
});
