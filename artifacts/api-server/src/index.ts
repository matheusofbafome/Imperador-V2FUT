import { createServer } from "node:http";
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

const rawPort = process.env["PORT"];
if (!rawPort) {
  throw new Error("PORT environment variable is required but was not provided.");
}
const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Match original .replit behavior: in local/preview mode, use PGlite at V1_DATA_DIR
// rather than Replit's default DATABASE_URL (which lacks sslmode=verify-full).
const effectiveEnv: Record<string, string | undefined> = { ...process.env };
if ((effectiveEnv.V1_MODE ?? "local") !== "hosted") {
  delete effectiveEnv.DATABASE_URL;
  effectiveEnv.V1_DATA_DIR ||= "/tmp/imperador-v1-replit-preview";
}
effectiveEnv.V1_API_PORT = String(port);

let config;
try {
  config = loadServerConfig(effectiveEnv, "/tmp/imperador-v1-replit-preview");
} catch (error) {
  if (error instanceof ConfigError) {
    logger.error({ err: error }, error.message);
    process.exit(1);
  }
  throw error;
}

for (const warning of config.warnings) {
  logger.warn({ warning }, "Server config warning");
}

const store = await createStore({ database: config.database });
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
const v1Handler = createRequestHandler(
  {
    store,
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
  if (req.url && (req.url === "/api/mcp" || req.url.startsWith("/api/mcp?"))) {
    void handleMcpRequest(req, res, store).catch((err) => {
      logger.error({ err }, "Erro inesperado no servidor MCP.");
      if (!res.writableEnded) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Erro interno no servidor MCP." } }));
      }
    });
    return;
  }
  v1Handler(req, res);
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

server.listen(port, "0.0.0.0", () => {
  logger.info(
    { port, mode: config.mode, database: describeTarget(config.database) },
    "Imperador V1 API Server listening",
  );
});
