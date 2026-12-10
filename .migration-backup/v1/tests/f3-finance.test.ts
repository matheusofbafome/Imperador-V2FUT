// F3 — importação/conciliação de extrato CSV e cenários: regras puras e fluxo no store (dados [Fictício], banco temporário).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import type {
  Command,
  FinanceAccount,
  FinanceImportBatch,
  FinanceImportMapping,
  FinanceImportPreview,
  FinanceMovement,
  FinanceScenario,
  FinanceScenarioProjection,
} from '@imperador/contracts';
import {
  DomainError,
  FINANCE_CSV_MAX_CHARS,
  parseCsv,
  parseFinanceCommand,
  parseScenarioDefinition,
  parseStatementAmount,
  parseStatementDate,
  projectScenario,
  statementLines,
} from '@imperador/domain';
import { createStore } from '../apps/api/src/store';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const mapping: FinanceImportMapping = { delimiter: ';', hasHeader: true, dateColumn: 0, descriptionColumn: 1, amountColumn: 2, externalIdColumn: null, invertSign: false };

test('CSV: aspas, separadores, BOM, valores BR e datas DD/MM/AAAA por texto (sem ponto flutuante)', () => {
  assert.deepEqual(parseCsv('﻿a;"b;c";"d ""e"""\r\n1;2;3\n\n', ';'), [
    ['a', 'b;c', 'd "e"'],
    ['1', '2', '3'],
  ]);
  assert.deepEqual(parseCsv('x\ty', 'tab'), [['x', 'y']]);
  assert.throws(() => parseCsv('"aberto;1', ';'), code('VALIDATION_ERROR'));
  assert.equal(parseStatementAmount('1.234,56'), 123456);
  assert.equal(parseStatementAmount('-1.234,56'), -123456);
  assert.equal(parseStatementAmount('R$ 10,00'), 1000);
  assert.equal(parseStatementAmount('(10,50)'), -1050);
  assert.equal(parseStatementAmount('10,00-'), -1000);
  assert.equal(parseStatementAmount('1,234.56'), 123456);
  assert.equal(parseStatementAmount('0,10') + parseStatementAmount('0,20'), 30);
  assert.throws(() => parseStatementAmount('1,234'), code('VALIDATION_ERROR'));
  assert.equal(parseStatementDate('05/02/2030'), '2030-02-05');
  assert.equal(parseStatementDate('2030-02-05'), '2030-02-05');
  assert.equal(parseStatementDate('31/02/2030'), null);
  assert.equal(parseStatementDate('2/2/30'), null);
  const parsed = statementLines(
    'Data;Histórico;Valor\n05/02/2030;Café [Fictício];-4,50\n05/02/2030;Café [Fictício];-4,50\n99/99/2030;X;1,00\n06/02/2030;;1,00\n06/02/2030;Zero;0,00',
    mapping,
  );
  assert.deepEqual(parsed.columns, ['Data', 'Histórico', 'Valor']);
  assert.equal(parsed.lines[0].line, 2, 'número da linha conta o cabeçalho');
  assert.notEqual(parsed.lines[0].identity, parsed.lines[1].identity, 'linhas idênticas no mesmo arquivo são lançamentos distintos');
  assert.deepEqual(parsed.lines.slice(2).map((l) => Boolean(l.error)), [true, true, true]);
  assert.throws(() => statementLines('a;b', { ...mapping, amountColumn: 5 }), code('VALIDATION_ERROR'));
  assert.throws(() => statementLines('x'.repeat(FINANCE_CSV_MAX_CHARS + 1), mapping), code('VALIDATION_ERROR'));
  assert.throws(
    () => parseFinanceCommand({ type: 'financeImport.confirm', scope: 'pessoal', accountId: randomUUID(), fileName: 'a.csv', csv: 'a', mapping: { ...mapping, amountColumn: 0 }, previewToken: 'f'.repeat(64), decisions: [] }),
    code('VALIDATION_ERROR'),
    'uma coluna não tem dois significados',
  );
});

test('cenários: projeção determinística em centavos, corte por categoria, despesa recorrente e receita extra', () => {
  const cat = randomUUID();
  const definition = parseScenarioDefinition({
    currency: 'EUR',
    months: 3,
    adjustments: [
      { kind: 'categoryCut', categoryId: cat, percent: 33 },
      { kind: 'expense', description: 'Academia [Fictício]', amountCents: 5000, recurring: true, startMonth: '2030-03' },
      { kind: 'income', description: 'Bônus [Fictício]', amountCents: 20000, recurring: false, startMonth: '2030-02' },
    ],
  });
  const p = projectScenario({
    definition,
    startMonth: '2030-02',
    startBalanceCents: 100000,
    obligations: [
      { direction: 'pay', categoryId: cat, dueDate: '2030-01-20', remainingCents: 1001 },
      { direction: 'pay', categoryId: cat, dueDate: '2030-03-10', remainingCents: 10000 },
      { direction: 'receive', categoryId: randomUUID(), dueDate: '2030-04-01', remainingCents: 30000 },
    ],
    variableInCents: 0,
    variableOutCents: 1000,
  });
  assert.deepEqual(p.months.map((m) => m.month), ['2030-02', '2030-03', '2030-04']);
  // Fev: vencido entra no 1º mês; corte de 33% arredonda para baixo o centavo cortado (1001 → 671).
  assert.equal(p.months[0].baselineOutCents, 2001);
  assert.equal(p.months[0].scenarioOutCents, 1000 + 1001 - 330);
  assert.equal(p.months[0].scenarioInCents, 20000);
  assert.equal(p.months[1].scenarioOutCents, 1000 + 6700 + 5000);
  assert.equal(p.months[2].scenarioInCents, 30000);
  assert.equal(p.months[2].baselineBalanceCents, 100000 - 2001 - 11000 + 30000 - 1000);
  assert.ok(p.months.every((m) => Number.isSafeInteger(m.scenarioBalanceCents)));
  assert.equal(p.endDifferenceCents, p.months[2].scenarioBalanceCents - p.months[2].baselineBalanceCents);
  assert.throws(() => parseScenarioDefinition({ currency: 'EUR', months: 121, adjustments: [] }), code('VALIDATION_ERROR'));
  assert.throws(() => parseScenarioDefinition({ currency: 'EUR', months: 3, adjustments: [{ kind: 'income', description: 'x', amountCents: 10.5, recurring: false, startMonth: '2030-02' }] }), code('VALIDATION_ERROR'));
  assert.throws(
    () => parseScenarioDefinition({ currency: 'EUR', months: 3, adjustments: [{ kind: 'categoryCut', categoryId: cat, percent: 10 }, { kind: 'categoryCut', categoryId: cat, percent: 20 }] }),
    code('VALIDATION_ERROR'),
  );
});

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-f3-finance-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2030-02-15T10:00:00Z') });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-f3-finance-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID(), source?: 'atena') =>
    source ? store.execute(owner, { operationId, command }, { source: 'atena', actorId: 'agent:atena' } as never) : store.execute(owner, { operationId, command });
  const query = <T>(input: Record<string, unknown>) => store.queryFinance(owner, 'pessoal', input) as Promise<T>;
  const account = (
    await run({ type: 'financeAccount.create', scope: 'pessoal', name: 'Conta [Fictício]', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'EUR', openingCents: 100000, openingDate: '2030-01-01' })
  ).receipt.entityId;
  const expense = (await run({ type: 'financeCategory.create', scope: 'pessoal', name: 'Mercado [Fictício]', nature: 'expense' })).receipt.entityId;
  const accountOf = async () => (await query<{ account: FinanceAccount; movements: FinanceMovement[] }>({ view: 'account', id: account }));
  return { store, run, query, account, expense, accountOf };
}

const CSV = [
  'Data;Descrição;Valor',
  '03/02/2030;Supermercado Fictício;-1.234,56',
  '04/02/2030;Salário [Fictício];3.000,00',
  '10/02/2030;Aluguel fictício;-800,00',
  '20/02/2030;Futuro;-1,00',
  '31/12/2029;Antes da abertura;-1,00',
  'xx;Inválida;1,00',
].join('\n');

test('importação: prévia sem gravar → confirmação idempotente numa transação → reenvio vira duplicado', async (t) => {
  const f = await fixture(t);
  const input = { accountId: f.account, fileName: 'extrato-ficticio.csv', csv: CSV, mapping };
  const before = await f.store.getState(f.store.owner.id, 'pessoal');
  const preview = await f.query<FinanceImportPreview>({ view: 'importPreview', ...input });
  assert.deepEqual(preview.counts, { new: 3, duplicate: 0, conflict: 0, invalid: 3 });
  assert.equal(preview.lines[0].amountCents, -123456);
  assert.equal(preview.lines[0].defaultAction, 'import');
  assert.match(preview.lines[3].message!, /futura/);
  assert.match(preview.lines[4].message!, /saldo inicial/);
  assert.equal((await f.store.getState(f.store.owner.id, 'pessoal')).revision, before.revision, 'prévia não grava nada');
  assert.equal((await f.accountOf()).movements.length, 0);

  const operationId = randomUUID();
  const command: Command = { type: 'financeImport.confirm', scope: 'pessoal', ...input, previewToken: preview.previewToken, decisions: [{ line: 4, action: 'ignore', movementId: null }] };
  const result = await f.run(command as Command, operationId);
  const replay = await f.run(command as Command, operationId);
  assert.equal(replay.receipt.replayed, true, 'mesma chave, um efeito');
  const { account, movements } = await f.accountOf();
  assert.equal(movements.length, 2);
  assert.ok(movements.every((m) => m.kind === 'statement'));
  assert.equal(account.balanceCents, 100000 - 123456 + 300000);
  const batches = await f.query<FinanceImportBatch[]>({ view: 'imports' });
  assert.deepEqual([batches[0].id, batches[0].importedCount, batches[0].ignoredCount, batches[0].reconciledCount], [result.receipt.entityId, 2, 1, 0]);

  // Reenvio do mesmo arquivo: tudo duplicado (inclusive a linha ignorada), padrão ignorar.
  const again = await f.query<FinanceImportPreview>({ view: 'importPreview', ...input });
  assert.deepEqual(again.counts, { new: 0, duplicate: 3, conflict: 0, invalid: 3 });
  assert.ok(again.lines.filter((l) => l.status === 'duplicate').every((l) => l.defaultAction === 'ignore'));
  // A prévia antiga ficou obsoleta.
  await assert.rejects(f.run({ ...command, decisions: [] } as Command), code('VERSION_CONFLICT'));
  // Conta arquivada ou de outro âmbito não importa.
  await assert.rejects(f.store.queryFinance(f.store.owner.id, 'profissional', { view: 'importPreview', ...input }), code('NOT_FOUND'));
});

test('conflitos: casa com baixa manual (conciliar sem duplicar saldo) e mesma data/valor com outra descrição', async (t) => {
  const f = await fixture(t);
  const obligation = (
    await f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'pay', description: 'Conta de luz [Fictício]', amountCents: 12000, currency: 'EUR', dueDate: '2030-02-10', competence: null, categoryId: f.expense, projectIds: [] })
  ).receipt.entityId;
  await f.run({ type: 'financeSettlement.record', scope: 'pessoal', obligationId: obligation, expectedVersion: 1, accountId: f.account, date: '2030-02-10', amountCents: 12000 });
  const settlement = (await f.accountOf()).movements[0];
  const csv = 'Data;Descrição;Valor;Id\n11/02/2030;ENERGIA SA;-120,00;A1\n12/02/2030;Padaria;-5,00;A2';
  const input = { accountId: f.account, fileName: 'luz.csv', csv, mapping: { ...mapping, externalIdColumn: 3 } };
  const preview = await f.query<FinanceImportPreview>({ view: 'importPreview', ...input });
  const conflict = preview.lines[0];
  assert.equal(conflict.status, 'conflict');
  assert.equal(conflict.defaultAction, null, 'conflito exige decisão');
  assert.deepEqual(conflict.allowed, ['reconcile', 'import', 'ignore']);
  assert.equal(conflict.candidates[0].movementId, settlement.id);
  const base = { type: 'financeImport.confirm' as const, scope: 'pessoal' as const, ...input, previewToken: preview.previewToken };
  await assert.rejects(f.run({ ...base, decisions: [] } as Command), code('VALIDATION_ERROR'), 'sem decisão no conflito');
  await assert.rejects(f.run({ ...base, decisions: [{ line: 2, action: 'reconcile', movementId: randomUUID() }] } as Command), code('VALIDATION_ERROR'), 'só candidatos da prévia');
  await assert.rejects(f.run({ ...base, decisions: [{ line: 3, action: 'reconcile', movementId: settlement.id }, { line: 2, action: 'ignore', movementId: null }] } as Command), code('VALIDATION_ERROR'));
  const saved = await f.run({ ...base, decisions: [{ line: 2, action: 'reconcile', movementId: settlement.id }] } as Command);
  const { account, movements } = await f.accountOf();
  assert.equal(account.balanceCents, 100000 - 12000 - 500, 'conciliar não duplica o débito');
  assert.equal(movements.filter((m) => m.kind === 'statement').length, 1);
  assert.equal((await f.query<FinanceImportBatch[]>({ view: 'imports' }))[0].reconciledCount, 1);
  assert.equal(saved.receipt.source, 'user');

  // O identificador externo já importado é duplicado; mesma data/valor com outra descrição é conflito sem conciliação.
  const next = await f.query<FinanceImportPreview>({
    view: 'importPreview',
    ...input,
    csv: 'Data;Descrição;Valor;Id\n12/02/2030;Padaria renomeada;-5,00;A2\n12/02/2030;Farmácia;-5,00;B9',
  });
  assert.equal(next.lines[0].status, 'duplicate');
  assert.equal(next.lines[1].status, 'conflict');
  assert.deepEqual(next.lines[1].allowed, ['import', 'ignore']);
  assert.equal(next.lines[1].candidates[0].origin, 'imported');
  // Baixa já conciliada não volta a ser sugerida como candidata manual (só aparece como linha importada).
  const third = await f.query<FinanceImportPreview>({ view: 'importPreview', ...input, csv: 'Data;Descrição;Valor;Id\n11/02/2030;Outra energia;-120,00;C1' });
  assert.equal(third.lines[0].status, 'conflict');
  assert.deepEqual(third.lines[0].candidates.map((c) => [c.origin, c.movementId]), [['imported', settlement.id]]);
  const fourth = await f.query<FinanceImportPreview>({ view: 'importPreview', ...input, csv: 'Data;Descrição;Valor;Id\n10/02/2030;Outra energia;-120,00;C2' });
  assert.equal(fourth.lines[0].status, 'new');
});

test('cenários: simular não grava; salvar, listar, ler projeção, excluir com versão e origem auditada', async (t) => {
  const f = await fixture(t);
  await f.run({ type: 'financeSeries.create', scope: 'pessoal', mode: 'monthly', direction: 'pay', description: 'Feira [Fictício]', currency: 'EUR', monthlyCents: 30000, totalCents: null, count: 6, firstDueDate: '2030-02-20', categoryId: f.expense, projectIds: [] });
  const definition = { currency: 'EUR', months: 4, adjustments: [{ kind: 'categoryCut', categoryId: f.expense, percent: 50 }, { kind: 'income', description: 'Freela [Fictício]', amountCents: 10000, recurring: true, startMonth: '2030-03' }] };
  const revision = (await f.store.getState(f.store.owner.id, 'pessoal')).revision;
  const projection = await f.query<FinanceScenarioProjection>({ view: 'scenarioSimulate', ...definition });
  assert.equal(projection.startMonth, '2030-02');
  assert.equal(projection.startBalanceCents, 100000);
  assert.equal(projection.months[0].baselineOutCents, 30000);
  assert.equal(projection.months[0].scenarioOutCents, 15000);
  assert.equal(projection.months[3].scenarioBalanceCents, 100000 - 4 * 15000 + 3 * 10000);
  assert.equal(projection.endDifferenceCents, 4 * 15000 + 3 * 10000);
  assert.equal((await f.store.getState(f.store.owner.id, 'pessoal')).revision, revision, 'simular não grava');
  await assert.rejects(f.query({ view: 'scenarioSimulate', ...definition, adjustments: [{ kind: 'categoryCut', categoryId: randomUUID(), percent: 5 }] }), code('VALIDATION_ERROR'));

  const created = await f.run({ type: 'financeScenario.create', scope: 'pessoal', name: 'Aperto [Fictício]', ...definition } as Command, randomUUID(), 'atena');
  assert.equal(created.receipt.source, 'atena');
  await assert.rejects(f.run({ type: 'financeScenario.create', scope: 'pessoal', name: 'aperto [fictício]', ...definition } as Command), code('DEPENDENCY_CONFLICT'));
  const list = await f.query<FinanceScenario[]>({ view: 'scenarios' });
  assert.deepEqual(list.map((s) => [s.name, s.version, s.adjustments.length]), [['Aperto [Fictício]', 1, 2]]);
  const read = await f.query<{ scenario: FinanceScenario; projection: FinanceScenarioProjection }>({ view: 'scenario', id: created.receipt.entityId });
  assert.deepEqual(read.projection, projection);
  await assert.rejects(f.run({ type: 'financeScenario.delete', scope: 'pessoal', scenarioId: created.receipt.entityId, expectedVersion: 2 }), code('VERSION_CONFLICT'));
  await f.run({ type: 'financeScenario.delete', scope: 'pessoal', scenarioId: created.receipt.entityId, expectedVersion: 1 });
  assert.deepEqual(await f.query({ view: 'scenarios' }), []);
  const movements = (await f.accountOf()).movements;
  assert.equal(movements.length, 0, 'cenário nunca gera lançamento real');
});
