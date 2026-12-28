import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  FinanceAccount,
  FinanceMovement,
  FinanceImportPreview,
  FinanceImportPreviewLine,
  FinanceImportInput,
} from "../../lib/imperador-contracts/src/finance";
import {
  financeCashflow,
  parseFinanceCommand,
} from "../../lib/imperador-domain/src/finance";
import {
  formatBalanceWithAccounts,
  formatFinanceMoney,
  financeMoneyInput,
  readFinanceMoney,
} from "../../artifacts/imperador-cockpit/src/lib/finance-money";
import { buildFinanceCashflowChartData } from "../../artifacts/imperador-cockpit/src/lib/finance-cashflow-chart-data";
import {
  buildFinanceImportCommand,
  defaultFinanceImportDecisions,
  financeImportDecisionsComplete,
} from "../../artifacts/imperador-cockpit/src/lib/finance-import-decisions";

const accountId = "11111111-1111-4111-8111-111111111111";
const movementId = "22222222-2222-4222-8222-222222222222";
const input: FinanceImportInput = {
  accountId,
  fileName: "synthetic.csv",
  csv: "date;description;amount\n2026-12-10;test;-10,00",
  mapping: {
    delimiter: ";",
    hasHeader: true,
    dateColumn: 0,
    descriptionColumn: 1,
    amountColumn: 2,
    externalIdColumn: null,
    invertSign: false,
  },
};
const line = (
  patch: Partial<FinanceImportPreviewLine> = {},
): FinanceImportPreviewLine => ({
  line: 2,
  date: "2026-12-10",
  description: "test",
  amountCents: -1000,
  externalId: null,
  status: "new",
  message: null,
  candidates: [],
  obligationCandidates: [],
  defaultAction: "import",
  allowed: ["import", "ignore"],
  ...patch,
});
const preview = (lines: FinanceImportPreviewLine[]): FinanceImportPreview => ({
  accountId,
  currency: "BRL",
  columns: [],
  lines,
  counts: { new: 1, duplicate: 0, conflict: 0, invalid: 0 },
  matchWindowDays: 3,
  previewToken: "a".repeat(64),
});

describe("Finance UI money preserves canonical cents", () => {
  it("accepts localized amounts without binary decimal multiplication", () => {
    assert.equal(readFinanceMoney("1.234,56").cents, 123456);
    assert.equal(readFinanceMoney("1234.56").cents, 123456);
    assert.equal(readFinanceMoney("0,29").cents, 29);
  });
  it("rejects fractional-cent rounding, exponent notation, empty and out-of-range values", () => {
    for (const value of ["1,005", "1e3", "", "NaN", "10000000000,00"])
      assert.equal(readFinanceMoney(value).cents, null, value);
  });
  it("keeps negative opening balances distinct from positive settlement amounts", () => {
    assert.equal(readFinanceMoney("-10,05", true).cents, -1005);
    assert.equal(readFinanceMoney("-10,05").cents, null);
  });
  it("round-trips integer cents exactly for editing, including the accepted boundary", () => {
    for (const value of [0, 1, 29, 1005, -1005, 999999999999])
      assert.equal(
        readFinanceMoney(financeMoneyInput(value), true).cents,
        value,
      );
  });
  it("shows no accounts instead of a zero balance and formats USD in pt-BR", () => {
    assert.equal(formatBalanceWithAccounts(0, "BRL", 0), "Sem contas");
    assert.equal(formatBalanceWithAccounts(0, "USD", 1), "US$ 0,00");
    assert.equal(formatFinanceMoney(12345, "USD"), "US$ 123,45");
  });
});

describe("Finance cashflow chart preserves realized totals", () => {
  it("maps disposable account totals from cents to plotted currency values", () => {
    assert.deepEqual(
      buildFinanceCashflowChartData([
        {
          accountName: "Conta de teste",
          realizedInCents: 12345,
          realizedOutCents: 6789,
        },
      ]),
      [
        {
          name: "Conta de teste",
          realizedIn: 123.45,
          realizedOut: 67.89,
        },
      ],
    );
  });

  it("keeps the selected account order and an empty result", () => {
    assert.deepEqual(buildFinanceCashflowChartData([]), []);
    assert.deepEqual(
      buildFinanceCashflowChartData([
        {
          accountName: "Conta A",
          realizedInCents: 250,
          realizedOutCents: 0,
        },
        {
          accountName: "Conta B",
          realizedInCents: 0,
          realizedOutCents: 975,
        },
      ]),
      [
        { name: "Conta A", realizedIn: 2.5, realizedOut: 0 },
        { name: "Conta B", realizedIn: 0, realizedOut: 9.75 },
      ],
    );
  });

  it("keeps both transfer legs out of realized chart totals", () => {
    const sourceId = "33333333-3333-4333-8333-333333333333";
    const destinationId = "44444444-4444-4444-8444-444444444444";
    const account = (id: string, name: string): FinanceAccount => ({
      id,
      scope: "pessoal",
      name,
      institution: "",
      nickname: "",
      kind: "checking",
      currency: "BRL",
      openingCents: 0,
      openingDate: "2026-12-01",
      baseLocked: true,
      balanceCents: 0,
      archivedAt: null,
      version: 1,
    });
    const transfer = (
      id: string,
      accountId: string,
      flow: "in" | "out",
    ): FinanceMovement => ({
      id,
      scope: "pessoal",
      kind: "transfer",
      accountId,
      flow,
      amountCents: 4321,
      currency: "BRL",
      date: "2026-12-15",
      description: "Transferência descartável",
      obligationId: null,
      transferId: "55555555-5555-4555-8555-555555555555",
      reversesId: null,
      reversedById: null,
      reason: null,
      classification: null,
      createdAt: "2026-12-15T12:00:00.000Z",
    });
    const cashflow = financeCashflow({
      scope: "pessoal",
      month: "2026-12",
      currency: "BRL",
      today: "2026-12-15",
      accounts: [
        account(sourceId, "Origem descartável"),
        account(destinationId, "Destino descartável"),
      ],
      movements: [
        transfer(
          "66666666-6666-4666-8666-666666666666",
          sourceId,
          "out",
        ),
        transfer(
          "77777777-7777-4777-8777-777777777777",
          destinationId,
          "in",
        ),
      ],
      obligations: [],
    });

    assert.deepEqual(
      cashflow.accounts.map((item) => ({
        accountName: item.accountName,
        realizedInCents: item.realizedInCents,
        realizedOutCents: item.realizedOutCents,
        transferInCents: item.transferInCents,
        transferOutCents: item.transferOutCents,
      })),
      [
        {
          accountName: "Origem descartável",
          realizedInCents: 0,
          realizedOutCents: 0,
          transferInCents: 0,
          transferOutCents: 4321,
        },
        {
          accountName: "Destino descartável",
          realizedInCents: 0,
          realizedOutCents: 0,
          transferInCents: 4321,
          transferOutCents: 0,
        },
      ],
    );
    assert.deepEqual(
      buildFinanceCashflowChartData(cashflow.accounts),
      [
        { name: "Origem descartável", realizedIn: 0, realizedOut: 0 },
        { name: "Destino descartável", realizedIn: 0, realizedOut: 0 },
      ],
    );
  });

  it("removes a reversed settled movement without removing other realized totals", () => {
    const accountId = "88888888-8888-4888-8888-888888888888";
    const account: FinanceAccount = {
      id: accountId,
      scope: "pessoal",
      name: "Conta descartável com estorno",
      institution: "",
      nickname: "",
      kind: "checking",
      currency: "BRL",
      openingCents: 0,
      openingDate: "2026-12-01",
      baseLocked: true,
      balanceCents: 0,
      archivedAt: null,
      version: 1,
    };
    const movement = (
      id: string,
      flow: "in" | "out",
      amountCents: number,
      kind: "settlement" | "reversal",
      reversesId: string | null = null,
      reversedById: string | null = null,
    ): FinanceMovement => ({
      id,
      scope: "pessoal",
      kind,
      accountId,
      flow,
      amountCents,
      currency: "BRL",
      date: "2026-12-15",
      description: "Movimento de teste",
      obligationId: null,
      transferId: null,
      reversesId,
      reversedById,
      reason: kind === "reversal" ? "Correção de teste" : null,
      classification: null,
      createdAt: "2026-12-15T12:00:00.000Z",
    });
    const income = movement(
      "99999999-9999-4999-8999-999999999991",
      "in",
      7525,
      "settlement",
    );
    const expense = movement(
      "99999999-9999-4999-8999-999999999992",
      "out",
      4321,
      "settlement",
      null,
      "99999999-9999-4999-8999-999999999993",
    );
    const reversal = movement(
      "99999999-9999-4999-8999-999999999993",
      "in",
      4321,
      "reversal",
      expense.id,
    );
    const cashflow = financeCashflow({
      scope: "pessoal",
      month: "2026-12",
      currency: "BRL",
      today: "2026-12-15",
      accounts: [account],
      movements: [income, expense, reversal],
      obligations: [],
    });

    assert.deepEqual(
      cashflow.accounts.map((item) => ({
        realizedInCents: item.realizedInCents,
        realizedOutCents: item.realizedOutCents,
      })),
      [{ realizedInCents: 7525, realizedOutCents: 0 }],
    );
    assert.deepEqual(buildFinanceCashflowChartData(cashflow.accounts), [
      {
        name: "Conta descartável com estorno",
        realizedIn: 75.25,
        realizedOut: 0,
      },
    ]);
  });
});

describe("Finance import decisions require explicit conflict resolution", () => {
  it("uses allowed defaults while leaving ambiguous lines undecided", () => {
    const data = preview([
      line(),
      line({
        line: 3,
        status: "conflict",
        defaultAction: null,
        allowed: ["ignore", "reconcile"],
      }),
    ]);
    const decisions = defaultFinanceImportDecisions(data);
    assert.equal(decisions[2]?.action, "import");
    assert.equal(decisions[3], undefined);
    assert.equal(financeImportDecisionsComplete(data, decisions), false);
  });
  it("cannot import a duplicate or reconcile without an exact existing movement", () => {
    const duplicate = preview([
      line({
        status: "duplicate",
        allowed: ["ignore"],
        defaultAction: "ignore",
      }),
    ]);
    assert.equal(
      financeImportDecisionsComplete(duplicate, {
        2: { line: 2, action: "import", movementId: null },
      }),
      false,
    );
    const conflict = preview([
      line({
        status: "conflict",
        allowed: ["reconcile", "ignore"],
        defaultAction: null,
        candidates: [
          {
            movementId,
            origin: "manual",
            kind: "settlement",
            date: "2026-12-10",
            description: "paid",
            amountCents: -1000,
          },
        ],
      }),
    ]);
    assert.equal(
      financeImportDecisionsComplete(conflict, {
        2: { line: 2, action: "reconcile", movementId: null },
      }),
      false,
    );
    assert.equal(
      financeImportDecisionsComplete(conflict, {
        2: { line: 2, action: "reconcile", movementId },
      }),
      true,
    );
  });
  it("builds a command accepted by the real domain and preserves the preview token", () => {
    const data = preview([line()]);
    const command = buildFinanceImportCommand(
      "pessoal",
      input,
      data,
      defaultFinanceImportDecisions(data),
    );
    assert.equal(parseFinanceCommand(command)?.type, "financeImport.confirm");
    assert.equal(command.previewToken, data.previewToken);
    assert.equal(command.accountId, accountId);
  });
  it("rejects an account change after preview and incomplete row decisions", () => {
    const data = preview([line()]);
    assert.throws(() =>
      buildFinanceImportCommand(
        "pessoal",
        { ...input, accountId: movementId },
        data,
        defaultFinanceImportDecisions(data),
      ),
    );
    assert.throws(() => buildFinanceImportCommand("pessoal", input, data, {}));
  });
});
