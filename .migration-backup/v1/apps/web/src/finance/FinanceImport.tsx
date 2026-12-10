// F3 — importar extrato CSV: escolher conta e colunas, conferir a prévia (nada é gravado) e decidir linha a linha.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  FinanceBook,
  FinanceCsvDelimiter,
  FinanceDateOrder,
  FinanceImportBatch,
  FinanceImportFormat,
  FinanceTextEncoding,
  FinanceImportLineStatus,
  FinanceImportMapping,
  FinanceImportPreview,
  FinanceImportPreviewLine,
} from '@imperador/contracts';
import { FINANCE_CSV_MAX_CHARS, decodeStatementBytes, detectCsvDelimiter, detectStatementFormat, parseCsv, parseStatementAmount } from '@imperador/domain';
import { Button, CheckboxField, DialogModal, FileField, SelectField, TextField } from '@imperador/interface-engine/controls';
import { DataGrid, EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { EnvironmentBoundary, useEnvironmentRead } from '../environment-ui';
import { messageOf, request } from '../api';
import { useApp } from '../state';
import { civilInput, civilLabel, civilToday, money, useFinanceSave } from './shared';

const statusLabel: Record<FinanceImportLineStatus, string> = {
  new: 'Nova',
  duplicate: 'Duplicada',
  conflict: 'Em conflito',
  invalid: 'Inválida',
};
const actionLabel = { import: 'Importar', ignore: 'Ignorar', reconcile: 'Conciliar' } as const;
const delimiterOptions = [
  { value: ';', label: 'Ponto e vírgula (;)' },
  { value: ',', label: 'Vírgula (,)' },
  { value: 'tab', label: 'Tabulação' },
];
const NONE = 'none';
const formatOptions = [
  { value: 'csv', label: 'CSV (planilha do banco)' },
  { value: 'ofx', label: 'OFX' },
  { value: 'qif', label: 'QIF' },
];
const encodingOptions = [
  { value: 'auto', label: 'Detectar (UTF-8 ou Latin-1)' },
  { value: 'utf-8', label: 'UTF-8' },
  { value: 'latin1', label: 'Latin-1 (Windows-1252)' },
];
const dateOrderOptions = [
  { value: 'dmy', label: 'Dia/mês/ano' },
  { value: 'mdy', label: 'Mês/dia/ano' },
  { value: 'ymd', label: 'Ano/mês/dia' },
];
const amountModeOptions = [
  { value: 'signed', label: 'Uma coluna de valor com sinal' },
  { value: 'split', label: 'Colunas separadas de débito e crédito' },
];
interface SavedMapping {
  mapping: FinanceImportMapping;
  fileName: string;
  updatedAt: string;
}

/** First guess for the mapping from header names; the person can always change it. */
function guessColumns(header: string[]) {
  const find = (pattern: RegExp) => header.findIndex((h) => pattern.test(h.normalize('NFD').replace(/\p{Diacritic}/gu, '')));
  const date = find(/data|date/i);
  const description = find(/hist|descri|lancamento|memo/i);
  const amount = find(/valor|montante|quantia|amount/i);
  const external = find(/^id$|identificador|documento|n[uú]mero/i);
  return {
    date: date >= 0 ? date : 0,
    description: description >= 0 ? description : 1,
    amount: amount >= 0 ? amount : 2,
    external: external >= 0 ? external : null,
  };
}

export function FinanceImport() {
  const { scope, session } = useApp();
  const book = useEnvironmentRead<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const batches = useEnvironmentRead<FinanceImportBatch[]>(`/api/v1/finance/imports?scope=${scope}`);
  const { run, busy, error, setError } = useFinanceSave();
  const [accountId, setAccountId] = useState('');
  const [fileName, setFileName] = useState('');
  const [csv, setCsv] = useState('');
  const [delimiter, setDelimiter] = useState<FinanceCsvDelimiter>(';');
  const [hasHeader, setHasHeader] = useState(true);
  const [columns, setColumns] = useState<{ date: number; description: number; amount: number; external: number | null }>({ date: 0, description: 1, amount: 2, external: null });
  const [invertSign, setInvertSign] = useState(false);
  const [format, setFormat] = useState<FinanceImportFormat>('csv');
  const [encoding, setEncoding] = useState<FinanceTextEncoding>('auto');
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [usedEncoding, setUsedEncoding] = useState('');
  const [amountMode, setAmountMode] = useState<'signed' | 'split'>('signed');
  const [debitColumn, setDebitColumn] = useState(2);
  const [creditColumn, setCreditColumn] = useState(3);
  const [dateOrder, setDateOrder] = useState<FinanceDateOrder>('dmy');
  const [rememberMapping, setRememberMapping] = useState(true);
  const [balanceText, setBalanceText] = useState('');
  const [balanceDate, setBalanceDate] = useState('');
  const [appliedSaved, setAppliedSaved] = useState('');
  const [preview, setPreview] = useState<FinanceImportPreview | null>(null);
  const [decisions, setDecisions] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState('');
  const [windowText, setWindowText] = useState('3');
  const [undoing, setUndoing] = useState<FinanceImportBatch | null>(null);
  const [undoReason, setUndoReason] = useState('');
  const matchWindowDays = /^\d{1,2}$/.test(windowText.trim()) && Number(windowText) <= 15 ? Number(windowText) : null;
  const accounts = (book.data?.accounts ?? []).filter((a) => !a.archivedAt);
  const header = useMemo(() => {
    if (!csv || format !== 'csv') return [];
    try {
      return parseCsv(csv.slice(0, 4000), delimiter)[0] ?? [];
    } catch {
      return [];
    }
  }, [csv, delimiter, format]);
  const columnOptions = header.map((h, i) => ({ value: String(i), label: hasHeader && h.trim() ? `${i + 1}. ${h.trim().slice(0, 40)}` : `Coluna ${i + 1}` }));
  const split = format === 'csv' && amountMode === 'split';
  const mapping: FinanceImportMapping = {
    delimiter,
    hasHeader,
    dateColumn: columns.date,
    descriptionColumn: columns.description,
    amountColumn: split ? null : columns.amount,
    externalIdColumn: columns.external,
    invertSign,
    format,
    ...(split ? { debitColumn, creditColumn } : {}),
    dateOrder,
  };
  const saved = useEnvironmentRead<SavedMapping | null>(accountId ? `/api/v1/finance/imports/mapping?scope=${scope}&accountId=${accountId}` : null);
  /** Parses the balance typed by the person; null when empty, undefined when invalid. */
  const statementBalance = (() => {
    if (!balanceText.trim()) return null;
    try {
      return parseStatementAmount(balanceText);
    } catch {
      return undefined;
    }
  })();
  const balanceFields = statementBalance === null || statementBalance === undefined ? {} : { statementBalanceCents: statementBalance, statementBalanceDate: civilInput(balanceDate) };
  function applySaved(value: SavedMapping) {
    const m = value.mapping;
    setFormat(m.format ?? 'csv');
    setDelimiter(m.delimiter);
    setHasHeader(m.hasHeader);
    setInvertSign(m.invertSign);
    setColumns({ date: m.dateColumn, description: m.descriptionColumn, amount: m.amountColumn ?? 2, external: m.externalIdColumn });
    setAmountMode(m.debitColumn != null ? 'split' : 'signed');
    if (m.debitColumn != null) setDebitColumn(m.debitColumn);
    if (m.creditColumn != null) setCreditColumn(m.creditColumn);
    setDateOrder(m.dateOrder ?? (m.format === 'qif' ? 'mdy' : 'dmy'));
    setAppliedSaved(value.fileName);
  }
  const reset = () => {
    setPreview(null);
    setDecisions({});
    setDone('');
  };
  async function select(file: File | null) {
    reset();
    setError('');
    if (!file) return;
    if (file.size > FINANCE_CSV_MAX_CHARS * 4) return setError('O arquivo é grande demais. Divida o extrato em partes de até 2.000 linhas.');
    const data = new Uint8Array(await file.arrayBuffer());
    setBytes(data);
    setEncoding('auto');
    setFileName(file.name.slice(0, 120));
    loadText(data, 'auto', file.name, true);
  }
  /** Decodes the bytes with the chosen encoding and (when `fresh`) guesses format, separator and columns. */
  function loadText(data: Uint8Array, chosen: FinanceTextEncoding, name: string, fresh: boolean) {
    let decoded;
    try {
      decoded = decodeStatementBytes(data, chosen);
    } catch (cause) {
      setCsv('');
      return setError(messageOf(cause));
    }
    const text = decoded.text;
    setUsedEncoding(decoded.encoding === 'latin1' ? 'Latin-1' : decoded.encoding === 'utf-16' ? 'UTF-16' : 'UTF-8');
    if (text.length > FINANCE_CSV_MAX_CHARS) {
      setCsv('');
      return setError('O arquivo é grande demais. Divida o extrato em partes de até 2.000 linhas.');
    }
    setCsv(text);
    if (!fresh) return;
    const guessedFormat = detectStatementFormat(name, text);
    setFormat(guessedFormat);
    setDateOrder(guessedFormat === 'qif' ? 'mdy' : 'dmy');
    const guessed = detectCsvDelimiter(text);
    setDelimiter(guessed);
    setAppliedSaved('');
    try {
      const head = guessedFormat === 'csv' ? (parseCsv(text.slice(0, 4000), guessed)[0] ?? []) : [];
      const g = guessColumns(head);
      setColumns({ date: g.date, description: g.description, amount: g.amount, external: g.external });
    } catch {
      /* The preview reports the CSV problem with its line. */
    }
    // Reuses the mapping saved for the account when the file has the same shape (CSV).
    const previous = saved.data;
    if (previous && guessedFormat === (previous.mapping.format ?? 'csv')) applySaved(previous);
  }
  async function loadPreview() {
    setError('');
    reset();
    if (!accountId) return setError('Escolha a conta do extrato.');
    if (!csv) return setError('Escolha o arquivo CSV.');
    if (matchWindowDays === null) return setError('Janela de casamento: de 0 a 15 dias.');
    if (statementBalance === undefined) return setError('Saldo do extrato: use o formato 1.234,56.');
    if (statementBalance !== null && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(civilInput(balanceDate))) return setError('Informe a data do saldo do extrato.');
    setLoading(true);
    try {
      const body = { accountId, fileName: fileName || 'extrato.csv', csv, mapping, matchWindowDays, ...balanceFields };
      setPreview(
        await request<FinanceImportPreview>(`/api/v1/finance/imports/preview?scope=${scope}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session!.csrfToken },
          body: JSON.stringify(body),
        }),
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setLoading(false);
    }
  }
  const choice = (line: FinanceImportPreviewLine) => decisions[line.line] ?? line.defaultAction ?? '';
  const pending = (preview?.lines ?? []).filter((l) => l.status === 'conflict' && !choice(l)).length;
  async function confirm() {
    if (!preview) return;
    if (pending) return setError(`Decida as ${pending} linha(s) em conflito antes de confirmar.`);
    const list = Object.entries(decisions).map(([line, value]) => {
      const [action, movementId] = value.split(':');
      return { line: Number(line), action: action as 'import' | 'ignore' | 'reconcile', movementId: movementId ?? null };
    });
    const result = await run({
      type: 'financeImport.confirm',
      scope,
      accountId,
      fileName: fileName || 'extrato.csv',
      csv,
      mapping,
      previewToken: preview.previewToken,
      decisions: list,
      matchWindowDays: preview.matchWindowDays,
      rememberMapping,
      ...balanceFields,
    });
    if (result) {
      reset();
      setDone('Importação registrada. Os lançamentos já aparecem no extrato da conta.');
      batches.refresh();
      saved.refresh();
    }
  }
  async function confirmUndo() {
    if (!undoing) return;
    const result = await run({ type: 'financeImport.undo', scope, batchId: undoing.id, date: civilToday(), reason: undoReason.trim() });
    if (result) {
      setUndoing(null);
      setUndoReason('');
      setDone('Lote desfeito: cada movimento importado recebeu um estorno auditado. As linhas podem ser importadas de novo.');
      batches.refresh();
    }
  }
  const step = !accountId ? 1 : !csv ? 2 : !preview ? 3 : 4;
  const steps = ['Conta', 'Arquivo', 'Mapeamento e prévia', 'Confirmar'];
  const account = accounts.find((a) => a.id === accountId);
  return (
    <div className="finance-stack">
      <Surface label="Importar extrato">
        <SectionHeader
          title="Importar extrato (CSV, OFX ou QIF)"
          description="A prévia não grava nada. Duplicadas são ignoradas por padrão; linhas em conflito pedem sua decisão. Confirmar registra tudo de uma vez."
        />
        <ol className="finance-stepper" aria-label="Etapas da importação">
          {steps.map((label, index) => (
            <li key={label} data-state={index + 1 < step ? 'done' : index + 1 === step ? 'current' : 'next'} aria-current={index + 1 === step ? 'step' : undefined}>
              <span className="finance-step-number">{index + 1}</span> {label}
            </li>
          ))}
        </ol>
        {!accounts.length && (
          <p className="field-help" role="status">
            A conta fica indisponível porque nenhuma conta foi cadastrada neste âmbito. <Link to="/financeiro/contas">Cadastrar conta</Link>
          </p>
        )}
        <div className="record-form finance-import-form">
          <div className="task-plan-row finance-import-row">
            <label>
              Conta
              <SelectField
                aria-label="Conta do extrato"
                value={accountId}
                placeholder={accounts.length ? 'Escolha' : 'Cadastre uma conta primeiro'}
                options={accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))}
                onValueChange={(value) => {
                  setAccountId(value);
                  reset();
                }}
              />
            </label>
            <label>
              Formato do arquivo
              <SelectField
                aria-label="Formato do arquivo"
                value={format}
                options={formatOptions}
                onValueChange={(value) => {
                  setFormat(value as FinanceImportFormat);
                  setDateOrder(value === 'qif' ? 'mdy' : 'dmy');
                  reset();
                }}
              />
            </label>
            {format === 'csv' && (
              <label>
                Separador
                <SelectField
                  aria-label="Separador de colunas"
                  value={delimiter}
                  options={delimiterOptions}
                  onValueChange={(value) => {
                    setDelimiter(value as FinanceCsvDelimiter);
                    reset();
                  }}
                />
              </label>
            )}
          </div>
          <FileField label="Escolher arquivo (CSV, OFX ou QIF)" accept=".csv,.ofx,.qfx,.qif,text/csv,text/plain" fileName={fileName} disabled={busy || loading} onSelect={(file) => void select(file)} />
          {bytes && (
            <div className="task-plan-row finance-import-row">
              <label>
                Codificação do texto
                <SelectField
                  aria-label="Codificação do texto"
                  value={encoding}
                  options={encodingOptions}
                  onValueChange={(value) => {
                    setEncoding(value as FinanceTextEncoding);
                    loadText(bytes, value as FinanceTextEncoding, fileName, false);
                    reset();
                  }}
                />
                <span className="field-help">Lido como {usedEncoding || 'UTF-8'}. Se os acentos aparecerem trocados, escolha Latin-1.</span>
              </label>
              {(format === 'qif' || format === 'csv') && (
                <label>
                  Ordem da data
                  <SelectField
                    aria-label="Ordem da data"
                    value={dateOrder}
                    options={dateOrderOptions}
                    onValueChange={(value) => {
                      setDateOrder(value as FinanceDateOrder);
                      reset();
                    }}
                  />
                </label>
              )}
            </div>
          )}
          {appliedSaved && (
            <p className="field-help" role="status">
              Mapeamento salvo desta conta aplicado (última importação: {appliedSaved}). Ajuste abaixo se este arquivo for diferente.
            </p>
          )}
          <p className="field-help">Até 2.000 linhas. Valores no formato 1.234,56 (negativo = saída). OFX e QIF dispensam o mapeamento de colunas.</p>
          <p className="field-help finance-csv-example">
            Exemplo [Fictício]: <code>Data;Descrição;Valor</code> · <code>03/02/2030;Mercado;-123,45</code>
          </p>
          <label className="finance-window-field">
            Janela de casamento (dias)
            <TextField
              aria-label="Janela de casamento em dias"
              inputMode="numeric"
              value={windowText}
              aria-invalid={matchWindowDays === null || undefined}
              onChange={(event) => {
                setWindowText(event.target.value);
                reset();
              }}
            />
            <span className="field-help">De 0 a 15. Sugere conciliar com baixas e transferências registradas até esse número de dias da data do extrato.</span>
          </label>
          {csv && (
            <div className="task-plan-row finance-import-row">
              <label>
                Saldo final do extrato (opcional)
                <TextField aria-label="Saldo final do extrato" inputMode="decimal" value={balanceText} placeholder="1.234,56" onChange={(event) => { setBalanceText(event.target.value); reset(); }} aria-invalid={statementBalance === undefined || undefined} />
                <span className="field-help">Para conferir com o saldo da conta. Em OFX, o saldo do arquivo é usado se este campo ficar vazio.</span>
              </label>
              <label>
                Data do saldo (DD/MM/AAAA)
                <TextField aria-label="Data do saldo do extrato" value={balanceDate} placeholder="28/02/2030" onChange={(event) => { setBalanceDate(event.target.value); reset(); }} />
              </label>
            </div>
          )}
          {format === 'csv' && header.length > 0 && (
            <>
              <CheckboxField
                label="A primeira linha é cabeçalho"
                checked={hasHeader}
                onCheckedChange={(checked) => {
                  setHasHeader(checked === true);
                  reset();
                }}
              />
              <div className="task-plan-row finance-import-columns">
                {(
                  [
                    ['date', 'Coluna da data'],
                    ['description', 'Coluna da descrição'],
                    ...(amountMode === 'signed' ? [['amount', 'Coluna do valor'] as const] : []),
                  ] as const
                ).map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <SelectField
                      aria-label={label}
                      value={String(columns[key])}
                      options={columnOptions}
                      onValueChange={(value) => {
                        setColumns({ ...columns, [key]: Number(value) });
                        reset();
                      }}
                    />
                  </label>
                ))}
                <label>
                  Como o valor aparece
                  <SelectField
                    aria-label="Como o valor aparece"
                    value={amountMode}
                    options={amountModeOptions}
                    onValueChange={(value) => {
                      setAmountMode(value as 'signed' | 'split');
                      reset();
                    }}
                  />
                </label>
                {amountMode === 'split' && (
                  <>
                    <label>
                      Coluna de débito (saídas)
                      <SelectField aria-label="Coluna de débito" value={String(debitColumn)} options={columnOptions} onValueChange={(value) => { setDebitColumn(Number(value)); reset(); }} />
                    </label>
                    <label>
                      Coluna de crédito (entradas)
                      <SelectField aria-label="Coluna de crédito" value={String(creditColumn)} options={columnOptions} onValueChange={(value) => { setCreditColumn(Number(value)); reset(); }} />
                    </label>
                  </>
                )}
                <label>
                  Identificador externo (opcional)
                  <SelectField
                    aria-label="Coluna do identificador externo"
                    value={columns.external === null ? NONE : String(columns.external)}
                    options={[{ value: NONE, label: 'Nenhuma' }, ...columnOptions]}
                    onValueChange={(value) => {
                      setColumns({ ...columns, external: value === NONE ? null : Number(value) });
                      reset();
                    }}
                  />
                </label>
              </div>
              <CheckboxField
                label="Inverter sinal (o banco exporta débitos como positivos)"
                checked={invertSign}
                onCheckedChange={(checked) => {
                  setInvertSign(checked === true);
                  reset();
                }}
              />
            </>
          )}
          <div className="actions">
            <Button variant="primary" disabled={busy || loading || !csv || !accountId} onClick={() => void loadPreview()}>
              {loading ? 'Gerando prévia…' : 'Gerar prévia'}
            </Button>
          </div>
          {error && <p role="alert">{error}</p>}
          {done && (
            <p role="status">
              {done} {account && <Link to={`/financeiro/contas/${account.id}`}>Abrir {account.name}</Link>}
            </p>
          )}
        </div>
      </Surface>
      {preview && (
        <Surface label="Prévia da importação">
          <SectionHeader
            title="Prévia da importação"
            description={`${preview.counts.new} nova(s) · ${preview.counts.duplicate} duplicada(s) · ${preview.counts.conflict} em conflito · ${preview.counts.invalid} inválida(s). Nada foi gravado.`}
            actions={
              <Button variant="primary" size="compact" disabled={busy || pending > 0} onClick={() => void confirm()}>
                {busy ? 'Registrando…' : 'Confirmar importação'}
              </Button>
            }
          />
          {preview.meta && preview.meta.format !== 'csv' && (
            <p className="field-help" role="status">
              Arquivo {preview.meta.format.toUpperCase()}
              {preview.meta.currency ? ` · moeda declarada ${preview.meta.currency}` : ''}
              {preview.meta.currency && preview.meta.currency !== preview.currency ? ` — diferente da moeda da conta (${preview.currency}). Confira a conta antes de confirmar.` : ''}
            </p>
          )}
          {preview.balanceCheck && (
            <p role="status" data-state={preview.balanceCheck.matches ? 'ok' : 'warning'}>
              {preview.balanceCheck.matches
                ? `Saldo conferido: a conta fecha em ${money(preview.balanceCheck.statementCents, preview.currency)}${preview.balanceCheck.statementDate ? ` em ${civilLabel(preview.balanceCheck.statementDate)}` : ''} com as linhas novas.`
                : `Saldo divergente: o extrato informa ${money(preview.balanceCheck.statementCents, preview.currency)}${preview.balanceCheck.statementDate ? ` em ${civilLabel(preview.balanceCheck.statementDate)}` : ''} (${preview.balanceCheck.source === 'file' ? 'lido do arquivo' : 'informado por você'}), a conta teria ${money(preview.balanceCheck.projectedCents, preview.currency)}; diferença de ${money(preview.balanceCheck.differenceCents, preview.currency)}. Linhas em conflito, ignoradas ou inválidas, ou lançamentos fora do extrato, explicam a diferença.`}
            </p>
          )}
          <CheckboxField label="Guardar este mapeamento como padrão desta conta" checked={rememberMapping} onCheckedChange={(checked) => setRememberMapping(checked === true)} />
          {pending > 0 && <p className="field-help">Faltam {pending} decisão(ões) em linhas em conflito.</p>}
          <DataGrid
            caption="Linhas do arquivo e decisão"
            rows={preview.lines}
            rowKey={(row) => String(row.line)}
            columns={[
              { key: 'line', label: 'Linha', size: 'identity', mono: true, render: (row) => row.line },
              { key: 'date', label: 'Data', mono: true, render: (row) => (row.date ? civilLabel(row.date) : null) },
              { key: 'desc', label: 'Descrição', size: 'flex', render: (row) => row.description || null },
              {
                key: 'amount',
                label: 'Valor',
                align: 'end',
                mono: true,
                render: (row) => (row.amountCents === null ? null : `${row.amountCents > 0 ? '+' : ''}${money(row.amountCents, preview.currency)}`),
              },
              {
                key: 'status',
                label: 'Situação',
                render: (row) => (
                  <span className="finance-import-status" data-status={row.status} title={row.message ?? undefined}>
                    {statusLabel[row.status]}
                    {row.message && <small className="field-help">{row.message}</small>}
                    {(row.status === 'new' || row.status === 'conflict') && row.obligationCandidates.length > 0 && (
                      <small className="field-help">Título aberto compatível: {row.obligationCandidates.map((c) => `${c.description} (restante ${money(c.remainingCents, preview.currency)})`).join(' · ')} — vincule em Classificar.</small>
                    )}
                  </span>
                ),
              },
              {
                key: 'decision',
                label: 'Decisão',
                render: (row) =>
                  row.status === 'invalid' ? (
                    'Não importada'
                  ) : (
                    <SelectField
                      aria-label={`Decisão da linha ${row.line}`}
                      size="compact"
                      value={choice(row)}
                      placeholder="Decida"
                      options={row.allowed.flatMap((action) =>
                        action === 'reconcile'
                          ? row.candidates
                              .filter((c) => c.origin === 'manual' && c.movementId)
                              .map((c) => ({ value: `reconcile:${c.movementId}`, label: `Conciliar com ${civilLabel(c.date)} · ${c.description.slice(0, 30)}` }))
                          : [{ value: action, label: actionLabel[action] }],
                      )}
                      onValueChange={(value) => setDecisions({ ...decisions, [row.line]: value })}
                    />
                  ),
              },
            ]}
          />
        </Surface>
      )}
      <Surface label="Importações recentes">
        <SectionHeader title="Importações recentes" description="Cada confirmação é um lote auditado, com a origem (você, Atena ou Dot)." />
        <EnvironmentBoundary data={batches.data} error={batches.error} refresh={batches.refresh}>
          {batches.data && batches.data.length === 0 ? (
            <EmptyState title="Nenhuma importação" description="Os lotes confirmados aparecem aqui." />
          ) : (
            <DataGrid
              caption="Lotes de importação"
              rows={batches.data ?? []}
              rowKey={(row) => row.id}
              columns={[
                { key: 'when', label: 'Quando', mono: true, render: (row) => civilLabel(row.createdAt.slice(0, 10)) },
                { key: 'file', label: 'Arquivo', size: 'flex', render: (row) => row.fileName },
                { key: 'account', label: 'Conta', render: (row) => <Link to={`/financeiro/contas/${row.accountId}`}>{book.data?.accounts.find((a) => a.id === row.accountId)?.name ?? 'Conta'}</Link> },
                { key: 'imported', label: 'Importadas', align: 'end', mono: true, render: (row) => row.importedCount },
                { key: 'reconciled', label: 'Conciliadas', align: 'end', mono: true, render: (row) => row.reconciledCount },
                { key: 'ignored', label: 'Ignoradas', align: 'end', mono: true, render: (row) => row.ignoredCount },
                { key: 'source', label: 'Origem', render: (row) => ({ user: 'Você', atena: 'Atena', dot: 'Dot' })[row.source] },
                {
                  key: 'undo',
                  label: 'Lote',
                  render: (row) =>
                    row.undoneAt ? (
                      <span className="field-help">Desfeito em {civilLabel(row.undoneAt.slice(0, 10))}</span>
                    ) : row.reconciledCount > 0 ? (
                      <span className="field-help">Com conciliação: estorne individualmente</span>
                    ) : row.importedCount === 0 ? (
                      <span className="field-help">Sem movimentos</span>
                    ) : (
                      <Button variant="text" size="compact" disabled={busy} onClick={() => setUndoing(row)} aria-label={`Desfazer lote ${row.fileName}`}>
                        Desfazer lote
                      </Button>
                    ),
                },
              ]}
            />
          )}
        </EnvironmentBoundary>
      </Surface>
      <DialogModal
        open={Boolean(undoing)}
        onOpenChange={(open) => {
          if (!open) setUndoing(null);
        }}
        title="Desfazer lote de importação"
        description={
          undoing
            ? `Estorna os ${undoing.importedCount} movimento(s) importados de ${undoing.fileName} com data de hoje. O lote e os estornos ficam no histórico; nada é apagado.`
            : ''
        }
      >
        <form
          className="record-form"
          onSubmit={(event) => {
            event.preventDefault();
            void confirmUndo();
          }}
        >
          <label>
            Motivo
            <TextField value={undoReason} maxLength={300} required onChange={(event) => setUndoReason(event.target.value)} />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="form-actions">
            <Button type="submit" variant="primary" disabled={busy || !undoReason.trim()}>
              Desfazer lote
            </Button>
          </div>
        </form>
      </DialogModal>
    </div>
  );
}
