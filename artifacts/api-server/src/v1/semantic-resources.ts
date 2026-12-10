import type { Command, Scope } from '@imperador/contracts';
import { DomainError, parseId, record } from '@imperador/domain';
import { programFields } from '@imperador/domain/src/preparation-resources';
import { version, RouteError, type Context, type RouteResponse } from './semantic-api';

/** Local authenticated API; every mutation delegates to the common transactional executor. */
export async function resourceRoute(context: Context, scope: Scope): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context,
    method = request.method;
  const resource =
    /^\/api\/v1\/(references|study-subjects|study-programs)(?:\/([^/]+))?(?:\/(archive|restore|links|projects|state))?$/.exec(
      url.pathname,
    );
  const task = /^\/api\/v1\/tasks\/([^/]+)\/study$/.exec(url.pathname);
  if (!resource && !task) return null;
  const target = resource?.[2] ? parseId(resource[2]) : task ? parseId(task[1]) : undefined;
  const collection = resource?.[1],
    action = resource?.[3],
    owner = store.owner.id;
  if (method === 'GET' && resource) {
    const state = await store.getState(owner, scope);
    const items =
      collection === 'references'
        ? state.references
        : collection === 'study-subjects'
          ? state.subjects
          : state.studyPrograms;
    if (!target) {
      if (action) throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível.');
      return { status: 200, body: { items, revision: state.revision } };
    }
    const found = items.find((item) => item.id === target);
    if (!found) throw new DomainError('NOT_FOUND', 'Registro não encontrado neste âmbito.');
    if (action === 'links' && collection === 'references')
      return {
        status: 200,
        body: {
          items: state.referenceLinks.filter((link) => link.referenceId === target),
          revision: state.revision,
        },
        headers: { ETag: `"${found.version}"` },
      };
    if (action === 'projects' && collection === 'study-subjects')
      return {
        status: 200,
        body: {
          items: state.subjectProjects.filter((link) => link.subjectId === target),
          revision: state.revision,
        },
        headers: { ETag: `"${found.version}"` },
      };
    if (!action) return { status: 200, body: found, headers: { ETag: `"${found.version}"` } };
    throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível.');
  }
  const operationId = parseId(request.headers['idempotency-key'], 'Idempotency-Key'),
    raw = await readJson();
  let command: Record<string, unknown> | null = null;
  const build = (type: string, required: string[], optional: string[], key?: string) => ({
    type,
    scope,
    ...record(raw, required, optional),
    ...(target && key ? { [key]: target, expectedVersion: version(request) } : {}),
  });
  if (task && method === 'PATCH') command = build('task.study', ['subjectId'], [], 'taskId');
  if (resource) {
    const prefix =
      collection === 'references'
        ? 'reference'
        : collection === 'study-subjects'
          ? 'subject'
          : 'studyProgram';
    const key =
      prefix === 'reference' ? 'referenceId' : prefix === 'subject' ? 'subjectId' : 'programId';
    const required =
      prefix === 'reference'
        ? ['title', 'kind', 'locator']
        : prefix === 'subject'
          ? ['name']
          : [...programFields];
    const optional =
      prefix === 'reference'
        ? ['excerpt', 'provenance', 'atenaAllowed']
        : prefix === 'subject'
          ? ['objective']
          : [];
    if (!target && method === 'POST') command = build(`${prefix}.create`, required, optional);
    else if (target && !action && method === 'PATCH')
      command = build(`${prefix}.update`, required, optional, key);
    else if (target && !action && method === 'DELETE')
      command = build(`${prefix}.delete`, [], [], key);
    else if (target && (action === 'archive' || action === 'restore') && method === 'POST')
      command = build(`${prefix}.${action}`, [], [], key);
    else if (
      target &&
      collection === 'references' &&
      action === 'links' &&
      (method === 'POST' || method === 'DELETE')
    )
      command = build(
        `reference.${method === 'POST' ? 'link' : 'unlink'}`,
        ['targetType', 'targetId'],
        [],
        key,
      );
    else if (
      target &&
      collection === 'study-subjects' &&
      action === 'projects' &&
      (method === 'POST' || method === 'DELETE')
    )
      command = build(
        `subject.project.${method === 'POST' ? 'link' : 'unlink'}`,
        ['projectId'],
        [],
        key,
      );
    else if (target && collection === 'study-programs' && action === 'state' && method === 'PATCH')
      command = build('studyProgram.state', ['status'], [], key);
  }
  if (!command)
    throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível para este recurso.');
  const result = await store.execute(owner, { operationId, command: command as Command }, actor);
  return {
    status: result.receipt.replayed ? 200 : String(command.type).endsWith('.create') ? 201 : 200,
    body: result,
  };
}
