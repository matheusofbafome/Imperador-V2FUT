// Item 6 — Camada de driver do banco. PGlite (padrão, local) ou PostgreSQL gerenciado (DATABASE_URL).
// O restante da aplicação continua a enxergar a interface de Transaction do PGlite (query/exec);
// o adaptador PostgreSQL implementa exatamente essa superfície. As migrações rodam pelo mesmo caminho.
// O pacote `pg` NÃO é dependência do projeto: é carregado por import dinâmico e, se ausente, a abertura
// falha com mensagem clara. O teste real contra PostgreSQL é etapa de homologação (docs/Hospedagem.md).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, open, readFile, realpath, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PGlite, type Results, type Transaction } from '@electric-sql/pglite';

export interface SqlDatabase {
  readonly kind: 'pglite' | 'postgres';
  query<T>(sql: string, params?: unknown[]): Promise<Results<T>>;
  transaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface PostgresTls {
  /** Sempre true quando TLS está ativo: o certificado do servidor é verificado. */
  rejectUnauthorized: true;
  /** PEM da autoridade certificadora (DATABASE_SSL_CA_FILE ou sslrootcert). */
  ca?: string;
  /** verify-full confere também o nome do host; verify-ca só a cadeia. */
  checkHostname: boolean;
}

export type DatabaseTarget =
  | { kind: 'pglite'; dataDir: string }
  | {
      kind: 'postgres';
      host: string;
      port: number;
      database: string;
      user: string;
      password: string;
      tls: PostgresTls | null;
      poolMax: number;
      applicationName: string;
      /** Schema PostgreSQL dedicado (ex.: imperador_auth ou tenant_<id>). Padrão: public. */
      schema?: string;
    };

export interface OpenedDatabase {
  db: SqlDatabase;
  /** Libera o bloqueio de instância (arquivo no PGlite, advisory lock no PostgreSQL). */
  release(): Promise<void>;
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const ALLOWED_PARAMS = new Set(['sslmode', 'sslrootcert', 'application_name']);

/** Valida DATABASE_URL. Nunca inclui a senha em mensagens de erro. */
export function parsePostgresUrl(
  value: string,
  options: { requireTls: boolean; caFile?: string; poolMax?: number },
): Extract<DatabaseTarget, { kind: 'postgres' }> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('DATABASE_URL não é uma URL válida (o valor não é exibido).');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:')
    throw new Error('DATABASE_URL deve começar com postgres:// ou postgresql://.');
  if (!url.hostname) throw new Error('DATABASE_URL deve informar o host do PostgreSQL.');
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!database || database.includes('/')) throw new Error('DATABASE_URL deve informar um único banco de dados.');
  if (!url.username) throw new Error('DATABASE_URL deve informar o usuário (papel dedicado à V1, sem superusuário).');
  for (const key of url.searchParams.keys())
    if (!ALLOWED_PARAMS.has(key))
      throw new Error(`DATABASE_URL contém o parâmetro não suportado "${key}". Use apenas sslmode, sslrootcert e application_name.`);
  const sslmode = url.searchParams.get('sslmode') ?? (options.requireTls ? '' : 'disable');
  const isReplitInternal =
    Boolean(process.env.REPL_ID || process.env.REPLIT_DEPLOYMENT) && url.hostname === 'helium';
  const loopback = LOOPBACK.has(url.hostname) || isReplitInternal;
  let tls: PostgresTls | null;
  if (sslmode === 'verify-full' || sslmode === 'verify-ca') {
    const caPath = options.caFile ?? url.searchParams.get('sslrootcert') ?? undefined;
    let ca: string | undefined;
    if (caPath) {
      try {
        ca = readFileSync(caPath, 'utf8');
      } catch {
        throw new Error('Não foi possível ler o certificado da autoridade (DATABASE_SSL_CA_FILE/sslrootcert).');
      }
      if (!ca.includes('-----BEGIN CERTIFICATE-----'))
        throw new Error('O arquivo da autoridade certificadora não contém um certificado PEM.');
    }
    tls = { rejectUnauthorized: true, ca, checkHostname: sslmode === 'verify-full' };
  } else if (sslmode === 'disable' && !options.requireTls && loopback) {
    tls = null;
  } else if (options.requireTls) {
    throw new Error(
      'DATABASE_URL deve usar sslmode=verify-full (recomendado) ou verify-ca no modo hospedado: TLS com verificação do certificado do servidor.',
    );
  } else {
    throw new Error(
      'Fora do loopback, DATABASE_URL exige sslmode=verify-full ou verify-ca. sslmode=disable só é aceito para PostgreSQL local (127.0.0.1).',
    );
  }
  const port = url.port ? Number(url.port) : 5432;
  return {
    kind: 'postgres',
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port,
    database,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    tls,
    poolMax: options.poolMax ?? 10,
    applicationName: url.searchParams.get('application_name') ?? 'imperador-v1',
  };
}

/** Descrição segura para logs (sem usuário/senha). */
export function describeTarget(target: DatabaseTarget): string {
  return target.kind === 'pglite'
    ? 'PGlite local'
    : `PostgreSQL ${target.host}:${target.port}/${target.database} (TLS ${target.tls ? (target.tls.checkHostname ? 'verify-full' : 'verify-ca') : 'desligado, loopback'})`;
}

/**
 * G7 — `instanceLock`: 'session' (padrão) mantém o advisory lock de sessão que garante uma única
 * instância escritora no PostgreSQL. 'none' é só para o modo serverless, em que várias instâncias
 * convivem e a serialização é feita por transação no banco (store `serialization: 'database'`).
 * O PGlite mantém sempre o bloqueio por arquivo.
 */
export type InstanceLockMode = 'session' | 'none';

export async function openDatabase(
  target: DatabaseTarget,
  options: { loadPg?: () => Promise<PgModule>; instanceLock?: InstanceLockMode } = {},
): Promise<OpenedDatabase> {
  if (target.kind === 'pglite' && pgliteRedirect)
    return openRedirected(target.dataDir, pgliteRedirect, options.loadPg ?? loadPgModule);
  return target.kind === 'pglite'
    ? openPglite(target.dataDir)
    : openPostgres(target, options.loadPg ?? loadPgModule, options.instanceLock ?? 'session');
}

/**
 * G5 — Somente para o harness de testes (tests/pg/preload.ts): redireciona as aberturas "PGlite local"
 * para um PostgreSQL acessado pelo driver `pg` REAL (PGlite atrás de pglite-socket). Nunca é ligado
 * pela configuração do servidor nem por variável de ambiente; sem a chamada, nada muda.
 */
export type PgliteRedirect = (dataDir: string) => Promise<{ url: string; release(): Promise<void> }>;
let pgliteRedirect: PgliteRedirect | undefined;
export function setPgliteRedirectForTests(redirect: PgliteRedirect | undefined) {
  pgliteRedirect = redirect;
}

async function openRedirected(
  dataDir: string,
  redirect: PgliteRedirect,
  loadPg: () => Promise<PgModule>,
): Promise<OpenedDatabase> {
  if (!dataDir || dataDir.includes('://')) throw new Error('Informe um diretório local dedicado para os dados da V1.');
  await mkdir(resolve(dataDir), { recursive: true });
  const lease = await redirect(await realpath(resolve(dataDir)));
  let opened: OpenedDatabase;
  try {
    opened = await openPostgres(parsePostgresUrl(lease.url, { requireTls: false }), loadPg);
  } catch (error) {
    await lease.release();
    throw error;
  }
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      try {
        await opened.db.close();
      } finally {
        await lease.release();
      }
    })());
  return { db: { ...opened.db, close }, release: close };
}

// ---------------------------------------------------------------- PGlite (padrão)

async function openPglite(dataDir: string): Promise<OpenedDatabase> {
  if (!dataDir || dataDir.includes('://'))
    throw new Error('Informe um diretório local dedicado para os dados da V1.');
  await mkdir(resolve(dataDir), { recursive: true });
  const directory = await realpath(resolve(dataDir));
  const lockPath = join(directory, '.imperador-v1.lock');
  let lock;
  try {
    lock = await open(lockPath, 'wx', 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(
        'Os dados da V1 já estão abertos ou existe um bloqueio de encerramento incompleto. Feche a outra instância; não remova o bloqueio enquanto ela estiver ativa.',
      );
    }
    throw error;
  }
  const lockContent = JSON.stringify({
    pid: process.pid,
    token: randomUUID(),
    startedAt: new Date().toISOString(),
  });
  try {
    await lock.writeFile(lockContent, 'utf8');
    await lock.sync();
  } catch (error) {
    await lock.close();
    await unlink(lockPath);
    throw error;
  }
  const release = async () => {
    await lock.close();
    if ((await readFile(lockPath, 'utf8').catch(() => '')) === lockContent) await unlink(lockPath);
  };
  try {
    const pg = await PGlite.create(join(directory, 'postgres'), { relaxedDurability: false });
    return { db: wrapPglite(pg), release };
  } catch (error) {
    await release();
    throw error;
  }
}

export function wrapPglite(pg: PGlite): SqlDatabase {
  return {
    kind: 'pglite',
    query: (sql, params) => pg.query(sql, params as any[]),
    transaction: (fn) => pg.transaction(fn),
    close: () => pg.close(),
  };
}

// ---------------------------------------------------------------- PostgreSQL (pg)

/** Subconjunto da interface do pacote `pg` usado aqui (permite um driver falso nos testes). */
export interface PgQueryResult {
  rows: any[];
  rowCount: number | null;
  fields?: { name: string; dataTypeID: number }[];
}
export interface PgClient {
  query(text: string | { text: string; values?: unknown[] }, values?: unknown[]): Promise<PgQueryResult | PgQueryResult[]>;
  release(error?: Error | boolean): void;
}
export interface PgPool {
  connect(): Promise<PgClient>;
  query(config: { text: string; values?: unknown[] }): Promise<PgQueryResult>;
  end(): Promise<void>;
  on?(event: 'error', listener: (error: Error) => void): unknown;
}
export interface PgModule {
  Pool: new (config: Record<string, unknown>) => PgPool;
  types?: { getTypeParser(oid: number, format?: string): (value: string) => unknown };
}

export async function loadPgModule(): Promise<PgModule> {
  try {
    const loaded = (await import('pg')) as { default?: PgModule } & PgModule;
    return loaded.default ?? loaded;
  } catch {
    throw new Error(
      'O driver PostgreSQL ("pg") não está instalado. A instalação exige aprovação: rode "npm install pg" no ambiente hospedado antes de usar DATABASE_URL. Sem DATABASE_URL, a V1 usa o PGlite local.',
    );
  }
}

// Mesmos tipos JS que o PGlite devolve: int8 seguro vira number; date/timestamp viram Date (ISO).
const INT8 = 20;
const DATE = 1082;
const TIMESTAMP = 1114;
const TIMESTAMPTZ = 1184;
export function pgliteCompatibleParser(fallback?: PgModule['types']) {
  return (oid: number, format?: string) => {
    if (oid === INT8)
      return (value: string) => {
        const big = BigInt(value);
        return big < BigInt(Number.MIN_SAFE_INTEGER) || big > BigInt(Number.MAX_SAFE_INTEGER) ? big : Number(big);
      };
    if (oid === DATE || oid === TIMESTAMP || oid === TIMESTAMPTZ)
      return (value: string) => (value === 'infinity' ? Infinity : value === '-infinity' ? -Infinity : new Date(value));
    return fallback ? fallback.getTypeParser(oid, format) : (value: string) => value;
  };
}

/** Chave fixa do advisory lock que garante uma única instância escritora por banco. */
export const INSTANCE_LOCK_KEY = 1_231_906_865; // "Imp1"

function toResults<T>(result: PgQueryResult): Results<T> {
  return {
    rows: result.rows as T[],
    affectedRows: result.rowCount ?? 0,
    fields: (result.fields ?? []).map((f) => ({ name: f.name, dataTypeID: f.dataTypeID })),
  };
}

const SAFE_SCHEMA_NAME = /^[a-z][a-z0-9_]{1,62}$/;

async function openPostgres(
  target: Extract<DatabaseTarget, { kind: 'postgres' }>,
  loadPg: () => Promise<PgModule>,
  instanceLock: InstanceLockMode = 'session',
): Promise<OpenedDatabase> {
  if (target.schema !== undefined && !SAFE_SCHEMA_NAME.test(target.schema)) {
    throw new Error(`Nome de schema PostgreSQL inválido: "${target.schema}".`);
  }
  const pg = await loadPg();
  const getTypeParser = pgliteCompatibleParser(pg.types);
  const pool = new pg.Pool({
    host: target.host,
    port: target.port,
    database: target.database,
    user: target.user,
    password: target.password,
    max: target.poolMax,
    application_name: target.applicationName,
    ...(target.schema ? { options: `-c search_path=${target.schema}` } : {}),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 15_000,
    types: { getTypeParser },
    ssl: target.tls
      ? {
          rejectUnauthorized: true,
          ...(target.tls.ca ? { ca: target.tls.ca } : {}),
          ...(target.tls.checkHostname ? {} : { checkServerIdentity: () => undefined }),
        }
      : false,
  });
  // Erros de conexões ociosas não podem derrubar o processo; a próxima operação falha e é tratada.
  pool.on?.('error', () => console.error('Conexão PostgreSQL ociosa encerrada pelo servidor.'));
  if (target.schema) {
    const schemaClient = await pool.connect();
    try {
      await schemaClient.query(`CREATE SCHEMA IF NOT EXISTS "${target.schema}"`);
      await schemaClient.query(`SET search_path TO "${target.schema}"`);
    } catch (error) {
      schemaClient.release(true);
      await pool.end().catch(() => undefined);
      throw error;
    }
    schemaClient.release();
  }
  let lockClient: PgClient | undefined;
  // G7: com instanceLock 'none' (serverless) nenhuma conexão fica presa ao bloqueio de instância.
  if (instanceLock === 'session') try {
    lockClient = await pool.connect();
    const acquired = (await lockClient.query({ text: 'SELECT pg_try_advisory_lock($1) AS ok', values: [INSTANCE_LOCK_KEY] })) as PgQueryResult;
    if (acquired.rows[0]?.ok !== true)
      throw new Error(
        'Outra instância da V1 já está usando este banco PostgreSQL. Encerre-a antes de iniciar esta (uma única instância escritora por banco).',
      );
  } catch (error) {
    lockClient?.release(true);
    await pool.end().catch(() => undefined);
    throw error;
  }
  const held = lockClient;
  let ended = false;
  const db: SqlDatabase = {
    kind: 'postgres',
    async query<T>(sql: string, params?: unknown[]) {
      return toResults<T>(await pool.query({ text: sql, values: params ?? [] }));
    },
    async transaction<T>(fn: (tx: Transaction) => Promise<T>) {
      const client = await pool.connect();
      let finished = false;
      const tx = {
        async query<R>(sql: string, params?: unknown[]) {
          if (finished) throw new Error('Transação encerrada.');
          return toResults<R>((await client.query({ text: sql, values: params ?? [] })) as PgQueryResult);
        },
        async exec(sql: string) {
          if (finished) throw new Error('Transação encerrada.');
          // Sem parâmetros: protocolo simples, aceita vários comandos e corpos plpgsql ($$...$$).
          const out = await client.query(sql);
          return (Array.isArray(out) ? out : [out]).map((r) => toResults(r));
        },
        async rollback() {
          if (finished) return;
          finished = true;
          await client.query('ROLLBACK');
        },
        get closed() {
          return finished;
        },
        sql() {
          throw new Error('tx.sql não é suportado pelo adaptador PostgreSQL; use tx.query com parâmetros.');
        },
        listen() {
          throw new Error('LISTEN não é suportado pelo adaptador PostgreSQL da V1.');
        },
      } as unknown as Transaction;
      let broken = false;
      try {
        await client.query('BEGIN');
        const value = await fn(tx);
        if (!finished) {
          finished = true;
          await client.query('COMMIT');
        }
        return value;
      } catch (error) {
        if (!finished) {
          finished = true;
          await client.query('ROLLBACK').catch(() => {
            broken = true;
          });
        }
        throw error;
      } finally {
        client.release(broken);
      }
    },
    // Libera o advisory lock antes de encerrar o pool (pool.end aguarda conexões emprestadas).
    async close() {
      if (ended) return;
      ended = true;
      if (held) {
        try {
          await held.query({ text: 'SELECT pg_advisory_unlock($1)', values: [INSTANCE_LOCK_KEY] });
        } catch {
          // A sessão encerrada libera o advisory lock automaticamente.
        }
        held.release();
      }
      await pool.end();
    },
  };
  return { db, release: () => db.close() };
}
