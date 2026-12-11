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
  | 'preview'
  | 'create'
  | 'update'
  | 'delete'
  | 'archive'
  | 'restore'
  | 'execute'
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

/**
 * Autoriza um grant no formato `módulo` (tudo), `módulo:ação`, `op:<operationId>`,
 * ou negação explícita `!<módulo>:<ação>` / `!op:<operationId>`; `*` como curinga em qualquer lado.
 */
export function grantAuthorized(
  grants: readonly string[],
  scopes: readonly string[],
  scope: string,
  module: string,
  action: AgentAction,
  operationId?: string,
): boolean {
  if (!scopes.includes(scope) && !scopes.includes('*')) return false;
  // 1. Explicit deny always wins (never allows privilege escalation via wildcards).
  for (const grant of grants) {
    if (!grant.startsWith('!')) continue;
    const target = grant.slice(1);
    if (operationId && target === `op:${operationId}`) return false;
    if (target === '*' || target === '*:*') return false;
    const split = target.indexOf(':');
    const mod = split === -1 ? target : target.slice(0, split);
    const act = split === -1 ? '*' : target.slice(split + 1);
    if ((mod === '*' || mod === module) && (act === '*' || act === action)) return false;
  }
  // 2. Explicit per-operation allow.
  if (operationId && grants.includes(`op:${operationId}`)) return true;
  // 3. Module:action matching with granular action hierarchy.
  for (const grant of grants) {
    if (grant.startsWith('!') || grant.startsWith('op:')) continue;
    const split = grant.indexOf(':');
    const mod = split === -1 ? grant : grant.slice(0, split);
    const act = split === -1 ? '*' : grant.slice(split + 1);
    if (mod !== '*' && mod !== module) continue;
    if (act === '*' || act === action) return true;
    if (act === 'read' && action === 'preview') return true;
    if (
      act === 'write' &&
      (action === 'create' ||
        action === 'update' ||
        action === 'delete' ||
        action === 'archive' ||
        action === 'restore' ||
        action === 'execute')
    )
      return true;
    if (act === 'delete' && action === 'archive') return true;
    if (act === 'update' && (action === 'restore' || action === 'execute')) return true;
    if (
      act === 'sensitive' &&
      SENSITIVE_MODULES.has(module) &&
      (action === 'read' ||
        action === 'preview' ||
        action === 'create' ||
        action === 'update' ||
        action === 'delete' ||
        action === 'archive' ||
        action === 'restore' ||
        action === 'execute')
    )
      return true;
    if (act === 'export' && module === 'export' && (action === 'read' || action === 'preview'))
      return true;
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
  goals: 'planning',
  'weekly-review': 'tasks',
  treatments: 'tasks',
  automations: 'settings',
  portability: 'export',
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
): {
  module: AgentModule;
  action: AgentAction;
  operationId?: string;
  requires?: ReadonlyArray<{ module: AgentModule; action: AgentAction; operationId?: string }>;
} | null {
  if (method !== 'GET') {
    if (method === 'POST' && path.startsWith('/api/v1/')) {
      if (path === '/api/v1/projects/preview')
        return { module: 'projects', action: 'preview', operationId: 'projects.prepare.preview' };
      if (/^\/api\/v1\/project-templates\/[^/]+\/draft$/.test(path))
        return { module: 'projects', action: 'preview', operationId: 'projects.templates.draft' };
      if (path === '/api/v1/day-plan/preview')
        return { module: 'planning', action: 'preview', operationId: 'planning.replan.preview' };
      if (path === '/api/v1/task-batches/preview')
        return { module: 'tasks', action: 'preview', operationId: 'tasks.batch.preview' };
      if (path === '/api/v1/calendar-imports/ics/preview') return { module: 'calendar', action: 'preview' };
      if (/^\/api\/v1\/study\/.*(?:content-preview|replan-preview|import-preview)$/.test(path))
        return { module: 'studies', action: 'preview' };
      if (path === '/api/v1/finance/imports/preview' || path === '/api/v1/finance/series/preview')
        return { module: 'finance', action: 'sensitive' };
      if (path === '/api/v1/knowledge/sync/preview' || path === '/api/v1/knowledge/capture')
        return { module: 'library', action: 'read' };
      if (/^\/api\/v1\/automations\/[^/]+\/preview$/.test(path))
        return { module: 'settings', action: 'preview', operationId: 'settings.automations.preview' };
      if (path === '/api/v1/portability/import/preview')
        return { module: 'export', action: 'preview', operationId: 'export.import.preview' };
      if (path === '/api/v1/portability/restore/preview')
        return { module: 'export', action: 'preview', operationId: 'export.restore.preview' };
    }
    return null;
  }
  if (!path.startsWith('/api/v1/')) {
    if (path === '/api/state')
      return { module: 'tasks', action: 'read', operationId: 'workspace.read', requires: WORKSPACE_READ_REQUIREMENTS };
    if (path === '/api/onboarding' || path.startsWith('/api/receipts/'))
      return { module: 'tasks', action: 'read' };
    return null;
  }
  if (path === '/api/v1/treatments') return { module: 'tasks', action: 'read', operationId: 'tasks.treatment.queue' };
  if (path === '/api/v1/treatments/history') return { module: 'tasks', action: 'read', operationId: 'tasks.treatment.history' };
  if (path === '/api/v1/goals') return { module: 'planning', action: 'read', operationId: 'planning.goals.read' };
  if (path === '/api/v1/weekly-review') return { module: 'tasks', action: 'read', operationId: 'activity.weekly_review' };
  if (path === '/api/v1/automations') return { module: 'settings', action: 'read', operationId: 'settings.automations.read' };
  if (path === '/api/v1/portability/trash') return { module: 'export', action: 'read', operationId: 'export.trash' };
  if (path === '/api/v1/day/overview') return { module: 'planning', action: 'read', operationId: 'planning.day_overview' };
  if (path === '/api/v1/day-plan/proposal') return { module: 'planning', action: 'read', operationId: 'planning.proposal' };
  if (path === '/api/v1/day-plan/replans') return { module: 'planning', action: 'read', operationId: 'planning.replan.history' };
  if (path === '/api/v1/scheduling-policy') return { module: 'planning', action: 'read', operationId: 'planning.policy_read' };
  if (path === '/api/v1/search') return { module: 'planning', action: 'read', operationId: 'search.query' };
  if (path === '/api/v1/project-templates') return { module: 'projects', action: 'read', operationId: 'projects.templates.read' };
  if (/^\/api\/v1\/projects\/[^/]+\/development$/.test(path))
    return { module: 'projects', action: 'read', operationId: 'projects.context.read' };
  if (path === '/api/v1/study/advanced') return { module: 'studies', action: 'read', operationId: 'studies.advanced.read' };
  if (path === '/api/v1/study/paths') return { module: 'studies', action: 'read', operationId: 'studies.paths.read' };
  if (path === '/api/v1/study/evaluations') return { module: 'studies', action: 'read', operationId: 'studies.evaluations.read' };
  if (path === '/api/v1/study') return { module: 'studies', action: 'read', operationId: 'studies.read' };
  if (path === '/api/v1/calendar') return { module: 'calendar', action: 'read', operationId: 'calendar.read' };
  if (path === '/api/v1/finance') return { module: 'finance', action: 'sensitive', operationId: 'finance.read' };
  if (path === '/api/v1/focus') return { module: 'focus', action: 'read', operationId: 'focus.read' };
  if (path === '/api/v1/notices') return { module: 'notices', action: 'read', operationId: 'notices.read' };
  if (path === '/api/v1/activity') return { module: 'tasks', action: 'read', operationId: 'activity.read' };
  if (path === '/api/v1/settings') return { module: 'settings', action: 'sensitive', operationId: 'settings.read' };
  if (path === '/api/v1/export') return { module: 'export', action: 'export', operationId: 'export.read' };
  const segment = path.slice('/api/v1/'.length).split('/')[0] ?? '';
  const module = ROUTE_MODULES[segment];
  if (!module || module === 'identity') return null;
  if (module === 'export') return { module, action: 'export' };
  if (SENSITIVE_MODULES.has(module)) return { module, action: 'sensitive' };
  return { module, action: 'read' };
}

/** Requisito de um comando: módulo pelo prefixo do tipo, ação pelo sufixo/semântica e operationId canônico (default-deny para desconhecidos). */
export function commandRequirement(type: string): { module: AgentModule; action: AgentAction; operationId?: string } | null {
  const suffix = type.split('.').at(-1) ?? '';
  const action = (): AgentAction =>
    suffix === 'delete' || suffix === 'discard'
      ? 'delete'
      : suffix === 'archive'
        ? 'archive'
        : suffix === 'restore'
          ? 'restore'
          : suffix === 'create'
            ? 'create'
            : suffix === 'run'
              ? 'execute'
              : 'update';
  if (type === 'projectNote.save') return { module: 'projects', action: 'update', operationId: 'projects.context.save' };
  if (type === 'projectDevelopment.access') return { module: 'projects', action: 'update', operationId: 'projects.context.access' };
  if (type === 'projectNote.convert') return { module: 'projects', action: 'update', operationId: 'projects.context.convert' };
  if (type === 'projectNote.archive') return { module: 'projects', action: 'archive', operationId: 'projects.context.archive' };
  if (type.startsWith('projectNote.') || type.startsWith('projectDevelopment.'))
    return { module: 'projects', action: action() };
  if (type.startsWith('treatment.')) return { module: 'tasks', action: 'update', operationId: 'tasks.treatment.save' };
  if (type.startsWith('goal.')) return { module: 'planning', action: action(), operationId: 'planning.goals.manage' };
  if (type.startsWith('automation.')) {
    const act: AgentAction =
      suffix === 'delete' ? 'delete' : suffix === 'run' ? 'execute' : 'update';
    return { module: 'settings', action: act, operationId: 'settings.automations.manage' };
  }
  if (type.startsWith('task.') || type.startsWith('activity.') || type.startsWith('checklist.')) {
    const act: AgentAction =
      suffix === 'delete'
        ? 'delete'
        : type === 'task.archive'
          ? 'archive'
          : type === 'task.restore'
            ? 'restore'
            : suffix === 'create'
              ? 'create'
              : 'update';
    const opId =
      type === 'task.create'
        ? 'tasks.create'
        : type === 'task.update'
          ? 'tasks.update'
          : type === 'task.complete' || type === 'task.reopen'
            ? 'tasks.complete'
            : type === 'task.delete' || type === 'task.archive' || type === 'task.restore'
              ? 'tasks.delete'
              : type.startsWith('task.recurrence')
                ? 'tasks.recurrence'
                : type === 'task.batch'
                  ? 'tasks.batch.apply-preview'
                  : type.startsWith('checklist.')
                    ? `tasks.checklist.${act === 'create' || act === 'delete' ? act : 'update'}`
                    : undefined;
    return { module: 'tasks', action: act, ...(opId ? { operationId: opId } : {}) };
  }
  if (
    type.startsWith('project.') ||
    type.startsWith('projectTemplate.') ||
    type.startsWith('stage.') ||
    type.startsWith('milestone.') ||
    type.startsWith('view.')
  ) {
    const act: AgentAction =
      suffix === 'delete' || type === 'project.discard'
        ? 'delete'
        : type === 'project.archive' || type === 'projectTemplate.archive'
          ? 'archive'
          : type === 'project.restore' || type === 'projectTemplate.restore'
            ? 'restore'
            : suffix === 'create' || type === 'project.prepare' || type === 'projectTemplate.save'
              ? 'create'
              : 'update';
    const opId =
      type === 'project.create'
        ? 'projects.create'
        : type === 'project.update'
          ? 'projects.update'
          : type === 'project.complete' || type === 'project.reopen'
            ? 'projects.complete'
            : type === 'project.archive' || type === 'project.restore'
              ? 'projects.archive'
              : type === 'project.prepare'
                ? 'projects.prepare.apply'
                : type === 'projectTemplate.save'
                  ? 'projects.templates.create'
                  : type === 'projectTemplate.archive'
                    ? 'projects.templates.archive'
                    : type === 'projectTemplate.restore'
                      ? 'projects.templates.restore'
                      : type.startsWith('stage.')
                        ? `projects.stages.${act === 'create' || act === 'delete' ? act : 'update'}`
                        : type.startsWith('milestone.')
                          ? `projects.milestones.${act === 'create' || act === 'delete' ? act : 'update'}`
                          : undefined;
    return { module: 'projects', action: act, ...(opId ? { operationId: opId } : {}) };
  }
  if (type.startsWith('followup.'))
    return { module: 'followups', action: action(), operationId: 'followups.manage' };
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
    return { module: 'finance', action: 'sensitive', operationId: 'finance.write' };
  if (type.startsWith('focus.')) return { module: 'focus', action: 'update', operationId: 'focus.write' };
  if (type.startsWith('routine.') || type.startsWith('routineOccurrence.'))
    return { module: 'routine', action: action() };
  if (type.startsWith('study') || type.startsWith('subject.')) {
    const act: AgentAction =
      suffix === 'delete'
        ? 'delete'
        : suffix === 'archive'
          ? 'archive'
          : suffix === 'restore'
            ? 'restore'
            : suffix === 'create' ||
                type === 'studyActivity.schedule' ||
                type === 'studySession.start' ||
                type === 'studySession.record' ||
                type === 'studyReview.generate'
              ? 'create'
              : 'update';
    const opId =
      type.startsWith('studyPath.')
        ? `studies.paths.${suffix}`
        : type.startsWith('studyEvaluation.')
          ? `studies.evaluations.${suffix}`
          : type === 'studyCurriculum.create'
            ? 'studies.curricula.create'
            : type === 'studyActivity.schedule'
              ? 'studies.activities.schedule'
              : type === 'studySession.record'
                ? 'studies.sessions.record'
                : type === 'studyReview.create'
                  ? 'studies.reviews.create'
                  : type.startsWith('studyReview.')
                    ? 'studies.reviews.manage'
                    : type === 'subject.create'
                      ? 'studies.write'
                      : undefined;
    return { module: 'studies', action: act, ...(opId ? { operationId: opId } : {}) };
  }
  if (type.startsWith('knowledge.') || type.startsWith('reference.')) return { module: 'library', action: action() };
  if (type.startsWith('notice.') || type.startsWith('noticeSettings.'))
    return { module: 'notices', action: 'update', operationId: 'notices.write' };
  if (type.startsWith('dayPlan.') || type.startsWith('schedulingPolicy.')) {
    const opId =
      type === 'dayPlan.schedule'
        ? 'planning.schedule'
        : type === 'dayPlan.replan'
          ? 'planning.replan.apply'
          : type === 'schedulingPolicy.save'
            ? 'planning.policy_save'
            : undefined;
    return { module: 'planning', action: 'update', ...(opId ? { operationId: opId } : {}) };
  }
  if (type.startsWith('calendar')) {
    const act = action();
    const opId = act === 'create' ? 'calendar.create' : act === 'delete' ? 'calendar.delete' : undefined;
    return { module: 'calendar', action: act, ...(opId ? { operationId: opId } : {}) };
  }
  if (type.startsWith('settings.'))
    return { module: 'settings', action: 'sensitive', operationId: 'settings.update' };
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
    ? grantAuthorized(grants.grants, grants.scopes, command.scope, req.module, req.action, req.operationId)
    : false;
  if (!allowed)
    throw new DomainError(
      'FORBIDDEN_ACTION',
      `A credencial do operador não tem permissão para ${req ? (req.operationId ?? `${req.module}:${req.action}`) : 'esta operação'} no âmbito ${command.scope}.`,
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
  operationId?: string,
): void {
  if (!grantAuthorized(grants.grants, grants.scopes, scope, module, action, operationId))
    throw new DomainError(
      'FORBIDDEN_ACTION',
      `A credencial do operador não tem permissão para ${operationId ?? `${module}:${action}`} no âmbito ${scope}.`,
    );
}
