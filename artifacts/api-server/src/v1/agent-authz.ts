// AGE-01 — Autorização granular do Dot no SERVIDOR. O token deixa de ser binário (válido/inválido) e passa a
// carregar escopos (âmbitos) e permissões (módulo:ação). A verificação é server-side em dois pontos:
//   * leituras (GET): no dispatcher HTTP (app.ts), antes de qualquer consulta;
//   * escritas (comandos): no executor (executeCommand), com o tipo exato do comando.
// A autorização é default-deny para credenciais restritas; somente o grant "*:*" (ou a ausência da migração 053,
// comportamento legado preservado para transição) concede autoridade plena. Nada de token em log.
import type { Transaction } from '@electric-sql/pglite';
import type { TrustedActor } from './executor';
import type { Store } from './store';
import { DomainError } from '@imperador/domain';

export type Queryable = Pick<Transaction, 'query'>;

/** Grant curinga que representa autoridade plena (legado ou emissão deliberadamente aberta). */
export const DOT_FULL_GRANT = '*:*';

export type AgentAction =
  | 'read'
  | 'create'
  | 'update'
  | 'delete'
  | 'export'
  | 'sensitive'
  | 'admin'
  | 'write';

export type AgentModule =
  | 'identity'
  | 'tasks'
  | 'projects'
  | 'followups'
  | 'studies'
  | 'library'
  | 'finance'
  | 'routine'
  | 'focus'
  | 'health'
  | 'calendar'
  | 'notices'
  | 'planning'
  | 'settings'
  | 'export';

/** Estado agregado contém todos estes módulos; REST e MCP usam o mesmo requisito. */
export const WORKSPACE_READ_REQUIREMENTS: ReadonlyArray<{ module: AgentModule; action: AgentAction }> =
  (['projects', 'tasks', 'followups', 'studies', 'calendar', 'focus'] as const)
    .map((module) => ({ module, action: 'read' }));

/** Módulos descontinuados na V1.1: comandos do Dot são recusados, preservando o domínio interno. */
const DISCONTINUED_DOT_PREFIXES = [
  'knowledge.',
  'reference.',
  'routine.',
  'routineOccurrence.',
  'health.',
  'healthFactor.',
  'healthCheckin.',
] as const;

export interface AgentGrants {
  credentialId: string;
  scopes: string[];
  grants: string[];
  expiresAt: string | null;
  revokedAt: string | null;
}

/** True quando a migração 053 já aplicou as colunas de permissão (senão: comportamento legado pleno). */
export async function grantsColumnsReady(tx: Queryable): Promise<boolean> {
  const { rows } = await tx.query(
    "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.agent_credentials') AND attname = 'grants' AND NOT attisdropped",
  );
  return rows.length > 0;
}

export async function loadAgentGrantsTx(
  tx: Queryable,
  ownerId: string,
  credentialId: string,
): Promise<AgentGrants | null> {
  if (!(await grantsColumnsReady(tx)))
    return { credentialId, scopes: ['pessoal', 'profissional'], grants: [DOT_FULL_GRANT], expiresAt: null, revokedAt: null };
  const { rows } = await tx.query<{
    scopes: string[];
    grants: string[];
    expires_at: string | Date | null;
    revoked_at: string | Date | null;
  }>('SELECT scopes, grants, expires_at, revoked_at FROM agent_credentials WHERE owner_id=$1 AND id=$2', [
    ownerId,
    credentialId,
  ]);
  if (!rows[0]) return null;
  const row = rows[0];
  return {
    credentialId,
    scopes: Array.isArray(row.scopes) ? row.scopes : ['pessoal', 'profissional'],
    grants: Array.isArray(row.grants) && row.grants.length ? row.grants : [DOT_FULL_GRANT],
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
  };
}

/** Carrega as permissões via fila de transações do banco (para o dispatcher HTTP, que não tem tx próprio). */
export async function loadAgentGrantsStore(store: Store, credentialId: string): Promise<AgentGrants | null> {
  return store.runHostedAuth((tx) => loadAgentGrantsTx(tx, store.owner.id, credentialId));
}

/** Autoriza um grant no formato `módulo` (tudo) ou `módulo:ação`; `*` como curinga em qualquer lado. */
export function grantAuthorized(
  grants: readonly string[],
  scopes: readonly string[],
  scope: string,
  module: string,
  action: AgentAction,
): boolean {
  if (!scopes.includes(scope) && !scopes.includes('*')) return false;
  for (const grant of grants) {
    const split = grant.indexOf(':');
    const mod = split === -1 ? grant : grant.slice(0, split);
    const act = split === -1 ? '*' : grant.slice(split + 1);
    if (mod !== '*' && mod !== module) continue;
    if (act === '*' || act === action) return true;
    if (act === 'write' && (action === 'create' || action === 'update' || action === 'delete')) return true;
  }
  return false;
}

/** Módulo → sensibilidade: leitura destes módulos exige o grant `:sensitive` (ou `*:*`). */
const SENSITIVE_MODULES: ReadonlySet<string> = new Set(['health', 'finance', 'settings']);

const ROUTE_MODULES: Record<string, AgentModule> = {
  identity: 'identity',
  capabilities: 'identity',
  activity: 'tasks',
  receipts: 'tasks',
  projects: 'projects',
  'project-stages': 'projects',
  'project-milestones': 'projects',
  'project-relations': 'projects',
  'project-templates': 'projects',
  tasks: 'tasks',
  'task-activities': 'tasks',
  'task-batches': 'tasks',
  'task-views': 'tasks',
  followups: 'followups',
  'followup-checks': 'followups',
  study: 'studies',
  'study-subjects': 'studies',
  'study-programs': 'studies',
  knowledge: 'library',
  references: 'library',
  files: 'library',
  finance: 'finance',
  routines: 'routine',
  focus: 'focus',
  health: 'health',
  calendar: 'calendar',
  'calendar-events': 'calendar',
  'calendar-imports': 'calendar',
  notices: 'notices',
  'notice-settings': 'notices',
  day: 'planning',
  'day-plan': 'planning',
  'scheduling-policy': 'planning',
  search: 'planning',
  settings: 'settings',
  export: 'export',
};

/**
 * Requisito de uma rota. Escritas (não-GET) que passam pelo executor devolvem null (são avaliadas em
 * executeCommand com o tipo exato do comando). Rotas não-GET de prévia/rascunho/captura que NÃO chamam
 * o executor são autorizadas aqui para não burlarem os grants granulares.
 */
export function routeRequirement(
  method: string,
  path: string,
): { module: AgentModule; action: AgentAction; requires?: typeof WORKSPACE_READ_REQUIREMENTS } | null {
  if (method !== 'GET') {
    if (method === 'POST' && path.startsWith('/api/v1/')) {
      if (path === '/api/v1/projects/preview' || /^\/api\/v1\/project-templates\/[^/]+\/draft$/.test(path))
        return { module: 'projects', action: 'read' };
      if (path === '/api/v1/day-plan/preview') return { module: 'planning', action: 'read' };
      if (path === '/api/v1/task-batches/preview') return { module: 'tasks', action: 'read' };
      if (path === '/api/v1/calendar-imports/ics/preview') return { module: 'calendar', action: 'read' };
      if (/^\/api\/v1\/study\/.*(?:content-preview|replan-preview|import-preview)$/.test(path))
        return { module: 'studies', action: 'read' };
      if (path === '/api/v1/finance/imports/preview' || path === '/api/v1/finance/series/preview')
        return { module: 'finance', action: 'sensitive' };
      if (path === '/api/v1/knowledge/sync/preview' || path === '/api/v1/knowledge/capture')
        return { module: 'library', action: 'read' };
    }
    return null;
  }
  if (!path.startsWith('/api/v1/')) {
    if (path === '/api/state') return { module: 'tasks', action: 'read', requires: WORKSPACE_READ_REQUIREMENTS };
    if (path === '/api/onboarding' || path.startsWith('/api/receipts/'))
      return { module: 'tasks', action: 'read' };
    return null;
  }
  const segment = path.slice('/api/v1/'.length).split('/')[0] ?? '';
  const module = ROUTE_MODULES[segment];
  if (!module || module === 'identity') return null;
  if (module === 'export') return { module, action: 'export' };
  if (SENSITIVE_MODULES.has(module)) return { module, action: 'sensitive' };
  return { module, action: 'read' };
}

/** Requisito de um comando: módulo pelo prefixo do tipo, ação pelo sufixo/semântica (default-deny para desconhecidos). */
export function commandRequirement(type: string): { module: AgentModule; action: AgentAction } | null {
  const suffix = type.split('.').at(-1) ?? '';
  const action = (): AgentAction =>
    suffix === 'delete' || suffix === 'discard' ? 'delete' : suffix === 'create' ? 'create' : 'update';
  if (type==='projectNote.save') return {module:'projects',action:'update'};
  if (type.startsWith('task.') || type.startsWith('activity.') || type.startsWith('checklist.')) {
    const act: AgentAction =
      suffix === 'delete' || type === 'task.archive' ? 'delete' : suffix === 'create' ? 'create' : 'update';
    return { module: 'tasks', action: act };
  }
  if (
    type.startsWith('project.') ||
    type.startsWith('projectTemplate.') ||
    type.startsWith('stage.') ||
    type.startsWith('milestone.') ||
    type.startsWith('view.')
  ) {
    const act: AgentAction =
      suffix === 'delete' || type === 'project.discard' || type === 'project.archive' || type === 'projectTemplate.archive'
        ? 'delete'
        : suffix === 'create' || type === 'project.prepare' || type === 'projectTemplate.save'
          ? 'create'
          : 'update';
    return { module: 'projects', action: act };
  }
  if (type.startsWith('followup.')) return { module: 'followups', action: action() };
  if (type.startsWith('health.') || type.startsWith('healthCheckin.') || type.startsWith('healthFactor.'))
    return { module: 'health', action: 'sensitive' };
  if (
    type.startsWith('finance.') ||
    type.startsWith('financeAccount.') ||
    type.startsWith('financeCategory.') ||
    type.startsWith('financeObligation.') ||
    type.startsWith('financeSeries.') ||
    type.startsWith('financeSettlement.') ||
    type.startsWith('financeTransfer.') ||
    type.startsWith('financeMovement.') ||
    type.startsWith('financeBudget.')
  )
    return { module: 'finance', action: 'sensitive' };
  if (type.startsWith('focus.')) return { module: 'focus', action: 'update' };
  if (type.startsWith('routine.') || type.startsWith('routineOccurrence.'))
    return { module: 'routine', action: action() };
  if (type.startsWith('study') || type.startsWith('subject.')) {
    const act: AgentAction =
      suffix === 'delete'
        ? 'delete'
        : suffix === 'create' ||
            type === 'studyActivity.schedule' ||
            type === 'studySession.start' ||
            type === 'studySession.record' ||
            type === 'studyReview.generate'
          ? 'create'
          : 'update';
    return { module: 'studies', action: act };
  }
  if (type.startsWith('knowledge.') || type.startsWith('reference.')) return { module: 'library', action: action() };
  if (type.startsWith('notice.') || type.startsWith('noticeSettings.')) return { module: 'notices', action: 'update' };
  if (type.startsWith('dayPlan.') || type.startsWith('schedulingPolicy.'))
    return { module: 'planning', action: 'update' };
  if (type.startsWith('calendar')) return { module: 'calendar', action: action() };
  if (type.startsWith('settings.')) return { module: 'settings', action: 'sensitive' };
  return null;
}

/**
 * Verificação server-side de escritas (chamada dentro de executeCommand). Cobre também expiração e revogação,
 * e atualiza a última utilização. Quando a migração 053 ainda não foi aplicada, é um no-op (transição).
 */
export async function assertDotCommand(
  tx: Queryable,
  ownerId: string,
  actor: TrustedActor,
  command: { type: string; scope: string },
  now: Date,
): Promise<void> {
  if (actor.source !== 'dot' || !actor.credentialId) return;
  if (DISCONTINUED_DOT_PREFIXES.some((prefix) => command.type.startsWith(prefix)))
    throw new DomainError(
      'FORBIDDEN_ACTION',
      'Este módulo foi descontinuado na V1.1 e não está disponível para o operador Dot.',
    );
  if (!(await grantsColumnsReady(tx))) return;
  const grants = await loadAgentGrantsTx(tx, ownerId, actor.credentialId);
  if (!grants) throw new DomainError('UNAUTHORIZED', 'A credencial do operador não é válida.');
  if (grants.revokedAt) throw new DomainError('UNAUTHORIZED', 'A credencial do operador foi revogada.');
  if (grants.expiresAt && new Date(grants.expiresAt).getTime() <= now.getTime())
    throw new DomainError('UNAUTHORIZED', 'A credencial do operador expirou.');
  const req = commandRequirement(command.type);
  const allowed = req
    ? grantAuthorized(grants.grants, grants.scopes, command.scope, req.module, req.action)
    : false;
  if (!allowed)
    throw new DomainError(
      'FORBIDDEN_ACTION',
      `A credencial do operador não tem permissão para ${req ? `${req.module}:${req.action}` : 'esta operação'} no âmbito ${command.scope}.`,
    );
  await tx.query('UPDATE agent_credentials SET last_used_at=$3 WHERE owner_id=$1 AND id=$2', [
    ownerId,
    actor.credentialId,
    now.toISOString(),
  ]);
}

/** Verificação server-side de leitura (chamada no dispatcher HTTP antes de GET). */
export function assertRouteAuthorized(
  grants: AgentGrants,
  scope: string,
  module: AgentModule,
  action: AgentAction,
): void {
  if (!grantAuthorized(grants.grants, grants.scopes, scope, module, action))
    throw new DomainError(
      'FORBIDDEN_ACTION',
      `A credencial do operador não tem permissão para ${module}:${action} no âmbito ${scope}.`,
    );
}
