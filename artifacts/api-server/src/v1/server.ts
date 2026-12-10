import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { ConfigError, loadServerConfig } from './config';
import { describeTarget } from './db-driver';
import { createHostedAuth } from './hosted-auth';
import { createRequestLogger } from './logger';
import { createStore } from './store';
import { runScheduledWork } from './notices';
import { createDiskObjectStorage, localLibraryFilesDir } from './library-files-storage';
import { runLibraryFileMaintenance } from './library-files';

// Item 6: toda a configuração passa pela validação centralizada (config.ts). Modo local por padrão.
let config;
try {
  config = loadServerConfig(
    process.env,
    fileURLToPath(new URL('../../../../private/imperador-v1-data', import.meta.url)),
  );
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
for (const warning of config.warnings) console.warn(`Aviso: ${warning}`);
const port = config.port;
const store = await createStore({ database: config.database });
let hosted: Parameters<typeof createApp>[0]['hosted'];
try {
  if (config.hosted) {
    const auth = createHostedAuth(store, {
      secretKey: config.hosted.secretKey,
      sessionIdleMinutes: config.hosted.sessionIdleMinutes,
      sessionAbsoluteHours: config.hosted.sessionAbsoluteHours,
      requireMfa: config.hosted.requireMfa,
    });
    const created = await auth.bootstrap(config.hosted.initialPasswordHash);
    if (created === 'created')
      console.info('Credencial humana inicial registrada. Remova V1_HOSTED_INITIAL_PASSWORD_HASH do ambiente.');
    else if (config.hosted.initialPasswordHash)
      console.warn('Aviso: V1_HOSTED_INITIAL_PASSWORD_HASH foi ignorado (credencial já existe). Remova-o do ambiente.');
    hosted = { auth, publicOrigin: config.hosted.publicOrigin, trustProxy: config.hosted.trustProxy };
  }
} catch (error) {
  await store.close();
  throw error;
}
// G3: arquivos privados da Biblioteca em disco, fora do repositório (ver library-files-storage.ts).
const filesDir = localLibraryFilesDir(process.env, config.database as { kind: string; dataDir?: string });
const objectStorage = filesDir ? createDiskObjectStorage(filesDir) : undefined;
const server = createApp({
  store,
  webOrigin: config.webOrigin,
  agentPublicOrigin: config.agentPublicOrigin,
  hosted,
  objectStorage,
  // G5: logs JSON por linha em stdout; sempre no hospedado, no local só com V1_LOG_REQUESTS=true.
  requestLog:
    config.hosted || process.env.V1_LOG_REQUESTS === 'true'
      ? createRequestLogger({ secretKey: config.hosted?.secretKey, mode: config.mode })
      : undefined,
});
const filesTick = setInterval(() => {
  if (objectStorage)
    void runLibraryFileMaintenance(store, objectStorage).catch(() =>
      console.error('Não foi possível esvaziar a lixeira de arquivos. Nova tentativa no próximo ciclo.'),
    );
}, 60 * 60_000);
filesTick.unref();
let reconciling = false;
const tick = setInterval(async () => {
  if (reconciling) return;
  reconciling = true;
  try {
    // G1: mesma função da rota de Cron hospedada (reconciliação + avisos, idempotente).
    await runScheduledWork(store);
  } catch {
    console.error('Não foi possível atualizar acompanhamentos e avisos. Nova tentativa no próximo ciclo.');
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
    if (process.connected) process.disconnect?.();
  })();
  await ending;
}

try {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    // Sempre loopback: no modo hospedado, o proxy TLS no mesmo host/pod encaminha para cá.
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
  process.on('message', (message) => {
    if (
      typeof message === 'object' &&
      message !== null &&
      'type' in message &&
      message.type === 'shutdown'
    )
      void shutdown();
  });
  process.on('disconnect', () => {
    void shutdown();
  });
  if (config.mode === 'hosted')
    console.info(
      `API V1 (modo hospedado) em http://127.0.0.1:${port} atrás do proxy TLS de ${config.webOrigin}; banco: ${describeTarget(config.database)}`,
    );
  else console.info(`API local da V1 disponível em http://127.0.0.1:${port}`);
  if (process.send) process.send({ type: 'ready', port });
} catch (error) {
  await store.close();
  throw error;
}
