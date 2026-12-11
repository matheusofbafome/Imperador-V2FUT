import {
  DomainError,
  blockedTask,
  civilDateInTimeZone,
  parseCivilDate,
  taskPriorities,
  text,
  parseTaskCollection,
  selectTasks,
} from '@imperador/domain';
import type { Followup, Project, Task } from '@imperador/contracts';
import type { IncomingMessage } from 'node:http';
import type { Command, OperationSource } from '@imperador/contracts';
import { integer, parseId, parseScope, record } from '@imperador/domain';
import type { TrustedActor } from './executor';
import type { Store } from './store';
import { depthRoute } from './semantic-depth';
import { taskBatchPreviewRoute } from './task-batch-preview';
import { entityEditorRoute } from './entity-editor';
import { resourceRoute } from './semantic-resources';
import { knowledgeCaptureRoute } from './knowledge-capture-route';
import { knowledgeRoute } from './semantic-knowledge';
import { studiesRoute } from './semantic-studies';
import { dayPlanRoute } from './semantic-day-plan';
import { noticesRoute } from './semantic-notices';
import { financeRoute } from './semantic-finance';
import { routineRoute } from './semantic-routine';
import { projectTemplateRoute } from './project-template-route';
import { projectDevelopmentRoute } from './project-development-route';
import { calendarInteractionRoute } from './calendar-interaction';
import { focusRoute } from './semantic-focus';
import { healthRoute } from './semantic-health';
import { settingsRoute } from './settings-route';
import { assertGenericOperation } from './generic-routes';
import { buildApiIdentity } from './discovery';
import type { AgentGrants } from './agent-authz';
export class RouteError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly field?: string,
    readonly retryable?: boolean,
  ) {
    super(message);
  }
}
export interface Context {
  request: IncomingMessage;
  url: URL;
  store: Store;
  actor: TrustedActor;
  /** V2: permissões efetivas da credencial do agente (ou null para sessão humana / token irrestrito). */
  agentGrants?: AgentGrants | null;
  /** ARQ-08: o modo real do servidor (local ou hospedado), para o endpoint de identidade. */
  mode?: 'local' | 'hosted';
  /** V2: tipo de execução do servidor ('process' ou 'serverless'). */
  runtime?: 'process' | 'serverless';
  readJson(): Promise<unknown>;
}
export interface RouteResponse {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}
export function version(request: IncomingMessage) {
  const raw = request.headers['if-match'];
  if (raw === undefined)
    throw new RouteError(428, 'VERSION_REQUIRED', 'Leia a versão atual e informe If-Match.', 'If-Match', false);
  const match = typeof raw === 'string' ? /^"([1-9]\d*)"$/.exec(raw) : null;
  if (!match)
    throw new RouteError(400, 'INVALID_VERSION', 'If-Match deve conter a versão entre aspas.', 'If-Match', false);
  return integer(Number(match[1]), 'Versão', 1, 'If-Match');
}
export async function semanticRoute({
  request,
  url,
  store,
  actor,
  agentGrants,
  mode,
  runtime,
  readJson,
}: Context): Promise<RouteResponse> {
  const path = url.pathname;
  if (path === '/api/v1/identity' || path === '/api/v1/capabilities') {
    if (request.method !== 'GET')
      throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET para consultar identidade e capacidades.', undefined, false);
    const timeZone = await store.getEffectiveTimeZone(store.owner.id);
    return {
      status: 200,
      body: buildApiIdentity({
        ownerId: store.owner.id,
        actor,
        grants: agentGrants ?? null,
        mode: mode ?? 'local',
        runtime: runtime ?? 'process',
        storage: store.storageKind,
        timeZone,
      }),
    };
  }
  const scope = parseScope(url.searchParams.get('scope'));
  const editor = await entityEditorRoute({ request, url, store, actor, readJson }, scope);
  if (editor) return editor;
  const batchPreview = await taskBatchPreviewRoute({ request, url, store, actor, readJson }, scope);
  if (batchPreview) return batchPreview;
  if(path==='/api/v1/projects/preview'||path==='/api/v1/projects/create/prepared') {
    if(request.method!=='POST') throw new RouteError(405,'METHOD_NOT_ALLOWED','Use POST para esta operação.');
    const raw=await readJson();
    if(path.endsWith('/preview')) {
      const body=record(raw,['draft']);
      return {status:200,body:await store.previewProjectPreparation(store.owner.id,scope,body.draft)};
    }
    const body=record(raw,['draft','review'],['guideRunId']);
    const operationId=parseId(request.headers['idempotency-key'],'Idempotency-Key');
    const result=await store.execute(store.owner.id,{operationId,command:{type:'project.prepare',scope,draft:body.draft,review:body.review},...(body.guideRunId===undefined?{}:{guideRunId:body.guideRunId})},actor);
    return {status:result.receipt.replayed?200:201,body:result};
  }
  const ownerData = await settingsRoute({ request, url, store, actor, agentGrants, readJson }, scope);
  if (ownerData) return ownerData;
  const health = await healthRoute({ request, url, store, actor, readJson }, scope);
  if (health) return health;
  const focus = await focusRoute({ request, url, store, actor, readJson }, scope);
  if (focus) return focus;
  const routine = await routineRoute({ request, url, store, actor, readJson }, scope);
  if (routine) return routine;
  const projectTemplates = await projectTemplateRoute({ request, url, store, actor, readJson }, scope);
  if (projectTemplates) return projectTemplates;
  const projectDevelopment = await projectDevelopmentRoute({ request, url, store, actor, readJson }, scope);
  if (projectDevelopment) return projectDevelopment;
  const calendarInteraction = await calendarInteractionRoute({ request, url, store, actor, readJson }, scope);
  if (calendarInteraction) return calendarInteraction;
  const finance = await financeRoute({ request, url, store, actor, readJson }, scope);
  if (finance) return finance;
  const dayPlan = await dayPlanRoute({ request, url, store, actor, readJson }, scope);
  if (dayPlan) return dayPlan;
  const notices = await noticesRoute({ request, url, store, actor, readJson }, scope);
  if (notices) return notices;
  const resources=await resourceRoute({request,url,store,actor,readJson},scope);
  if(resources) return resources;
  const knowledgeCapture = await knowledgeCaptureRoute({ request, url, store, actor, readJson }, scope);
  if (knowledgeCapture) return knowledgeCapture;
  const knowledge = await knowledgeRoute({request,url,store,actor,readJson},scope);
  if (knowledge) return knowledge;
  const studies = await studiesRoute({request,url,store,actor,readJson},scope);
  if (studies) return studies;
  const depth = await depthRoute({ request, url, store, actor, readJson }, scope);
  if (depth) return depth;
  const receipt = /^\/api\/v1\/receipts\/([^/]+)$/.exec(path);
  if (receipt && request.method === 'GET') {
    const result = await store.getReceipt(store.owner.id, scope, receipt[1]);
    if (!result)
      throw new RouteError(404, 'RECEIPT_NOT_FOUND', 'Recibo não encontrado neste âmbito.');
    return { status: 200, body: result };
  }
  if (path === '/api/v1/activity' && request.method === 'GET') {
    const order = url.searchParams.get('order') ?? 'asc';
    const allowed = new Set(['scope', 'source', 'after', 'before', 'order', 'limit']);
    for (const key of url.searchParams.keys()) {
      if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1)
        throw new DomainError('VALIDATION_ERROR', 'Filtro de atividade inválido.');
    }
    if (
      !['asc', 'desc'].includes(order) ||
      (order === 'asc' && url.searchParams.has('before')) ||
      (order === 'desc' && url.searchParams.has('after'))
    )
      throw new DomainError(
        'VALIDATION_ERROR',
        'Use after na ordem crescente ou before na decrescente.',
      );
    const numberParam = (key: string, fallback: number) => {
      const value = url.searchParams.get(key);
      if (value === null) return fallback;
      if (!/^(0|[1-9]\d*)$/.test(value))
        throw new DomainError('VALIDATION_ERROR', 'Cursor ou limite de atividade inválido.');
      return integer(Number(value), key);
    };
    const cursor = numberParam(order === 'desc' ? 'before' : 'after', 0);
    if (url.searchParams.has('before') && cursor === 0)
      throw new DomainError('VALIDATION_ERROR', 'O cursor anterior deve ser maior que zero.');
    const limit = numberParam('limit', 50);
    return {
      status: 200,
      body: await store.getEvents(
        store.owner.id,
        scope,
        cursor,
        limit,
        (url.searchParams.get('source') ?? undefined) as OperationSource | undefined,
        order as 'asc' | 'desc',
      ),
    };
  }
  const route =
    /^\/api\/v1\/(projects|tasks|task-activities|followups|project-stages|project-milestones)(?:\/([^/]+))?(?:\/(reorder|move|complete|reopen|planning|stage))?$/.exec(
      path,
    );
  if (!route)
    throw new RouteError(404, 'ROUTE_NOT_FOUND', 'Esta operação ainda não existe na API local.');
  const [, resource, rawId, action] = route;
  assertGenericOperation(request.method, resource, rawId, action);
  const id = rawId ? parseId(rawId, 'Registro') : undefined;
  if (request.method === 'GET' && !action) {
    const state = await store.getState(store.owner.id, scope);
    const normalizeText = (value: string) =>
      value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
    const parseBoolParam = (key: string): boolean | undefined => {
      if (!url.searchParams.has(key)) return undefined;
      const v = url.searchParams.get(key);
      if (v === 'true') return true;
      if (v === 'false') return false;
      throw new DomainError('VALIDATION_ERROR', `Parâmetro booleano inválido: ${key}.`);
    };
    const effectiveTz = await store.getEffectiveTimeZone(store.owner.id);
    const today = civilDateInTimeZone(new Date(), effectiveTz.effective);

    let items =
      resource === 'project-stages'
        ? state.stages
        : resource === 'project-milestones'
          ? state.milestones
          : resource === 'followups'
            ? state.followups
            : resource === 'projects'
              ? state.projects
              : resource === 'tasks'
                ? state.tasks
                : state.activities;

    if (resource === 'projects') {
      const lifecycle = url.searchParams.get('lifecycle');
      if (lifecycle !== null && lifecycle !== 'all') {
        if (!['planned', 'active', 'paused', 'abandoned', 'completed'].includes(lifecycle))
          throw new DomainError('VALIDATION_ERROR', 'Ciclo de vida inválido.');
        items = (items as Project[]).filter((p) => p.lifecycle === lifecycle) as typeof items;
      }
      if (url.searchParams.has('query')) {
        const q = normalizeText(text(url.searchParams.get('query'), 'Busca', 180, false, false));
        if (q)
          items = (items as Project[]).filter((p) =>
            normalizeText(`${p.name} ${p.outcome ?? ''} ${p.description ?? ''}`).includes(q),
          ) as typeof items;
      }
    }

    if (resource === 'tasks' && url.searchParams.has('collection')) {
      items = selectTasks(items as Task[], {
        collection: parseTaskCollection(url.searchParams.get('collection')),
      });
    }
    if (resource === 'tasks') {
      const status = url.searchParams.get('status');
      if (
        status !== null &&
        !['all', 'inbox', 'open', 'in_progress', 'waiting', 'completed', 'cancelled'].includes(
          status,
        )
      )
        throw new DomainError('VALIDATION_ERROR', 'Situação inválida.');
      const priority = url.searchParams.get('priority');
      if (priority !== null && priority !== 'all' && !taskPriorities.includes(priority as never))
        throw new DomainError('VALIDATION_ERROR', 'Prioridade inválida.');
      items = selectTasks(items as Task[], {
        status: status === null ? undefined : (status as Task['status'] | 'all'),
        query: url.searchParams.has('query')
          ? text(url.searchParams.get('query'), 'Busca', 180, false, false)
          : undefined,
        priority: priority as Task['priority'] | 'all' | undefined,
      });
      if (url.searchParams.has('stageId')) {
        const stageId = parseId(url.searchParams.get('stageId'), 'Etapa');
        items = (items as Task[]).filter((t) => t.stageId === stageId) as typeof items;
      }
      if (url.searchParams.has('followupId')) {
        const followupId = parseId(url.searchParams.get('followupId'), 'Acompanhamento');
        items = (items as Task[]).filter((t) => t.followupId === followupId) as typeof items;
      }
      if (url.searchParams.has('parentTaskId')) {
        const parentTaskId = parseId(url.searchParams.get('parentTaskId'), 'Tarefa principal');
        items = (items as Task[]).filter((t) => t.parentTaskId === parentTaskId) as typeof items;
      }
      const overdue = parseBoolParam('overdue');
      if (overdue !== undefined) {
        items = (items as Task[]).filter((t) => {
          const isOverdue =
            !t.archivedAt &&
            t.status !== 'completed' &&
            t.status !== 'cancelled' &&
            t.dueDate !== null &&
            t.dueDate < today;
          return overdue ? isOverdue : !isOverdue;
        }) as typeof items;
      }
      const blocked = parseBoolParam('blocked');
      if (blocked !== undefined) {
        items = (items as Task[]).filter((t) => {
          const isBlocked = blockedTask(t, state.tasks);
          return blocked ? isBlocked : !isBlocked;
        }) as typeof items;
      }
      if (url.searchParams.has('dueFrom')) {
        const d = parseCivilDate(url.searchParams.get('dueFrom'), 'dueFrom');
        if (!d) throw new DomainError('VALIDATION_ERROR', 'dueFrom inválido.');
        items = (items as Task[]).filter((t) => t.dueDate !== null && t.dueDate >= d) as typeof items;
      }
      if (url.searchParams.has('dueTo')) {
        const d = parseCivilDate(url.searchParams.get('dueTo'), 'dueTo');
        if (!d) throw new DomainError('VALIDATION_ERROR', 'dueTo inválido.');
        items = (items as Task[]).filter((t) => t.dueDate !== null && t.dueDate <= d) as typeof items;
      }
      if (url.searchParams.has('plannedFrom')) {
        const d = parseCivilDate(url.searchParams.get('plannedFrom'), 'plannedFrom');
        if (!d) throw new DomainError('VALIDATION_ERROR', 'plannedFrom inválido.');
        items = (items as Task[]).filter((t) => t.plannedDate !== null && t.plannedDate >= d) as typeof items;
      }
      if (url.searchParams.has('plannedTo')) {
        const d = parseCivilDate(url.searchParams.get('plannedTo'), 'plannedTo');
        if (!d) throw new DomainError('VALIDATION_ERROR', 'plannedTo inválido.');
        items = (items as Task[]).filter((t) => t.plannedDate !== null && t.plannedDate <= d) as typeof items;
      }
    }

    if (resource === 'followups') {
      const status = url.searchParams.get('status');
      if (status !== null && status !== 'all') {
        if (!['active', 'paused', 'resolved'].includes(status))
          throw new DomainError('VALIDATION_ERROR', 'Situação do acompanhamento inválida.');
        items = (items as Followup[]).filter((f) => f.status === status) as typeof items;
      }
      if (url.searchParams.has('query')) {
        const q = normalizeText(text(url.searchParams.get('query'), 'Busca', 180, false, false));
        if (q)
          items = (items as Followup[]).filter((f) =>
            normalizeText(`${f.title} ${f.responsible ?? ''} ${f.contact ?? ''} ${f.nextStep ?? ''}`).includes(q),
          ) as typeof items;
      }
      if (url.searchParams.has('responsible')) {
        const q = normalizeText(text(url.searchParams.get('responsible'), 'Responsável', 180, false, false));
        if (q)
          items = (items as Followup[]).filter((f) => normalizeText(f.responsible ?? '').includes(q)) as typeof items;
      }
      const overdue = parseBoolParam('overdue');
      if (overdue !== undefined) {
        items = (items as Followup[]).filter((f) => {
          const isOverdue = f.status === 'active' && f.nextCheckDate <= today;
          return overdue ? isOverdue : !isOverdue;
        }) as typeof items;
      }
    }

    if (['projects', 'tasks'].includes(resource) && url.searchParams.has('records')) {
      const records = url.searchParams.get('records');
      if (!['active', 'archived', 'all'].includes(records!))
        throw new DomainError('VALIDATION_ERROR', 'Filtro de arquivo inválido.');
      if (records !== 'all')
        items = items.filter((item) => {
          const archived =
            'archivedAt' in item &&
            (Boolean(item.archivedAt) ||
              (resource === 'tasks' &&
                'projectId' in item &&
                state.projects.some((p) => p.id === item.projectId && Boolean(p.archivedAt))));
          return records === 'archived' ? archived : !archived;
        }) as typeof items;
    }
    if (url.searchParams.has('projectId')) {
      const projectId = parseId(url.searchParams.get('projectId'), 'Projeto');
      items = items.filter(
        (item) => 'projectId' in item && item.projectId === projectId,
      ) as typeof items;
    }
    if (url.searchParams.has('taskId')) {
      const taskId = parseId(url.searchParams.get('taskId'), 'Tarefa');
      items = items.filter((item) => 'taskId' in item && item.taskId === taskId) as typeof items;
    }

    if (!id) {
      const sortBy = url.searchParams.get('sortBy');
      const sortDir = url.searchParams.get('sortDir') ?? 'asc';
      if (sortDir !== 'asc' && sortDir !== 'desc')
        throw new DomainError('VALIDATION_ERROR', 'Direção de ordenação inválida.');
      const dir = sortDir === 'desc' ? -1 : 1;
      if (sortBy !== null) {
        const prioOrder: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3, none: 4 };
        const allowedByResource: Record<string, string[]> = {
          projects: ['position', 'name', 'lifecycle', 'targetValue', 'createdAt', 'updatedAt'],
          tasks: ['position', 'priority', 'dueDate', 'plannedDate', 'title', 'status', 'createdAt', 'updatedAt'],
          followups: ['nextCheckDate', 'externalDueDate', 'title', 'status', 'responsible', 'createdAt', 'updatedAt'],
          'project-stages': ['position', 'name', 'createdAt', 'updatedAt'],
          'project-milestones': ['dueDate', 'title', 'status', 'createdAt', 'updatedAt'],
          'task-activities': ['createdAt', 'updatedAt'],
        };
        if (!(allowedByResource[resource] ?? []).includes(sortBy))
          throw new DomainError('VALIDATION_ERROR', 'Campo de ordenação inválido para este recurso.');
        items = [...items].sort((a, b) => {
          const ra = a as unknown as Record<string, unknown>;
          const rb = b as unknown as Record<string, unknown>;
          let cmp = 0;
          if (sortBy === 'priority') {
            cmp = (prioOrder[String(ra.priority ?? 'none')] ?? 9) - (prioOrder[String(rb.priority ?? 'none')] ?? 9);
          } else if (sortBy === 'position') {
            cmp = Number(ra.position ?? 0) - Number(rb.position ?? 0);
          } else {
            const va = ra[sortBy];
            const vb = rb[sortBy];
            if (va == null && vb == null) cmp = 0;
            else if (va == null) cmp = 1;
            else if (vb == null) cmp = -1;
            else cmp = String(va).localeCompare(String(vb), 'pt-BR');
          }
          return (cmp || String(ra.id).localeCompare(String(rb.id))) * dir;
        }) as typeof items;
      }
      const total = items.length;
      const rawOffset = url.searchParams.get('offset');
      const rawLimit = url.searchParams.get('limit');
      if (rawOffset !== null && !/^(0|[1-9]\d*)$/.test(rawOffset))
        throw new DomainError('VALIDATION_ERROR', 'offset inválido.');
      if (rawLimit !== null && !/^[1-9]\d*$/.test(rawLimit))
        throw new DomainError('VALIDATION_ERROR', 'limit inválido.');
      const offset = rawOffset === null ? 0 : integer(Number(rawOffset), 'offset', 0);
      const limit = rawLimit === null ? total : Math.min(200, integer(Number(rawLimit), 'limit', 1));
      const paged = rawLimit !== null || rawOffset !== null ? items.slice(offset, offset + limit) : items;
      const hasMore = offset + paged.length < total;
      return {
        status: 200,
        body: {
          items: paged,
          revision: state.revision,
          total,
          limit: rawLimit !== null ? limit : paged.length,
          offset,
          hasMore,
          nextOffset: hasMore ? offset + paged.length : null,
        },
      };
    }

    const found = items.find((item) => item.id === id);
    if (!found) throw new DomainError('NOT_FOUND', 'Registro não encontrado neste âmbito.');
    const include = url.searchParams.get('include');
    if (include !== null && include !== 'details')
      throw new DomainError('VALIDATION_ERROR', 'Parâmetro include inválido. Use include=details.');
    if (include === 'details') {
      if (resource === 'projects') {
        const projTasks = state.tasks.filter((t) => t.projectId === id && !t.archivedAt);
        const details = {
          stages: state.stages.filter((s) => s.projectId === id),
          milestones: state.milestones.filter((m) => m.projectId === id),
          relations: state.relations.filter((r) => r.fromProjectId === id || r.toProjectId === id),
          completions: state.completions.filter((c) => c.projectId === id),
          taskSummary: {
            total: projTasks.length,
            open: projTasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled').length,
            completed: projTasks.filter((t) => t.status === 'completed').length,
            blocked: projTasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled' && blockedTask(t, state.tasks)).length,
            overdue: projTasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled' && t.dueDate !== null && t.dueDate < today).length,
          },
        };
        return { status: 200, body: { ...found, details }, headers: { ETag: `"${found.version}"` } };
      }
      if (resource === 'tasks') {
        const task = found as Task;
        const details = {
          checklist: state.checklist.filter((c) => c.taskId === id),
          activities: state.activities.filter((a) => a.taskId === id),
          recurrence: state.recurrences.find((r) => r.openTaskId === id) ?? null,
          dependencies: task.dependencyIds.map((depId) => {
            const dep = state.tasks.find((t) => t.id === depId);
            return dep
              ? { id: dep.id, title: dep.title, status: dep.status }
              : { id: depId, title: null, status: 'missing' };
          }),
          subtasks: state.tasks
            .filter((t) => t.parentTaskId === id && !t.archivedAt)
            .map((t) => ({ id: t.id, title: t.title, status: t.status, dueDate: t.dueDate })),
          blocked: blockedTask(task, state.tasks),
        };
        return { status: 200, body: { ...found, details }, headers: { ETag: `"${found.version}"` } };
      }
      if (resource === 'followups') {
        const fu = found as Followup;
        const checks = await store.queryPlanning(store.owner.id, scope, {
          kind: 'followupChecks',
          followupId: id,
        });
        const activeTask = fu.activeTaskId
          ? state.tasks.find((t) => t.id === fu.activeTaskId) ?? null
          : null;
        return {
          status: 200,
          body: { ...found, details: { checks, activeTask } },
          headers: { ETag: `"${found.version}"` },
        };
      }
    }
    return { status: 200, body: found, headers: { ETag: `"${found.version}"` } };
  }
  const operationId = parseId(request.headers['idempotency-key'], 'Idempotency-Key');
  const raw = await readJson();
  let command: Record<string, unknown>;
  if (
    resource === 'project-stages' &&
    !action &&
    ((!id && request.method === 'POST') || (id && request.method === 'PATCH'))
  ) {
    command = {
      type: id ? 'stage.update' : 'stage.create',
      scope,
      ...(id ? { stageId: id, expectedVersion: version(request) } : {}),
      ...record(raw, id ? ['name'] : ['projectId', 'name']),
    };
  } else if (
    resource === 'project-milestones' &&
    !action &&
    ((!id && request.method === 'POST') || (id && request.method === 'PATCH'))
  ) {
    command = {
      type: id ? 'milestone.update' : 'milestone.create',
      scope,
      ...(id ? { milestoneId: id, expectedVersion: version(request) } : {}),
      ...record(
        raw,
        id
          ? ['title', 'criteria', 'dueDate', 'evidence', 'status']
          : ['projectId', 'title', 'criteria', 'dueDate'],
      ),
    };
  } else if (
    resource === 'followups' &&
    !action &&
    ((!id && request.method === 'POST') || (id && request.method === 'PATCH'))
  ) {
    command = {
      type: id ? 'followup.update' : 'followup.create',
      scope,
      ...(id ? { followupId: id, expectedVersion: version(request) } : {}),
      ...record(
        raw,
        ['title', 'projectId', 'nextCheckDate', 'externalDueDate', ...(id ? ['status'] : [])],
        ['intervalDays', 'intervalUnit', 'intervalValue', 'recurrenceMode', 'nextCheckTime', 'responsible', 'contact', 'nextStep'],
      ),
    };
  } else if (resource === 'projects' && !id && request.method === 'POST' && !action) {
    command = { type: 'project.create', scope, ...record(raw, ['name', 'outcome'], ['details']) };
  } else if (resource === 'tasks' && !id && request.method === 'POST' && !action) {
    command = {
      type: 'task.create',
      scope,
      projectId: null,
      ...record(
        raw,
        ['title'],
        ['projectId', 'priority', 'dueDate', 'estimateMinutes', 'parentTaskId', 'dependencyIds'],
      ),
    };
  } else if (resource === 'task-activities' && !id && request.method === 'POST' && !action) {
    command = {
      type: 'task.progress',
      scope,
      expectedVersion: version(request),
      ...record(raw, ['taskId', 'kind', 'note']),
    };
  } else if (resource === 'projects' && id && request.method === 'PATCH' && !action) {
    const patch = record(raw, [], ['name', 'outcome']);
    if (Object.keys(patch).length === 0)
      throw new DomainError('VALIDATION_ERROR', 'Informe o nome ou o resultado a alterar.');
    command = {
      type: 'project.update',
      scope,
      projectId: id,
      expectedVersion: version(request),
      ...patch,
    };
  } else if (resource === 'tasks' && id && request.method === 'PATCH' && !action) {
    command = {
      type: 'task.update',
      scope,
      taskId: id,
      expectedVersion: version(request),
      ...record(raw, ['title']),
    };
  } else if (resource === 'tasks' && id && request.method === 'PATCH' && action === 'planning') {
    command = {
      type: 'task.configure',
      scope,
      taskId: id,
      expectedVersion: version(request),
      ...record(raw, ['priority', 'dueDate', 'estimateMinutes', 'parentTaskId', 'dependencyIds']),
    };
  } else if (resource === 'tasks' && id && request.method === 'PATCH' && action === 'stage') {
    command = {
      type: 'task.stage',
      scope,
      taskId: id,
      expectedVersion: version(request),
      ...record(raw, ['stageId']),
    };
  } else if (resource === 'task-activities' && id && request.method === 'PATCH' && !action) {
    const patch = record(raw, [], ['kind', 'note']);
    if (Object.keys(patch).length === 0)
      throw new DomainError('VALIDATION_ERROR', 'Informe o tipo ou o texto a corrigir.');
    command = {
      type: 'activity.update',
      scope,
      activityId: id,
      expectedVersion: version(request),
      ...patch,
    };
  } else if (id && request.method === 'DELETE' && !action) {
    const body = record(raw, resource === 'project-stages' ? ['destinationStageId'] : []);
    const target =
      resource === 'project-stages'
        ? 'stage'
        : resource === 'project-milestones'
          ? 'milestone'
          : resource === 'followups'
            ? 'followup'
            : resource === 'projects'
              ? 'project'
              : resource === 'tasks'
                ? 'task'
                : 'activity';
    command = {
      type: `${target}.delete`,
      scope,
      [`${target}Id`]: id,
      expectedVersion: version(request),
      ...body,
    };
  } else if (
    id &&
    request.method === 'POST' &&
    action === 'reorder' &&
    ['projects', 'tasks', 'project-stages'].includes(resource)
  ) {
    const target =
      resource === 'project-stages' ? 'stage' : resource === 'projects' ? 'project' : 'task';
    command = {
      type: `${target}.reorder`,
      scope,
      [`${target}Id`]: id,
      expectedVersion: version(request),
      ...record(raw, ['position']),
    };
  } else if (id && resource === 'tasks' && request.method === 'POST' && action === 'move') {
    command = {
      type: 'task.move',
      scope,
      taskId: id,
      expectedVersion: version(request),
      ...record(raw, ['projectId', 'position']),
    };
  } else if (id && resource === 'tasks' && request.method === 'POST' && action === 'complete') {
    const body = record(raw, [], ['note']);
    command = {
      type: 'task.progress',
      scope,
      taskId: id,
      expectedVersion: version(request),
      kind: 'complete',
      note: body.note ?? '',
    };
  } else if (id && resource === 'tasks' && request.method === 'POST' && action === 'reopen') {
    record(raw, []);
    command = { type: 'task.reopen', scope, taskId: id, expectedVersion: version(request) };
  } else
    throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível para este recurso.');
  const result = await store.execute(
    store.owner.id,
    { operationId, command: command as unknown as Command },
    actor,
  );
  return { status: result.receipt.replayed ? 200 : !id ? 201 : 200, body: result };
}
