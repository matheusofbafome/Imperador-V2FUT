// Item 3 — HTTP surface for Dot parity (same executor as the UI). Contract: openapi.local.json
import type { Scope } from '@imperador/contracts';
import { DomainError, integer, parseId, record } from '@imperador/domain';
import { version, RouteError, type Context, type RouteResponse } from './semantic-api';

function only(url: URL, allowed: string[]) {
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new DomainError('VALIDATION_ERROR', 'Parâmetro ausente, repetido ou inválido.');
}
/** If-Match "N"; "0" is accepted only to create the first policy. */
function policyVersion(context: Context) {
  const raw = context.request.headers['if-match'];
  if (raw === '"0"') return 0;
  return version(context.request);
}
const eventKeys = [
  'title', 'description', 'location', 'allDay', 'startDate', 'endDate', 'startTime', 'endTime',
  'nature', 'recurrence', 'recurrenceUntil', 'alertMinutes',
];
const idempotency = (context: Context) =>
  parseId(context.request.headers['idempotency-key'], 'Idempotency-Key');

export async function dayPlanRoute(context: Context, scope: Scope): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context;
  const path = url.pathname,
    method = request.method,
    owner = store.owner.id;
  const run = async (command: Record<string, unknown>) => {
    const result = await store.execute(
      owner,
      { operationId: idempotency(context), command: { ...command, scope } },
      actor,
    );
    return { status: result.receipt.replayed ? 200 : 201, body: result };
  };
  if (path === '/api/v1/day/overview') {
    if (method !== 'GET') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
    only(url, ['scope']);
    return { status: 200, body: await store.getDayOverview(owner, scope) };
  }
  if (path === '/api/v1/calendar') {
    if (method !== 'GET') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
    only(url, ['scope', 'from', 'to']);
    return {
      status: 200,
      body: await store.getCalendar(owner, scope, url.searchParams.get('from'), url.searchParams.get('to')),
    };
  }
  if (path === '/api/v1/scheduling-policy') {
    only(url, ['scope']);
    if (method === 'GET') {
      const stored = await store.getSchedulingPolicy(owner);
      return { status: 200, body: stored, headers: { ETag: `"${stored.version}"` } };
    }
    if (method !== 'PUT') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET ou PUT.');
    const body = record(await readJson(), ['policy']);
    return run({
      type: 'schedulingPolicy.save',
      expectedVersion: policyVersion(context),
      policy: body.policy,
    });
  }
  if (path === '/api/v1/day-plan/preview') {
    if (method !== 'POST') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
    only(url, ['scope']);
    return { status: 200, body: await store.previewReplan(owner, scope, await readJson()) };
  }
  if (path === '/api/v1/day-plan/replans') {
    only(url, ['scope']);
    // CEN-07: histórico recuperável de replanejamentos (aplicados e desfeitos).
    if (method === 'GET')
      return { status: 200, body: { items: await store.queryPlanning(owner, scope, { kind: 'replans' }) } };
    if (method !== 'POST') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET ou POST.');
    const body = record(await readJson(), ['day', 'fingerprint', 'moves'], ['partial']);
    return run({ type: 'dayPlan.replan', ...body });
  }
  // CAL-06: proposta determinística do planejador (leitura) e aceite total ou parcial (comando).
  if (path === '/api/v1/day-plan/proposal') {
    if (method !== 'GET') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
    only(url, ['scope', 'from', 'to']);
    return { status: 200, body: await store.queryPlanning(owner, scope, { kind: 'proposal', from: url.searchParams.get('from'), to: url.searchParams.get('to') }) };
  }
  if (path === '/api/v1/day-plan/schedules') {
    if (method !== 'POST') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
    only(url, ['scope']);
    const body = record(await readJson(), ['from', 'to', 'taskIds', 'fingerprint', 'moves'], ['partial']);
    return run({ type: 'dayPlan.schedule', ...body });
  }
  // ACO-03/04: histórico das checagens (data prevista x data real).
  if (path === '/api/v1/followup-checks') {
    if (method !== 'GET') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
    only(url, ['scope', 'followupId']);
    const items = await store.queryPlanning(owner, scope, { kind: 'followupChecks', followupId: url.searchParams.get('followupId') });
    return { status: 200, body: { items } };
  }
  // CAL-02/05: compromissos independentes e importação ICS somente leitura.
  if (path === '/api/v1/calendar-events') {
    if (method !== 'POST') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
    only(url, ['scope']);
    return run({ type: 'calendarEvent.create', ...record(await readJson(), eventKeys) });
  }
  if (path === '/api/v1/calendar-imports/ics/preview') {
    if (method !== 'POST') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
    only(url, ['scope']);
    const body = record(await readJson(), ['content']);
    return { status: 200, body: await store.queryPlanning(owner, scope, { kind: 'icsPreview', content: body.content }) };
  }
  if (path === '/api/v1/calendar-imports/ics') {
    if (method !== 'POST') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
    only(url, ['scope']);
    return run({ type: 'calendarImport.ics', ...record(await readJson(), ['content'], ['calendarName']) });
  }
  const calendarEvent = new RegExp('^/api/v1/calendar-events/([^/]+)$').exec(path);
  if (calendarEvent) {
    only(url, ['scope']);
    const eventId = parseId(calendarEvent[1], 'Compromisso');
    if (method === 'PATCH')
      return run({
        type: 'calendarEvent.update',
        eventId,
        expectedVersion: integer(version(request), 'Versão', 1),
        ...record(await readJson(), eventKeys),
      });
    if (method === 'DELETE') {
      record(await readJson(), []);
      return run({ type: 'calendarEvent.delete', eventId, expectedVersion: integer(version(request), 'Versão', 1) });
    }
    throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use PATCH ou DELETE.');
  }
  // ACO-03: decisão sobre a checagem aberta do acompanhamento.
  const followupCheck = new RegExp('^/api/v1/followups/([^/]+)/check$').exec(path);
  if (followupCheck) {
    if (method !== 'POST') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
    only(url, ['scope']);
    return run({
      type: 'followup.check',
      followupId: parseId(followupCheck[1], 'Acompanhamento'),
      expectedVersion: integer(version(request), 'Versão', 1),
      ...record(await readJson(), ['action'], ['note', 'until', 'untilTime']),
    });
  }
  const item = /^\/api\/v1\/day-plan\/replans\/([^/]+)(\/undo)?$/.exec(path);
  if (!item) return null;
  only(url, ['scope']);
  const id = parseId(item[1], 'Replanejamento');
  if (!item[2]) {
    if (method !== 'GET') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
    const batch = await store.getDayPlanBatch(owner, scope, id);
    return { status: 200, body: batch, headers: { ETag: `"${batch.version}"` } };
  }
  if (method !== 'POST') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
  record(await readJson(), []);
  return run({ type: 'dayPlan.undo', id, expectedVersion: integer(version(request), 'Versão', 1) });
}
