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
import { DOT_FULL_GRANT, WORKSPACE_READ_REQUIREMENTS, grantAuthorized, type AgentAction, type AgentGrants } from './agent-authz';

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
  { id: 'planning', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'preview', 'create', 'update', 'delete'] },
  { id: 'projects', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'preview', 'create', 'update', 'archive', 'restore', 'delete'] },
  { id: 'tasks', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'preview', 'create', 'update', 'archive', 'restore', 'delete'] },
  { id: 'followups', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'create', 'update', 'delete'] },
  { id: 'calendar', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'preview', 'create', 'update', 'delete'] },
  { id: 'studies', scopes: PERSONAL_ONLY, sensitive: false, actions: ['read', 'preview', 'create', 'update', 'archive', 'restore', 'delete'] },
  { id: 'finance', scopes: ALL_SCOPES, sensitive: true, actions: ['sensitive'] },
  { id: 'focus', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'update'] },
  { id: 'notices', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'update'] },
  { id: 'atena', scopes: ALL_SCOPES, sensitive: false, actions: ['read', 'update'] },
  { id: 'activity', scopes: ALL_SCOPES, sensitive: false, actions: ['read'] },
  { id: 'search', scopes: ALL_SCOPES, sensitive: false, actions: ['read'] },
  { id: 'settings', scopes: ALL_SCOPES, sensitive: true, actions: ['read', 'preview', 'update', 'execute', 'sensitive'] },
  { id: 'export', scopes: ALL_SCOPES, sensitive: true, actions: ['read', 'preview', 'export'] },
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
  /** Exige prévia + confirmação explícita antes de persistir. */
  requiresConfirmation?: boolean;
  /** Operação reversível (desfazer, restaurar ou reabrir). */
  reversible?: boolean;
  /** Requisitos adicionais; a prévia executa as mesmas validações de autorização da escrita. */
  requires?: readonly { module: string; action: PermissionAction }[];
}

/**
 * Catálogo unificado de operações REST e MCP nos módulos ativos da V2.
 * Garante paridade de descoberta entre REST (/api/v1/identity, /api/v1/capabilities) e MCP.
 */
export const ACTIVE_OPERATION_DEFINITIONS: readonly OperationDefinition[] = [
  { id: 'identity.capabilities', module: 'identity', authzModule: 'identity', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/v1/capabilities' } },
  { id: 'identity.commands', module: 'identity', authzModule: 'identity', action: 'read', scopes: ALL_SCOPES, mcpTool: 'imperador_list_commands' },
  { id: 'planning.proposal', module: 'planning', authzModule: 'planning', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/v1/day-plan/proposal' }, mcpTool: 'imperador_get_day_plan_proposal' },
  { id: 'planning.schedule', module: 'planning', authzModule: 'planning', action: 'update', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/day-plan/schedules' }, mcpTool: 'imperador_apply_day_plan', reversible: true },
  { id: 'planning.replan.preview', module: 'planning', authzModule: 'planning', action: 'preview', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/day-plan/preview' }, mcpTool: 'imperador_preview_day_replan' },
  { id: 'planning.replan.apply', module: 'planning', authzModule: 'planning', action: 'update', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/day-plan/replans' }, mcpTool: 'imperador_apply_day_plan', requiresConfirmation: true, reversible: true },
  { id: 'planning.replan.history', module: 'planning', authzModule: 'planning', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/v1/day-plan/replans' }, mcpTool: 'imperador_get_day_replan_history' },
  { id: 'planning.goals.read', module: 'planning', authzModule: 'planning', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/v1/goals' }, mcpTool: 'imperador_get_goals' },
  { id: 'planning.goals.manage', module: 'planning', authzModule: 'planning', action: 'update', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/commands' }, mcpTool: 'imperador_manage_goal', reversible: true },
  { id: 'activity.weekly_review', module: 'activity', authzModule: 'tasks', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/v1/weekly-review' }, mcpTool: 'imperador_get_weekly_review' },
  { id: 'settings.automations.read', module: 'settings', authzModule: 'settings', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/v1/automations' }, mcpTool: 'imperador_get_automations' },
  { id: 'settings.automations.preview', module: 'settings', authzModule: 'settings', action: 'preview', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/automations/:id/preview' }, mcpTool: 'imperador_preview_automation' },
  { id: 'settings.automations.manage', module: 'settings', authzModule: 'settings', action: 'update', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/commands' }, mcpTool: 'imperador_manage_automation', reversible: true },
  { id: 'settings.agents.governance', module: 'settings', authzModule: 'settings', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/agents/governance' }, mcpTool: 'imperador_get_agent_governance' },
  { id: 'settings.agents.credentials', module: 'settings', authzModule: 'settings', action: 'sensitive', scopes: ALL_SCOPES, humanOnly: true, rest: { method: 'GET', path: '/api/agents/dot/credentials' } },
  { id: 'settings.agents.issue', module: 'settings', authzModule: 'settings', action: 'sensitive', scopes: ALL_SCOPES, humanOnly: true, rest: { method: 'POST', path: '/api/agents/dot/credentials' } },
  { id: 'settings.agents.update_grants', module: 'settings', authzModule: 'settings', action: 'sensitive', scopes: ALL_SCOPES, humanOnly: true, rest: { method: 'PATCH', path: '/api/agents/dot/credentials/:id/grants' } },
  { id: 'settings.agents.revoke', module: 'settings', authzModule: 'settings', action: 'sensitive', scopes: ALL_SCOPES, humanOnly: true, rest: { method: 'POST', path: '/api/agents/dot/credentials/:id/revoke' } },
  { id: 'export.trash', module: 'export', authzModule: 'export', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/v1/portability/trash' }, mcpTool: 'imperador_get_trash' },
  { id: 'export.import.preview', module: 'export', authzModule: 'export', action: 'preview', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/portability/import/preview' }, mcpTool: 'imperador_preview_import' },
  { id: 'export.import.apply', module: 'export', authzModule: 'export', action: 'export', scopes: ALL_SCOPES, humanOnly: true, requiresConfirmation: true, rest: { method: 'POST', path: '/api/v1/portability/import' } },
  { id: 'export.restore.preview', module: 'export', authzModule: 'export', action: 'preview', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/portability/restore/preview' }, mcpTool: 'imperador_preview_restore' },
  { id: 'export.restore.apply', module: 'export', authzModule: 'export', action: 'export', scopes: ALL_SCOPES, humanOnly: true, requiresConfirmation: true, rest: { method: 'POST', path: '/api/v1/portability/restore' } },
  { id: 'tasks.treatment.queue', module: 'tasks', authzModule: 'tasks', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/v1/treatments' }, mcpTool: 'imperador_get_treatment_queue' },
  { id: 'tasks.treatment.history', module: 'tasks', authzModule: 'tasks', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/v1/treatments/history' }, mcpTool: 'imperador_get_treatment_history' },
  { id: 'tasks.treatment.save', module: 'tasks', authzModule: 'tasks', action: 'update', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/commands' }, mcpTool: 'imperador_save_treatment', reversible: true },
  { id: 'tasks.editor.create', module: 'tasks', authzModule: 'tasks', action: 'create', requires: [{ module: 'tasks', action: 'update' }], scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/tasks/editor/create' } },
  { id: 'tasks.editor.update', module: 'tasks', authzModule: 'tasks', action: 'update', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/tasks/:id/editor' } },
  { id: 'projects.editor.update', module: 'projects', authzModule: 'projects', action: 'update', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/projects/:id/editor' } },
  { id: 'projects.prepare.preview', module: 'projects', authzModule: 'projects', action: 'preview', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/projects/preview' }, mcpTool: 'imperador_preview_project_preparation' },
  { id: 'projects.prepare.apply', module: 'projects', authzModule: 'projects', action: 'create', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/projects/create/prepared' } },
  { id: 'projects.templates.read', module: 'projects', authzModule: 'projects', action: 'read', scopes: ALL_SCOPES, rest: { method: 'GET', path: '/api/v1/project-templates' }, mcpTool: 'imperador_get_project_templates' },
  { id: 'projects.templates.create', module: 'projects', authzModule: 'projects', action: 'create', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/project-templates' }, mcpTool: 'imperador_manage_project_template' },
  { id: 'projects.templates.update', module: 'projects', authzModule: 'projects', action: 'update', scopes: ALL_SCOPES, rest: { method: 'PATCH', path: '/api/v1/project-templates/:id' }, mcpTool: 'imperador_manage_project_template' },
  { id: 'projects.templates.archive', module: 'projects', authzModule: 'projects', action: 'archive', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/project-templates/:id/archive' }, mcpTool: 'imperador_manage_project_template', reversible: true },
  { id: 'projects.templates.restore', module: 'projects', authzModule: 'projects', action: 'restore', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/project-templates/:id/restore' }, mcpTool: 'imperador_manage_project_template', reversible: true },
  { id: 'projects.templates.draft', module: 'projects', authzModule: 'projects', action: 'preview', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/project-templates/:id/draft' }, mcpTool: 'imperador_manage_project_template' },
  { id: 'projects.context.update', module: 'projects', authzModule: 'projects', action: 'update', scopes: ALL_SCOPES, rest: { method: 'PUT', path: '/api/v1/projects/:id/development/notes/:noteId' } },
  { id: 'projects.context.access', module: 'projects', authzModule: 'projects', action: 'update', scopes: ALL_SCOPES, humanOnly: true, rest: { method: 'POST', path: '/api/commands' } },
  { id: 'projects.context.convert', module: 'projects', authzModule: 'projects', action: 'update', scopes: ALL_SCOPES, humanOnly: true, rest: { method: 'POST', path: '/api/commands' } },
  { id: 'projects.context.archive', module: 'projects', authzModule: 'projects', action: 'archive', scopes: ALL_SCOPES, humanOnly: true, rest: { method: 'POST', path: '/api/commands' } },
  ...(['preview', 'apply'] as const).flatMap((step): OperationDefinition[] => [
    { id: `calendar.task.${step}`, module: 'calendar', authzModule: 'tasks', action: 'update', requires: [{ module: 'tasks', action: 'read' }, { module: 'calendar', action: 'read' }], scopes: ALL_SCOPES, rest: { method: 'POST', path: `/api/v1/calendar/interaction-${step}` }, mcpTool: 'imperador_calendar_interaction', requiresConfirmation: step === 'apply', reversible: true },
    ...(['create', 'update'] as const).map((action): OperationDefinition => ({ id: `calendar.event.${action}.${step}`, module: 'calendar', authzModule: 'calendar', action, requires: [{ module: 'calendar', action: 'read' }], scopes: ALL_SCOPES, rest: { method: 'POST', path: `/api/v1/calendar/interaction-${step}` }, mcpTool: 'imperador_calendar_interaction', requiresConfirmation: step === 'apply', reversible: true })),
  ]),
  { id: 'studies.advanced.read', module: 'studies', authzModule: 'studies', action: 'read', scopes: PERSONAL_ONLY, rest: { method: 'GET', path: '/api/v1/study/advanced' }, mcpTool: 'imperador_get_advanced_studies' },
  { id: 'studies.paths.read', module: 'studies', authzModule: 'studies', action: 'read', scopes: PERSONAL_ONLY, rest: { method: 'GET', path: '/api/v1/study/paths' }, mcpTool: 'imperador_get_advanced_studies' },
  { id: 'studies.paths.create', module: 'studies', authzModule: 'studies', action: 'create', scopes: PERSONAL_ONLY, rest: { method: 'POST', path: '/api/v1/study/paths' }, mcpTool: 'imperador_manage_study_path' },
  { id: 'studies.paths.update', module: 'studies', authzModule: 'studies', action: 'update', scopes: PERSONAL_ONLY, rest: { method: 'PATCH', path: '/api/v1/study/paths/:id' }, mcpTool: 'imperador_manage_study_path' },
  { id: 'studies.paths.archive', module: 'studies', authzModule: 'studies', action: 'archive', scopes: PERSONAL_ONLY, rest: { method: 'POST', path: '/api/v1/study/paths/:id/archive' }, mcpTool: 'imperador_manage_study_path', reversible: true },
  { id: 'studies.paths.restore', module: 'studies', authzModule: 'studies', action: 'restore', scopes: PERSONAL_ONLY, rest: { method: 'POST', path: '/api/v1/study/paths/:id/restore' }, mcpTool: 'imperador_manage_study_path', reversible: true },
  { id: 'studies.evaluations.read', module: 'studies', authzModule: 'studies', action: 'read', scopes: PERSONAL_ONLY, rest: { method: 'GET', path: '/api/v1/study/evaluations' }, mcpTool: 'imperador_get_advanced_studies' },
  { id: 'studies.evaluations.create', module: 'studies', authzModule: 'studies', action: 'create', scopes: PERSONAL_ONLY, rest: { method: 'POST', path: '/api/v1/study/evaluations' }, mcpTool: 'imperador_manage_study_evaluation' },
  { id: 'studies.evaluations.update', module: 'studies', authzModule: 'studies', action: 'update', scopes: PERSONAL_ONLY, rest: { method: 'PATCH', path: '/api/v1/study/evaluations/:id' }, mcpTool: 'imperador_manage_study_evaluation' },
  { id: 'projects.complete', module: 'projects', authzModule: 'projects', action: 'update', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/commands' }, mcpTool: 'imperador_complete_project' },
  ...(['create', 'update', 'delete'] as const).flatMap((action): OperationDefinition[] => [
    { id: `projects.stages.${action}`, module: 'projects', authzModule: 'projects', action, scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/commands' }, mcpTool: 'imperador_manage_stage' },
    { id: `projects.milestones.${action}`, module: 'projects', authzModule: 'projects', action, scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/commands' }, mcpTool: 'imperador_manage_milestone' },
    { id: `tasks.checklist.${action}`, module: 'tasks', authzModule: 'tasks', action, scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/commands' }, mcpTool: 'imperador_manage_checklist' },
  ]),
  { id: 'studies.curricula.create', module: 'studies', authzModule: 'studies', action: 'create', scopes: PERSONAL_ONLY, rest: { method: 'POST', path: '/api/v1/study/curricula' }, mcpTool: 'imperador_create_study_curriculum' },
  { id: 'studies.activities.schedule', module: 'studies', authzModule: 'studies', action: 'create', scopes: PERSONAL_ONLY, rest: { method: 'POST', path: '/api/commands' }, mcpTool: 'imperador_schedule_study_lesson' },
  { id: 'studies.activities.report', module: 'studies', authzModule: 'studies', action: 'update', scopes: PERSONAL_ONLY, rest: { method: 'POST', path: '/api/v1/study/curricula/:id/reports' }, mcpTool: 'imperador_report_study_activity' },
  { id: 'studies.sessions.record', module: 'studies', authzModule: 'studies', action: 'create', scopes: PERSONAL_ONLY, rest: { method: 'POST', path: '/api/v1/study/sessions/record' }, mcpTool: 'imperador_record_study_session' },
  { id: 'studies.reviews.create', module: 'studies', authzModule: 'studies', action: 'create', scopes: PERSONAL_ONLY, rest: { method: 'POST', path: '/api/v1/study/reviews' }, mcpTool: 'imperador_manage_fsrs_review' },
  { id: 'studies.reviews.manage', module: 'studies', authzModule: 'studies', action: 'update', scopes: PERSONAL_ONLY, rest: { method: 'POST', path: '/api/commands' }, mcpTool: 'imperador_manage_fsrs_review' },
  { id: 'activity.audit', module: 'activity', authzModule: 'tasks', action: 'read', scopes: ALL_SCOPES, mcpTool: 'imperador_get_mutation_audit' },
  { id: 'activity.audit.owner', module: 'activity', authzModule: 'tasks', action: 'read', scopes: ALL_SCOPES, humanOnly: true, rest: { method: 'GET', path: '/api/activity/audit' } },
  {id:'projects.context.read',module:'projects',authzModule:'projects',action:'read',scopes:ALL_SCOPES,rest:{method:'GET',path:'/api/v1/projects/:id/development'},mcpTool:'imperador_get_project_context'},
  {id:'projects.context.save',module:'projects',authzModule:'projects',action:'update',scopes:ALL_SCOPES,rest:{method:'POST',path:'/api/v1/projects/:id/development/notes'},mcpTool:'imperador_save_project_context'},
  { id: 'tasks.batch.preview', module: 'tasks', authzModule: 'tasks', action: 'update', requires: [{ module: 'tasks', action: 'read' }], scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/task-batches/preview' }, mcpTool: 'imperador_preview_task_batch' },
  { id: 'tasks.batch.apply-preview', module: 'tasks', authzModule: 'tasks', action: 'update', scopes: ALL_SCOPES, rest: { method: 'POST', path: '/api/v1/task-batches/apply-preview' }, mcpTool: 'imperador_apply_task_batch' },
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
    authzModule: 'tasks',
    requires: WORKSPACE_READ_REQUIREMENTS,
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
    humanOnly: true,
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
  operationId?: string,
): boolean {
  if (actor.source === 'user') return true;
  if (humanOnly) return false;
  if (authzModule === 'identity' && action === 'read') return true;
  if (!grants || grants.revokedAt) return false;
  return grantAuthorized(grants.grants, grants.scopes, scope, authzModule, action as AgentAction, operationId);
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
      ? []
      : ALL_SCOPES.filter((s) => grants.scopes.includes(s) || grants.scopes.includes('*'));

  const fullAccess =
    isOwner || !!grants && !grants.revokedAt && (grants.grants.includes(DOT_FULL_GRANT) && effectiveScopes.length === ALL_SCOPES.length);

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
        const isHumanOnlyAction = mod.id === 'atena' || (mod.id === 'export' && action === 'export');
        const allowed = isAllowedForCaller(actor, grants, scope, authzMod, action, isHumanOnlyAction);
        if (allowed) {
          anyAllowed = true;
        } else if (!isHumanOnlyAction) {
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

  const allowedOperation = (op: OperationDefinition, scope: Scope) =>
    op.scopes.includes(scope) &&
    isAllowedForCaller(actor, grants, scope, op.authzModule, op.action, op.humanOnly, op.id) &&
    (op.requires ?? []).every((requirement) => isAllowedForCaller(actor, grants, scope, requirement.module, requirement.action));

  const deniedReason = (op: OperationDefinition, scope: Scope): string | null => {
    if (!op.scopes.includes(scope)) return 'scope_not_supported';
    if (actor.source === 'user') return null;
    if (op.humanOnly) return 'owner_only';
    if (op.authzModule === 'identity' && op.action === 'read') return null;
    if (!grants || grants.revokedAt) return 'credential_unavailable';
    if (!grants.scopes.includes(scope) && !grants.scopes.includes('*')) return 'scope_not_granted';
    if (!grantAuthorized(grants.grants, grants.scopes, scope, op.authzModule, op.action as AgentAction, op.id))
      return `missing_permission:${op.authzModule}:${op.action}`;
    for (const req of op.requires ?? []) {
      if (!grantAuthorized(grants.grants, grants.scopes, scope, req.module, req.action as AgentAction))
        return `missing_permission:${req.module}:${req.action}`;
    }
    return null;
  };

  const operations: OperationCapability[] = ACTIVE_OPERATION_DEFINITIONS.map((op) => {
    const readOnly = op.action === 'read' || op.action === 'preview';
    const requiredGrants = [
      `${op.authzModule}:${op.action}`,
      ...(op.requires ?? []).map((r) => `${r.module}:${r.action}`),
    ];
    return {
      id: op.id,
      module: op.module,
      action: op.action,
      scopes: op.scopes,
      ...(op.rest ? { rest: op.rest } : {}),
      ...(op.mcpTool ? { mcpTool: op.mcpTool } : {}),
      humanOnly: Boolean(op.humanOnly),
      readOnly,
      requiresConfirmation: Boolean(op.requiresConfirmation),
      reversible: Boolean(op.reversible),
      requiredGrants: [...new Set(requiredGrants)],
      deniedReasonByScope: {
        pessoal: deniedReason(op, 'pessoal'),
        profissional: deniedReason(op, 'profissional'),
      },
      allowedByScope: {
        pessoal: allowedOperation(op, 'pessoal'),
        profissional: allowedOperation(op, 'profissional'),
      },
    };
  });

  const permissions: EffectivePermissions = {
    role: isOwner ? 'owner' : 'agent',
    credentialId: isOwner ? null : (actor.credentialId ?? null),
    fullAccess,
    scopes: effectiveScopes,
    grants: isOwner ? [DOT_FULL_GRANT] : grants ? [...grants.grants] : [],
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
