// Item 4 — superfície HTTP da Rotina para paridade do Dot (mesmo executor da interface).
// Contrato: openapi.local.json. Âmbito pessoal apenas.
import type { Scope } from '@imperador/contracts';
import { DomainError, parseId, record } from '@imperador/domain';
import { version, RouteError, type Context, type RouteResponse } from './semantic-api';

const PREFIX = '/api/v1/routines';
function only(url: URL, allowed: string[]) {
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new DomainError('VALIDATION_ERROR', 'Parâmetro ausente, repetido ou inválido.');
}
const method = (context: Context, expected: string) => {
  if (context.request.method !== expected)
    throw new RouteError(405, 'METHOD_NOT_ALLOWED', `Use ${expected}.`);
};
/** If-Match "0" addresses an occurrence that is still only projected by the rule. */
const versionOrZero = (context: Context) =>
  context.request.headers['if-match'] === '"0"' ? 0 : version(context.request);
const bodyOnly = (body: unknown, forbidden: string[]) => {
  if (!body || typeof body !== 'object' || Array.isArray(body) || forbidden.some((k) => k in (body as object)))
    throw new DomainError('VALIDATION_ERROR', 'Envie somente os campos do recurso.');
  return body as Record<string, unknown>;
};

export async function routineRoute(context: Context, scope: Scope): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context;
  const path = url.pathname;
  if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return null;
  const owner = store.owner.id;
  const run = async (command: Record<string, unknown>) => {
    const result = await store.execute(
      owner,
      { operationId: parseId(request.headers['idempotency-key'], 'Idempotency-Key'), command: { ...command, scope } },
      actor,
    );
    return { status: result.receipt.replayed ? 200 : 201, body: result };
  };
  const read = async (input: Record<string, unknown>, etag?: (body: unknown) => number) => {
    const body = await store.queryRoutine(owner, scope, input);
    return { status: 200, body, ...(etag ? { headers: { ETag: `"${etag(body)}"` } } : {}) };
  };
  const rest = path.slice(PREFIX.length);

  if (rest === '') {
    only(url, ['scope']);
    if (request.method === 'GET') return read({ view: 'rules' });
    method(context, 'POST');
    return run({ type: 'routine.create', ...bodyOnly(await readJson(), ['type', 'scope']) });
  }
  if (rest === '/day') {
    method(context, 'GET');
    only(url, ['scope', 'date']);
    const date = url.searchParams.get('date');
    return read({ view: 'day', ...(date ? { date } : {}) });
  }
  if (rest === '/conflicts') {
    // Tarefas pessoais com horário planejado que colidem com blocos de rotina (somente leitura).
    method(context, 'GET');
    only(url, ['scope', 'from', 'to']);
    const range = Object.fromEntries(['from', 'to'].filter((k) => url.searchParams.has(k)).map((k) => [k, url.searchParams.get(k)]));
    return read({ view: 'conflicts', ...range });
  }
  if (rest === '/review') {
    method(context, 'GET');
    only(url, ['scope']);
    return read({ view: 'review' });
  }
  const occurrence = /^\/([^/]+)\/occurrences\/(\d{4}-\d{2}-\d{2})(\/postpone)?$/.exec(rest);
  if (occurrence) {
    only(url, ['scope']);
    const routineId = parseId(occurrence[1], 'Rotina');
    const originalDate = occurrence[2];
    if (occurrence[3]) {
      method(context, 'POST');
      const body = record(await readJson(), ['date', 'time']);
      return run({ type: 'routineOccurrence.postpone', routineId, originalDate, ...body, expectedVersion: versionOrZero(context) });
    }
    if (request.method === 'DELETE') {
      record(await readJson(), []);
      return run({ type: 'routineOccurrence.reset', routineId, originalDate, expectedVersion: version(request) });
    }
    method(context, 'PUT');
    const body = record(await readJson(), ['state', 'completedSteps', 'quantity', 'note']);
    return run({ type: 'routineOccurrence.record', routineId, originalDate, ...body, expectedVersion: versionOrZero(context) });
  }
  const item = /^\/([^/]+)(?:\/(pause|resume|archive|restore))?$/.exec(rest);
  if (!item) return null;
  only(url, ['scope']);
  const routineId = parseId(item[1], 'Rotina');
  if (!item[2]) {
    if (request.method === 'GET')
      return read({ view: 'rule', id: routineId }, (body) => (body as { routine: { version: number } }).routine.version);
    method(context, 'PATCH');
    const body = bodyOnly(await readJson(), ['type', 'scope', 'routineId']);
    return run({ type: 'routine.update', ...body, routineId, expectedVersion: version(request) });
  }
  method(context, 'POST');
  record(await readJson(), []);
  return run({ type: `routine.${item[2]}`, routineId, expectedVersion: version(request) });
}
