import { useState } from "react";
import type {
  FinanceAccount,
  FinanceImportAction,
  FinanceImportBatch,
  FinanceImportDecision,
  FinanceImportInput,
  FinanceImportMapping,
  FinanceImportPreview,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtDateTime, messageOf, postJson } from "@/lib/v1-api";
import { formatFinanceMoney as money } from "@/lib/finance-money";
import {
  buildFinanceImportCommand,
  defaultFinanceImportDecisions,
  financeImportDecisionsComplete,
} from "@/lib/finance-import-decisions";
import {
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  Skeleton,
} from "./kit";

const statusNames = {
  new: "Nova",
  duplicate: "Duplicata",
  conflict: "Ambígua",
  invalid: "Inválida",
};
const actionNames: Record<FinanceImportAction, string> = {
  import: "Importar como novo movimento",
  ignore: "Ignorar",
  reconcile: "Conciliar com movimento existente",
};
const initialMapping: FinanceImportMapping = {
  delimiter: ";",
  hasHeader: true,
  dateColumn: 0,
  descriptionColumn: 1,
  amountColumn: 2,
  externalIdColumn: null,
  invertSign: false,
  format: "csv",
  dateOrder: "dmy",
};

export function FinanceImport({
  accounts,
  today,
}: {
  accounts: FinanceAccount[];
  today: string;
}) {
  const { scope, session, run, pending } = useV1();
  const history = useV1Query<FinanceImportBatch[]>(
    `/api/v1/finance/imports?scope=${scope}`,
  );
  const [form, setForm] = useState<FinanceImportInput>({
    accountId: "",
    fileName: "",
    csv: "",
    mapping: initialMapping,
  });
  const [prepared, setPrepared] = useState<{
    input: FinanceImportInput;
    preview: FinanceImportPreview;
  } | null>(null);
  const [decisions, setDecisions] = useState<
    Record<number, FinanceImportDecision | undefined>
  >({});
  const [confirmed, setConfirmed] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [receipt, setReceipt] = useState("");
  const [undo, setUndo] = useState<FinanceImportBatch | null>(null);
  const [undoForm, setUndoForm] = useState({ date: today, reason: "" });
  const [undoError, setUndoError] = useState("");
  const busy = pending || previewing;
  const edit = (patch: Partial<FinanceImportInput>) => {
    setForm((value) => ({ ...value, ...patch }));
    setPrepared(null);
    setDecisions({});
    setConfirmed(false);
    setErrorMessage("");
    setReceipt("");
  };
  const mapping = (patch: Partial<FinanceImportMapping>) =>
    edit({ mapping: { ...form.mapping, ...patch } });
  const preview = async () => {
    setPreviewing(true);
    setErrorMessage("");
    setPrepared(null);
    setConfirmed(false);
    setReceipt("");
    try {
      const result = await postJson<FinanceImportPreview>(
        session.csrfToken,
        `/api/v1/finance/imports/preview?scope=${scope}`,
        form,
      );
      setPrepared({ input: form, preview: result });
      setDecisions(defaultFinanceImportDecisions(result));
    } catch (error) {
      setErrorMessage(messageOf(error));
    } finally {
      setPreviewing(false);
    }
  };
  const complete =
    !!prepared && financeImportDecisionsComplete(prepared.preview, decisions);
  const save = async () => {
    if (!prepared || !complete || !confirmed || busy) return;
    setErrorMessage("");
    const result = await run(
      buildFinanceImportCommand(
        scope,
        prepared.input,
        prepared.preview,
        decisions,
      ),
      "Importação confirmada conforme as decisões revisadas.",
      { onError: (error) => setErrorMessage(messageOf(error)) },
    );
    if (result) {
      setReceipt(
        "Importação confirmada. Consulte o lote abaixo e os movimentos da conta.",
      );
      setPrepared(null);
      setDecisions({});
      setConfirmed(false);
    } else {
      setPrepared(null);
      setConfirmed(false);
    }
  };
  return (
    <>
      <p className="c-item-sub">
        O arquivo é lido para prévia. Somente a confirmação das decisões
        registra movimentos; ambiguidades exigem escolha e duplicatas não são
        somadas novamente.
      </p>
      <div className="c-row">
        <Field label="Conta do extrato">
          <DarkSelect
            value={form.accountId}
            disabled={busy}
            onChange={(accountId) => edit({ accountId })}
            options={[
              { value: "", label: "Escolha a conta e confira a moeda" },
              ...accounts
                .filter((account) => !account.archivedAt)
                .map((account) => ({
                  value: account.id,
                  label: `${account.name} · ${account.currency}`,
                })),
            ]}
            testId="select-import-account"
          />
        </Field>
        <Field label="Arquivo CSV, OFX ou QIF">
          <input
            className="c-input"
            type="file"
            accept=".csv,.ofx,.qif,.txt"
            disabled={busy}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              try {
                const csv = await file.text();
                const extension = file.name.split(".").at(-1)?.toLowerCase();
                edit({
                  csv,
                  fileName: file.name,
                  mapping: {
                    ...form.mapping,
                    format:
                      extension === "ofx" || extension === "qif"
                        ? extension
                        : "csv",
                  },
                });
              } catch {
                setErrorMessage(
                  "Não foi possível ler o arquivo. O preenchimento anterior foi preservado.",
                );
              }
            }}
            data-testid="input-finance-import-file"
          />
        </Field>
      </div>
      <div className="c-row">
        <Field label="Nome do arquivo">
          <input
            className="c-input"
            value={form.fileName}
            disabled={busy}
            onChange={(event) => edit({ fileName: event.target.value })}
          />
        </Field>
        <Field label="Formato">
          <DarkSelect
            value={form.mapping.format ?? "csv"}
            disabled={busy}
            onChange={(value) =>
              mapping({ format: value as "csv" | "ofx" | "qif" })
            }
            options={[
              { value: "csv", label: "CSV" },
              { value: "ofx", label: "OFX" },
              { value: "qif", label: "QIF" },
            ]}
          />
        </Field>
      </div>
      <Field label="Conteúdo do extrato">
        <textarea
          className="c-input"
          style={{ minHeight: 120 }}
          value={form.csv}
          disabled={busy}
          onChange={(event) => edit({ csv: event.target.value })}
          data-testid="input-finance-import-text"
        />
      </Field>
      {(!form.mapping.format || form.mapping.format === "csv") && (
        <details className="c-more" data-testid="finance-import-mapping" open={Boolean(errorMessage) || undefined}>
          <summary>Opções avançadas do CSV: separador, colunas e sinal (padrões já aplicados)</summary>
          <div className="c-row3">
            <Field label="Separador">
              <DarkSelect
                value={form.mapping.delimiter}
                disabled={busy}
                onChange={(delimiter) =>
                  mapping({ delimiter: delimiter as ";" | "," | "tab" })
                }
                options={[
                  { value: ";", label: "Ponto e vírgula" },
                  { value: ",", label: "Vírgula" },
                  { value: "tab", label: "Tabulação" },
                ]}
              />
            </Field>
            <Field label="Ordem da data">
              <DarkSelect
                value={form.mapping.dateOrder ?? "dmy"}
                disabled={busy}
                onChange={(dateOrder) =>
                  mapping({ dateOrder: dateOrder as "dmy" | "mdy" | "ymd" })
                }
                options={[
                  { value: "dmy", label: "Dia / mês / ano" },
                  { value: "mdy", label: "Mês / dia / ano" },
                  { value: "ymd", label: "Ano / mês / dia" },
                ]}
              />
            </Field>
            <label>
              <input
                type="checkbox"
                disabled={busy}
                checked={form.mapping.hasHeader}
                onChange={(event) =>
                  mapping({ hasHeader: event.target.checked })
                }
              />{" "}
              Primeira linha contém cabeçalhos
            </label>
          </div>
          <div className="c-row3">
            {(
              [
                ["dateColumn", "Coluna da data"],
                ["descriptionColumn", "Coluna da descrição"],
                ["amountColumn", "Coluna do valor assinado"],
              ] as const
            ).map(([field, label]) => (
              <Field key={field} label={`${label} (primeira = 1)`}>
                <input
                  className="c-input"
                  type="number"
                  min={1}
                  disabled={busy}
                  value={(form.mapping[field] ?? 0) + 1}
                  onChange={(event) =>
                    mapping({ [field]: Number(event.target.value) - 1 })
                  }
                />
              </Field>
            ))}
          </div>
          <div className="c-row">
            <Field label="Coluna do identificador externo (opcional)">
              <input
                className="c-input"
                type="number"
                min={1}
                disabled={busy}
                value={
                  form.mapping.externalIdColumn === null
                    ? ""
                    : form.mapping.externalIdColumn + 1
                }
                onChange={(event) =>
                  mapping({
                    externalIdColumn:
                      event.target.value === ""
                        ? null
                        : Number(event.target.value) - 1,
                  })
                }
              />
            </Field>
            <label>
              <input
                type="checkbox"
                disabled={busy}
                checked={form.mapping.invertSign}
                onChange={(event) =>
                  mapping({ invertSign: event.target.checked })
                }
              />{" "}
              Inverter o sinal dos valores
            </label>
          </div>
        </details>
      )}
      <button
        className="c-secondary"
        disabled={
          busy || !form.accountId || !form.fileName.trim() || !form.csv.trim()
        }
        onClick={() => void preview()}
        data-testid="button-preview-finance-import"
      >
        {previewing ? "Preparando prévia…" : "Gerar / atualizar prévia"}
      </button>
      {errorMessage && (
        <p role="alert">
          {errorMessage} O arquivo e o mapeamento foram preservados. Atualize a
          prévia antes de confirmar.
        </p>
      )}
      {receipt && <p role="status">{receipt}</p>}
      {prepared && (
        <section
          className="c-card c-pad"
          style={{ marginTop: 16 }}
          data-testid="finance-import-preview"
        >
          <h3>Prévia em {prepared.preview.currency}</h3>
          <p className="c-item-sub">
            {Object.entries(prepared.preview.counts)
              .map(
                ([status, count]) =>
                  `${count} ${statusNames[status as keyof typeof statusNames].toLowerCase()}`,
              )
              .join(" · ")}
          </p>
          <div className="c-finance-preview">
            <table>
              <thead>
                <tr>
                  <th>Linha e situação</th>
                  <th>Data / descrição</th>
                  <th>Valor ({prepared.preview.currency})</th>
                  <th>Decisão</th>
                </tr>
              </thead>
              <tbody>
                {prepared.preview.lines.map((line) => (
                  <tr key={line.line}>
                    <td>
                      {line.line} · {statusNames[line.status]}
                      {line.message && <p>{line.message}</p>}
                    </td>
                    <td>
                      {line.date ?? "Data inválida"}
                      <p>{line.description}</p>
                    </td>
                    <td>
                      {line.amountCents === null
                        ? "Não interpretado"
                        : money(line.amountCents, prepared.preview.currency)}
                    </td>
                    <td>
                      {!line.allowed.length ? (
                        <p>
                          Corrija esta linha no conteúdo ou no mapeamento e gere
                          outra prévia.
                        </p>
                      ) : (
                        <DarkSelect
                          value={decisions[line.line]?.action ?? ""}
                          disabled={busy}
                          onChange={(action) => {
                            setDecisions((current) => ({
                              ...current,
                              [line.line]: action
                                ? {
                                    line: line.line,
                                    action: action as FinanceImportAction,
                                    movementId: null,
                                  }
                                : undefined,
                            }));
                            setConfirmed(false);
                          }}
                          options={[
                            { value: "", label: "Escolha uma decisão" },
                            ...line.allowed.map((action) => ({
                              value: action,
                              label: actionNames[action],
                            })),
                          ]}
                          ariaLabel={`Decisão da linha ${line.line}`}
                        />
                      )}
                      {decisions[line.line]?.action === "reconcile" && (
                        <DarkSelect
                          value={decisions[line.line]?.movementId ?? ""}
                          disabled={busy}
                          onChange={(movementId) => {
                            setDecisions((current) => ({
                              ...current,
                              [line.line]: {
                                line: line.line,
                                action: "reconcile",
                                movementId: movementId || null,
                              },
                            }));
                            setConfirmed(false);
                          }}
                          options={[
                            {
                              value: "",
                              label: "Escolha o movimento correspondente",
                            },
                            ...line.candidates
                              .filter(
                                (candidate) =>
                                  candidate.origin === "manual" &&
                                  candidate.movementId,
                              )
                              .map((candidate) => ({
                                value: candidate.movementId!,
                                label: `${candidate.date} · ${candidate.description} · ${money(candidate.amountCents, prepared.preview.currency)}`,
                              })),
                          ]}
                          ariaLabel={`Movimento correspondente à linha ${line.line}`}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {prepared.preview.balanceCheck && (
            <p className="c-item-sub">
              Conferência padrão da prévia: saldo declarado{" "}
              {money(
                prepared.preview.balanceCheck.statementCents,
                prepared.preview.currency,
              )}
              , projeção{" "}
              {money(
                prepared.preview.balanceCheck.projectedCents,
                prepared.preview.currency,
              )}
              , diferença{" "}
              {money(
                prepared.preview.balanceCheck.differenceCents,
                prepared.preview.currency,
              )}
              . A projeção considera as linhas novas antes das alterações nas
              decisões.
            </p>
          )}
          <label style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy || !complete}
              onChange={(event) => setConfirmed(event.target.checked)}
            />{" "}
            Conferi a conta, a moeda e as decisões de todas as linhas.
          </label>
          <button
            className="c-primary"
            style={{ marginTop: 12 }}
            disabled={busy || !complete || !confirmed}
            onClick={() => void save()}
            data-testid="button-confirm-finance-import"
          >
            Confirmar decisões da importação
          </button>
        </section>
      )}
      <section className="c-section">
        <h3>Lotes confirmados</h3>
        {history.isLoading ? (
          <Skeleton rows={2} />
        ) : history.isError ? (
          <ErrorState error={history.error} onRetry={() => history.refetch()} />
        ) : !history.data?.length ? (
          <Empty title="Nenhuma importação confirmada">
            Gerar uma prévia não cria um lote.
          </Empty>
        ) : (
          <div className="c-list">
            {history.data.map((batch) => (
              <article className="c-item c-finance-item" key={batch.id}>
                <div className="c-item-main">
                  <strong>{batch.fileName}</strong>
                  <div className="c-item-sub">
                    {fmtDateTime(batch.createdAt)} ·{" "}
                    {accounts.find((account) => account.id === batch.accountId)
                      ?.name ?? "Conta vinculada"}{" "}
                    · {batch.importedCount} importadas · {batch.reconciledCount}{" "}
                    conciliadas · {batch.ignoredCount} ignoradas
                    {batch.undoneAt ? " · Desfeito" : ""}
                  </div>
                </div>
                {!batch.undoneAt && (
                  <button
                    className="c-secondary c-sm"
                    onClick={() => {
                      setUndo(batch);
                      setUndoForm({ date: today, reason: "" });
                      setUndoError("");
                    }}
                  >
                    Desfazer lote
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
      <Modal
        open={!!undo}
        onClose={() => {
          if (!pending) setUndo(null);
        }}
        title="Desfazer importação confirmada"
        kicker="Financeiro · Estorno do lote"
        footer={
          <div className="c-finance-actions">
            <button
              className="c-secondary"
              disabled={pending}
              onClick={() => setUndo(null)}
            >
              Cancelar
            </button>
            <button
              className="c-primary"
              disabled={
                pending ||
                !undoForm.reason.trim() ||
                !undoForm.date ||
                undoForm.date > today
              }
              onClick={async () => {
                if (!undo) return;
                setUndoError("");
                const result = await run(
                  {
                    type: "financeImport.undo",
                    scope,
                    batchId: undo.id,
                    date: undoForm.date,
                    reason: undoForm.reason.trim(),
                  },
                  "Lote desfeito com histórico preservado.",
                  { onError: (error) => setUndoError(messageOf(error)) },
                );
                if (result) setUndo(null);
              }}
            >
              Confirmar estorno do lote
            </button>
          </div>
        }
      >
        <p>
          {undo?.fileName}. Os movimentos criados pelo lote serão estornados,
          preservando a trilha da importação.
        </p>
        <Field label="Data">
          <DatePicker
            value={undoForm.date}
            clearable={false}
            onChange={(date) => setUndoForm({ ...undoForm, date })}
          />
        </Field>
        <Field label="Motivo *">
          <textarea
            className="c-input"
            value={undoForm.reason}
            onChange={(event) =>
              setUndoForm({ ...undoForm, reason: event.target.value })
            }
          />
        </Field>
        {undoError && <p role="alert">{undoError}</p>}
      </Modal>
    </>
  );
}
