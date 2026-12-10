// G5 — Harness PostgreSQL pelo protocolo real (sem servidor PostgreSQL instalado, sem rede externa).
// Um PGlite (em memória) fica atrás de `@electric-sql/pglite-socket`; a aplicação conecta com o driver
// `pg` REAL por TCP em 127.0.0.1, exatamente como faria com um PostgreSQL gerenciado (sem TLS: loopback).
//
// Duas formas:
//   - startPgSocket({ port }) → um banco, devolve DATABASE_URL (reutilizável pela G7 e por scripts).
//   - startPgRouter({ ports }) → vários bancos numa única porta TCP: o roteador lê a mensagem de
//     partida do protocolo (StartupMessage), escolhe a instância PGlite pelo nome do banco e repassa os
//     bytes sem alterá-los para o PGLiteSocketServer daquela instância (pipe nomeado/socket local).
//
// Limitações conhecidas (documentadas em docs/Hospedagem.md): o PGlite tem UMA sessão de backend; as
// conexões do pool são multiplexadas pela fila do pglite-socket (transações isoladas por fila, não por
// MVCC) e advisory locks de sessão são reentrantes entre conexões (não provam exclusão entre instâncias).
// Portas: G5 usa 8781–8785; G7 usa 8786–8789. Nunca 8761/8762 (servidor oficial).
import { createServer, connect, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

export const G5_PORTS = [8781, 8782, 8783, 8784, 8785] as const;
const FORBIDDEN_PORTS = new Set([8761, 8762]);
const SSL_REQUEST = 80877103;
const PROTOCOL_V3 = 196608;

export interface PgSocketHandle {
  /** postgresql://postgres@127.0.0.1:<porta>/postgres?sslmode=disable (sem senha: harness local). */
  url: string;
  port: number;
  /** Instância PGlite por trás do socket (para conferências diretas nos testes). */
  db: PGlite;
  stop(): Promise<void>;
}

function assertPort(port: number) {
  if (FORBIDDEN_PORTS.has(port)) throw new Error(`Porta ${port} reservada ao servidor oficial: proibida no harness.`);
}

function harnessUrl(port: number, database = 'postgres', applicationName = 'imperador-v1-harness') {
  return `postgresql://postgres@127.0.0.1:${port}/${encodeURIComponent(database)}?sslmode=disable&application_name=${applicationName}`;
}

async function listenFirst<T>(ports: readonly number[], attempt: (port: number) => Promise<T>): Promise<T> {
  let last: unknown;
  for (const port of ports) {
    assertPort(port);
    try {
      return await attempt(port);
    } catch (error) {
      last = error;
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    }
  }
  throw new Error(`Nenhuma porta livre em ${ports.join(', ')} (${(last as Error)?.message ?? 'sem detalhe'}).`);
}

/**
 * Sobe um PGlite em memória (ou o informado) atrás do pglite-socket na primeira porta livre e devolve
 * a DATABASE_URL para o driver `pg`. Uso típico (G7): `const h = await startPgSocket({ ports: [8786] })`.
 */
export async function startPgSocket(
  options: { port?: number; ports?: readonly number[]; db?: PGlite; maxConnections?: number } = {},
): Promise<PgSocketHandle> {
  const db = options.db ?? (await PGlite.create());
  const ports = options.ports ?? (options.port ? [options.port] : G5_PORTS);
  try {
    return await listenFirst(ports, async (port) => {
      const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: options.maxConnections ?? 12 });
      await server.start();
      return {
        url: harnessUrl(port),
        port,
        db,
        async stop() {
          await server.stop();
          if (!options.db) await db.close();
        },
      };
    });
  } catch (error) {
    if (!options.db) await db.close();
    throw error;
  }
}

// ---------------------------------------------------------------- roteador multi-banco

interface Instance {
  name: string;
  db: PGlite;
  server: PGLiteSocketServer;
  endpoint: string;
  refs: number;
}

export interface PgRouterHandle {
  port: number;
  /** Abre (ou reabre, preservando os dados) o banco associado à chave e devolve a URL e a liberação. */
  acquire(key: string): Promise<{ url: string; release(): Promise<void> }>;
  /** Quantas instâncias PGlite estão vivas (para testes de vazamento). */
  liveInstances(): number;
  stop(): Promise<void>;
}

function localEndpoint(name: string) {
  return process.platform === 'win32'
    ? `\\\\.\\pipe\\imperador-v1-harness-${process.pid}-${name}`
    : join(tmpdir(), `imperador-v1-harness-${process.pid}-${name}.sock`);
}

/** Lê o nome do banco da StartupMessage (protocolo 3.0). null = mensagem ainda incompleta. */
export function startupDatabase(buffer: Buffer): { database: string; length: number } | null | 'invalid' {
  if (buffer.length < 8) return null;
  const length = buffer.readInt32BE(0);
  if (buffer.readInt32BE(4) !== PROTOCOL_V3 || length < 8 || length > 10_000) return 'invalid';
  if (buffer.length < length) return null;
  const parts = buffer.subarray(8, length - 1).toString('utf8').split('\0');
  const params: Record<string, string> = {};
  for (let i = 0; i + 1 < parts.length; i += 2) params[parts[i]] = parts[i + 1];
  return { database: params.database ?? params.user ?? '', length };
}

/**
 * Um roteador TCP numa porta G5 que entrega cada conexão à instância PGlite do banco pedido.
 * Instâncias sem conexões são encerradas e o conteúdo fica guardado (dumpDataDir) para a reabertura.
 */
export async function startPgRouter(options: { ports?: readonly number[] } = {}): Promise<PgRouterHandle> {
  const instances = new Map<string, Instance>();
  const saved = new Map<string, File | Blob>();
  const keys = new Map<string, string>();
  const sockets = new Set<Socket>();
  let sequence = 0;

  const route = (client: Socket) => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => client.destroy());
    let buffer = Buffer.alloc(0);
    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length >= 8 && buffer.readInt32BE(0) === 8 && buffer.readInt32BE(4) === SSL_REQUEST) {
        client.write('N'); // sem TLS no loopback do harness
        buffer = buffer.subarray(8);
      }
      const parsed = startupDatabase(buffer);
      if (parsed === null) return;
      client.off('data', onData);
      const instance = parsed === 'invalid' ? undefined : instances.get(parsed.database);
      if (!instance) {
        client.destroy();
        return;
      }
      client.pause();
      const upstream = connect(instance.endpoint);
      sockets.add(upstream);
      upstream.on('close', () => {
        sockets.delete(upstream);
        client.destroy();
      });
      upstream.on('error', () => client.destroy());
      client.on('close', () => upstream.destroy());
      upstream.once('connect', () => {
        upstream.write(buffer);
        client.pipe(upstream);
        upstream.pipe(client);
        client.resume();
      });
    };
    client.on('data', onData);
  };

  const server: Server = createServer(route);
  const port = await listenFirst(options.ports ?? G5_PORTS, (candidate) =>
    new Promise<number>((resolve, reject) => {
      server.once('error', reject);
      server.listen(candidate, '127.0.0.1', () => {
        server.off('error', reject);
        resolve(candidate);
      });
    }),
  );
  server.unref();

  const close = async (instance: Instance) => {
    instances.delete(instance.name);
    await instance.server.stop();
    saved.set(instance.name, await instance.db.dumpDataDir('none'));
    await instance.db.close();
    if (process.platform !== 'win32') await rm(instance.endpoint, { force: true });
  };

  return {
    port,
    async acquire(key) {
      let name = keys.get(key);
      if (!name) {
        name = `h${++sequence}_${randomBytes(3).toString('hex')}`;
        keys.set(key, name);
      }
      let instance = instances.get(name);
      if (!instance) {
        const dump = saved.get(name);
        const db = await PGlite.create(dump ? { loadDataDir: dump } : {});
        const endpoint = localEndpoint(name);
        const socketServer = new PGLiteSocketServer({ db, path: endpoint, maxConnections: 12 });
        await socketServer.start();
        instance = { name, db, server: socketServer, endpoint, refs: 0 };
        instances.set(name, instance);
      }
      instance.refs += 1;
      const held = instance;
      let released = false;
      return {
        url: harnessUrl(port, name),
        async release() {
          if (released) return;
          released = true;
          held.refs -= 1;
          if (held.refs === 0 && instances.get(held.name) === held) await close(held);
        },
      };
    },
    liveInstances: () => instances.size,
    async stop() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      for (const instance of [...instances.values()]) await close(instance);
      saved.clear();
    },
  };
}
