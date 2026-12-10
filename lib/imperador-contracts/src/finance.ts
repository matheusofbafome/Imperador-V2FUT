// Item 4 — Financeiro (livros Pessoal e Profissional separados). Contrato: design/v1/Demais ambientes.md
import type { Scope } from './index';

/** Integer minor units only (centavos); never floating point. */
export type Cents = number;
export type FinanceCurrency = 'EUR' | 'BRL' | 'USD';
export type FinanceAccountKind = 'checking' | 'savings' | 'payment' | 'cash';
export type FinanceDirection = 'pay' | 'receive';
export type FinanceNature = 'expense' | 'income';

export interface FinanceAccount {
  id: string;
  scope: Scope;
  name: string;
  institution: string;
  nickname: string;
  kind: FinanceAccountKind;
  currency: FinanceCurrency;
  openingCents: Cents;
  openingDate: string;
  /** Currency, opening balance and date are locked after the first movement. */
  baseLocked: boolean;
  balanceCents: Cents;
  archivedAt: string | null;
  version: number;
}
export interface FinanceCategory {
  id: string;
  scope: Scope;
  name: string;
  nature: FinanceNature;
  archivedAt: string | null;
  version: number;
}
/** Cash chronology, never an accounting income statement. Reversals appear on their effective dates. */
export interface FinanceCashflowAmounts {
  realizedInCents: Cents;
  realizedOutCents: Cents;
  transferInCents: Cents;
  transferOutCents: Cents;
}
export interface FinanceCashflowAccount extends FinanceCashflowAmounts {
  accountId: string;
  accountName: string;
  archived: boolean;
  baseDate: string;
  baseCents: Cents;
  /** null when the base does not cover the beginning/end of the selected month. */
  openingBalanceCents: Cents | null;
  closingRecordedCents: Cents | null;
}
export interface FinanceCashflow {
  scope: Scope;
  month: string;
  currency: FinanceCurrency;
  today: string;
  accountId: string | null;
  accounts: FinanceCashflowAccount[];
  openingBalanceCents: Cents | null;
  closingRecordedCents: Cents | null;
  /** Remaining obligations now, due in the selected month; accounts are not inferred. */
  expectedInCents: Cents;
  expectedOutCents: Cents;
  expectedObligationIds: string[];
  projectedClosingCents: Cents | null;
  unassigned: FinanceCashflowAmounts;
  notes: string[];
}
export type FinanceObligationStatus = 'open' | 'partial' | 'overdue' | 'settled' | 'cancelled';
export interface FinanceObligation {
  id: string;
  scope: Scope;
  direction: FinanceDirection;
  description: string;
  amountCents: Cents;
  settledCents: Cents;
  remainingCents: Cents;
  currency: FinanceCurrency;
  dueDate: string;
  /** Declared month (AAAA-MM); never inferred from the due date. */
  competence: string | null;
  categoryId: string;
  projectIds: string[];
  seriesId: string | null;
  position: number | null;
  count: number | null;
  status: FinanceObligationStatus;
  cancelledAt: string | null;
  cancelReason: string | null;
  version: number;
}
/** `statement`: line imported from a bank statement (F3), never tied to an obligation. */
export type FinanceMovementKind = 'settlement' | 'transfer' | 'reversal' | 'statement' | 'direct';
/** Tratamento de um movimento sem título: normal, transferência entre contas próprias (fora do orçamento) ou estorno/reembolso. */
export type FinanceMovementTreatment = 'normal' | 'transfer' | 'refund';
export interface FinanceMovementSplit {
  categoryId: string;
  amountCents: Cents;
}
/** Classificação confirmada (metadado mutável sobre o fato imutável). Sugestões nunca ficam aqui. */
export interface FinanceMovementClassification {
  categoryId: string | null;
  payee: string;
  tags: string[];
  notes: string;
  treatment: FinanceMovementTreatment;
  obligationId: string | null;
  projectId: string | null;
  splits: FinanceMovementSplit[];
  version: number;
}
export type FinanceRuleMatch = 'contains' | 'equals' | 'starts';
export interface FinanceRule {
  id: string;
  scope: Scope;
  matchType: FinanceRuleMatch;
  pattern: string;
  categoryId: string;
  payee: string;
  version: number;
}
export interface FinanceClassificationSuggestion {
  movementId: string;
  ruleId: string;
  categoryId: string;
  payee: string;
}
/** Immutable fact. A reversal is a new contrary movement; the original never changes. */
export interface FinanceMovement {
  id: string;
  scope: Scope;
  kind: FinanceMovementKind;
  /** FIN-01/02: null = gasto direto sem conta (fica fora do saldo de toda conta). */
  accountId: string | null;
  flow: 'in' | 'out';
  amountCents: Cents;
  currency: FinanceCurrency;
  date: string;
  description: string;
  obligationId: string | null;
  /** Shared by both legs of a transfer (and of its reversal). */
  transferId: string | null;
  reversesId: string | null;
  reversedById: string | null;
  reason: string | null;
  /** Null = ainda não classificado (statement/direct) ou movimento ligado a título. */
  classification: FinanceMovementClassification | null;
  createdAt: string;
}
export type FinanceSeriesMode = 'monthly' | 'installments';
export interface FinanceSeries {
  id: string;
  scope: Scope;
  mode: FinanceSeriesMode;
  direction: FinanceDirection;
  description: string;
  currency: FinanceCurrency;
  /** Only for `monthly`: value of each occurrence. */
  monthlyCents: Cents | null;
  /** Only for `installments`: total split with the residue on the last one. */
  totalCents: Cents | null;
  count: number;
  firstDueDate: string;
  categoryId: string;
  projectIds: string[];
  cancelledFrom: string | null;
  version: number;
}
export interface FinanceSeriesPreviewItem {
  position: number;
  dueDate: string;
  amountCents: Cents;
}
export interface FinanceBudget {
  id: string;
  scope: Scope;
  categoryId: string;
  month: string;
  currency: FinanceCurrency;
  amountCents: Cents;
  version: number;
}
export interface FinanceBudgetLine {
  categoryId: string;
  categoryName: string;
  nature: FinanceNature;
  /** Null = "Não definido" (distinct from an explicit zero). */
  budget: FinanceBudget | null;
  realizedCents: Cents;
  committedCents: Cents;
  projectedCents: Cents;
  marginCents: Cents | null;
  /** FIN-08: orçamento − realizado − comprometido, nunca negativo; null sem orçamento definido. */
  availableCents?: Cents | null;
  /** FIN-08: quanto a previsão (realizado + comprometido) passa do orçamento; 0 se couber. */
  excessCents?: Cents;
}
export type FinanceReviewKind =
  | 'overdue'
  | 'no_compatible_account'
  | 'no_budget'
  | 'over_limit'
  | 'unclassified';
export interface FinanceReviewItem {
  kind: FinanceReviewKind;
  /** Obligation for overdue/no account; category for budget items. */
  refId: string;
  title: string;
  currency: FinanceCurrency;
  amountCents: Cents | null;
}
/** FIN-07 — estado de conciliação de um movimento solto frente aos títulos abertos. "Duplicata" é estado da prévia de importação. */
export type FinanceReconcileState = 'reconciled' | 'pending' | 'divergent' | 'unclassified';
export interface FinanceReconciliationItem {
  movementId: string;
  date: string;
  description: string;
  amountCents: Cents;
  currency: FinanceCurrency;
  flow: 'in' | 'out';
  state: FinanceReconcileState;
  /** Título vinculado (reconciled) ou a sugestão única (pending); null quando ambíguo ou ausente. */
  obligationId: string | null;
  /** Quantidade de títulos abertos compatíveis (para pendente/divergente). */
  candidates: number;
}
export interface FinanceReconciliation {
  items: FinanceReconciliationItem[];
  openObligations: FinanceObligation[];
}
export interface FinanceCurrencyTotals {
  currency: FinanceCurrency;
  balanceCents: Cents;
  payableCents: Cents;
  receivableCents: Cents;
  realizedInCents: Cents;
  realizedOutCents: Cents;
  overdueCount: number;
  /** Movimentos reais ainda sem categoria: contam no saldo e nos relatórios, mas aparecem identificados. */
  unclassifiedCount?: number;
  /** FIN-01/02: movimentos reais sem conta (entram em realizado/orçamento, fora de qualquer saldo) até serem atribuídos a uma conta. */
  unassignedCount?: number;
}
/** FIN-10 — taxa efetivamente usada na transferência mais recente entre duas moedas; nunca buscada fora. */
export interface FinanceObservedRate {
  fromCurrency: FinanceCurrency;
  toCurrency: FinanceCurrency;
  /** Unidades da moeda de destino por 1 unidade da moeda de origem, em milionésimos inteiros. */
  rateMicros: number;
  date: string;
  transferId: string;
}
export interface FinanceOverview {
  scope: Scope;
  month: string;
  today: string;
  /** FIN-10 — cotações observadas em transferências reais, para visões consolidadas com origem declarada. */
  rates?: FinanceObservedRate[];
  totals: FinanceCurrencyTotals[];
  upcoming: FinanceObligation[];
  review: FinanceReviewItem[];
}
export interface FinanceBook {
  scope: Scope;
  accounts: FinanceAccount[];
  categories: FinanceCategory[];
}

interface Base {
  scope: Scope;
}
interface Versioned extends Base {
  expectedVersion: number;
}
export interface FinanceAccountInput {
  name: string;
  institution: string;
  nickname: string;
  kind: FinanceAccountKind;
  currency: FinanceCurrency;
  openingCents: Cents;
  openingDate: string;
}
export interface FinanceObligationInput {
  description: string;
  amountCents: Cents;
  dueDate: string;
  competence: string | null;
  categoryId: string;
  projectIds: string[];
}
export interface FinanceSeriesInput {
  mode: FinanceSeriesMode;
  direction: FinanceDirection;
  description: string;
  currency: FinanceCurrency;
  monthlyCents: Cents | null;
  totalCents: Cents | null;
  count: number;
  firstDueDate: string;
  categoryId: string;
  projectIds: string[];
}
export interface FinanceClassificationInput {
  categoryId: string | null;
  payee: string;
  tags: string[];
  notes: string;
  treatment: FinanceMovementTreatment;
  obligationId: string | null;
  projectId: string | null;
  splits: FinanceMovementSplit[];
}
export type FinanceCommand =
  | (Base & {
      type: 'financeEntry.record';
      /** FIN-01/02: null = gasto direto sem conta; então `currency` é obrigatória. */
      accountId: string | null;
      flow: 'in' | 'out';
      amountCents: Cents;
      date: string;
      description: string;
      categoryId: string | null;
      payee: string;
      tags: string[];
      notes: string;
      /** Moeda do lançamento; obrigatória quando `accountId` é null (com conta, deriva da conta). */
      currency?: FinanceCurrency;
    })
  | (Base & {
      type: 'financeMovement.classify';
      movementId: string;
      expectedVersion: number;
      /** FIN-01/02: atribui uma conta a um movimento direto sem conta (uma vez; não altera valor, data, moeda nem sentido). */
      accountId?: string;
    } & FinanceClassificationInput)
  | (Base & { type: 'financeMovement.classifyBatch'; movementIds: string[]; categoryId: string })
  | (Versioned & { type: 'financeRule.save'; ruleId: string | null; matchType: FinanceRuleMatch; pattern: string; categoryId: string; payee: string })
  | (Versioned & { type: 'financeRule.delete'; ruleId: string })
  | (Base & { type: 'financeCategory.seed' })
  | (Base & FinanceAccountInput & { type: 'financeAccount.create' })
  | (Versioned & FinanceAccountInput & { type: 'financeAccount.update'; accountId: string })
  | (Versioned & { type: 'financeAccount.archive' | 'financeAccount.restore'; accountId: string })
  | (Base & { type: 'financeCategory.create'; name: string; nature: FinanceNature })
  | (Versioned & { type: 'financeCategory.update'; categoryId: string; name: string })
  | (Versioned & { type: 'financeCategory.archive' | 'financeCategory.restore'; categoryId: string })
  | (Base &
      FinanceObligationInput & {
        type: 'financeObligation.create';
        direction: FinanceDirection;
        currency: FinanceCurrency;
      })
  | (Versioned & FinanceObligationInput & { type: 'financeObligation.update'; obligationId: string })
  | (Versioned & { type: 'financeObligation.cancel'; obligationId: string; reason: string })
  | (Base & FinanceSeriesInput & { type: 'financeSeries.create' })
  | (Versioned & { type: 'financeSeries.cancelFuture'; seriesId: string; from: string })
  /** FIN-09 — ajusta as ocorrências ainda sem baixa a partir de `from`: valor (só série mensal), descrição e categoria. */
  | (Versioned & { type: 'financeSeries.adjustFuture'; seriesId: string; from: string; amountCents: Cents | null; description: string; categoryId: string })
  | (Versioned & {
      type: 'financeSettlement.record';
      obligationId: string;
      accountId: string;
      date: string;
      amountCents: Cents;
    })
  | (Base & {
      type: 'financeTransfer.record';
      fromAccountId: string;
      toAccountId: string;
      date: string;
      /** Valor que sai da conta de origem, na moeda dela. */
      amountCents: Cents;
      description: string;
      /** FIN-10 — valor que chega ao destino, na moeda dele. Obrigatório entre moedas diferentes. */
      destinationCents?: Cents | null;
  /** FIN-10 — despesa de tarifa na moeda da origem; sai além do valor e estorna com a transferência. */
      feeCents?: Cents;
    })
  | (Base & { type: 'financeMovement.reverse'; movementId: string; date: string; reason: string })
  | (Versioned & {
      type: 'financeBudget.save';
      categoryId: string;
      month: string;
      currency: FinanceCurrency;
      amountCents: Cents;
    })
  | (Versioned & { type: 'financeBudget.delete'; budgetId: string })
  | (Base & FinanceImportInput & { type: 'financeImport.confirm'; previewToken: string; decisions: FinanceImportDecision[] })
  | (Base & FinanceScenarioInput & { type: 'financeScenario.create' })
  | (Versioned & { type: 'financeScenario.delete'; scenarioId: string })
  // G4 — desfazer um lote de importação inteiro (estorno de todos os movimentos criados pelo lote).
  | (Base & { type: 'financeImport.undo'; batchId: string; date: string; reason: string });
export type FinanceEvent =
  | 'financeAccount.created'
  | 'financeAccount.updated'
  | 'financeAccount.archived'
  | 'financeAccount.restored'
  | 'financeCategory.created'
  | 'financeCategory.updated'
  | 'financeCategory.archived'
  | 'financeCategory.restored'
  | 'financeObligation.created'
  | 'financeObligation.updated'
  | 'financeObligation.cancelled'
  | 'financeSeries.created'
  | 'financeSeries.future_cancelled'
  | 'financeSeries.future_adjusted'
  | 'financeSettlement.recorded'
  | 'financeTransfer.recorded'
  | 'financeMovement.reversed'
  | 'financeBudget.saved'
  | 'financeBudget.deleted'
  | 'financeImport.confirmed'
  | 'financeScenario.created'
  | 'financeScenario.deleted'
  | 'financeImport.undone'
  | 'financeEntry.recorded'
  | 'financeMovement.classified'
  | 'financeMovement.classifiedBatch'
  | 'financeRule.saved'
  | 'financeRule.deleted'
  | 'financeCategory.seeded';

// ---------- F3 — importação/conciliação de extrato CSV ----------
export type FinanceCsvDelimiter = ';' | ',' | 'tab';
/** Column indexes are zero-based. Amounts are signed: negative = saída (or inverted with `invertSign`). */
export interface FinanceImportMapping {
  delimiter: FinanceCsvDelimiter;
  hasHeader: boolean;
  dateColumn: number;
  descriptionColumn: number;
  /** Coluna de valor assinado. `null` quando débito e crédito vêm em colunas separadas (FIN-06). */
  amountColumn: number | null;
  externalIdColumn: number | null;
  invertSign: boolean;
  /** FIN-06 — formato do arquivo. Padrão `csv`; em `ofx`/`qif` as colunas acima são ignoradas. */
  format?: FinanceImportFormat;
  /** FIN-06 — colunas separadas: saída (débito) e entrada (crédito). Ambas ou nenhuma. */
  debitColumn?: number | null;
  creditColumn?: number | null;
  /** FIN-06 — ordem da data com barras. Padrão `dmy` (`mdy` em QIF). */
  dateOrder?: FinanceDateOrder;
}
export type FinanceImportFormat = 'csv' | 'ofx' | 'qif';
export type FinanceDateOrder = 'dmy' | 'mdy' | 'ymd';
export type FinanceTextEncoding = 'auto' | 'utf-8' | 'latin1';
/** FIN-06 — dados informados pelo próprio arquivo (OFX), usados só para conferência. */
export interface FinanceStatementMeta {
  format: FinanceImportFormat;
  currency: string | null;
  /** Saldo final informado pelo extrato, em centavos, e a data a que se refere. */
  balanceCents: Cents | null;
  balanceDate: string | null;
}
export interface FinanceImportInput {
  accountId: string;
  fileName: string;
  csv: string;
  mapping: FinanceImportMapping;
  /** G4 — janela (dias, 0–15) para sugerir conciliação com baixas/transferências já registradas. Padrão 3. */
  matchWindowDays?: number;
  /** FIN-07 — saldo final informado pelo extrato (se não vier no arquivo) e sua data, para conferência. */
  statementBalanceCents?: Cents | null;
  statementBalanceDate?: string | null;
  /** FIN-06 — na confirmação, guarda este mapeamento como padrão da conta. */
  rememberMapping?: boolean;
}
export type FinanceImportLineStatus = 'new' | 'duplicate' | 'conflict' | 'invalid';
export type FinanceImportAction = 'import' | 'ignore' | 'reconcile';
export interface FinanceImportCandidate {
  movementId: string | null;
  /** `manual`: baixa, transferência ou lançamento direto já registrado; `imported`: outra linha importada. */
  origin: 'manual' | 'imported';
  kind: FinanceMovementKind;
  date: string;
  description: string;
  /** Signed: positive = entrada. */
  amountCents: Cents;
}
/** FIN-05 — título aberto que a linha do extrato pode liquidar (apresentado, nunca associado automaticamente). */
export interface FinanceImportObligationCandidate {
  obligationId: string;
  description: string;
  dueDate: string;
  totalCents: Cents;
  remainingCents: Cents;
}
export interface FinanceImportPreviewLine {
  line: number;
  date: string | null;
  description: string;
  /** Signed integer cents: positive = entrada, negative = saída. */
  amountCents: Cents | null;
  externalId: string | null;
  status: FinanceImportLineStatus;
  message: string | null;
  candidates: FinanceImportCandidate[];
  /** Títulos abertos compatíveis (moeda, sentido e valor dentro do restante) na janela de casamento. */
  obligationCandidates: FinanceImportObligationCandidate[];
  /** Conflicts have no default: the person decides. */
  defaultAction: FinanceImportAction | null;
  allowed: FinanceImportAction[];
}
export interface FinanceImportPreview {
  accountId: string;
  currency: FinanceCurrency;
  columns: string[];
  lines: FinanceImportPreviewLine[];
  counts: Record<FinanceImportLineStatus, number>;
  /** G4 — janela de casamento usada nesta prévia (dias). */
  matchWindowDays: number;
  /** Echo on confirmation; a different classification at confirmation time is a conflict. */
  previewToken: string;
  /** FIN-06 — dados do próprio arquivo (formato, moeda e saldo declarados). */
  meta?: FinanceStatementMeta;
  /** FIN-07 — conferência do saldo informado pelo extrato com o saldo da conta após a importação. */
  balanceCheck?: FinanceBalanceCheck | null;
}
export interface FinanceBalanceCheck {
  statementCents: Cents;
  statementDate: string | null;
  /** Saldo do livro na data informada (incluindo estornos) + linhas novas; decisões de conflito não são presumidas. */
  projectedCents: Cents;
  differenceCents: Cents;
  matches: boolean;
  /** Origem do saldo do extrato: lido do arquivo ou informado pela pessoa. */
  source: 'file' | 'user';
}
export interface FinanceImportDecision {
  line: number;
  action: FinanceImportAction;
  movementId: string | null;
}
export interface FinanceImportBatch {
  id: string;
  scope: Scope;
  accountId: string;
  fileName: string;
  importedCount: number;
  ignoredCount: number;
  reconciledCount: number;
  source: 'user' | 'atena' | 'dot';
  createdAt: string;
  /** G4 — janela de casamento (dias) usada na confirmação. */
  matchWindowDays: number;
  /** G4 — lote desfeito: movimentos estornados, linhas liberadas para nova importação. */
  undoneAt: string | null;
  undoReason: string | null;
  undoSource: 'user' | 'atena' | 'dot' | null;
}

// ---------- F3 — cenários (simulação sem lançamentos reais) ----------
export type FinanceScenarioAdjustment =
  | { kind: 'categoryCut'; categoryId: string; percent: number }
  | { kind: 'expense' | 'income'; description: string; amountCents: Cents; recurring: boolean; startMonth: string };
/** G4 — câmbio declarado pelo usuário (nunca buscado da internet). */
export interface FinanceExchangeRate {
  /** Moeda de origem convertida para a moeda do cenário. */
  currency: FinanceCurrency;
  /** Quantas unidades da moeda do cenário valem 1 unidade da origem, em milionésimos inteiros. */
  rateMicros: number;
  /** Data (AAAA-MM-DD) em que a taxa foi informada/observada pela pessoa. */
  declaredOn: string;
}
/** G4 — planejamento avançado: regime, câmbio declarado e sensibilidade simples. */
export interface FinanceScenarioPlanning {
  /** `cash`: pelo vencimento (caixa); `accrual`: também mostra o resultado pelo mês de competência. */
  basis: 'cash' | 'accrual';
  exchangeRates: FinanceExchangeRate[];
  /** Variação simétrica (0–50%) aplicada a receitas e despesas para as faixas pessimista/otimista. */
  sensitivityPercent: number;
}
export interface FinanceScenarioDefinition {
  currency: FinanceCurrency;
  /** Horizon in months, starting at the current month (1–120; até 10 anos). */
  months: number;
  adjustments: FinanceScenarioAdjustment[];
  /** G4 — opcional; ausente = caixa, sem câmbio e sem sensibilidade. */
  planning?: FinanceScenarioPlanning;
}
export interface FinanceScenarioInput extends FinanceScenarioDefinition {
  name: string;
}
export interface FinanceScenario extends FinanceScenarioInput {
  id: string;
  scope: Scope;
  source: 'user' | 'atena' | 'dot';
  createdAt: string;
  version: number;
}
export interface FinanceScenarioMonth {
  month: string;
  baselineInCents: Cents;
  baselineOutCents: Cents;
  scenarioInCents: Cents;
  scenarioOutCents: Cents;
  baselineBalanceCents: Cents;
  scenarioBalanceCents: Cents;
  /** G4 — faixas de sensibilidade (presentes quando sensitivityPercent > 0). */
  pessimisticBalanceCents?: Cents;
  optimisticBalanceCents?: Cents;
  /** G4 — regime de competência (presente quando basis = 'accrual'). */
  competence?: { inCents: Cents; outCents: Cents; resultCents: Cents };
}
/** G4 — premissas explícitas da projeção (nada é inferido em silêncio). */
export interface FinanceScenarioAssumptions {
  basis: 'cash' | 'accrual';
  historyMonths: number;
  monthsWithData: number;
  /** Lançamentos de extrato usados na média variável. */
  statementCount: number;
  /** Lançamentos de extrato que casam com títulos e por isso ficaram fora da média (sem dupla contagem). */
  excludedStatementCount: number;
  /** FIN-11 — lançamentos diretos dentro de `statementCount` e os que coincidiam com linhas importadas (contados uma vez). */
  directCount?: number;
  duplicateDirectCount?: number;
  /** FIN-11 — menos de 3 meses com movimentos: a média não é previsão confiável. */
  insufficientData?: boolean;
  excludedStatementCents: Cents;
  matchWindowDays: number;
  /** O primeiro mês recebe a média proporcional aos dias restantes. */
  currentMonth: { remainingDays: number; daysInMonth: number };
  convertedCurrencies: FinanceCurrency[];
  sensitivityPercent: number;
}
export interface FinanceScenarioProjection {
  currency: FinanceCurrency;
  startMonth: string;
  startBalanceCents: Cents;
  /** Monthly average of imported statement lines in the last 3 complete months. */
  variableInCents: Cents;
  variableOutCents: Cents;
  months: FinanceScenarioMonth[];
  endDifferenceCents: Cents;
  lowest: { month: string; balanceCents: Cents };
  /** G4 — premissas usadas e lacunas conhecidas (textos em português). */
  assumptions?: FinanceScenarioAssumptions;
  notes?: string[];
  gaps?: string[];
}
