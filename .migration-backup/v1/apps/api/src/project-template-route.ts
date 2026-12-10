// Frente 1 — superfície HTTP dos moldes de projeto (paridade do Dot; mesmo executor da interface).
// Criar projeto a partir de molde: POST .../{id}/draft (puro) → POST /api/v1/projects/preview →
// POST /api/v1/projects/create/prepared. Nenhum passo intermediário grava registros.
import type { Command, Scope } from '@imperador/contracts';
import { DomainError, parseId, record } from '@imperador/domain';
import { version, RouteError, type Context, type RouteResponse } from './semantic-api';

const PREFIX = '/api/v1/project-templates';
function only(url: URL, allowed: string[]) {
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new DomainError('VALIDATION_ERROR', 'Parâmetro ausente, repetido ou inválido.');
}
const method = (context: Context, expected: string) => {
  if (context.request.method !== expected)
    throw new RouteError(405, 'METHOD_NOT_ALLOWED', `Use ${expected}.`);
};

export async function projectTemplateRoute(
  context: Context,
  scope: Scope,
): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context;
  const path = url.pathname;
  if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return null;
  only(url, ['scope']);
  const owner = store.owner.id;
  const run = async (command: Record<string, unknown>) => {
    const result = await store.execute(
      owner,
      {
        operationId: parseId(request.headers['idempotency-key'], 'Idempotency-Key'),
        command: { ...command, scope } as unknown as Command,
      },
      actor,
    );
    return { status: result.receipt.replayed ? 200 : 201, body: result };
  };
  const rest = path.slice(PREFIX.length);
  if (rest === '') {
    if (request.method === 'GET')
      return { status: 200, body: await store.queryProjectTemplates(owner, scope, { view: 'templates' }) };
    method(context, 'POST');
    // If-Match carries the source project's version: the snapshot matches what was reviewed.
    const body = record(await readJson(), ['projectId', 'name', 'description']);
    return run({ type: 'projectTemplate.save', ...body, expectedVersion: version(request) });
  }
  const item = /^\/([^/]+)(\/draft)?$/.exec(rest);
  if (!item) return null;
  const id = parseId(item[1], 'Molde');
  if (item[2]) {
    method(context, 'POST');
    const body = record(await readJson(), ['name', 'startDate'], ['outcome']);
    return {
      status: 200,
      body: await store.queryProjectTemplates(owner, scope, { view: 'templateDraft', id, draft: body }),
    };
  }
  if (request.method === 'GET') {
    const body = (await store.queryProjectTemplates(owner, scope, { view: 'template', id })) as {
      version: number;
    };
    return { status: 200, body, headers: { ETag: `"${body.version}"` } };
  }
  method(context, 'DELETE');
  record(await readJson(), []);
  const result = await store.execute(
    owner,
    {
      operationId: parseId(request.headers['idempotency-key'], 'Idempotency-Key'),
      command: {
        type: 'projectTemplate.delete',
        scope,
        templateId: id,
        expectedVersion: version(request),
      },
    },
    actor,
  );
  return { status: 200, body: result };
}
