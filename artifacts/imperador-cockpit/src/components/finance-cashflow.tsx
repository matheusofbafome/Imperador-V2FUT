import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  Alert,
  AlertDescription,
} from "@workspace/imperador-design-system/components/ui/alert";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@workspace/imperador-design-system/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@workspace/imperador-design-system/components/ui/chart";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/imperador-design-system/components/ui/table";
import { cn } from "@workspace/imperador-design-system/lib/utils";
import type {
  FinanceAccount,
  FinanceCashflow,
  FinanceCurrency,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import { formatFinanceMoney as money } from "@/lib/finance-money";
import { DarkSelect, Empty, ErrorState, Field, Skeleton } from "./kit";

const cashflowChartConfig = {
  realizedIn: {
    label: "Entradas",
    color: "hsl(var(--chart-2))",
  },
  realizedOut: {
    label: "Saídas",
    color: "hsl(var(--chart-3))",
  },
} satisfies ChartConfig;

export function FinanceCashflowPanel({
  currency,
  month,
  accounts,
}: {
  currency: FinanceCurrency;
  month: string;
  accounts: FinanceAccount[];
}) {
  const { scope } = useV1();
  const [accountId, setAccountId] = useState("");
  const query = useV1Query<FinanceCashflow>(
    month
      ? `/api/v1/finance/cashflow?scope=${scope}&month=${month}&currency=${currency}${accountId ? `&accountId=${encodeURIComponent(accountId)}` : ""}`
      : null,
  );
  const data = query.data;
  const value = (amount: number | null) =>
    amount === null ? "Indisponível" : money(amount, currency);

  const chartData = useMemo(
    () =>
      (data?.accounts ?? []).map((acc) => ({
        name: acc.accountName,
        realizedIn: Number((acc.realizedInCents / 100).toFixed(2)),
        realizedOut: Number((acc.realizedOutCents / 100).toFixed(2)),
      })),
    [data?.accounts],
  );

  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Fluxo de caixa ·{" "}
            <span className="font-mono tabular-nums">
              {month} · {currency}
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Movimentações realizadas, transferências separadas e projeção sobre
            obrigações em aberto.
          </p>
        </div>
        <div className="w-full max-w-[300px] min-w-[220px]">
          <Field label="Conta do fluxo">
            <DarkSelect
              value={accountId}
              onChange={setAccountId}
              options={[
                { value: "", label: `Todas as contas em ${currency}` },
                ...accounts
                  .filter((a) => a.currency === currency)
                  .map((a) => ({
                    value: a.id,
                    label: `${a.name}${a.archivedAt ? " · arquivada" : ""}`,
                  })),
              ]}
            />
          </Field>
        </div>
      </div>

      {query.isLoading || !month ? (
        <Skeleton rows={4} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        data && (
          <div className="grid gap-4">
            <Card>
              <CardContent className="p-4">
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="min-w-0">
                    <dt className="font-mono text-[10px] uppercase tracking-[0.07em] text-muted-foreground">
                      Saldo inicial registrado
                    </dt>
                    <dd className="mt-1.5 font-mono text-lg font-semibold text-foreground tabular-nums">
                      {value(data.openingBalanceCents)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-mono text-[10px] uppercase tracking-[0.07em] text-muted-foreground">
                      Saldo ao fim do mês
                    </dt>
                    <dd className="mt-1.5 font-mono text-lg font-semibold text-foreground tabular-nums">
                      {value(data.closingRecordedCents)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-mono text-[10px] uppercase tracking-[0.07em] text-muted-foreground">
                      A receber no mês
                    </dt>
                    <dd className="mt-1.5 font-mono text-lg font-semibold text-chart-4 tabular-nums">
                      {money(data.expectedInCents, currency)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-mono text-[10px] uppercase tracking-[0.07em] text-muted-foreground">
                      A pagar no mês
                    </dt>
                    <dd className="mt-1.5 font-mono text-lg font-semibold text-chart-3 tabular-nums">
                      {money(data.expectedOutCents, currency)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="font-mono text-[10px] uppercase tracking-[0.07em] text-muted-foreground">
                      Saldo projetado
                    </dt>
                    <dd
                      className={cn(
                        "mt-1.5 font-mono text-lg font-semibold tabular-nums",
                        data.projectedClosingCents !== null &&
                          data.projectedClosingCents < 0
                          ? "text-destructive"
                          : "text-chart-2",
                      )}
                    >
                      {value(data.projectedClosingCents)}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>

            {data.projectedClosingCents !== null &&
              data.projectedClosingCents < 0 && (
                <Alert className="border-chart-3/40 bg-chart-3/10">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-chart-3" />
                  <AlertDescription className="text-xs text-foreground">
                    As obrigações em aberto do mês projetam saldo negativo.
                    Nenhum lançamento foi alterado.
                  </AlertDescription>
                </Alert>
              )}

            {accountId && (
              <p className="text-xs text-muted-foreground">
                A projeção por conta fica indisponível: os títulos ainda não
                indicam qual conta será usada.
              </p>
            )}

            {chartData.length > 0 && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold">
                    Entradas vs. Saídas realizadas por conta ({currency})
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <ChartContainer
                    config={cashflowChartConfig}
                    className="h-[210px] w-full"
                  >
                    <BarChart
                      data={chartData}
                      margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid
                        vertical={false}
                        strokeDasharray="3 3"
                        className="stroke-border/60"
                      />
                      <XAxis
                        dataKey="name"
                        tickLine={false}
                        axisLine={false}
                        tickMargin={8}
                        className="text-xs"
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={64}
                        className="font-mono text-[11px]"
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar
                        dataKey="realizedIn"
                        fill="var(--color-realizedIn)"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={36}
                      />
                      <Bar
                        dataKey="realizedOut"
                        fill="var(--color-realizedOut)"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={36}
                      />
                    </BarChart>
                  </ChartContainer>
                </CardContent>
              </Card>
            )}

            {!data.accounts.length ? (
              <Empty title="Sem conta nesta moeda">
                Movimentos sem conta aparecem abaixo, sem compor saldo.
              </Empty>
            ) : (
              <Card className="overflow-hidden">
                <div className="overflow-x-auto">
                  <Table>
                    <TableCaption className="pb-3 text-xs">
                      Movimentação por conta · transferências separadas ·
                      estornos na data efetiva
                    </TableCaption>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Conta / base</TableHead>
                        <TableHead className="text-right">Inicial</TableHead>
                        <TableHead className="text-right">Entradas</TableHead>
                        <TableHead className="text-right">Saídas</TableHead>
                        <TableHead className="text-right">
                          Transf. recebidas
                        </TableHead>
                        <TableHead className="text-right">
                          Transf. enviadas
                        </TableHead>
                        <TableHead className="text-right">
                          Saldo registrado
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.accounts.map((account) => (
                        <TableRow key={account.accountId}>
                          <TableCell className="align-top">
                            <div className="font-medium text-foreground">
                              {account.accountName}
                              {account.archived ? " · arquivada" : ""}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                              Base em {account.baseDate}:{" "}
                              {money(account.baseCents, currency)}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">
                            {value(account.openingBalanceCents)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs text-chart-2 tabular-nums">
                            {money(account.realizedInCents, currency)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs text-chart-3 tabular-nums">
                            {money(account.realizedOutCents, currency)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">
                            {money(account.transferInCents, currency)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">
                            {money(account.transferOutCents, currency)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs font-semibold text-foreground tabular-nums">
                            {value(account.closingRecordedCents)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </Card>
            )}

            {!!(
              data.unassigned.realizedInCents ||
              data.unassigned.realizedOutCents ||
              data.unassigned.transferInCents ||
              data.unassigned.transferOutCents
            ) && (
              <Card>
                <CardContent className="grid gap-1.5 p-4">
                  <h3 className="text-sm font-semibold text-foreground">
                    Sem conta vinculada · fora dos saldos
                  </h3>
                  <p className="font-mono text-xs text-muted-foreground tabular-nums">
                    Entradas {money(data.unassigned.realizedInCents, currency)}{" "}
                    · saídas {money(data.unassigned.realizedOutCents, currency)}{" "}
                    · transferências recebidas{" "}
                    {money(data.unassigned.transferInCents, currency)} ·
                    enviadas {money(data.unassigned.transferOutCents, currency)}
                    .
                  </p>
                </CardContent>
              </Card>
            )}

            {data.notes.length > 0 && (
              <ul className="grid gap-1 pl-4 text-xs text-muted-foreground list-disc">
                {data.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}
          </div>
        )
      )}
    </section>
  );
}
