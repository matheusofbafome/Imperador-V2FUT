import { useState } from "react";
import { AlertTriangle, FileSpreadsheet, RotateCcw } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/imperador-design-system/components/ui/card";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/imperador-design-system/components/ui/table";
import { Textarea } from "@workspace/imperador-design-system/components/ui/textarea";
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
  Checkbox,
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  Skeleton,
  ToneBadge,
  type Tone,
} from "./kit";

const statusNames = {
  new: "Nova",
  duplicate: "Duplicata",
  conflict: "Ambígua",
  invalid: "Inválida",
};
const statusTones: Record<keyof typeof statusNames, Tone> = {
  new: "mint",
  duplicate: "neutral",
  conflict: "gold",
  invalid: "rose",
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
    <div className="grid gap-5">
      <Card>
        <CardContent className="grid gap-4 p-5">
          <p className="text-xs leading-relaxed text-muted-foreground">
            O arquivo é lido para prévia. Somente a confirmação das decisões
            registra movimentos; ambiguidades exigem escolha e duplicatas não são
            somadas novamente.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
              <Input
                type="file"
                accept=".csv,.ofx,.qif,.txt"
                disabled={busy}
                className="cursor-pointer file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-foreground"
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Nome do arquivo">
              <Input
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
            <Textarea
              className="min-h-[120px] font-mono text-xs"
              value={form.csv}
              disabled={busy}
              onChange={(event) => edit({ csv: event.target.value })}
              data-testid="input-finance-import-text"
            />
          </Field>
          {(!form.mapping.format || form.mapping.format === "csv") && (
            <details
              className="rounded-xl border border-border bg-muted/25 p-3.5 text-xs"
              data-testid="finance-import-mapping"
              open={Boolean(errorMessage) || undefined}
            >
              <summary className="cursor-pointer font-medium text-foreground">
                Opções avançadas do CSV: separador, colunas e sinal (padrões já
                aplicados)
              </summary>
              <div className="mt-3 grid gap-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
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
                        mapping({
                          dateOrder: dateOrder as "dmy" | "mdy" | "ymd",
                        })
                      }
                      options={[
                        { value: "dmy", label: "Dia / mês / ano" },
                        { value: "mdy", label: "Mês / dia / ano" },
                        { value: "ymd", label: "Ano / mês / dia" },
                      ]}
                    />
                  </Field>
                  <div className="pb-1.5">
                    <Checkbox
                      disabled={busy}
                      checked={form.mapping.hasHeader}
                      onChange={(checked) => mapping({ hasHeader: checked })}
                      label="Primeira linha contém cabeçalhos"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(
                    [
                      ["dateColumn", "Coluna da data"],
                      ["descriptionColumn", "Coluna da descrição"],
                      ["amountColumn", "Coluna do valor assinado"],
                    ] as const
                  ).map(([field, label]) => (
                    <Field key={field} label={`${label} (primeira = 1)`}>
                      <Input
                        type="number"
                        min={1}
                        className="font-mono tabular-nums"
                        disabled={busy}
                        value={(form.mapping[field] ?? 0) + 1}
                        onChange={(event) =>
                          mapping({ [field]: Number(event.target.value) - 1 })
                        }
                      />
                    </Field>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
                  <Field label="Coluna do identificador externo (opcional)">
                    <Input
                      type="number"
                      min={1}
                      className="font-mono tabular-nums"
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
                  <div className="pb-1.5">
                    <Checkbox
                      disabled={busy}
                      checked={form.mapping.invertSign}
                      onChange={(checked) => mapping({ invertSign: checked })}
                      label="Inverter o sinal dos valores"
                    />
                  </div>
                </div>
              </div>
            </details>
          )}
          <div>
            <Button
              type="button"
              variant="secondary"
              disabled={
                busy ||
                !form.accountId ||
                !form.fileName.trim() ||
                !form.csv.trim()
              }
              onClick={() => void preview()}
              data-testid="button-preview-finance-import"
            >
              <FileSpreadsheet className="h-4 w-4" />
              {previewing ? "Preparando prévia…" : "Gerar / atualizar prévia"}
            </Button>
          </div>
          {errorMessage && (
            <Alert
              variant="destructive"
              role="alert"
              className="border-destructive/40 bg-destructive/10 py-2.5"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <AlertDescription className="text-xs text-foreground">
                {errorMessage} O arquivo e o mapeamento foram preservados.
                Atualize a prévia antes de confirmar.
              </AlertDescription>
            </Alert>
          )}
          {receipt && (
            <Alert
              role="status"
              className="border-chart-2/30 bg-chart-2/10 py-2.5"
            >
              <AlertDescription className="text-xs text-foreground">
                {receipt}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {prepared && (
        <Card data-testid="finance-import-preview">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">
              Prévia em {prepared.preview.currency}
            </CardTitle>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {Object.entries(prepared.preview.counts)
                .map(
                  ([status, count]) =>
                    `${count} ${statusNames[status as keyof typeof statusNames].toLowerCase()}`,
                )
                .join(" · ")}
            </p>
          </CardHeader>
          <CardContent className="grid gap-4 p-5 pt-0">
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Linha e situação</TableHead>
                    <TableHead>Data / descrição</TableHead>
                    <TableHead className="text-right">
                      Valor ({prepared.preview.currency})
                    </TableHead>
                    <TableHead className="min-w-[220px]">Decisão</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {prepared.preview.lines.map((line) => (
                    <TableRow key={line.line}>
                      <TableCell className="align-top">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-muted-foreground tabular-nums">
                            #{line.line}
                          </span>
                          <ToneBadge tone={statusTones[line.status]}>
                            {statusNames[line.status]}
                          </ToneBadge>
                        </div>
                        {line.message && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {line.message}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="font-mono text-xs text-muted-foreground tabular-nums">
                          {line.date ?? "Data inválida"}
                        </div>
                        <p className="mt-0.5 break-words text-xs font-medium text-foreground">
                          {line.description}
                        </p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right align-top font-mono text-xs font-semibold tabular-nums">
                        {line.amountCents === null
                          ? "Não interpretado"
                          : money(line.amountCents, prepared.preview.currency)}
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="grid gap-2">
                          {!line.allowed.length ? (
                            <p className="text-xs text-muted-foreground">
                              Corrija esta linha no conteúdo ou no mapeamento e
                              gere outra prévia.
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
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {prepared.preview.balanceCheck && (
              <p className="rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 font-mono text-xs text-muted-foreground tabular-nums">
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
            <Checkbox
              checked={confirmed}
              disabled={busy || !complete}
              onChange={setConfirmed}
              label="Conferi a conta, a moeda e as decisões de todas as linhas."
            />
            <div>
              <Button
                type="button"
                disabled={busy || !complete || !confirmed}
                onClick={() => void save()}
                data-testid="button-confirm-finance-import"
              >
                Confirmar decisões da importação
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <section className="grid gap-3">
        <h3 className="text-sm font-semibold text-foreground">
          Lotes confirmados
        </h3>
        {history.isLoading ? (
          <Skeleton rows={2} />
        ) : history.isError ? (
          <ErrorState error={history.error} onRetry={() => history.refetch()} />
        ) : !history.data?.length ? (
          <Empty title="Nenhuma importação confirmada">
            Gerar uma prévia não cria um lote.
          </Empty>
        ) : (
          <div className="grid gap-2.5">
            {history.data.map((batch) => (
              <article
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
                key={batch.id}
              >
                <div className="min-w-0 flex-1 basis-[240px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="break-words text-sm font-semibold text-foreground">
                      {batch.fileName}
                    </strong>
                    {batch.undoneAt && (
                      <ToneBadge tone="neutral">Desfeito</ToneBadge>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                    {fmtDateTime(batch.createdAt)} ·{" "}
                    {accounts.find((account) => account.id === batch.accountId)
                      ?.name ?? "Conta vinculada"}{" "}
                    · {batch.importedCount} importadas · {batch.reconciledCount}{" "}
                    conciliadas · {batch.ignoredCount} ignoradas
                  </div>
                </div>
                {!batch.undoneAt && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setUndo(batch);
                      setUndoForm({ date: today, reason: "" });
                      setUndoError("");
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Desfazer lote
                  </Button>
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
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setUndo(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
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
            </Button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          <strong className="font-medium text-foreground">
            {undo?.fileName}
          </strong>
          . Os movimentos criados pelo lote serão estornados, preservando a
          trilha da importação.
        </p>
        <Field label="Data">
          <DatePicker
            value={undoForm.date}
            clearable={false}
            onChange={(date) => setUndoForm({ ...undoForm, date })}
          />
        </Field>
        <Field label="Motivo *">
          <Textarea
            className="min-h-[84px]"
            value={undoForm.reason}
            onChange={(event) =>
              setUndoForm({ ...undoForm, reason: event.target.value })
            }
          />
        </Field>
        {undoError && (
          <Alert
            variant="destructive"
            role="alert"
            className="border-destructive/40 bg-destructive/10 py-2.5"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="text-xs text-foreground">
              {undoError}
            </AlertDescription>
          </Alert>
        )}
      </Modal>
    </div>
  );
}
