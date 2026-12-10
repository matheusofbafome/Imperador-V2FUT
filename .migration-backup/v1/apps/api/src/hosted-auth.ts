// Item 6 — Autenticação humana do modo hospedado (desligado por padrão).
// Senha forte com scrypt (node:crypto), cookie de sessão __Host- HttpOnly/Secure/SameSite=Strict,
// CSRF derivado da sessão (HMAC), limitação de tentativas por conta e por cliente, MFA TOTP opcional
// (recomendado; obrigatório com V1_REQUIRE_MFA=true), expiração por inatividade e absoluta, rotação do
// identificador no login e na troca de senha, trilha de auditoria somente de acréscimo.
// O Dot continua exclusivamente por bearer; nada aqui é usado no modo local.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  type BinaryLike,
  type ScryptOptions,
} from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Transaction } from '@electric-sql/pglite';
import { generateTotpSecret, otpauthUri, verifyTotp } from './totp';

// ---------------------------------------------------------------- erros

export class AuthError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}
const invalidLogin = () => new AuthError(401, 'INVALID_LOGIN', 'Senha ou código inválidos.');

// ---------------------------------------------------------------- senha (scrypt)

const SCRYPT = { N: 2 ** 17, r: 8, p: 1, keyLength: 32, saltLength: 16 } as const;
const MAX_MEM = 256 * 1024 * 1024;

function scrypt(password: BinaryLike, salt: BinaryLike, keyLength: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCallback(password, salt, keyLength, options, (error, key) => (error ? reject(error) : resolve(key))),
  );
}

/** Regras de senha forte. Devolve a mensagem do problema ou null. Nunca registra a senha. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string') return 'Informe a senha.';
  const length = [...password].length;
  if (length < 14) return 'A senha deve ter pelo menos 14 caracteres.';
  if (length > 256) return 'A senha deve ter no máximo 256 caracteres.';
  if (new Set(password).size < 6) return 'A senha repete poucos caracteres; use uma frase longa e variada.';
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (classes < 3 && length < 20)
    return 'Use pelo menos 3 tipos de caractere (minúsculas, maiúsculas, números, símbolos) ou 20+ caracteres.';
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const problem = passwordProblem(password);
  if (problem) throw new AuthError(400, 'WEAK_PASSWORD', problem);
  const salt = randomBytes(SCRYPT.saltLength);
  const key = await scrypt(password.normalize('NFKC'), salt, SCRYPT.keyLength, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: MAX_MEM,
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export function parsePasswordHash(stored: string) {
  const match = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9_-]{22,})\$([A-Za-z0-9_-]{43,})$/.exec(stored);
  if (!match) return null;
  const [N, r, p] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // Sem rebaixamento: parâmetros mínimos impostos também para hashes vindos do ambiente.
  if (N < 2 ** 15 || N > 2 ** 20 || (N & (N - 1)) !== 0 || r < 8 || r > 32 || p < 1 || p > 4) return null;
  const salt = Buffer.from(match[4], 'base64url');
  const key = Buffer.from(match[5], 'base64url');
  if (salt.length < 16 || key.length < 32) return null;
  return { N, r, p, salt, key };
}

const DUMMY_HASH = `scrypt$${2 ** 15}$8$1$${'A'.repeat(22)}$${'A'.repeat(43)}`;

export async function verifyPassword(password: unknown, stored: string | null): Promise<boolean> {
  const parsed = parsePasswordHash(stored ?? DUMMY_HASH) ?? parsePasswordHash(DUMMY_HASH)!;
  const candidate = typeof password === 'string' && password.length <= 1024 ? password.normalize('NFKC') : '';
  const derived = await scrypt(candidate, parsed.salt, parsed.key.length, {
    N: parsed.N,
    r: parsed.r,
    p: parsed.p,
    maxmem: MAX_MEM,
  });
  return stored !== null && typeof password === 'string' && timingSafeEqual(derived, parsed.key);
}

// ---------------------------------------------------------------- chaves derivadas

function derive(secret: Buffer, label: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), `imperador-v1:${label}`, 32));
}
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

function seal(key: Buffer, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}`;
}
function open(key: Buffer, sealed: string): string {
  if (!sealed.startsWith('v1.')) throw new Error('Formato cifrado desconhecido.');
  const raw = Buffer.from(sealed.slice(3), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

// ---------------------------------------------------------------- serviço

export interface HostedAuthSettings {
  secretKey: Buffer;
  sessionIdleMinutes: number;
  sessionAbsoluteHours: number;
  requireMfa: boolean;
}
export interface HostedAuthBackend {
  readonly owner: Readonly<{ id: string }>;
  runHostedAuth<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
}
export interface HostedSession {
  idHash: string;
  csrfToken: string;
  expiresAt: number;
  mfaVerified: boolean;
  /** MFA exigido pela política e ainda não configurado: só /api/session e /api/auth/* ficam disponíveis. */
  restricted: boolean;
}
export interface IssuedSession {
  sessionId: string;
  maxAgeSeconds: number;
  session: HostedSession;
}
export interface HostedSecurityView {
  mfaEnabled: boolean;
  mfaRequired: boolean;
  passwordChangedAt: string;
  sessionExpiresAt: string;
}
export interface HostedAuth {
  readonly settings: Readonly<Omit<HostedAuthSettings, 'secretKey'>>;
  bootstrap(initialPasswordHash: string | null): Promise<'created' | 'existing'>;
  authenticate(sessionId: string | undefined): Promise<HostedSession | null>;
  login(input: unknown, client: string | null): Promise<IssuedSession>;
  logout(session: HostedSession, client: string | null): Promise<void>;
  security(session: HostedSession): Promise<HostedSecurityView>;
  startMfaSetup(session: HostedSession, input: unknown, client: string | null): Promise<{ secret: string; otpauthUri: string }>;
  enableMfa(session: HostedSession, input: unknown, client: string | null): Promise<HostedSecurityView>;
  disableMfa(session: HostedSession, input: unknown, client: string | null): Promise<HostedSecurityView>;
  changePassword(session: HostedSession, input: unknown, client: string | null): Promise<IssuedSession>;
}

interface CredentialRow {
  password_hash: string;
  totp_secret_enc: string | null;
  totp_pending_enc: string | null;
  mfa_enabled: boolean;
  totp_last_step: number | null;
  password_changed_at: Date | string;
}
type EventType =
  | 'credential.bootstrapped'
  | 'login.succeeded'
  | 'login.failed'
  | 'login.locked'
  | 'logout'
  | 'mfa.setup_started'
  | 'mfa.enabled'
  | 'mfa.disabled'
  | 'password.changed'
  | 'sessions.revoked';

const WINDOW_MS = 15 * 60 * 1000;
/**
 * G5 — Limitação de tentativas em duas camadas, para que terceiros não consigam travar o dono:
 *  - por CLIENTE (HMAC do IP, só com V1_TRUST_PROXY=true): bloqueio progressivo forte (15 min → 24 h)
 *    que pune quem erra, sem afetar os demais clientes;
 *  - por CONTA: apenas um ATRASO progressivo curto (30 s → no máximo 15 min por ciclo), nunca 24 h.
 *    Caminhos de recuperação: o atraso expira sozinho e o script de console
 *    `scripts/reset-access.mjs --clear-throttle` (servidor parado) limpa todos os contadores.
 *  A limitação no proxy/WAF continua recomendada (docs/Hospedagem.md, seção 12).
 */
export interface ThrottlePolicy {
  limit: number;
  baseMs: number;
  maxMs: number;
}
export const CLIENT_THROTTLE: ThrottlePolicy = { limit: 5, baseMs: 15 * 60 * 1000, maxMs: 24 * 60 * 60 * 1000 };
export const ACCOUNT_THROTTLE: ThrottlePolicy = { limit: 10, baseMs: 30 * 1000, maxMs: 15 * 60 * 1000 };
export const CLIENT_FAILURE_LIMIT = CLIENT_THROTTLE.limit;
export const ACCOUNT_FAILURE_LIMIT = ACCOUNT_THROTTLE.limit;
/** Atraso aplicado após `failures` falhas na janela (0 = sem bloqueio). */
export function throttleDelayMs(policy: ThrottlePolicy, failures: number): number {
  if (failures < policy.limit) return 0;
  return Math.min(policy.baseMs * 2 ** Math.min(failures - policy.limit, 30), policy.maxMs);
}
const TOUCH_INTERVAL_MS = 60 * 1000;

function body(input: unknown, required: string[], optional: string[] = []): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new AuthError(400, 'VALIDATION_ERROR', 'Envie um objeto JSON.');
  const value = input as Record<string, unknown>;
  for (const key of Object.keys(value))
    if (!required.includes(key) && !optional.includes(key))
      throw new AuthError(400, 'VALIDATION_ERROR', 'Campo não reconhecido no pedido.');
  for (const key of required)
    if (typeof value[key] !== 'string' || value[key] === '')
      throw new AuthError(400, 'VALIDATION_ERROR', 'Campo obrigatório ausente.');
  for (const key of optional)
    if (value[key] !== undefined && typeof value[key] !== 'string')
      throw new AuthError(400, 'VALIDATION_ERROR', 'Campo inválido.');
  return value;
}

export function createHostedAuth(
  backend: HostedAuthBackend,
  settings: HostedAuthSettings,
  clock: () => Date = () => new Date(),
): HostedAuth {
  if (settings.secretKey.length < 32) throw new Error('A chave secreta do modo hospedado deve ter 32+ bytes.');
  const csrfKey = derive(settings.secretKey, 'csrf');
  const totpKey = derive(settings.secretKey, 'totp');
  const clientKey = derive(settings.secretKey, 'client');
  const idleMs = settings.sessionIdleMinutes * 60 * 1000;
  const absoluteMs = settings.sessionAbsoluteHours * 60 * 60 * 1000;
  const owner = backend.owner.id;
  const accountKey = sha256(`account:${owner}`);
  const clientHash = (client: string | null) =>
    client ? createHmac('sha256', clientKey).update(client).digest('hex') : null;
  const csrfFor = (sessionId: string) => createHmac('sha256', csrfKey).update(sessionId).digest('base64url');
  const run = <T>(work: (tx: Transaction) => Promise<T>) => backend.runHostedAuth(work);

  const event = (tx: Transaction, type: EventType, client: string | null, at: Date) =>
    tx.query('INSERT INTO hosted_auth_events (owner_id, event_type, client_hash, occurred_at) VALUES ($1,$2,$3,$4)', [
      owner,
      type,
      clientHash(client),
      at.toISOString(),
    ]);

  const credential = async (tx: Transaction, lock = false) =>
    (
      await tx.query<CredentialRow>(
        `SELECT password_hash, totp_secret_enc, totp_pending_enc, mfa_enabled, totp_last_step, password_changed_at
           FROM hosted_credentials WHERE owner_id=$1${lock ? ' FOR UPDATE' : ''}`,
        [owner],
      )
    ).rows[0] ?? null;

  const lockedFor = async (tx: Transaction, keys: string[], at: Date): Promise<number> => {
    const rows = await tx.query<{ locked_until: Date | string | null }>(
      'SELECT locked_until FROM hosted_login_throttle WHERE key_hash = ANY($1::text[])',
      [`{${keys.join(',')}}`],
    );
    let until = 0;
    for (const row of rows.rows) if (row.locked_until) until = Math.max(until, new Date(row.locked_until).getTime());
    return until > at.getTime() ? Math.ceil((until - at.getTime()) / 1000) : 0;
  };

  const recordFailure = async (tx: Transaction, key: string, policy: ThrottlePolicy, at: Date) => {
    const row = (
      await tx.query<{ failures: number; window_started_at: Date | string }>(
        'SELECT failures, window_started_at FROM hosted_login_throttle WHERE key_hash=$1 FOR UPDATE',
        [key],
      )
    ).rows[0];
    const fresh = !row || new Date(row.window_started_at).getTime() + WINDOW_MS < at.getTime();
    const failures = fresh ? 1 : row.failures + 1;
    const delay = throttleDelayMs(policy, failures);
    const lockedUntil = delay > 0 ? new Date(at.getTime() + delay) : null;
    await tx.query(
      `INSERT INTO hosted_login_throttle (key_hash, failures, window_started_at, locked_until) VALUES ($1,$2,$3,$4)
         ON CONFLICT (key_hash) DO UPDATE SET failures=EXCLUDED.failures,
           window_started_at=CASE WHEN $5::boolean THEN EXCLUDED.window_started_at ELSE hosted_login_throttle.window_started_at END,
           locked_until=EXCLUDED.locked_until`,
      [key, failures, at.toISOString(), lockedUntil?.toISOString() ?? null, fresh],
    );
  };

  const fail = async (client: string | null) => {
    const at = clock();
    await run(async (tx) => {
      const ch = clientHash(client);
      if (ch) await recordFailure(tx, ch, CLIENT_THROTTLE, at);
      await recordFailure(tx, accountKey, ACCOUNT_THROTTLE, at);
      await event(tx, 'login.failed', client, at);
    });
  };

  const guard = async (client: string | null) => {
    const at = clock();
    const keys = [accountKey, clientHash(client)].filter((k): k is string => k !== null);
    const wait = await run(async (tx) => {
      const seconds = await lockedFor(tx, keys, at);
      if (seconds > 0) await event(tx, 'login.locked', client, at);
      return seconds;
    });
    if (wait > 0)
      throw new AuthError(429, 'LOGIN_LOCKED', 'Muitas tentativas. Aguarde antes de tentar novamente.', wait);
  };

  const issue = async (tx: Transaction, mfaVerified: boolean, restricted: boolean, at: Date): Promise<IssuedSession> => {
    const sessionId = randomBytes(32).toString('base64url');
    const idHash = sha256(sessionId);
    const absolute = at.getTime() + absoluteMs;
    const idle = Math.min(at.getTime() + idleMs, absolute);
    await tx.query('DELETE FROM hosted_sessions WHERE owner_id=$1 AND (revoked_at IS NOT NULL OR absolute_expires_at < $2)', [
      owner,
      at.toISOString(),
    ]);
    await tx.query(
      `INSERT INTO hosted_sessions (id_hash, owner_id, mfa_verified, created_at, last_seen_at, idle_expires_at, absolute_expires_at)
       VALUES ($1,$2,$3,$4,$4,$5,$6)`,
      [idHash, owner, mfaVerified, at.toISOString(), new Date(idle).toISOString(), new Date(absolute).toISOString()],
    );
    return {
      sessionId,
      maxAgeSeconds: Math.floor(absoluteMs / 1000),
      session: { idHash, csrfToken: csrfFor(sessionId), expiresAt: absolute, mfaVerified, restricted },
    };
  };

  const revokeAll = (tx: Transaction, at: Date, exceptHash?: string) =>
    tx.query(
      'UPDATE hosted_sessions SET revoked_at=$2 WHERE owner_id=$1 AND revoked_at IS NULL AND ($3::text IS NULL OR id_hash<>$3)',
      [owner, at.toISOString(), exceptHash ?? null],
    );

  /** Confere senha (e TOTP se ativo) fora da fila; falhas contam na limitação de tentativas. */
  const reauthenticate = async (password: unknown, code: unknown, client: string | null, requireCode: boolean) => {
    await guard(client);
    const row = await run((tx) => credential(tx));
    const ok = await verifyPassword(password, row?.password_hash ?? null);
    if (!ok || !row) {
      await fail(client);
      throw invalidLogin();
    }
    if (requireCode && row.mfa_enabled) {
      const at = clock();
      const step = row.totp_secret_enc ? verifyTotp(open(totpKey, row.totp_secret_enc), code, at) : null;
      if (step === null || (row.totp_last_step !== null && step <= Number(row.totp_last_step))) {
        await fail(client);
        throw invalidLogin();
      }
      await run((tx) => tx.query('UPDATE hosted_credentials SET totp_last_step=$2 WHERE owner_id=$1', [owner, step]));
    }
    return row;
  };

  const securityView = async (tx: Transaction, session: HostedSession): Promise<HostedSecurityView> => {
    const row = await credential(tx);
    if (!row) throw new AuthError(401, 'LOGIN_REQUIRED', 'Entre novamente para continuar.');
    return {
      mfaEnabled: row.mfa_enabled,
      mfaRequired: settings.requireMfa,
      passwordChangedAt: new Date(row.password_changed_at).toISOString(),
      sessionExpiresAt: new Date(session.expiresAt).toISOString(),
    };
  };

  return {
    settings: Object.freeze({
      sessionIdleMinutes: settings.sessionIdleMinutes,
      sessionAbsoluteHours: settings.sessionAbsoluteHours,
      requireMfa: settings.requireMfa,
    }),

    async bootstrap(initialPasswordHash) {
      if (initialPasswordHash !== null && !parsePasswordHash(initialPasswordHash))
        throw new Error('V1_HOSTED_INITIAL_PASSWORD_HASH inválido ou com parâmetros scrypt fracos.');
      return run(async (tx) => {
        if (await credential(tx)) return 'existing' as const;
        if (!initialPasswordHash)
          throw new Error(
            'Modo hospedado sem credencial humana: gere o hash com "node scripts/hash-password.mjs" e defina V1_HOSTED_INITIAL_PASSWORD_HASH somente para a primeira inicialização.',
          );
        const at = clock();
        await tx.query(
          'INSERT INTO hosted_credentials (owner_id, password_hash, password_changed_at, updated_at) VALUES ($1,$2,$3,$3)',
          [owner, initialPasswordHash, at.toISOString()],
        );
        await event(tx, 'credential.bootstrapped', null, at);
        return 'created' as const;
      });
    },

    async authenticate(sessionId) {
      if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(sessionId)) return null;
      const idHash = sha256(sessionId);
      const at = clock();
      return run(async (tx) => {
        const row = (
          await tx.query<{
            mfa_verified: boolean;
            last_seen_at: Date | string;
            absolute_expires_at: Date | string;
            mfa_enabled: boolean | null;
          }>(
            `SELECT s.mfa_verified, s.last_seen_at, s.absolute_expires_at, c.mfa_enabled
               FROM hosted_sessions s LEFT JOIN hosted_credentials c ON c.owner_id = s.owner_id
              WHERE s.id_hash=$1 AND s.owner_id=$2 AND s.revoked_at IS NULL
                AND s.idle_expires_at > $3 AND s.absolute_expires_at > $3`,
            [idHash, owner, at.toISOString()],
          )
        ).rows[0];
        if (!row || row.mfa_enabled === null) return null;
        const absolute = new Date(row.absolute_expires_at).getTime();
        if (new Date(row.last_seen_at).getTime() + TOUCH_INTERVAL_MS <= at.getTime())
          await tx.query('UPDATE hosted_sessions SET last_seen_at=$2, idle_expires_at=$3 WHERE id_hash=$1', [
            idHash,
            at.toISOString(),
            new Date(Math.min(at.getTime() + idleMs, absolute)).toISOString(),
          ]);
        return {
          idHash,
          csrfToken: csrfFor(sessionId),
          expiresAt: absolute,
          mfaVerified: row.mfa_verified,
          restricted: settings.requireMfa && !row.mfa_enabled,
        };
      });
    },

    async login(input, client) {
      const value = body(input, ['password'], ['code']);
      await guard(client);
      const row = await run((tx) => credential(tx));
      // scrypt fora da fila do banco: não bloqueia as demais operações.
      const ok = await verifyPassword(value.password, row?.password_hash ?? null);
      if (!ok || !row) {
        await fail(client);
        throw invalidLogin();
      }
      const at = clock();
      let step: number | null = null;
      if (row.mfa_enabled) {
        if (value.code === undefined)
          throw new AuthError(401, 'MFA_REQUIRED', 'Informe o código do aplicativo autenticador.');
        step = row.totp_secret_enc ? verifyTotp(open(totpKey, row.totp_secret_enc), value.code, at) : null;
        if (step === null || (row.totp_last_step !== null && step <= Number(row.totp_last_step))) {
          await fail(client);
          throw invalidLogin();
        }
      }
      return run(async (tx) => {
        if (step !== null)
          await tx.query('UPDATE hosted_credentials SET totp_last_step=$2 WHERE owner_id=$1', [owner, step]);
        await tx.query('DELETE FROM hosted_login_throttle WHERE key_hash = ANY($1::text[])', [
          `{${[accountKey, clientHash(client)].filter(Boolean).join(',')}}`,
        ]);
        await event(tx, 'login.succeeded', client, at);
        return issue(tx, row.mfa_enabled, settings.requireMfa && !row.mfa_enabled, at);
      });
    },

    async logout(session, client) {
      const at = clock();
      await run(async (tx) => {
        await tx.query('UPDATE hosted_sessions SET revoked_at=$2 WHERE id_hash=$1 AND revoked_at IS NULL', [
          session.idHash,
          at.toISOString(),
        ]);
        await event(tx, 'logout', client, at);
      });
    },

    security(session) {
      return run((tx) => securityView(tx, session));
    },

    async startMfaSetup(_session, input, client) {
      const value = body(input, ['password']);
      const row = await reauthenticate(value.password, undefined, client, false);
      if (row.mfa_enabled) throw new AuthError(409, 'MFA_ALREADY_ENABLED', 'O segundo fator já está ativo.');
      const secret = generateTotpSecret();
      const at = clock();
      await run(async (tx) => {
        await tx.query('UPDATE hosted_credentials SET totp_pending_enc=$2, updated_at=$3, version=version+1 WHERE owner_id=$1', [
          owner,
          seal(totpKey, secret),
          at.toISOString(),
        ]);
        await event(tx, 'mfa.setup_started', client, at);
      });
      return { secret, otpauthUri: otpauthUri(secret) };
    },

    async enableMfa(session, input, client) {
      const value = body(input, ['code']);
      await guard(client);
      const at = clock();
      const result = await run(async (tx) => {
        const row = await credential(tx, true);
        if (!row?.totp_pending_enc)
          return { error: new AuthError(409, 'MFA_SETUP_REQUIRED', 'Inicie a configuração do segundo fator.') };
        const pending = open(totpKey, row.totp_pending_enc);
        const step = verifyTotp(pending, value.code, at);
        if (step === null) return { error: invalidLogin(), failed: true };
        await tx.query(
          `UPDATE hosted_credentials SET totp_secret_enc=totp_pending_enc, totp_pending_enc=NULL, mfa_enabled=true,
             totp_last_step=$2, updated_at=$3, version=version+1 WHERE owner_id=$1`,
          [owner, step, at.toISOString()],
        );
        await tx.query('UPDATE hosted_sessions SET mfa_verified=true WHERE id_hash=$1', [session.idHash]);
        await revokeAll(tx, at, session.idHash);
        await event(tx, 'mfa.enabled', client, at);
        await event(tx, 'sessions.revoked', client, at);
        return { view: await securityView(tx, { ...session, restricted: false }) };
      });
      if ('error' in result && result.error) {
        if (result.failed) await fail(client);
        throw result.error;
      }
      return result.view!;
    },

    async disableMfa(session, input, client) {
      const value = body(input, ['password', 'code']);
      if (settings.requireMfa)
        throw new AuthError(409, 'MFA_REQUIRED_BY_POLICY', 'A política deste ambiente exige o segundo fator.');
      const row = await reauthenticate(value.password, value.code, client, true);
      if (!row.mfa_enabled) throw new AuthError(409, 'MFA_NOT_ENABLED', 'O segundo fator não está ativo.');
      const at = clock();
      return run(async (tx) => {
        await tx.query(
          `UPDATE hosted_credentials SET totp_secret_enc=NULL, totp_pending_enc=NULL, mfa_enabled=false, updated_at=$2,
             version=version+1 WHERE owner_id=$1`,
          [owner, at.toISOString()],
        );
        await revokeAll(tx, at, session.idHash);
        await event(tx, 'mfa.disabled', client, at);
        await event(tx, 'sessions.revoked', client, at);
        return securityView(tx, session);
      });
    },

    async changePassword(session, input, client) {
      const value = body(input, ['currentPassword', 'newPassword'], ['code']);
      const problem = passwordProblem(value.newPassword);
      if (problem) throw new AuthError(400, 'WEAK_PASSWORD', problem);
      if (value.newPassword === value.currentPassword)
        throw new AuthError(400, 'WEAK_PASSWORD', 'A nova senha deve ser diferente da atual.');
      const row = await reauthenticate(value.currentPassword, value.code, client, true);
      const hash = await hashPassword(value.newPassword as string);
      const at = clock();
      return run(async (tx) => {
        await tx.query(
          'UPDATE hosted_credentials SET password_hash=$2, password_changed_at=$3, updated_at=$3, version=version+1 WHERE owner_id=$1',
          [owner, hash, at.toISOString()],
        );
        // Rotação: todas as sessões (inclusive a atual) são revogadas e uma nova é emitida.
        await revokeAll(tx, at);
        await event(tx, 'password.changed', client, at);
        await event(tx, 'sessions.revoked', client, at);
        return issue(tx, row.mfa_enabled || session.mfaVerified, settings.requireMfa && !row.mfa_enabled, at);
      });
    },
  };
}

// ---------------------------------------------------------------- HTTP

export const HOSTED_COOKIE = '__Host-imperador_v1';

export function hostedCookieId(request: IncomingMessage): string | undefined {
  const matches = (request.headers.cookie ?? '')
    .split(';')
    .map((value) => value.trim())
    .filter((value) => value.startsWith(`${HOSTED_COOKIE}=`));
  if (matches.length !== 1) return undefined;
  const id = matches[0].slice(HOSTED_COOKIE.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(id) ? id : undefined;
}

export function sessionCookie(sessionId: string, maxAgeSeconds: number): string {
  return `${HOSTED_COOKIE}=${sessionId}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}
export const clearedSessionCookie = `${HOSTED_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

/**
 * Endereço do cliente para limitação de tentativas. Atrás do proxy TLS o socket é loopback; só se
 * confia em X-Forwarded-For com V1_TRUST_PROXY=true (o proxy deve sobrescrever, não acrescentar).
 */
export function clientAddress(request: IncomingMessage, trustProxy: boolean): string | null {
  if (trustProxy) {
    const forwarded = request.headers['x-forwarded-for'];
    const last = typeof forwarded === 'string' ? forwarded.split(',').at(-1)?.trim() : undefined;
    if (last && /^[0-9a-fA-F:.]{2,45}$/.test(last)) return last;
  }
  return null;
}

export interface HostedRouteContext {
  method: string;
  path: string;
  auth: HostedAuth;
  session: HostedSession | null;
  client: string | null;
  readJson: () => Promise<unknown>;
  /** Exigido antes de qualquer escrita autenticada (origem + CSRF + JSON), fornecido pela camada HTTP. */
  verifyWrite: () => void;
  /** Para o login (sem sessão): origem pública exata + JSON. */
  verifyLoginRequest: () => void;
}
export interface HostedRouteResult {
  status: number;
  body: unknown;
  cookie?: string;
}

/** Rotas /api/auth/* (somente modo hospedado, somente sessão humana). */
export async function hostedAuthRoute(ctx: HostedRouteContext): Promise<HostedRouteResult> {
  const { method, path, auth, session, client } = ctx;
  const expect = (wanted: string) => {
    if (method !== wanted) throw new AuthError(405, 'METHOD_NOT_ALLOWED', `Use ${wanted}.`);
  };
  const needSession = () => {
    if (!session) throw new AuthError(401, 'LOGIN_REQUIRED', 'Entre para continuar.');
    return session;
  };
  if (path === '/api/auth/login') {
    expect('POST');
    ctx.verifyLoginRequest();
    const issued = await auth.login(await ctx.readJson(), client);
    return {
      status: 200,
      cookie: sessionCookie(issued.sessionId, issued.maxAgeSeconds),
      body: {
        csrfToken: issued.session.csrfToken,
        expiresAt: new Date(issued.session.expiresAt).toISOString(),
        mfaSetupRequired: issued.session.restricted,
      },
    };
  }
  if (path === '/api/auth/logout') {
    expect('POST');
    const current = needSession();
    ctx.verifyWrite();
    await ctx.readJson();
    await auth.logout(current, client);
    return { status: 200, cookie: clearedSessionCookie, body: { loggedOut: true } };
  }
  if (path === '/api/auth/security') {
    expect('GET');
    return { status: 200, body: await auth.security(needSession()) };
  }
  if (path === '/api/auth/mfa/setup') {
    expect('POST');
    const current = needSession();
    ctx.verifyWrite();
    return { status: 200, body: await auth.startMfaSetup(current, await ctx.readJson(), client) };
  }
  if (path === '/api/auth/mfa/enable') {
    expect('POST');
    const current = needSession();
    ctx.verifyWrite();
    return { status: 200, body: await auth.enableMfa(current, await ctx.readJson(), client) };
  }
  if (path === '/api/auth/mfa/disable') {
    expect('POST');
    const current = needSession();
    ctx.verifyWrite();
    return { status: 200, body: await auth.disableMfa(current, await ctx.readJson(), client) };
  }
  if (path === '/api/auth/password') {
    expect('POST');
    const current = needSession();
    ctx.verifyWrite();
    const issued = await auth.changePassword(current, await ctx.readJson(), client);
    return {
      status: 200,
      cookie: sessionCookie(issued.sessionId, issued.maxAgeSeconds),
      body: { csrfToken: issued.session.csrfToken, expiresAt: new Date(issued.session.expiresAt).toISOString() },
    };
  }
  throw new AuthError(404, 'ROUTE_NOT_FOUND', 'Este endereço não existe na API.');
}

