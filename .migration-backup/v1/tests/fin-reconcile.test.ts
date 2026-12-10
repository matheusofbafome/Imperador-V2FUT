// FIN-05/07 — estados de conciliação derivados, associação manual com justificativa e prévia de importação com títulos abertos.
// Dados [Fictício]; banco temporário (PGlite). Nenhuma migração nova: tudo é leitura derivada + justificativa em Observações.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Command, FinanceImportMapping, FinanceImportPreview, FinanceObligation, FinanceReconciliation } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { finFixture } from './fin-fixture';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const mapping: FinanceImportMapping = { delimiter: ';', hasHeader: true, dateColumn: 0, descriptionColumn: 1, amountColumn: 2, externalIdColumn: null, invertSign: false };

test('FIN-07: estados de conciliação derivados (pendente, divergente, não classificado)', async (t) => {
  const f = await finFixture(t);
  const account = await f.account('EUR');
  const cat = await f.category('Casa', 'expense');
  const ob = (
    await f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'pay', description: 'Aluguel [Fictício]', amountCents: 80000, currency: 'EUR', dueDate: '2030-02-20', competence: null, categoryId: cat, projectIds: [] })
  ).receipt.entityId!;
  const entry = (extra: Record<string, unknown>) =>
    f.run({ type: 'financeEntry.record', scope: 'pessoal', accountId: account, flow: 'out', amountCents: 80000, date: '2030-02-15', description: 'Avulso [Fictício]', categoryId: null, payee: '', tags: [], notes: '', ...extra });
  // pendente com sugestão única (valor igual ao total/restante)
  const suggested = (await entry({ description: 'Aluguel integral [Fictício]' })).receipt.entityId!;
  // divergente: mesmo sentido e moeda, mas acima do restante
  const divergent = (await entry({ amountCents: 90000, description: 'Acima do restante [Fictício]' })).receipt.entityId!;
  // não classificado: sentido oposto (receita sem título de receber)
  const unclassified = (await entry({ flow: 'in', amountCents: 5000, description: 'Recebido [Fictício]' })).receipt.entityId!;
  const rec = await f.query<FinanceReconciliation>({ view: 'reconciliation' });
  const byId = (id: string) => rec.items.find((i) => i.movementId === id)!;
  assert.equal(byId(suggested).state, 'pending');
  assert.equal(byId(suggested).obligationId, ob, 'sugestão única preenchida, sem associação automática');
  assert.equal(byId(divergent).state, 'divergent');
  assert.equal(byId(unclassified).state, 'unclassified');
});

test('FIN-07: associação manual fora da sugestão exige justificativa; a sugestão única não exige', async (t) => {
  const f = await finFixture(t);
  const account = await f.account('EUR');
  const cat = await f.category('Casa', 'expense');
  const ob1 = (
    await f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'pay', description: 'Aluguel [Fictício]', amountCents: 80000, currency: 'EUR', dueDate: '2030-02-20', competence: null, categoryId: cat, projectIds: [] })
  ).receipt.entityId!;
  const ob2 = (
    await f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'pay', description: 'Internet [Fictício]', amountCents: 20000, currency: 'EUR', dueDate: '2030-02-15', competence: null, categoryId: cat, projectIds: [] })
  ).receipt.entityId!;
  const entry = (extra: Record<string, unknown>) =>
    f.run({ type: 'financeEntry.record', scope: 'pessoal', accountId: account, flow: 'out', amountCents: 30000, date: '2030-02-15', description: 'Avulso [Fictício]', categoryId: null, payee: '', tags: [], notes: '', ...extra });
  const classify = (movementId: string, extra: Record<string, unknown> = {}) =>
    f.run({ type: 'financeMovement.classify', scope: 'pessoal', movementId, expectedVersion: 1, categoryId: null, payee: '', tags: [], notes: '', treatment: 'normal', obligationId: null, projectId: null, splits: [], ...extra } as Command);
  // manual (30000 < 80000 restante): sem justificativa → recusa
  const partial = (await entry({ description: 'Parcial [Fictício]' })).receipt.entityId!;
  await assert.rejects(classify(partial, { obligationId: ob1 }), code('VALIDATION_ERROR'), 'associação manual sem justificativa');
  await classify(partial, { obligationId: ob1, notes: 'Parcela combinada [Fictício]' });
  assert.equal((await f.query<{ obligation: FinanceObligation }>({ view: 'obligation', id: ob1 })).obligation.settledCents, 30000);
  // sugestão única (20000 === restante de ob2): não exige justificativa
  const full = (await entry({ amountCents: 20000, description: 'Internet integral [Fictício]' })).receipt.entityId!;
  await classify(full, { obligationId: ob2 });
  assert.equal((await f.query<{ obligation: FinanceObligation }>({ view: 'obligation', id: ob2 })).obligation.settledCents, 20000);
});

test('FIN-05: prévia de importação apresenta títulos abertos compatíveis, sem associação automática', async (t) => {
  const f = await finFixture(t);
  const account = await f.account('EUR');
  const cat = await f.category('Casa', 'expense');
  const ob = (
    await f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'pay', description: 'Aluguel [Fictício]', amountCents: 80000, currency: 'EUR', dueDate: '2030-02-20', competence: null, categoryId: cat, projectIds: [] })
  ).receipt.entityId!;
  const csv = 'data;descricao;valor\n2030-02-14;PGTO ALUGUEL PARCIAL;-300,00\n';
  const preview = await f.query<FinanceImportPreview>({ view: 'importPreview', accountId: account, fileName: 'extrato.csv', csv, mapping, matchWindowDays: 7 });
  const line = preview.lines.find((l) => l.amountCents === -30000)!;
  assert.ok(line.obligationCandidates.some((c) => c.obligationId === ob), 'título aberto aparece como candidato');
  await f.run({ type: 'financeImport.confirm', scope: 'pessoal', accountId: account, fileName: 'extrato.csv', csv, mapping, matchWindowDays: 7, previewToken: preview.previewToken, decisions: [] });
  assert.equal((await f.query<{ obligation: FinanceObligation }>({ view: 'obligation', id: ob })).obligation.settledCents, 0, 'prévia e confirmação nunca liquidam sozinhas');
});
