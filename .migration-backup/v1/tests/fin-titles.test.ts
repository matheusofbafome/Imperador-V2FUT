// FIN-09 — ajustar ocorrências futuras de série sem tocar as baixadas. Dados [Fictício].
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Command, FinanceObligation, FinanceSeries } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { finFixture } from './fin-fixture';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;

test('FIN-09: ajuste futuro altera só ocorrências sem baixa; parcelada não aceita novo valor', async (t) => {
  const f = await finFixture(t);
  const acc = await f.account('EUR');
  const rent = await f.category('Aluguel [Fictício]');
  const other = await f.category('Moradia [Fictício]');
  const created = await f.run({ type: 'financeSeries.create', scope: 'pessoal', mode: 'monthly', direction: 'pay', description: 'Aluguel [Fictício]', currency: 'EUR', monthlyCents: 50000, totalCents: null, count: 4, firstDueDate: '2030-02-20', categoryId: rent, projectIds: [] });
  const sid = created.receipt.entityId;
  const list = () => f.query<{ series: FinanceSeries; obligations: FinanceObligation[] }>({ view: 'series', id: sid });
  const first = (await list()).obligations[0];
  await f.run({ type: 'financeSettlement.record', scope: 'pessoal', obligationId: first.id, expectedVersion: first.version, accountId: acc, date: '2030-02-15', amountCents: 50000 });
  const series = (await list()).series;
  const adjust = (extra: Record<string, unknown> = {}) =>
    ({ type: 'financeSeries.adjustFuture', scope: 'pessoal', seriesId: sid, expectedVersion: series.version, from: '2030-02-15', amountCents: 55000, description: 'Aluguel novo [Fictício]', categoryId: other, ...extra }) as Command;
  await assert.rejects(f.run(adjust({ from: '2030-01-01' })), code('VALIDATION_ERROR'));
  await f.run(adjust());
  const after = (await list()).obligations;
  assert.equal(after[0].amountCents, 50000, 'baixada preservada');
  assert.equal(after[0].description, 'Aluguel [Fictício]');
  assert.deepEqual(after.slice(1).map((o) => [o.amountCents, o.description, o.categoryId]), [1, 2, 3].map(() => [55000, 'Aluguel novo [Fictício]', other]));
  await assert.rejects(f.run(adjust()), code('VERSION_CONFLICT'), 'versão antiga');
  const inst = (await f.run({ type: 'financeSeries.create', scope: 'pessoal', mode: 'installments', direction: 'pay', description: 'TV [Fictício]', currency: 'EUR', monthlyCents: null, totalCents: 30000, count: 3, firstDueDate: '2030-03-10', categoryId: rent, projectIds: [] })).receipt.entityId;
  const v = (await f.query<{ series: FinanceSeries }>({ view: 'series', id: inst })).series.version;
  await assert.rejects(f.run(adjust({ seriesId: inst, expectedVersion: v })), code('INVALID_STATE'));
  await f.run(adjust({ seriesId: inst, expectedVersion: v, amountCents: null }));
});

test('Classificar: divisão em três partes com projeto, etiquetas e observação', async (t) => {
  const f = await finFixture(t);
  const acc = await f.account('EUR');
  const [a, b, c] = [await f.category('A [Fictício]'), await f.category('B [Fictício]'), await f.category('C [Fictício]')];
  const moved = await f.run({ type: 'financeEntry.record', scope: 'pessoal', accountId: acc, flow: 'out', amountCents: 10000, date: '2030-02-10', description: 'Compra grande [Fictício]', categoryId: null, payee: '', tags: [], notes: '' } as Command);
  const classify = (splits: unknown[]) => f.run({ type: 'financeMovement.classify', scope: 'pessoal', movementId: moved.receipt.entityId, expectedVersion: 1, categoryId: null, payee: 'Loja [Fictício]', tags: ['casa', 'natal'], notes: 'Três itens', treatment: 'normal', obligationId: null, projectId: null, splits } as Command);
  await assert.rejects(classify([{ categoryId: a, amountCents: 5000 }, { categoryId: b, amountCents: 3000 }, { categoryId: c, amountCents: 1000 }]), code('VALIDATION_ERROR'), 'soma diferente do total');
  await classify([{ categoryId: a, amountCents: 5000 }, { categoryId: b, amountCents: 3000 }, { categoryId: c, amountCents: 2000 }]);
});
