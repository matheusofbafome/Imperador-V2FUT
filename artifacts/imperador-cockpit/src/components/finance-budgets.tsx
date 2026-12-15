import { useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import { Button } from "@workspace/imperador-design-system/components/ui/button";
import {
  Card,
  CardContent,
} from "@workspace/imperador-design-system/components/ui/card";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import { cn } from "@workspace/imperador-design-system/lib/utils";
import type { FinanceBudgetLine, FinanceCurrency } from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { fmtMonth, itemsOf, messageOf } from "@/lib/v1-api";
import {
  financeMoneyInput,
  formatFinanceMoney as money,
  readFinanceMoney,
} from "@/lib/finance-money";
import { Empty, ErrorState, Field, Modal, Skeleton, ToneBadge } from "./kit";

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
    <section className="mt-6 grid gap-3">
      <div>
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          Orçamentos do mês · {currency}
        </h2>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          Realizado usa a data do movimento. Comprometido soma o restante das
          obrigações com vencimento no mês. A previsão reúne ambos. Definir um
          limite não altera o livro financeiro.
        </p>
      </div>
      {query.isLoading || !month ? (
        <Skeleton rows={2} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : !lines.length ? (
        <Empty title="Nenhuma categoria disponível">
          Crie uma categoria para definir limites por moeda e mês.
        </Empty>
      ) : (
        <div className="grid gap-3">
          {lines.map((line) => {
            const expense = line.nature === "expense";
            const limit = line.budget?.amountCents;
            const exceeded = expense && (line.excessCents ?? 0) > 0;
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
              <Card
                key={line.categoryId}
                data-testid={`budget-${line.categoryId}`}
              >
                <CardContent className="grid gap-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="break-words text-sm font-semibold text-foreground">
                        {line.categoryName}
                      </strong>
                      <ToneBadge tone={expense ? "gold" : "sky"}>
                        {expense ? "Despesa" : "Receita"}
                      </ToneBadge>
                    </div>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {expense ? "Limite" : "Meta"}:{" "}
                      <strong className="font-semibold text-foreground">
                        {limit === undefined
                          ? "não definido"
                          : money(limit, currency)}
                      </strong>
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border/70 bg-muted/25 p-3 sm:grid-cols-4">
                    <div className="min-w-0">
                      <dt className="font-mono text-label uppercase tracking-compact text-muted-foreground">
                        Realizado
                      </dt>
                      <dd className="mt-1 font-mono text-sm font-semibold text-foreground tabular-nums">
                        {money(line.realizedCents, currency)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="font-mono text-label uppercase tracking-compact text-muted-foreground">
                        {expense ? "Comprometido" : "A receber"}
                      </dt>
                      <dd className="mt-1 font-mono text-sm font-semibold text-foreground tabular-nums">
                        {money(line.committedCents, currency)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="font-mono text-label uppercase tracking-compact text-muted-foreground">
                        Previsto no mês
                      </dt>
                      <dd className="mt-1 font-mono text-sm font-semibold text-foreground tabular-nums">
                        {money(line.projectedCents, currency)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="font-mono text-label uppercase tracking-compact text-muted-foreground">
                        {expense ? "Disponível" : "Falta p/ meta"}
                      </dt>
                      <dd
                        className={cn(
                          "mt-1 font-mono text-sm font-semibold tabular-nums",
                          exceeded ? "text-destructive" : "text-foreground",
                        )}
                      >
                        {line.availableCents === null ||
                        line.availableCents === undefined
                          ? "não definido"
                          : money(line.availableCents, currency)}
                      </dd>
                    </div>
                  </dl>

                  {limit !== undefined && (
                    <div className="flex items-center gap-3">
                      <div
                        className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
                        aria-hidden="true"
                      >
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            exceeded ? "bg-chart-3" : "bg-chart-2",
                          )}
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      <span className="font-mono text-xs font-medium text-muted-foreground tabular-nums">
                        {percent}%
                      </span>
                    </div>
                  )}

                  {exceeded && (
                    <Alert className="border-chart-3/40 bg-chart-3/10 py-2">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-chart-3" />
                      <AlertDescription className="text-xs text-foreground">
                        Previsão acima do limite em{" "}
                        <strong className="font-mono tabular-nums">
                          {money(line.excessCents!, currency)}
                        </strong>
                        .
                      </AlertDescription>
                    </Alert>
                  )}

                  {!line.budget && line.projectedCents > 0 && (
                    <p className="text-xs text-chart-3">
                      Há valores previstos e nenhum{" "}
                      {expense ? "limite" : "objetivo de receita"} definido.
                    </p>
                  )}

                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => open(line)}
                    >
                      {line.budget ? "Editar" : "Definir"}{" "}
                      {expense ? "limite" : "meta"}
                    </Button>
                    {line.budget && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => open(line, true)}
                      >
                        Remover {expense ? "limite" : "meta"}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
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
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending || refreshing}
              onClick={() => setSelected(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant={selected?.remove ? "destructive" : "default"}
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
            </Button>
          </div>
        }
      >
        <p className="text-sm font-medium text-foreground">
          {selected?.line.categoryName} ·{" "}
          <span className="font-mono text-muted-foreground tabular-nums">
            {fmtMonth(selected?.month)} · {selected?.currency}
          </span>
        </p>
        {selected?.remove ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            O valor ficará não definido. Obrigações, baixas e movimentações
            serão preservadas.
          </p>
        ) : (
          <>
            <Field
              label={`Valor planejado (${selected?.currency ?? currency})`}
            >
              <Input
                autoFocus
                inputMode="decimal"
                className="font-mono tabular-nums"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </Field>
            <p className="text-xs text-muted-foreground">
              Zero é um limite explícito. Para deixar sem definição, use a
              remoção do limite.
            </p>
            {amount && parsed.error && (
              <Alert
                variant="destructive"
                role="alert"
                className="border-destructive/40 bg-destructive/10 py-2.5"
              >
                <AlertDescription className="text-xs text-foreground">
                  {parsed.error}
                </AlertDescription>
              </Alert>
            )}
          </>
        )}
        {errorMessage && (
          <Alert
            variant="destructive"
            role="alert"
            className="grid gap-2 border-destructive/40 bg-destructive/10"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <AlertDescription className="grid gap-1 text-xs text-foreground">
                <p className="font-medium">{errorMessage}</p>
                <p className="text-muted-foreground">
                  Seu valor foi preservado.
                </p>
              </AlertDescription>
            </div>
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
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
                <RefreshCw className="h-3.5 w-3.5" />
                Atualizar versão sem apagar valor
              </Button>
            </div>
          </Alert>
        )}
      </Modal>
    </section>
  );
}
