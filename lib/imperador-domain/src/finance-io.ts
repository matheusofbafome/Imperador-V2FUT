// F3 — regras puras de importação de extrato CSV e de cenários financeiros (centavos inteiros, sem I/O).
import type {
  Cents,
  FinanceCsvDelimiter,
  FinanceImportDecision,
  FinanceImportMapping,
  FinanceImportFormat,
  FinanceDateOrder,
  FinanceStatementMeta,
  FinanceTextEncoding,
  FinanceScenarioAdjustment,
  FinanceScenarioDefinition,
  FinanceScenarioMonth,
  FinanceScenarioProjection,
  FinanceCurrency,
  FinanceExchangeRate,
  FinanceScenarioPlanning,
} from '@imperador/contracts';
import { DomainError } from './index';
import { MAX_CENTS, parseMoneyText } from './finance';

function invalid(message: string): never {
  throw new DomainError('VALIDATION_ERROR', message);
}

/** Text limit for one CSV: keeps the JSON request well below the 512 KiB HTTP ceiling. */
export const FINANCE_CSV_MAX_CHARS = 200_000;
export const FINANCE_CSV_MAX_LINES = 2_000;
const MAX_COLUMNS = 60;

// ---------- CSV ----------
/** RFC 4180 style: quotes, doubled quotes, CRLF/LF, BOM. Never evaluates formulas or content. */
export function parseCsv(text: string, delimiter: FinanceCsvDelimiter): string[][] {
  const sep = delimiter === 'tab' ? '\t' : delimiter;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const pushRow = () => {
    row.push(field);
    field = '';
    if (row.length > MAX_COLUMNS) invalid(`O arquivo tem mais de ${MAX_COLUMNS} colunas por linha.`);
    if (!(row.length === 1 && row[0].trim() === '')) rows.push(row);
    row = [];
  };
  while (i < source.length) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field.trim() === '') {
      quoted = true;
      field = '';
      i += 1;
    } else if (ch === sep) {
      row.push(field);
      field = '';
      i += 1;
    } else if (ch === '\r' || ch === '\n') {
      pushRow();
      i += ch === '\r' && source[i + 1] === '\n' ? 2 : 1;
    } else {
      field += ch;
      i += 1;
    }
  }
  if (quoted) invalid('O arquivo tem aspas sem fechamento.');
  if (field !== '' || row.length) pushRow();
  return rows;
}

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** DD/MM/AAAA (também com - ou .) ou AAAA-MM-DD. Returns AAAA-MM-DD or null. */
function splitStatementDate(raw: string, order: FinanceDateOrder): [number, number, number] | null {
  const value = raw.trim();
  let y: number, m: number, d: number;
  const slashed = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})$/.exec(value);
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) || compact) {
    const iso = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(value)!;
    [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (slashed && order === 'ymd' && slashed[1].length === 4) [y, m, d] = [Number(slashed[1]), Number(slashed[2]), Number(slashed[3])];
  else if (slashed && slashed[3].length === 4 && slashed[1].length <= 2) {
    if (order === 'mdy') [m, d, y] = [Number(slashed[1]), Number(slashed[2]), Number(slashed[3])];
    else [d, m, y] = [Number(slashed[1]), Number(slashed[2]), Number(slashed[3])];
  } else return null;
  return [y, m, d];
}
export function parseStatementDate(raw: string, order: FinanceDateOrder = 'dmy'): string | null {
  const parts = splitStatementDate(raw, order);
  if (!parts) return null;
  const [y, m, d] = parts;
  if (y < 1900 || y > 9999 || m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
/** Distinguishes a well-formed date that does not exist on the calendar (31/02) from an unreadable format. */
export function statementDateProblem(raw: string, order: FinanceDateOrder = 'dmy'): 'calendar' | 'format' {
  const parts = splitStatementDate(raw, order);
  if (!parts) return 'format';
  const [y, m, d] = parts;
  return y >= 1900 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? 'calendar' : 'format';
}
/** "1.234,56", "-1.234,56", "R$ 1.234,56", "(10,00)", "10,00-", "1,234.56" → signed cents (string parsing only). */
export function parseStatementAmount(raw: string): Cents {
  let value = raw.trim().replace(/ /g, ' ');
  let negative = false;
  let signs = 0;
  if (/^\(.*\)$/.test(value)) {
    negative = true;
    signs++;
    value = value.slice(1, -1);
  }
  value = value.replace(/^(R\$|US\$|\$|€|EUR|BRL|USD)\s*/i, '').replace(/\s*(R\$|€|EUR|BRL|USD)$/i, '').replace(/\s/g, '');
  if (value.startsWith('+')) { signs++; value = value.slice(1); }
  if (value.endsWith('-')) {
    signs++;
    negative = true;
    value = value.slice(0, -1);
  }
  if (value.startsWith('-')) {
    signs++;
    negative = true;
    value = value.slice(1);
  }
  if (signs > 1) invalid('Valor com sinais contraditórios: use apenas um indicador de débito ou crédito.');
  if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(value)) value = value.replace(/,/g, '');
  const cents = parseMoneyText(value);
  return negative ? -cents : cents;
}
/** Normalized description: no accents, punctuation or repeated spaces; compared case-insensitively. */
export const statementKey = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export interface StatementLine {
  line: number;
  date: string | null;
  description: string;
  descriptionKey: string;
  amountCents: Cents | null;
  currency: FinanceCurrency | null;
  externalId: string | null;
  /** Identity inside the file: date|amount|description|ordinal (ordinal separates repeated identical lines). */
  identity: string | null;
  /** FIN-06 — linha original do arquivo (células unidas), preservada para auditoria. */
  raw: string;
  error: string | null;
}
const column = (value: unknown, label: string, nullable = false): number | null => {
  if (nullable && value === null) return null;
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) >= MAX_COLUMNS) invalid(`${label}: escolha uma coluna válida.`);
  return value as number;
};
export function parseImportMapping(value: unknown): FinanceImportMapping {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Informe o mapeamento de colunas.');
  const raw = value as Record<string, unknown>;
  const keys = ['delimiter', 'hasHeader', 'dateColumn', 'descriptionColumn', 'amountColumn', 'externalIdColumn', 'invertSign'];
  const optional = ['format', 'debitColumn', 'creditColumn', 'dateOrder'];
  const extra = Object.keys(raw).find((k) => !keys.includes(k) && !optional.includes(k));
  if (extra) invalid(`Campo não reconhecido no mapeamento: ${extra}.`);
  const missing = keys.find((k) => !(k in raw));
  if (missing) invalid(`Campo obrigatório ausente no mapeamento: ${missing}.`);
  const delimiter = raw.delimiter === ';' || raw.delimiter === ',' || raw.delimiter === 'tab' ? raw.delimiter : invalid('Separador: use ponto e vírgula, vírgula ou tabulação.');
  if (typeof raw.hasHeader !== 'boolean' || typeof raw.invertSign !== 'boolean') invalid('Cabeçalho e inversão de sinal são verdadeiro ou falso.');
  const format: FinanceImportFormat = raw.format === undefined ? 'csv' : raw.format === 'csv' || raw.format === 'ofx' || raw.format === 'qif' ? raw.format : invalid('Formato: use CSV, OFX ou QIF.');
  const dateOrder = raw.dateOrder === undefined ? undefined : raw.dateOrder === 'dmy' || raw.dateOrder === 'mdy' || raw.dateOrder === 'ymd' ? raw.dateOrder : invalid('Ordem da data: use dia/mês/ano, mês/dia/ano ou ano/mês/dia.');
  const debitColumn = raw.debitColumn === undefined ? null : column(raw.debitColumn, 'Débito', true);
  const creditColumn = raw.creditColumn === undefined ? null : column(raw.creditColumn, 'Crédito', true);
  if ((debitColumn === null) !== (creditColumn === null)) invalid('Colunas separadas: informe débito e crédito juntos.');
  const split = debitColumn !== null;
  const amountColumn = format === 'csv' && !split ? column(raw.amountColumn, 'Valor') : column(raw.amountColumn, 'Valor', true);
  if (split && amountColumn !== null) invalid('Use a coluna de valor assinado ou as colunas de débito e crédito, não as duas.');
  const mapping: FinanceImportMapping = {
    delimiter,
    hasHeader: raw.hasHeader as boolean,
    dateColumn: column(raw.dateColumn, 'Data')!,
    descriptionColumn: column(raw.descriptionColumn, 'Descrição')!,
    amountColumn,
    externalIdColumn: column(raw.externalIdColumn, 'Identificador externo', true),
    invertSign: raw.invertSign as boolean,
    ...(raw.format !== undefined ? { format } : {}),
    ...(split ? { debitColumn, creditColumn } : {}),
    ...(dateOrder ? { dateOrder } : {}),
  };
  if (format === 'csv') {
    const used = [mapping.dateColumn, mapping.descriptionColumn, mapping.amountColumn, mapping.externalIdColumn, debitColumn, creditColumn].filter((c) => c !== null);
    if (new Set(used).size !== used.length) invalid('Cada coluna tem um único significado no mapeamento.');
  }
  return mapping;
}
export function checkCsvText(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) invalid('Envie o conteúdo do arquivo CSV.');
  if ((value as string).length > FINANCE_CSV_MAX_CHARS) invalid(`O CSV passa de ${FINANCE_CSV_MAX_CHARS.toLocaleString('pt-BR')} caracteres. Divida o arquivo.`);
  if (/\u0000/.test(value as string)) invalid('O arquivo não parece ser texto CSV.');
  return value as string;
}
// ---------- FIN-06: texto, OFX e QIF ----------
/** Decodes the bytes of a statement file. `auto`: UTF-8 when valid, otherwise Windows-1252 (superset of Latin-1). Never drops bytes silently. */
export function decodeStatementBytes(bytes: Uint8Array, encoding: FinanceTextEncoding = 'auto'): { text: string; encoding: 'utf-8' | 'latin1' | 'utf-16' } {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'utf-16' };
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'utf-16' };
  if (encoding === 'latin1') return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'latin1' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' };
  } catch {
    if (encoding === 'utf-8') invalid('O arquivo não é UTF-8 válido. Escolha a codificação Latin-1.');
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'latin1' };
  }
}
/** Signed decimal text with dot or comma ("-1234.56", "12,5") → "-1234,56" in the pt-BR form the amount parser reads; anything else stays raw so the line is reported invalid. */
function decimalToBr(raw: string): string {
  const value = raw.trim().replace(/\s/g, '');
  const match = /^([+-]?)(\d+)(?:[.,](\d+))?$/.exec(value);
  if (!match) return raw.trim();
  return `${match[1] === '-' ? '-' : ''}${match[2]}${match[3] ? `,${match[3]}` : ''}`;
}
const STATEMENT_HEADER = ['Data', 'Descrição', 'Valor', 'Identificador'];
export interface StatementFile {
  rows: string[][];
  meta: FinanceStatementMeta;
}
const xmlText = (value: string) => value.replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&amp;/gi, '&');
/** OFX 1.x (SGML, no closing tags) and 2.x (XML). Reads transactions and the ledger balance; evaluates nothing. */
export function parseOfx(text: string): StatementFile {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (!/<OFX>/i.test(body) && !/<STMTTRN>/i.test(body)) invalid('O arquivo não parece ser OFX: não há bloco de lançamentos.');
  const tag = (block: string, name: string) => {
    const m = new RegExp(`<${name}>([^<\\r\\n]*)`, 'i').exec(block);
    return m ? xmlText(m[1].trim()) : '';
  };
  const chunks = body.split(/<STMTTRN>/i).slice(1);
  if (!chunks.length) invalid('O arquivo OFX não tem lançamentos.');
  const rows = chunks.map((chunk) => {
    const block = chunk.split(/<\/STMTTRN>|<\/BANKTRANLIST>|<LEDGERBAL>|<AVAILBAL>/i)[0];
    const name = tag(block, 'NAME');
    const memo = tag(block, 'MEMO');
    const description = name && memo && name.toLowerCase() !== memo.toLowerCase() ? `${name} - ${memo}` : name || memo || tag(block, 'TRNTYPE') || tag(block, 'CHECKNUM');
    const posted = tag(block, 'DTPOSTED').slice(0, 8);
    return [posted, description, decimalToBr(tag(block, 'TRNAMT')), tag(block, 'FITID')];
  });
  const ledger = /<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>|<\/CCSTMTRS>|$)/i.exec(body)?.[1] ?? '';
  let balanceCents: Cents | null = null;
  const balRaw = tag(ledger, 'BALAMT');
  if (balRaw) {
    try {
      balanceCents = parseStatementAmount(decimalToBr(balRaw));
    } catch {
      balanceCents = null;
    }
  }
  const asOf = tag(ledger, 'DTASOF').slice(0, 8);
  return {
    rows: [STATEMENT_HEADER, ...rows],
    meta: { format: 'ofx', currency: tag(body, 'CURDEF').toUpperCase() || null, balanceCents, balanceDate: parseStatementDate(asOf) },
  };
}
/** QIF: D date, T/U amount, P payee, M memo, N number, ^ closes the record. Category/split lines are kept out. */
export function parseQif(text: string): StatementFile {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (!/^!Type:/im.test(body) && !/^D/m.test(body)) invalid('O arquivo não parece ser QIF.');
  const rows: string[][] = [];
  let rec: Record<string, string> = {};
  const normalizeDate = (raw: string) => {
    let v = raw.replace(/\s/g, '').replace(/'(\d{2})$/, '/20$1').replace(/'(\d{4})$/, '/$1');
    const two = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})$/.exec(v);
    if (two) v = `${two[1]}/${two[2]}/20${two[3]}`;
    return v;
  };
  const flush = () => {
    if (rec.D === undefined && rec.T === undefined && rec.U === undefined) {
      rec = {};
      return;
    }
    const memo = rec.M ?? '';
    const payee = rec.P ?? '';
    const description = payee && memo && payee.toLowerCase() !== memo.toLowerCase() ? `${payee} - ${memo}` : payee || memo || (rec.N ? `Cheque ${rec.N}` : '');
    rows.push([normalizeDate(rec.D ?? ''), description, rec.T ?? rec.U ?? '', '']);
    rec = {};
  };
  for (const line of body.split(/\r\n|\r|\n/)) {
    if (!line) continue;
    if (line[0] === '^') flush();
    else if (line[0] === '!') continue;
    else if (/[DTUPMN]/.test(line[0])) rec[line[0]] = line.slice(1).trim();
  }
  flush();
  if (!rows.length) invalid('O arquivo QIF não tem lançamentos.');
  return { rows: [STATEMENT_HEADER, ...rows], meta: { format: 'qif', currency: null, balanceCents: null, balanceDate: null } };
}
/** Best-guess format from the file name and the first bytes of text. The person can always override. */
export function detectStatementFormat(fileName: string, text: string): FinanceImportFormat {
  const name = fileName.toLowerCase();
  if (/\.(ofx|qfx)$/.test(name) || /<OFX>|OFXHEADER/i.test(text.slice(0, 2000))) return 'ofx';
  if (/\.qif$/.test(name) || /^!Type:/im.test(text.slice(0, 500))) return 'qif';
  return 'csv';
}
/** Guesses the CSV separator by counting candidates on the first non-empty line. */
export function detectCsvDelimiter(text: string): FinanceCsvDelimiter {
  const first = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r\n|\r|\n/).find((l) => l.trim()) ?? '';
  const count = (ch: string) => first.split(ch).length - 1;
  const best = ([';', ',', '\t'] as const).map((ch) => [ch, count(ch)] as const).sort((a, b) => b[1] - a[1])[0];
  return best[1] === 0 ? ';' : best[0] === '\t' ? 'tab' : best[0];
}

/** Parses the statement with the mapping. Invalid lines stay listed with a reason; they are never imported. */
export function statementLines(csv: string, mapping: FinanceImportMapping): { columns: string[]; lines: StatementLine[]; meta: FinanceStatementMeta } {
  const format: FinanceImportFormat = mapping.format ?? 'csv';
  const checked = checkCsvText(csv);
  const file = format === 'ofx' ? parseOfx(checked) : format === 'qif' ? parseQif(checked) : null;
  const rows = file ? file.rows : parseCsv(checked, mapping.delimiter);
  const meta: FinanceStatementMeta = file?.meta ?? { format: 'csv', currency: null, balanceCents: null, balanceDate: null };
  const map = file
    ? { ...mapping, hasHeader: true, dateColumn: 0, descriptionColumn: 1, amountColumn: 2, externalIdColumn: 3, debitColumn: null, creditColumn: null }
    : mapping;
  const split = map.debitColumn != null && map.creditColumn != null;
  const order: FinanceDateOrder = mapping.dateOrder ?? (format === 'qif' ? 'mdy' : 'dmy');
  const header = map.hasHeader ? (rows[0] ?? []) : [];
  const data = map.hasHeader ? rows.slice(1) : rows;
  if (!data.length) invalid('O arquivo não tem linhas de lançamento.');
  if (data.length > FINANCE_CSV_MAX_LINES) invalid(`Importe até ${FINANCE_CSV_MAX_LINES} linhas por vez.`);
  const width = Math.max(...rows.map((r) => r.length));
  const columns = Array.from({ length: width }, (_, i) => (header[i]?.trim() ? header[i].trim().slice(0, 60) : `Coluna ${i + 1}`));
  const needed = Math.max(map.dateColumn, map.descriptionColumn, map.amountColumn ?? 0, map.externalIdColumn ?? 0, map.debitColumn ?? 0, map.creditColumn ?? 0);
  if (needed >= width) invalid('O mapeamento aponta para uma coluna que o arquivo não tem.');
  const seen = new Map<string, number>();
  const lines = data.map((row, index): StatementLine => {
    const line = index + 1 + (map.hasHeader ? 1 : 0);
    const cell = (i: number) => (row[i] ?? '').trim();
    const description = Array.from(cell(map.descriptionColumn).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ')).slice(0, 140).join('');
    const externalRaw = map.externalIdColumn === null ? '' : cell(map.externalIdColumn);
    const externalId = externalRaw ? Array.from(externalRaw).slice(0, 80).join('') : null;
    const raw = Array.from(row.join(format === 'csv' ? (mapping.delimiter === 'tab' ? '\t' : mapping.delimiter) : ' | ').replace(/[\u0000-\u001f\u007f]/g, ' ')).slice(0, 1000).join('');
    const amountText = split ? `${cell(map.debitColumn!)} ${cell(map.creditColumn!)}` : cell(map.amountColumn!);
    const currency: FinanceCurrency | null = /R\$|\bBRL\b/i.test(amountText) ? 'BRL' : /€|\bEUR\b/i.test(amountText) ? 'EUR' : /US\$|\bUSD\b/i.test(amountText) ? 'USD' : null;
    const base = { line, description, descriptionKey: statementKey(description), externalId, identity: null, raw, currency };
    const date = parseStatementDate(cell(map.dateColumn), order);
    if (!date && statementDateProblem(cell(map.dateColumn), order) === 'calendar') return { ...base, date: null, amountCents: null, error: `Data inexistente no calendário: ${cell(map.dateColumn)}. Corrija o dia ou o mês no arquivo.` };
    if (!date) return { ...base, date: null, amountCents: null, error: order === 'mdy' ? 'Data inválida: use MM/DD/AAAA.' : order === 'ymd' ? 'Data inválida: use AAAA/MM/DD.' : 'Data inválida: use DD/MM/AAAA.' };
    let amountCents: Cents;
    try {
      if (split) {
        const debit = cell(map.debitColumn!) ? Math.abs(parseStatementAmount(cell(map.debitColumn!))) : 0;
        const credit = cell(map.creditColumn!) ? Math.abs(parseStatementAmount(cell(map.creditColumn!))) : 0;
        if (debit > 0 && credit > 0) return { ...base, date, amountCents: null, error: 'Débito e crédito preenchidos na mesma linha.' };
        amountCents = credit - debit;
      } else amountCents = parseStatementAmount(cell(map.amountColumn!));
    } catch {
      return { ...base, date, amountCents: null, error: 'Valor inválido: use o formato 1.234,56.' };
    }
    if (amountCents === 0) return { ...base, date, amountCents, error: 'Valor zero não gera lançamento.' };
    if (mapping.invertSign) amountCents = -amountCents;
    if (!description) return { ...base, date, amountCents, error: 'Descrição vazia.' };
    const key = `${date}|${amountCents}|${base.descriptionKey}`;
    const ordinal = (seen.get(key) ?? 0) + 1;
    seen.set(key, ordinal);
    return { ...base, date, amountCents, identity: externalId ? `ext|${externalId}` : `${key}|${ordinal}`, error: null };
  });
  const externals = new Set<string>();
  for (const l of lines) {
    if (!l.externalId || l.error) continue;
    if (externals.has(l.externalId)) Object.assign(l, { identity: null, error: 'Identificador externo repetido no arquivo.' });
    externals.add(l.externalId);
  }
  return { columns, lines, meta };
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function parseImportDecisions(value: unknown): FinanceImportDecision[] {
  if (!Array.isArray(value) || value.length > FINANCE_CSV_MAX_LINES) invalid('Decisões: envie uma lista de até 2.000 linhas.');
  const seen = new Set<number>();
  return (value as unknown[]).map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) invalid('Decisão inválida.');
    const raw = item as Record<string, unknown>;
    if (Object.keys(raw).sort().join() !== 'action,line,movementId') invalid('Cada decisão tem line, action e movementId.');
    if (!Number.isInteger(raw.line) || (raw.line as number) < 1 || seen.has(raw.line as number)) invalid('Cada linha recebe uma única decisão.');
    seen.add(raw.line as number);
    const action = raw.action === 'import' || raw.action === 'ignore' || raw.action === 'reconcile' ? raw.action : invalid('Ação: importar, ignorar ou conciliar.');
    if (action === 'reconcile') {
      if (typeof raw.movementId !== 'string' || !uuid.test(raw.movementId)) invalid(`Linha ${raw.line}: escolha o lançamento a conciliar.`);
    } else if (raw.movementId !== null) invalid(`Linha ${raw.line}: só a conciliação indica um lançamento existente.`);
    return { line: raw.line as number, action, movementId: action === 'reconcile' ? (raw.movementId as string).toLowerCase() : null };
  });
}

// ---------- Cenários ----------
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
export function addMonths(month: string, amount: number) {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + amount;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}
function cents(value: unknown, label: string): Cents {
  if (!Number.isSafeInteger(value) || (value as number) < 1 || (value as number) > MAX_CENTS) invalid(`${label}: informe um valor em centavos inteiros maior que zero.`);
  return value as number;
}
export function parseScenarioDefinition(value: unknown): FinanceScenarioDefinition {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Informe o cenário.');
  const raw = value as Record<string, unknown>;
  const currency = (['EUR', 'BRL', 'USD'] as const).includes(raw.currency as FinanceCurrency) ? (raw.currency as FinanceCurrency) : invalid('Escolha EUR, BRL ou USD.');
  if (!Number.isInteger(raw.months) || (raw.months as number) < 1 || (raw.months as number) > SCENARIO_MAX_MONTHS) invalid('Horizonte: de 1 a 120 meses (até 10 anos).');
  if (!Array.isArray(raw.adjustments) || raw.adjustments.length > 20) invalid('Use até 20 ajustes por cenário.');
  const cuts = new Set<string>();
  const adjustments = (raw.adjustments as unknown[]).map((item, index): FinanceScenarioAdjustment => {
    const label = `Ajuste ${index + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) invalid(`${label} inválido.`);
    const a = item as Record<string, unknown>;
    if (a.kind === 'categoryCut') {
      if (Object.keys(a).sort().join() !== 'categoryId,kind,percent') invalid(`${label}: corte usa categoryId e percent.`);
      if (typeof a.categoryId !== 'string' || !uuid.test(a.categoryId)) invalid(`${label}: categoria inválida.`);
      if (!Number.isInteger(a.percent) || (a.percent as number) < 1 || (a.percent as number) > 100) invalid(`${label}: corte de 1% a 100%.`);
      const categoryId = (a.categoryId as string).toLowerCase();
      if (cuts.has(categoryId)) invalid('Cada categoria recebe um único corte.');
      cuts.add(categoryId);
      return { kind: 'categoryCut', categoryId, percent: a.percent as number };
    }
    if (a.kind === 'expense' || a.kind === 'income') {
      if (Object.keys(a).sort().join() !== 'amountCents,description,kind,recurring,startMonth') invalid(`${label}: use description, amountCents, recurring e startMonth.`);
      if (typeof a.description !== 'string' || !a.description.trim() || Array.from(a.description.trim()).length > 80 || /[\u0000-\u001f\u007f]/.test(a.description)) invalid(`${label}: descrição de 1 a 80 caracteres.`);
      if (typeof a.recurring !== 'boolean') invalid(`${label}: recorrente é verdadeiro ou falso.`);
      if (typeof a.startMonth !== 'string' || !monthPattern.test(a.startMonth)) invalid(`${label}: mês inicial no formato AAAA-MM.`);
      return { kind: a.kind, description: a.description.trim(), amountCents: cents(a.amountCents, label), recurring: a.recurring, startMonth: a.startMonth };
    }
    return invalid(`${label}: tipo desconhecido.`);
  });
  const planning = raw.planning === undefined || raw.planning === null ? undefined : parseScenarioPlanning(raw.planning, currency);
  return planning ? { currency, months: raw.months as number, adjustments, planning } : { currency, months: raw.months as number, adjustments };
}

// ---------- G4 — planejamento avançado (sem buscar dados externos, sem movimentar caixa) ----------
export const SCENARIO_MAX_MONTHS = 120;
export const SCENARIO_MATCH_WINDOW_DAYS = 7;
export const IMPORT_MATCH_WINDOW_DEFAULT = 3;
export const IMPORT_MATCH_WINDOW_MAX = 15;
const MAX_RATE_MICROS = 1_000_000_000;
const civilPattern = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** Janela de casamento da importação: inteiro de 0 a 15 dias; ausente = 3. */
export function parseMatchWindow(value: unknown): number {
  if (value === undefined || value === null) return IMPORT_MATCH_WINDOW_DEFAULT;
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > IMPORT_MATCH_WINDOW_MAX)
    invalid(`Janela de casamento: de 0 a ${IMPORT_MATCH_WINDOW_MAX} dias.`);
  return value as number;
}
export function parseScenarioPlanning(value: unknown, currency: FinanceCurrency): FinanceScenarioPlanning {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Planejamento inválido.');
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).sort().join() !== 'basis,exchangeRates,sensitivityPercent') invalid('Planejamento usa basis, exchangeRates e sensitivityPercent.');
  const basis = raw.basis === 'cash' || raw.basis === 'accrual' ? raw.basis : invalid('Regime: caixa ou competência.');
  if (!Number.isInteger(raw.sensitivityPercent) || (raw.sensitivityPercent as number) < 0 || (raw.sensitivityPercent as number) > 50)
    invalid('Sensibilidade: de 0% a 50%.');
  if (!Array.isArray(raw.exchangeRates) || raw.exchangeRates.length > 2) invalid('Câmbio: até duas taxas declaradas.');
  const seen = new Set<string>();
  const exchangeRates = (raw.exchangeRates as unknown[]).map((item, index): FinanceExchangeRate => {
    const label = `Câmbio ${index + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) invalid(`${label} inválido.`);
    const r = item as Record<string, unknown>;
    if (Object.keys(r).sort().join() !== 'currency,declaredOn,rateMicros') invalid(`${label}: use currency, rateMicros e declaredOn.`);
    const from = (['EUR', 'BRL', 'USD'] as const).includes(r.currency as FinanceCurrency) ? (r.currency as FinanceCurrency) : invalid(`${label}: moeda EUR, BRL ou USD.`);
    if (from === currency) invalid(`${label}: a moeda do cenário não precisa de câmbio.`);
    if (seen.has(from)) invalid('Cada moeda recebe uma única taxa declarada.');
    seen.add(from);
    if (!Number.isSafeInteger(r.rateMicros) || (r.rateMicros as number) < 1 || (r.rateMicros as number) > MAX_RATE_MICROS)
      invalid(`${label}: taxa em milionésimos inteiros, de 1 a ${MAX_RATE_MICROS.toLocaleString('pt-BR')}.`);
    if (typeof r.declaredOn !== 'string' || !civilPattern.test(r.declaredOn)) invalid(`${label}: data da taxa no formato AAAA-MM-DD.`);
    return { currency: from, rateMicros: r.rateMicros as number, declaredOn: r.declaredOn as string };
  });
  return { basis, exchangeRates, sensitivityPercent: raw.sensitivityPercent as number };
}
/** Conversão por taxa declarada em milionésimos, com arredondamento meio-para-longe-do-zero (inteiros, sem ponto flutuante). */
export function convertCents(amount: Cents, rateMicros: number): Cents {
  const product = BigInt(amount) * BigInt(rateMicros);
  const sign = product < 0n ? -1n : 1n;
  const abs = product < 0n ? -product : product;
  const result = Number(sign * ((abs + 500_000n) / 1_000_000n));
  if (!Number.isSafeInteger(result) || Math.abs(result) > MAX_CENTS) invalid('A conversão passou do limite numérico aceito.');
  return result;
}
const dayNumber = (date: string) => Date.parse(`${date}T12:00:00Z`) / 86_400_000;
/** Dias restantes do mês corrente, contando hoje. */
export function currentMonthShare(today: string): { remainingDays: number; daysInMonth: number } {
  const [y, m, d] = today.split('-').map(Number);
  const total = daysIn(y, m);
  return { remainingDays: total - d + 1, daysInMonth: total };
}
export interface ScenarioStatement {
  id: string;
  flow: 'in' | 'out';
  amountCents: Cents;
  date: string;
}
export interface ScenarioMatchObligation {
  id: string;
  direction: 'pay' | 'receive';
  amountCents: Cents;
  dueDate: string;
}
/**
 * Sem dupla contagem: um lançamento de extrato que casa com um título (mesmo sentido, mesmo valor, vencimento a até
 * `windowDays` dias) já está representado pelos títulos e fica fora da média. Cada título casa com no máximo um lançamento.
 */
export function matchStatementsToObligations(statements: readonly ScenarioStatement[], obligations: readonly ScenarioMatchObligation[], windowDays: number): Set<string> {
  const used = new Set<string>();
  const excluded = new Set<string>();
  const ordered = [...statements].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const st of ordered) {
    const direction = st.flow === 'in' ? 'receive' : 'pay';
    const match = obligations
      .filter((o) => !used.has(o.id) && o.direction === direction && o.amountCents === st.amountCents && Math.abs(dayNumber(o.dueDate) - dayNumber(st.date)) <= windowDays)
      .sort((a, b) => Math.abs(dayNumber(a.dueDate) - dayNumber(st.date)) - Math.abs(dayNumber(b.dueDate) - dayNumber(st.date)) || a.id.localeCompare(b.id))[0];
    if (!match) continue;
    used.add(match.id);
    excluded.add(st.id);
  }
  return excluded;
}

export interface ScenarioBaseObligation {
  direction: 'pay' | 'receive';
  categoryId: string;
  dueDate: string;
  remainingCents: Cents;
  /** G4 — mês de competência declarado (AAAA-MM); ausente = mês do vencimento. */
  competence?: string | null;
}
/**
 * Deterministic projection with integer cents. Baseline = active obligations (overdue ones fall in the first month)
 * plus the monthly average of imported statement lines. The scenario applies the adjustments on top; nothing is written.
 */
export function projectScenario(input: {
  definition: FinanceScenarioDefinition;
  startMonth: string;
  startBalanceCents: Cents;
  obligations: readonly ScenarioBaseObligation[];
  variableInCents: Cents;
  variableOutCents: Cents;
  /** G4 — o primeiro mês recebe a média variável proporcional aos dias restantes. */
  currentMonth?: { remainingDays: number; daysInMonth: number };
}): FinanceScenarioProjection {
  const { definition, startMonth } = input;
  const basis = definition.planning?.basis ?? 'cash';
  const sensitivity = definition.planning?.sensitivityPercent ?? 0;
  let pessimisticBalance = input.startBalanceCents;
  let optimisticBalance = input.startBalanceCents;
  const cuts = new Map<string, number>();
  for (const a of definition.adjustments) if (a.kind === 'categoryCut') cuts.set(a.categoryId, a.percent);
  let baselineBalance = input.startBalanceCents;
  let scenarioBalance = input.startBalanceCents;
  const months: FinanceScenarioMonth[] = [];
  const guard = (n: number) => {
    if (!Number.isSafeInteger(n)) invalid('A projeção passou do limite numérico aceito.');
    return n;
  };
  for (let i = 0; i < definition.months; i += 1) {
    const month = addMonths(startMonth, i);
    const share = i === 0 && input.currentMonth ? input.currentMonth : null;
    const variableIn = share ? Math.floor((input.variableInCents * share.remainingDays) / share.daysInMonth) : input.variableInCents;
    const variableOut = share ? Math.floor((input.variableOutCents * share.remainingDays) / share.daysInMonth) : input.variableOutCents;
    let baselineIn = variableIn;
    let baselineOut = variableOut;
    let competenceIn = variableIn;
    let competenceOut = variableOut;
    let scenarioIn = baselineIn;
    let scenarioOut = baselineOut;
    if (basis === 'accrual')
      for (const o of input.obligations) {
        const competence = o.competence ?? o.dueDate.slice(0, 7);
        if (competence !== month) continue;
        if (o.direction === 'receive') competenceIn += o.remainingCents;
        else competenceOut += o.remainingCents - Math.floor((o.remainingCents * (cuts.get(o.categoryId) ?? 0)) / 100);
      }
    for (const o of input.obligations) {
      const due = o.dueDate.slice(0, 7);
      if (!(due === month || (i === 0 && due < month))) continue;
      if (o.direction === 'receive') {
        baselineIn += o.remainingCents;
        scenarioIn += o.remainingCents;
      } else {
        baselineOut += o.remainingCents;
        const percent = cuts.get(o.categoryId) ?? 0;
        scenarioOut += o.remainingCents - Math.floor((o.remainingCents * percent) / 100);
      }
    }
    for (const a of definition.adjustments) {
      if (a.kind === 'categoryCut') continue;
      const applies = a.recurring ? a.startMonth <= month : a.startMonth === month;
      if (!applies) continue;
      if (a.kind === 'income') {
        scenarioIn += a.amountCents;
        competenceIn += a.amountCents;
      } else {
        scenarioOut += a.amountCents;
        competenceOut += a.amountCents;
      }
    }
    baselineBalance = guard(baselineBalance + baselineIn - baselineOut);
    scenarioBalance = guard(scenarioBalance + scenarioIn - scenarioOut);
    const extra: Partial<FinanceScenarioMonth> = {};
    if (sensitivity > 0) {
      // Pessimista: receitas −X% (arredonda para baixo) e despesas +X% (arredonda para cima); otimista, o inverso.
      pessimisticBalance = guard(pessimisticBalance + Math.floor((scenarioIn * (100 - sensitivity)) / 100) - Math.ceil((scenarioOut * (100 + sensitivity)) / 100));
      optimisticBalance = guard(optimisticBalance + Math.floor((scenarioIn * (100 + sensitivity)) / 100) - Math.ceil((scenarioOut * (100 - sensitivity)) / 100));
      extra.pessimisticBalanceCents = pessimisticBalance;
      extra.optimisticBalanceCents = optimisticBalance;
    }
    if (basis === 'accrual') extra.competence = { inCents: guard(competenceIn), outCents: guard(competenceOut), resultCents: guard(competenceIn - competenceOut) };
    months.push({
      ...extra,
      month,
      baselineInCents: guard(baselineIn),
      baselineOutCents: guard(baselineOut),
      scenarioInCents: guard(scenarioIn),
      scenarioOutCents: guard(scenarioOut),
      baselineBalanceCents: baselineBalance,
      scenarioBalanceCents: scenarioBalance,
    });
  }
  const lowest = months.reduce((low, m) => (m.scenarioBalanceCents < low.balanceCents ? { month: m.month, balanceCents: m.scenarioBalanceCents } : low), {
    month: months[0].month,
    balanceCents: months[0].scenarioBalanceCents,
  });
  const last = months[months.length - 1];
  return {
    currency: definition.currency,
    startMonth,
    startBalanceCents: input.startBalanceCents,
    variableInCents: input.variableInCents,
    variableOutCents: input.variableOutCents,
    months,
    endDifferenceCents: last.scenarioBalanceCents - last.baselineBalanceCents,
    lowest,
  };
}

// ---------- FIN-10: cotações ----------
/** "5,5", "5.50", "0,123456" → milionésimos inteiros (até 6 casas), por texto; null se inválido ou zero. */
export function parseRateMicros(raw: string): number | null {
  const match = /^(\d{1,6})(?:[.,](\d{1,6}))?$/.exec(raw.trim());
  if (!match) return null;
  const micros = Number(match[1]) * 1_000_000 + Number((match[2] ?? '').padEnd(6, '0'));
  return Number.isSafeInteger(micros) && micros > 0 ? micros : null;
}
/** Taxa inversa (1/x) em milionésimos, arredondada; null se sair do intervalo. */
export function invertRateMicros(rateMicros: number): number | null {
  if (!Number.isSafeInteger(rateMicros) || rateMicros <= 0) return null;
  const inverted = Number((1_000_000_000_000n + BigInt(rateMicros) / 2n) / BigInt(rateMicros));
  return inverted > 0 ? inverted : null;
}
