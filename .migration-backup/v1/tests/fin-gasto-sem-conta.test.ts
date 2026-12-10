// FIN-01/02/059: gasto direto sem conta (account_id null) — moeda exigida, saldo intacto, realizado e overview.
// Banco PGlite temporário via createStore; dados fictícios.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import { DomainError, parseFinanceCommand } from '@imperador/domain';
import type { Command, FinanceAccount, FinanceBudgetLine, FinanceMovement, FinanceOverview } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const clock = () => new Date('2030-02-15T10:00:00Z');

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-fin-noconta-'));
  const store = await createStore({ dataDir: directory, clock });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-fin-noconta-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID()) => store.execute(owner, { operationId, command });
  const query = <T>(input: Record<string, unknown>) => store.queryFinance(owner, 'pessoal', input) as Promise<T>;
  const account = (await run({ type: 'financeAccount.create', scope: 'pessoal', name: 'Conta [Fictício]', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'EUR', openingCents: 100000, openingDate: '2029-10-01' })).receipt.entityId;
  const food = (await run({ type: 'financeCategory.create', scope: 'pessoal', name: 'Café [Fictício]', nature: 'expense' })).receipt.entityId;
  const balance = async () => (await query<{ account: FinanceAccount }>({ view: 'account', id: account })).account.balanceCents;
  const lines = () => query<FinanceBudgetLine[]>({ view: 'budgets', month: '2030-02', currency: 'EUR' });
  const realized = async (id: string) => (await lines()).find((l) => l.categoryId === id)!.realizedCents;
  const overview = () => query<FinanceOverview>({ view: 'overview', month: '2030-02' });
  return { store, run, query, account, food, balance, lines, realized, overview };
}

test('gasto direto sem conta exige moeda; não toca saldo e entra no realizado/orçamento', async (t) => {
  const f = await fixture(t);
  // sem conta e sem moeda → recusado pelo domínio
  assert.throws(
    () => parseFinanceCommand({ type: 'financeEntry.record', scope: 'pessoal', accountId: null, flow: 'out', amountCents: 450, date: '2030-02-15', description: 'Café [Fictício]', categoryId: f.food, payee: '', tags: [], notes: '' }),
    code('VALIDATION_ERROR'),
  );
  // com moeda declarada, lança sem conta (account_id null)
  const op = randomUUID();
  const first = await f.run({ type: 'financeEntry.record', scope: 'pessoal', accountId: null, flow: 'out', amountCents: 450, date: '2030-02-15', description: 'Café [Fictício]', categoryId: f.food, payee: '', tags: [], notes: '', currency: 'EUR' }, op);
  assert.ok(first.receipt.entityId);
  const replay = await f.run({ type: 'financeEntry.record', scope: 'pessoal', accountId: null, flow: 'out', amountCents: 450, date: '2030-02-15', description: 'Café [Fictício]', categoryId: f.food, payee: '', tags: [], notes: '', currency: 'EUR' }, op);
  assert.equal(replay.receipt.replayed, true, 'idempotente');
  assert.equal(replay.receipt.entityId, first.receipt.entityId);
  // nenhum saldo de conta é alterado
  assert.equal(await f.balance(), 100000, 'saldo da conta permanece intacto');
  // o orçamento (realizado) enxerga o gasto uma única vez
  assert.equal(await f.realized(f.food), 450, 'realizado conta o gasto sem conta');
  // overview: total inclui a saída, mas o saldo de conta não a contabiliza
  const ov = await f.overview();
  const eur = ov.totals.find((x) => x.currency === 'EUR');
  assert.ok(eur);
  assert.equal(eur.realizedOutCents, 450);
  assert.equal(eur.balanceCents, 100000);
});

test('gasto sem conta e sem categoria fica identificado como sem conta e não classificado', async (t) => {
  const f = await fixture(t);
  await f.run({ type: 'financeEntry.record', scope: 'pessoal', accountId: null, flow: 'out', amountCents: 1000, date: '2030-02-15', description: 'Mercado [Fictício]', categoryId: null, payee: '', tags: [], notes: '', currency: 'EUR' });
  const pending = await f.query<{ movements: FinanceMovement[] }>({ view: 'unclassified' });
  const direct = pending.movements.find((m) => m.kind === 'direct');
  assert.ok(direct, 'movimento sem conta e sem categoria aparece na fila de não classificados');
  assert.equal(direct.accountId, null, 'exposto como sem conta');
  const ov = await f.overview();
  const eur = ov.totals.find((x) => x.currency === 'EUR');
  assert.ok(eur);
  assert.equal(eur.unclassifiedCount, 1);
  assert.equal(eur.realizedOutCents, 1000, 'o total inclui o gasto sem conta e sem categoria');
  assert.equal(eur.balanceCents, 100000);
});

test('com conta, a moeda deriva da conta; moeda conflitante é recusada', async (t) => {
  const f = await fixture(t);
  await f.run({ type: 'financeEntry.record', scope: 'pessoal', accountId: f.account, flow: 'out', amountCents: 200, date: '2030-02-15', description: 'Café [Fictício]', categoryId: f.food, payee: '', tags: [], notes: '' });
  assert.equal(await f.balance(), 100000 - 200, 'sem moeda declarada, usa a da conta');
  await assert.rejects(
    f.run({ type: 'financeEntry.record', scope: 'pessoal', accountId: f.account, flow: 'out', amountCents: 200, date: '2030-02-15', description: 'Café [Fictício]', categoryId: f.food, payee: '', tags: [], notes: '', currency: 'BRL' }),
    code('VALIDATION_ERROR'),
    'moeda conflitante com a conta é recusada',
  );
});
