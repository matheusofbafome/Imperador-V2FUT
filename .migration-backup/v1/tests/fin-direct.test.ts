// FIN-01..05 — lançamento direto, classificação, regras, divisão e vínculo extrato × título. Dados [Fictício]; banco temporário.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command, FinanceAccount, FinanceBudgetLine, FinanceImportMapping, FinanceImportPreview, FinanceMovement, FinanceObligation, FinanceOverview } from '@imperador/contracts';
import { DomainError, parseFinanceCommand } from '@imperador/domain';
import { createStore } from '../apps/api/src/store';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const mapping: FinanceImportMapping = { delimiter: ';', hasHeader: true, dateColumn: 0, descriptionColumn: 1, amountColumn: 2, externalIdColumn: null, invertSign: false };
const clock = () => new Date('2030-02-15T10:00:00Z');

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-fin-direct-'));
  // A migração 047 pode ainda não estar registrada no store: aplica-a (idempotente, sem mexer na versão) antes do uso.
  await (await createStore({ dataDir: directory, clock })).close();
  const raw = await PGlite.create(join(directory, 'postgres'));
  await raw.exec((await readFile(new URL('../database/047_fin_lancamento_direto.sql', import.meta.url), 'utf8')).replace(/UPDATE schema_version[^\n]*\n?/, ''));
  await raw.close();
  const store = await createStore({ dataDir: directory, clock });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-fin-direct-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID()) => store.execute(owner, { operationId, command });
  const query = <T>(input: Record<string, unknown>) => store.queryFinance(owner, 'pessoal', input) as Promise<T>;
  const account = (await run({ type: 'financeAccount.create', scope: 'pessoal', name: 'Conta [Fictício]', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'EUR', openingCents: 100000, openingDate: '2029-10-01' })).receipt.entityId;
  const food = (await run({ type: 'financeCategory.create', scope: 'pessoal', name: 'Café [Fictício]', nature: 'expense' })).receipt.entityId;
  const home = (await run({ type: 'financeCategory.create', scope: 'pessoal', name: 'Casa [Fictício]', nature: 'expense' })).receipt.entityId;
  const salary = (await run({ type: 'financeCategory.create', scope: 'pessoal', name: 'Salário [Fictício]', nature: 'income' })).receipt.entityId;
  const balance = async () => (await query<{ account: FinanceAccount }>({ view: 'account', id: account })).account.balanceCents;
  const lines = () => query<FinanceBudgetLine[]>({ view: 'budgets', month: '2030-02', currency: 'EUR' });
  const realized = async (id: string) => (await lines()).find((l) => l.categoryId === id)!.realizedCents;
  const entry = (extra: Record<string, unknown> = {}) =>
    ({ type: 'financeEntry.record', scope: 'pessoal', accountId: account, flow: 'out', amountCents: 450, date: '2030-02-15', description: 'Café [Fictício]', categoryId: food, payee: '', tags: [], notes: '', ...extra }) as Command;
  const importCsv = async (csv: string) => {
    const input = { accountId: account, fileName: 'extrato-ficticio.csv', csv, mapping };
    const preview = await query<FinanceImportPreview>({ view: 'importPreview', ...input });
    await run({ type: 'financeImport.confirm', scope: 'pessoal', ...input, previewToken: preview.previewToken, decisions: [] } as Command);
  };
  const unclassified = () => query<{ movements: FinanceMovement[]; suggestions: { movementId: string; categoryId: string }[]; rules: unknown[] }>({ view: 'unclassified' });
  const classify = (movementId: string, extra: Record<string, unknown> = {}, expectedVersion = 0) =>
    run({ type: 'financeMovement.classify', scope: 'pessoal', movementId, expectedVersion, categoryId: food, payee: '', tags: [], notes: '', treatment: 'normal', obligationId: null, projectId: null, splits: [], ...extra } as Command);
  return { store, run, query, account, food, home, salary, balance, lines, realized, entry, importCsv, unclassified, classify };
}

test('FIN-01: lançamento direto numa ação: saldo, orçamento, auditoria e idempotência', async (t) => {
  const f = await fixture(t);
  const op = randomUUID();
  const first = await f.run(f.entry(), op);
  const replay = await f.run(f.entry(), op);
  assert.equal(replay.receipt.replayed, true);
  assert.equal(replay.receipt.entityId, first.receipt.entityId);
  assert.equal(await f.balance(), 100000 - 450, 'saldo muda uma única vez');
  assert.equal(await f.realized(f.food), 450, 'orçamento enxerga o realizado sem título nem baixa manual');
  const account = await f.query<{ movements: FinanceMovement[] }>({ view: 'account', id: f.account });
  assert.equal(account.movements.filter((m) => m.kind === 'direct').length, 1);
  assert.equal(account.movements[0].classification?.categoryId, f.food);
  const income = await f.run(f.entry({ flow: 'in', amountCents: 200000, description: 'Salário [Fictício]', categoryId: f.salary }));
  assert.equal(await f.balance(), 100000 - 450 + 200000);
  assert.ok(income.receipt.entityId);
  await assert.rejects(f.run(f.entry({ categoryId: f.salary })), code('VALIDATION_ERROR'), 'categoria de receita não serve para saída');
  await assert.rejects(f.run(f.entry({ date: '2030-03-01' })), code('VALIDATION_ERROR'), 'data futura');
  await assert.rejects(f.run(f.entry({ date: '2029-01-01' })), code('VALIDATION_ERROR'), 'antes do saldo inicial');
  assert.throws(() => parseFinanceCommand({ ...(f.entry() as object), amountCents: 0 }), code('VALIDATION_ERROR'));
  // estorno também funciona sobre lançamento direto e desfaz saldo e orçamento
  await f.run({ type: 'financeMovement.reverse', scope: 'pessoal', movementId: first.receipt.entityId!, date: '2030-02-15', reason: 'Lançado por engano [Fictício]' });
  assert.equal(await f.realized(f.food), 0);
});

test('FIN-02/03: sem categoria fica identificado e conta; classificar depois move o realizado; extrato importado entra no orçamento', async (t) => {
  const f = await fixture(t);
  const loose = await f.run(f.entry({ categoryId: null, description: 'Mercado [Fictício]', amountCents: 1000 }));
  await f.importCsv('data;descricao;valor\n2030-02-10;PADARIA FICTICIA;-8,00\n2030-02-11;TRANSFERENCIA PROPRIA FICT;-50,00\n');
  const pending = await f.unclassified();
  assert.equal(pending.movements.length, 3, 'não classificados aparecem em lista própria');
  const overview = await f.query<FinanceOverview>({ view: 'overview', month: '2030-02' });
  assert.equal(overview.totals[0].unclassifiedCount, 3);
  assert.equal(overview.totals[0].realizedOutCents, 1000 + 800 + 5000, 'continuam nos totais mesmo sem categoria');
  const bakery = pending.movements.find((m) => m.description.startsWith('PADARIA'))!;
  const own = pending.movements.find((m) => m.description.startsWith('TRANSFERENCIA'))!;
  assert.equal(await f.realized(f.food), 0);
  await f.classify(bakery.id, { payee: 'Padaria Fictícia', tags: ['pão'] });
  assert.equal(await f.realized(f.food), 800, 'extrato importado classificado entra no orçamento uma vez');
  // transferência entre contas próprias não vira despesa
  await f.classify(own.id, { categoryId: null, treatment: 'transfer' });
  assert.equal(await f.realized(f.food), 800);
  assert.equal((await f.query<FinanceOverview>({ view: 'overview', month: '2030-02' })).totals[0].realizedOutCents, 1000 + 800, 'transferência própria sai do realizado externo');
  // reclassificar exige a versão atual
  await assert.rejects(f.classify(bakery.id, { categoryId: f.home }, 0), code('VERSION_CONFLICT'));
  await f.classify(bakery.id, { categoryId: f.home }, 1);
  assert.equal(await f.realized(f.food), 0);
  assert.equal(await f.realized(f.home), 800);
  assert.equal((await f.unclassified()).movements.length, 1);
  void loose;
});

test('FIN-04: lote, divisão, regras reutilizáveis; sugestão não é classificação', async (t) => {
  const f = await fixture(t);
  await f.importCsv('data;descricao;valor\n2030-02-10;CAFE CENTRAL 01;-4,50\n2030-02-11;CAFE CENTRAL 02;-5,50\n2030-02-12;SUPERMERCADO FICT;-60,00\n2030-02-13;EMPRESA FICT SALARIO;2000,00\n');
  const { movements } = await f.unclassified();
  const by = (prefix: string) => movements.find((m) => m.description.startsWith(prefix))!;
  const rule = await f.run({ type: 'financeRule.save', scope: 'pessoal', ruleId: null, expectedVersion: 0, matchType: 'contains', pattern: 'cafe central', categoryId: f.food, payee: 'Café Central' });
  // regra com categoria de despesa nunca sugere para uma entrada
  await f.run({ type: 'financeRule.save', scope: 'pessoal', ruleId: null, expectedVersion: 0, matchType: 'contains', pattern: 'salario', categoryId: f.food, payee: '' });
  const after = await f.unclassified();
  assert.equal(after.suggestions.length, 2, 'só as duas linhas do café casam');
  assert.ok(after.suggestions.every((s) => s.categoryId === f.food));
  assert.equal(await f.realized(f.food), 0, 'sugestão não altera relatórios');
  assert.equal(after.movements.length, 4, 'e não retira da fila');
  await assert.rejects(f.run({ type: 'financeRule.save', scope: 'pessoal', ruleId: null, expectedVersion: 0, matchType: 'contains', pattern: 'CAFÉ  central', categoryId: f.food, payee: '' }), code('DEPENDENCY_CONFLICT'), 'padrão equivalente');
  // aplicar em lote só o que o usuário confirmou
  await f.run({ type: 'financeMovement.classifyBatch', scope: 'pessoal', movementIds: after.suggestions.map((s) => s.movementId), categoryId: f.food });
  assert.equal(await f.realized(f.food), 1000);
  await assert.rejects(f.run({ type: 'financeMovement.classifyBatch', scope: 'pessoal', movementIds: [by('EMPRESA').id], categoryId: f.food }), code('VALIDATION_ERROR'), 'despesa × receita');
  // divisão: soma exata
  const market = by('SUPERMERCADO');
  await assert.rejects(f.classify(market.id, { categoryId: null, splits: [{ categoryId: f.food, amountCents: 1000 }, { categoryId: f.home, amountCents: 4000 }] }), code('VALIDATION_ERROR'));
  await f.classify(market.id, { categoryId: null, splits: [{ categoryId: f.food, amountCents: 1000 }, { categoryId: f.home, amountCents: 5000 }] });
  assert.equal(await f.realized(f.food), 2000);
  assert.equal(await f.realized(f.home), 5000);
  // regra: edição com versão e exclusão
  await f.run({ type: 'financeRule.save', scope: 'pessoal', ruleId: rule.receipt.entityId!, expectedVersion: 1, matchType: 'starts', pattern: 'cafe', categoryId: f.food, payee: '' });
  await f.run({ type: 'financeRule.delete', scope: 'pessoal', ruleId: rule.receipt.entityId!, expectedVersion: 2 });
  assert.equal((await f.unclassified()).rules.length, 1, 'resta apenas a regra de salário');
});

test('FIN-05: extrato liga a título aberto (parcial) sem segunda saída; estorno reabre o título', async (t) => {
  const f = await fixture(t);
  const ob = (await f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'pay', description: 'Aluguel [Fictício]', amountCents: 80000, currency: 'EUR', dueDate: '2030-02-20', competence: null, categoryId: f.home, projectIds: [] })).receipt.entityId!;
  await f.importCsv('data;descricao;valor\n2030-02-14;PGTO ALUGUEL PARCIAL;-300,00\n');
  const line = (await f.unclassified()).movements[0];
  const before = await f.balance();
  await f.classify(line.id, { categoryId: null, obligationId: ob, notes: 'Parcela parcial do aluguel [Fictício]' });
  const o = (await f.query<{ obligation: FinanceObligation }>({ view: 'obligation', id: ob })).obligation;
  assert.equal(o.settledCents, 30000);
  assert.equal(o.remainingCents, 50000);
  assert.equal(o.status, 'partial');
  assert.equal(await f.balance(), before, 'saldo não muda: o movimento importado já era a saída');
  assert.equal(await f.realized(f.home), 30000, 'realizado uma vez; comprometido só o restante');
  const line2 = (await f.lines()).find((l) => l.categoryId === f.home)!;
  assert.equal(line2.committedCents, 50000);
  assert.equal((await f.unclassified()).movements.length, 0);
  // não excede o restante nem aceita sentido contrário
  await f.importCsv('data;descricao;valor\n2030-02-15;PGTO GRANDE;-900,00\n2030-02-15;ENTRADA FICT;10,00\n');
  const rest = (await f.unclassified()).movements;
  await assert.rejects(f.classify(rest.find((m) => m.flow === 'out')!.id, { categoryId: null, obligationId: ob }), code('INVALID_STATE'));
  await assert.rejects(f.classify(rest.find((m) => m.flow === 'in')!.id, { categoryId: null, obligationId: ob }), code('VALIDATION_ERROR'));
  // estorno do movimento reabre o título
  await f.run({ type: 'financeMovement.reverse', scope: 'pessoal', movementId: line.id, date: '2030-02-15', reason: 'Extrato errado [Fictício]' });
  assert.equal((await f.query<{ obligation: FinanceObligation }>({ view: 'obligation', id: ob })).obligation.settledCents, 0);
});

test('FIN-02: categorias iniciais são opcionais e o comando é idempotente por conteúdo', async (t) => {
  const f = await fixture(t);
  const book = () => f.query<{ categories: { name: string }[] }>({ view: 'book' });
  const n0 = (await book()).categories.length;
  await f.run({ type: 'financeCategory.seed', scope: 'pessoal' });
  const n1 = (await book()).categories.length;
  assert.ok(n1 > n0 + 5);
  await f.run({ type: 'financeCategory.seed', scope: 'pessoal' });
  assert.equal((await book()).categories.length, n1, 'segunda chamada não duplica');
});

test('FIN-07/08: título sugerido só quando único (valor igual não basta); disponível e excesso no orçamento', async (t) => {
  const f = await fixture(t);
  const mk = (description: string) => f.run({ type: 'financeObligation.create', scope: 'pessoal', direction: 'pay', description, amountCents: 20000, currency: 'EUR', dueDate: '2030-02-16', competence: null, categoryId: f.home, projectIds: [] });
  const one = (await mk('Internet [Fictício]')).receipt.entityId!;
  await f.importCsv('data;descricao;valor\n2030-02-15;DEBITO INTERNET;-200,00\n');
  type Pending = { obligationMatches: { obligationId: string | null; candidates: number }[]; movements: FinanceMovement[] };
  let pending = await f.query<Pending>({ view: 'unclassified' });
  assert.deepEqual(pending.obligationMatches.map((m) => [m.obligationId, m.candidates]), [[one, 1]]);
  assert.equal((await f.realized(f.home)), 0, 'sugerir não concilia');
  await mk('Seguro [Fictício]');
  pending = await f.query<Pending>({ view: 'unclassified' });
  assert.deepEqual(pending.obligationMatches.map((m) => [m.obligationId, m.candidates]), [[null, 2]], 'ambíguo: sem escolha automática');
  await f.run({ type: 'financeBudget.save', scope: 'pessoal', categoryId: f.home, month: '2030-02', currency: 'EUR', amountCents: 30000, expectedVersion: 0 });
  const line = (await f.lines()).find((l) => l.categoryId === f.home)!;
  assert.equal(line.committedCents, 40000);
  assert.equal(line.availableCents, 0);
  assert.equal(line.excessCents, 10000);
});
