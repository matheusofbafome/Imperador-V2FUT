// FIN-10 — transferência entre moedas com valores de origem/destino, taxa efetiva e tarifa; cotações observadas. Dados [Fictício].
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Command, FinanceMovement, FinanceOverview } from '@imperador/contracts';
import { DomainError, parseFinanceCommand } from '@imperador/domain';
import { finFixture } from './fin-fixture';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;

test('FIN-10: transferência EUR→BRL grava as duas moedas, a taxa efetiva e a tarifa; estorno desfaz tudo', async (t) => {
  const f = await finFixture(t);
  const eur = await f.account('EUR', 100000);
  const brl = await f.account('BRL', 0, 'Conta BRL [Fictício]');
  const transfer = (extra: Record<string, unknown> = {}) =>
    ({ type: 'financeTransfer.record', scope: 'pessoal', fromAccountId: eur, toAccountId: brl, date: '2030-02-10', amountCents: 20000, description: 'Câmbio [Fictício]', destinationCents: 120000, feeCents: 500, ...extra }) as Command;
  assert.throws(() => parseFinanceCommand(transfer({ destinationCents: 0 })), code('VALIDATION_ERROR'));
  await assert.rejects(f.run(transfer({ destinationCents: undefined })), code('VALIDATION_ERROR'), 'entre moedas exige o valor de destino');
  const done = await f.run(transfer());
  assert.equal(await f.balance(eur), 100000 - 20000 - 500, 'origem perde valor + tarifa');
  assert.equal(await f.balance(brl), 120000, 'destino recebe o valor na própria moeda');
  const overview = await f.query<FinanceOverview>({ view: 'overview', month: '2030-02' });
  assert.deepEqual(overview.rates, [{ fromCurrency: 'EUR', toCurrency: 'BRL', rateMicros: 6_000_000, date: '2030-02-10', transferId: done.receipt.entityId }]);
  const moves = (await f.query<{ movements: FinanceMovement[] }>({ view: 'account', id: eur })).movements.filter((m) => m.kind === 'transfer');
  assert.equal(moves.length, 2, 'perna de saída e tarifa na origem');
  await f.run({ type: 'financeMovement.reverse', scope: 'pessoal', movementId: moves[0].id, date: '2030-02-11', reason: 'Teste [Fictício]' });
  assert.equal(await f.balance(eur), 100000);
  assert.equal(await f.balance(brl), 0);
  assert.deepEqual((await f.query<FinanceOverview>({ view: 'overview', month: '2030-02' })).rates, [], 'transferência estornada não é cotação');
});

test('FIN-10: mesma moeda continua igual; destino diferente do valor é recusado; não há taxa inventada', async (t) => {
  const f = await finFixture(t);
  const a = await f.account('EUR');
  const b = await f.account('EUR', 0, 'Outra EUR [Fictício]');
  const base = { type: 'financeTransfer.record', scope: 'pessoal', fromAccountId: a, toAccountId: b, date: '2030-02-10', amountCents: 5000, description: '' } as const;
  await assert.rejects(f.run({ ...base, destinationCents: 4000 } as Command), code('VALIDATION_ERROR'));
  await f.run({ ...base, feeCents: 100 } as Command);
  assert.equal(await f.balance(a), 100000 - 5100);
  assert.equal(await f.balance(b), 5000);
  assert.deepEqual((await f.query<FinanceOverview>({ view: 'overview', month: '2030-02' })).rates, []);
});

test('FIN-11: cenário usa lançamentos diretos sem duplicar com extrato e avisa dados insuficientes', async (t) => {
  const f = await finFixture(t);
  const acc = await f.account('EUR', 100000);
  const food = await f.category('Mercado [Fictício]');
  const entry = (date: string, amountCents: number) => ({ type: 'financeEntry.record', scope: 'pessoal', accountId: acc, flow: 'out', amountCents, date, description: 'Compra [Fictício]', categoryId: food, payee: '', tags: [], notes: '' }) as Command;
  await f.run(entry('2030-01-10', 10000));
  await f.run(entry('2030-01-20', 5000));
  const sim = () => f.query<{ assumptions: { directCount: number; duplicateDirectCount: number; insufficientData: boolean; monthsWithData: number }; gaps: string[] }>({ view: 'scenarioSimulate', currency: 'EUR', months: 3, adjustments: [] });
  const first = await sim();
  assert.equal(first.assumptions.directCount, 2);
  assert.equal(first.assumptions.insufficientData, true);
  assert.ok(first.gaps.some((g) => /Dados insuficientes/.test(g)));
  // O mesmo fato importado do extrato não conta em dobro: fica a linha importada.
  const csv = 'Data;Descrição;Valor\n10/01/2030;COMPRA EXTRATO [Fictício];-100,00\n';
  const mapping = { delimiter: ';', hasHeader: true, dateColumn: 0, descriptionColumn: 1, amountColumn: 2, externalIdColumn: null, invertSign: false } as const;
  const input = { accountId: acc, fileName: 'x.csv', csv, mapping };
  const preview = await f.query<{ previewToken: string }>({ view: 'importPreview', ...input });
  await f.run({ type: 'financeImport.confirm', scope: 'pessoal', ...input, previewToken: preview.previewToken, decisions: [] } as Command);
  const second = await sim();
  assert.equal(second.assumptions.duplicateDirectCount, 1);
  assert.equal(second.assumptions.directCount, 1);
});
