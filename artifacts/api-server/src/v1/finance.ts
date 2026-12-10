// Item 4 — persistência, leituras e comandos do Financeiro. Contrato: design/v1/Demais ambientes.md
import { randomUUID } from 'node:crypto';
import type {
  CalendarItem,
  DomainEvent,
  FinanceAccount,
  FinanceBook,
  FinanceBudget,
  FinanceBudgetLine,
  FinanceCategory,
  FinanceCommand,
  FinanceCurrency,
  FinanceCurrencyTotals,
  FinanceObservedRate,
  FinanceClassificationSuggestion,
  FinanceMovement,
  FinanceMovementClassification,
  FinanceRule,
  FinanceObligation,
  FinanceOverview,
  FinanceSeries,
  FinanceSeriesPreviewItem,
  OperationSource,
  Scope,
} from '@imperador/contracts';
import {
  DomainError,
  budgetLines,
  defaultFinanceCategories,
  financeCurrencies,
  isLooseMovement,
  isUnclassified,
  openObligationCandidates,
  suggestClassifications,
  suggestObligations,
  financeReview,
  financeCashflow,
  nameKey,
  natureOf,
  obligationStatus,
  parseFinanceCommand,
  parseMatchWindow,
  reconcileState,
  record,
  seriesPreview,
  uniqueObligationSuggestion,
  sumCents,
} from '@imperador/domain';
import { effectiveToday } from './timezone';
import { iso, type Queryable } from './read-model';
import { civil } from './studies-storage';
import { executeFinanceIo, financeIoViews, readFinanceIo } from './finance-io';

type Row = Record<string, unknown>;
const n = (value: unknown) => {
  const result = Number(value ?? 0);
  if (!Number.isSafeInteger(result)) throw new DomainError('VALIDATION_ERROR', 'Valor financeiro acima do limite de precisão aceito.');
  return result;
};
const fail = (code: ConstructorParameters<typeof DomainError>[0], message: string): never => {
  throw new DomainError(code, message);
};
const conflict = (label: string) =>
  fail('VERSION_CONFLICT', `${label} mudou depois da leitura. Reabra para conferir a versão atual.`);
const notFound = (label: string) => fail('NOT_FOUND', `${label} não encontrado neste âmbito.`);

export async function financeToday(tx: Queryable, owner: string, now: Date) {
  return effectiveToday(tx, owner, now);
}

// ---------- Leitura ----------
const accountOf = (row: Row): FinanceAccount => ({
  id: row.id as string,
  scope: row.scope as Scope,
  name: row.name as string,
  institution: row.institution as string,
  nickname: row.nickname as string,
  kind: row.kind as FinanceAccount['kind'],
  currency: row.currency as FinanceCurrency,
  openingCents: n(row.opening_cents),
  openingDate: civil(row.opening_date)!,
  baseLocked: Boolean(row.base_locked),
  balanceCents: sumCents([n(row.opening_cents), n(row.net_cents)]),
  archivedAt: row.archived_at ? iso(row.archived_at as string | Date) : null,
  version: row.version as number,
});
const categoryOf = (row: Row): FinanceCategory => ({
  id: row.id as string,
  scope: row.scope as Scope,
  name: row.name as string,
  nature: row.nature as FinanceCategory['nature'],
  archivedAt: row.archived_at ? iso(row.archived_at as string | Date) : null,
  version: row.version as number,
});
const obligationOf = (row: Row, today: string): FinanceObligation => {
  const amountCents = n(row.amount_cents),
    settledCents = n(row.settled_cents);
  const base = {
    cancelledAt: row.cancelled_at ? iso(row.cancelled_at as string | Date) : null,
    remainingCents: amountCents - settledCents,
    settledCents,
    dueDate: civil(row.due_date)!,
  };
  return {
    id: row.id as string,
    scope: row.scope as Scope,
    direction: row.direction as FinanceObligation['direction'],
    description: row.description as string,
    amountCents,
    currency: row.currency as FinanceCurrency,
    competence: (row.competence as string | null) ?? null,
    categoryId: row.category_id as string,
    projectIds: ((row.project_ids as string[]) ?? []).slice().sort(),
    seriesId: (row.series_id as string | null) ?? null,
    position: (row.position as number | null) ?? null,
    count: (row.count as number | null) ?? null,
    status: obligationStatus(base, today),
    cancelReason: (row.cancel_reason as string | null) ?? null,
    version: row.version as number,
    ...base,
  };
};
const movementOf = (row: Row): FinanceMovement => ({
  id: row.id as string,
  scope: row.scope as Scope,
  kind: row.kind as FinanceMovement['kind'],
  accountId: (row.account_id as string | null) ?? null,
  flow: row.flow as FinanceMovement['flow'],
  amountCents: n(row.amount_cents),
  currency: row.currency as FinanceCurrency,
  date: civil(row.date)!,
  description: row.description as string,
  obligationId: (row.obligation_id as string | null) ?? null,
  transferId: (row.transfer_id as string | null) ?? null,
  reversesId: (row.reverses_id as string | null) ?? null,
  reversedById: (row.reversed_by_id as string | null) ?? null,
  reason: (row.reason as string | null) ?? null,
  classification: row.mm_present
    ? ({
        categoryId: (row.mm_category_id as string | null) ?? null,
        payee: (row.mm_payee as string) ?? '',
        tags: (row.mm_tags as string[]) ?? [],
        notes: (row.mm_notes as string) ?? '',
        treatment: row.mm_treatment as FinanceMovementClassification['treatment'],
        obligationId: (row.mm_obligation_id as string | null) ?? null,
        projectId: (row.mm_project_id as string | null) ?? null,
        splits: (row.mm_splits as FinanceMovementClassification['splits']) ?? [],
        version: row.mm_version as number,
      } satisfies FinanceMovementClassification)
    : null,
  createdAt: iso(row.created_at as string | Date),
});
const ruleOf = (row: Row): FinanceRule => ({
  id: row.id as string,
  scope: row.scope as Scope,
  matchType: row.match_type as FinanceRule['matchType'],
  pattern: row.pattern as string,
  categoryId: row.category_id as string,
  payee: row.payee as string,
  version: row.version as number,
});
const seriesOf = (row: Row): FinanceSeries => ({
  id: row.id as string,
  scope: row.scope as Scope,
  mode: row.mode as FinanceSeries['mode'],
  direction: row.direction as FinanceSeries['direction'],
  description: row.description as string,
  currency: row.currency as FinanceCurrency,
  monthlyCents: row.monthly_cents == null ? null : n(row.monthly_cents),
  totalCents: row.total_cents == null ? null : n(row.total_cents),
  count: row.count as number,
  firstDueDate: civil(row.first_due_date)!,
  categoryId: row.category_id as string,
  projectIds: ((row.project_ids as string[]) ?? []).slice().sort(),
  cancelledFrom: civil(row.cancelled_from) ?? null,
  version: row.version as number,
});
const budgetOf = (row: Row): FinanceBudget => ({
  id: row.id as string,
  scope: row.scope as Scope,
  categoryId: row.category_id as string,
  month: row.month as string,
  currency: row.currency as FinanceCurrency,
  amountCents: n(row.amount_cents),
  version: row.version as number,
});

/** Active = not a reversal and not reversed. Signed sum per account. */
const ACCOUNT_SQL = `SELECT a.*,
  coalesce((SELECT sum(CASE WHEN m.flow='in' THEN m.amount_cents ELSE -m.amount_cents END) FROM finance_movements m
    WHERE m.owner_id=a.owner_id AND m.scope=a.scope AND m.account_id=a.id AND m.kind<>'reversal'
      AND NOT EXISTS (SELECT 1 FROM finance_movements r WHERE r.reverses_id=m.id)),0)::bigint AS net_cents,
  EXISTS (SELECT 1 FROM finance_movements m WHERE m.owner_id=a.owner_id AND m.scope=a.scope AND m.account_id=a.id) AS base_locked
  FROM finance_accounts a WHERE a.owner_id=$1 AND a.scope=$2`;
const OBLIGATION_SQL = `SELECT o.*,
  coalesce((SELECT sum(m.amount_cents) FROM finance_movements m LEFT JOIN finance_movement_meta mm ON mm.movement_id=m.id
      WHERE ((m.obligation_id=o.id AND m.kind='settlement') OR (m.kind IN ('statement','direct') AND mm.obligation_id=o.id))
      AND NOT EXISTS (SELECT 1 FROM finance_movements r WHERE r.reverses_id=m.id)),0)::bigint AS settled_cents
  FROM finance_obligations o WHERE o.owner_id=$1 AND o.scope=$2`;
const MOVEMENT_SQL = `SELECT m.*, (SELECT r.id FROM finance_movements r WHERE r.reverses_id=m.id) AS reversed_by_id,
  (mm.movement_id IS NOT NULL) AS mm_present, mm.category_id AS mm_category_id, mm.payee AS mm_payee, mm.tags AS mm_tags, mm.notes AS mm_notes,
  mm.treatment AS mm_treatment, mm.obligation_id AS mm_obligation_id, mm.project_id AS mm_project_id, mm.splits AS mm_splits, mm.version AS mm_version
  FROM finance_movements m LEFT JOIN finance_movement_meta mm ON mm.movement_id=m.id WHERE m.owner_id=$1 AND m.scope=$2`;

async function accounts(tx: Queryable, owner: string, scope: Scope, extra = '', params: unknown[] = []) {
  return (await tx.query<Row>(`${ACCOUNT_SQL} ${extra} ORDER BY a.archived_at NULLS FIRST, a.name_key`, [owner, scope, ...params])).rows.map(accountOf);
}
async function categories(tx: Queryable, owner: string, scope: Scope) {
  return (await tx.query<Row>('SELECT * FROM finance_categories WHERE owner_id=$1 AND scope=$2 ORDER BY nature, name_key', [owner, scope])).rows.map(categoryOf);
}
export async function obligations(tx: Queryable, owner: string, scope: Scope, today: string, extra = '', params: unknown[] = []) {
  return (
    await tx.query<Row>(`${OBLIGATION_SQL} ${extra} ORDER BY o.due_date, o.position NULLS FIRST, o.id`, [owner, scope, ...params])
  ).rows.map((row) => obligationOf(row, today));
}
async function movements(tx: Queryable, owner: string, scope: Scope, extra = '', params: unknown[] = []) {
  return (await tx.query<Row>(`${MOVEMENT_SQL} ${extra} ORDER BY m.date DESC, m.created_at DESC, m.id`, [owner, scope, ...params])).rows.map(movementOf);
}
export { accounts as listFinanceAccounts, obligations as listFinanceObligations, movements as listFinanceMovements };
async function financeRules(tx: Queryable, owner: string, scope: Scope) {
  return (await tx.query<Row>('SELECT * FROM finance_rules WHERE owner_id=$1 AND scope=$2 ORDER BY pattern_key, match_type', [owner, scope])).rows.map(ruleOf);
}
async function budgetsFor(tx: Queryable, owner: string, scope: Scope, month: string, currency: FinanceCurrency) {
  return (
    await tx.query<Row>('SELECT * FROM finance_budgets WHERE owner_id=$1 AND scope=$2 AND month=$3 AND currency=$4', [owner, scope, month, currency])
  ).rows.map(budgetOf);
}

async function report(tx: Queryable, owner: string, scope: Scope, month: string, currency: FinanceCurrency, today: string) {
  const [cats, budgets, obs, moves] = await Promise.all([
    categories(tx, owner, scope),
    budgetsFor(tx, owner, scope, month, currency),
    obligations(tx, owner, scope, today, `AND (to_char(o.due_date,'YYYY-MM')=$3 OR o.id IN (SELECT obligation_id FROM finance_movements WHERE owner_id=$1 AND scope=$2 AND to_char(date,'YYYY-MM')=$3)
      OR o.id IN (SELECT mm.obligation_id FROM finance_movement_meta mm JOIN finance_movements mv ON mv.id=mm.movement_id WHERE mm.owner_id=$1 AND mm.scope=$2 AND mm.obligation_id IS NOT NULL AND to_char(mv.date,'YYYY-MM')=$3))`, [month]),
    movements(tx, owner, scope, `AND to_char(m.date,'YYYY-MM')=$3`, [month]),
  ]);
  return budgetLines({ month, currency, categories: cats, budgets, obligations: obs, movements: moves });
}

/** Read-only views; parsed here so the HTTP layer and the store share one validator. */
export async function readFinance(tx: Queryable, owner: string, scope: Scope, input: unknown, now: Date): Promise<unknown> {
  // F3: importação (prévia) e cenários têm validadores próprios em finance-io.
  if (input && typeof input === 'object' && !Array.isArray(input) && financeIoViews.has((input as { view?: string }).view ?? ''))
    return readFinanceIo(tx, owner, scope, input as Record<string, unknown>, await financeToday(tx, owner, now));
  const q = record(input, ['view'], ['month', 'currency', 'id', 'accountId', 'direction', 'status', 'projectId', 'matchWindowDays']);
  const today = await financeToday(tx, owner, now);
  const month = q.month === undefined ? today.slice(0, 7) : checkMonth(q.month);
  const currency = q.currency === undefined ? null : checkCurrency(q.currency);
  switch (q.view) {
    case 'cashflow': {
      if (!currency) return fail('VALIDATION_ERROR', 'Informe a moeda do fluxo de caixa.');
      const accountId = q.accountId === undefined ? null : checkId(q.accountId);
      const accs = await accounts(tx, owner, scope);
      if (accountId && !accs.some((a) => a.id === accountId && a.currency === currency)) return notFound('Conta nesta moeda');
      const [moves, obs] = await Promise.all([
        movements(tx, owner, scope, 'AND m.currency=$3', [currency]),
        obligations(tx, owner, scope, today, `AND o.currency=$3 AND to_char(o.due_date,'YYYY-MM')=$4`, [currency, month]),
      ]);
      return financeCashflow({ scope, month, currency, today, accountId, accounts: accs, movements: moves, obligations: obs });
    }
    case 'book':
      return { scope, accounts: await accounts(tx, owner, scope), categories: await categories(tx, owner, scope) } satisfies FinanceBook;
    case 'overview':
      return overview(tx, owner, scope, month, today);
    case 'obligations': {
      const list = await obligations(tx, owner, scope, today, `AND to_char(o.due_date,'YYYY-MM')=$3`, [month]);
      return list.filter(
        (o) =>
          (!currency || o.currency === currency) &&
          (q.direction === undefined || o.direction === q.direction) &&
          (q.status === undefined || o.status === q.status) &&
          (q.projectId === undefined || o.projectIds.includes(String(q.projectId))),
      );
    }
    case 'obligation': {
      const id = checkId(q.id);
      const o = (await obligations(tx, owner, scope, today, 'AND o.id=$3', [id]))[0] ?? notFound('Título');
      return { obligation: o, movements: await movements(tx, owner, scope, `AND (m.obligation_id=$3 OR mm.obligation_id=$3 OR m.reverses_id IN
        (SELECT original.id FROM finance_movements original LEFT JOIN finance_movement_meta original_meta ON original_meta.movement_id=original.id
         WHERE original.owner_id=$1 AND original.scope=$2 AND (original.obligation_id=$3 OR original_meta.obligation_id=$3)))`, [id]) };
    }
    case 'account': {
      const id = checkId(q.id);
      const account = (await accounts(tx, owner, scope, 'AND a.id=$3', [id]))[0] ?? notFound('Conta');
      return { account, movements: await movements(tx, owner, scope, 'AND m.account_id=$3', [id]) };
    }
    case 'series': {
      if (q.id === undefined)
        return (await tx.query<Row>('SELECT * FROM finance_series WHERE owner_id=$1 AND scope=$2 ORDER BY created_at DESC LIMIT 500', [owner, scope])).rows.map(seriesOf);
      const id = checkId(q.id);
      const row = (await tx.query<Row>('SELECT * FROM finance_series WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, id])).rows[0] ?? notFound('Série');
      return { series: seriesOf(row), obligations: await obligations(tx, owner, scope, today, 'AND o.series_id=$3', [id]) };
    }
    case 'unclassified': {
      const [list, rules, cats] = await Promise.all([
        movements(tx, owner, scope, "AND m.kind IN ('statement','direct')"),
        financeRules(tx, owner, scope),
        categories(tx, owner, scope),
      ]);
      const uncategorized = list.filter(isUnclassified);
      // FIN-01/02: movimento sem conta também aparece em Classificar, mesmo com categoria, até receber conta.
      const pending = list.filter((m) => isUnclassified(m) || (!m.accountId && !m.reversedById && m.kind !== 'reversal'));
      const open = await obligations(tx, owner, scope, today, 'AND o.cancelled_at IS NULL');
      return { movements: pending, suggestions: suggestClassifications(uncategorized, rules, cats) satisfies FinanceClassificationSuggestion[], rules, obligationMatches: suggestObligations(uncategorized, open), openObligations: open.filter((o) => o.remainingCents > 0) };
    }
    case 'rules':
      return financeRules(tx, owner, scope);
    case 'reconciliation': {
      const windowDays = q.matchWindowDays === undefined ? 7 : parseMatchWindow(q.matchWindowDays);
      const [list, open] = await Promise.all([
        movements(tx, owner, scope, "AND m.kind IN ('statement','direct')"),
        obligations(tx, owner, scope, today, 'AND o.cancelled_at IS NULL'),
      ]);
      const items = list
        .filter((m) => m.kind !== 'reversal' && !m.reversedById)
        .map((m) => {
          const suggestion = uniqueObligationSuggestion(m, open, windowDays);
          return {
            movementId: m.id,
            date: m.date,
            description: m.description,
            amountCents: m.amountCents,
            currency: m.currency,
            flow: m.flow,
            state: reconcileState(m, open, windowDays),
            obligationId: m.classification?.obligationId ?? suggestion.obligationId,
            candidates: openObligationCandidates(m, open, windowDays).length,
          };
        });
      return { items, openObligations: open.filter((o) => o.remainingCents > 0) };
    }
    case 'budgets':
      return report(tx, owner, scope, month, currency ?? 'EUR', today);
    default:
      return fail('VALIDATION_ERROR', 'Consulta financeira desconhecida.');
  }
}
/** Latest effective rate per currency pair, from real cross-currency transfers (no external source, nothing invented). */
async function observedRates(tx: Queryable, owner: string, scope: Scope): Promise<FinanceObservedRate[]> {
  if (!(await tx.query<Row>("SELECT to_regclass('finance_transfer_details') AS t")).rows[0]?.t) return [];
  const rows = (
    await tx.query<Row>(
      `SELECT DISTINCT ON (from_currency,to_currency) from_currency,to_currency,rate_micros,date,transfer_id FROM finance_transfer_details d
       WHERE owner_id=$1 AND scope=$2 AND NOT EXISTS (SELECT 1 FROM finance_movements m JOIN finance_movements r ON r.reverses_id=m.id WHERE m.owner_id=d.owner_id AND m.scope=d.scope AND m.transfer_id=d.transfer_id) ORDER BY from_currency,to_currency,date DESC,created_at DESC`,
      [owner, scope],
    )
  ).rows;
  return rows.map((r) => ({ fromCurrency: r.from_currency as FinanceCurrency, toCurrency: r.to_currency as FinanceCurrency, rateMicros: Number(r.rate_micros), date: civil(r.date)!, transferId: r.transfer_id as string }));
}
async function overview(tx: Queryable, owner: string, scope: Scope, month: string, today: string): Promise<FinanceOverview> {
  const accs = await accounts(tx, owner, scope);
  const monthObs = await obligations(tx, owner, scope, today, `AND o.cancelled_at IS NULL AND (to_char(o.due_date,'YYYY-MM')=$3 OR o.due_date<$4::date)`, [month, today]);
  const moves = await movements(tx, owner, scope, `AND to_char(m.date,'YYYY-MM')=$3`, [month]);
  const used = new Set<FinanceCurrency>([
    ...accs.filter((a) => !a.archivedAt).map((a) => a.currency),
    ...monthObs.map((o) => o.currency),
    // FIN-01/02: movimento sem conta numa moeda sem conta própria também precisa de total.
    ...moves.filter((m) => !m.accountId).map((m) => m.currency),
    // FIN-01/02: movimento sem conta (account_id null) conta no realizado mesmo sem conta na mesma moeda.
    ...moves.map((m) => m.currency),
  ]);
  const totals: FinanceCurrencyTotals[] = financeCurrencies.filter((c) => used.has(c)).map((currency) => {
    const inMonth = monthObs.filter((o) => o.currency === currency && o.dueDate.startsWith(month) && o.remainingCents > 0);
    const active = moves.filter((m) => m.currency === currency && (m.kind === 'settlement' || isLooseMovement(m)) && !m.reversedById && m.classification?.treatment !== 'transfer');
    return {
      currency,
      balanceCents: sumCents(accs.filter((a) => a.currency === currency && !a.archivedAt).map((a) => a.balanceCents)),
      payableCents: sumCents(inMonth.filter((o) => o.direction === 'pay').map((o) => o.remainingCents)),
      receivableCents: sumCents(inMonth.filter((o) => o.direction === 'receive').map((o) => o.remainingCents)),
      realizedInCents: sumCents(active.filter((m) => m.flow === 'in').map((m) => m.amountCents)),
      realizedOutCents: sumCents(active.filter((m) => m.flow === 'out').map((m) => m.amountCents)),
      overdueCount: monthObs.filter((o) => o.currency === currency && o.status === 'overdue').length,
      unclassifiedCount: moves.filter((m) => m.currency === currency && isUnclassified(m)).length,
      unassignedCount: moves.filter((m) => m.currency === currency && !m.accountId && !m.reversedById && m.kind !== 'reversal').length,
    };
  });
  const lines: (FinanceBudgetLine & { currency: FinanceCurrency })[] = [];
  for (const t of totals)
    for (const line of await report(tx, owner, scope, month, t.currency, today)) lines.push({ ...line, currency: t.currency });
  return {
    scope,
    month,
    today,
    totals,
    rates: await observedRates(tx, owner, scope),
    upcoming: monthObs.filter((o) => o.remainingCents > 0).slice(0, 12),
    review: financeReview({ today, month, accounts: accs, obligations: monthObs, lines }),
  };
}
export function previewFinanceSeries(input: unknown): FinanceSeriesPreviewItem[] {
  const raw = record(input, ['mode', 'monthlyCents', 'totalCents', 'count', 'firstDueDate']);
  // Reuse the command validator with neutral placeholders so the rules stay in one place.
  const parsed = parseFinanceCommand({
    type: 'financeSeries.create',
    scope: 'pessoal',
    direction: 'pay',
    description: 'Prévia',
    currency: 'EUR',
    categoryId: '00000000-0000-4000-8000-000000000000',
    projectIds: [],
    ...raw,
  });
  if (!parsed || parsed.type !== 'financeSeries.create') return fail('VALIDATION_ERROR', 'Prévia inválida.');
  return seriesPreview(parsed);
}
/** Active obligations by due date, for the unified calendar (same ID, no copies). */
export async function financeCalendarItems(tx: Queryable, owner: string, scope: Scope, from: string, to: string, today: string): Promise<CalendarItem[]> {
  const list = await obligations(tx, owner, scope, today, 'AND o.cancelled_at IS NULL AND o.due_date BETWEEN $3::date AND $4::date', [from, to]);
  return list.map((o) => ({
    sourceType: 'finance_obligation',
    sourceId: o.id,
    occurrenceKey: o.dueDate,
    kind: 'finance_due',
    date: o.dueDate,
    time: null,
    minutes: null,
    title: o.description,
    dueKind: null,
    done: o.remainingCents === 0,
    projected: false,
    linkedTaskId: null,
  }));
}
function checkMonth(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) fail('VALIDATION_ERROR', 'Mês: use AAAA-MM.');
  return value as string;
}
function checkCurrency(value: unknown): FinanceCurrency {
  return financeCurrencies.includes(value as FinanceCurrency) ? (value as FinanceCurrency) : fail('VALIDATION_ERROR', 'Escolha EUR, BRL ou USD.');
}
function checkId(value: unknown) {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) fail('VALIDATION_ERROR', 'Identificador inválido.');
  return (value as string).toLowerCase();
}

// ---------- Escrita ----------
type Result = { entityId: string; projectId: string | null; eventType: DomainEvent['type']; before: unknown; after: unknown };
async function rowFor(tx: Queryable, table: string, owner: string, scope: Scope, id: string, label: string) {
  return (await tx.query<Row>(`SELECT * FROM ${table} WHERE owner_id=$1 AND scope=$2 AND id=$3 FOR UPDATE`, [owner, scope, id])).rows[0] ?? notFound(label);
}
async function assertProjects(tx: Queryable, owner: string, scope: Scope, ids: string[]) {
  if (!ids.length) return;
  const found = await tx.query<{ id: string }>('SELECT id FROM projects WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[]) AND deleted_at IS NULL', [owner, scope, ids]);
  if (found.rows.length !== ids.length) fail('VALIDATION_ERROR', 'Vincule apenas projetos existentes deste âmbito.');
}
async function assertCategory(tx: Queryable, owner: string, scope: Scope, id: string, nature: 'expense' | 'income') {
  const row = (await tx.query<Row>('SELECT nature, archived_at FROM finance_categories WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, id])).rows[0];
  if (!row) notFound('Categoria');
  if (row.nature !== nature) fail('VALIDATION_ERROR', nature === 'expense' ? 'Escolha uma categoria de despesa.' : 'Escolha uma categoria de receita.');
  if (row.archived_at) fail('INVALID_STATE', 'Esta categoria está arquivada.');
}
async function lockedAccount(tx: Queryable, owner: string, scope: Scope, id: string) {
  await rowFor(tx, 'finance_accounts', owner, scope, id, 'Conta');
  return (await accounts(tx, owner, scope, 'AND a.id=$3', [id]))[0];
}
async function lockedObligation(tx: Queryable, owner: string, scope: Scope, id: string, today: string) {
  await rowFor(tx, 'finance_obligations', owner, scope, id, 'Título');
  return (await obligations(tx, owner, scope, today, 'AND o.id=$3', [id]))[0];
}
/** Loose (statement/direct) active movement, locked; classification only ever touches metadata. */
async function lockedLoose(tx: Queryable, owner: string, scope: Scope, id: string): Promise<FinanceMovement> {
  await rowFor(tx, 'finance_movements', owner, scope, id, 'Movimento');
  const m = (await movements(tx, owner, scope, 'AND m.id=$3', [id]))[0];
  if (!isLooseMovement(m)) fail('INVALID_STATE', 'Só movimentos diretos ou importados do extrato podem ser classificados.');
  if (m.reversedById) fail('INVALID_STATE', 'Movimento estornado não é classificado.');
  return m;
}
const uniqueViolation = (error: unknown) => (error as { code?: string })?.code === '23505';

export async function executeFinance(
  tx: Queryable,
  owner: string,
  command: FinanceCommand,
  now: string,
  source: OperationSource,
  operationId: string,
): Promise<Result> {
  const scope = command.scope;
  const today = await financeToday(tx, owner, new Date(now));
  const project = (ids: string[]) => ids[0] ?? null;
  try {
    switch (command.type) {
      case 'financeAccount.create': {
        const id = randomUUID();
        if (command.openingDate > today) fail('VALIDATION_ERROR', 'A data do saldo inicial não pode estar no futuro.');
        await tx.query(
          `INSERT INTO finance_accounts(id,owner_id,scope,name,name_key,institution,nickname,kind,currency,opening_cents,opening_date,source,created_at,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13)`,
          [id, owner, scope, command.name, nameKey(command.name), command.institution, command.nickname, command.kind, command.currency, command.openingCents, command.openingDate, source, now],
        );
        return { entityId: id, projectId: null, eventType: 'financeAccount.created', before: null, after: await lockedAccount(tx, owner, scope, id) };
      }
      case 'financeAccount.update': {
        const before = await lockedAccount(tx, owner, scope, command.accountId);
        if (before.version !== command.expectedVersion) conflict('A conta');
        if (command.openingDate > today) fail('VALIDATION_ERROR', 'A data do saldo inicial não pode estar no futuro.');
        if (before.baseLocked && (before.currency !== command.currency || before.openingCents !== command.openingCents || before.openingDate !== command.openingDate))
          fail('INVALID_STATE', 'Moeda, saldo inicial e data ficam fixos depois do primeiro movimento.');
        await tx.query(
          `UPDATE finance_accounts SET name=$4,name_key=$5,institution=$6,nickname=$7,kind=$8,currency=$9,opening_cents=$10,opening_date=$11,version=version+1,source=$12,updated_at=$13
           WHERE owner_id=$1 AND scope=$2 AND id=$3`,
          [owner, scope, command.accountId, command.name, nameKey(command.name), command.institution, command.nickname, command.kind, command.currency, command.openingCents, command.openingDate, source, now],
        );
        return { entityId: command.accountId, projectId: null, eventType: 'financeAccount.updated', before, after: await lockedAccount(tx, owner, scope, command.accountId) };
      }
      case 'financeAccount.archive':
      case 'financeAccount.restore': {
        const before = await lockedAccount(tx, owner, scope, command.accountId);
        if (before.version !== command.expectedVersion) conflict('A conta');
        const archive = command.type === 'financeAccount.archive';
        if (archive === Boolean(before.archivedAt)) fail('INVALID_STATE', archive ? 'A conta já está arquivada.' : 'A conta não está arquivada.');
        await tx.query('UPDATE finance_accounts SET archived_at=$4,version=version+1,source=$5,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.accountId, archive ? now : null, source, now]);
        return { entityId: command.accountId, projectId: null, eventType: archive ? 'financeAccount.archived' : 'financeAccount.restored', before, after: await lockedAccount(tx, owner, scope, command.accountId) };
      }
      case 'financeCategory.create': {
        const id = randomUUID();
        await tx.query(
          'INSERT INTO finance_categories(id,owner_id,scope,name,name_key,nature,source,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)',
          [id, owner, scope, command.name, nameKey(command.name), command.nature, source, now],
        );
        const after = categoryOf(await rowFor(tx, 'finance_categories', owner, scope, id, 'Categoria'));
        return { entityId: id, projectId: null, eventType: 'financeCategory.created', before: null, after };
      }
      case 'financeCategory.update':
      case 'financeCategory.archive':
      case 'financeCategory.restore': {
        const before = categoryOf(await rowFor(tx, 'finance_categories', owner, scope, command.categoryId, 'Categoria'));
        if (before.version !== command.expectedVersion) conflict('A categoria');
        if (command.type === 'financeCategory.update')
          await tx.query('UPDATE finance_categories SET name=$4,name_key=$5,version=version+1,source=$6,updated_at=$7 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.categoryId, command.name, nameKey(command.name), source, now]);
        else {
          const archive = command.type === 'financeCategory.archive';
          if (archive === Boolean(before.archivedAt)) fail('INVALID_STATE', archive ? 'A categoria já está arquivada.' : 'A categoria não está arquivada.');
          await tx.query('UPDATE finance_categories SET archived_at=$4,version=version+1,source=$5,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.categoryId, archive ? now : null, source, now]);
        }
        const after = categoryOf(await rowFor(tx, 'finance_categories', owner, scope, command.categoryId, 'Categoria'));
        const eventType = command.type === 'financeCategory.update' ? 'financeCategory.updated' : command.type === 'financeCategory.archive' ? 'financeCategory.archived' : 'financeCategory.restored';
        return { entityId: command.categoryId, projectId: null, eventType, before, after };
      }
      case 'financeObligation.create': {
        await assertCategory(tx, owner, scope, command.categoryId, natureOf(command.direction));
        await assertProjects(tx, owner, scope, command.projectIds);
        const id = randomUUID();
        await tx.query(
          `INSERT INTO finance_obligations(id,owner_id,scope,direction,description,amount_cents,currency,due_date,competence,category_id,project_ids,source,created_at,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13)`,
          [id, owner, scope, command.direction, command.description, command.amountCents, command.currency, command.dueDate, command.competence, command.categoryId, command.projectIds, source, now],
        );
        return { entityId: id, projectId: project(command.projectIds), eventType: 'financeObligation.created', before: null, after: await lockedObligation(tx, owner, scope, id, today) };
      }
      case 'financeObligation.update': {
        const before = await lockedObligation(tx, owner, scope, command.obligationId, today);
        if (before.version !== command.expectedVersion) conflict('O título');
        if (before.cancelledAt) fail('INVALID_STATE', 'Título cancelado não pode ser editado.');
        if (before.seriesId && command.amountCents !== before.amountCents) fail('INVALID_STATE', 'O valor de uma ocorrência de série fica preservado.');
        if (command.amountCents < before.settledCents) fail('INVALID_STATE', 'O total não pode ficar abaixo do que já foi baixado.');
        await assertCategory(tx, owner, scope, command.categoryId, natureOf(before.direction));
        await assertProjects(tx, owner, scope, command.projectIds);
        await tx.query(
          `UPDATE finance_obligations SET description=$4,amount_cents=$5,due_date=$6,competence=$7,category_id=$8,project_ids=$9,version=version+1,source=$10,updated_at=$11
           WHERE owner_id=$1 AND scope=$2 AND id=$3`,
          [owner, scope, command.obligationId, command.description, command.amountCents, command.dueDate, command.competence, command.categoryId, command.projectIds, source, now],
        );
        return { entityId: command.obligationId, projectId: project(command.projectIds), eventType: 'financeObligation.updated', before, after: await lockedObligation(tx, owner, scope, command.obligationId, today) };
      }
      case 'financeObligation.cancel': {
        const before = await lockedObligation(tx, owner, scope, command.obligationId, today);
        if (before.version !== command.expectedVersion) conflict('O título');
        if (before.cancelledAt) fail('INVALID_STATE', 'O título já está cancelado.');
        if (before.settledCents > 0) fail('INVALID_STATE', 'Estorne as baixas ativas antes de cancelar o título.');
        await tx.query('UPDATE finance_obligations SET cancelled_at=$4,cancel_reason=$5,version=version+1,source=$6,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.obligationId, now, command.reason, source]);
        return { entityId: command.obligationId, projectId: project(before.projectIds), eventType: 'financeObligation.cancelled', before, after: await lockedObligation(tx, owner, scope, command.obligationId, today) };
      }
      case 'financeSeries.create': {
        await assertCategory(tx, owner, scope, command.categoryId, natureOf(command.direction));
        await assertProjects(tx, owner, scope, command.projectIds);
        const id = randomUUID();
        await tx.query(
          `INSERT INTO finance_series(id,owner_id,scope,mode,direction,description,currency,monthly_cents,total_cents,count,first_due_date,category_id,project_ids,source,created_at,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15)`,
          [id, owner, scope, command.mode, command.direction, command.description, command.currency, command.monthlyCents, command.totalCents, command.count, command.firstDueDate, command.categoryId, command.projectIds, source, now],
        );
        const items = seriesPreview(command);
        for (const item of items)
          await tx.query(
            `INSERT INTO finance_obligations(id,owner_id,scope,direction,description,amount_cents,currency,due_date,competence,category_id,project_ids,series_id,position,count,source,created_at,updated_at)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,NULL,$9,$10,$11,$12,$13,$14,$15,$15)`,
            [randomUUID(), owner, scope, command.direction, command.description, item.amountCents, command.currency, item.dueDate, command.categoryId, command.projectIds, id, item.position, command.count, source, now],
          );
        const after = seriesOf(await rowFor(tx, 'finance_series', owner, scope, id, 'Série'));
        return { entityId: id, projectId: project(command.projectIds), eventType: 'financeSeries.created', before: null, after: { series: after, occurrences: items } };
      }
      case 'financeSeries.cancelFuture': {
        const before = seriesOf(await rowFor(tx, 'finance_series', owner, scope, command.seriesId, 'Série'));
        if (before.version !== command.expectedVersion) conflict('A série');
        if (command.from < today) fail('VALIDATION_ERROR', 'Cancele a partir de hoje ou de uma data futura.');
        if (before.cancelledFrom && command.from > before.cancelledFrom) fail('INVALID_STATE', 'O corte só pode recuar; ocorrências já canceladas não voltam.');
        const affected = await obligations(tx, owner, scope, today, 'AND o.series_id=$3 AND o.due_date>=$4::date AND o.cancelled_at IS NULL', [command.seriesId, command.from]);
        const cancel = affected.filter((o) => o.settledCents === 0).map((o) => o.id);
        if (cancel.length)
          await tx.query(
            "UPDATE finance_obligations SET cancelled_at=$4,cancel_reason='Série cancelada a partir do corte.',version=version+1,source=$5,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])",
            [owner, scope, cancel, now, source],
          );
        await tx.query('UPDATE finance_series SET cancelled_from=$4,version=version+1,source=$5,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.seriesId, command.from, source, now]);
        const after = seriesOf(await rowFor(tx, 'finance_series', owner, scope, command.seriesId, 'Série'));
        return {
          entityId: command.seriesId,
          projectId: project(before.projectIds),
          eventType: 'financeSeries.future_cancelled',
          before,
          after: { series: after, cancelled: cancel, preserved: affected.filter((o) => o.settledCents > 0).map((o) => o.id) },
        };
      }
      case 'financeSeries.adjustFuture': {
        const before = seriesOf(await rowFor(tx, 'finance_series', owner, scope, command.seriesId, 'Série'));
        if (before.version !== command.expectedVersion) conflict('A série');
        if (command.from < today) fail('VALIDATION_ERROR', 'Ajuste a partir de hoje ou de uma data futura.');
        if (command.amountCents !== null && before.mode !== 'monthly') fail('INVALID_STATE', 'Só a série mensal aceita novo valor; o total de parcelas fica preservado.');
        await assertCategory(tx, owner, scope, command.categoryId, natureOf(before.direction));
        const affected = await obligations(tx, owner, scope, today, 'AND o.series_id=$3 AND o.due_date>=$4::date AND o.cancelled_at IS NULL', [command.seriesId, command.from]);
        // Baixadas ficam intactas: movimentos já contabilizados não são reescritos.
        const adjust = affected.filter((o) => o.settledCents === 0).map((o) => o.id);
        if (!adjust.length) fail('INVALID_STATE', 'Não há ocorrências futuras sem baixa para ajustar a partir desta data.');
        await tx.query(
          `UPDATE finance_obligations SET description=$4,category_id=$5,amount_cents=COALESCE($6,amount_cents),version=version+1,source=$7,updated_at=$8
           WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])`,
          [owner, scope, adjust, command.description, command.categoryId, command.amountCents, source, now],
        );
        await tx.query('UPDATE finance_series SET monthly_cents=COALESCE($4,monthly_cents),description=$5,category_id=$6,version=version+1,source=$7,updated_at=$8 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.seriesId, command.amountCents, command.description, command.categoryId, source, now]);
        const after = seriesOf(await rowFor(tx, 'finance_series', owner, scope, command.seriesId, 'Série'));
        return {
          entityId: command.seriesId,
          projectId: project(before.projectIds),
          eventType: 'financeSeries.future_adjusted',
          before,
          after: { series: after, adjusted: adjust, preserved: affected.filter((o) => o.settledCents > 0).map((o) => o.id) },
        };
      }
      case 'financeSettlement.record': {
        const before = await lockedObligation(tx, owner, scope, command.obligationId, today);
        if (before.version !== command.expectedVersion) conflict('O título');
        if (before.cancelledAt) fail('INVALID_STATE', 'Título cancelado não recebe baixa.');
        if (before.remainingCents === 0) fail('INVALID_STATE', 'Este título já está liquidado.');
        if (command.amountCents > before.remainingCents) fail('INVALID_STATE', 'A baixa não pode passar do restante do título.');
        const account = await lockedAccount(tx, owner, scope, command.accountId);
        if (account.archivedAt) fail('INVALID_STATE', 'Esta conta está arquivada.');
        if (account.currency !== before.currency) fail('VALIDATION_ERROR', 'Conta e título precisam ter a mesma moeda.');
        if (command.date > today) fail('VALIDATION_ERROR', 'A data efetiva não pode estar no futuro.');
        if (command.date < account.openingDate) fail('VALIDATION_ERROR', 'A data efetiva é anterior ao saldo inicial da conta.');
        const id = randomUUID();
        await tx.query(
          `INSERT INTO finance_movements(id,owner_id,scope,kind,account_id,flow,amount_cents,currency,date,description,obligation_id,operation_id,source,created_at)
           VALUES($1,$2,$3,'settlement',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [id, owner, scope, command.accountId, before.direction === 'pay' ? 'out' : 'in', command.amountCents, before.currency, command.date, before.description, before.id, operationId, source, now],
        );
        await tx.query('UPDATE finance_obligations SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, before.id, now]);
        return { entityId: id, projectId: project(before.projectIds), eventType: 'financeSettlement.recorded', before, after: await lockedObligation(tx, owner, scope, before.id, today) };
      }
      case 'financeTransfer.record': {
        const from = await lockedAccount(tx, owner, scope, command.fromAccountId);
        const to = await lockedAccount(tx, owner, scope, command.toAccountId);
        if (from.archivedAt || to.archivedAt) fail('INVALID_STATE', 'Contas arquivadas não recebem transferências.');
        const cross = from.currency !== to.currency;
        const feeCents = command.feeCents ?? 0;
        if (cross && !command.destinationCents) fail('VALIDATION_ERROR', 'Contas em moedas diferentes: informe o valor que chega ao destino.');
        if (!cross && command.destinationCents != null && command.destinationCents !== command.amountCents) fail('VALIDATION_ERROR', 'Contas na mesma moeda: o valor no destino é o mesmo da origem.');
        const destinationCents = cross ? command.destinationCents! : command.amountCents;
        const rateMicros = cross ? Number((BigInt(destinationCents) * 1_000_000n + BigInt(command.amountCents) / 2n) / BigInt(command.amountCents)) : 0;
        if (cross && (!Number.isSafeInteger(rateMicros) || rateMicros < 1)) fail('VALIDATION_ERROR', 'A taxa efetiva ficou fora do intervalo de precisão aceito; confira os valores.');
        if (command.date > today) fail('VALIDATION_ERROR', 'A data efetiva não pode estar no futuro.');
        if (command.date < from.openingDate || command.date < to.openingDate) fail('VALIDATION_ERROR', 'A data é anterior ao saldo inicial de uma das contas.');
        const transferId = randomUUID();
        const feeId = feeCents > 0 ? randomUUID() : null;
        const legs: readonly (readonly [string, string, 'in' | 'out', number, FinanceCurrency, string])[] = [
          [randomUUID(), from.id, 'out', command.amountCents, from.currency, command.description],
          [randomUUID(), to.id, 'in', destinationCents, to.currency, command.description],
          ...(feeId ? ([[feeId, from.id, 'out', feeCents, from.currency, command.description ? `Tarifa · ${command.description}`.slice(0, 140) : 'Tarifa da transferência']] as const) : []),
        ];
        for (const [id, account, flow, amount, legCurrency, description] of legs)
          await tx.query(
            `INSERT INTO finance_movements(id,owner_id,scope,kind,account_id,flow,amount_cents,currency,date,description,transfer_id,operation_id,source,created_at)
             VALUES($1,$2,$3,$14,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [id, owner, scope, account, flow, amount, legCurrency, command.date, description, transferId, operationId, source, now, id === feeId ? 'direct' : 'transfer'],
          );
        if (cross)
          await tx.query(
            `INSERT INTO finance_transfer_details(owner_id,scope,transfer_id,from_currency,to_currency,from_cents,to_cents,rate_micros,fee_cents,fee_movement_id,date,created_at)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
            [owner, scope, transferId, from.currency, to.currency, command.amountCents, destinationCents, rateMicros, feeCents, feeId, command.date, now],
          );
        return { entityId: transferId, projectId: null, eventType: 'financeTransfer.recorded', before: null, after: { transferId, legs: legs.map(([id, accountId, flow]) => ({ id, accountId, flow })), amountCents: command.amountCents, currency: from.currency, ...(cross ? { destinationCents, toCurrency: to.currency, rateMicros } : {}), ...(feeCents ? { feeCents } : {}) } };
      }
      case 'financeMovement.reverse': {
        const target = (await movements(tx, owner, scope, 'AND m.id=$3', [command.movementId]))[0] ?? notFound('Movimento');
        await tx.query('SELECT id FROM finance_movements WHERE owner_id=$1 AND scope=$2 AND (id=$3 OR transfer_id=$4) FOR UPDATE', [owner, scope, target.id, target.transferId]);
        if (target.kind === 'reversal') fail('INVALID_STATE', 'Um estorno não é estornado; registre um novo movimento.');
        const group = target.transferId ? await movements(tx, owner, scope, "AND m.transfer_id=$3 AND m.kind IN ('transfer','direct')", [target.transferId]) : [target];
        if (group.some((m) => m.reversedById)) fail('INVALID_STATE', 'Este movimento já foi estornado.');
        if (command.date > today) fail('VALIDATION_ERROR', 'A data do estorno não pode estar no futuro.');
        if (group.some((m) => command.date < m.date)) fail('VALIDATION_ERROR', 'O estorno não pode ser anterior ao movimento original.');
        const created: string[] = [];
        for (const m of group) {
          const id = randomUUID();
          created.push(id);
          await tx.query(
            `INSERT INTO finance_movements(id,owner_id,scope,kind,account_id,flow,amount_cents,currency,date,description,obligation_id,transfer_id,reverses_id,reason,operation_id,source,created_at)
             VALUES($1,$2,$3,'reversal',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
            [id, owner, scope, m.accountId, m.flow === 'in' ? 'out' : 'in', m.amountCents, m.currency, command.date, m.description, m.obligationId, m.transferId, m.id, command.reason, operationId, source, now],
          );
        }
        const projects: string[] = [];
        const linkedObligations = [...new Set(group.flatMap((m) => {
          const id = m.obligationId ?? m.classification?.obligationId;
          return id ? [id] : [];
        }))];
        for (const linkedObligation of linkedObligations) {
          const o = await lockedObligation(tx, owner, scope, linkedObligation, today);
          projects.push(...o.projectIds);
          await tx.query('UPDATE finance_obligations SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, o.id, now]);
        }
        return { entityId: created[0], projectId: project([...new Set(projects)]), eventType: 'financeMovement.reversed', before: group, after: { reversals: created, reason: command.reason, date: command.date } };
      }
      case 'financeBudget.save': {
        const cat = (await tx.query<Row>('SELECT archived_at FROM finance_categories WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.categoryId])).rows[0];
        if (!cat) notFound('Categoria');
        const existing = (
          await tx.query<Row>('SELECT * FROM finance_budgets WHERE owner_id=$1 AND scope=$2 AND category_id=$3 AND month=$4 AND currency=$5 FOR UPDATE', [owner, scope, command.categoryId, command.month, command.currency])
        ).rows[0];
        const before = existing ? budgetOf(existing) : null;
        if ((before?.version ?? 0) !== command.expectedVersion) conflict('O orçamento');
        const id = before?.id ?? randomUUID();
        if (before)
          await tx.query('UPDATE finance_budgets SET amount_cents=$4,version=version+1,source=$5,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, id, command.amountCents, source, now]);
        else
          await tx.query(
            'INSERT INTO finance_budgets(id,owner_id,scope,category_id,month,currency,amount_cents,source,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)',
            [id, owner, scope, command.categoryId, command.month, command.currency, command.amountCents, source, now],
          );
        const after = budgetOf(await rowFor(tx, 'finance_budgets', owner, scope, id, 'Orçamento'));
        return { entityId: id, projectId: null, eventType: 'financeBudget.saved', before, after };
      }
      case 'financeEntry.record': {
        // FIN-01/02: gasto direto sem conta não trava conta nem entra em saldo; a moeda vem do comando.
        const account = command.accountId ? await lockedAccount(tx, owner, scope, command.accountId) : null;
        if (account) {
          if (account.archivedAt) fail('INVALID_STATE', 'Esta conta está arquivada.');
          if (command.date < account.openingDate) fail('VALIDATION_ERROR', 'A data efetiva é anterior ao saldo inicial da conta.');
          if (command.currency && command.currency !== account.currency)
            fail('VALIDATION_ERROR', 'A moeda informada não combina com a conta.');
        }
        if (command.date > today) fail('VALIDATION_ERROR', 'A data efetiva não pode estar no futuro.');
        const currency = account ? account.currency : command.currency!;
        if (command.categoryId) await assertCategory(tx, owner, scope, command.categoryId, command.flow === 'out' ? 'expense' : 'income');
        const id = randomUUID();
        await tx.query(
          `INSERT INTO finance_movements(id,owner_id,scope,kind,account_id,flow,amount_cents,currency,date,description,operation_id,source,created_at)
           VALUES($1,$2,$3,'direct',$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [id, owner, scope, command.accountId, command.flow, command.amountCents, currency, command.date, command.description, operationId, source, now],
        );
        await tx.query(
          `INSERT INTO finance_movement_meta(movement_id,owner_id,scope,category_id,payee,tags,notes,source,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
          [id, owner, scope, command.categoryId, command.payee, command.tags, command.notes, source, now],
        );
        return { entityId: id, projectId: null, eventType: 'financeEntry.recorded', before: null, after: (await movements(tx, owner, scope, 'AND m.id=$3', [id]))[0] };
      }
      case 'financeMovement.classify': {
        const target = await lockedLoose(tx, owner, scope, command.movementId);
        const before = target.classification;
        if ((before?.version ?? 0) !== command.expectedVersion) conflict('A classificação');
        const wanted = (target.flow === 'out') === (command.treatment !== 'refund') ? 'expense' : 'income';
        if (command.categoryId) await assertCategory(tx, owner, scope, command.categoryId, wanted);
        if (command.splits.length) {
          if (command.splits.reduce((sum, p) => sum + p.amountCents, 0) !== target.amountCents) fail('VALIDATION_ERROR', 'A divisão precisa somar exatamente o valor do movimento.');
          for (const part of command.splits) await assertCategory(tx, owner, scope, part.categoryId, wanted);
        }
        await assertProjects(tx, owner, scope, command.projectId ? [command.projectId] : []);
        // FIN-01/02: atribuir conta a um movimento sem conta só preenche o vínculo (valor, data, moeda e sentido não mudam).
        let assignedAccount: string | null = null;
        if (command.accountId && command.accountId !== target.accountId) {
          if (target.accountId) fail('INVALID_STATE', 'Este movimento já pertence a uma conta; para corrigir, estorne e lance de novo.');
          if (target.kind !== 'direct') fail('INVALID_STATE', 'Só um lançamento direto sem conta recebe conta depois.');
          const account = await lockedAccount(tx, owner, scope, command.accountId);
          if (account.archivedAt) fail('INVALID_STATE', 'Esta conta está arquivada.');
          if (account.currency !== target.currency) fail('VALIDATION_ERROR', 'A moeda da conta precisa ser a do lançamento.');
          if (target.date < account.openingDate) fail('VALIDATION_ERROR', 'A data efetiva é anterior ao saldo inicial da conta.');
          await tx.query('UPDATE finance_movements SET account_id=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3 AND account_id IS NULL', [owner, scope, target.id, command.accountId]);
          assignedAccount = command.accountId;
        }
        let projectId: string | null = command.projectId;
        if (command.obligationId) {
          const o = await lockedObligation(tx, owner, scope, command.obligationId, today);
          if (o.cancelledAt) fail('INVALID_STATE', 'Título cancelado não recebe pagamento.');
          if (o.direction !== (target.flow === 'out' ? 'pay' : 'receive')) fail('VALIDATION_ERROR', 'O sentido do movimento não combina com o título.');
          if (o.currency !== target.currency) fail('VALIDATION_ERROR', 'Movimento e título precisam ter a mesma moeda.');
          const own = before?.obligationId === o.id ? target.amountCents : 0;
          if (target.amountCents > o.remainingCents + own) fail('INVALID_STATE', 'O movimento passa do restante do título.');
          // FIN-07 — associação manual fora da sugestão única exige justificativa (observações); reafirmar o mesmo vínculo não exige.
          const suggestion = uniqueObligationSuggestion(target, await obligations(tx, owner, scope, today, 'AND o.cancelled_at IS NULL'), 7);
          if (command.obligationId !== suggestion.obligationId && command.obligationId !== before?.obligationId && !command.notes.trim())
            fail('VALIDATION_ERROR', 'Associação manual fora da sugestão exige uma justificativa em Observações.');
          projectId ??= project(o.projectIds);
        }
        await tx.query(
          `INSERT INTO finance_movement_meta(movement_id,owner_id,scope,category_id,payee,tags,notes,treatment,obligation_id,project_id,splits,source,created_at,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$13)
           ON CONFLICT (movement_id) DO UPDATE SET category_id=$4,payee=$5,tags=$6,notes=$7,treatment=$8,obligation_id=$9,project_id=$10,splits=$11::jsonb,version=finance_movement_meta.version+1,source=$12,updated_at=$13`,
          [target.id, owner, scope, command.categoryId, command.payee, command.tags, command.notes, command.treatment, command.obligationId, command.projectId, JSON.stringify(command.splits), source, now],
        );
        if (command.obligationId) await tx.query('UPDATE finance_obligations SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.obligationId, now]);
        if (before?.obligationId && before.obligationId !== command.obligationId)
          await tx.query('UPDATE finance_obligations SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, before.obligationId, now]);
        const classified = (await movements(tx, owner, scope, 'AND m.id=$3', [target.id]))[0].classification;
        return {
          entityId: target.id,
          projectId,
          eventType: 'financeMovement.classified',
          before: assignedAccount ? { ...(before ?? {}), accountId: null } : before,
          after: assignedAccount ? { ...(classified ?? {}), accountId: assignedAccount } : classified,
        };
      }
      case 'financeMovement.classifyBatch': {
        const cat = (await tx.query<Row>('SELECT nature, archived_at FROM finance_categories WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.categoryId])).rows[0] ?? notFound('Categoria');
        if (cat.archived_at) fail('INVALID_STATE', 'Esta categoria está arquivada.');
        const done: string[] = [];
        for (const movementId of command.movementIds) {
          const m = await lockedLoose(tx, owner, scope, movementId);
          const c = m.classification;
          if (c?.obligationId || c?.treatment === 'transfer') fail('INVALID_STATE', 'Há movimento ligado a título ou marcado como transferência; reclassifique-o individualmente.');
          const wanted = (m.flow === 'out') === (c?.treatment !== 'refund') ? 'expense' : 'income';
          if (cat.nature !== wanted) fail('VALIDATION_ERROR', 'A categoria não combina com o sentido de um dos movimentos (despesa × receita).');
          await tx.query(
            `INSERT INTO finance_movement_meta(movement_id,owner_id,scope,category_id,source,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$6)
             ON CONFLICT (movement_id) DO UPDATE SET category_id=$4,splits='[]'::jsonb,version=finance_movement_meta.version+1,source=$5,updated_at=$6`,
            [m.id, owner, scope, command.categoryId, source, now],
          );
          done.push(m.id);
        }
        return { entityId: command.categoryId, projectId: null, eventType: 'financeMovement.classifiedBatch', before: null, after: { categoryId: command.categoryId, movementIds: done } };
      }
      case 'financeRule.save': {
        const cat = (await tx.query<Row>('SELECT archived_at FROM finance_categories WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.categoryId])).rows[0] ?? notFound('Categoria');
        if (cat.archived_at) fail('INVALID_STATE', 'Esta categoria está arquivada.');
        const existing = command.ruleId ? ruleOf(await rowFor(tx, 'finance_rules', owner, scope, command.ruleId, 'Regra')) : null;
        if ((existing?.version ?? 0) !== command.expectedVersion) conflict('A regra');
        const id = existing?.id ?? randomUUID();
        if (existing)
          await tx.query('UPDATE finance_rules SET match_type=$4,pattern=$5,pattern_key=$6,category_id=$7,payee=$8,version=version+1,source=$9,updated_at=$10 WHERE owner_id=$1 AND scope=$2 AND id=$3',
            [owner, scope, id, command.matchType, command.pattern, nameKey(command.pattern), command.categoryId, command.payee, source, now]);
        else
          await tx.query('INSERT INTO finance_rules(id,owner_id,scope,match_type,pattern,pattern_key,category_id,payee,source,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)',
            [id, owner, scope, command.matchType, command.pattern, nameKey(command.pattern), command.categoryId, command.payee, source, now]);
        return { entityId: id, projectId: null, eventType: 'financeRule.saved', before: existing, after: ruleOf(await rowFor(tx, 'finance_rules', owner, scope, id, 'Regra')) };
      }
      case 'financeRule.delete': {
        const before = ruleOf(await rowFor(tx, 'finance_rules', owner, scope, command.ruleId, 'Regra'));
        if (before.version !== command.expectedVersion) conflict('A regra');
        await tx.query('DELETE FROM finance_rules WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.ruleId]);
        return { entityId: command.ruleId, projectId: null, eventType: 'financeRule.deleted', before, after: null };
      }
      case 'financeCategory.seed': {
        const existing = new Set((await categories(tx, owner, scope)).map((c) => `${c.nature}:${nameKey(c.name)}`));
        const created: string[] = [];
        for (const item of defaultFinanceCategories) {
          if (existing.has(`${item.nature}:${nameKey(item.name)}`)) continue;
          const id = randomUUID();
          await tx.query('INSERT INTO finance_categories(id,owner_id,scope,name,name_key,nature,source,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)', [id, owner, scope, item.name, nameKey(item.name), item.nature, source, now]);
          created.push(id);
        }
        return { entityId: created[0] ?? randomUUID(), projectId: null, eventType: 'financeCategory.seeded', before: null, after: { created } };
      }
      case 'financeImport.confirm':
      case 'financeImport.undo':
      case 'financeScenario.create':
      case 'financeScenario.delete':
        return await executeFinanceIo(tx, owner, command, now, today, source, operationId);
      case 'financeBudget.delete': {
        const before = budgetOf(await rowFor(tx, 'finance_budgets', owner, scope, command.budgetId, 'Orçamento'));
        if (before.version !== command.expectedVersion) conflict('O orçamento');
        await tx.query('DELETE FROM finance_budgets WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.budgetId]);
        return { entityId: command.budgetId, projectId: null, eventType: 'financeBudget.deleted', before, after: null };
      }
    }
  } catch (error) {
    if (uniqueViolation(error))
      fail('DEPENDENCY_CONFLICT', 'Já existe um registro equivalente neste âmbito (mesmo nome, natureza ou combinação).');
    throw error;
  }
}
