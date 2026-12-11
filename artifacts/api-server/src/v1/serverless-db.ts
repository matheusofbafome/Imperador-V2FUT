// G7 — Peças de banco do modo serverless (Vercel Functions + PostgreSQL gerenciado).
// Ficam fora de store.ts (hub) para que o hub tenha apenas as linhas de ligação.
//
// 1. Serialização entre instâncias: no processo contínuo, a fila em memória da store serializa tudo.
//    Com várias instâncias efêmeras, cada transação passa a tomar `pg_advisory_xact_lock(<chave fixa>)`
//    como PRIMEIRO comando. O bloqueio é liberado automaticamente no COMMIT/ROLLBACK, então não há
//    bloqueio "esquecido" quando uma instância morre. Leituras de comando único (`db.query`) não tomam o
//    bloqueio: cada comando já enxerga um retrato consistente do banco.
// 2. Verificação de schema: o serverless NÃO migra na partida (partidas a frio concorrentes); recusa
//    com mensagem clara quando `schema_version` não é a esperada. A migração é um passo separado
//    (`scripts/migrate.mjs`), com backup antes.
import type { SqlDatabase } from './db-driver';

/**
 * Chave do bloqueio por transação. Diferente de INSTANCE_LOCK_KEY (db-driver.ts) de propósito: as duas
 * chaves compartilham o espaço de advisory locks e uma instância de processo contínuo apontada para o
 * mesmo banco não pode travar as Functions indefinidamente.
 */
export const TRANSACTION_LOCK_KEY = 1_231_906_866; // "Imp2"

/**
 * Versão de schema que esta aplicação exige. Precisa acompanhar a última migração registrada em
 * store.ts; `tests/g7-serverless-db.test.ts` falha se divergir do diretório `database/`.
 */
export const EXPECTED_SCHEMA_VERSION = 73;

export type SerializationMode = 'process' | 'database';
export type MigrationMode = 'apply' | 'verify';

/** Envolve o banco para que toda transação comece pelo advisory lock por transação. */
export function withDatabaseSerialization(
  db: SqlDatabase,
  lockKey: number = TRANSACTION_LOCK_KEY,
): SqlDatabase {
  return {
    kind: db.kind,
    query: (sql, params) => db.query(sql, params),
    transaction: (fn) =>
      db.transaction(async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock($1)', [lockKey]);
        return fn(tx);
      }),
    close: () => db.close(),
  };
}

/** Deriva uma chave determinística de advisory lock por schema (public preserva TRANSACTION_LOCK_KEY). */
export function lockKeyForSchema(schema?: string): number {
  if (!schema || schema === 'public') return TRANSACTION_LOCK_KEY;
  let hash = 2166136261;
  for (let i = 0; i < schema.length; i++) {
    hash ^= schema.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = (hash >>> 1) || 1;
  return positive === TRANSACTION_LOCK_KEY ? positive + 1 : positive;
}

export class SchemaNotReadyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchemaNotReadyError';
  }
}

/** Modo `verify`: confere sem alterar nada. Lança SchemaNotReadyError com orientação em pt-BR. */
export async function verifySchemaCurrent(db: SqlDatabase, expected = EXPECTED_SCHEMA_VERSION): Promise<number> {
  const schema = await db.query<{ name: string | null }>(
    "SELECT to_regclass(format('%I.schema_version', current_schema()))::text AS name",
  );
  if (!schema.rows[0]?.name)
    throw new SchemaNotReadyError(
      'O banco ainda não tem o schema da V1. No modo serverless as migrações não rodam na partida: faça o backup e aplique-as com "node --import tsx scripts/migrate.mjs --confirm-apply" antes do deploy.',
    );
  const row = await db.query<{ version: number }>('SELECT version FROM schema_version WHERE singleton = true');
  const version = Number(row.rows[0]?.version);
  if (!Number.isInteger(version))
    throw new SchemaNotReadyError('Não foi possível ler schema_version. A abertura foi interrompida.');
  if (version < expected)
    throw new SchemaNotReadyError(
      `O schema do banco está na versão ${version}, mas esta aplicação exige a ${expected}. Faça o backup e rode "node --import tsx scripts/migrate.mjs --confirm-apply" antes de publicar esta versão.`,
    );
  if (version > expected)
    throw new SchemaNotReadyError(
      `O schema do banco (versão ${version}) é mais novo que esta aplicação (versão ${expected}). Publique a versão correspondente da aplicação.`,
    );
  return version;
}
