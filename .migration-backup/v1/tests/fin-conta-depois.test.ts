// FIN-01/02: movimento sem conta recebe conta depois, sem alterar o fato monetário; estorno e moeda coerentes.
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
  const directory = await mkdtemp(join(tmpdir(), 'imperador-fin-depois-'));
  const store = await createStore({ dataDir: directory, clock });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-fin-depois-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
  const query = <T>(input: Record<string, unknown>) => store.queryFinance(owner, 'pessoal', input) as Promise<T>;
  const create = async (name: string, currency: 'EUR' | 'BRL', openingDate = '2029-10-01') =>
    (await run({ type: 'financeAccount.create', scope: 'pessoal', name, institution: 'Banco Fictício', nickname: '', kind: 'checking', currency, openingCents: 100000, openingDate })).receipt.entityId;
  const eur = await create('Conta EUR [Fictício]', 'EUR');
  const brl = await create('Conta BRL [Fictício]', 'BRL');
  const food = (await run({ type: 'financeCategory.create', scope: 'pessoal', name: 'Café [Fictício]', nature: 'expense' })).receipt.entityId;
  const balance = async (id: string) => (await query<{ account: FinanceAccount }>({ view: 'account', id })).account.balanceCents;
  const movement = async (id: string) => (await query<{ movements: FinanceMovement[] }>({ view: 'unclassified' })).movements.find((m) => m.id === id);
  const realized = async () => (await query<FinanceBudgetLine[]>({ view: 'budgets', month: '2030-02', currency: 'EUR' })).find((l) => l.categoryId === food)!.realizedCents;
  const spend = async (extra: Record<string, unknown> = {}) =>
    (await run({ type: 'financeEntry.record', scope: 'pessoal', accountId: null, flow: 'out', amountCents: 450, date: '2030-02-15', description: 'Café [Fictício]', categoryId: food, payee: '', tags: [], notes: '', currency: 'EUR', ...extra } as Command)).receipt.entityId;
  const classify = (movementId: string, extra: Record<string, unknown> = {}) =>
    run({ type: 'financeMovement.classify', scope: 'pessoal', movementId, expectedVersion: 1, categoryId: food, payee: '', tags: [], notes: '', treatment: 'normal', obligationId: null, projectId: null, splits: [], ...extra } as Command);
  return { store, run, query, eur, brl, food, balance, movement, realized, spend, classify, overview: () => query<FinanceOverview>({ view: 'overview', month: '2030-02' }) };
}

test('atribuir conta depois move o saldo, mas não o valor, a data, a moeda nem o realizado', async (t) => {
  const f = await fixture(t);
  const id = await f.spend({ categoryId: null });
  const before = await f.movement(id);
  assert.ok(before && before.accountId === null);
  assert.equal(await f.balance(f.eur), 100000);
  await f.classify(id, { categoryId: f.food, accountId: f.eur, expectedVersion: 1 });
  assert.equal(await f.balance(f.eur), 100000 - 450, 'o saldo da conta passa a refletir o gasto');
  assert.equal(await f.realized(), 450, 'o realizado não duplica nem some');
  const read = (await f.query<{ movements: FinanceMovement[] }>({ view: 'account', id: f.eur })) as unknown as { movements: FinanceMovement[] };
  const after = read.movements.find((m) => m.id === id)!;
  assert.deepEqual([after.amountCents, after.date, after.currency, after.flow, after.description], [450, '2030-02-15', 'EUR', 'out', 'Café [Fictício]']);
  assert.equal(after.accountId, f.eur);
});

test('atribuição recusa moeda diferente, conta já definida, estornado e comando com accountId nulo', async (t) => {
  const f = await fixture(t);
  const id = await f.spend();
  await assert.rejects(f.classify(id, { accountId: f.brl }), code('VALIDATION_ERROR'));
  assert.throws(() => parseFinanceCommand({ type: 'financeMovement.classify', scope: 'pessoal', movementId: id, expectedVersion: 0, accountId: null, categoryId: null, payee: '', tags: [], notes: '', treatment: 'normal', obligationId: null, projectId: null, splits: [] }), code('VALIDATION_ERROR'));
  await f.classify(id, { accountId: f.eur, expectedVersion: 1 });
  const other = (await f.run({ type: 'financeAccount.create', scope: 'pessoal', name: 'Outra EUR [Fictício]', institution: 'Outro Banco Fictício', nickname: '', kind: 'cash', currency: 'EUR', openingCents: 0, openingDate: '2029-10-01' })).receipt.entityId;
  await assert.rejects(f.classify(id, { accountId: other, expectedVersion: 2 }), code('INVALID_STATE'), 'conta definida não troca: estornar e lançar de novo');
  const reversed = await f.spend();
  await f.run({ type: 'financeMovement.reverse', scope: 'pessoal', movementId: reversed, date: '2030-02-15', reason: 'Lançado por engano [Fictício]' } as Command);
  await assert.rejects(f.classify(reversed, { accountId: f.eur, expectedVersion: 1 }), code('INVALID_STATE'), 'estornado não recebe conta');
});

test('moeda sem conta própria entra no total; conta com data de abertura posterior é recusada', async (t) => {
  const f = await fixture(t);
  await f.spend({ currency: 'USD', amountCents: 700 });
  const usd = (await f.overview()).totals.find((x) => x.currency === 'USD');
  assert.ok(usd, 'total em USD existe mesmo sem conta em USD');
  assert.equal(usd.realizedOutCents, 700);
  assert.equal(usd.unassignedCount, 1);
  const late = (await f.run({ type: 'financeAccount.create', scope: 'pessoal', name: 'Tardia [Fictício]', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'EUR', openingCents: 0, openingDate: '2030-02-10' })).receipt.entityId;
  const id = await f.spend({ date: '2030-02-05' });
  await assert.rejects(f.classify(id, { accountId: late, expectedVersion: 1 }), code('VALIDATION_ERROR'));
  const eur = (await f.overview()).totals.find((x) => x.currency === 'EUR')!;
  assert.equal(eur.unassignedCount, 1);
  assert.ok(await f.movement(id), 'com categoria e sem conta, ainda aparece em Classificar');
  await f.classify(id, { accountId: f.eur, expectedVersion: 1 });
  assert.equal(((await f.overview()).totals.find((x) => x.currency === 'EUR')!).unassignedCount, 0);
  assert.equal(await f.movement(id), undefined, 'com conta e categoria, sai de Classificar');
});
