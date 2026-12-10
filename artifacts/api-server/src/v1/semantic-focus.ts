// Item 4 — superfície HTTP do Pomodoro / Lazer para paridade do Dot (mesmo executor da interface).
import type { Scope } from '@imperador/contracts';
import { DomainError, parseId, record } from '@imperador/domain';
import { version, RouteError, type Context, type RouteResponse } from './semantic-api';

const PREFIX = '/api/v1/focus';
function only(url: URL, allowed: string[]) {
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new DomainError('VALIDATION_ERROR', 'Parâmetro ausente, repetido ou inválido.');
}
const method = (context: Context, expected: string) => {
  if (context.request.method !== expected) throw new RouteError(405, 'METHOD_NOT_ALLOWED', `Use ${expected}.`);
};
const actions: Record<string, string> = {
  transition: 'focus.transition',
  heartbeat: 'focus.heartbeat',
  'confirm-gap': 'focus.confirmGap',
  finish: 'focus.finish',
  discard: 'focus.discard',
  reclassify: 'focus.reclassify',
};

export async function focusRoute(context: Context, scope: Scope): Promise<RouteResponse | null> {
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
  const read = async (input: Record<string, unknown>, etag = false) => {
    const body = await store.queryFocus(owner, scope, input);
    return { status: 200, body, ...(etag ? { headers: { ETag: `"${(body as { version: number }).version}"` } } : {}) };
  };
  const rest = path.slice(PREFIX.length);
  if (rest === '/active') {
    method(context, 'GET');
    only(url, ['scope']);
    return read({ view: 'active' });
  }
  if (rest === '/report') {
    method(context, 'GET');
    only(url, ['scope', 'from', 'to', 'projectId', 'taskId', 'activity']);
    const range = Object.fromEntries(['from', 'to', 'projectId', 'taskId', 'activity'].filter((k) => url.searchParams.has(k)).map((k) => [k, url.searchParams.get(k)]));
    return read({ view: 'report', ...range });
  }
  if (rest === '/executions') {
    method(context, 'POST');
    only(url, ['scope']);
    const body = record(await readJson(), ['activity', 'taskId', 'label', 'focusMinutes', 'breakMinutes'], ['pomodoro', 'endStudy']);
    return run({ type: 'focus.start', ...body });
  }
  if (rest === '/manual') {
    // FOC-06: tempo lançado à mão.
    method(context, 'POST');
    only(url, ['scope']);
    const body = record(await readJson(), ['activity', 'taskId', 'label', 'date', 'minutes', 'note']);
    return run({ type: 'focus.record', ...body });
  }
  const item = /^\/executions\/([^/]+)(?:\/(transition|heartbeat|confirm-gap|finish|discard|reclassify))?$/.exec(rest);
  if (!item) return null;
  only(url, ['scope']);
  const executionId = parseId(item[1], 'Execução');
  if (!item[2]) {
    method(context, 'GET');
    return read({ view: 'execution', id: executionId }, true);
  }
  method(context, 'POST');
  const type = actions[item[2]];
  const fields =
    type === 'focus.transition' ? ['to', 'note'] : type === 'focus.confirmGap' ? ['countedMinutes', 'note'] : type === 'focus.reclassify' ? ['segmentIndex', 'to', 'note'] : [];
  // finish may also complete the linked task ({ completeTask }) or record progress on it ({ recordProgress }).
  const optional = type === 'focus.finish' ? ['completeTask', 'recordProgress'] : type === 'focus.transition' ? ['restart'] : type === 'focus.confirmGap' ? ['classify'] : [];
  const body = record(await readJson(), fields, optional);
  return run({ type, executionId, ...body, expectedVersion: version(request) });
}
