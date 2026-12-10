// Item 4 — superfície HTTP da Saúde para paridade do Dot (mesmo executor da interface). Âmbito pessoal.
import type { Scope } from '@imperador/contracts';
import { DomainError, parseId, record } from '@imperador/domain';
import { version, RouteError, type Context, type RouteResponse } from './semantic-api';

const PREFIX = '/api/v1/health';
function only(url: URL, allowed: string[]) {
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new DomainError('VALIDATION_ERROR', 'Parâmetro ausente, repetido ou inválido.');
}
const method = (context: Context, expected: string) => {
  if (context.request.method !== expected) throw new RouteError(405, 'METHOD_NOT_ALLOWED', `Use ${expected}.`);
};
const fields = ['date', 'mood', 'energy', 'sleepMinutes', 'trainingMinutes', 'note'];

export async function healthRoute(context: Context, scope: Scope): Promise<RouteResponse | null> {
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
    const body = await store.queryHealth(owner, scope, input);
    return { status: 200, body, ...(etag ? { headers: { ETag: `"${(body as { version: number }).version}"` } } : {}) };
  };
  const range = () => Object.fromEntries(['from', 'to'].filter((k) => url.searchParams.has(k)).map((k) => [k, url.searchParams.get(k)]));
  const rest = path.slice(PREFIX.length);
  if (rest === '/series') {
    method(context, 'GET');
    only(url, ['scope', 'from', 'to']);
    return read({ view: 'series', ...range() });
  }
  if (rest === '/checkins') {
    if (request.method === 'GET') {
      only(url, ['scope', 'from', 'to']);
      return read({ view: 'checkins', ...range() });
    }
    method(context, 'POST');
    only(url, ['scope']);
    return run({ type: 'healthCheckin.create', ...record(await readJson(), fields) });
  }
  // F2 — fatores presente/ausente.
  if (rest === '/factor-series') {
    method(context, 'GET');
    only(url, ['scope', 'from', 'to']);
    return read({ view: 'factorSeries', ...range() });
  }
  // SAU-02 — marca vários fatores de uma vez (lote). present: true/false; null = sem registro.
  if (rest === '/factor-days/batch') {
    method(context, 'POST');
    only(url, ['scope']);
    const body = record(await readJson(), ['date', 'entries']);
    return run({ type: 'healthFactorDay.batch', date: body.date, entries: body.entries });
  }
  if (rest === '/factors') {
    if (request.method === 'GET') {
      only(url, ['scope', 'archived']);
      return read({ view: 'factors', ...(url.searchParams.has('archived') ? { archived: url.searchParams.get('archived') } : {}) });
    }
    method(context, 'POST');
    only(url, ['scope']);
    const body = record(await readJson(), ['name'], ['description']);
    return run({ type: 'healthFactor.create', name: body.name, description: body.description ?? '' });
  }
  const factor = /^\/factors\/([^/]+)(?:\/(archive|restore)|\/days\/(\d{4}-\d{2}-\d{2}))?$/.exec(rest);
  if (factor) {
    only(url, ['scope']);
    const factorId = parseId(factor[1], 'Fator');
    if (factor[2]) {
      method(context, 'POST');
      record(await readJson(), []);
      return run({ type: `healthFactor.${factor[2]}`, factorId, expectedVersion: version(request) });
    }
    if (factor[3]) {
      const date = factor[3];
      if (request.method === 'DELETE') {
        record(await readJson(), []);
        return run({ type: 'healthFactorDay.clear', factorId, date, expectedVersion: version(request) });
      }
      method(context, 'PUT');
      const body = record(await readJson(), ['present']);
      return run({
        type: 'healthFactorDay.set',
        factorId,
        date,
        present: body.present,
        expectedVersion: request.headers['if-match'] === undefined ? null : version(request),
      });
    }
    if (request.method === 'GET') return read({ view: 'factor', id: factorId }, true);
    method(context, 'PATCH');
    const body = record(await readJson(), ['name'], ['description']);
    return run({ type: 'healthFactor.update', factorId, name: body.name, description: body.description ?? '', expectedVersion: version(request) });
  }
  const item = /^\/checkins\/([^/]+)$/.exec(rest);
  if (!item) return null;
  only(url, ['scope']);
  const checkinId = parseId(item[1], 'Registro');
  if (request.method === 'GET') return read({ view: 'checkin', id: checkinId }, true);
  if (request.method === 'DELETE') {
    record(await readJson(), []);
    return run({ type: 'healthCheckin.delete', checkinId, expectedVersion: version(request) });
  }
  method(context, 'PATCH');
  return run({ type: 'healthCheckin.update', checkinId, ...record(await readJson(), fields), expectedVersion: version(request) });
}
