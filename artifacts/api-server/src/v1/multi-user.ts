import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
  type BinaryLike,
  type ScryptOptions,
} from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { IncomingMessage } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { openDatabase, type DatabaseTarget } from './db-driver';
import { createStore, type Store } from './store';

export class AccountError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

export interface AccountPublic {
  id: string;
  slug: string;
  name: string;
  email: string;
  role: 'admin' | 'member';
  tenantId: string;
  mcpPath: string;
  createdAt: string;
}

export interface AccountSessionInfo {
  idHash: string;
  account: AccountPublic;
  csrfToken: string;
  locked: boolean;
  lockedAt: string | null;
  expiresAt: string;
}

export interface InviteSummary {
  id: string;
  codePrefix: string;
  label: string;
  createdBy: string;
  usedBy: string | null;
  usedByEmail: string | null;
  usedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  status: 'active' | 'used' | 'revoked' | 'expired';
}

export interface MultiUserStatus {
  multiUserEnabled: true;
  hasUsers: boolean;
  registrationMode: 'invite';
  authenticated: boolean;
  locked: boolean;
  account: AccountPublic | null;
  csrfToken: string | null;
}

const ACCOUNT_COOKIE_NAME = 'imperador_account_session';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, keyLength: 32, saltLength: 16, maxmem: 64 * 1024 * 1024 } as const;

function scryptAsync(
  password: BinaryLike,
  salt: BinaryLike,
  keyLength: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCallback(password, salt, keyLength, options, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function validateAccountPassword(password: unknown): string | null {
  if (typeof password !== 'string') return 'Informe a senha.';
  const trimmedLen = [...password].length;
  if (trimmedLen < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (trimmedLen > 256) return 'A senha deve ter no máximo 256 caracteres.';
  return null;
}

async function hashAccountPassword(password: string): Promise<string> {
  const err = validateAccountPassword(password);
  if (err) throw new AccountError(400, 'WEAK_PASSWORD', err, 'password');
  const salt = randomBytes(SCRYPT.saltLength);
  const key = await scryptAsync(password.normalize('NFKC'), salt, SCRYPT.keyLength, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: SCRYPT.maxmem,
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

async function verifyAccountPassword(password: unknown, stored: string): Promise<boolean> {
  if (typeof password !== 'string' || password.length > 1024) return false;
  const match = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9_-]{22,})\$([A-Za-z0-9_-]{43,})$/.exec(
    stored,
  );
  if (!match) return false;
  const [N, r, p] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const salt = Buffer.from(match[4], 'base64url');
  const expected = Buffer.from(match[5], 'base64url');
  const derived = await scryptAsync(password.normalize('NFKC'), salt, expected.length, {
    N,
    r,
    p,
    maxmem: SCRYPT.maxmem,
  });
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') throw new AccountError(400, 'INVALID_EMAIL', 'Informe um e-mail válido.', 'email');
  const email = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) {
    throw new AccountError(400, 'INVALID_EMAIL', 'Informe um e-mail válido.', 'email');
  }
  return email;
}

function normalizeName(raw: unknown): string {
  if (typeof raw !== 'string') throw new AccountError(400, 'INVALID_NAME', 'Informe o nome.', 'name');
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 80) {
    throw new AccountError(400, 'INVALID_NAME', 'O nome deve ter entre 2 e 80 caracteres.', 'name');
  }
  return name;
}

function slugifyBase(nameOrEmail: string): string {
  const base = nameOrEmail
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return base || 'usuario';
}

function formatInviteCode(): { raw: string; prefix: string; hash: string } {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(12);
  let chars = '';
  for (let i = 0; i < 12; i++) chars += alphabet[bytes[i] % alphabet.length];
  const raw = `IMP-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
  return { raw, prefix: raw.slice(0, 8), hash: sha256(raw) };
}

export function accountCookieFromRequest(request: IncomingMessage): string | undefined {
  const matches = (request.headers.cookie ?? '')
    .split(';')
    .map((v) => v.trim())
    .filter((v) => v.startsWith(`${ACCOUNT_COOKIE_NAME}=`));
  if (matches.length !== 1) return undefined;
  const val = matches[0].slice(ACCOUNT_COOKIE_NAME.length + 1);
  return /^[A-Za-z0-9_-]{32,80}$/.test(val) ? val : undefined;
}

export function buildAccountSessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${ACCOUNT_COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearAccountCookie(secure: boolean): string {
  const parts = [`${ACCOUNT_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

interface AccountRow {
  id: string;
  slug: string;
  name: string;
  email: string;
  password_hash: string;
  role: 'admin' | 'member';
  tenant_id: string;
  use_primary_store: boolean;
  created_at: string;
  disabled_at: string | null;
}

function toPublic(row: AccountRow): AccountPublic {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    email: row.email,
    role: row.role,
    tenantId: row.tenant_id,
    mcpPath: `/api/mcp/u/${row.slug}`,
    createdAt: row.created_at,
  };
}

export interface MultiUserManager {
  hasUsers(): Promise<boolean>;
  getStatus(sessionToken: string | undefined): Promise<MultiUserStatus>;
  authenticateSession(sessionToken: string | undefined): Promise<AccountSessionInfo | null>;
  register(input: {
    name: unknown;
    email: unknown;
    password: unknown;
    inviteCode?: unknown;
  }): Promise<{ sessionToken: string; session: AccountSessionInfo; isBootstrapAdmin: boolean }>;
  login(input: {
    email: unknown;
    password: unknown;
  }): Promise<{ sessionToken: string; session: AccountSessionInfo }>;
  logout(sessionToken: string | undefined): Promise<void>;
  lockSession(sessionIdHash: string): Promise<void>;
  unlockSession(sessionIdHash: string, password: unknown): Promise<AccountSessionInfo>;
  listInvitesAndAccounts(
    adminAccountId: string,
  ): Promise<{ invites: InviteSummary[]; accounts: AccountPublic[] }>;
  createInvite(
    adminAccountId: string,
    input: { label?: unknown; expiresInDays?: unknown },
  ): Promise<{ invite: InviteSummary; code: string }>;
  revokeInvite(adminAccountId: string, inviteId: string): Promise<void>;
  getStoreForAccount(accountId: string): Promise<Store>;
  getAccountBySlug(slug: string): Promise<AccountPublic | null>;
  registerMcpToken(rawToken: string, accountId: string): Promise<void>;
  resolveMcpTarget(opts: {
    slug?: string;
    bearerToken?: string;
  }): Promise<{ account: AccountPublic | null; store: Store } | null>;
  close(): Promise<void>;
}

export interface MultiUserOptions {
  primaryStore: Store;
  baseDatabase: DatabaseTarget;
}

interface ControlDb {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

const CONTROL_PLANE_DDL = `
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
    tenant_id TEXT NOT NULL UNIQUE,
    use_primary_store BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TEXT NOT NULL,
    disabled_at TEXT
  );
  CREATE TABLE IF NOT EXISTS account_sessions (
    id_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    locked BOOLEAN NOT NULL DEFAULT FALSE,
    locked_at TEXT,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT
  );
  CREATE TABLE IF NOT EXISTS invite_codes (
    id TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL UNIQUE,
    code_prefix TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL REFERENCES accounts(id),
    used_by TEXT REFERENCES accounts(id),
    used_at TEXT,
    expires_at TEXT,
    revoked_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS mcp_token_routes (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );
`;

function tenantSchemaName(tenantId: string): string {
  const clean = tenantId.replace(/[^a-z0-9]/gi, '_').toLowerCase().replace(/^_+|_+$/g, '');
  return `tenant_${(clean || 'u').slice(0, 48)}`;
}

async function openControlDb(baseDatabase: DatabaseTarget): Promise<ControlDb> {
  if (baseDatabase.kind === 'postgres') {
    const opened = await openDatabase(
      {
        ...baseDatabase,
        schema: 'imperador_auth',
        poolMax: Math.min(baseDatabase.poolMax, 4),
      },
      { instanceLock: 'none' },
    );
    return {
      query: (sql, params) => opened.db.query(sql, params),
      exec: async (sql) => {
        await opened.db.transaction(async (tx) => {
          await tx.exec(sql);
        });
      },
      close: () => opened.release(),
    };
  }
  const controlDir = join(baseDatabase.dataDir, '_accounts');
  await mkdir(controlDir, { recursive: true });
  const pg = new PGlite(controlDir);
  await pg.waitReady;
  return {
    query: (sql, params) => pg.query(sql, params as unknown[]),
    exec: async (sql) => {
      await pg.exec(sql);
    },
    close: () => pg.close(),
  };
}

export async function createMultiUserManager({
  primaryStore,
  baseDatabase,
}: MultiUserOptions): Promise<MultiUserManager> {
  const db = await openControlDb(baseDatabase);
  await db.exec(CONTROL_PLANE_DDL);

  const tenantStores = new Map<string, Store>();
  const openingStores = new Map<string, Promise<Store>>();

  async function countAccounts(): Promise<number> {
    const res = await db.query<{ c: string }>('SELECT COUNT(*)::text AS c FROM accounts');
    return Number(res.rows[0]?.c ?? 0);
  }

  async function findAccountById(id: string): Promise<AccountRow | null> {
    const res = await db.query<AccountRow>('SELECT * FROM accounts WHERE id = $1', [id]);
    return res.rows[0] ?? null;
  }

  async function allocateSlug(name: string, email: string): Promise<string> {
    const base = slugifyBase(name || email.split('@')[0] || 'usuario');
    let candidate = base;
    for (let i = 0; i < 20; i++) {
      const exists = await db.query<{ id: string }>('SELECT id FROM accounts WHERE slug = $1', [
        candidate,
      ]);
      if (exists.rows.length === 0) return candidate;
      candidate = `${base}-${randomBytes(2).toString('hex')}`;
    }
    return `u-${randomBytes(4).toString('hex')}`;
  }

  async function createSessionForAccount(
    account: AccountRow,
  ): Promise<{ sessionToken: string; session: AccountSessionInfo }> {
    const sessionToken = randomBytes(32).toString('base64url');
    const idHash = sha256(sessionToken);
    const csrfToken = randomBytes(24).toString('base64url');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    await db.query(
      `INSERT INTO account_sessions (id_hash, account_id, csrf_token, locked, locked_at, created_at, last_seen_at, expires_at)
       VALUES ($1, $2, $3, FALSE, NULL, $4, $4, $5)`,
      [idHash, account.id, csrfToken, now.toISOString(), expiresAt],
    );
    return {
      sessionToken,
      session: {
        idHash,
        account: toPublic(account),
        csrfToken,
        locked: false,
        lockedAt: null,
        expiresAt,
      },
    };
  }

  async function getStoreForAccount(accountId: string): Promise<Store> {
    const account = await findAccountById(accountId);
    if (!account || account.disabled_at) {
      throw new AccountError(403, 'ACCOUNT_DISABLED', 'Conta não encontrada ou desativada.');
    }
    if (account.use_primary_store) return primaryStore;
    const cached = tenantStores.get(account.id);
    if (cached) return cached;
    const pending = openingStores.get(account.id);
    if (pending) return pending;
    const openPromise = (async () => {
      let store: Store;
      if (baseDatabase.kind === 'postgres') {
        store = await createStore({
          database: {
            ...baseDatabase,
            schema: tenantSchemaName(account.tenant_id),
            poolMax: Math.min(baseDatabase.poolMax, 2),
          },
          serialization: 'database',
          instanceLock: 'none',
        });
      } else {
        const tenantDir = join(baseDatabase.dataDir, 'tenants', account.tenant_id);
        await mkdir(tenantDir, { recursive: true });
        store = await createStore({ database: { kind: 'pglite', dataDir: tenantDir } });
      }
      tenantStores.set(account.id, store);
      return store;
    })();
    openingStores.set(account.id, openPromise);
    try {
      return await openPromise;
    } finally {
      openingStores.delete(account.id);
    }
  }

  async function authenticateSession(
    sessionToken: string | undefined,
  ): Promise<AccountSessionInfo | null> {
    if (!sessionToken) return null;
    const idHash = sha256(sessionToken);
    const res = await db.query<{
      id_hash: string;
      csrf_token: string;
      locked: boolean;
      locked_at: string | null;
      expires_at: string;
      revoked_at: string | null;
      id: string;
      slug: string;
      name: string;
      email: string;
      password_hash: string;
      role: 'admin' | 'member';
      tenant_id: string;
      use_primary_store: boolean;
      created_at: string;
      disabled_at: string | null;
    }>(
      `SELECT s.id_hash, s.csrf_token, s.locked, s.locked_at, s.expires_at, s.revoked_at,
              a.id, a.slug, a.name, a.email, a.password_hash, a.role, a.tenant_id,
              a.use_primary_store, a.created_at, a.disabled_at
         FROM account_sessions s
         JOIN accounts a ON a.id = s.account_id
        WHERE s.id_hash = $1`,
      [idHash],
    );
    const row = res.rows[0];
    if (!row || row.revoked_at || row.disabled_at) return null;
    if (new Date(row.expires_at).getTime() <= Date.now()) return null;
    await db.query('UPDATE account_sessions SET last_seen_at = $1 WHERE id_hash = $2', [
      new Date().toISOString(),
      idHash,
    ]);
    return {
      idHash: row.id_hash,
      account: toPublic(row),
      csrfToken: row.csrf_token,
      locked: Boolean(row.locked),
      lockedAt: row.locked_at,
      expiresAt: row.expires_at,
    };
  }

  async function requireAdmin(accountId: string): Promise<AccountRow> {
    const account = await findAccountById(accountId);
    if (!account || account.disabled_at || account.role !== 'admin') {
      throw new AccountError(
        403,
        'ADMIN_REQUIRED',
        'Somente administradores podem gerenciar contas e convites.',
      );
    }
    return account;
  }

  return {
    async hasUsers() {
      return (await countAccounts()) > 0;
    },

    async getStatus(sessionToken) {
      const hasUsers = (await countAccounts()) > 0;
      const session = await authenticateSession(sessionToken);
      return {
        multiUserEnabled: true,
        hasUsers,
        registrationMode: 'invite',
        authenticated: Boolean(session),
        locked: Boolean(session?.locked),
        account: session?.account ?? null,
        csrfToken: session?.csrfToken ?? null,
      };
    },

    authenticateSession,

    async register({ name, email, password, inviteCode }) {
      const cleanName = normalizeName(name);
      const cleanEmail = normalizeEmail(email);
      const passwordHash = await hashAccountPassword(password as string);

      const existingEmail = await db.query<{ id: string }>(
        'SELECT id FROM accounts WHERE email = $1',
        [cleanEmail],
      );
      if (existingEmail.rows.length > 0) {
        throw new AccountError(
          409,
          'EMAIL_ALREADY_REGISTERED',
          'Este e-mail já está cadastrado.',
          'email',
        );
      }

      const totalUsers = await countAccounts();
      const isBootstrapAdmin = totalUsers === 0;
      let inviteRowId: string | null = null;

      if (!isBootstrapAdmin) {
        if (typeof inviteCode !== 'string' || !inviteCode.trim()) {
          throw new AccountError(
            403,
            'INVITE_REQUIRED',
            'O cadastro exige um código de convite válido.',
            'inviteCode',
          );
        }
        const normalizedCode = inviteCode.trim().toUpperCase();
        const codeHash = sha256(normalizedCode);
        const inv = await db.query<{
          id: string;
          used_by: string | null;
          revoked_at: string | null;
          expires_at: string | null;
        }>(
          'SELECT id, used_by, revoked_at, expires_at FROM invite_codes WHERE code_hash = $1',
          [codeHash],
        );
        const row = inv.rows[0];
        if (!row || row.used_by || row.revoked_at) {
          throw new AccountError(
            403,
            'INVALID_INVITE',
            'Código de convite inválido, já utilizado ou revogado.',
            'inviteCode',
          );
        }
        if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
          throw new AccountError(
            403,
            'INVITE_EXPIRED',
            'Este código de convite expirou.',
            'inviteCode',
          );
        }
        inviteRowId = row.id;
      }

      const id = randomUUID();
      const tenantId = randomBytes(8).toString('hex');
      const slug = await allocateSlug(cleanName, cleanEmail);
      const now = new Date().toISOString();
      const role: 'admin' | 'member' = isBootstrapAdmin ? 'admin' : 'member';

      await db.query(
        `INSERT INTO accounts (id, slug, name, email, password_hash, role, tenant_id, use_primary_store, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, slug, cleanName, cleanEmail, passwordHash, role, tenantId, isBootstrapAdmin, now],
      );

      if (inviteRowId) {
        await db.query(
          'UPDATE invite_codes SET used_by = $1, used_at = $2 WHERE id = $3',
          [id, now, inviteRowId],
        );
      }

      // Eagerly provision the isolated store for the new user so any DB error surfaces immediately
      await getStoreForAccount(id);

      const account = (await findAccountById(id))!;
      const created = await createSessionForAccount(account);
      return { ...created, isBootstrapAdmin };
    },

    async login({ email, password }) {
      const cleanEmail = normalizeEmail(email);
      const res = await db.query<AccountRow>('SELECT * FROM accounts WHERE email = $1', [
        cleanEmail,
      ]);
      const account = res.rows[0];
      const ok = account
        ? await verifyAccountPassword(password, account.password_hash)
        : false;
      if (!account || !ok || account.disabled_at) {
        throw new AccountError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha inválidos.');
      }
      return createSessionForAccount(account);
    },

    async logout(sessionToken) {
      if (!sessionToken) return;
      await db.query('UPDATE account_sessions SET revoked_at = $1 WHERE id_hash = $2', [
        new Date().toISOString(),
        sha256(sessionToken),
      ]);
    },

    async lockSession(sessionIdHash) {
      await db.query(
        'UPDATE account_sessions SET locked = TRUE, locked_at = $1 WHERE id_hash = $2 AND revoked_at IS NULL',
        [new Date().toISOString(), sessionIdHash],
      );
    },

    async unlockSession(sessionIdHash, password) {
      const res = await db.query<{
        id_hash: string;
        csrf_token: string;
        expires_at: string;
        revoked_at: string | null;
        id: string;
        slug: string;
        name: string;
        email: string;
        password_hash: string;
        role: 'admin' | 'member';
        tenant_id: string;
        use_primary_store: boolean;
        created_at: string;
        disabled_at: string | null;
      }>(
        `SELECT s.id_hash, s.csrf_token, s.expires_at, s.revoked_at,
                a.id, a.slug, a.name, a.email, a.password_hash, a.role, a.tenant_id,
                a.use_primary_store, a.created_at, a.disabled_at
           FROM account_sessions s
           JOIN accounts a ON a.id = s.account_id
          WHERE s.id_hash = $1`,
        [sessionIdHash],
      );
      const row = res.rows[0];
      if (!row || row.revoked_at || row.disabled_at) {
        throw new AccountError(401, 'SESSION_EXPIRED', 'Sessão expirada. Faça login novamente.');
      }
      const ok = await verifyAccountPassword(password, row.password_hash);
      if (!ok) {
        throw new AccountError(401, 'INVALID_PASSWORD', 'Senha incorreta.');
      }
      await db.query(
        'UPDATE account_sessions SET locked = FALSE, locked_at = NULL, last_seen_at = $1 WHERE id_hash = $2',
        [new Date().toISOString(), sessionIdHash],
      );
      return {
        idHash: row.id_hash,
        account: toPublic(row),
        csrfToken: row.csrf_token,
        locked: false,
        lockedAt: null,
        expiresAt: row.expires_at,
      };
    },

    async listInvitesAndAccounts(adminAccountId) {
      await requireAdmin(adminAccountId);
      const accRes = await db.query<AccountRow>('SELECT * FROM accounts ORDER BY created_at ASC');
      const invRes = await db.query<{
        id: string;
        code_prefix: string;
        label: string;
        created_by: string;
        used_by: string | null;
        used_email: string | null;
        used_at: string | null;
        expires_at: string | null;
        revoked_at: string | null;
        created_at: string;
      }>(
        `SELECT i.id, i.code_prefix, i.label, i.created_by, i.used_by, u.email AS used_email,
                i.used_at, i.expires_at, i.revoked_at, i.created_at
           FROM invite_codes i
           LEFT JOIN accounts u ON u.id = i.used_by
          ORDER BY i.created_at DESC`,
      );
      const now = Date.now();
      const invites: InviteSummary[] = invRes.rows.map((r) => {
        const status: InviteSummary['status'] = r.used_by
          ? 'used'
          : r.revoked_at
            ? 'revoked'
            : r.expires_at && new Date(r.expires_at).getTime() <= now
              ? 'expired'
              : 'active';
        return {
          id: r.id,
          codePrefix: r.code_prefix,
          label: r.label,
          createdBy: r.created_by,
          usedBy: r.used_by,
          usedByEmail: r.used_email,
          usedAt: r.used_at,
          expiresAt: r.expires_at,
          revokedAt: r.revoked_at,
          createdAt: r.created_at,
          status,
        };
      });
      return {
        invites,
        accounts: accRes.rows.map(toPublic),
      };
    },

    async createInvite(adminAccountId, { label, expiresInDays }) {
      await requireAdmin(adminAccountId);
      const cleanLabel = typeof label === 'string' ? label.trim().slice(0, 80) : '';
      const days =
        expiresInDays === null
          ? null
          : typeof expiresInDays === 'number' &&
              Number.isFinite(expiresInDays) &&
              expiresInDays > 0
            ? Math.min(90, Math.round(expiresInDays))
            : 7;
      const { raw, prefix, hash } = formatInviteCode();
      const id = randomUUID();
      const now = new Date();
      const expiresAt =
        days === null ? null : new Date(now.getTime() + days * 86_400_000).toISOString();
      await db.query(
        `INSERT INTO invite_codes (id, code_hash, code_prefix, label, created_by, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, hash, prefix, cleanLabel, adminAccountId, expiresAt, now.toISOString()],
      );
      return {
        code: raw,
        invite: {
          id,
          codePrefix: prefix,
          label: cleanLabel,
          createdBy: adminAccountId,
          usedBy: null,
          usedByEmail: null,
          usedAt: null,
          expiresAt,
          revokedAt: null,
          createdAt: now.toISOString(),
          status: 'active',
        },
      };
    },

    async revokeInvite(adminAccountId, inviteId) {
      await requireAdmin(adminAccountId);
      await db.query(
        'UPDATE invite_codes SET revoked_at = $1 WHERE id = $2 AND used_by IS NULL AND revoked_at IS NULL',
        [new Date().toISOString(), inviteId],
      );
    },

    getStoreForAccount,

    async getAccountBySlug(slug) {
      const res = await db.query<AccountRow>(
        'SELECT * FROM accounts WHERE slug = $1 AND disabled_at IS NULL',
        [slug.trim().toLowerCase()],
      );
      return res.rows[0] ? toPublic(res.rows[0]) : null;
    },

    async registerMcpToken(rawToken, accountId) {
      await db.query(
        `INSERT INTO mcp_token_routes (token_hash, account_id, created_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (token_hash) DO UPDATE SET account_id = EXCLUDED.account_id`,
        [sha256(rawToken), accountId, new Date().toISOString()],
      );
    },

    async resolveMcpTarget({ slug, bearerToken }) {
      if (slug) {
        const res = await db.query<AccountRow>(
          'SELECT * FROM accounts WHERE slug = $1 AND disabled_at IS NULL',
          [slug.trim().toLowerCase()],
        );
        const row = res.rows[0];
        if (!row) return null;
        const store = await getStoreForAccount(row.id);
        return { account: toPublic(row), store };
      }
      if (bearerToken) {
        const route = await db.query<{ account_id: string }>(
          'SELECT account_id FROM mcp_token_routes WHERE token_hash = $1',
          [sha256(bearerToken)],
        );
        const accountId = route.rows[0]?.account_id;
        if (accountId) {
          const row = await findAccountById(accountId);
          if (row && !row.disabled_at) {
            const store = await getStoreForAccount(row.id);
            return { account: toPublic(row), store };
          }
        }
      }
      return { account: null, store: primaryStore };
    },

    async close() {
      for (const store of tenantStores.values()) {
        await store.close().catch(() => undefined);
      }
      tenantStores.clear();
      await db.close().catch(() => undefined);
    },
  };
}
