import { useState } from "react";
import { AlertTriangle, Plus, Repeat } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/imperador-design-system/components/ui/table";
import type {
  FinanceCategory,
  FinanceCurrency,
  FinanceDirection,
  FinanceSeries,
  FinanceSeriesInput,
  FinanceSeriesPreviewItem,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtDate, messageOf, postJson } from "@/lib/v1-api";
import {
  financeCurrencies,
  formatFinanceMoney as money,
  readFinanceMoney,
} from "@/lib/finance-money";
import {
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  Skeleton,
  ToneBadge,
} from "./kit";

export function FinanceSeriesPanel({
  categories,
  currency,
  today,
}: {
  categories: FinanceCategory[];
  currency: FinanceCurrency;
  today: string;
}) {
  const { scope, session, run, pending } = useV1();
  const query = useV1Query<FinanceSeries[]>(
    `/api/v1/finance/series?scope=${scope}`,
  );
  const [open, setOpen] = useState(false);
  const blank = {
    mode: "monthly" as "monthly" | "installments",
    direction: "pay" as FinanceDirection,
    description: "",
    currency,
    amount: "",
    count: "12",
    firstDueDate: today,
    categoryId: "",
  };
  const [form, setForm] = useState(blank);
  const [prepared, setPrepared] = useState<{
    input: FinanceSeriesInput;
    items: FinanceSeriesPreviewItem[];
  } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [cancel, setCancel] = useState<FinanceSeries | null>(null);
  const [cancelFrom, setCancelFrom] = useState(today);
  const [cancelError, setCancelError] = useState("");
  const amount = readFinanceMoney(form.amount),
    count = Number(form.count);
  const valid =
    !!form.description.trim() &&
    !!form.firstDueDate &&
    Number.isInteger(count) &&
    count > 0 &&
    amount.cents !== null &&
    amount.cents > 0 &&
    categories.some(
      (category) =>
        category.id === form.categoryId &&
        category.nature === (form.direction === "pay" ? "expense" : "income"),
    );
  const edit = (patch: Partial<typeof form>) => {
    setForm((value) => ({ ...value, ...patch }));
    setPrepared(null);
    setErrorMessage("");
  };
  const preview = async () => {
    if (!valid) return;
    setPreviewing(true);
    setErrorMessage("");
    setPrepared(null);
    const input: FinanceSeriesInput = {
      mode: form.mode,
      direction: form.direction,
      description: form.description.trim(),
      currency: form.currency,
      monthlyCents: form.mode === "monthly" ? amount.cents : null,
      totalCents: form.mode === "installments" ? amount.cents : null,
      count,
      firstDueDate: form.firstDueDate,
      categoryId: form.categoryId,
      projectIds: [],
    };
    try {
      const items = await postJson<FinanceSeriesPreviewItem[]>(
        session.csrfToken,
        `/api/v1/finance/series/preview?scope=${scope}`,
        {
          mode: input.mode,
          monthlyCents: input.monthlyCents,
          totalCents: input.totalCents,
          count: input.count,
          firstDueDate: input.firstDueDate,
        },
      );
      setPrepared({ input, items });
    } catch (error) {
      setErrorMessage(messageOf(error));
    } finally {
      setPreviewing(false);
    }
  };
  const busy = pending || previewing;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Recorrência cria obrigações previstas. Cada baixa continua dependendo
          da confirmação de uma realização.
        </p>
        <Button
          type="button"
          disabled={!categories.length}
          onClick={() => {
            setForm(blank);
            setPrepared(null);
            setErrorMessage("");
            setOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          Nova recorrência / parcelamento
        </Button>
      </div>
      {query.isLoading ? (
        <Skeleton rows={3} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : !query.data?.length ? (
        <Empty
          icon={<Repeat className="h-4 w-4" />}
          title="Nenhuma série registrada"
        >
          Crie parcelas ou ocorrências mensais após conferir valores e datas.
        </Empty>
      ) : (
        <div className="grid gap-2.5">
          {query.data.map((series) => (
            <article
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
              key={series.id}
            >
              <div className="min-w-0 flex-1 basis-[240px] grid gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="break-words text-sm font-semibold text-foreground">
                    {series.description}
                  </strong>
                  <ToneBadge
                    tone={series.direction === "pay" ? "gold" : "sky"}
                  >
                    {series.direction === "pay" ? "A pagar" : "A receber"}
                  </ToneBadge>
                  {series.cancelledFrom && (
                    <ToneBadge tone="neutral">Cancelada</ToneBadge>
                  )}
                </div>
                <div className="font-mono text-xs text-muted-foreground tabular-nums">
                  {series.mode === "monthly"
                    ? `${money(series.monthlyCents!, series.currency)} por ocorrência`
                    : `${money(series.totalCents!, series.currency)} no total`}{" "}
                  · {series.count} ocorrências · início{" "}
                  {fmtDate(series.firstDueDate)}
                  {series.cancelledFrom
                    ? ` · cancelada a partir de ${fmtDate(series.cancelledFrom)}`
                    : ""}
                </div>
              </div>
              {!series.cancelledFrom && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => {
                    setCancel(series);
                    setCancelFrom(today);
                    setCancelError("");
                  }}
                >
                  Cancelar futuras
                </Button>
              )}
            </article>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title="Criar obrigações recorrentes"
        kicker="Financeiro · Prévia obrigatória"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!valid || busy}
              onClick={() => void preview()}
            >
              {previewing ? "Calculando…" : "Conferir parcelas"}
            </Button>
            <Button
              type="button"
              disabled={!prepared || busy}
              onClick={async () => {
                if (!prepared) return;
                setErrorMessage("");
                const result = await run(
                  { type: "financeSeries.create", scope, ...prepared.input },
                  "Série criada com obrigações independentes.",
                  { onError: (error) => setErrorMessage(messageOf(error)) },
                );
                if (result) setOpen(false);
              }}
            >
              Confirmar série
            </Button>
          </div>
        }
      >
        <Field label="Descrição">
          <Input
            disabled={busy}
            value={form.description}
            onChange={(event) => edit({ description: event.target.value })}
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Tipo">
            <DarkSelect
              value={form.mode}
              disabled={busy}
              onChange={(mode) =>
                edit({ mode: mode as "monthly" | "installments" })
              }
              options={[
                { value: "monthly", label: "Valor fixo a cada mês" },
                { value: "installments", label: "Total dividido em parcelas" },
              ]}
            />
          </Field>
          <Field label="Sentido">
            <DarkSelect
              value={form.direction}
              disabled={busy}
              onChange={(direction) =>
                edit({
                  direction: direction as FinanceDirection,
                  categoryId: "",
                })
              }
              options={[
                { value: "pay", label: "A pagar" },
                { value: "receive", label: "A receber" },
              ]}
            />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Moeda">
            <DarkSelect
              value={form.currency}
              disabled={busy}
              onChange={(value) => edit({ currency: value as FinanceCurrency })}
              options={financeCurrencies.map((value) => ({
                value,
                label: value,
              }))}
            />
          </Field>
          <Field
            label={
              form.mode === "monthly" ? "Valor por ocorrência" : "Valor total"
            }
          >
            <Input
              inputMode="decimal"
              className="font-mono tabular-nums"
              disabled={busy}
              value={form.amount}
              onChange={(event) => edit({ amount: event.target.value })}
            />
          </Field>
          <Field label="Quantidade">
            <Input
              type="number"
              min={1}
              className="font-mono tabular-nums"
              disabled={busy}
              value={form.count}
              onChange={(event) => edit({ count: event.target.value })}
            />
          </Field>
        </div>
        <Field label="Primeiro vencimento">
          <DatePicker
            value={form.firstDueDate}
            clearable={false}
            disabled={busy}
            onChange={(firstDueDate) => edit({ firstDueDate })}
          />
        </Field>
        <Field label="Categoria">
          <DarkSelect
            value={form.categoryId}
            disabled={busy}
            onChange={(categoryId) => edit({ categoryId })}
            options={[
              { value: "", label: "Escolha" },
              ...categories
                .filter(
                  (category) =>
                    category.nature ===
                    (form.direction === "pay" ? "expense" : "income"),
                )
                .map((category) => ({
                  value: category.id,
                  label: category.name,
                })),
            ]}
          />
        </Field>
        {form.amount && amount.error && (
          <Alert
            variant="destructive"
            role="alert"
            className="border-destructive/40 bg-destructive/10 py-2.5"
          >
            <AlertDescription className="text-xs text-foreground">
              {amount.error}
            </AlertDescription>
          </Alert>
        )}
        {errorMessage && (
          <Alert
            variant="destructive"
            role="alert"
            className="border-destructive/40 bg-destructive/10 py-2.5"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="text-xs text-foreground">
              {errorMessage} Seus campos foram preservados.
            </AlertDescription>
          </Alert>
        )}
        {prepared && (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table>
              <TableCaption className="pb-2 text-xs">
                Valores e vencimentos calculados pelo servidor
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Ocorrência</TableHead>
                  <TableHead>Vencimento</TableHead>
                  <TableHead className="text-right">
                    {prepared.input.currency}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {prepared.items.map((item) => (
                  <TableRow key={item.position}>
                    <TableCell className="font-mono text-xs tabular-nums">
                      {item.position}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums">
                      {fmtDate(item.dueDate)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs font-medium tabular-nums">
                      {money(item.amountCents, prepared.input.currency)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Modal>

      <Modal
        open={!!cancel}
        onClose={() => {
          if (!pending) setCancel(null);
        }}
        title="Cancelar ocorrências futuras"
        kicker="Financeiro · Preservação de baixas"
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => setCancel(null)}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending || !cancelFrom}
              onClick={async () => {
                if (!cancel) return;
                setCancelError("");
                const result = await run(
                  {
                    type: "financeSeries.cancelFuture",
                    scope,
                    seriesId: cancel.id,
                    expectedVersion: cancel.version,
                    from: cancelFrom,
                  },
                  "Ocorrências elegíveis canceladas.",
                  { onError: (error) => setCancelError(messageOf(error)) },
                );
                if (result) setCancel(null);
              }}
            >
              Confirmar cancelamento
            </Button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          <strong className="font-medium text-foreground">
            {cancel?.description}
          </strong>
          . O servidor preserva as ocorrências com baixas e o histórico já
          realizado.
        </p>
        <Field label="Cancelar a partir de">
          <DatePicker
            value={cancelFrom}
            clearable={false}
            onChange={setCancelFrom}
          />
        </Field>
        {cancelError && (
          <Alert
            variant="destructive"
            role="alert"
            className="border-destructive/40 bg-destructive/10 py-2.5"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <AlertDescription className="text-xs text-foreground">
              {cancelError}
            </AlertDescription>
          </Alert>
        )}
      </Modal>
    </div>
  );
}
