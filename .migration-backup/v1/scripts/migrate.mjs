// G7 — Migração separada do deploy (modo serverless não migra na partida).
//
// Uso (na máquina do operador, NUNCA dentro da Function):
//   DATABASE_URL='postgresql://...?...sslmode=verify-full' node --import tsx scripts/migrate.mjs            (só mostra o plano)
//   DATABASE_URL='postgresql://...?...sslmode=verify-full' node --import tsx scripts/migrate.mjs --confirm-apply
//
// ANTES de --confirm-apply: faça e VERIFIQUE o backup do banco (docs/Hospedagem.md, seções 7 e 11).
// As migrações só avançam; a reversão é restaurar o backup num banco novo.
//
// - Lê DATABASE_URL (e DATABASE_SSL_CA_FILE) do ambiente; nunca imprime usuário nem senha.
// - Fora do loopback exige sslmode=verify-full/verify-ca (mesma validação da API).
// - Usa o MESMO caminho de migrações da API (createStore em modo 'apply') com o advisory lock de sessão:
//   duas execuções simultâneas não migram ao mesmo tempo (a segunda é recusada).
// - Imprime a versão antes e depois. Código de saída: 0 ok/nada a fazer, 2 falta confirmação, 1 erro.
import { describeTarget, openDatabase, parsePostgresUrl } from '../apps/api/src/db-driver.ts';
import { EXPECTED_SCHEMA_VERSION } from '../apps/api/src/serverless-db.ts';
import { createStore } from '../apps/api/src/store.ts';
import { BackupError, hashTree, readManifest } from './backup-lib.mjs';

const raw = process.argv.slice(2);
const confirmApply = raw.includes('--confirm-apply');
let verifyBackup;
for (let i = 0; i < raw.length; i += 1) {
  if (raw[i] === '--verify-backup') {
    verifyBackup = raw[i + 1];
    i += 1;
  } else if (raw[i] !== '--confirm-apply') {
    console.error(`Argumento não reconhecido: ${raw[i]}. Use --confirm-apply e --verify-backup <diretório>.`);
    process.exit(1);
  }
}

/**
 * ARQ-07 — verificação do backup ANTES de migrar (o aviso deixa de ser só texto): confere que o
 * diretório indicado é um backup PGlite íntegro (manifesto + hashes), provando que é restaurável.
 */
async function verifyBackupDir(dir) {
  try {
    const manifest = await readManifest(dir);
    const actual = await hashTree(dir);
    if (JSON.stringify(actual) !== JSON.stringify(manifest.files))
      throw new BackupError('O backup não confere com o manifesto.');
    return manifest;
  } catch (error) {
    throw new Error(`Verificação do backup falhou: ${error instanceof Error ? error.message : 'erro desconhecido'}`);
  }
}

async function readVersion(target) {
  const opened = await openDatabase(target, { instanceLock: 'session' });
  try {
    const schema = await opened.db.query("SELECT to_regclass('public.schema_version')::text AS name");
    if (!schema.rows[0]?.name) {
      const tables = await opened.db.query(
        "SELECT count(*)::integer AS count FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
      );
      return { version: null, foreignTables: tables.rows[0].count };
    }
    const row = await opened.db.query('SELECT version FROM schema_version WHERE singleton = true');
    return { version: Number(row.rows[0]?.version), foreignTables: 0 };
  } finally {
    await opened.release();
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Defina DATABASE_URL (PostgreSQL de destino) no ambiente desta execução.');
  const target = parsePostgresUrl(url, {
    requireTls: false, // fora do loopback a validação continua exigindo verify-full/verify-ca
    caFile: process.env.DATABASE_SSL_CA_FILE || undefined,
    poolMax: 1,
  });
  console.log(`Destino: ${describeTarget(target)}`);
  const before = await readVersion(target);
  if (before.version === null && before.foreignTables > 0)
    throw new Error('O banco de destino tem tabelas, mas não o schema da V1. Nada foi alterado; confira o destino.');
  console.log(`Versão antes: ${before.version ?? 'sem schema (banco vazio)'} · versão exigida pela aplicação: ${EXPECTED_SCHEMA_VERSION}`);
  if (before.version !== null && before.version > EXPECTED_SCHEMA_VERSION)
    throw new Error('O banco está à frente desta aplicação. Nada foi alterado; use a versão correspondente da aplicação.');
  if (before.version === EXPECTED_SCHEMA_VERSION) {
    console.log('Nada a aplicar: o schema já está na versão exigida.');
    return 0;
  }
  if (!confirmApply) {
    console.log(
      `Plano: aplicar as migrações ${(before.version ?? 0) + 1}→${EXPECTED_SCHEMA_VERSION}.\n` +
        'Faça e verifique o backup do banco ANTES. Depois repita com --confirm-apply ' +
        '(e --verify-backup <diretório> para conferir o backup automaticamente).',
    );
    return 2;
  }
  if (verifyBackup) {
    const manifest = await verifyBackupDir(verifyBackup);
    console.log(
      `Backup verificado: ${manifest.totals.files} arquivos, schema_version ${manifest.verification?.schemaVersion ?? 'não registrada'}.`,
    );
  }
  const store = await createStore({
    database: target,
    instanceLock: 'session',
    serialization: 'database',
    migrations: 'apply',
  });
  await store.close();
  const after = await readVersion(target);
  console.log(`Versão depois: ${after.version}`);
  if (after.version !== EXPECTED_SCHEMA_VERSION) throw new Error('A versão final não é a esperada. Verifique antes de publicar.');
  console.log('Migração concluída. Agora publique a versão da aplicação correspondente.');
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`Falha na migração: ${error instanceof Error ? error.message : 'erro desconhecido'}`);
    process.exit(1);
  },
);
