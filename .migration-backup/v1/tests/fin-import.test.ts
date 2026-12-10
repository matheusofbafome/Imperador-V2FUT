// FIN-06 — importação OFX/QIF/Latin-1, colunas de débito/crédito e mapeamento reutilizável. Dados [Fictício].
import assert from 'node:assert/strict';
import test from 'node:test';
import type { FinanceImportMapping } from '@imperador/contracts';
import { DomainError, decodeStatementBytes, detectCsvDelimiter, detectStatementFormat, parseImportMapping, parseOfx, parseQif, statementLines } from '@imperador/domain';

const base: FinanceImportMapping = { delimiter: ';', hasHeader: true, dateColumn: 0, descriptionColumn: 1, amountColumn: 2, externalIdColumn: null, invertSign: false };
const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;

const OFX_SGML = `OFXHEADER:100
DATA:OFXSGML
CHARSET:1252

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>EUR
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20300105120000[-3:BRT]<TRNAMT>-45.90<FITID>FIT-001<NAME>Mercado [Fictício]<MEMO>Compra &amp; cartão
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20300106<TRNAMT>1200,50<FITID>FIT-002<NAME>Salário [Fictício]
</BANKTRANLIST>
<LEDGERBAL><BALAMT>1154.60<DTASOF>20300106</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test('FIN-06: OFX (SGML) vira linhas com identificador externo, moeda e saldo declarado', () => {
  const file = parseOfx(OFX_SGML);
  assert.equal(file.meta.currency, 'EUR');
  assert.equal(file.meta.balanceCents, 115460);
  assert.equal(file.meta.balanceDate, '2030-01-06');
  const parsed = statementLines(OFX_SGML, { ...base, format: 'ofx' });
  assert.equal(parsed.lines.length, 2);
  assert.deepEqual(parsed.lines.map((l) => [l.date, l.amountCents, l.externalId, l.error]), [
    ['2030-01-05', -4590, 'FIT-001', null],
    ['2030-01-06', 120050, 'FIT-002', null],
  ]);
  assert.equal(parsed.lines[0].description, 'Mercado [Fictício] - Compra & cartão');
  assert.throws(() => parseOfx('isto não é ofx'), code('VALIDATION_ERROR'));
});

test('FIN-06: OFX com valor ilegível fica como linha inválida, nunca descartado em silêncio', () => {
  const broken = OFX_SGML.replace('-45.90', '4x5');
  const parsed = statementLines(broken, { ...base, format: 'ofx' });
  assert.equal(parsed.lines.length, 2);
  assert.match(parsed.lines[0].error ?? '', /Valor inválido/);
});

test('FIN-06: QIF com data mês/dia e ano de dois dígitos', () => {
  const qif = `!Type:Bank\nD12/31'29\nT-10.50\nPPadaria [Fictício]\n^\nD01/05/2030\nT1,250.00\nMDevolução\n^\n`;
  assert.deepEqual(parseQif(qif).meta.format, 'qif');
  const parsed = statementLines(qif, { ...base, format: 'qif' });
  assert.deepEqual(parsed.lines.map((l) => [l.date, l.amountCents, l.description]), [
    ['2029-12-31', -1050, 'Padaria [Fictício]'],
    ['2030-01-05', 125000, 'Devolução'],
  ]);
  const dmy = statementLines(qif, { ...base, format: 'qif', dateOrder: 'dmy' });
  assert.match(dmy.lines[0].error ?? '', /Data inválida/, 'mês 31 não existe em dia/mês/ano: erro explícito');
});

test('FIN-06: colunas separadas de débito e crédito', () => {
  const csv = 'Data;Histórico;Débito;Crédito\n05/01/2030;Luz [Fictício];80,00;\n06/01/2030;Pix recebido [Fictício];;300,00\n07/01/2030;Duplo [Fictício];1,00;2,00\n';
  const mapping = parseImportMapping({ ...base, amountColumn: null, debitColumn: 2, creditColumn: 3 });
  const parsed = statementLines(csv, mapping);
  assert.deepEqual(parsed.lines.map((l) => l.amountCents), [-8000, 30000, null]);
  assert.match(parsed.lines[2].error ?? '', /Débito e crédito/);
  assert.throws(() => parseImportMapping({ ...base, amountColumn: 2, debitColumn: 2, creditColumn: 3 }), code('VALIDATION_ERROR'));
  assert.throws(() => parseImportMapping({ ...base, amountColumn: null }), code('VALIDATION_ERROR'));
  assert.throws(() => parseImportMapping({ ...base, amountColumn: null, debitColumn: 2 }), code('VALIDATION_ERROR'));
});

test('FIN-06: Latin-1 é decodificado sem perder acentos; UTF-8 inválido não passa despercebido', () => {
  const latin1 = Uint8Array.from([...'Descrição;'].map((c) => c.charCodeAt(0) & 0xff));
  const auto = decodeStatementBytes(latin1);
  assert.equal(auto.encoding, 'latin1');
  assert.equal(auto.text, 'Descrição;');
  assert.equal(decodeStatementBytes(new TextEncoder().encode('Descrição')).encoding, 'utf-8');
  assert.throws(() => decodeStatementBytes(latin1, 'utf-8'), code('VALIDATION_ERROR'));
});

test('FIN-06: detecção de formato e separador, e data em outras ordens', () => {
  assert.equal(detectStatementFormat('extrato.OFX', ''), 'ofx');
  assert.equal(detectStatementFormat('x.txt', '!Type:Bank\nD1/1/2030'), 'qif');
  assert.equal(detectStatementFormat('x.csv', 'a;b'), 'csv');
  assert.equal(detectCsvDelimiter('a;b;c,d'), ';');
  assert.equal(detectCsvDelimiter('a,b,c'), ',');
  assert.equal(detectCsvDelimiter('a\tb'), 'tab');
  const parsed = statementLines('Data;Descrição;Valor\n2030/01/05;X [Fictício];1,00\n', { ...base, dateOrder: 'ymd' });
  assert.equal(parsed.lines[0].date, '2030-01-05');
  assert.equal(statementLines('Data;D;V\n01/05/2030;X;1,00\n', { ...base, dateOrder: 'mdy' }).lines[0].date, '2030-01-05');
});

// ---------- API (banco temporário) ----------
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import type { TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command, FinanceAccount, FinanceImportPreview } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

const clock = () => new Date('2030-02-15T10:00:00Z');
async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-fin-import-'));
  await (await createStore({ dataDir: directory, clock })).close();
  const raw = await PGlite.create(join(directory, 'postgres'));
  // 048 ainda pode não estar registrada no store: aplica-a (idempotente) sem alterar a versão.
  for (const file of ['048_fin_importacao_cambio.sql', '054_fin_linha_original.sql']) await raw.exec((await readFile(new URL(`../database/${file}`, import.meta.url), 'utf8')).replace(/UPDATE schema_version[^\n]*\n?/, ''));
  await raw.close();
  const store = await createStore({ dataDir: directory, clock });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-fin-import-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
  const query = <T>(input: Record<string, unknown>) => store.queryFinance(owner, 'pessoal', input) as Promise<T>;
  const account = (await run({ type: 'financeAccount.create', scope: 'pessoal', name: 'Conta [Fictício]', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'EUR', openingCents: 100000, openingDate: '2029-10-01' })).receipt.entityId;
  return { run, query, account };
}

test('FIN-06/07: OFX é importado, mapeamento fica salvo na conta e o saldo do extrato é conferido', async (t) => {
  const f = await fixture(t);
  const mapping: FinanceImportMapping = { ...base, format: 'ofx' };
  const input = { accountId: f.account, fileName: 'extrato-ficticio.ofx', csv: OFX_SGML, mapping };
  const preview = await f.query<FinanceImportPreview>({ view: 'importPreview', ...input });
  assert.equal(preview.counts.new, 2);
  assert.equal(preview.meta?.currency, 'EUR');
  // saldo inicial 1000,00 − 45,90 + 1200,50 = 2154,60; o arquivo declara 1154,60: divergência de 1000,00 visível.
  assert.equal(preview.balanceCheck?.source, 'file');
  assert.equal(preview.balanceCheck?.projectedCents, 215460);
  assert.equal(preview.balanceCheck?.matches, false);
  assert.equal(preview.balanceCheck?.differenceCents, -100000);
  const user = await f.query<FinanceImportPreview>({ view: 'importPreview', ...input, statementBalanceCents: 215460, statementBalanceDate: '2030-01-06' });
  assert.equal(user.balanceCheck?.matches, true);
  assert.equal(user.balanceCheck?.source, 'user');
  assert.equal(await f.query({ view: 'importMapping', accountId: f.account }), null);
  await f.run({ type: 'financeImport.confirm', scope: 'pessoal', ...input, previewToken: preview.previewToken, decisions: [], rememberMapping: true } as Command);
  const saved = await f.query<{ mapping: FinanceImportMapping; fileName: string }>({ view: 'importMapping', accountId: f.account });
  assert.equal(saved.mapping.format, 'ofx');
  assert.equal(saved.fileName, 'extrato-ficticio.ofx');
  const balance = (await f.query<{ account: FinanceAccount }>({ view: 'account', id: f.account })).account.balanceCents;
  assert.equal(balance, 215460);
  // Reimportar o mesmo OFX: identificadores externos já importados viram duplicata.
  const again = await f.query<FinanceImportPreview>({ view: 'importPreview', ...input });
  assert.equal(again.counts.duplicate, 2);
  assert.equal(again.balanceCheck?.matches, false);
});
