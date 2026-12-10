// F3 — importação/conciliação de extrato CSV e cenários financeiros (persistência e leituras).
// Prévia e simulação são leituras puras: nada é gravado até a confirmação idempotente pelo executor.
import { createHash, randomUUID } from 'node:crypto';
import type {
  DomainEvent,
  FinanceAccount,
  FinanceCommand,
  FinanceCurrency,
  FinanceBalanceCheck,
  FinanceImportAction,
  FinanceImportBatch,
  FinanceImportCandidate,
  FinanceImportInput,
  FinanceImportPreview,
  FinanceImportPreviewLine,
  FinanceMovement,
  FinanceScenario,
  FinanceScenarioAdjustment,
  FinanceScenarioDefinition,
  FinanceScenarioPlanning,
  FinanceScenarioProjection,
  OperationSource,
  Scope,
} from '@imperador/contracts';
import {
  DomainError,
  addMonths,
  checkCsvText,
  nameKey,
  convertCents,
  currentMonthShare,
  importObligationCandidates,
  matchStatementsToObligations,
  parseImportMapping,
  parseMatchWindow,
  SCENARIO_MATCH_WINDOW_DAYS,
  parseScenarioDefinition,
  projectScenario,
  record,
  statementLines,
  parseCivilDate,
  sumCents,
} from '@imperador/domain';
import { iso, type Queryable } from './read-model';
import { civil } from './studies-storage';
import { listFinanceAccounts, listFinanceMovements, listFinanceObligations } from './finance';

type Row = Record<string, unknown>;
type Result = { entityId: string; projectId: string | null; eventType: DomainEvent['type']; before: unknown; after: unknown };
const fail = (code: ConstructorParameters<typeof DomainError>[0], message: string): never => {
  throw new DomainError(code, message);
};
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const MAX_CANDIDATES = 5;

function shiftDay(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const dayDistance = (a: string, b: string) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000;

// ---------- Importação ----------
interface Classified extends FinanceImportPreviewLine {
  raw: string;
  fingerprint: string | null;
  descriptionKey: string;
}
function importInput(input: unknown): FinanceImportInput {
  const raw = record(input, ['accountId', 'fileName', 'csv', 'mapping'], ['matchWindowDays', 'statementBalanceCents', 'statementBalanceDate', 'rememberMapping']);
  const balance = parseStatementBalance(raw);
  if (typeof raw.accountId !== 'string' || !/^[0-9a-f-]{36}$/i.test(raw.accountId)) fail('VALIDATION_ERROR', 'Escolha a conta do extrato.');
  if (typeof raw.fileName !== 'string' || Array.from(raw.fileName).length > 120) fail('VALIDATION_ERROR', 'Nome do arquivo: até 120 caracteres.');
  return {
    accountId: (raw.accountId as string).toLowerCase(),
    fileName: (raw.fileName as string).trim() || 'extrato.csv',
    csv: checkCsvText(raw.csv),
    mapping: parseImportMapping(raw.mapping),
    matchWindowDays: parseMatchWindow(raw.matchWindowDays),
    ...balance,
    ...(raw.rememberMapping === true ? { rememberMapping: true } : {}),
  };
}
/** FIN-07 — saldo final do extrato informado pela pessoa (centavos inteiros) e a data a que se refere. */
export function parseStatementBalance(raw: Record<string, unknown>): { statementBalanceCents?: number | null; statementBalanceDate?: string | null } {
  const cents = raw.statementBalanceCents;
  const date = raw.statementBalanceDate;
  if (cents === undefined || cents === null) return {};
  if (!Number.isSafeInteger(cents) || Math.abs(cents as number) > 999_999_999_999) fail('VALIDATION_ERROR', 'Saldo do extrato: informe um valor em centavos válido.');
  const checkedDate = date == null ? null : parseCivilDate(date, 'statementBalanceDate');
  return { statementBalanceCents: cents as number, statementBalanceDate: checkedDate };
}
async function importAccount(tx: Queryable, owner: string, scope: Scope, accountId: string, lock: boolean): Promise<FinanceAccount> {
  if (lock) await tx.query('SELECT id FROM finance_accounts WHERE owner_id=$1 AND scope=$2 AND id=$3 FOR UPDATE', [owner, scope, accountId]);
  const account = (await listFinanceAccounts(tx, owner, scope, 'AND a.id=$3', [accountId]))[0] ?? fail('NOT_FOUND', 'Conta não encontrada neste âmbito.');
  if (account.archivedAt) fail('INVALID_STATE', 'Esta conta está arquivada.');
  return account;
}

/** Classifies every line against what is already recorded in the account. Deterministic for the same state. */
async function classify(tx: Queryable, owner: string, scope: Scope, input: FinanceImportInput, today: string, lock: boolean) {
  const account = await importAccount(tx, owner, scope, input.accountId, lock);
  const parsed = statementLines(input.csv, input.mapping);
  if (parsed.meta.currency && parsed.meta.currency.toUpperCase() !== account.currency)
    fail('VALIDATION_ERROR', `A moeda ${parsed.meta.currency} do arquivo difere da moeda ${account.currency} da conta. A importação não converte moedas.`);
  const windowDays = input.matchWindowDays ?? 3;
  const open = await listFinanceObligations(tx, owner, scope, today, 'AND o.cancelled_at IS NULL');
  const valid = parsed.lines.filter((l) => !l.error && l.date && l.date <= today && l.date >= account.openingDate);
  const dates = valid.map((l) => l.date!).sort();
  const from = dates[0] ?? today,
    to = dates[dates.length - 1] ?? today;
  const existing = dates.length
    ? (
        await tx.query<Row>(
          `SELECT l.*, m.kind AS movement_kind FROM finance_import_lines l LEFT JOIN finance_movements m ON m.id=l.movement_id
           JOIN finance_import_batches b ON b.id=l.batch_id AND b.undone_at IS NULL
           WHERE l.owner_id=$1 AND l.scope=$2 AND l.account_id=$3 AND (l.date BETWEEN $4::date AND $5::date OR l.external_id IS NOT NULL)`,
          [owner, scope, account.id, from, to],
        )
      ).rows
    : [];
  const manual = dates.length
    ? (
        await listFinanceMovements(
          tx,
          owner,
          scope,
          `AND m.account_id=$3 AND m.kind IN ('settlement','transfer','direct') AND m.date BETWEEN $4::date AND $5::date
           AND NOT EXISTS (SELECT 1 FROM finance_import_lines l WHERE l.movement_id=m.id)`,
          [account.id, shiftDay(from, -windowDays), shiftDay(to, windowDays)],
        )
      ).filter((m) => !m.reversedById)
    : [];
  const externals = new Map(existing.filter((r) => r.external_id).map((r) => [r.external_id as string, r]));
  const groupCount = new Map<string, Set<string>>();
  for (const r of existing) {
    const key = `${civil(r.date)}|${r.amount_cents}|${r.description_key}`;
    const identities = groupCount.get(key) ?? new Set<string>();
    identities.add(String(r.fingerprint));
    groupCount.set(key, identities);
  }
  const ordinals = new Map<string, number>();
  const signed = (m: FinanceMovement) => (m.flow === 'in' ? m.amountCents : -m.amountCents);
  const lines: Classified[] = parsed.lines.map((l) => {
    const base = {
      line: l.line,
      date: l.date,
      description: l.description,
      descriptionKey: l.descriptionKey,
      amountCents: l.amountCents,
      externalId: l.externalId,
      raw: l.raw,
      fingerprint: l.identity ? sha(l.identity) : null,
      candidates: [] as FinanceImportCandidate[],
      obligationCandidates:
        l.date && l.amountCents !== null
          ? importObligationCandidates({ flow: l.amountCents > 0 ? 'in' : 'out', amountCents: Math.abs(l.amountCents), currency: account.currency, date: l.date }, open, windowDays)
          : [],
    };
    const reject = (message: string): Classified => ({ ...base, fingerprint: null, status: 'invalid', message, defaultAction: null, allowed: [] });
    if (l.error) return reject(l.error);
    if (l.currency && l.currency !== account.currency) return reject(`A moeda ${l.currency} da linha difere da moeda ${account.currency} da conta.`);
    if (l.date! > today) return reject('Data futura: o extrato só registra o que já aconteceu.');
    if (l.date! < account.openingDate) return reject('Data anterior ao saldo inicial da conta.');
    const group = `${l.date}|${l.amountCents}|${l.descriptionKey}`;
    const ordinal = (ordinals.get(group) ?? 0) + 1;
    ordinals.set(group, ordinal);
    const external = l.externalId ? externals.get(l.externalId) : undefined;
    if (external && (civil(external.date) !== l.date || Number(external.amount_cents) !== l.amountCents || external.description_key !== l.descriptionKey))
      return { ...base, status: 'conflict', message: 'Identificador externo já registrado com data, valor ou descrição diferente. Confira o registro original.', defaultAction: null, allowed: ['ignore'] };
    if (external || ordinal <= (groupCount.get(group)?.size ?? 0))
      return {
        ...base,
        status: 'duplicate',
        message: l.externalId && externals.has(l.externalId) ? 'Identificador externo já importado nesta conta.' : 'Mesma data, valor e descrição já importados nesta conta.',
        defaultAction: 'ignore',
        allowed: external ? ['ignore'] : ['ignore', 'import'],
      };
    const candidates: FinanceImportCandidate[] = [];
    for (const r of existing)
      if (civil(r.date) === l.date && Number(r.amount_cents) === l.amountCents && r.description_key !== l.descriptionKey)
        candidates.push({
          movementId: (r.movement_id as string | null) ?? null,
          origin: 'imported',
          kind: (r.movement_kind as FinanceMovement['kind'] | null) ?? 'statement',
          date: civil(r.date)!,
          description: r.description as string,
          amountCents: Number(r.amount_cents),
        });
    const manualMatches = manual
      .filter((m) => signed(m) === l.amountCents && dayDistance(m.date, l.date!) <= windowDays)
      .sort((a, b) => dayDistance(a.date, l.date!) - dayDistance(b.date, l.date!) || a.id.localeCompare(b.id));
    for (const m of manualMatches)
      candidates.push({ movementId: m.id, origin: 'manual', kind: m.kind, date: m.date, description: m.description, amountCents: signed(m) });
    if (!candidates.length) return { ...base, status: 'new', message: null, defaultAction: 'import', allowed: ['import', 'ignore'] };
    const reconcilable = candidates.some((c) => c.origin === 'manual');
    return {
      ...base,
      candidates: candidates.slice(0, MAX_CANDIDATES),
      status: 'conflict',
      message: reconcilable
        ? 'Casa com lançamento já registrado na conta: concilie, importe mesmo assim ou ignore.'
        : 'Mesma data e valor de linha já importada com outra descrição.',
      defaultAction: null,
      allowed: reconcilable ? ['reconcile', 'import', 'ignore'] : ['import', 'ignore'],
    };
  });
  const counts = { new: 0, duplicate: 0, conflict: 0, invalid: 0 };
  for (const l of lines) counts[l.status] += 1;
  const previewToken = sha(
    JSON.stringify({
      accountId: account.id,
      accountState: [account.version, account.currency, account.openingCents, account.openingDate, account.balanceCents],
      csv: sha(input.csv),
      mapping: input.mapping,
      windowDays,
      lines: lines.map((l) => [l.line, l.status, l.candidates.map((c) => c.movementId)]),
      balance: [input.statementBalanceCents ?? null, input.statementBalanceDate ?? null],
    }),
  );
  // FIN-07: confere o saldo informado (no arquivo ou pela pessoa) com o saldo da conta na data + linhas novas até a data.
  const statementCents = input.statementBalanceCents ?? parsed.meta.balanceCents;
  let balanceCheck: FinanceBalanceCheck | null = null;
  if (statementCents !== null && statementCents !== undefined) {
    const statementDate = input.statementBalanceCents != null ? (input.statementBalanceDate ?? null) : parsed.meta.balanceDate;
    if (statementDate && (statementDate < account.openingDate || statementDate > today))
      fail('VALIDATION_ERROR', 'A data do saldo do extrato deve estar entre o saldo inicial da conta e hoje.');
    const net = Number((await tx.query<Row>(
      "SELECT COALESCE(SUM(CASE WHEN flow='in' THEN amount_cents ELSE -amount_cents END),0) AS net FROM finance_movements WHERE owner_id=$1 AND scope=$2 AND account_id=$3 AND ($4::date IS NULL OR date<=$4::date)",
      [owner, scope, account.id, statementDate],
    )).rows[0]?.net ?? 0);
    const incoming = sumCents(lines.filter((l) => l.status === 'new' && (!statementDate || l.date! <= statementDate)).map((l) => l.amountCents!));
    const projectedCents = sumCents([account.openingCents, net, incoming]);
    balanceCheck = {
      statementCents,
      statementDate,
      projectedCents,
      differenceCents: sumCents([statementCents, -projectedCents]),
      matches: statementCents === projectedCents,
      source: input.statementBalanceCents != null ? 'user' : 'file',
    };
  }
  const preview: FinanceImportPreview = {
    meta: parsed.meta,
    balanceCheck,
    accountId: account.id,
    currency: account.currency,
    columns: parsed.columns,
    lines: lines.map(({ fingerprint: _f, descriptionKey: _k, raw: _r, ...line }) => line),
    counts,
    matchWindowDays: windowDays,
    previewToken,
  };
  return { account, lines, preview };
}

export async function previewFinanceImport(tx: Queryable, owner: string, scope: Scope, input: unknown, today: string): Promise<FinanceImportPreview> {
  return (await classify(tx, owner, scope, importInput(input), today, false)).preview;
}

export async function confirmFinanceImport(
  tx: Queryable,
  owner: string,
  command: Extract<FinanceCommand, { type: 'financeImport.confirm' }>,
  now: string,
  today: string,
  source: OperationSource,
  operationId: string,
): Promise<Result> {
  const scope = command.scope;
  const { account, lines, preview } = await classify(tx, owner, scope, command, today, true);
  if (preview.previewToken !== command.previewToken)
    fail('VERSION_CONFLICT', 'Os lançamentos da conta mudaram desde a prévia. Gere a prévia de novo antes de confirmar.');
  const byLine = new Map(lines.map((l) => [l.line, l]));
  const decided = new Map(command.decisions.map((d) => [d.line, d]));
  for (const d of command.decisions) {
    const line = byLine.get(d.line);
    if (!line) fail('VALIDATION_ERROR', `Linha ${d.line} não existe no arquivo.`);
    if (line!.status === 'invalid') fail('VALIDATION_ERROR', `Linha ${d.line} é inválida e não pode ser importada.`);
    if (!line!.allowed.includes(d.action)) fail('VALIDATION_ERROR', `Linha ${d.line}: ação não permitida para esta situação.`);
    if (d.action === 'reconcile' && !line!.candidates.some((c) => c.origin === 'manual' && c.movementId === d.movementId))
      fail('VALIDATION_ERROR', `Linha ${d.line}: concilie apenas com um lançamento sugerido na prévia.`);
  }
  const plan: { line: Classified; action: FinanceImportAction; movementId: string | null }[] = [];
  const targets = new Set<string>();
  for (const line of lines) {
    if (line.status === 'invalid') continue;
    const decision = decided.get(line.line);
    const action = decision?.action ?? line.defaultAction;
    if (!action) fail('VALIDATION_ERROR', `Decida a linha ${line.line} (em conflito): importar, ignorar ou conciliar.`);
    if (action === 'reconcile') {
      if (targets.has(decision!.movementId!)) fail('VALIDATION_ERROR', 'Um lançamento existente só pode ser conciliado com uma linha.');
      targets.add(decision!.movementId!);
    }
    plan.push({ line, action: action!, movementId: decision?.movementId ?? null });
  }
  if (!plan.length) fail('VALIDATION_ERROR', 'O arquivo não tem nenhuma linha válida para registrar.');
  const count = (a: FinanceImportAction) => plan.filter((p) => p.action === a).length;
  const batchId = randomUUID();
  await tx.query(
    `INSERT INTO finance_import_batches(id,owner_id,scope,account_id,file_name,imported_count,ignored_count,reconciled_count,operation_id,source,created_at,match_window_days)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [batchId, owner, scope, account.id, command.fileName, count('import'), count('ignore'), count('reconcile'), operationId, source, now, preview.matchWindowDays],
  );
  // Migração 054 (linha original): tolera bancos ainda sem a coluna até o registro.
  const hasRaw = ((await tx.query<Row>("SELECT 1 AS ok FROM information_schema.columns WHERE table_name='finance_import_lines' AND column_name='raw_line'")).rows.length) > 0;
  const created: string[] = [];
  for (const p of plan) {
    const amount = p.line.amountCents!;
    let movementId: string | null = null;
    if (p.action === 'import') {
      movementId = randomUUID();
      created.push(movementId);
      await tx.query(
        `INSERT INTO finance_movements(id,owner_id,scope,kind,account_id,flow,amount_cents,currency,date,description,operation_id,source,created_at)
         VALUES($1,$2,$3,'statement',$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [movementId, owner, scope, account.id, amount > 0 ? 'in' : 'out', Math.abs(amount), account.currency, p.line.date, p.line.description, operationId, source, now],
      );
    } else if (p.action === 'reconcile') movementId = p.movementId;
    await tx.query(
      `INSERT INTO finance_import_lines(id,owner_id,scope,batch_id,account_id,line_no,fingerprint,external_id,date,amount_cents,description,description_key,decision,movement_id,created_at${hasRaw ? ',raw_line' : ''})
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15${hasRaw ? ',$16' : ''})`,
      [
        randomUUID(),
        owner,
        scope,
        batchId,
        account.id,
        p.line.line,
        p.line.fingerprint,
        p.line.externalId,
        p.line.date,
        amount,
        p.line.description,
        p.line.descriptionKey,
        p.action === 'import' ? 'imported' : p.action === 'ignore' ? 'ignored' : 'reconciled',
        movementId,
        now,
        ...(hasRaw ? [p.line.raw] : []),
      ],
    );
  }
  if (command.rememberMapping)
    await tx.query(
      `INSERT INTO finance_import_mappings(owner_id,scope,account_id,mapping,file_name,updated_at) VALUES($1,$2,$3,$4::jsonb,$5,$6)
       ON CONFLICT(owner_id,scope,account_id) DO UPDATE SET mapping=EXCLUDED.mapping,file_name=EXCLUDED.file_name,updated_at=EXCLUDED.updated_at`,
      [owner, scope, account.id, JSON.stringify(command.mapping), command.fileName, now],
    );
  const batch = (await importBatches(tx, owner, scope, 'AND b.id=$3', [batchId]))[0];
  return {
    entityId: batchId,
    projectId: null,
    eventType: 'financeImport.confirmed',
    before: null,
    after: { batch, movements: created, reconciled: [...targets], invalidLines: preview.counts.invalid },
  };
}

const batchOf = (row: Row): FinanceImportBatch => ({
  id: row.id as string,
  scope: row.scope as Scope,
  accountId: row.account_id as string,
  fileName: row.file_name as string,
  importedCount: row.imported_count as number,
  ignoredCount: row.ignored_count as number,
  reconciledCount: row.reconciled_count as number,
  source: row.source as FinanceImportBatch['source'],
  createdAt: iso(row.created_at as string | Date),
  matchWindowDays: Number(row.match_window_days ?? 3),
  undoneAt: row.undone_at ? iso(row.undone_at as string | Date) : null,
  undoReason: (row.undo_reason as string | null) ?? null,
  undoSource: (row.undo_source as FinanceImportBatch['undoSource']) ?? null,
});
/** G4 — desfaz o lote inteiro: estorna cada movimento criado, numa transação; recusa se houver conciliação ou estorno prévio. */
export async function undoFinanceImport(
  tx: Queryable,
  owner: string,
  command: Extract<FinanceCommand, { type: 'financeImport.undo' }>,
  now: string,
  today: string,
  source: OperationSource,
  operationId: string,
): Promise<Result> {
  const scope = command.scope;
  await tx.query('SELECT id FROM finance_import_batches WHERE owner_id=$1 AND scope=$2 AND id=$3 FOR UPDATE', [owner, scope, command.batchId]);
  const before = (await importBatches(tx, owner, scope, 'AND b.id=$3', [command.batchId]))[0] ?? fail('NOT_FOUND', 'Lote de importação não encontrado neste âmbito.');
  if (before.undoneAt) fail('INVALID_STATE', 'Este lote já foi desfeito.');
  if (before.reconciledCount > 0) fail('INVALID_STATE', 'Este lote conciliou lançamentos existentes e não pode ser desfeito inteiro. Estorne os movimentos individualmente.');
  if (command.date > today) fail('VALIDATION_ERROR', 'A data do estorno não pode estar no futuro.');
  const ids = (
    await tx.query<Row>("SELECT movement_id FROM finance_import_lines WHERE owner_id=$1 AND scope=$2 AND batch_id=$3 AND decision='imported' ORDER BY line_no", [owner, scope, command.batchId])
  ).rows.map((r) => r.movement_id as string);
  if (ids.length) await tx.query('SELECT id FROM finance_movements WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[]) FOR UPDATE', [owner, scope, ids]);
  const targets = ids.length ? await listFinanceMovements(tx, owner, scope, 'AND m.id=ANY($3::uuid[])', [ids]) : [];
  if (targets.length !== ids.length) fail('NOT_FOUND', 'Um movimento do lote não foi encontrado.');
  if (targets.some((m) => m.reversedById)) fail('INVALID_STATE', 'Um movimento deste lote já foi estornado; o lote não pode ser desfeito inteiro.');
  if (targets.some((m) => command.date < m.date)) fail('VALIDATION_ERROR', 'O estorno não pode ser anterior aos movimentos do lote.');
  const reversals: string[] = [];
  for (const m of targets) {
    const id = randomUUID();
    reversals.push(id);
    await tx.query(
      `INSERT INTO finance_movements(id,owner_id,scope,kind,account_id,flow,amount_cents,currency,date,description,reverses_id,reason,operation_id,source,created_at)
       VALUES($1,$2,$3,'reversal',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [id, owner, scope, m.accountId, m.flow === 'in' ? 'out' : 'in', m.amountCents, m.currency, command.date, m.description, m.id, command.reason, operationId, source, now],
    );
  }
  const obligationIds = [...new Set(targets.flatMap((m) => {
    const id = m.obligationId ?? m.classification?.obligationId;
    return id ? [id] : [];
  }))];
  if (obligationIds.length)
    await tx.query('UPDATE finance_obligations SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[])', [owner, scope, obligationIds, now]);
  await tx.query('UPDATE finance_import_batches SET undone_at=$4,undo_reason=$5,undo_source=$6,undo_operation_id=$7 WHERE owner_id=$1 AND scope=$2 AND id=$3', [
    owner,
    scope,
    command.batchId,
    now,
    command.reason,
    source,
    operationId,
  ]);
  const after = (await importBatches(tx, owner, scope, 'AND b.id=$3', [command.batchId]))[0];
  return { entityId: command.batchId, projectId: null, eventType: 'financeImport.undone', before, after: { batch: after, reversals, reason: command.reason, date: command.date } };
}
async function importBatches(tx: Queryable, owner: string, scope: Scope, extra = '', params: unknown[] = []) {
  return (
    await tx.query<Row>(`SELECT b.* FROM finance_import_batches b WHERE b.owner_id=$1 AND b.scope=$2 ${extra} ORDER BY b.created_at DESC, b.id LIMIT 100`, [owner, scope, ...params])
  ).rows.map(batchOf);
}
export function listFinanceImports(tx: Queryable, owner: string, scope: Scope) {
  return importBatches(tx, owner, scope);
}

// ---------- Cenários ----------
const scenarioOf = (row: Row): FinanceScenario => ({
  id: row.id as string,
  scope: row.scope as Scope,
  name: row.name as string,
  currency: row.currency as FinanceCurrency,
  months: row.months as number,
  adjustments: (typeof row.adjustments === 'string' ? JSON.parse(row.adjustments) : row.adjustments) as FinanceScenarioAdjustment[],
  ...(row.planning ? { planning: (typeof row.planning === 'string' ? JSON.parse(row.planning) : row.planning) as FinanceScenarioPlanning } : {}),
  source: row.source as FinanceScenario['source'],
  createdAt: iso(row.created_at as string | Date),
  version: row.version as number,
});
export async function listFinanceScenarios(tx: Queryable, owner: string, scope: Scope) {
  return (await tx.query<Row>('SELECT * FROM finance_scenarios WHERE owner_id=$1 AND scope=$2 ORDER BY name_key LIMIT 200', [owner, scope])).rows.map(scenarioOf);
}
async function scenarioRow(tx: Queryable, owner: string, scope: Scope, id: string, lock = false) {
  return (
    (await tx.query<Row>(`SELECT * FROM finance_scenarios WHERE owner_id=$1 AND scope=$2 AND id=$3${lock ? ' FOR UPDATE' : ''}`, [owner, scope, id])).rows[0] ??
    fail('NOT_FOUND', 'Cenário não encontrado neste âmbito.')
  );
}
async function assertCutCategories(tx: Queryable, owner: string, scope: Scope, definition: FinanceScenarioDefinition) {
  const ids = definition.adjustments.flatMap((a) => (a.kind === 'categoryCut' ? [a.categoryId] : []));
  if (!ids.length) return;
  const rows = (await tx.query<Row>("SELECT id FROM finance_categories WHERE owner_id=$1 AND scope=$2 AND nature='expense' AND id=ANY($3::uuid[])", [owner, scope, ids])).rows;
  if (rows.length !== ids.length) fail('VALIDATION_ERROR', 'Corte só em categorias de despesa existentes deste âmbito.');
}

/**
 * Projects balance and flow from recorded data; it reads only and never creates movements or obligations.
 * G4: sem dupla contagem (extrato que casa com título fica fora da média), mês corrente proporcional,
 * câmbio só por taxa declarada, regime de competência opcional e premissas/lacunas explícitas.
 */
export async function simulateFinanceScenario(tx: Queryable, owner: string, scope: Scope, definition: FinanceScenarioDefinition, today: string): Promise<FinanceScenarioProjection> {
  await assertCutCategories(tx, owner, scope, definition);
  const startMonth = today.slice(0, 7);
  const lastMonth = addMonths(startMonth, definition.months - 1);
  const rates = new Map((definition.planning?.exchangeRates ?? []).map((r) => [r.currency, r.rateMicros]));
  const currencies = [definition.currency, ...rates.keys()];
  const convert = (amount: number, currency: FinanceCurrency) => (currency === definition.currency ? amount : convertCents(amount, rates.get(currency)!));
  const gaps: string[] = [];
  const notes: string[] = [];
  const accounts = (await listFinanceAccounts(tx, owner, scope)).filter((a) => !a.archivedAt);
  const startBalanceCents = accounts.filter((a) => currencies.includes(a.currency)).reduce((s, a) => s + convert(a.balanceCents, a.currency), 0);
  const uncovered = [...new Set(accounts.filter((a) => !currencies.includes(a.currency)).map((a) => a.currency))];
  for (const c of uncovered) gaps.push(`Há contas em ${c} sem câmbio declarado: o saldo delas não entra na projeção.`);
  const historyFrom = `${addMonths(startMonth, -3)}-01`;
  const all = await listFinanceObligations(tx, owner, scope, today, `AND o.cancelled_at IS NULL AND to_char(o.due_date,'YYYY-MM')<=$3`, [lastMonth]);
  const uncoveredObligations = [...new Set(all.filter((o) => !currencies.includes(o.currency) && o.remainingCents > 0).map((o) => o.currency))];
  for (const c of uncoveredObligations) gaps.push(`Há títulos em ${c} sem câmbio declarado: eles não entram na projeção.`);
  const obligations = all
    .filter((o) => currencies.includes(o.currency) && o.remainingCents > 0)
    .map((o) => ({ direction: o.direction, categoryId: o.categoryId, dueDate: o.dueDate, competence: o.competence, remainingCents: convert(o.remainingCents, o.currency) }));
  const statements = (
    await listFinanceMovements(tx, owner, scope, `AND m.kind IN ('statement','direct') AND m.currency=ANY($3::text[]) AND m.date >= $4::date AND m.date < $5::date`, [currencies, historyFrom, `${startMonth}-01`])
  ).filter((m) => !m.reversedById && m.classification?.treatment !== 'transfer');
  // FIN-11: lançamento direto e linha de extrato do mesmo fato (mesma conta, sentido, valor, até 3 dias) contam uma vez só: fica o extrato.
  const importedPool = statements.filter((m) => m.kind === 'statement').map((m) => ({ m, taken: false }));
  const duplicateDirect = new Set<string>();
  for (const d of statements.filter((m) => m.kind === 'direct'))
    for (const s of importedPool)
      if (!s.taken && s.m.accountId === d.accountId && s.m.flow === d.flow && s.m.amountCents === d.amountCents && dayDistance(s.m.date, d.date) <= 3) {
        s.taken = true;
        duplicateDirect.add(d.id);
        break;
      }
  const history = statements.filter((m) => !duplicateDirect.has(m.id));
  const matchable = all
    .filter((o) => currencies.includes(o.currency))
    .map((o) => ({ id: o.id, direction: o.direction, amountCents: o.amountCents, dueDate: o.dueDate, currency: o.currency }));
  const excluded = new Set<string>();
  for (const c of currencies)
    for (const id of matchStatementsToObligations(
      history.filter((m) => m.currency === c),
      matchable.filter((o) => o.currency === c),
      SCENARIO_MATCH_WINDOW_DAYS,
    ))
      excluded.add(id);
  const used = history.filter((m) => !excluded.has(m.id));
  const monthsWithData = new Set(history.map((m) => m.date.slice(0, 7))).size;
  const sum = (flow: 'in' | 'out') => used.filter((m) => m.flow === flow).reduce((s, m) => s + convert(m.amountCents, m.currency), 0);
  const average = (total: number) => (monthsWithData ? Math.floor(total / monthsWithData) : 0);
  const currentMonth = currentMonthShare(today);
  const basis = definition.planning?.basis ?? 'cash';
  const sensitivityPercent = definition.planning?.sensitivityPercent ?? 0;
  if (!monthsWithData) gaps.push('Sem movimentos (importados ou lançados) nos últimos 3 meses completos: a média variável é zero.');
  else if (monthsWithData < 3) gaps.push(`Dados insuficientes: só ${monthsWithData} de 3 meses com movimentos. A média variável é pouco confiável como previsão.`);
  const monthlyOut = new Map<string, number>();
  for (const m of used) if (m.flow === 'out') monthlyOut.set(m.date.slice(0, 7), (monthlyOut.get(m.date.slice(0, 7)) ?? 0) + convert(m.amountCents, m.currency));
  if (monthlyOut.size >= 2) {
    const values = [...monthlyOut.values()].sort((a, b) => b - a);
    const rest = values.slice(1);
    const restAverage = rest.reduce((s, v) => s + v, 0) / rest.length;
    if (restAverage > 0 && values[0] > 2 * restAverage) gaps.push('Um mês pesa mais que o dobro dos demais nas despesas: pode ser atípico e distorcer a média e a previsão de longo prazo.');
  }
  if (duplicateDirect.size) notes.push(`${duplicateDirect.size} lançamento(s) direto(s) coincidem com linhas importadas e foram contados uma vez.`);
  notes.push(`Média variável: movimentos soltos (extratos e lançamentos diretos) dos últimos 3 meses completos (${monthsWithData} com dados), sem os lançamentos que casam com títulos.`);
  notes.push(`Mês corrente proporcional: ${currentMonth.remainingDays} de ${currentMonth.daysInMonth} dias restantes recebem a média.`);
  if (excluded.size) notes.push(`${excluded.size} lançamento(s) de extrato casam com títulos (mesmo valor e sentido, até ${SCENARIO_MATCH_WINDOW_DAYS} dias do vencimento) e ficaram fora da média.`);
  for (const r of definition.planning?.exchangeRates ?? [])
    notes.push(`Câmbio declarado: 1 ${r.currency} = ${(r.rateMicros / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 6 })} ${definition.currency} (informado em ${r.declaredOn}); nunca buscado da internet.`);
  if (basis === 'accrual') {
    notes.push('Competência: títulos pelo mês de competência declarado; sem competência, pelo mês do vencimento.');
    const before = all.filter((o) => currencies.includes(o.currency) && o.remainingCents > 0 && (o.competence ?? o.dueDate.slice(0, 7)) < startMonth).length;
    if (before) gaps.push(`${before} título(s) em aberto com competência anterior ao horizonte não entram no resultado por competência (continuam no caixa).`);
  }
  if (sensitivityPercent) notes.push(`Sensibilidade: receitas e despesas variam ±${sensitivityPercent}% nas faixas pessimista e otimista.`);
  if (definition.months > 36) gaps.push('Horizonte longo: só títulos já registrados e ajustes declarados entram; não há inflação, reajuste ou juros presumidos.');
  notes.push('Simulação não grava lançamentos nem movimenta caixa.');
  const projection = projectScenario({
    definition,
    startMonth,
    startBalanceCents,
    obligations,
    variableInCents: average(sum('in')),
    variableOutCents: average(sum('out')),
    currentMonth,
  });
  return {
    ...projection,
    assumptions: {
      basis,
      historyMonths: 3,
      monthsWithData,
      statementCount: used.length,
      directCount: used.filter((m) => m.kind === 'direct').length,
      duplicateDirectCount: duplicateDirect.size,
      insufficientData: monthsWithData < 3,
      excludedStatementCount: excluded.size,
      excludedStatementCents: history.filter((m) => excluded.has(m.id)).reduce((s, m) => s + convert(m.amountCents, m.currency), 0),
      matchWindowDays: SCENARIO_MATCH_WINDOW_DAYS,
      currentMonth,
      convertedCurrencies: [...rates.keys()],
      sensitivityPercent,
    },
    notes,
    gaps,
  };
}
export async function readFinanceIo(tx: Queryable, owner: string, scope: Scope, input: Record<string, unknown>, today: string): Promise<unknown> {
  const { view, ...rest } = input;
  switch (view) {
    case 'importPreview':
      return previewFinanceImport(tx, owner, scope, rest, today);
    case 'importMapping': {
      record(rest, ['accountId']);
      if (typeof rest.accountId !== 'string' || !/^[0-9a-f-]{36}$/i.test(rest.accountId)) fail('VALIDATION_ERROR', 'Escolha a conta.');
      const row = (await tx.query<Row>('SELECT mapping,file_name,updated_at FROM finance_import_mappings WHERE owner_id=$1 AND scope=$2 AND account_id=$3', [owner, scope, (rest.accountId as string).toLowerCase()])).rows[0];
      return row ? { mapping: parseImportMapping(row.mapping), fileName: row.file_name as string, updatedAt: iso(row.updated_at as string | Date) } : null;
    }
    case 'imports':
      record(rest, []);
      return listFinanceImports(tx, owner, scope);
    case 'scenarios':
      record(rest, []);
      return listFinanceScenarios(tx, owner, scope);
    case 'scenarioSimulate':
      record(rest, ['currency', 'months', 'adjustments'], ['planning']);
      return simulateFinanceScenario(tx, owner, scope, parseScenarioDefinition(rest), today);
    case 'scenario': {
      record(rest, ['id']);
      if (typeof rest.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(rest.id)) fail('VALIDATION_ERROR', 'Identificador inválido.');
      const scenario = scenarioOf(await scenarioRow(tx, owner, scope, (rest.id as string).toLowerCase()));
      return { scenario, projection: await simulateFinanceScenario(tx, owner, scope, scenario, today) };
    }
    default:
      return null;
  }
}
export const financeIoViews = new Set(['importPreview', 'importMapping', 'imports', 'scenarios', 'scenarioSimulate', 'scenario']);

export async function executeFinanceIo(
  tx: Queryable,
  owner: string,
  command: Extract<FinanceCommand, { type: 'financeImport.confirm' | 'financeImport.undo' | 'financeScenario.create' | 'financeScenario.delete' }>,
  now: string,
  today: string,
  source: OperationSource,
  operationId: string,
): Promise<Result> {
  const scope = command.scope;
  switch (command.type) {
    case 'financeImport.confirm':
      return confirmFinanceImport(tx, owner, command, now, today, source, operationId);
    case 'financeImport.undo':
      return undoFinanceImport(tx, owner, command, now, today, source, operationId);
    case 'financeScenario.create': {
      await assertCutCategories(tx, owner, scope, command);
      const id = randomUUID();
      await tx.query(
        `INSERT INTO finance_scenarios(id,owner_id,scope,name,name_key,currency,months,adjustments,source,created_at,updated_at,planning)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$10,$11::jsonb)`,
        [id, owner, scope, command.name, nameKey(command.name), command.currency, command.months, JSON.stringify(command.adjustments), source, now, command.planning ? JSON.stringify(command.planning) : null],
      );
      return { entityId: id, projectId: null, eventType: 'financeScenario.created', before: null, after: scenarioOf(await scenarioRow(tx, owner, scope, id)) };
    }
    case 'financeScenario.delete': {
      const before = scenarioOf(await scenarioRow(tx, owner, scope, command.scenarioId, true));
      if (before.version !== command.expectedVersion) fail('VERSION_CONFLICT', 'O cenário mudou depois da leitura. Reabra para conferir a versão atual.');
      await tx.query('DELETE FROM finance_scenarios WHERE owner_id=$1 AND scope=$2 AND id=$3', [owner, scope, command.scenarioId]);
      return { entityId: command.scenarioId, projectId: null, eventType: 'financeScenario.deleted', before, after: null };
    }
  }
}
