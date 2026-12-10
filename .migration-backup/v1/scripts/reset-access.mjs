// G5 — Recuperação de acesso "break-glass" do modo hospedado. SOMENTE console do servidor, com o servidor
// PARADO e confirmação explícita. Nunca exposto por HTTP (não há rota; a API não importa este arquivo).
//
// Uso (sempre dois passos: o primeiro só mostra o plano e o código de confirmação):
//   node --import tsx scripts/reset-access.mjs --data-dir <diretório PGlite>   [ações]
//   DATABASE_URL=... node --import tsx scripts/reset-access.mjs --postgres     [ações]
// Ações (ao menos uma):
//   --set-password       nova senha a partir do hash scrypt em V1_RESET_PASSWORD_HASH
//                        (gere com: node --import tsx scripts/hash-password.mjs). O hash nunca vai na linha
//                        de comando nem é exibido.
//   --disable-mfa        desativa o TOTP (o cadastro volta a ser feito em Configurações / Segurança)
//   --clear-throttle     limpa os contadores de tentativas de entrada
// Toda execução confirmada revoga TODAS as sessões e grava a auditoria (hosted_auth_events, origem 'console').
// Depois de confirmar o plano:  ... --confirm REDEFINIR-<código exibido>
//
// O "servidor parado" é verificado pelo próprio bloqueio de instância: arquivo .imperador-v1.lock no PGlite
// e advisory lock no PostgreSQL. No modo serverless (sem bloqueio de sessão) pause as implantações antes.
// Registre a execução em chamado, com dupla validação (quem executa ≠ quem aprova).
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeTarget, openDatabase, parsePostgresUrl } from '../apps/api/src/db-driver.ts';
import { parsePasswordHash } from '../apps/api/src/hosted-auth.ts';

export class ResetAccessError extends Error {}

/** Código curto e estável que amarra a confirmação ao banco e às ações escolhidas. */
export function confirmationCode(targetLabel, ownerId, actions) {
  const digest = createHash('sha256')
    .update(`${targetLabel}|${ownerId}|${[...actions].sort().join(',')}`)
    .digest('hex');
  return `REDEFINIR-${digest.slice(0, 8).toUpperCase()}`;
}

/**
 * Executa (ou só planeja, sem `confirm`) a redefinição. `target` é um DatabaseTarget do db-driver.
 * Devolve { status: 'planned' | 'done', code, actions, revokedSessions? }.
 * @param {{ target: any, setPasswordHash?: string | null, disableMfa?: boolean, clearThrottle?: boolean, confirm?: string, clock?: () => Date, loadPg?: any }} options
 * @returns {Promise<any>}
 */
export async function resetAccess({ target, setPasswordHash = null, disableMfa = false, clearThrottle = false, confirm, clock = () => new Date(), loadPg }) {
  const actions = [];
  if (setPasswordHash !== null) {
    if (!parsePasswordHash(setPasswordHash))
      throw new ResetAccessError('V1_RESET_PASSWORD_HASH inválido ou com parâmetros scrypt fracos (use scripts/hash-password.mjs).');
    actions.push('set-password');
  }
  if (disableMfa) actions.push('disable-mfa');
  if (clearThrottle) actions.push('clear-throttle');
  if (actions.length === 0) throw new ResetAccessError('Escolha ao menos uma ação: --set-password, --disable-mfa ou --clear-throttle.');

  let opened;
  try {
    opened = await openDatabase(target, loadPg ? { loadPg } : {});
  } catch (error) {
    const message = String(error?.message ?? error);
    if (/já estão abertos|Outra instância/.test(message))
      throw new ResetAccessError('O servidor V1 parece estar em execução (bloqueio de instância ativo). Pare o servidor e tente de novo.');
    throw error;
  }
  try {
    const db = opened.db;
    const version = (await db.query("SELECT to_regclass('public.hosted_credentials')::text AS t")).rows[0]?.t;
    if (!version) throw new ResetAccessError('Este banco não tem as tabelas do modo hospedado (migração 025+).');
    const schema = (await db.query('SELECT version FROM schema_version WHERE singleton = true')).rows[0]?.version;
    if (!(Number(schema) >= 30))
      throw new ResetAccessError('Banco anterior à migração 030: inicie a versão atual uma vez (migração) antes do break-glass.');
    const credential = (await db.query('SELECT owner_id, mfa_enabled FROM hosted_credentials ORDER BY owner_id LIMIT 2')).rows;
    if (credential.length !== 1) throw new ResetAccessError('Esperava exatamente uma credencial humana neste banco.');
    const ownerId = credential[0].owner_id;
    const label = describeTarget(target);
    const code = confirmationCode(label, ownerId, actions);
    if (confirm === undefined) return { status: 'planned', code, actions, target: label, mfaEnabled: credential[0].mfa_enabled };
    if (confirm !== code) throw new ResetAccessError('Código de confirmação incorreto: nada foi alterado.');

    const at = clock().toISOString();
    const revokedSessions = await db.transaction(async (tx) => {
      const event = (type) =>
        tx.query("INSERT INTO hosted_auth_events (owner_id, event_type, source, client_hash, occurred_at) VALUES ($1,$2,'console',NULL,$3)", [
          ownerId,
          type,
          at,
        ]);
      if (setPasswordHash !== null)
        await tx.query(
          'UPDATE hosted_credentials SET password_hash=$2, password_changed_at=$3, updated_at=$3, version=version+1 WHERE owner_id=$1',
          [ownerId, setPasswordHash, at],
        );
      if (disableMfa)
        await tx.query(
          `UPDATE hosted_credentials SET totp_secret_enc=NULL, totp_pending_enc=NULL, mfa_enabled=false, totp_last_step=NULL,
             updated_at=$2, version=version+1 WHERE owner_id=$1`,
          [ownerId, at],
        );
      if (setPasswordHash !== null || disableMfa) await event('access.reset');
      if (clearThrottle || setPasswordHash !== null) {
        await tx.query('DELETE FROM hosted_login_throttle');
        await event('throttle.cleared');
      }
      const revoked = await tx.query('UPDATE hosted_sessions SET revoked_at=$2 WHERE owner_id=$1 AND revoked_at IS NULL', [ownerId, at]);
      await event('sessions.revoked');
      return revoked.affectedRows ?? 0;
    });
    return { status: 'done', code, actions, target: label, revokedSessions };
  } finally {
    // PGlite: release() só solta o arquivo de bloqueio; o banco fecha com db.close() (idempotente no pg).
    try {
      await opened.db.close();
    } finally {
      await opened.release();
    }
  }
}

function parseArgs(argv) {
  const value = (flag) => {
    const at = argv.indexOf(flag);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const known = new Set(['--data-dir', '--postgres', '--set-password', '--disable-mfa', '--clear-throttle', '--confirm']);
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    if (!known.has(argv[i])) throw new ResetAccessError(`Opção desconhecida: ${argv[i]}`);
  }
  const dataDir = value('--data-dir');
  const postgres = argv.includes('--postgres');
  if (Boolean(dataDir) === postgres) throw new ResetAccessError('Informe exatamente um alvo: --data-dir <diretório> ou --postgres (DATABASE_URL).');
  let target;
  if (dataDir) target = { kind: 'pglite', dataDir: resolve(dataDir) };
  else {
    if (!process.env.DATABASE_URL) throw new ResetAccessError('DATABASE_URL não definido.');
    target = parsePostgresUrl(process.env.DATABASE_URL, {
      requireTls: process.env.V1_MODE === 'hosted',
      caFile: process.env.DATABASE_SSL_CA_FILE || undefined,
      poolMax: 2,
    });
  }
  let setPasswordHash = null;
  if (argv.includes('--set-password')) {
    setPasswordHash = process.env.V1_RESET_PASSWORD_HASH ?? '';
    if (!setPasswordHash) throw new ResetAccessError('--set-password exige V1_RESET_PASSWORD_HASH no ambiente (nunca na linha de comando).');
  }
  return {
    target,
    setPasswordHash,
    disableMfa: argv.includes('--disable-mfa'),
    clearThrottle: argv.includes('--clear-throttle'),
    confirm: value('--confirm'),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await resetAccess(parseArgs(process.argv.slice(2)));
    if (result.status === 'planned') {
      console.log(`Alvo: ${result.target}`);
      console.log(`Ações: ${result.actions.join(', ')} + revogar todas as sessões + auditoria (origem console).`);
      console.log(`TOTP ativo hoje: ${result.mfaEnabled ? 'sim' : 'não'}.`);
      console.log(`Nada foi alterado. Para executar, repita o comando com: --confirm ${result.code}`);
    } else {
      console.log(`Concluído: ${result.actions.join(', ')}; ${result.revokedSessions} sessão(ões) revogada(s); auditoria gravada.`);
      if (result.actions.includes('set-password')) console.log('Remova V1_RESET_PASSWORD_HASH do ambiente agora.');
    }
  } catch (error) {
    console.error(error instanceof ResetAccessError ? error.message : `Falha: ${error?.message ?? error}`);
    process.exit(1);
  }
}
