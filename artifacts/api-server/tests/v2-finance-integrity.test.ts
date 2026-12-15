import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  Command,
  FinanceAccount,
  FinanceAccountInput,
  FinanceBudgetLine,
  FinanceCurrency,
  FinanceImportInput,
  FinanceImportPreview,
  FinanceMovement,
  FinanceObligation,
  FinanceOverview,
  Scope,
} from "@imperador/contracts";
import {
  DomainError,
  MAX_CENTS,
  monthlyDate,
  parseMoneyText,
  parseStatementAmount,
  splitInstallments,
  sumCents,
} from "@imperador/domain";
import { createStore } from "../src/v1/store";

const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "imperador-finance-integrity-"));
  const now = new Date("2026-12-12T10:00:00Z");
  const store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(store.owner.id, { operationId, command });
  const read = async <T>(
    input: Record<string, unknown>,
    scope: Scope = "pessoal",
  ) => (await store.queryFinance(store.owner.id, scope, input)) as T;
  const accountInput = (
    name: string,
    currency: FinanceCurrency = "EUR",
    openingCents = 100_000,
  ): FinanceAccountInput => ({
    name,
    institution: "Banco fictício",
    nickname: "",
    kind: "checking",
    currency,
    openingCents,
    openingDate: "2026-01-01",
  });
  const account = async (
    name: string,
    currency: FinanceCurrency = "EUR",
    openingCents = 100_000,
    scope: Scope = "pessoal",
  ) =>
    (
      await run({
        type: "financeAccount.create",
        scope,
        ...accountInput(name, currency, openingCents),
      })
    ).receipt.entityId;
  const detail = (id: string) =>
    read<{ account: FinanceAccount; movements: FinanceMovement[] }>({
      view: "account",
      id,
    });
  const category = async (
    name = "Despesa fictícia",
    nature: "expense" | "income" = "expense",
  ) =>
    (
      await run({
        type: "financeCategory.create",
        scope: "pessoal",
        name,
        nature,
      })
    ).receipt.entityId;
  const obligation = async (categoryId: string, amountCents = 10_000) =>
    (
      await run({
        type: "financeObligation.create",
        scope: "pessoal",
        description: "Obrigação de teste",
        amountCents,
        currency: "EUR",
        dueDate: "2026-12-15",
        competence: "2026-12",
        categoryId,
        projectIds: [],
        direction: "pay",
      })
    ).receipt.entityId;
  const obligationDetail = (id: string) =>
    read<{ obligation: FinanceObligation; movements: FinanceMovement[] }>({
      view: "obligation",
      id,
    });
  const entry = async (
    accountId: string,
    amountCents: number,
    date = "2026-12-10",
    description = "Despesa fictícia",
  ) =>
    run({
      type: "financeEntry.record",
      scope: "pessoal",
      accountId,
      flow: "out",
      amountCents,
      date,
      description,
      categoryId: null,
      payee: "",
      tags: [],
      notes: "",
    });
  const csv = (
    accountId: string,
    contents = "data;descricao;valor;id\n10/12/2026;Despesa fictícia;-40,00;source-1",
    withExternal = true,
  ): FinanceImportInput => ({
    accountId,
    fileName: "teste.csv",
    csv: contents,
    mapping: {
      delimiter: ";",
      hasHeader: true,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
      externalIdColumn: withExternal ? 3 : null,
      invertSign: false,
    },
    matchWindowDays: 3,
  });
  const preview = (input: FinanceImportInput) =>
    read<FinanceImportPreview>({ view: "importPreview", ...input });
  const confirm = (
    input: FinanceImportInput,
    p: FinanceImportPreview,
    decisions: Extract<
      Command,
      { type: "financeImport.confirm" }
    >["decisions"] = [],
    operationId?: string,
  ) =>
    run(
      {
        type: "financeImport.confirm",
        scope: "pessoal",
        ...input,
        previewToken: p.previewToken,
        decisions,
      },
      operationId,
    );
  return {
    store,
    now,
    run,
    read,
    accountInput,
    account,
    detail,
    category,
    obligation,
    obligationDetail,
    entry,
    csv,
    preview,
    confirm,
    async close() {
      await store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

describe("V2 #17 — integridade financeira com dados descartáveis", () => {
  it("rejects impossible competence months and saves the December boundary", async () => {
    const h = await fixture();
    try {
      const categoryId = await h.category();
      const command = {
        type: "financeObligation.create",
        scope: "pessoal",
        direction: "pay",
        currency: "EUR",
        description: "Obrigação de competência",
        amountCents: 10_000,
        dueDate: "2026-12-15",
        categoryId,
        projectIds: [],
      } as const;

      for (const competence of [
        "2026-00",
        "2026-13",
        "2026-1",
        "26-12",
        "2026/12",
        "2026-12-extra",
      ]) {
        await assert.rejects(
          h.run({ ...command, competence }),
          code("VALIDATION_ERROR"),
          `should reject competence ${competence}`,
        );
      }

      const saved = await h.run({ ...command, competence: "2026-12" });
      const detail = await h.obligationDetail(saved.receipt.entityId);
      assert.equal(detail.obligation.competence, "2026-12");
    } finally {
      await h.close();
    }
  });

  it("representa centavos exatamente, recusa sinais ambíguos e conserva resíduos e âncoras de parcelas", () => {
    assert.equal(parseMoneyText("0,29"), 29);
    assert.equal(parseMoneyText("1.234,56"), 123456);
    assert.equal(parseStatementAmount("(R$ 10,01)"), -1001);
    assert.equal(parseStatementAmount("10,01-"), -1001);
    assert.equal(parseStatementAmount("US$ 1,234.56"), 123456);
    for (const raw of ["(-10,00)", "-10,00-", "+10,00-"])
      assert.throws(() => parseStatementAmount(raw), code("VALIDATION_ERROR"));
    assert.throws(() => parseMoneyText("0,001"), code("VALIDATION_ERROR"));
    assert.throws(
      () => sumCents([Number.MAX_SAFE_INTEGER, 1]),
      code("VALIDATION_ERROR"),
    );
    assert.throws(() => sumCents([0.1, 0.2]), code("VALIDATION_ERROR"));
    assert.deepEqual(splitInstallments(100, 3), [33, 33, 34]);
    assert.deepEqual(
      [0, 1, 2].map((n) => monthlyDate("2027-01-31", n)),
      ["2027-01-31", "2027-02-28", "2027-03-31"],
    );
  });

  it("preserva parciais, moedas, âmbito, concorrência e histórico após estorno sem liberar a base da conta", async () => {
    const h = await fixture();
    try {
      const eur = await h.account("EUR"),
        brl = await h.account("BRL", "BRL"),
        professional = await h.account(
          "Empresa",
          "EUR",
          100_000,
          "profissional",
        );
      const obligationId = await h.obligation(await h.category());
      const payment = {
        type: "financeSettlement.record",
        scope: "pessoal",
        obligationId,
        expectedVersion: 1,
        accountId: eur,
        amountCents: 4000,
        date: "2026-12-10",
      } as const;
      await assert.rejects(
        h.run({ ...payment, accountId: brl }),
        code("VALIDATION_ERROR"),
      );
      await assert.rejects(
        h.run({ ...payment, accountId: professional }),
        code("NOT_FOUND"),
      );
      const op = randomUUID();
      const results = await Promise.all([
        h.run(payment, op),
        h.run(payment, op),
      ]);
      assert.equal(results.filter((r) => r.receipt.replayed).length, 1);
      let detail = await h.obligationDetail(obligationId);
      assert.equal(detail.obligation.status, "partial");
      assert.equal(detail.obligation.settledCents, 4000);
      assert.equal(detail.obligation.remainingCents, 6000);
      assert.equal(detail.movements.length, 1);
      await assert.rejects(h.run(payment), code("VERSION_CONFLICT"));
      await assert.rejects(
        h.run({
          ...payment,
          expectedVersion: detail.obligation.version,
          amountCents: 6001,
        }),
        code("INVALID_STATE"),
      );
      const second = await h.run({
        ...payment,
        expectedVersion: detail.obligation.version,
        amountCents: 6000,
      });
      assert.equal(
        (await h.obligationDetail(obligationId)).obligation.status,
        "settled",
      );
      await h.run({
        type: "financeMovement.reverse",
        scope: "pessoal",
        movementId: second.receipt.entityId,
        date: "2026-12-11",
        reason: "Correção de teste",
      });
      detail = await h.obligationDetail(obligationId);
      assert.equal(detail.obligation.remainingCents, 6000);
      assert.equal(detail.movements.length, 3);
      await h.run({
        type: "financeMovement.reverse",
        scope: "pessoal",
        movementId: results[0].receipt.entityId,
        date: "2026-12-11",
        reason: "Correção do restante",
      });
      await assert.rejects(
        h.run({
          type: "financeMovement.reverse",
          scope: "pessoal",
          movementId: results[0].receipt.entityId,
          date: "2026-12-11",
          reason: "Repetição sem recibo",
        }),
        code("INVALID_STATE"),
      );
      const account = (await h.detail(eur)).account;
      assert.equal(account.balanceCents, 100_000);
      assert.equal(account.baseLocked, true);
      await assert.rejects(
        h.run({
          type: "financeAccount.update",
          scope: "pessoal",
          accountId: eur,
          expectedVersion: account.version,
          ...h.accountInput("EUR renomeada", "USD"),
        }),
        code("INVALID_STATE"),
      );
      const overview = await h.read<FinanceOverview>({
        view: "overview",
        month: "2026-12",
      });
      assert.deepEqual(overview.totals.map((t) => t.currency).sort(), [
        "BRL",
        "EUR",
      ]);
      assert.equal(
        overview.totals.find((t) => t.currency === "EUR")!.balanceCents,
        100_000,
      );
      assert.equal(
        (await h.obligationDetail(obligationId)).obligation.settledCents,
        0,
      );
    } finally {
      await h.close();
    }
  });

  it("conta somente a tarifa como despesa da transferência e estorna as duas pontas e tarifa juntas", async () => {
    const h = await fixture();
    try {
      const fromAccountId = await h.account("Origem"),
        toAccountId = await h.account("Destino", "EUR", 0),
        brl = await h.account("Destino BRL", "BRL", 0);
      const transfer = {
        type: "financeTransfer.record",
        scope: "pessoal",
        fromAccountId,
        toAccountId,
        amountCents: 10_000,
        feeCents: 250,
        date: "2026-12-10",
        description: "Transferência teste",
      } as const;
      const op = randomUUID();
      await h.run(transfer, op);
      assert.equal((await h.run(transfer, op)).receipt.replayed, true);
      const origin = await h.detail(fromAccountId),
        destination = await h.detail(toAccountId);
      assert.equal(origin.account.balanceCents, 89_750);
      assert.equal(destination.account.balanceCents, 10_000);
      const fee = origin.movements.find((m) => m.kind === "direct")!;
      assert.equal(fee.amountCents, 250);
      assert.ok(fee.transferId);
      let totals = (
        await h.read<FinanceOverview>({ view: "overview", month: "2026-12" })
      ).totals.find((t) => t.currency === "EUR")!;
      assert.equal(totals.realizedOutCents, 250);
      assert.equal(totals.realizedInCents, 0);
      await h.run({
        type: "financeMovement.reverse",
        scope: "pessoal",
        movementId: fee.id,
        date: "2026-12-11",
        reason: "Desfazer transferência teste",
      });
      assert.equal(
        (await h.detail(fromAccountId)).account.balanceCents,
        100_000,
      );
      assert.equal((await h.detail(toAccountId)).account.balanceCents, 0);
      assert.equal(
        (await h.detail(fromAccountId)).movements.filter(
          (m) => m.kind === "reversal",
        ).length,
        2,
      );
      assert.equal(
        (await h.detail(toAccountId)).movements.filter(
          (m) => m.kind === "reversal",
        ).length,
        1,
      );
      await assert.rejects(
        h.run({ ...transfer, toAccountId: brl }),
        code("VALIDATION_ERROR"),
      );
      await assert.rejects(
        h.run({
          ...transfer,
          toAccountId: brl,
          amountCents: 1,
          destinationCents: MAX_CENTS,
        }),
        code("VALIDATION_ERROR"),
      );
      await h.run({
        ...transfer,
        toAccountId: brl,
        amountCents: 1000,
        destinationCents: 5500,
        feeCents: 20,
      });
      totals = (
        await h.read<FinanceOverview>({ view: "overview", month: "2026-12" })
      ).totals.find((t) => t.currency === "EUR")!;
      assert.equal(totals.realizedOutCents, 20);
      assert.equal((await h.detail(brl)).account.balanceCents, 5500);
    } finally {
      await h.close();
    }
  });

  it("importação exige prévia atual, respeita moeda e concilia lançamento direto sem contar de novo", async () => {
    const h = await fixture();
    try {
      const accountId = await h.account("Importação");
      const direct = await h.entry(accountId, 4000);
      const input = h.csv(accountId),
        preview = await h.preview(input);
      assert.equal(preview.counts.conflict, 1);
      assert.equal(preview.lines[0].defaultAction, null);
      assert.equal(
        preview.lines[0].candidates[0].movementId,
        direct.receipt.entityId,
      );
      assert.equal((await h.detail(accountId)).movements.length, 1);
      await assert.rejects(h.confirm(input, preview), code("VALIDATION_ERROR"));
      const op = randomUUID(),
        decision = [
          {
            line: 2,
            action: "reconcile" as const,
            movementId: direct.receipt.entityId,
          },
        ];
      await h.confirm(input, preview, decision, op);
      assert.equal(
        (await h.confirm(input, preview, decision, op)).receipt.replayed,
        true,
      );
      assert.equal((await h.detail(accountId)).movements.length, 1);
      assert.equal((await h.detail(accountId)).account.balanceCents, 96_000);
      const duplicate = await h.preview(input);
      assert.equal(duplicate.counts.duplicate, 1);
      assert.deepEqual(duplicate.lines[0].allowed, ["ignore"]);
      const conflict = await h.preview({
        ...input,
        csv: input.csv.replace("-40,00", "-41,00"),
      });
      assert.equal(conflict.lines[0].status, "conflict");
      assert.deepEqual(conflict.lines[0].allowed, ["ignore"]);
      const ofx =
        "<OFX><CURDEF>USD<STMTTRN><DTPOSTED>20261210<TRNAMT>-1.00<FITID>ofx1<NAME>Teste</STMTTRN></OFX>";
      await assert.rejects(
        h.preview({
          ...input,
          csv: ofx,
          mapping: { ...input.mapping, format: "ofx" },
        }),
        code("VALIDATION_ERROR"),
      );
      assert.equal(
        (
          await h.preview({
            ...input,
            csv: input.csv.replace("-40,00", "BRL -40,00"),
          })
        ).lines[0].status,
        "invalid",
      );
      await assert.rejects(
        h.preview({
          ...input,
          statementBalanceCents: 0,
          statementBalanceDate: "2026-02-30",
        }),
        code("VALIDATION_ERROR"),
      );
      const freshId = await h.account("Conta sem histórico"),
        fresh = h.csv(freshId),
        stale = await h.preview(fresh);
      await h.run({
        type: "financeAccount.update",
        scope: "pessoal",
        accountId: freshId,
        expectedVersion: 1,
        ...h.accountInput("Conta sem histórico", "BRL"),
      });
      await assert.rejects(h.confirm(fresh, stale), code("VERSION_CONFLICT"));
      assert.equal((await h.detail(freshId)).movements.length, 0);
    } finally {
      await h.close();
    }
  });

  it("repetir linhas ignoradas não multiplica a identidade heurística e não oculta nova ocorrência igual", async () => {
    const h = await fixture();
    try {
      const accountId = await h.account("Extrato sem ID");
      const input = h.csv(
        accountId,
        "data;descricao;valor\n10/12/2026;Lanche;-1,00",
        false,
      );
      await h.confirm(input, await h.preview(input));
      await h.confirm(input, await h.preview(input));
      await h.confirm(input, await h.preview(input));
      const doubled = {
        ...input,
        csv: input.csv + "\n10/12/2026;Lanche;-1,00",
      };
      const preview = await h.preview(doubled);
      assert.equal(preview.counts.duplicate, 1);
      assert.equal(preview.counts.new, 1);
      await h.confirm(doubled, preview);
      assert.equal((await h.detail(accountId)).movements.length, 2);
      assert.equal((await h.detail(accountId)).account.balanceCents, 99_800);
    } finally {
      await h.close();
    }
  });

  it("desfazer importação atualiza versão e histórico da obrigação; saldo na data usa fatos e estornos daquele período", async () => {
    const h = await fixture();
    try {
      const accountId = await h.account("Histórico"),
        obligationId = await h.obligation(await h.category());
      const input = h.csv(accountId),
        imported = await h.confirm(input, await h.preview(input));
      const movementId = (await h.detail(accountId)).movements[0].id;
      await h.run({
        type: "financeMovement.classify",
        scope: "pessoal",
        movementId,
        expectedVersion: 0,
        categoryId: null,
        payee: "",
        tags: [],
        notes: "Associação confirmada no teste",
        treatment: "normal",
        obligationId,
        projectId: null,
        splits: [],
      });
      let detail = await h.obligationDetail(obligationId);
      assert.equal(detail.obligation.version, 2);
      assert.equal(detail.obligation.settledCents, 4000);
      assert.equal(detail.movements.length, 1);
      await h.run({
        type: "financeImport.undo",
        scope: "pessoal",
        batchId: imported.receipt.entityId,
        date: "2026-12-11",
        reason: "Correção de teste",
      });
      detail = await h.obligationDetail(obligationId);
      assert.equal(detail.obligation.version, 3);
      assert.equal(detail.obligation.settledCents, 0);
      assert.equal(detail.movements.length, 2);
      assert.equal((await h.detail(accountId)).account.balanceCents, 100_000);
      const noNew = h.csv(
        accountId,
        "data;descricao;valor;id\n12/12/2026;Entrada futura ao saldo;-1,00;later",
      );
      const historical = await h.preview({
        ...noNew,
        statementBalanceCents: 96_000,
        statementBalanceDate: "2026-12-10",
      });
      assert.equal(historical.balanceCheck?.projectedCents, 96_000);
      assert.equal(historical.balanceCheck?.matches, true);
      assert.equal((await h.preview(input)).counts.new, 1);
    } finally {
      await h.close();
    }
  });

  it("apura todos os movimentos e obrigações acima de mil registros sem truncar total e orçamento", async () => {
    const h = await fixture();
    try {
      const accountId = await h.account("Volume"),
        categoryId = await h.category(),
        obligationId = await h.obligation(categoryId, 1005);
      await h.store.runHostedAuth(async (tx) => {
        // Bulk synthetic fixture: no operational data, each immutable fact retains its own identity.
        await tx.query(
          `INSERT INTO finance_movements(id,owner_id,scope,kind,account_id,flow,amount_cents,currency,date,description,obligation_id,operation_id,source,created_at)
          SELECT x.id,$1,'pessoal','settlement',$2,'out',1,'EUR','2026-12-10','Centavo de teste',$3,x.id,'user',$5 FROM unnest($4::uuid[]) AS x(id)`,
          [
            h.store.owner.id,
            accountId,
            obligationId,
            Array.from({ length: 1005 }, () => randomUUID()),
            h.now.toISOString(),
          ],
        );
        await tx.query(
          `INSERT INTO finance_obligations(id,owner_id,scope,direction,description,amount_cents,currency,due_date,category_id,source,created_at,updated_at)
          SELECT x.id,$1,'pessoal','pay','Pendência de teste',1,'EUR','2026-12-15',$2,'user',$4,$4 FROM unnest($3::uuid[]) AS x(id)`,
          [
            h.store.owner.id,
            categoryId,
            Array.from({ length: 1005 }, () => randomUUID()),
            h.now.toISOString(),
          ],
        );
      });
      assert.equal((await h.detail(accountId)).movements.length, 1005);
      const total = (
        await h.read<FinanceOverview>({ view: "overview", month: "2026-12" })
      ).totals[0];
      assert.equal(total.realizedOutCents, 1005);
      assert.equal(total.payableCents, 1005);
      assert.equal(total.balanceCents, 98_995);
      const budget = (
        await h.read<FinanceBudgetLine[]>({
          view: "budgets",
          month: "2026-12",
          currency: "EUR",
        })
      ).find((b) => b.categoryId === categoryId)!;
      assert.equal(budget.realizedCents, 1005);
      assert.equal(budget.committedCents, 1005);
      assert.equal(budget.projectedCents, 2010);
    } finally {
      await h.close();
    }
  });
});
