// V2 — Contrato versionado de identidade, capacidades, limites e permissões efetivas (REST + MCP).
import type { OperationSource, Scope } from './index';
import type { EffectiveTimeZone } from './time';

export const PRODUCT_NAME = 'Imperador';
export const PRODUCT_VERSION = '2.0.0';
export const CONTRACT_VERSION = '2.0';
export const SUPPORTED_MCP_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const;

export type ActiveModuleId =
  | 'identity'
  | 'planning'
  | 'projects'
  | 'tasks'
  | 'followups'
  | 'calendar'
  | 'studies'
  | 'finance'
  | 'focus'
  | 'notices'
  | 'atena'
  | 'activity'
  | 'search'
  | 'settings'
  | 'export';

export type PermissionAction =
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

export const ACTIVE_MODULE_IDS: readonly ActiveModuleId[] = [
  'identity',
  'planning',
  'projects',
  'tasks',
  'followups',
  'calendar',
  'studies',
  'finance',
  'focus',
  'notices',
  'atena',
  'activity',
  'search',
  'settings',
  'export',
] as const;

export const DISCONTINUED_MODULE_IDS = ['knowledge', 'routine', 'health'] as const;

export const API_LIMITS = {
  maxBodyBytes: 524_288,
  maxCalendarRangeDays: 62,
  maxActivityLimit: 100,
  maxSearchLimit: 100,
  maxIcsBytes: 1_000_000,
  maxIcsEvents: 500,
  maxTaskDependencies: 100,
  maxRecurrenceExceptions: 120,
} as const;

export type ApiLimits = typeof API_LIMITS;

export type RuntimeEnvironment = 'development' | 'production' | 'test';
export type ServerRuntimeKind = 'process' | 'serverless';
export type StorageBackendKind = 'pglite' | 'postgres';

export interface ProductInfo {
  name: string;
  version: string;
  generation: 'v2';
}

export interface ContractInfo {
  version: string;
  apiPrefix: '/api/v1';
  mcpEndpoint: '/api/mcp';
  mcpProtocolVersions: readonly string[];
}

export interface InstanceInfo {
  id: string;
  mode: 'local' | 'hosted';
  runtime: ServerRuntimeKind;
  storage: StorageBackendKind;
}

export interface ModuleCapability {
  id: ActiveModuleId;
  scopes: readonly Scope[];
  sensitive: boolean;
  availableToCaller: Record<Scope, boolean>;
}

export interface OperationCapability {
  id: string;
  module: ActiveModuleId;
  action: PermissionAction;
  scopes: readonly Scope[];
  rest?: { method: string; path: string };
  mcpTool?: string;
  humanOnly?: boolean;
  readOnly?: boolean;
  requiresConfirmation?: boolean;
  reversible?: boolean;
  requiredGrants?: string[];
  deniedReasonByScope?: Record<Scope, string | null>;
  allowedByScope: Record<Scope, boolean>;
}

export interface AgentPermissionProfile {
  id: 'leitor_operacional' | 'assistente_tatico' | 'operador_completo';
  name: string;
  description: string;
  scopes: Scope[];
  grants: string[];
}

export interface MissingPermission {
  scope: Scope;
  module: ActiveModuleId;
  action: PermissionAction;
}

export interface EffectivePermissions {
  role: 'owner' | 'agent';
  credentialId: string | null;
  fullAccess: boolean;
  scopes: Scope[];
  grants: string[];
  expiresAt: string | null;
  missingPermissions: MissingPermission[];
}

export interface ApiIdentity {
  ownerId: string;
  actorId: string;
  source: OperationSource;
  mode: 'local' | 'hosted';
  product: ProductInfo;
  contract: ContractInfo;
  environment: RuntimeEnvironment;
  instance: InstanceInfo;
  timeZone: EffectiveTimeZone;
  modules: ModuleCapability[];
  operations: OperationCapability[];
  limits: ApiLimits;
  permissions: EffectivePermissions;
}
