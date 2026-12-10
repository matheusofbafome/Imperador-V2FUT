// V2 — Descoberta versionada de identidade, capacidades, limites, fuso e permissões efetivas (REST + MCP).
import { createHash } from 'node:crypto';
import {
  API_LIMITS,
  CONTRACT_VERSION,
  PRODUCT_NAME,
  PRODUCT_VERSION,
  SUPPORTED_MCP_PROTOCOL_VERSIONS,
  type ActiveModuleId,
  type ApiIdentity,
  type EffectivePermissions,
  type EffectiveTimeZone,
  type MissingPermission,
  type ModuleCapability,
  type OperationCapability,
  type PermissionAction,
  type RuntimeEnvironment,
  type Scope,
  type ServerRuntimeKind,
  type StorageBackendKind,
} from '@imperador/contracts';
import type { TrustedActor } from './executor';
import { DOT_FULL_GRANT, grantAuthorized, type AgentAction, type AgentGrants } from './agent-authz';

const ALL_SCOPES: readonly Scope[] = ['pessoal', 'profissional'];
const PERSONAL_ONLY: readonly Scope[] = ['pessoal'];

interface ModuleDefinition {
  id: ActiveModuleId;
  scopes: readonly Scope[];
  sensitive: boolean;
  actions: readonly PermissionAction[];
}

/**
 * Catálogo canônico de módulos ativos na V2.
 * Módulos descontinuados (Conhecimento/Biblioteca, Rotina, Saúde) permanecem fora deste catálogo.
 */
export const ACTIVE_MODULE_DEFINITIONS: readonly ModuleDefinition[] = [
  { id: 'identity', scopes: ALL_SCOPES, sensitive: false, actions: ['read'] },
  { id: 'planning', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'update'] },
  { id: 'projects', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'create', 'update', 'delete'] },
  { id: 'tasks', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'create', 'update', 'delete'] },
  { id: 'followups', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'create', 'update', 'delete'] },
  { id: 'calendar', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'create', 'update', 'delete'] },
  { id: 'studies', scopes: PERSONAL_ONLY, sensitive: false, actions: ['read', 'create', 'update', 'delete'] },
  { id: 'finance', scopes: ALL_SCOPES, sensitive: true, actions: ['sensitive'] },
  { id: 'focus', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'update'] },
  { id: 'notices', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'update'] },
  { id: 'atena', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'update'] },
  { id: 'activity', scopes: ALL_SCOPES, sensitive: false, actions: ['read'] },
  { id: 'search', scopes: ALL_SCOPES, sensitive: false, actions: ['read'] },
  { id: 'settings', scopes: ALL_SCOPES, sensitive: true, actions: ['sensitive'] },
  { id: 'export', scopes: ALL_SCOPES, sensitive: true, actions: ['export'] },
];

interface OperationDefinition {
  id: string;
  module: ActiveModuleId;
  /** Módulo usado no engine de grants (`agent-authz.ts`) quando difere do id lógico. */
  authzModule: string;
  action: PermissionAction;
  scopes: readonly Scope[];
  rest?: { method: string; path: string };
  mcpTool?: string;
  /** Operações exclusivas da sessão humana (nunca autorizadas a agentes). */
  humanOnly?: boolean;
}

/**
 * Catálogo unificado de operações REST e MCP nos módulos ativos da V2.
 * Garante paridade de descoberta entre REST (/api/v1/identity, /api/v1/capabilities) e MCP.
 */
export const ACTIVE_OPERATION_DEFINITIONS: readonly OperationDefinition[] = [
  {
    id: 'identity.read',
    module: 'identity',
    authzModule: 'identity',
    action: 'read',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/v1/identity' },
    mcpTool: 'imperador_get_identity',
  },
  {
    id: 'workspace.read',
    module: 'projects',
    authzModule: 'projects',
    action: 'read',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/state' },
    mcpTool: 'imperador_get_workspace',
  },
  {
    id: 'planning.day_overview',
    module: 'planning',
    authzModule: 'planning',
    action: 'read',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/v1/day/overview' },
    mcpTool: 'imperador_get_day_overview',
  },
  {
    id: 'planning.policy_read',
    module: 'planning',
    authzModule: 'planning',
    action: 'read',
    scopes: PERSONAL_ONLY,
    rest: { method: 'GET', path: '/api/v1/scheduling-policy' },
    mcpTool: 'imperador_get_scheduling_policy',
  },
  {
    id: 'planning.policy_save',
    module: 'planning',
    authzModule: 'planning',
    action: 'update',
    scopes: PERSONAL_ONLY,
    rest: { method: 'PUT', path: '/api/v1/scheduling-policy' },
    mcpTool: 'imperador_save_scheduling_policy',
  },
  {
    id: 'search.query',
    module: 'search',
    authzModule: 'planning',
    action: 'read',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/v1/search' },
    mcpTool: 'imperador_search',
  },
  {
    id: 'projects.create',
    module: 'projects',
    authzModule: 'projects',
    action: 'create',
    scopes: ALL_SCOPES,
    rest: { method: 'POST', path: '/api/v1/projects' },
    mcpTool: 'imperador_create_project',
  },
  {
    id: 'projects.update',
    module: 'projects',
    authzModule: 'projects',
    action: 'update',
    scopes: ALL_SCOPES,
    rest: { method: 'PATCH', path: '/api/v1/projects/:id' },
    mcpTool: 'imperador_update_project',
  },
  {
    id: 'projects.archive',
    module: 'projects',
    authzModule: 'projects',
    action: 'delete',
    scopes: ALL_SCOPES,
    rest: { method: 'DELETE', path: '/api/v1/projects/:id' },
    mcpTool: 'imperador_archive_project',
  },
  {
    id: 'tasks.create',
    module: 'tasks',
    authzModule: 'tasks',
    action: 'create',
    scopes: ALL_SCOPES,
    rest: { method: 'POST', path: '/api/v1/tasks' },
    mcpTool: 'imperador_create_task',
  },
  {
    id: 'tasks.update',
    module: 'tasks',
    authzModule: 'tasks',
    action: 'update',
    scopes: ALL_SCOPES,
    rest: { method: 'PATCH', path: '/api/v1/tasks/:id' },
    mcpTool: 'imperador_update_task',
  },
  {
    id: 'tasks.complete',
    module: 'tasks',
    authzModule: 'tasks',
    action: 'update',
    scopes: ALL_SCOPES,
    rest: { method: 'POST', path: '/api/v1/tasks/:id/complete' },
    mcpTool: 'imperador_complete_task',
  },
  {
    id: 'tasks.delete',
    module: 'tasks',
    authzModule: 'tasks',
    action: 'delete',
    scopes: ALL_SCOPES,
    rest: { method: 'DELETE', path: '/api/v1/tasks/:id' },
    mcpTool: 'imperador_delete_or_archive_task',
  },
  {
    id: 'tasks.recurrence',
    module: 'tasks',
    authzModule: 'tasks',
    action: 'update',
    scopes: ALL_SCOPES,
    rest: { method: 'POST', path: '/api/commands' },
    mcpTool: 'imperador_set_task_recurrence',
  },
  {
    id: 'followups.manage',
    module: 'followups',
    authzModule: 'followups',
    action: 'update',
    scopes: ALL_SCOPES,
    rest: { method: 'POST', path: '/api/v1/followups' },
    mcpTool: 'imperador_manage_followup',
  },
  {
    id: 'calendar.read',
    module: 'calendar',
    authzModule: 'calendar',
    action: 'read',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/v1/calendar' },
    mcpTool: 'imperador_get_calendar',
  },
  {
    id: 'calendar.create',
    module: 'calendar',
    authzModule: 'calendar',
    action: 'create',
    scopes: ALL_SCOPES,
    rest: { method: 'POST', path: '/api/v1/calendar-events' },
    mcpTool: 'imperador_create_calendar_event',
  },
  {
    id: 'calendar.delete',
    module: 'calendar',
    authzModule: 'calendar',
    action: 'delete',
    scopes: ALL_SCOPES,
    rest: { method: 'DELETE', path: '/api/v1/calendar-events/:id' },
    mcpTool: 'imperador_delete_calendar_event',
  },
  {
    id: 'studies.read',
    module: 'studies',
    authzModule: 'studies',
    action: 'read',
    scopes: PERSONAL_ONLY,
    rest: { method: 'GET', path: '/api/v1/study' },
    mcpTool: 'imperador_get_studies',
  },
  {
    id: 'studies.write',
    module: 'studies',
    authzModule: 'studies',
    action: 'create',
    scopes: PERSONAL_ONLY,
    rest: { method: 'POST', path: '/api/v1/study-subjects' },
    mcpTool: 'imperador_create_study_subject',
  },
  {
    id: 'finance.read',
    module: 'finance',
    authzModule: 'finance',
    action: 'sensitive',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/v1/finance' },
    mcpTool: 'imperador_get_finance',
  },
  {
    id: 'finance.write',
    module: 'finance',
    authzModule: 'finance',
    action: 'sensitive',
    scopes: ALL_SCOPES,
    rest: { method: 'POST', path: '/api/commands' },
    mcpTool: 'imperador_finance_action',
  },
  {
    id: 'focus.read',
    module: 'focus',
    authzModule: 'focus',
    action: 'read',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/v1/focus' },
    mcpTool: 'imperador_get_focus',
  },
  {
    id: 'focus.write',
    module: 'focus',
    authzModule: 'focus',
    action: 'update',
    scopes: ALL_SCOPES,
    rest: { method: 'POST', path: '/api/commands' },
    mcpTool: 'imperador_focus_action',
  },
  {
    id: 'notices.read',
    module: 'notices',
    authzModule: 'notices',
    action: 'read',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/v1/notices' },
    mcpTool: 'imperador_get_notices',
  },
  {
    id: 'notices.write',
    module: 'notices',
    authzModule: 'notices',
    action: 'update',
    scopes: ALL_SCOPES,
    rest: { method: 'POST', path: '/api/commands' },
    mcpTool: 'imperador_manage_notice',
  },
  {
    id: 'atena.chat',
    module: 'atena',
    authzModule: 'atena',
    action: 'update',
    scopes: ALL_SCOPES,
    rest: { method: 'POST', path: '/api/atena/messages' },
    humanOnly: true,
  },
  {
    id: 'activity.read',
    module: 'activity',
    authzModule: 'tasks',
    action: 'read',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/v1/activity' },
    mcpTool: 'imperador_get_activity',
  },
  {
    id: 'settings.read',
    module: 'settings',
    authzModule: 'settings',
    action: 'sensitive',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/v1/settings' },
    mcpTool: 'imperador_get_owner_settings',
  },
  {
    id: 'settings.update',
    module: 'settings',
    authzModule: 'settings',
    action: 'sensitive',
    scopes: ALL_SCOPES,
    rest: { method: 'PUT', path: '/api/v1/settings' },
    mcpTool: 'imperador_update_owner_settings',
  },
  {
    id: 'export.read',
    module: 'export',
    authzModule: 'export',
    action: 'export',
    scopes: ALL_SCOPES,
    rest: { method: 'GET', path: '/api/v1/export' },
  },
];

export function detectRuntimeEnvironment(env: Record<string, string | undefined> = process.env): RuntimeEnvironment {
  if (env.NODE_ENV === 'production') return 'production';
  if (env.NODE_ENV === 'test' || env.VITEST === 'true') return 'test';
  return 'development';
}

/** Identificador estável e sem dados sensíveis para a instância do proprietário/modo. */
export function stableInstanceId(ownerId: string, mode: 'local' | 'hosted'): string {
  const digest = createHash('sha256').update(`imperador-instance:${mode}:${ownerId}`).digest('hex').slice(0, 16);
  return `imp-${mode}-${digest}`;
}

function isAllowedForCaller(
  actor: TrustedActor,
  grants: AgentGrants | null,
  scope: Scope,
  authzModule: string,
  action: PermissionAction,
  humanOnly = false,
): boolean {
  if (actor.source === 'user') return true;
  if (humanOnly) return false;
  if (authzModule === 'identity' && action === 'read') return true;
  if (!grants) return true; // Token de ambiente sem restrições granulares (acesso pleno).
  return grantAuthorized(grants.grants, grants.scopes, scope, authzModule, action as AgentAction);
}

export interface BuildDiscoveryInput {
  ownerId: string;
  actor: TrustedActor;
  grants: AgentGrants | null;
  mode: 'local' | 'hosted';
  runtime?: ServerRuntimeKind;
  storage?: StorageBackendKind;
  environment?: RuntimeEnvironment;
  timeZone: EffectiveTimeZone;
}

export function buildApiIdentity(input: BuildDiscoveryInput): ApiIdentity {
  const { ownerId, actor, grants, mode, timeZone } = input;
  const runtime: ServerRuntimeKind = input.runtime ?? 'process';
  const storage: StorageBackendKind = input.storage ?? (mode === 'hosted' ? 'postgres' : 'pglite');
  const environment = input.environment ?? detectRuntimeEnvironment();

  const isOwner = actor.source === 'user';
  const effectiveScopes: Scope[] = isOwner
    ? ['pessoal', 'profissional']
    : !grants
      ? ['pessoal', 'profissional']
      : ALL_SCOPES.filter((s) => grants.scopes.includes(s) || grants.scopes.includes('*'));

  const fullAccess =
    isOwner || !grants || (grants.grants.includes(DOT_FULL_GRANT) && effectiveScopes.length === ALL_SCOPES.length);

  const missingPermissions: MissingPermission[] = [];
  const modules: ModuleCapability[] = ACTIVE_MODULE_DEFINITIONS.map((mod) => {
    const authzMod = mod.id === 'activity' ? 'tasks' : mod.id === 'search' ? 'planning' : mod.id;
    const availableToCaller: Record<Scope, boolean> = { pessoal: false, profissional: false };

    for (const scope of ALL_SCOPES) {
      if (!mod.scopes.includes(scope)) {
        availableToCaller[scope] = false;
        continue;
      }
      let anyAllowed = false;
      for (const action of mod.actions) {
        const allowed = isAllowedForCaller(actor, grants, scope, authzMod, action, mod.id === 'atena');
        if (allowed) {
          anyAllowed = true;
        } else {
          missingPermissions.push({ scope, module: mod.id, action });
        }
      }
      availableToCaller[scope] = anyAllowed;
    }

    return {
      id: mod.id,
      scopes: mod.scopes,
      sensitive: mod.sensitive,
      availableToCaller,
    };
  });

  const operations: OperationCapability[] = ACTIVE_OPERATION_DEFINITIONS.map((op) => ({
    id: op.id,
    module: op.module,
    action: op.action,
    scopes: op.scopes,
    ...(op.rest ? { rest: op.rest } : {}),
    ...(op.mcpTool ? { mcpTool: op.mcpTool } : {}),
    allowedByScope: {
      pessoal: op.scopes.includes('pessoal')
        ? isAllowedForCaller(actor, grants, 'pessoal', op.authzModule, op.action, op.humanOnly)
        : false,
      profissional: op.scopes.includes('profissional')
        ? isAllowedForCaller(actor, grants, 'profissional', op.authzModule, op.action, op.humanOnly)
        : false,
    },
  }));

  const permissions: EffectivePermissions = {
    role: isOwner ? 'owner' : 'agent',
    credentialId: isOwner ? null : (actor.credentialId ?? null),
    fullAccess,
    scopes: effectiveScopes,
    grants: isOwner ? [DOT_FULL_GRANT] : grants ? [...grants.grants] : [DOT_FULL_GRANT],
    expiresAt: isOwner ? null : (grants?.expiresAt ?? null),
    missingPermissions,
  };

  return {
    ownerId,
    actorId: actor.actorId,
    source: actor.source,
    mode,
    product: {
      name: PRODUCT_NAME,
      version: PRODUCT_VERSION,
      generation: 'v2',
    },
    contract: {
      version: CONTRACT_VERSION,
      apiPrefix: '/api/v1',
      mcpEndpoint: '/api/mcp',
      mcpProtocolVersions: SUPPORTED_MCP_PROTOCOL_VERSIONS,
    },
    environment,
    instance: {
      id: stableInstanceId(ownerId, mode),
      mode,
      runtime,
      storage,
    },
    timeZone,
    modules,
    operations,
    limits: API_LIMITS,
    permissions,
  };
}
