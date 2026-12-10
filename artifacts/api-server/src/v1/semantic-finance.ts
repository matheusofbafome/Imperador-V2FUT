// Item 4 — superfície HTTP do Financeiro para paridade do Dot (mesmo executor da interface).
// Contrato: openapi.local.json (tag Financeiro).
import type { Scope } from '@imperador/contracts';
import { DomainError, parseId, record } from '@imperador/domain';
import { version, RouteError, type Context, type RouteResponse } from './semantic-api';

const PREFIX = '/api/v1/finance';
function only(url: URL, allowed: string[]) {
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new DomainError('VALIDATION_ERROR', 'Parâmetro ausente, repetido ou inválido.');
}
const method = (context: Context, expected: string) => {
  if (context.request.method !== expected)
    throw new RouteError(405, 'METHOD_NOT_ALLOWED', `Use ${expected}.`);
};
/** If-Match "N"; "0" only where a first record is created (budgets). */
const versionOrZero = (context: Context) =>
  context.request.headers['if-match'] === '"0"' ? 0 : version(context.request);

export async function financeRoute(context: Context, scope: Scope): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context;
  const path = url.pathname;
  if (path !== PREFIX && !path.startsWith(`${PREFIX}/`)) return null;
  const owner = store.owner.id;
  const run = async (command: Record<string, unknown>) => {
    const result = await store.execute(
      owner,
      {
        operationId: parseId(request.headers['idempotency-key'], 'Idempotency-Key'),
        command: { ...command, scope },
      },
      actor,
    );
    return { status: result.receipt.replayed ? 200 : 201, body: result };
  };
  const read = async (input: Record<string, unknown>, etag?: (body: unknown) => number) => {
    const body = await store.queryFinance(owner, scope, input);
    return { status: 200, body, ...(etag ? { headers: { ETag: `"${etag(body)}"` } } : {}) };
  };
  const query = (key: string) => url.searchParams.get(key) ?? undefined;
  const rest = path.slice(PREFIX.length);

  if (rest === '/overview') {
    method(context, 'GET');
    only(url, ['scope', 'month']);
    return read({ view: 'overview', ...(query('month') ? { month: query('month') } : {}) });
  }
  if (rest === '/cashflow') {
    method(context, 'GET');
    only(url, ['scope', 'month', 'currency', 'accountId']);
    return read({ view: 'cashflow', ...Object.fromEntries(['month', 'currency', 'accountId'].filter((key) => query(key) !== undefined).map((key) => [key, query(key)])) });
  }
  if (rest === '/book') {
    method(context, 'GET');
    only(url, ['scope']);
    return read({ view: 'book' });
  }
  if (rest === '/unclassified') {
    method(context, 'GET');
    only(url, ['scope']);
    return read({ view: 'unclassified' });
  }
  if (rest === '/reconciliation') {
    method(context, 'GET');
    only(url, ['scope', 'matchWindowDays']);
    return read({ view: 'reconciliation', ...(query('matchWindowDays') ? { matchWindowDays: Number(query('matchWindowDays')) } : {}) });
  }
  if (rest === '/accounts' || rest === '/categories' || rest === '/obligations' || rest === '/series' || rest === '/transfers') {
    if (request.method === 'GET' && (rest === '/obligations' || rest === '/series')) {
      only(url, rest === '/obligations' ? ['scope', 'month', 'currency', 'direction', 'status', 'projectId'] : ['scope']);
      const filters = Object.fromEntries(
        ['month', 'currency', 'direction', 'status', 'projectId'].filter((k) => query(k) !== undefined).map((k) => [k, query(k)]),
      );
      return read({ view: rest.slice(1), ...filters });
    }
    method(context, 'POST');
    only(url, ['scope']);
    const body = (await readJson()) as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body) || 'type' in body || 'scope' in body)
      throw new DomainError('VALIDATION_ERROR', 'Envie somente os campos do recurso.');
    const type = {
      '/accounts': 'financeAccount.create',
      '/categories': 'financeCategory.create',
      '/obligations': 'financeObligation.create',
      '/series': 'financeSeries.create',
      '/transfers': 'financeTransfer.record',
    }[rest];
    return run({ type, ...body });
  }
  // F3 — importação de extrato: prévia pura e confirmação idempotente (uma transação).
  if (rest === '/imports/mapping') {
    method(context, 'GET');
    only(url, ['scope', 'accountId']);
    return read({ view: 'importMapping', accountId: query('accountId') });
  }
  if (rest === '/imports/preview') {
    method(context, 'POST');
    only(url, ['scope']);
    const body = record(await readJson(), ['accountId', 'fileName', 'csv', 'mapping'], ['matchWindowDays', 'statementBalanceCents', 'statementBalanceDate']);
    return read({ ...body, view: 'importPreview' });
  }
  if (rest === '/imports') {
    only(url, ['scope']);
    if (request.method === 'GET') return read({ view: 'imports' });
    method(context, 'POST');
    const body = record(await readJson(), ['accountId', 'fileName', 'csv', 'mapping', 'previewToken', 'decisions'], ['matchWindowDays', 'statementBalanceCents', 'statementBalanceDate', 'rememberMapping']);
    return run({ type: 'financeImport.confirm', ...body });
  }
  // G4 — desfazer lote inteiro (estornos auditados na mesma transação).
  const undo = /^\/imports\/([^/]+)\/undo$/.exec(rest);
  if (undo) {
    method(context, 'POST');
    only(url, ['scope']);
    const body = record(await readJson(), ['date', 'reason']);
    return run({ type: 'financeImport.undo', batchId: parseId(undo[1], 'Identificador'), ...body });
  }
  // F3 — cenários: simulação pura; salvar/excluir passam pelo executor.
  if (rest === '/scenarios/simulate') {
    method(context, 'POST');
    only(url, ['scope']);
    const body = record(await readJson(), ['currency', 'months', 'adjustments'], ['planning']);
    return read({ ...body, view: 'scenarioSimulate' });
  }
  if (rest === '/scenarios') {
    only(url, ['scope']);
    if (request.method === 'GET') return read({ view: 'scenarios' });
    method(context, 'POST');
    const body = record(await readJson(), ['name', 'currency', 'months', 'adjustments'], ['planning']);
    return run({ type: 'financeScenario.create', ...body });
  }
  const scenario = /^\/scenarios\/([^/]+)$/.exec(rest);
  if (scenario) {
    only(url, ['scope']);
    const id = parseId(scenario[1], 'Identificador');
    if (request.method === 'GET') return read({ view: 'scenario', id }, (body) => (body as { scenario: { version: number } }).scenario.version);
    method(context, 'DELETE');
    record(await readJson(), []);
    return run({ type: 'financeScenario.delete', scenarioId: id, expectedVersion: version(request) });
  }
  if (rest === '/series/preview') {
    method(context, 'POST');
    only(url, ['scope']);
    return { status: 200, body: await store.previewFinanceSeries(owner, scope, await readJson()) };
  }
  if (rest === '/budgets') {
    if (request.method === 'GET') {
      only(url, ['scope', 'month', 'currency']);
      return read({ view: 'budgets', ...(query('month') ? { month: query('month') } : {}), ...(query('currency') ? { currency: query('currency') } : {}) });
    }
    method(context, 'PUT');
    only(url, ['scope']);
    const body = record(await readJson(), ['categoryId', 'month', 'currency', 'amountCents']);
    return run({ type: 'financeBudget.save', ...body, expectedVersion: versionOrZero(context) });
  }
  const item = /^\/(accounts|categories|obligations|series|budgets|movements)\/([^/]+)(?:\/(archive|restore|cancel|settlements|cancel-future|reverse))?$/.exec(rest);
  if (!item) return null;
  only(url, ['scope']);
  const [, collection, rawId, action] = item;
  const id = parseId(rawId, 'Identificador');
  const label = { accounts: 'accountId', categories: 'categoryId', obligations: 'obligationId', series: 'seriesId', budgets: 'budgetId', movements: 'movementId' }[collection]!;
  if (!action) {
    if (request.method === 'GET' && collection !== 'categories' && collection !== 'budgets' && collection !== 'movements') {
      const view = collection === 'accounts' ? 'account' : collection === 'obligations' ? 'obligation' : 'series';
      return read({ view, id }, (body) => {
        const b = body as { account?: { version: number }; obligation?: { version: number }; series?: { version: number } };
        return (b.account ?? b.obligation ?? b.series)!.version;
      });
    }
    if (request.method === 'DELETE' && collection === 'budgets') {
      record(await readJson(), []);
      return run({ type: 'financeBudget.delete', budgetId: id, expectedVersion: version(request) });
    }
    method(context, 'PATCH');
    if (collection !== 'accounts' && collection !== 'categories' && collection !== 'obligations')
      throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Este recurso não aceita edição direta.');
    const body = (await readJson()) as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body) || 'type' in body || 'scope' in body || label in body)
      throw new DomainError('VALIDATION_ERROR', 'Envie somente os campos do recurso.');
    const type = { accounts: 'financeAccount.update', categories: 'financeCategory.update', obligations: 'financeObligation.update' }[collection];
    return run({ type, ...body, [label]: id, expectedVersion: version(request) });
  }
  method(context, 'POST');
  const allowed: Record<string, string[]> = {
    accounts: ['archive', 'restore'],
    categories: ['archive', 'restore'],
    obligations: ['cancel', 'settlements'],
    series: ['cancel-future'],
    movements: ['reverse'],
  };
  if (!allowed[collection]?.includes(action)) return null;
  const entity = { accounts: 'financeAccount', categories: 'financeCategory' }[collection as 'accounts' | 'categories'];
  if (action === 'archive' || action === 'restore') {
    record(await readJson(), []);
    return run({ type: `${entity}.${action}`, [label]: id, expectedVersion: version(request) });
  }
  if (action === 'cancel') {
    const body = record(await readJson(), ['reason']);
    return run({ type: 'financeObligation.cancel', obligationId: id, reason: body.reason, expectedVersion: version(request) });
  }
  if (action === 'settlements') {
    const body = record(await readJson(), ['accountId', 'date', 'amountCents']);
    return run({ type: 'financeSettlement.record', obligationId: id, ...body, expectedVersion: version(request) });
  }
  if (action === 'cancel-future') {
    const body = record(await readJson(), ['from']);
    return run({ type: 'financeSeries.cancelFuture', seriesId: id, from: body.from, expectedVersion: version(request) });
  }
  const body = record(await readJson(), ['date', 'reason']);
  return run({ type: 'financeMovement.reverse', movementId: id, ...body });
}
