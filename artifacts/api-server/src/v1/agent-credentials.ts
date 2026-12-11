// AGE-02 — Gestão de credenciais seguras do Dot: emissão com escopos/grants/expiração, rotação, revogação
// com motivo e histórico administrativo. O segredo é gerado no servidor, devolvido UMA única vez e nunca
// registrado em log/resposta/histórico (apenas o hash SHA-256 é persistido). A transição é segura: a emissão
// antiga (sem permissões) continua válida quando a migração 053 ainda não foi aplicada, mas passa a gravar
// escopos/grants/expiração assim que as colunas existirem.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { AgentPermissionProfile } from '@imperador/contracts';
import { DomainError, parseId } from '@imperador/domain';
import { DOT_FULL_GRANT, grantsColumnsReady, type Queryable } from './agent-authz';
import type { Store } from './store';

export const DOT_SCOPES = ['pessoal', 'profissional'] as const;
const GRANT_PATTERN =
  /^(?:!?(?:\*|identity|tasks|projects|followups|studies|library|finance|routine|focus|health|calendar|notices|planning|settings|export)(?::(?:\*|read|preview|create|update|delete|archive|restore|execute|export|sensitive|admin|write))?|!?op:[a-z][a-z0-9._-]{1,80})$/;
const tokenPattern = /^iv1_dot_[A-Za-z0-9_-]{64}$/;
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export const AGENT_PERMISSION_PROFILES: readonly AgentPermissionProfile[] = [
  {
    id: 'leitor_operacional',
    name: 'Leitor operacional',
    description:
      'Consulta projetos, tarefas, tratamento, metas, revisão semanal, calendário, estudos, foco, avisos, atividade e governança sanitizada, sem alterações ou finanças.',
    scopes: ['pessoal', 'profissional'],
    grants: [
      'identity:read',
      'planning:read',
      'projects:read',
      'tasks:read',
      'followups:read',
      'calendar:read',
      'studies:read',
      'focus:read',
      'notices:read',
      'settings:read',
    ],
  },
  {
    id: 'assistente_tatico',
    name: 'Assistente tático',
    description:
      'Opera rotina diária (projetos, tarefas, tratamento, metas, planejamento, acompanhamentos, calendário, estudos, foco e avisos) sem exclusões definitivas, finanças ou configurações.',
    scopes: ['pessoal', 'profissional'],
    grants: [
      'identity:read',
      'planning:read',
      'planning:preview',
      'planning:create',
      'planning:update',
      'projects:read',
      'projects:preview',
      'projects:create',
      'projects:update',
      'projects:restore',
      'tasks:read',
      'tasks:preview',
      'tasks:create',
      'tasks:update',
      'tasks:archive',
      'tasks:restore',
      'followups:read',
      'followups:create',
      'followups:update',
      'calendar:read',
      'calendar:preview',
      'calendar:create',
      'calendar:update',
      'studies:read',
      'studies:preview',
      'studies:create',
      'studies:update',
      'focus:read',
      'focus:update',
      'notices:read',
      'notices:update',
      'settings:read',
    ],
  },
  {
    id: 'operador_completo',
    name: 'Operador completo',
    description:
      'Acesso amplo aos módulos operacionais, automações, finanças, preferências e prévias de recuperação; mantém credenciais, consentimentos de projeto e importação/exportação sob controle exclusivo do proprietário.',
    scopes: ['pessoal', 'profissional'],
    grants: [
      'identity:read',
      'planning:read',
      'planning:preview',
      'planning:create',
      'planning:update',
      'planning:delete',
      'projects:read',
      'projects:preview',
      'projects:create',
      'projects:update',
      'projects:archive',
      'projects:restore',
      'projects:delete',
      'tasks:read',
      'tasks:preview',
      'tasks:create',
      'tasks:update',
      'tasks:archive',
      'tasks:restore',
      'tasks:delete',
      'followups:read',
      'followups:create',
      'followups:update',
      'followups:delete',
      'calendar:read',
      'calendar:preview',
      'calendar:create',
      'calendar:update',
      'calendar:delete',
      'studies:read',
      'studies:preview',
      'studies:create',
      'studies:update',
      'studies:archive',
      'studies:restore',
      'focus:read',
      'focus:update',
      'notices:read',
      'notices:update',
      'finance:sensitive',
      'settings:sensitive',
      'export:read',
      'export:preview',
    ],
  },
];

export interface DotCredentialDetail {
  id: string;
  actorId: 'agent:dot';
  source: 'dot';
  createdAt: string;
  revokedAt: string | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  scopes: string[];
  grants: string[];
  replacesId: string | null;
  revokedReason: string | null;
}

export interface DotCredentialIssueInput {
  scopes?: unknown;
  grants?: unknown;
  expiresInDays?: number;
  expiresInSeconds?: number;
  replacesId?: string;
  /** Quando true, revoga todas as outras credenciais ativas (resolve a divergência "uma ativa vs várias"). */
  revokeOthers?: boolean;
}

function normalizeScopes(scopes: unknown): string[] {
  if (!Array.isArray(scopes) || scopes.length === 0 || scopes.length > DOT_SCOPES.length)
    throw new DomainError('VALIDATION_ERROR', 'Escopos devem ser uma lista de "pessoal" e/ou "profissional".');
  const unique = [...new Set(scopes.map((s) => String(s)))];
  if (!unique.every((s): s is (typeof DOT_SCOPES)[number] => (DOT_SCOPES as readonly string[]).includes(s)))
    throw new DomainError('VALIDATION_ERROR', 'Escopos inválidos: use "pessoal" e/ou "profissional".');
  return unique;
}

function normalizeGrants(grants: unknown): string[] {
  if (!Array.isArray(grants) || grants.length === 0 || grants.length > 200)
    throw new DomainError('VALIDATION_ERROR', 'Permissões devem ser uma lista não vazia de "módulo", "módulo:ação" ou "op:operação".');
  const unique = [...new Set(grants.map((g) => String(g)))];
  for (const grant of unique)
    if (!GRANT_PATTERN.test(grant))
      throw new DomainError('VALIDATION_ERROR', `Permissão inválida: "${grant}". Use "módulo", "módulo:ação" ou "op:operação".`);
  return unique;
}

async function insertHistory(
  tx: Queryable,
  ownerId: string,
  credentialId: string,
  action: 'issued' | 'rotated' | 'revoked' | 'expired',
  actorId: string,
  note: string | null,
  now: string,
): Promise<void> {
  const ready = await grantsColumnsReady(tx);
  const table = (
    await tx.query(
      "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.agent_credential_history') AND attname = 'credential_id' AND NOT attisdropped",
    )
  ).rows;
  if (!ready || !table.length) return; // migração 053 ausente: sem histórico
  await tx.query(
    'INSERT INTO agent_credential_history(owner_id, credential_id, action, actor_id, note, created_at) VALUES($1,$2,$3,$4,$5,$6)',
    [ownerId, credentialId, action, actorId, note, now],
  );
}

async function readDetail(
  tx: Queryable,
  ownerId: string,
  id: string,
): Promise<DotCredentialDetail> {
  const ready = await grantsColumnsReady(tx);
  const row = (
    await tx.query<{
      id: string;
      created_at: string | Date;
      revoked_at: string | Date | null;
      replaces_id: string | null;
      scopes: string[] | null;
      grants: string[] | null;
      expires_at: string | Date | null;
      last_used_at: string | Date | null;
      revoked_reason: string | null;
    }>(
      ready
        ? `SELECT id, created_at, revoked_at, replaces_id, scopes, grants, expires_at, last_used_at, revoked_reason FROM agent_credentials WHERE owner_id=$1 AND id=$2`
        : `SELECT id, created_at, revoked_at, replaces_id, NULL::text[] AS scopes, NULL::text[] AS grants, NULL::timestamptz AS expires_at, NULL::timestamptz AS last_used_at, NULL::text AS revoked_reason FROM agent_credentials WHERE owner_id=$1 AND id=$2`,
      [ownerId, id],
    )
  ).rows[0];
  if (!row) throw new DomainError('NOT_FOUND', 'Credencial não encontrada.');
  return {
    id: row.id,
    actorId: 'agent:dot',
    source: 'dot',
    createdAt: new Date(row.created_at).toISOString(),
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    scopes: Array.isArray(row.scopes) && row.scopes.length ? row.scopes : ['pessoal', 'profissional'],
    grants: Array.isArray(row.grants) && row.grants.length ? row.grants : [DOT_FULL_GRANT],
    replacesId: row.replaces_id,
    revokedReason: row.revoked_reason,
  };
}

/** Emite uma credencial (gerando o segredo) com escopos/grants/expiração opcionais. O segredo volta uma vez. */
export async function issueDotCredentialScoped(
  store: Store,
  input: DotCredentialIssueInput,
): Promise<{ credential: DotCredentialDetail; token: string }> {
  const scopes = normalizeScopes(input.scopes);
  const grants = normalizeGrants(input.grants);
  if (input.expiresInDays !== undefined && input.expiresInSeconds !== undefined)
    throw new DomainError('VALIDATION_ERROR', 'Informe apenas uma unidade de expiração.');
  if (input.expiresInSeconds !== undefined && (!Number.isInteger(input.expiresInSeconds) || input.expiresInSeconds < 60 || input.expiresInSeconds > 86_400))
    throw new DomainError('VALIDATION_ERROR', 'A expiração em segundos deve ficar entre 60 e 86400.');
  const expiresAt =
    input.expiresInSeconds !== undefined
      ? new Date(Date.now() + input.expiresInSeconds * 1000).toISOString()
      : input.expiresInDays === undefined
        ? null
        : new Date(Date.now() + input.expiresInDays * 86_400_000).toISOString();
  const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
  const hash = tokenHash(token);
  const credential = await store.runHostedAuth(async (tx) => {
    const ready = await grantsColumnsReady(tx);
    const now = new Date().toISOString();
    const replacesId = input.replacesId === undefined ? null : parseId(input.replacesId, 'Credencial');
    if (replacesId) {
      const replaced = ready
        ? await tx.query(
            "UPDATE agent_credentials SET revoked_at=COALESCE(revoked_at, now()), revoked_reason='rotated', revoked_by='user:local' WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL",
            [store.owner.id, replacesId],
          )
        : await tx.query(
            'UPDATE agent_credentials SET revoked_at=now() WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL',
            [store.owner.id, replacesId],
          );
      if (replaced.affectedRows !== 1)
        throw new DomainError('NOT_FOUND', 'Credencial ativa não encontrada para rotação.');
      await insertHistory(tx, store.owner.id, replacesId, 'rotated', 'user:local', null, now);
    }
    if (input.revokeOthers) {
      if (ready)
        await tx.query(
          "UPDATE agent_credentials SET revoked_at=COALESCE(revoked_at, now()), revoked_reason='revoked', revoked_by='user:local' WHERE owner_id=$1 AND revoked_at IS NULL",
          [store.owner.id],
        );
      else
        await tx.query('UPDATE agent_credentials SET revoked_at=now() WHERE owner_id=$1 AND revoked_at IS NULL', [
          store.owner.id,
        ]);
    }
    const id = randomUUID();
    if (ready) {
      await tx.query(
        `INSERT INTO agent_credentials(id,owner_id,actor_id,source,token_hash,created_at,replaces_id,scopes,grants,expires_at) VALUES($1,$2,'agent:dot','dot',$3,$4,$5,$6,$7,$8)`,
        [id, store.owner.id, hash, now, replacesId, scopes, grants, expiresAt],
      );
    } else {
      await tx.query(
        `INSERT INTO agent_credentials(id,owner_id,actor_id,source,token_hash,created_at,replaces_id) VALUES($1,$2,'agent:dot','dot',$3,$4,$5)`,
        [id, store.owner.id, hash, now, replacesId],
      );
    }
    await insertHistory(tx, store.owner.id, id, 'issued', 'user:local', null, now);
    return readDetail(tx, store.owner.id, id);
  });
  return { credential, token };
}

/** Revoga uma credencial (idempotente), registrando motivo e histórico. */
export async function revokeDotCredentialScoped(
  store: Store,
  id: string,
  reason: string | null,
): Promise<DotCredentialDetail> {
  const credentialId = parseId(id, 'Credencial');
  return store.runHostedAuth(async (tx) => {
    const now = new Date().toISOString();
    const ready = await grantsColumnsReady(tx);
    const changed = ready
      ? await tx.query(
          'UPDATE agent_credentials SET revoked_at=COALESCE(revoked_at, now()), revoked_reason=COALESCE(revoked_reason,$3), revoked_by=COALESCE(revoked_by,$4) WHERE owner_id=$1 AND id=$2',
          [store.owner.id, credentialId, reason, 'user:local'],
        )
      : await tx.query('UPDATE agent_credentials SET revoked_at=COALESCE(revoked_at, now()) WHERE owner_id=$1 AND id=$2', [
          store.owner.id,
          credentialId,
        ]);
    if (changed.affectedRows !== 1) throw new DomainError('NOT_FOUND', 'Credencial não encontrada.');
    await insertHistory(tx, store.owner.id, credentialId, 'revoked', 'user:local', reason, now);
    return readDetail(tx, store.owner.id, credentialId);
  });
}

/** Atualiza escopos e permissões de uma credencial ativa (somente proprietário) sem expor segredos. */
export async function updateDotCredentialGrants(
  store: Store,
  id: string,
  input: { scopes: unknown; grants: unknown; note?: string | null },
): Promise<DotCredentialDetail> {
  const credentialId = parseId(id, 'Credencial');
  const scopes = normalizeScopes(input.scopes);
  const grants = normalizeGrants(input.grants);
  const note =
    typeof input.note === 'string' && input.note.trim()
      ? input.note.trim().slice(0, 300)
      : `Permissões atualizadas (${scopes.join(', ')}; ${grants.length} grant(s))`;
  return store.runHostedAuth(async (tx) => {
    const ready = await grantsColumnsReady(tx);
    if (!ready)
      throw new DomainError('INVALID_STATE', 'O esquema de permissões granulares ainda não está ativo.');
    const now = new Date().toISOString();
    const updated = await tx.query(
      'UPDATE agent_credentials SET scopes=$3, grants=$4 WHERE owner_id=$1 AND id=$2 AND revoked_at IS NULL',
      [store.owner.id, credentialId, scopes, grants],
    );
    if (updated.affectedRows !== 1)
      throw new DomainError('NOT_FOUND', 'Credencial ativa não encontrada para atualização.');
    // Keep any active OAuth refresh token tied to this credential in sync with owner's updated grants/scopes.
    const hasRefresh = (
      await tx.query(
        "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.mcp_oauth_refresh_tokens') AND attname = 'credential_id' AND NOT attisdropped",
      )
    ).rows.length > 0;
    if (hasRefresh) {
      await tx.query(
        'UPDATE mcp_oauth_refresh_tokens SET scopes=$3, grants=$4 WHERE owner_id=$1 AND credential_id=$2 AND revoked_at IS NULL',
        [store.owner.id, credentialId, scopes, grants],
      );
    }
    await insertHistory(tx, store.owner.id, credentialId, 'rotated', 'user:local', note, now);
    return readDetail(tx, store.owner.id, credentialId);
  });
}

export interface DotCredentialHistoryEntry {
  id: number;
  credentialId: string;
  action: 'issued' | 'rotated' | 'revoked' | 'expired';
  actorId: string;
  note: string | null;
  createdAt: string;
}

/** Histórico sanitizado de emissão, atualização e revogação de credenciais (sem segredos). */
export async function listDotCredentialHistory(store: Store): Promise<DotCredentialHistoryEntry[]> {
  return store.runHostedAuth(async (tx) => {
    const ready = await grantsColumnsReady(tx);
    if (!ready) return [];
    const table = (
      await tx.query(
        "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.agent_credential_history') AND attname = 'credential_id' AND NOT attisdropped",
      )
    ).rows;
    if (!table.length) return [];
    const { rows } = await tx.query<{
      id: number;
      credential_id: string;
      action: 'issued' | 'rotated' | 'revoked' | 'expired';
      actor_id: string;
      note: string | null;
      created_at: string | Date;
    }>(
      'SELECT id, credential_id, action, actor_id, note, created_at FROM agent_credential_history WHERE owner_id=$1 ORDER BY created_at DESC, id DESC LIMIT 50',
      [store.owner.id],
    );
    return rows.map((r) => ({
      id: Number(r.id),
      credentialId: r.credential_id,
      action: r.action,
      actorId: r.actor_id,
      note: r.note,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  });
}

/** Lista detalhada (escopos, permissões, expiração, última utilização) para a UI resolver a divergência. */
export async function listDotCredentialsDetailed(store: Store): Promise<DotCredentialDetail[]> {
  return store.runHostedAuth(async (tx) => {
    const ready = await grantsColumnsReady(tx);
    const rows = await tx.query<{ id: string }>(
      ready
        ? 'SELECT id FROM agent_credentials WHERE owner_id=$1 ORDER BY created_at DESC, id LIMIT 50'
        : 'SELECT id FROM agent_credentials WHERE owner_id=$1 ORDER BY created_at DESC, id LIMIT 50',
      [store.owner.id],
    );
    return Promise.all(rows.rows.map((r) => readDetail(tx, store.owner.id, r.id)));
  });
}
