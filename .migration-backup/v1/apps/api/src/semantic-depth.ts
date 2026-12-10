import type { Command, Scope } from '@imperador/contracts';
import { DomainError, parseId, record } from '@imperador/domain';
import { version, RouteError, type Context, type RouteResponse } from './semantic-api';

/** Semantic HTTP routes use the same validated, transactional commands as the portal. */
export async function depthRoute(context: Context, scope: Scope): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context;
  const method = request.method,
    path = url.pathname,
    owner = store.owner.id;
  const project =
    /^\/api\/v1\/projects\/([^/]+)\/(details|review|structure|complete|archive|restore|reopen|relations|discard)$/.exec(
      path,
    );
  const task =
    /^\/api\/v1\/tasks\/([^/]+)\/(state|details|archive|restore|checklist)(?:\/([^/]+))?(?:\/(convert))?$/.exec(
      path,
    );
  const resource =
    /^\/api\/v1\/(project-relations|task-views|task-batches)(?:\/([^/]+))?(?:\/(undo))?$/.exec(
      path,
    );
  if (!project && !task && !resource) return null;
  return route();
  async function route(): Promise<RouteResponse> {
    let c: Record<string, unknown> | null = null;
    const rawId = project?.[1] ?? task?.[1] ?? resource?.[2];
    const target = rawId ? parseId(rawId, 'Registro') : undefined;
    const action = project?.[2] ?? task?.[2] ?? resource?.[3];
    if (method === 'GET') {
      if (project && action === 'review')
        return { status: 200, body: await store.getProjectReview(owner, scope, target!) };
      if (project && action === 'structure')
        return { status: 200, body: await store.getProjectStructure(owner, scope, target!) };
      const state = await store.getState(owner, scope);
      const items =
        project && action === 'relations'
          ? state.relations.filter((r) => r.fromProjectId === target || r.toProjectId === target)
          : task && action === 'checklist'
            ? state.checklist.filter((r) => r.taskId === target)
            : resource?.[1] === 'project-relations'
              ? state.relations
              : resource?.[1] === 'task-views'
                ? state.savedViews
                : resource?.[1] === 'task-batches' && !action
                  ? state.batches
                  : null;
      if (items) {
        const detailId = task?.[3] ?? (resource ? target : undefined);
        if (!detailId) return { status: 200, body: { items, revision: state.revision } };
        const found = items.find((r) => r.id === parseId(detailId));
        if (!found) throw new DomainError('NOT_FOUND', 'Registro não encontrado neste âmbito.');
        return {
          status: 200,
          body: found,
          ...('version' in found ? { headers: { ETag: `"${found.version}"` } } : {}),
        };
      }
      throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível para este recurso.');
    }
    const operationId = parseId(request.headers['idempotency-key'], 'Idempotency-Key');
    const raw = await readJson();
    const build = (
      type: string,
      fields: string[],
      keys: Record<string, unknown>,
      needsVersion = true,
      optional: string[] = [],
    ) => ({
      type,
      scope,
      ...record(raw, fields, optional),
      ...keys,
      ...(needsVersion ? { expectedVersion: version(request) } : {}),
    });
    if (project) {
      const keys = { projectId: target };
      if (method === 'PATCH' && action === 'details')
        c = build(
          'project.configure',
          ['criteria', 'description', 'lifecycle', 'targetPrecision', 'targetValue'],
          keys,
        );
      else if (method === 'POST' && action === 'complete')
        c = build(
          'project.complete',
          ['reviewRevision', 'criteriaChecked', 'evidence', 'acknowledgePending'],
          keys,
          true,
          ['decisions', 'simple', 'bulkDecision'],
        );
      else if (method === 'POST' && action === 'archive')
        c = build('project.archive', ['reviewRevision'], keys, true, ['taskHandling']);
      else if (method === 'POST' && action === 'reopen') c = build('project.reopen', [], keys);
      // L3: descarte em cascata (só sem progresso); confirmName = nome do projeto.
      else if (method === 'POST' && action === 'discard')
        c = build('project.discard', ['confirmName'], keys);
      else if (method === 'POST' && action === 'restore')
        c = build('project.restore', [], keys, true, ['reviewRevision']);
      else if (method === 'POST' && action === 'structure')
        c = build(
          'project.structure.apply',
          ['sourceProjectId', 'reviewRevision', 'stageIds', 'milestoneIds'],
          keys,
        );
      else if (method === 'POST' && action === 'relations')
        c = build('project.relation.create', ['toProjectId', 'relationType'], keys);
    } else if (task) {
      const keys = { taskId: target };
      if (method === 'PATCH' && action === 'state' && !task[3])
        c = build('task.state', ['status', 'waitingReason'], keys);
      else if (method === 'PATCH' && action === 'details' && !task[3])
        c = build(
          'task.details',
          [
            'dueKind',
            'dueSource',
            'dueTime',
            'plannedDate',
            'plannedTime',
            'planningFlexible',
            'restDayException',
          ],
          keys,
        );
      else if (method === 'POST' && (action === 'archive' || action === 'restore') && !task[3])
        c = build(`task.${action}`, [], keys);
      else if (action === 'checklist') {
        const itemId = task[3] ? parseId(task[3], 'Item') : null;
        if (!itemId && method === 'POST') c = build('checklist.create', ['text'], keys);
        else if (itemId && method === 'PATCH' && !task[4])
          c = build('checklist.update', ['text', 'done'], { ...keys, itemId });
        else if (itemId && method === 'DELETE' && !task[4])
          c = build('checklist.delete', [], { ...keys, itemId });
        else if (itemId && method === 'POST' && task[4] === 'convert')
          c = build('checklist.convert', ['dueDate'], { ...keys, itemId });
      }
    } else if (resource) {
      if (resource[1] === 'project-relations' && target && method === 'DELETE' && !action)
        c = build('project.relation.delete', [], { relationId: target });
      else if (resource[1] === 'task-views' && !action) {
        if (method === 'POST' && !target)
          c = build('view.create', ['name', 'view', 'filters'], {}, false);
        else if (method === 'PATCH' && target)
          c = build('view.update', ['name', 'view', 'filters'], { viewId: target });
        else if (method === 'DELETE' && target) c = build('view.delete', [], { viewId: target });
      } else if (resource[1] === 'task-batches') {
        if (method === 'POST' && !target && !action)
          c = build('task.batch', ['items', 'patch'], {}, false);
        else if (method === 'POST' && target && action === 'undo')
          c = build('task.batch.undo', [], { batchId: target });
      }
    }
    if (!c)
      throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível para este recurso.');
    const result = await store.execute(
      owner,
      { operationId, command: c as unknown as Command },
      actor,
    );
    return {
      status: result.receipt.replayed
        ? 200
        : method === 'POST' &&
            (!target || c.type === 'checklist.create' || c.type === 'project.relation.create')
          ? 201
          : 200,
      body: result,
    };
  }
}
