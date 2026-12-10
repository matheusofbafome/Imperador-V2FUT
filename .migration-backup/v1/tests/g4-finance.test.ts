// G4 — Finanças: cenários sem dupla contagem, mês proporcional, planejamento avançado, janela de casamento e desfazer lote.
// Dados [Fictício], banco temporário (mkdtemp); nunca toca private/.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Command, FinanceAccount, FinanceImportBatch, FinanceImportMapping, FinanceImportPreview, FinanceMovement, FinanceScenarioProjection } from '@imperador/contracts';
import {
  DomainError,
  convertCents,
  currentMonthShare,
  matchStatementsToObligations,
  parseFinanceCommand,
  parseMatchWindow,
  parseScenarioDefinition,
  projectScenario,
} from '@imperador/domain';
import { createStore } from '../apps/api/src/store';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const mapping: FinanceImportMapping = { delimiter: ';', hasHeader: true, dateColumn: 0, descriptionColumn: 1, amountColumn: 2, externalIdColumn: null, invertSign: false };

test('regras puras: casamento extrato × título, mês proporcional, câmbio declarado em inteiros e validação', () => {
  const excluded = matchStatementsToObligations(
    [
      { id: 's1', flow: 'out', amountCents: 8000, date: '2030-01-11' },
      { id: 's2', flow: 'out', amountCents: 8000, date: '2030-01-12' },
      { id: 's3', flow: 'in', amountCents: 8000, date: '2030-01-10' },
      { id: 's4', flow: 'out', amountCents: 999, date: '2030-01-10' },
    ],
    [{ id: 'o1', direction: 'pay', amountCents: 8000, dueDate: '2030-01-10' }],
    7,
  );
  assert.deepEqual([...excluded], ['s1'], 'cada título casa com um único lançamento, mesmo sentido e valor');
  assert.deepEqual(currentMonthShare('2030-02-15'), { remainingDays: 14, daysInMonth: 28 });
  assert.equal(convertCents(10000, 5_400_000), 54000);
  assert.equal(convertCents(1, 500_000), 1, 'meio arredonda para longe do zero');
  assert.equal(convertCents(-1, 500_000), -1);
  assert.equal(parseMatchWindow(undefined), 3);
  assert.throws(() => parseMatchWindow(16), code('VALIDATION_ERROR'));
  assert.equal(parseScenarioDefinition({ currency: 'EUR', months: 120, adjustments: [] }).months, 120);
  assert.throws(() => parseScenarioDefinition({ currency: 'EUR', months: 121, adjustments: [] }), code('VALIDATION_ERROR'));
  const planning = { basis: 'accrual', exchangeRates: [{ currency: 'BRL', rateMicros: 180_000, declaredOn: '2030-02-01' }], sensitivityPercent: 10 };
  assert.deepEqual(parseScenarioDefinition({ currency: 'EUR', months: 2, adjustments: [], planning }).planning, planning);
  assert.throws(
    () => parseScenarioDefinition({ currency: 'EUR', months: 2, adjustments: [], planning: { ...planning, exchangeRates: [{ currency: 'EUR', rateMicros: 1, declaredOn: '2030-02-01' }] } }),
    code('VALIDATION_ERROR'),
    'a moeda do cenário não recebe câmbio',
  );
  assert.throws(() => parseScenarioDefinition({ currency: 'EUR', months: 2, adjustments: [], planning: { ...planning, sensitivityPercent: 51 } }), code('VALIDATION_ERROR'));
  const undo = parseFinanceCommand({ type: 'financeImport.undo', scope: 'pessoal', batchId: randomUUID(), date: '2030-02-15', reason: 'Arquivo errado [Fictício]' });
  assert.equal(undo?.type, 'financeImport.undo');
});

test('projeção: primeiro mês proporcional, competência separada do caixa e faixas de sensibilidade', () => {
  const cat = randomUUID();
  const p = projectScenario({
    definition: { currency: 'EUR', months: 2, adjustments: [], planning: { basis: 'accrual', exchangeRates: [], sensitivityPercent: 10 } },
    startMonth: '2030-02',
    startBalanceCents: 100000,
    obligations: [{ direction: 'pay', categoryId: cat, dueDate: '2030-03-05', competence: '2030-02', remainingCents: 10000 }],
    variableInCents: 28000,
    variableOutCents: 0,
    currentMonth: { remainingDays: 14, daysInMonth: 28 },
  });
  assert.equal(p.months[0].baselineInCents, 14000, 'média proporcional aos dias restantes');
  assert.equal(p.months[1].baselineInCents, 28000);
  assert.equal(p.months[0].baselineOutCents, 0, 'caixa pelo vencimento');
  assert.equal(p.months[1].baselineOutCents, 10000);
  assert.deepEqual(p.months[0].competence, { inCents: 14000, outCents: 10000, resultCents: 4000 }, 'competência pelo mês declarado');
  assert.deepEqual(p.months[1].competence, { inCents: 28000, outCents: 0, resultCents: 28000 });
  assert.equal(p.months[0].pessimisticBalanceCents, 100000 + 12600);
  assert.equal(p.months[0].optimisticBalanceCents, 100000 + 15400);
  assert.ok(p.months[1].pessimisticBalanceCents! < p.months[1].scenarioBalanceCents);
});

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-g4-finance-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2030-02-15T10:00:00Z') });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-g4-finance-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID()) => store.execute(owner, { operationId, command });
  const query = <T>(input: Record<string, unknown>) => store.queryFinance(owner, 'pessoal', input) as Promise<T>;
  const account = (
    await run({ type: 'financeAccount.create', scope: 'pessoal', name: 'Conta [Fictício]', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'EUR', openingCents: 100000, openingDate: '2029-10-01' })
  ).receipt.entityId;
  const expense = (await run({ type: 'financeCategory.create', scope: 'pessoal', name: 'Casa [Fictício]', nature: 'expense' })).receipt.entityId;
  const accountOf = () => query<{ account: FinanceAccount; movements: FinanceMovement[] }>({ view: 'account', id: account });
  const importCsv = async (csv: string, extra: Record<string, unknown> = {}) => {
    const input = { accountId: account, fileName: 'extrato-ficticio.csv', csv, mapping, ...extra };
    const preview = await query<FinanceImportPreview>({ view: 'importPreview', ...input });
    const result = await run({ type: 'financeImport.confirm', scope: 'pessoal', ...input, previewToken: preview.previewToken, decisions: [] } as Command);
    return { preview, batchId: result.receipt.entityId };
  };
  return { store, run, query, account, expense, accountOf, importCsv };
}

test('desfazer lote: estorna todos os movimentos, audita, libera reimportação e recusa repetição', async (t) => {
  const f = await fixture(t);
  const { batchId } = await f.importCsv('Data;Descrição;Valor\n03/02/2030;Mercado [Fictício];-50,00\n04/02/2030;Reembolso [Fictício];20,00');
  assert.equal((await f.accountOf()).account.balanceCents, 100000 - 5000 + 2000);
  const command = { type: 'financeImport.undo', scope: 'pessoal', batchId, date: '2030-02-15', reason: 'Extrato da conta errada [Fictício]' } as Command;
  await assert.rejects(f.run({ ...command, date: '2030-02-16' } as Command), code('VALIDATION_ERROR'), 'sem estorno no futuro');
  const operationId = randomUUID();
  const done = await f.run(command, operationId);
  assert.equal((await f.run(command, operationId)).receipt.replayed, true, 'idempotente');
  assert.equal(done.receipt.source, 'user');
  const { account, movements } = await f.accountOf();
  assert.equal(account.balanceCents, 100000, 'saldo volta ao anterior');
  assert.equal(movements.filter((m) => m.kind === 'reversal').length, 2);
  const batch = (await f.query<FinanceImportBatch[]>({ view: 'imports' })).find((b) => b.id === batchId)!;
  assert.ok(batch.undoneAt);
  assert.equal(batch.undoReason, 'Extrato da conta errada [Fictício]');
  assert.equal(batch.undoSource, 'user');
  await assert.rejects(f.run(command), code('INVALID_STATE'), 'lote já desfeito');
  const again = await f.query<FinanceImportPreview>({ view: 'importPreview', accountId: f.account, fileName: 'x.csv', csv: 'Data;Descrição;Valor\n03/02/2030;Mercado [Fictício];-50,00', mapping });
  assert.equal(again.counts.new, 1, 'linhas de lote desfeito não contam como duplicadas');
});

test('desfazer lote: recusa movimento já estornado e lote com conciliação; janela de casamento configurável', async (t) => {
  const f = await fixture(t);
  const { batchId } = await f.importCsv('Data;Descrição;Valor\n03/02/2030;Mercado [Fictício];-50,00');
  const movement = (await f.accountOf()).movements.find((m) => m.kind === 'statement')!;
  await f.run({ type: 'financeMovement.reverse', scope: 'pessoal', movementId: movement.id, date: '2030-02-15', reason: 'Individual [Fictício]' });
  await assert.rejects(f.run({ type: 'financeImport.undo', scope: 'pessoal', batchId, date: '2030-02-15', reason: 'Lote [Fictício]' } as Command), code('INVALID_STATE'));

  const obligation = (
    await f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'pay', description: 'Luz [Fictício]', amountCents: 12000, currency: 'EUR', dueDate: '2030-02-01', competence: null, categoryId: f.expense, projectIds: [] })
  ).receipt.entityId;
  await f.run({ type: 'financeSettlement.record', scope: 'pessoal', obligationId: obligation, expectedVersion: 1, accountId: f.account, date: '2030-02-01', amountCents: 12000 });
  const csv = 'Data;Descrição;Valor\n08/02/2030;ENERGIA SA;-120,00';
  const input = { accountId: f.account, fileName: 'luz.csv', csv, mapping };
  const narrow = await f.query<FinanceImportPreview>({ view: 'importPreview', ...input });
  assert.equal(narrow.matchWindowDays, 3);
  assert.equal(narrow.lines[0].status, 'new', '7 dias fora da janela padrão');
  const wide = await f.query<FinanceImportPreview>({ view: 'importPreview', ...input, matchWindowDays: 7 });
  assert.equal(wide.lines[0].status, 'conflict');
  assert.notEqual(wide.previewToken, narrow.previewToken, 'a janela faz parte da prévia');
  const settlement = wide.lines[0].candidates[0].movementId!;
  const saved = await f.run({ type: 'financeImport.confirm', scope: 'pessoal', ...input, matchWindowDays: 7, previewToken: wide.previewToken, decisions: [{ line: 2, action: 'reconcile', movementId: settlement }] } as Command);
  assert.equal((await f.query<FinanceImportBatch[]>({ view: 'imports' })).find((b) => b.id === saved.receipt.entityId)!.matchWindowDays, 7);
  await assert.rejects(f.run({ type: 'financeImport.undo', scope: 'pessoal', batchId: saved.receipt.entityId, date: '2030-02-15', reason: 'Lote [Fictício]' } as Command), code('INVALID_STATE'), 'lote com conciliação');
});

test('cenário: extrato que casa com título não entra na média; premissas, câmbio declarado e lacunas visíveis', async (t) => {
  const f = await fixture(t);
  // Aluguel registrado como título (série) e também presente no extrato de janeiro: não pode contar duas vezes.
  await f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'pay', description: 'Aluguel jan [Fictício]', amountCents: 80000, currency: 'EUR', dueDate: '2030-01-10', competence: null, categoryId: f.expense, projectIds: [] });
  await f.importCsv('Data;Descrição;Valor\n11/01/2030;ALUGUEL;-800,00\n15/01/2030;Mercado [Fictício];-300,00\n20/01/2030;Salário [Fictício];3.100,00');
  const projection = await f.query<FinanceScenarioProjection>({ view: 'scenarioSimulate', currency: 'EUR', months: 2, adjustments: [] });
  assert.equal(projection.variableOutCents, 30000, 'só o mercado entra na média de saídas');
  assert.equal(projection.variableInCents, 310000);
  assert.equal(projection.assumptions?.excludedStatementCount, 1);
  assert.equal(projection.assumptions?.excludedStatementCents, 80000);
  assert.deepEqual(projection.assumptions?.currentMonth, { remainingDays: 14, daysInMonth: 28 });
  assert.equal(projection.months[0].baselineOutCents, 15000 + 80000, 'média proporcional + título vencido em aberto no primeiro mês');
  assert.ok(projection.notes?.some((n) => /não grava/.test(n)));

  await f.run({ type: 'financeAccount.create', scope: 'pessoal', name: 'Conta BR [Fictício]', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'BRL', openingCents: 100000, openingDate: '2030-01-01' });
  const without = await f.query<FinanceScenarioProjection>({ view: 'scenarioSimulate', currency: 'EUR', months: 2, adjustments: [] });
  assert.ok(without.gaps?.some((g) => /BRL sem câmbio/.test(g)), 'moeda sem taxa vira lacuna e não é somada');
  const planning = { basis: 'cash', exchangeRates: [{ currency: 'BRL', rateMicros: 180_000, declaredOn: '2030-02-14' }], sensitivityPercent: 5 };
  const withRate = await f.query<FinanceScenarioProjection>({ view: 'scenarioSimulate', currency: 'EUR', months: 120, adjustments: [], planning });
  assert.equal(withRate.startBalanceCents, without.startBalanceCents + 18000, 'conversão só pela taxa declarada');
  assert.equal(withRate.months.length, 120);
  assert.ok(withRate.months[0].pessimisticBalanceCents !== undefined);
  const revision = (await f.store.getState(f.store.owner.id, 'pessoal')).revision;
  const saved = await f.run({ type: 'financeScenario.create', scope: 'pessoal', name: 'Dez anos [Fictício]', currency: 'EUR', months: 120, adjustments: [], planning } as Command);
  const detail = await f.query<{ scenario: { planning?: unknown; months: number } }>({ view: 'scenario', id: saved.receipt.entityId });
  assert.deepEqual(detail.scenario.planning, planning);
  assert.equal((await f.store.getState(f.store.owner.id, 'pessoal')).revision, revision + 1, 'salvar cenário não movimenta caixa');
});
