// Item 4 — Financeiro: regras puras e fluxo completo no store (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Command, FinanceAccount, FinanceBook, FinanceBudgetLine, FinanceMovement, FinanceObligation, FinanceOverview } from '@imperador/contracts';
import {
  DomainError,
  formatCents,
  monthlyDate,
  parseFinanceCommand,
  parseMoneyText,
  seriesPreview,
  splitInstallments,
} from '@imperador/domain';
import { createStore } from '../apps/api/src/store';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;

test('dinheiro em centavos inteiros: parsing por texto, formatação e limites', () => {
  assert.equal(parseMoneyText('1.234,56'), 123456);
  assert.equal(parseMoneyText('1234.56'), 123456);
  assert.equal(parseMoneyText('10,5'), 1050);
  assert.equal(parseMoneyText('0,07'), 7);
  assert.equal(parseMoneyText('-10,00', { signed: true }), -1000);
  assert.throws(() => parseMoneyText('-1'), code('VALIDATION_ERROR'));
  assert.throws(() => parseMoneyText('1,234'), code('VALIDATION_ERROR'));
  assert.throws(() => parseMoneyText('abc'), code('VALIDATION_ERROR'));
  // 0.1 + 0.2 em ponto flutuante não aparece: tudo é inteiro.
  assert.equal(parseMoneyText('0,10') + parseMoneyText('0,20'), 30);
  assert.equal(formatCents(123456, 'EUR'), '€ 1.234,56');
  assert.equal(formatCents(-5, 'BRL'), '−R$ 0,05');
});

test('séries: âncora mensal, resíduo na última parcela e soma exata', () => {
  assert.deepEqual(splitInstallments(10000, 3), [3333, 3333, 3334]);
  assert.deepEqual(splitInstallments(3003, 3), [1001, 1001, 1001]);
  assert.equal(splitInstallments(100001, 7).reduce((a, b) => a + b, 0), 100001);
  assert.throws(() => splitInstallments(2, 3), code('VALIDATION_ERROR'));
  assert.equal(monthlyDate('2027-01-31', 1), '2027-02-28');
  assert.equal(monthlyDate('2028-01-31', 1), '2028-02-29');
  assert.equal(monthlyDate('2027-01-31', 2), '2027-03-31');
  assert.equal(monthlyDate('2027-11-30', 3), '2028-02-29');
  const preview = seriesPreview({ mode: 'monthly', monthlyCents: 5000, totalCents: null, count: 3, firstDueDate: '2027-01-31' });
  assert.deepEqual(preview.map((p) => p.dueDate), ['2027-01-31', '2027-02-28', '2027-03-31']);
});

test('parser fecha campos, moedas e modos; um campo nunca tem dois significados', () => {
  const base = {
    type: 'financeSeries.create',
    scope: 'pessoal',
    direction: 'pay',
    description: 'Curso fictício',
    currency: 'EUR',
    count: 3,
    firstDueDate: '2030-02-10',
    categoryId: randomUUID(),
    projectIds: [],
  };
  assert.ok(parseFinanceCommand({ ...base, mode: 'installments', monthlyCents: null, totalCents: 10000 }));
  assert.throws(() => parseFinanceCommand({ ...base, mode: 'installments', monthlyCents: 100, totalCents: 10000 }), code('VALIDATION_ERROR'));
  assert.throws(() => parseFinanceCommand({ ...base, mode: 'monthly', monthlyCents: 10.5, totalCents: null }), code('VALIDATION_ERROR'));
  assert.throws(() => parseFinanceCommand({ ...base, currency: 'GBP', mode: 'monthly', monthlyCents: 100, totalCents: null }), code('VALIDATION_ERROR'));
  assert.throws(() => parseFinanceCommand({ ...base, extra: 1, mode: 'monthly', monthlyCents: 100, totalCents: null }), code('VALIDATION_ERROR'));
  assert.equal(parseFinanceCommand({ type: 'task.create' }), null);
});

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-finance-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2030-02-15T10:00:00Z') });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-finance-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID()) => store.execute(owner, { operationId, command });
  const query = <T>(input: Record<string, unknown>, scope: 'pessoal' | 'profissional' = 'pessoal') =>
    store.queryFinance(owner, scope, input) as Promise<T>;
  const category = async (name: string, nature: 'expense' | 'income', scope: 'pessoal' | 'profissional' = 'pessoal') =>
    (await run({ type: 'financeCategory.create', scope, name, nature })).receipt.entityId;
  const account = async (name: string, currency: 'EUR' | 'BRL' = 'EUR', openingCents = 100000) =>
    (
      await run({
        type: 'financeAccount.create',
        scope: 'pessoal',
        name,
        institution: 'Banco Fictício',
        nickname: '',
        kind: 'checking',
        currency,
        openingCents,
        openingDate: '2030-01-01',
      })
    ).receipt.entityId;
  const obligation = async (id: string) => (await query<{ obligation: FinanceObligation; movements: FinanceMovement[] }>({ view: 'obligation', id }));
  const accountOf = async (id: string) => (await query<{ account: FinanceAccount }>({ view: 'account', id })).account;
  return { store, run, query, category, account, obligation, accountOf };
}

test('obrigação → baixa parcial → estorno imutável recompõe restante e saldo uma única vez', async (t) => {
  const f = await fixture(t);
  const expense = await f.category('Moradia fictícia', 'expense');
  const a = await f.account('Conta A');
  const created = await f.run({
    type: 'financeObligation.create',
    scope: 'pessoal',
    direction: 'pay',
    description: 'Aluguel fictício',
    amountCents: 10000,
    currency: 'EUR',
    dueDate: '2030-02-20',
    competence: null,
    categoryId: expense,
    projectIds: [],
  });
  const id = created.receipt.entityId;
  assert.equal((await f.accountOf(a)).balanceCents, 100000, 'criar título não mexe no caixa');
  let o = (await f.obligation(id)).obligation;
  const operationId = randomUUID();
  const settle = { type: 'financeSettlement.record', scope: 'pessoal', obligationId: id, expectedVersion: o.version, accountId: a, date: '2030-02-15', amountCents: 3000 } as const;
  await f.run(settle, operationId);
  const replay = await f.run(settle, operationId);
  assert.equal(replay.receipt.replayed, true, 'mesma chave tem um efeito');
  ({ obligation: o } = await f.obligation(id));
  assert.equal(o.remainingCents, 7000);
  assert.equal(o.status, 'partial');
  assert.equal((await f.accountOf(a)).balanceCents, 97000);
  await assert.rejects(f.run({ ...settle, expectedVersion: o.version - 1 }), code('VERSION_CONFLICT'));
  await assert.rejects(f.run({ ...settle, expectedVersion: o.version, amountCents: 7001 }), code('INVALID_STATE'));
  await assert.rejects(f.run({ ...settle, expectedVersion: o.version, date: '2030-02-16' }), code('VALIDATION_ERROR'));
  const movement = (await f.obligation(id)).movements[0];
  await f.run({ type: 'financeMovement.reverse', scope: 'pessoal', movementId: movement.id, date: '2030-02-15', reason: 'Lançado em duplicidade (fictício)' });
  const after = await f.obligation(id);
  assert.equal(after.obligation.remainingCents, 10000);
  assert.equal((await f.accountOf(a)).balanceCents, 100000);
  const original = after.movements.find((m) => m.id === movement.id)!;
  assert.equal(original.amountCents, 3000, 'o original não muda');
  assert.ok(original.reversedById);
  assert.equal(after.movements.filter((m) => m.kind === 'reversal').length, 1);
  await assert.rejects(
    f.run({ type: 'financeMovement.reverse', scope: 'pessoal', movementId: movement.id, date: '2030-02-15', reason: 'De novo' }),
    code('INVALID_STATE'),
  );
  await assert.rejects(
    f.run({ type: 'financeMovement.reverse', scope: 'pessoal', movementId: original.reversedById!, date: '2030-02-15', reason: 'Estornar o estorno' }),
    code('INVALID_STATE'),
  );
  // Moeda incompatível falha antes de gravar.
  const brl = await f.account('Conta BRL', 'BRL');
  await assert.rejects(
    f.run({ ...settle, accountId: brl, expectedVersion: after.obligation.version }),
    code('VALIDATION_ERROR'),
  );
  // Base da conta fica fixa depois do primeiro movimento ativo... e livre de novo quando só restam estornados.
  const acc = await f.accountOf(a);
  assert.equal(acc.baseLocked, false);
});

test('transferência em duas pernas muda as contas, não o consolidado, e o estorno desfaz as duas', async (t) => {
  const f = await fixture(t);
  const a = await f.account('Conta A');
  const b = await f.account('Conta B', 'EUR', 0);
  const r = await f.run({ type: 'financeTransfer.record', scope: 'pessoal', fromAccountId: a, toAccountId: b, date: '2030-02-10', amountCents: 2000, description: 'Reserva' });
  assert.equal((await f.accountOf(a)).balanceCents, 98000);
  assert.equal((await f.accountOf(b)).balanceCents, 2000);
  const overview = await f.query<FinanceOverview>({ view: 'overview', month: '2030-02' });
  const eur = overview.totals.find((x) => x.currency === 'EUR')!;
  assert.equal(eur.balanceCents, 100000);
  assert.equal(eur.realizedInCents + eur.realizedOutCents, 0, 'transferência não é receita nem despesa');
  assert.equal((await f.accountOf(a)).baseLocked, true);
  await assert.rejects(
    f.run({ type: 'financeAccount.update', scope: 'pessoal', accountId: a, expectedVersion: 1, name: 'Conta A', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'EUR', openingCents: 1, openingDate: '2030-01-01' }),
    code('INVALID_STATE'),
  );
  const legs = (await f.query<{ movements: FinanceMovement[] }>({ view: 'account', id: b })).movements;
  assert.equal(legs[0].transferId, r.receipt.entityId);
  await f.run({ type: 'financeMovement.reverse', scope: 'pessoal', movementId: legs[0].id, date: '2030-02-12', reason: 'Transferência desfeita' });
  assert.equal((await f.accountOf(a)).balanceCents, 100000);
  assert.equal((await f.accountOf(b)).balanceCents, 0);
  const brl = await f.account('Conta BRL', 'BRL');
  await assert.rejects(
    f.run({ type: 'financeTransfer.record', scope: 'pessoal', fromAccountId: a, toAccountId: brl, date: '2030-02-10', amountCents: 1, description: '' }),
    code('VALIDATION_ERROR'),
  );
});

test('parcelado gera ocorrências únicas; cancelar futuras preserva as baixadas; orçamento separa realizado e comprometido', async (t) => {
  const f = await fixture(t);
  const expense = await f.category('Educação fictícia', 'expense');
  const a = await f.account('Conta A');
  const series = await f.run({
    type: 'financeSeries.create',
    scope: 'pessoal',
    mode: 'installments',
    direction: 'pay',
    description: 'Curso fictício',
    currency: 'EUR',
    monthlyCents: null,
    totalCents: 10000,
    count: 3,
    firstDueDate: '2030-01-31',
    categoryId: expense,
    projectIds: [],
  });
  const detail = await f.query<{ series: { version: number }; obligations: FinanceObligation[] }>({ view: 'series', id: series.receipt.entityId });
  assert.deepEqual(detail.obligations.map((o) => [o.dueDate, o.amountCents, o.position]), [
    ['2030-01-31', 3333, 1],
    ['2030-02-28', 3333, 2],
    ['2030-03-31', 3334, 3],
  ]);
  assert.equal(detail.obligations[0].status, 'overdue');
  const feb = detail.obligations[1];
  await f.run({ type: 'financeSettlement.record', scope: 'pessoal', obligationId: feb.id, expectedVersion: feb.version, accountId: a, date: '2030-02-15', amountCents: 1000 });
  await assert.rejects(
    f.run({ type: 'financeObligation.update', scope: 'pessoal', obligationId: feb.id, expectedVersion: feb.version + 1, description: 'x', amountCents: 9999, dueDate: feb.dueDate, competence: null, categoryId: expense, projectIds: [] }),
    code('INVALID_STATE'),
  );
  await f.run({ type: 'financeBudget.save', scope: 'pessoal', categoryId: expense, month: '2030-02', currency: 'EUR', amountCents: 3000, expectedVersion: 0 });
  const lines = await f.query<FinanceBudgetLine[]>({ view: 'budgets', month: '2030-02', currency: 'EUR' });
  const line = lines.find((l) => l.categoryId === expense)!;
  assert.deepEqual([line.realizedCents, line.committedCents, line.projectedCents, line.marginCents], [1000, 2333, 3333, -333]);
  const review = (await f.query<FinanceOverview>({ view: 'overview', month: '2030-02' })).review.map((r) => r.kind).sort();
  assert.deepEqual(review, ['over_limit', 'overdue']);
  await f.run({ type: 'financeSeries.cancelFuture', scope: 'pessoal', seriesId: series.receipt.entityId, expectedVersion: detail.series.version, from: '2030-02-15' });
  const afterCancel = await f.query<{ obligations: FinanceObligation[] }>({ view: 'series', id: series.receipt.entityId });
  assert.deepEqual(afterCancel.obligations.map((o) => o.status), ['overdue', 'partial', 'cancelled']);
  await assert.rejects(
    f.run({ type: 'financeBudget.save', scope: 'pessoal', categoryId: expense, month: '2030-02', currency: 'EUR', amountCents: 1, expectedVersion: 0 }),
    code('VERSION_CONFLICT'),
  );
  // O calendário mostra os vencimentos ativos com o mesmo ID, sem cópias.
  const calendar = await f.store.getCalendar(f.store.owner.id, 'pessoal', '2030-02-01', '2030-03-31');
  const due = calendar.items.filter((i) => i.kind === 'finance_due');
  assert.deepEqual(due.map((i) => i.sourceId), [feb.id]);
});

test('âmbitos são livros separados; nomes equivalentes e categorias de natureza errada são recusados', async (t) => {
  const f = await fixture(t);
  const expense = await f.category('Saúde fictícia', 'expense');
  await assert.rejects(f.category('saude  ficticia', 'expense'), code('DEPENDENCY_CONFLICT'));
  await f.category('Saúde fictícia', 'income');
  const pro = await f.category('Fornecedores', 'expense', 'profissional');
  const book = await f.query<FinanceBook>({ view: 'book' }, 'profissional');
  assert.deepEqual(book.categories.map((c) => c.id), [pro]);
  await assert.rejects(
    f.run({ type: 'financeObligation.create', scope: 'profissional', direction: 'pay', description: 'x', amountCents: 1, currency: 'EUR', dueDate: '2030-02-20', competence: null, categoryId: expense, projectIds: [] }),
    code('NOT_FOUND'),
  );
  await assert.rejects(
    f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'receive', description: 'x', amountCents: 1, currency: 'EUR', dueDate: '2030-02-20', competence: null, categoryId: expense, projectIds: [] }),
    code('VALIDATION_ERROR'),
  );
  await assert.rejects(
    f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'pay', description: 'x', amountCents: 1, currency: 'EUR', dueDate: '2030-02-20', competence: null, categoryId: expense, projectIds: [randomUUID()] }),
    code('VALIDATION_ERROR'),
  );
});
