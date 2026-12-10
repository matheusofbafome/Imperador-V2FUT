import { useState } from "react";
import type { FinanceBudgetLine, FinanceCurrency } from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { itemsOf, messageOf } from "@/lib/v1-api";
import {
  financeMoneyInput,
  formatFinanceMoney as money,
  readFinanceMoney,
} from "@/lib/finance-money";
import { Empty, ErrorState, Field, Modal, Skeleton } from "./kit";

export function FinanceBudgets({
  currency,
  month,
}: {
  currency: FinanceCurrency;
  month: string;
}) {
  const { scope, run, pending } = useV1();
  const query = useV1Query<FinanceBudgetLine[]>(
    month
      ? `/api/v1/finance/budgets?scope=${scope}&currency=${currency}&month=${month}`
      : null,
  );
  const [selected, setSelected] = useState<{
    line: FinanceBudgetLine;
    currency: FinanceCurrency;
    month: string;
    remove: boolean;
  } | null>(null);
  const [amount, setAmount] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const lines = itemsOf<FinanceBudgetLine>(query.data);
  const parsed = readFinanceMoney(amount);
  const open = (line: FinanceBudgetLine, remove = false) => {
    setSelected({ line, currency, month, remove });
    setAmount(line.budget ? financeMoneyInput(line.budget.amountCents) : "");
    setErrorMessage("");
  };
  const save = async () => {
    if (
      !selected ||
      pending ||
      refreshing ||
      (!selected.remove && parsed.cents === null)
    )
      return;
    setErrorMessage("");
    const budget = selected.line.budget;
    if (selected.remove && !budget) return;
    const result = await run(
      selected.remove && budget
        ? {
            type: "financeBudget.delete",
            scope,
            budgetId: budget.id,
            expectedVersion: budget.version,
          }
        : {
            type: "financeBudget.save",
            scope,
            categoryId: selected.line.categoryId,
            month: selected.month,
            currency: selected.currency,
            amountCents: parsed.cents!,
            expectedVersion: budget?.version ?? 0,
          },
      selected.remove
        ? "Limite removido; lançamentos preservados."
        : "Orçamento salvo.",
      { onError: (error) => setErrorMessage(messageOf(error)) },
    );
    if (result) setSelected(null);
  };
  return (
    <section className="c-section">
      <div className="c-panel-title">
        <h2>Orçamentos do mês · {currency}</h2>
      </div>
      <p className="c-item-sub">
        Realizado usa a data do movimento. Comprometido soma o restante das
        obrigações com vencimento no mês. A previsão reúne ambos. Definir um
        limite não altera o livro financeiro.
      </p>
      {query.isLoading || !month ? (
        <Skeleton rows={2} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : !lines.length ? (
        <Empty title="Nenhuma categoria disponível">
          Crie uma categoria para definir limites por moeda e mês.
        </Empty>
      ) : (
        <div className="c-list">
          {lines.map((line) => {
            const expense = line.nature === "expense";
            const limit = line.budget?.amountCents;
            const percent = limit
              ? Math.max(
                  0,
                  Math.min(
                    100,
                    Math.round((line.projectedCents / limit) * 100),
                  ),
                )
              : 0;
            return (
              <article
                className="c-card c-pad"
                key={line.categoryId}
                data-testid={`budget-${line.categoryId}`}
              >
                <div className="c-finance-budget-heading">
                  <strong>
                    {line.categoryName} · {expense ? "Despesa" : "Receita"}
                  </strong>
                  <span>
                    {expense ? "Limite" : "Meta"}:{" "}
                    {limit === undefined
                      ? "não definido"
                      : money(limit, currency)}
                  </span>
                </div>
                <dl className="c-finance-totals">
                  <div>
                    <dt>Realizado</dt>
                    <dd>{money(line.realizedCents, currency)}</dd>
                  </div>
                  <div>
                    <dt>{expense ? "Comprometido" : "A receber"}</dt>
                    <dd>{money(line.committedCents, currency)}</dd>
                  </div>
                  <div>
                    <dt>Previsto no mês</dt>
                    <dd>{money(line.projectedCents, currency)}</dd>
                  </div>
                  <div>
                    <dt>
                      {expense
                        ? "Disponível após compromissos"
                        : "Falta para a meta prevista"}
                    </dt>
                    <dd>
                      {line.availableCents === null ||
                      line.availableCents === undefined
                        ? "não definido"
                        : money(line.availableCents, currency)}
                    </dd>
                  </div>
                </dl>
                {limit !== undefined && (
                  <div className="c-progress-track" aria-hidden="true">
                    <div
                      className="c-progress"
                      data-tone={
                        expense && (line.excessCents ?? 0) > 0 ? "gold" : "mint"
                      }
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                )}
                {expense && (line.excessCents ?? 0) > 0 && (
                  <p className="c-finance-warning">
                    Previsão acima do limite em{" "}
                    {money(line.excessCents!, currency)}.
                  </p>
                )}
                {!line.budget && line.projectedCents > 0 && (
                  <p className="c-finance-warning">
                    Há valores previstos e nenhum{" "}
                    {expense ? "limite" : "objetivo de receita"} definido.
                  </p>
                )}
                <div className="c-finance-actions">
                  <button
                    className="c-secondary c-sm"
                    onClick={() => open(line)}
                  >
                    {line.budget ? "Editar" : "Definir"}{" "}
                    {expense ? "limite" : "meta"}
                  </button>
                  {line.budget && (
                    <button
                      className="c-secondary c-sm"
                      onClick={() => open(line, true)}
                    >
                      Remover {expense ? "limite" : "meta"}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <Modal
        open={!!selected}
        onClose={() => {
          if (!pending && !refreshing) setSelected(null);
        }}
        title={
          selected?.remove
            ? "Remover valor planejado"
            : "Definir valor planejado"
        }
        kicker="Financeiro · Orçamento"
        footer={
          <div className="c-finance-actions">
            <button
              className="c-secondary"
              disabled={pending || refreshing}
              onClick={() => setSelected(null)}
            >
              Cancelar
            </button>
            <button
              className="c-primary"
              disabled={
                pending ||
                refreshing ||
                (!selected?.remove && parsed.cents === null)
              }
              onClick={() => void save()}
            >
              {selected?.remove
                ? "Confirmar remoção do limite"
                : "Salvar orçamento"}
            </button>
          </div>
        }
      >
        <p>
          {selected?.line.categoryName} · {selected?.month} ·{" "}
          {selected?.currency}
        </p>
        {selected?.remove ? (
          <p>
            O valor ficará não definido. Obrigações, baixas e movimentações
            serão preservadas.
          </p>
        ) : (
          <>
            <Field
              label={`Valor planejado (${selected?.currency ?? currency})`}
            >
              <input
                autoFocus
                className="c-input"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </Field>
            <p className="c-item-sub">
              Zero é um limite explícito. Para deixar sem definição, use a
              remoção do limite.
            </p>
            {amount && parsed.error && <p role="alert">{parsed.error}</p>}
          </>
        )}
        {errorMessage && (
          <div role="alert">
            <p>{errorMessage}</p>
            <p>Seu valor foi preservado.</p>
            <button
              className="c-secondary"
              disabled={pending || refreshing}
              onClick={async () => {
                if (!selected) return;
                setRefreshing(true);
                try {
                  const result = await query.refetch();
                  if (result.error) throw result.error;
                  const fresh = itemsOf<FinanceBudgetLine>(result.data).find(
                    (line) => line.categoryId === selected.line.categoryId,
                  );
                  if (!fresh)
                    throw new Error(
                      "Categoria indisponível. Cancele e confira o cadastro.",
                    );
                  setSelected({ ...selected, line: fresh });
                  setErrorMessage(
                    "Versão atualizada. Confira o valor informado antes de confirmar.",
                  );
                } catch (error) {
                  setErrorMessage(messageOf(error));
                } finally {
                  setRefreshing(false);
                }
              }}
            >
              Atualizar versão sem apagar valor
            </button>
          </div>
        )}
      </Modal>
    </section>
  );
}
