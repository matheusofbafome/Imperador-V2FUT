import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type {
  Command,
  FinanceAccount,
  FinanceCashflow,
  FinanceMovement,
  FinanceObligation,
} from "@imperador/contracts";
import { financeCashflow } from "@imperador/domain";
import { createStore } from "../src/v1/store";
import { createRequestHandler } from "../src/v1/app";

const account = (patch: Partial<FinanceAccount> = {}): FinanceAccount => ({
  id: "a",
  scope: "pessoal",
  name: "Conta teste",
  institution: "",
  nickname: "",
  kind: "cash",
  currency: "BRL",
  openingDate: "2026-01-01",
  openingCents: 10000,
  balanceCents: 0,
  baseLocked: true,
  archivedAt: null,
  version: 1,
  ...patch,
});
const movement = (patch: Partial<FinanceMovement> = {}): FinanceMovement => ({
  id: "m",
  scope: "pessoal",
  accountId: "a",
  currency: "BRL",
  date: "2026-12-10",
  kind: "direct",
  flow: "out",
  amountCents: 1234,
  description: "Sintético",
  obligationId: null,
  transferId: null,
  reversesId: null,
  reversedById: null,
  reason: null,
  classification: null,
  createdAt: "2026-12-10T12:00:00Z",
  ...patch,
});
const obligation = (
  patch: Partial<FinanceObligation> = {},
): FinanceObligation => ({
  id: "o",
  scope: "pessoal",
  direction: "pay",
  description: "Pendente",
  amountCents: 1000,
  settledCents: 400,
  remainingCents: 600,
  currency: "BRL",
  dueDate: "2026-12-15",
  competence: null,
  categoryId: "c",
  projectIds: [],
  seriesId: null,
  position: null,
  count: null,
  status: "partial",
  cancelledAt: null,
  cancelReason: null,
  version: 1,
  ...patch,
});
const flow = (patch: Partial<Parameters<typeof financeCashflow>[0]> = {}) =>
  financeCashflow({
    scope: "pessoal",
    currency: "BRL",
    month: "2026-12",
    today: "2026-12-20",
    accounts: [account()],
    movements: [],
    obligations: [],
    ...patch,
  });

it("preserves cash chronology across months when an original is reversed later", () => {
  const movements = [
    movement({ id: "original", date: "2026-11-20", reversedById: "reverse" }),
    movement({
      id: "reverse",
      kind: "reversal",
      flow: "in",
      reversesId: "original",
    }),
  ];
  const november = flow({ month: "2026-11", movements });
  const december = flow({ movements });
  assert.equal(november.accounts[0].realizedOutCents, 1234);
  assert.equal(november.closingRecordedCents, 8766);
  assert.equal(december.openingBalanceCents, 8766);
  assert.equal(december.accounts[0].realizedInCents, 1234);
  assert.equal(december.closingRecordedCents, 10000);
});

it("keeps transfers separate, counts fees, respects currency and includes archived cash history", () => {
  const result = flow({
    accounts: [
      account({ archivedAt: "2026-12-11T00:00:00Z" }),
      account({ id: "e", currency: "EUR", openingCents: 99999 }),
    ],
    movements: [
      movement({ kind: "transfer", amountCents: 1000, transferId: "t" }),
      movement({ id: "fee", amountCents: 29, transferId: "t" }),
      movement({
        id: "eur",
        kind: "transfer",
        currency: "EUR",
        accountId: "e",
        flow: "in",
        amountCents: 200,
        transferId: "t",
      }),
    ],
  });
  assert.equal(result.accounts.length, 1);
  assert.equal(result.accounts[0].transferOutCents, 1000);
  assert.equal(result.accounts[0].realizedOutCents, 29);
  assert.equal(result.closingRecordedCents, 8971);
});

it("does not invent balances before the base date or include unassigned money in cash", () => {
  const result = flow({
    accounts: [account({ openingDate: "2026-12-10" })],
    movements: [movement({ accountId: null })],
  });
  assert.equal(result.openingBalanceCents, null);
  assert.equal(result.closingRecordedCents, 10000);
  assert.equal(result.unassigned.realizedOutCents, 1234);
  assert.equal(
    flow({
      month: "2026-11",
      accounts: [account({ openingDate: "2026-12-10" })],
    }).closingRecordedCents,
    null,
  );
  assert.equal(flow({ accounts: [] }).closingRecordedCents, null);
});

it("projects only pending amounts in the selected month and currency, without inventing account allocation", () => {
  const obligations = [
    obligation(),
    obligation({ id: "eur", currency: "EUR" }),
    obligation({ id: "cancelled", cancelledAt: "2026-12-10T00:00:00Z" }),
    obligation({ id: "jan", dueDate: "2027-01-01" }),
    obligation({ id: "work", scope: "profissional" }),
    obligation({ id: "incoming", direction: "receive", remainingCents: 200 }),
  ];
  const result = flow({ obligations });
  assert.equal(result.expectedOutCents, 600);
  assert.equal(result.expectedInCents, 200);
  assert.equal(result.projectedClosingCents, 9600);
  const selected = flow({ obligations, accountId: "a" });
  assert.equal(selected.expectedOutCents, 600);
  assert.equal(selected.projectedClosingCents, null);
});

it("REST cashflow is read-only, scoped, precise and rejects invalid account/currency filters", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-cashflow-"));
  const store = await createStore({
    dataDir: dir,
    clock: () => new Date("2026-12-20T12:00:00Z"),
  });
  const server = createServer();
  const handler = createRequestHandler(
    { store },
    { localPort: () => (server.address() as AddressInfo).port },
  );
  server.on("request", handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const run = (command: Command) =>
      store.execute(store.owner.id, { operationId: randomUUID(), command });
    const id = (
      await run({
        type: "financeAccount.create",
        scope: "pessoal",
        name: "Conta sintética",
        institution: "",
        nickname: "",
        kind: "cash",
        currency: "BRL",
        openingCents: 123456,
        openingDate: "2026-01-01",
      })
    ).receipt.entityId;
    await run({
      type: "financeEntry.record",
      scope: "pessoal",
      accountId: id,
      date: "2026-12-10",
      amountCents: 29,
      flow: "out",
      description: "Centavos exatos",
      categoryId: null,
      payee: "",
      tags: [],
      notes: "",
    });
    const session = await fetch(`${base}/api/session`);
    const cookie = (session.headers.get("set-cookie") ?? "").split(";")[0];
    const read = (suffix: string) =>
      fetch(`${base}/api/v1/finance/cashflow?${suffix}`, {
        headers: { cookie },
      });
    const before = await store.getState(store.owner.id, "pessoal");
    const response = await read("scope=pessoal&month=2026-12&currency=BRL");
    assert.equal(response.status, 200, await response.clone().text());
    const result = (await response.json()) as FinanceCashflow;
    assert.equal(result.openingBalanceCents, 123456);
    assert.equal(result.closingRecordedCents, 123427);
    assert.equal(result.accounts[0].realizedOutCents, 29);
    assert.equal(
      (await read(`scope=profissional&currency=BRL&accountId=${id}`)).status,
      404,
    );
    assert.equal(
      (await read(`scope=pessoal&currency=EUR&accountId=${id}`)).status,
      404,
    );
    assert.equal((await read("scope=pessoal")).status, 400);
    assert.equal(
      (await read("scope=pessoal&currency=BRL&month=2026-99")).status,
      400,
    );
    assert.equal(
      (await read("scope=pessoal&currency=BRL&currency=EUR")).status,
      400,
    );
    assert.deepEqual(await store.getState(store.owner.id, "pessoal"), before);
  } finally {
    handler.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
