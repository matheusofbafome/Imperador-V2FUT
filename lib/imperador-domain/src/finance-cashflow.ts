import type {
  FinanceAccount,
  FinanceCashflow,
  FinanceCashflowAmounts,
  FinanceCurrency,
  FinanceMovement,
  FinanceObligation,
  Scope,
} from "@imperador/contracts";
import { sumCents } from "./finance";
import { addCivilDays, addCivilMonthsClamped, requireCivilDate } from "./time";

/** Balances follow each movement's effective date, including reversals; realized totals omit reversed movements. */
export function financeCashflow(input: {
  scope: Scope;
  month: string;
  currency: FinanceCurrency;
  today: string;
  accountId?: string | null;
  accounts: readonly FinanceAccount[];
  movements: readonly FinanceMovement[];
  obligations: readonly FinanceObligation[];
}): FinanceCashflow {
  const first = requireCivilDate(`${input.month}-01`);
  const last = addCivilDays(addCivilMonthsClamped(first, 1), -1);
  const moves = input.movements.filter(
    (m) => m.scope === input.scope && m.currency === input.currency,
  );
  const byId = new Map(moves.map((m) => [m.id, m]));
  const transfer = (m: FinanceMovement) => {
    const original = m.reversesId ? byId.get(m.reversesId) : m;
    return (
      original?.kind === "transfer" ||
      original?.classification?.treatment === "transfer"
    );
  };
  const signed = (m: FinanceMovement) =>
    m.flow === "in" ? m.amountCents : -m.amountCents;
  const amounts = (
    selected: readonly FinanceMovement[],
  ): FinanceCashflowAmounts => {
    const realized = selected.filter(
      (m) => m.kind !== "reversal" && !m.reversedById,
    );
    return {
      realizedInCents: sumCents(
        realized
          .filter((m) => !transfer(m) && m.flow === "in")
          .map((m) => m.amountCents),
      ),
      realizedOutCents: sumCents(
        realized
          .filter((m) => !transfer(m) && m.flow === "out")
          .map((m) => m.amountCents),
      ),
      transferInCents: sumCents(
        selected
          .filter((m) => transfer(m) && m.flow === "in")
          .map((m) => m.amountCents),
      ),
      transferOutCents: sumCents(
        selected
          .filter((m) => transfer(m) && m.flow === "out")
          .map((m) => m.amountCents),
      ),
    };
  };
  const inPeriod = (m: FinanceMovement) => m.date >= first && m.date <= last;
  const accounts = input.accounts
    .filter(
      (a) =>
        a.scope === input.scope &&
        a.currency === input.currency &&
        (!input.accountId || a.id === input.accountId),
    )
    .map((account) => {
      const history = moves.filter(
        (m) => m.accountId === account.id && m.date >= account.openingDate,
      );
      return {
        accountId: account.id,
        accountName: account.name,
        archived: !!account.archivedAt,
        baseDate: account.openingDate,
        baseCents: account.openingCents,
        openingBalanceCents:
          account.openingDate <= first
            ? sumCents([
                account.openingCents,
                ...history.filter((m) => m.date < first).map(signed),
              ])
            : null,
        closingRecordedCents:
          account.openingDate <= last
            ? sumCents([
                account.openingCents,
                ...history.filter((m) => m.date <= last).map(signed),
              ])
            : null,
        ...amounts(history.filter(inPeriod)),
      };
    });
  const completeSum = (values: (number | null)[]) =>
    values.length && values.every((v) => v !== null)
      ? sumCents(values as number[])
      : null;
  const openingBalanceCents = completeSum(
    accounts.map((a) => a.openingBalanceCents),
  );
  const closingRecordedCents = completeSum(
    accounts.map((a) => a.closingRecordedCents),
  );
  const expected = input.obligations.filter(
    (o) =>
      o.scope === input.scope &&
      o.currency === input.currency &&
      !o.cancelledAt &&
      o.remainingCents > 0 &&
      o.dueDate >= first &&
      o.dueDate <= last,
  );
  const expectedInCents = sumCents(
    expected
      .filter((o) => o.direction === "receive")
      .map((o) => o.remainingCents),
  );
  const expectedOutCents = sumCents(
    expected.filter((o) => o.direction === "pay").map((o) => o.remainingCents),
  );
  const unassigned = amounts(moves.filter((m) => !m.accountId && inPeriod(m)));
  const notes = [
    "Entradas e saídas seguem a data efetiva de cada movimento, inclusive estornos; transferências ficam separadas. Não é uma demonstração de receitas e despesas.",
    "O saldo registrado usa somente a base e os movimentos conhecidos. Valores anteriores à data-base não são presumidos; contas arquivadas permanecem no histórico.",
    "O previsto é o restante em aberto hoje das obrigações com vencimento neste mês. Não reconstrói previsões antigas nem inclui vencimentos de outros meses.",
    "Obrigações não possuem conta prevista. Os compromissos são apresentados por moeda, sem distribuir valores automaticamente entre contas.",
  ];
  if (accounts.some((a) => a.openingBalanceCents === null))
    notes.push(
      "Há conta cuja data-base é posterior ao início do mês. O saldo inicial consolidado está indisponível.",
    );
  if (!accounts.length)
    notes.push(
      "Não há conta registrada para este filtro. Movimentos sem conta não formam saldo de caixa.",
    );
  if (
    unassigned.realizedInCents ||
    unassigned.realizedOutCents ||
    unassigned.transferInCents ||
    unassigned.transferOutCents
  )
    notes.push(
      "Há movimentos sem conta: são exibidos separadamente e não entram nos saldos.",
    );
  return {
    scope: input.scope,
    month: input.month,
    currency: input.currency,
    today: input.today,
    accountId: input.accountId ?? null,
    accounts,
    openingBalanceCents,
    closingRecordedCents,
    expectedInCents,
    expectedOutCents,
    expectedObligationIds: expected.map((o) => o.id),
    projectedClosingCents:
      !input.accountId && closingRecordedCents !== null
        ? sumCents([closingRecordedCents, expectedInCents, -expectedOutCents])
        : null,
    unassigned,
    notes,
  };
}
