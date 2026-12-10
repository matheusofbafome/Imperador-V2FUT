import { useState } from "react";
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
    <>
      <div className="c-toolbar">
        <p className="c-panel-sub c-grow">
          Recorrência cria obrigações previstas. Cada baixa continua dependendo
          da confirmação de uma realização.
        </p>
        <button
          className="c-primary"
          disabled={!categories.length}
          onClick={() => {
            setForm(blank);
            setPrepared(null);
            setErrorMessage("");
            setOpen(true);
          }}
        >
          Nova recorrência / parcelamento
        </button>
      </div>
      {query.isLoading ? (
        <Skeleton rows={3} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : !query.data?.length ? (
        <Empty title="Nenhuma série registrada">
          Crie parcelas ou ocorrências mensais após conferir valores e datas.
        </Empty>
      ) : (
        <div className="c-list">
          {query.data.map((series) => (
            <article className="c-item c-finance-item" key={series.id}>
              <div className="c-item-main">
                <strong>{series.description}</strong>
                <div className="c-item-sub">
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
                <button
                  className="c-secondary c-sm"
                  onClick={() => {
                    setCancel(series);
                    setCancelFrom(today);
                    setCancelError("");
                  }}
                >
                  Cancelar futuras
                </button>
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
          <div className="c-finance-actions">
            <button
              className="c-secondary"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Cancelar
            </button>
            <button
              className="c-secondary"
              disabled={!valid || busy}
              onClick={() => void preview()}
            >
              Conferir parcelas
            </button>
            <button
              className="c-primary"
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
            </button>
          </div>
        }
      >
        <Field label="Descrição">
          <input
            className="c-input"
            disabled={busy}
            value={form.description}
            onChange={(event) => edit({ description: event.target.value })}
          />
        </Field>
        <div className="c-row">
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
        <div className="c-row3">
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
            <input
              className="c-input"
              inputMode="decimal"
              disabled={busy}
              value={form.amount}
              onChange={(event) => edit({ amount: event.target.value })}
            />
          </Field>
          <Field label="Quantidade">
            <input
              className="c-input"
              type="number"
              min={1}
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
        {form.amount && amount.error && <p role="alert">{amount.error}</p>}
        {errorMessage && (
          <p role="alert">{errorMessage} Seus campos foram preservados.</p>
        )}
        {prepared && (
          <div className="c-finance-preview">
            <table>
              <caption>Valores e vencimentos calculados pelo servidor</caption>
              <thead>
                <tr>
                  <th>Ocorrência</th>
                  <th>Vencimento</th>
                  <th>{prepared.input.currency}</th>
                </tr>
              </thead>
              <tbody>
                {prepared.items.map((item) => (
                  <tr key={item.position}>
                    <td>{item.position}</td>
                    <td>{fmtDate(item.dueDate)}</td>
                    <td>{money(item.amountCents, prepared.input.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
          <div className="c-finance-actions">
            <button
              className="c-secondary"
              disabled={pending}
              onClick={() => setCancel(null)}
            >
              Voltar
            </button>
            <button
              className="c-primary"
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
            </button>
          </div>
        }
      >
        <p>
          {cancel?.description}. O servidor preserva as ocorrências com baixas e
          o histórico já realizado.
        </p>
        <Field label="Cancelar a partir de">
          <DatePicker
            value={cancelFrom}
            clearable={false}
            onChange={setCancelFrom}
          />
        </Field>
        {cancelError && <p role="alert">{cancelError}</p>}
      </Modal>
    </>
  );
}
