// Item 4 — regras puras do Financeiro. Contrato: design/v1/Demais ambientes.md
import type {
  Cents,
  FinanceAccount,
  FinanceAccountKind,
  FinanceBudget,
  FinanceBudgetLine,
  FinanceCategory,
  FinanceClassificationInput,
  FinanceClassificationSuggestion,
  FinanceCommand,
  FinanceCurrency,
  FinanceDirection,
  FinanceMovement,
  FinanceNature,
  FinanceObligation,
  FinanceObligationStatus,
  FinanceReconcileState,
  FinanceImportObligationCandidate,
  FinanceReviewItem,
  FinanceRule,
  FinanceRuleMatch,
  FinanceSeriesMode,
  FinanceSeriesPreviewItem,
  Scope,
} from '@imperador/contracts';
import { DomainError } from './index';
import { parseCivilDate } from './task-planning';
import { checkCsvText, parseImportDecisions, parseImportMapping, parseMatchWindow, parseScenarioDefinition } from './finance-io';

export * from './finance-io';

export const financeCurrencies: readonly FinanceCurrency[] = ['EUR', 'BRL', 'USD'];
const accountKinds: readonly FinanceAccountKind[] = ['checking', 'savings', 'payment', 'cash'];
/** About 10 billion in major units: keeps every sum far below Number.MAX_SAFE_INTEGER. */
export const MAX_CENTS = 999_999_999_999;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function invalid(message: string): never {
  throw new DomainError('VALIDATION_ERROR', message);
}

// ---------- Dinheiro ----------
/** Validates integer cents. `allowZero` for budgets/opening balances; `signed` for opening balances. */
export function cents(value: unknown, label: string, options: { zero?: boolean; signed?: boolean } = {}): Cents {
  if (!Number.isSafeInteger(value)) invalid(`${label}: informe um valor em centavos inteiros.`);
  const n = value as number;
  if (Math.abs(n) > MAX_CENTS) invalid(`${label}: valor acima do limite aceito.`);
  if (n < 0 && !options.signed) invalid(`${label}: o valor não pode ser negativo.`);
  if (n === 0 && !options.zero) invalid(`${label}: informe um valor maior que zero.`);
  return n;
}
/** "1.234,56", "1234.56", "-10,5" → centavos, by string parsing (never floating point). */
export function parseMoneyText(raw: string, options: { signed?: boolean } = {}): Cents {
  const value = raw.trim().replace(/\s/g, '');
  const match = /^(-?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(value) ??
    /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) invalid('Valor: use números com até duas casas decimais, por exemplo 1.234,56.');
  const [, sign, whole, fraction = ''] = match;
  if (sign && !options.signed) invalid('Valor: o valor não pode ser negativo.');
  const digits = whole.replace(/[.,]/g, '') + fraction.padEnd(2, '0');
  const result = Number(digits.replace(/^0+(?=\d)/, ''));
  if (!Number.isSafeInteger(result) || result > MAX_CENTS) invalid('Valor acima do limite aceito.');
  return sign ? -result : result;
}
export function formatCents(value: Cents, currency: FinanceCurrency): string {
  const negative = value < 0;
  const abs = Math.abs(value);
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const symbol = currency === 'EUR' ? '€' : currency === 'BRL' ? 'R$' : 'US$';
  return `${negative ? '−' : ''}${symbol} ${whole},${String(abs % 100).padStart(2, '0')}`;
}
export function sumCents(values: readonly Cents[]): Cents {
  let total = 0;
  for (const v of values) {
    total += v;
    if (!Number.isSafeInteger(total)) invalid('Soma acima do limite aceito.');
  }
  return total;
}

// ---------- Datas e séries ----------
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
/** Keeps the original anchor day: 31/01 → 28/02 (or 29) → 31/03. */
export function monthlyDate(first: string, offset: number): string {
  const [y, m, d] = first.split('-').map(Number);
  const index = y * 12 + (m - 1) + offset;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const day = Math.min(d, daysInMonth(year, month));
  if (year < 1 || year > 9999) invalid('A série ultrapassa o calendário aceito.');
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
/** Integer division with the residue on the last installment; each has at least one cent. */
export function splitInstallments(total: Cents, count: number): Cents[] {
  if (total < count) invalid('Cada parcela precisa de pelo menos um centavo.');
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? total - base * (count - 1) : base));
}
export function seriesPreview(input: {
  mode: FinanceSeriesMode;
  monthlyCents: Cents | null;
  totalCents: Cents | null;
  count: number;
  firstDueDate: string;
}): FinanceSeriesPreviewItem[] {
  const amounts =
    input.mode === 'monthly'
      ? Array.from({ length: input.count }, () => input.monthlyCents as Cents)
      : splitInstallments(input.totalCents as Cents, input.count);
  return amounts.map((amountCents, i) => ({
    position: i + 1,
    dueDate: monthlyDate(input.firstDueDate, i),
    amountCents,
  }));
}

// ---------- Estado derivado ----------
export function obligationStatus(
  o: Pick<FinanceObligation, 'cancelledAt' | 'remainingCents' | 'settledCents' | 'dueDate'>,
  today: string,
): FinanceObligationStatus {
  if (o.cancelledAt) return 'cancelled';
  if (o.remainingCents === 0) return 'settled';
  if (o.dueDate < today) return 'overdue';
  return o.settledCents > 0 ? 'partial' : 'open';
}
/** A movement counts while it is not a reversal and has not been reversed. */
export const activeMovement = (m: Pick<FinanceMovement, 'kind' | 'reversedById'>) =>
  m.kind !== 'reversal' && !m.reversedById;
export const natureOf = (direction: FinanceDirection): FinanceNature =>
  direction === 'pay' ? 'expense' : 'income';
export const nameKey = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('pt-BR');

/** Real-money movement without an obligation of its own: imported statement line or direct entry. */
export const isLooseMovement = (m: Pick<FinanceMovement, 'kind'>) => m.kind === 'statement' || m.kind === 'direct';
/** Active loose movement still waiting for a category (transfers and obligation links are already classified). */
export const isUnclassified = (m: FinanceMovement) => {
  if (!isLooseMovement(m) || !activeMovement(m)) return false;
  const c = m.classification;
  return !(c && (c.treatment === 'transfer' || c.obligationId || c.categoryId || c.splits.length));
};
/** FIN-03: one canonical definition of "realized": settlements plus classified loose movements, counted once each. */
export function realizedByCategory(input: {
  month: string;
  currency: FinanceCurrency;
  categories: readonly FinanceCategory[];
  obligations: readonly FinanceObligation[];
  movements: readonly FinanceMovement[];
}): Map<string, Cents> {
  const byId = new Map(input.obligations.map((o) => [o.id, o]));
  const natureById = new Map(input.categories.map((c) => [c.id, c.nature]));
  const realized = new Map<string, Cents>();
  const add = (categoryId: string, amount: Cents) => realized.set(categoryId, (realized.get(categoryId) ?? 0) + amount);
  for (const m of input.movements) {
    if (!activeMovement(m) || m.currency !== input.currency || !m.date.startsWith(input.month)) continue;
    if (m.kind === 'settlement') {
      const o = m.obligationId ? byId.get(m.obligationId) : undefined;
      if (o) add(o.categoryId, m.amountCents);
      continue;
    }
    if (!isLooseMovement(m) || !m.classification || m.classification.treatment === 'transfer') continue;
    const c = m.classification;
    if (c.obligationId) {
      const o = byId.get(c.obligationId);
      if (o) add(o.categoryId, m.amountCents);
      continue;
    }
    const parts = c.splits.length ? c.splits : c.categoryId ? [{ categoryId: c.categoryId, amountCents: m.amountCents }] : [];
    for (const part of parts) {
      const nature = natureById.get(part.categoryId);
      if (!nature) continue;
      const same = (nature === 'expense') === (m.flow === 'out');
      add(part.categoryId, same ? part.amountCents : -part.amountCents);
    }
  }
  return realized;
}
/** Budget report: realized = canonical realized (FIN-03); committed = remaining of active obligations due in the month. */
export function budgetLines(input: {
  month: string;
  currency: FinanceCurrency;
  categories: readonly FinanceCategory[];
  budgets: readonly FinanceBudget[];
  obligations: readonly FinanceObligation[];
  movements: readonly FinanceMovement[];
}): FinanceBudgetLine[] {
  const realized = realizedByCategory(input);
  const committed = new Map<string, Cents>();
  for (const o of input.obligations) {
    if (o.cancelledAt || o.currency !== input.currency || !o.dueDate.startsWith(input.month)) continue;
    committed.set(o.categoryId, (committed.get(o.categoryId) ?? 0) + o.remainingCents);
  }
  return input.categories
    .filter((c) => !c.archivedAt || realized.has(c.id) || committed.has(c.id))
    .map((c) => {
      const budget =
        input.budgets.find((b) => b.categoryId === c.id && b.month === input.month && b.currency === input.currency) ??
        null;
      const r = realized.get(c.id) ?? 0;
      const k = committed.get(c.id) ?? 0;
      return {
        categoryId: c.id,
        categoryName: c.name,
        nature: c.nature,
        budget,
        realizedCents: r,
        committedCents: k,
        projectedCents: r + k,
        marginCents: budget ? budget.amountCents - (r + k) : null,
        availableCents: budget ? Math.max(0, budget.amountCents - (r + k)) : null,
        excessCents: budget ? Math.max(0, r + k - budget.amountCents) : 0,
      };
    })
    .sort((a, b) => a.nature.localeCompare(b.nature) || a.categoryName.localeCompare(b.categoryName, 'pt-BR'));
}
/** Deterministic review, without AI: it only points to records and never writes. */
export function financeReview(input: {
  today: string;
  month: string;
  accounts: readonly FinanceAccount[];
  obligations: readonly FinanceObligation[];
  lines: readonly (FinanceBudgetLine & { currency: FinanceCurrency })[];
}): FinanceReviewItem[] {
  const items: FinanceReviewItem[] = [];
  const currencies = new Set(input.accounts.filter((a) => !a.archivedAt).map((a) => a.currency));
  for (const o of input.obligations) {
    if (o.cancelledAt || o.remainingCents === 0) continue;
    if (o.dueDate < input.today)
      items.push({ kind: 'overdue', refId: o.id, title: o.description, currency: o.currency, amountCents: o.remainingCents });
    if (!currencies.has(o.currency) && o.dueDate.startsWith(input.month))
      items.push({ kind: 'no_compatible_account', refId: o.id, title: o.description, currency: o.currency, amountCents: o.remainingCents });
  }
  for (const line of input.lines) {
    if (line.projectedCents > 0 && !line.budget)
      items.push({ kind: 'no_budget', refId: line.categoryId, title: line.categoryName, currency: line.currency, amountCents: null });
    if (line.nature === 'expense' && line.budget && line.marginCents !== null && line.marginCents < 0)
      items.push({ kind: 'over_limit', refId: line.categoryId, title: line.categoryName, currency: line.currency, amountCents: -line.marginCents });
  }
  return items;
}

/** FIN-02: categorias iniciais opcionais (o usuário escolhe criar; nada é criado sozinho). */
export const defaultFinanceCategories: readonly { name: string; nature: FinanceNature }[] = [
  { name: 'Moradia', nature: 'expense' },
  { name: 'Alimentação', nature: 'expense' },
  { name: 'Transporte', nature: 'expense' },
  { name: 'Saúde', nature: 'expense' },
  { name: 'Lazer', nature: 'expense' },
  { name: 'Educação', nature: 'expense' },
  { name: 'Assinaturas', nature: 'expense' },
  { name: 'Impostos e taxas', nature: 'expense' },
  { name: 'Salário', nature: 'income' },
  { name: 'Outras receitas', nature: 'income' },
];
const ruleHits = (rule: Pick<FinanceRule, 'matchType' | 'pattern'>, text: string) => {
  const key = nameKey(rule.pattern);
  return rule.matchType === 'equals' ? text === key : rule.matchType === 'starts' ? text.startsWith(key) : text.includes(key);
};
const dayNumber = (d: string) => Math.floor(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
/**
 * FIN-05/07: possíveis títulos abertos para movimentos sem classificação. Nunca vincula: só informa.
 * Candidato = mesma moeda e sentido, valor exato do restante ou parcial, vencimento dentro da janela.
 * `obligationId` só vem preenchido quando há UM candidato; com vários o resultado é "ambíguo" (valor igual não basta).
 */
export function suggestObligations(
  movements: readonly FinanceMovement[],
  obligations: readonly FinanceObligation[],
  windowDays = 7,
): { movementId: string; obligationId: string | null; candidates: number }[] {
  const out: { movementId: string; obligationId: string | null; candidates: number }[] = [];
  for (const m of movements) {
    if (!isUnclassified(m)) continue;
    const found = obligations.filter(
      (o) =>
        !o.cancelledAt &&
        o.remainingCents > 0 &&
        o.currency === m.currency &&
        o.direction === (m.flow === 'out' ? 'pay' : 'receive') &&
        m.amountCents <= o.remainingCents &&
        Math.abs(dayNumber(o.dueDate) - dayNumber(m.date)) <= windowDays &&
        (m.amountCents === o.remainingCents || m.amountCents === o.amountCents),
    );
    if (found.length) out.push({ movementId: m.id, obligationId: found.length === 1 ? found[0].id : null, candidates: found.length });
  }
  return out;
}
/** FIN-05/07 — títulos abertos que um movimento solto pode liquidar (mesma moeda, sentido e valor dentro do restante, na janela). */
export function openObligationCandidates(
  m: Pick<FinanceMovement, 'flow' | 'amountCents' | 'currency' | 'date'>,
  obligations: readonly FinanceObligation[],
  windowDays = 7,
): FinanceObligation[] {
  return obligations.filter(
    (o) =>
      !o.cancelledAt &&
      o.remainingCents > 0 &&
      o.currency === m.currency &&
      o.direction === (m.flow === 'out' ? 'pay' : 'receive') &&
      m.amountCents <= o.remainingCents &&
      Math.abs(dayNumber(o.dueDate) - dayNumber(m.date)) <= windowDays,
  );
}
/** FIN-05 — sugestão única (nunca automática): exige valor igual ao restante ou ao total; vários candidatos = ambíguo. */
export function uniqueObligationSuggestion(
  m: Pick<FinanceMovement, 'flow' | 'amountCents' | 'currency' | 'date'>,
  obligations: readonly FinanceObligation[],
  windowDays = 7,
): { obligationId: string | null; candidates: number } {
  const found = openObligationCandidates(m, obligations, windowDays).filter(
    (o) => m.amountCents === o.remainingCents || m.amountCents === o.amountCents,
  );
  return { obligationId: found.length === 1 ? found[0].id : null, candidates: found.length };
}
/** FIN-07 — estado de conciliação de um movimento solto frente aos títulos abertos; puramente derivado, nada é gravado. */
export function reconcileState(
  m: Pick<FinanceMovement, 'kind' | 'flow' | 'amountCents' | 'currency' | 'date' | 'classification'>,
  obligations: readonly FinanceObligation[],
  windowDays = 7,
): FinanceReconcileState {
  if (m.classification?.obligationId) return 'reconciled';
  const compatible = openObligationCandidates(m, obligations, windowDays);
  if (!compatible.length) {
    const sameCurrencyDirection = obligations.some(
      (o) => !o.cancelledAt && o.remainingCents > 0 && o.currency === m.currency && o.direction === (m.flow === 'out' ? 'pay' : 'receive'),
    );
    return sameCurrencyDirection ? 'divergent' : 'unclassified';
  }
  return 'pending';
}
/** FIN-05 — candidatos a título aberto para a prévia de importação (informação, nunca associação automática). */
export function importObligationCandidates(
  m: { flow: 'in' | 'out'; amountCents: Cents; currency: FinanceCurrency; date: string },
  obligations: readonly FinanceObligation[],
  windowDays = 3,
): FinanceImportObligationCandidate[] {
  return openObligationCandidates(m, obligations, windowDays).map((o) => ({
    obligationId: o.id,
    description: o.description,
    dueDate: o.dueDate,
    totalCents: o.amountCents,
    remainingCents: o.remainingCents,
  }));
}
/** FIN-04: sugestão (nunca classificação confirmada). Regra mais específica vence; categoria precisa combinar com o sentido. */
export function suggestClassifications(
  movements: readonly FinanceMovement[],
  rules: readonly Pick<FinanceRule, 'id' | 'matchType' | 'pattern' | 'categoryId' | 'payee'>[],
  categories: readonly FinanceCategory[],
): FinanceClassificationSuggestion[] {
  const nature = new Map(categories.filter((c) => !c.archivedAt).map((c) => [c.id, c.nature]));
  const rank = { equals: 0, starts: 1, contains: 2 } as const;
  const ordered = [...rules].sort((a, b) => rank[a.matchType] - rank[b.matchType] || b.pattern.length - a.pattern.length || a.id.localeCompare(b.id));
  const out: FinanceClassificationSuggestion[] = [];
  for (const m of movements) {
    if (!isUnclassified(m)) continue;
    const text = nameKey(`${m.description} ${m.classification?.payee ?? ''}`);
    const wanted = m.flow === 'out' ? 'expense' : 'income';
    const rule = ordered.find((r) => nature.get(r.categoryId) === wanted && ruleHits(r, text));
    if (rule) out.push({ movementId: m.id, ruleId: rule.id, categoryId: rule.categoryId, payee: rule.payee });
  }
  return out;
}

// ---------- Comandos ----------
const financeTypes = new Set([
  'financeAccount.create',
  'financeAccount.update',
  'financeAccount.archive',
  'financeAccount.restore',
  'financeCategory.create',
  'financeCategory.update',
  'financeCategory.archive',
  'financeCategory.restore',
  'financeObligation.create',
  'financeObligation.update',
  'financeObligation.cancel',
  'financeSeries.create',
  'financeSeries.cancelFuture',
  'financeSeries.adjustFuture',
  'financeSettlement.record',
  'financeTransfer.record',
  'financeMovement.reverse',
  'financeBudget.save',
  'financeBudget.delete',
  'financeImport.confirm',
  'financeScenario.create',
  'financeScenario.delete',
  'financeImport.undo',
  'financeEntry.record',
  'financeMovement.classify',
  'financeMovement.classifyBatch',
  'financeRule.save',
  'financeRule.delete',
  'financeCategory.seed',
]);
export const isFinance = (command: { type: string }): command is FinanceCommand => financeTypes.has(command.type);

function exact(raw: Record<string, unknown>, keys: string[]) {
  const extra = Object.keys(raw).find((key) => !keys.includes(key));
  if (extra) invalid(`Campo não reconhecido: ${extra}.`);
  const missing = keys.find((key) => !(key in raw));
  if (missing) invalid(`Campo obrigatório ausente: ${missing}.`);
}
const id = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !uuid.test(value)) invalid(`${label} inválido.`);
  return (value as string).toLowerCase();
};
const version = (value: unknown, min = 1) => {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > 2_147_483_646)
    invalid('Versão esperada inválida.');
  return value as number;
};
const scopeOf = (value: unknown): Scope =>
  value === 'pessoal' || value === 'profissional' ? value : invalid('Escolha o âmbito pessoal ou profissional.');
function str(value: unknown, label: string, max: number, required = true): string {
  if (typeof value !== 'string') invalid(`${label} deve ser um texto.`);
  const v = (value as string).trim();
  if (/[\u0000-\u001f\u007f]/.test(v) || (required && !v) || Array.from(v).length > max)
    invalid(`${label}: ${required ? 'preencha até' : 'use até'} ${max} caracteres.`);
  return v;
}
const date = (value: unknown, label: string) => parseCivilDate(value ?? null) ?? invalid(`Informe ${label}.`);
const currency = (value: unknown): FinanceCurrency =>
  financeCurrencies.includes(value as FinanceCurrency) ? (value as FinanceCurrency) : invalid('Escolha EUR, BRL ou USD.');
const direction = (value: unknown): FinanceDirection =>
  value === 'pay' || value === 'receive' ? value : invalid('Escolha pagar ou receber.');
function month(value: unknown, label = 'Mês'): string {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) || value.startsWith('0000'))
    invalid(`${label}: use o formato AAAA-MM.`);
  return value as string;
}
function projectIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 20) invalid('Vincule até 20 projetos.');
  const ids = (value as unknown[]).map((v) => id(v, 'Projeto'));
  if (new Set(ids).size !== ids.length) invalid('Cada projeto aparece uma única vez.');
  return [...ids].sort();
}
function tagList(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 10) invalid('Use até 10 etiquetas.');
  const tags = (value as unknown[]).map((v) => str(v, 'Etiqueta', 30));
  const keys = tags.map(nameKey);
  if (new Set(keys).size !== keys.length) invalid('Cada etiqueta aparece uma única vez.');
  return tags;
}
const classificationKeys = ['categoryId', 'payee', 'tags', 'notes', 'treatment', 'obligationId', 'projectId', 'splits'];
function classificationInput(raw: Record<string, unknown>): FinanceClassificationInput {
  const treatment = raw.treatment === 'normal' || raw.treatment === 'transfer' || raw.treatment === 'refund' ? raw.treatment : invalid('Escolha o tratamento do movimento.');
  if (!Array.isArray(raw.splits) || raw.splits.length > 12) invalid('Divida em até 12 categorias.');
  const splits = (raw.splits as unknown[]).map((entry) => {
    const part = entry as Record<string, unknown>;
    if (!part || typeof part !== 'object' || Array.isArray(part)) invalid('Divisão inválida.');
    exact(part, ['categoryId', 'amountCents']);
    return { categoryId: id(part.categoryId, 'Categoria'), amountCents: cents(part.amountCents, 'Valor da divisão') };
  });
  if (splits.length === 1) invalid('Uma divisão precisa de pelo menos duas partes; use a categoria simples.');
  if (new Set(splits.map((p) => p.categoryId)).size !== splits.length) invalid('Cada categoria aparece uma vez na divisão.');
  const categoryId = raw.categoryId === null ? null : id(raw.categoryId, 'Categoria');
  const obligationId = raw.obligationId === null ? null : id(raw.obligationId, 'Título');
  const projectId = raw.projectId === null ? null : id(raw.projectId, 'Projeto');
  if (treatment === 'transfer' && (categoryId || splits.length || obligationId)) invalid('Transferência entre contas próprias não recebe categoria nem título.');
  if (splits.length && (categoryId || obligationId)) invalid('Use divisão ou categoria única, não ambas, e sem título.');
  if (obligationId && categoryId) invalid('Movimento ligado a título usa a categoria do título.');
  return { categoryId, payee: str(raw.payee, 'Favorecido', 80, false), tags: tagList(raw.tags), notes: str(raw.notes, 'Observações', 300, false), treatment, obligationId, projectId, splits };
}
function accountInput(raw: Record<string, unknown>) {
  const kind = accountKinds.includes(raw.kind as FinanceAccountKind)
    ? (raw.kind as FinanceAccountKind)
    : invalid('Escolha o tipo da conta.');
  const institution = str(raw.institution, 'Instituição', 60, kind !== 'cash');
  return {
    name: str(raw.name, 'Nome da conta', 60),
    institution,
    nickname: str(raw.nickname, 'Apelido', 40, false),
    kind,
    currency: currency(raw.currency),
    openingCents: cents(raw.openingCents, 'Saldo inicial', { zero: true, signed: true }),
    openingDate: date(raw.openingDate, 'a data do saldo inicial'),
  };
}
function obligationInput(raw: Record<string, unknown>) {
  return {
    description: str(raw.description, 'Descrição', 140),
    amountCents: cents(raw.amountCents, 'Valor'),
    dueDate: date(raw.dueDate, 'o vencimento'),
    competence: raw.competence === null || raw.competence === '' ? null : month(raw.competence, 'Competência'),
    categoryId: id(raw.categoryId, 'Categoria'),
    projectIds: projectIds(raw.projectIds),
  };
}
const accountKeys = ['name', 'institution', 'nickname', 'kind', 'currency', 'openingCents', 'openingDate'];
const obligationKeys = ['description', 'amountCents', 'dueDate', 'competence', 'categoryId', 'projectIds'];

export function parseFinanceCommand(value: unknown): FinanceCommand | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.type !== 'string' || !financeTypes.has(raw.type)) return null;
  const scope = scopeOf(raw.scope);
  const t = raw.type;
  switch (t) {
    case 'financeAccount.create':
      exact(raw, ['type', 'scope', ...accountKeys]);
      return { type: t, scope, ...accountInput(raw) };
    case 'financeAccount.update':
      exact(raw, ['type', 'scope', 'accountId', 'expectedVersion', ...accountKeys]);
      return { type: t, scope, accountId: id(raw.accountId, 'Conta'), expectedVersion: version(raw.expectedVersion), ...accountInput(raw) };
    case 'financeAccount.archive':
    case 'financeAccount.restore':
      exact(raw, ['type', 'scope', 'accountId', 'expectedVersion']);
      return { type: t, scope, accountId: id(raw.accountId, 'Conta'), expectedVersion: version(raw.expectedVersion) };
    case 'financeCategory.create':
      exact(raw, ['type', 'scope', 'name', 'nature']);
      return {
        type: t,
        scope,
        name: str(raw.name, 'Nome da categoria', 60),
        nature: raw.nature === 'expense' || raw.nature === 'income' ? raw.nature : invalid('Escolha despesa ou receita.'),
      };
    case 'financeCategory.update':
      exact(raw, ['type', 'scope', 'categoryId', 'expectedVersion', 'name']);
      return { type: t, scope, categoryId: id(raw.categoryId, 'Categoria'), expectedVersion: version(raw.expectedVersion), name: str(raw.name, 'Nome da categoria', 60) };
    case 'financeCategory.archive':
    case 'financeCategory.restore':
      exact(raw, ['type', 'scope', 'categoryId', 'expectedVersion']);
      return { type: t, scope, categoryId: id(raw.categoryId, 'Categoria'), expectedVersion: version(raw.expectedVersion) };
    case 'financeObligation.create':
      exact(raw, ['type', 'scope', 'direction', 'currency', ...obligationKeys]);
      return { type: t, scope, direction: direction(raw.direction), currency: currency(raw.currency), ...obligationInput(raw) };
    case 'financeObligation.update':
      exact(raw, ['type', 'scope', 'obligationId', 'expectedVersion', ...obligationKeys]);
      return { type: t, scope, obligationId: id(raw.obligationId, 'Título'), expectedVersion: version(raw.expectedVersion), ...obligationInput(raw) };
    case 'financeObligation.cancel':
      exact(raw, ['type', 'scope', 'obligationId', 'expectedVersion', 'reason']);
      return { type: t, scope, obligationId: id(raw.obligationId, 'Título'), expectedVersion: version(raw.expectedVersion), reason: str(raw.reason, 'Motivo', 300) };
    case 'financeSeries.create': {
      exact(raw, ['type', 'scope', 'mode', 'direction', 'description', 'currency', 'monthlyCents', 'totalCents', 'count', 'firstDueDate', 'categoryId', 'projectIds']);
      const mode = raw.mode === 'monthly' || raw.mode === 'installments' ? raw.mode : invalid('Escolha fixo mensal ou parcelado.');
      if (!Number.isInteger(raw.count) || (raw.count as number) < 1 || (raw.count as number) > 120)
        invalid('Quantidade: de 1 a 120 ocorrências.');
      const monthlyCents = mode === 'monthly' ? cents(raw.monthlyCents, 'Valor por mês') : null;
      const totalCents = mode === 'installments' ? cents(raw.totalCents, 'Valor total') : null;
      if (mode === 'monthly' && raw.totalCents !== null) invalid('Fixo mensal usa somente o valor por mês.');
      if (mode === 'installments' && raw.monthlyCents !== null) invalid('Parcelado usa somente o valor total.');
      const count = raw.count as number;
      if (totalCents !== null && totalCents < count) invalid('Cada parcela precisa de pelo menos um centavo.');
      const firstDueDate = date(raw.firstDueDate, 'o primeiro vencimento');
      monthlyDate(firstDueDate, count - 1);
      return {
        type: t,
        scope,
        mode,
        direction: direction(raw.direction),
        description: str(raw.description, 'Descrição', 140),
        currency: currency(raw.currency),
        monthlyCents,
        totalCents,
        count,
        firstDueDate,
        categoryId: id(raw.categoryId, 'Categoria'),
        projectIds: projectIds(raw.projectIds),
      };
    }
    case 'financeSeries.cancelFuture':
      exact(raw, ['type', 'scope', 'seriesId', 'expectedVersion', 'from']);
      return { type: t, scope, seriesId: id(raw.seriesId, 'Série'), expectedVersion: version(raw.expectedVersion), from: date(raw.from, 'a data de corte') };
    case 'financeSeries.adjustFuture':
      exact(raw, ['type', 'scope', 'seriesId', 'expectedVersion', 'from', 'amountCents', 'description', 'categoryId']);
      return {
        type: t,
        scope,
        seriesId: id(raw.seriesId, 'Série'),
        expectedVersion: version(raw.expectedVersion),
        from: date(raw.from, 'a data inicial do ajuste'),
        amountCents: raw.amountCents === null ? null : cents(raw.amountCents, 'Novo valor das ocorrências'),
        description: str(raw.description, 'Descrição', 140),
        categoryId: id(raw.categoryId, 'Categoria'),
      };
    case 'financeSettlement.record':
      exact(raw, ['type', 'scope', 'obligationId', 'expectedVersion', 'accountId', 'date', 'amountCents']);
      return {
        type: t,
        scope,
        obligationId: id(raw.obligationId, 'Título'),
        expectedVersion: version(raw.expectedVersion),
        accountId: id(raw.accountId, 'Conta'),
        date: date(raw.date, 'a data efetiva'),
        amountCents: cents(raw.amountCents, 'Valor da baixa'),
      };
    case 'financeTransfer.record': {
      exact(raw, ['type', 'scope', 'fromAccountId', 'toAccountId', 'date', 'amountCents', 'description', ...['destinationCents', 'feeCents'].filter((k) => k in raw)]);
      const fromAccountId = id(raw.fromAccountId, 'Conta de origem');
      const toAccountId = id(raw.toAccountId, 'Conta de destino');
      if (fromAccountId === toAccountId) invalid('Escolha contas diferentes para transferir.');
      return {
        type: t,
        scope,
        fromAccountId,
        toAccountId,
        date: date(raw.date, 'a data efetiva'),
        amountCents: cents(raw.amountCents, 'Valor da transferência'),
        ...(raw.destinationCents == null ? {} : { destinationCents: cents(raw.destinationCents, 'Valor no destino') }),
        ...(raw.feeCents == null || raw.feeCents === 0 ? {} : { feeCents: cents(raw.feeCents, 'Tarifa') }),
        description: str(raw.description, 'Descrição', 140, false),
      };
    }
    case 'financeMovement.reverse':
      exact(raw, ['type', 'scope', 'movementId', 'date', 'reason']);
      return { type: t, scope, movementId: id(raw.movementId, 'Movimento'), date: date(raw.date, 'a data do estorno'), reason: str(raw.reason, 'Motivo', 300) };
    case 'financeBudget.save':
      exact(raw, ['type', 'scope', 'categoryId', 'month', 'currency', 'amountCents', 'expectedVersion']);
      return {
        type: t,
        scope,
        categoryId: id(raw.categoryId, 'Categoria'),
        month: month(raw.month),
        currency: currency(raw.currency),
        amountCents: cents(raw.amountCents, 'Valor do orçamento', { zero: true }),
        expectedVersion: version(raw.expectedVersion, 0),
      };
    case 'financeImport.confirm': {
      exact(raw, ['type', 'scope', 'accountId', 'fileName', 'csv', 'mapping', 'previewToken', 'decisions', ...['matchWindowDays', 'statementBalanceCents', 'statementBalanceDate', 'rememberMapping'].filter((k) => k in raw)]);
      if (typeof raw.previewToken !== 'string' || !/^[0-9a-f]{64}$/.test(raw.previewToken)) invalid('Gere a prévia antes de confirmar a importação.');
      return {
        type: t,
        scope,
        accountId: id(raw.accountId, 'Conta'),
        fileName: str(raw.fileName, 'Nome do arquivo', 120, false) || 'extrato.csv',
        csv: checkCsvText(raw.csv),
        mapping: parseImportMapping(raw.mapping),
        previewToken: raw.previewToken,
        decisions: parseImportDecisions(raw.decisions),
        matchWindowDays: parseMatchWindow(raw.matchWindowDays),
        ...(raw.rememberMapping === true ? { rememberMapping: true } : {}),
        ...(typeof raw.statementBalanceCents === 'number' && Number.isSafeInteger(raw.statementBalanceCents)
          ? { statementBalanceCents: raw.statementBalanceCents, statementBalanceDate: (raw.statementBalanceDate == null ? null : date(raw.statementBalanceDate, 'a data do saldo do extrato')) }
          : {}),
      };
    }
    case 'financeImport.undo':
      exact(raw, ['type', 'scope', 'batchId', 'date', 'reason']);
      return { type: t, scope, batchId: id(raw.batchId, 'Lote'), date: date(raw.date, 'a data do estorno'), reason: str(raw.reason, 'Motivo', 300) };
    case 'financeScenario.create':
      exact(raw, ['type', 'scope', 'name', 'currency', 'months', 'adjustments', ...('planning' in raw ? ['planning'] : [])]);
      return { type: t, scope, name: str(raw.name, 'Nome do cenário', 80), ...parseScenarioDefinition(raw) };
    case 'financeScenario.delete':
      exact(raw, ['type', 'scope', 'scenarioId', 'expectedVersion']);
      return { type: t, scope, scenarioId: id(raw.scenarioId, 'Cenário'), expectedVersion: version(raw.expectedVersion) };
    case 'financeEntry.record': {
      exact(raw, ['type', 'scope', 'accountId', 'flow', 'amountCents', 'date', 'description', 'categoryId', 'payee', 'tags', 'notes', ...('currency' in raw ? ['currency'] : [])]);
      const accountId = raw.accountId === null ? null : id(raw.accountId, 'Conta');
      const currencyValue = raw.currency === undefined ? null : currency(raw.currency);
      // FIN-01/02: gasto direto sem conta precisa declarar a moeda (nenhum saldo de conta a fornece).
      if (accountId === null && currencyValue === null)
        invalid('Sem conta, informe a moeda do lançamento.');
      return {
        type: t,
        scope,
        accountId,
        flow: raw.flow === 'in' || raw.flow === 'out' ? raw.flow : invalid('Escolha entrada ou saída.'),
        amountCents: cents(raw.amountCents, 'Valor'),
        date: date(raw.date, 'a data efetiva'),
        description: str(raw.description, 'Descrição', 140),
        categoryId: raw.categoryId === null ? null : id(raw.categoryId, 'Categoria'),
        payee: str(raw.payee, 'Favorecido', 80, false),
        tags: tagList(raw.tags),
        notes: str(raw.notes, 'Observações', 300, false),
        ...(currencyValue !== null ? { currency: currencyValue } : {}),
      };
    }
    case 'financeMovement.classify':
      exact(raw, ['type', 'scope', 'movementId', 'expectedVersion', ...classificationKeys, ...('accountId' in raw ? ['accountId'] : [])]);
      return {
        type: t,
        scope,
        movementId: id(raw.movementId, 'Movimento'),
        expectedVersion: version(raw.expectedVersion, 0),
        ...(raw.accountId === undefined ? {} : { accountId: id(raw.accountId, 'Conta') }),
        ...classificationInput(raw),
      };
    case 'financeMovement.classifyBatch': {
      exact(raw, ['type', 'scope', 'movementIds', 'categoryId']);
      if (!Array.isArray(raw.movementIds) || raw.movementIds.length < 1 || raw.movementIds.length > 200) invalid('Escolha de 1 a 200 movimentos.');
      const ids = (raw.movementIds as unknown[]).map((v) => id(v, 'Movimento'));
      if (new Set(ids).size !== ids.length) invalid('Cada movimento aparece uma única vez.');
      return { type: t, scope, movementIds: ids, categoryId: id(raw.categoryId, 'Categoria') };
    }
    case 'financeRule.save': {
      exact(raw, ['type', 'scope', 'ruleId', 'expectedVersion', 'matchType', 'pattern', 'categoryId', 'payee']);
      const matchType = raw.matchType === 'contains' || raw.matchType === 'equals' || raw.matchType === 'starts' ? raw.matchType : invalid('Escolha contém, igual ou começa com.');
      const pattern = str(raw.pattern, 'Padrão', 80);
      if (!nameKey(pattern)) invalid('Padrão: informe ao menos uma letra ou número.');
      return {
        type: t,
        scope,
        ruleId: raw.ruleId === null ? null : id(raw.ruleId, 'Regra'),
        expectedVersion: version(raw.expectedVersion, 0),
        matchType: matchType as FinanceRuleMatch,
        pattern,
        categoryId: id(raw.categoryId, 'Categoria'),
        payee: str(raw.payee, 'Favorecido', 80, false),
      };
    }
    case 'financeRule.delete':
      exact(raw, ['type', 'scope', 'ruleId', 'expectedVersion']);
      return { type: t, scope, ruleId: id(raw.ruleId, 'Regra'), expectedVersion: version(raw.expectedVersion) };
    case 'financeCategory.seed':
      exact(raw, ['type', 'scope']);
      return { type: t, scope };
    default:
      exact(raw, ['type', 'scope', 'budgetId', 'expectedVersion']);
      return { type: 'financeBudget.delete', scope, budgetId: id(raw.budgetId, 'Orçamento'), expectedVersion: version(raw.expectedVersion) };
  }
}
