import { useEffect, useState } from "react";
import { useSearch } from "wouter";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Landmark,
  MoreHorizontal,
  Plus,
  Receipt,
  RefreshCw,
  Tags,
  Wallet,
  X,
} from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/imperador-design-system/components/ui/dropdown-menu";
import { Input } from "@workspace/imperador-design-system/components/ui/input";
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from "@workspace/imperador-design-system/components/ui/tabs";
import { cn } from "@workspace/imperador-design-system/lib/utils";
import type {
  FinanceAccountKind,
  FinanceBook,
  FinanceCurrency,
  FinanceDirection,
  FinanceNature,
  FinanceObligation,
  FinanceOverview,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import {
  fmtCount,
  fmtDate,
  fmtMonth,
  isoDate,
  itemsOf,
  messageOf,
  request,
} from "@/lib/v1-api";
import {
  financeCurrencies,
  formatBalanceWithAccounts,
  financeMoneyInput,
  formatFinanceMoney as fmtMoney,
  readFinanceMoney,
} from "@/lib/finance-money";
import {
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  MonthPicker,
  PageHead,
  Skeleton,
  Stat,
  ToneBadge,
  type Tone,
} from "@/components/kit";
import {
  FinanceLedger,
  FinanceObligationDetails,
} from "@/components/finance-ledger";
import { FinanceImport } from "@/components/finance-import";
import { FinanceSeriesPanel } from "@/components/finance-series";
import { FinanceBudgets } from "@/components/finance-budgets";
import { FinanceCashflowPanel } from "@/components/finance-cashflow";

type ModalKind =
  | "account"
  | "category"
  | "obligation"
  | "settle"
  | "edit"
  | "cancel"
  | "archive"
  | null;
type ArchiveTarget = {
  kind: "account" | "category";
  id: string;
  name: string;
  version: number;
  restore: boolean;
};
const kindLabel: Record<FinanceAccountKind, string> = {
  checking: "Conta corrente",
  savings: "Poupança",
  payment: "Pagamento",
  cash: "Dinheiro",
};
const statusTone: Record<string, Tone> = {
  open: "sky",
  partial: "violet",
  overdue: "rose",
  settled: "mint",
  cancelled: "neutral",
};
const statusText: Record<string, string> = {
  open: "Aberta",
  partial: "Parcial",
  overdue: "Vencida",
  settled: "Quitada",
  cancelled: "Cancelada",
};

export default function Finance() {
  const { scope } = useV1();
  return <FinanceInner key={scope} />;
}

function FinanceInner() {
  const { scope, run, pending } = useV1();
  const search = useSearch();
  const referencedId = new URLSearchParams(search).get("id");
  const referenced = useV1Query<{ obligation: FinanceObligation }>(
    referencedId
      ? `/api/v1/finance/obligations/${encodeURIComponent(referencedId)}?scope=${scope}`
      : null,
  );
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [tab, setTab] = useState<
    "obligations" | "ledger" | "imports" | "series" | "cashflow"
  >("obligations");
  const [currency, setCurrency] = useState<FinanceCurrency>("BRL");
  const [month, setMonth] = useState("");
  const monthFilter = month ? `&month=${month}` : "";
  const ov = useV1Query<FinanceOverview>(
    `/api/v1/finance/overview?scope=${scope}${monthFilter}`,
  );
  const book = useV1Query<FinanceBook>(`/api/v1/finance/book?scope=${scope}`);
  const obl = useV1Query<unknown>(
    `/api/v1/finance/obligations?scope=${scope}&currency=${currency}${monthFilter}`,
  );
  const [modal, setModal] = useState<ModalKind>(null);
  const [target, setTarget] = useState<FinanceObligation | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<ArchiveTarget | null>(
    null,
  );
  const [reason, setReason] = useState("");
  const [quickCategory, setQuickCategory] = useState("");
  const [dirFilter, setDirFilter] = useState<"all" | FinanceDirection>("all");
  const [errorMessage, setErrorMessage] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const today = ov.data?.today ?? isoDate();
  const blank = {
    name: "",
    institution: "",
    kind: "checking" as FinanceAccountKind,
    currency,
    opening: "0",
    date: today,
    competence: "",
    nature: "expense" as FinanceNature,
    direction: "pay" as FinanceDirection,
    description: "",
    amount: "",
    categoryId: "",
    accountId: "",
  };
  const [f, setF] = useState(blank);
  useEffect(() => {
    if (referencedId) {
      setDetailsId(referencedId);
      setTab("obligations");
    }
  }, [referencedId]);
  useEffect(() => {
    if (referenced.data) {
      setCurrency(referenced.data.obligation.currency);
      setMonth(referenced.data.obligation.dueDate.slice(0, 7));
    }
  }, [referenced.data?.obligation.id]);

  const accounts = (book.data?.accounts ?? []).filter((a) => !a.archivedAt);
  const currencyAccounts = accounts.filter((account) => account.currency === currency);
  const categories = (book.data?.categories ?? []).filter((c) => !c.archivedAt);
  const archivedAccounts = (book.data?.accounts ?? []).filter(
    (a) => a.archivedAt,
  );
  const archivedCategories = (book.data?.categories ?? []).filter(
    (c) => c.archivedAt,
  );
  const obligations = itemsOf<FinanceObligation>(obl.data).filter(
    (o) => dirFilter === "all" || o.direction === dirFilter,
  );
  const t = ov.data?.totals.find((x) => x.currency === currency);
  const cur = currency;
  const amount = readFinanceMoney(f.amount);
  const opening = readFinanceMoney(f.opening, true);
  const compatibleAccounts = accounts.filter(
    (account) => account.currency === target?.currency,
  );
  const close = () => {
    if (!pending && !refreshing) {
      setModal(null);
      setTarget(null);
      setF(blank);
      setErrorMessage("");
    }
  };
  const open = (kind: Exclude<ModalKind, null>) => {
    setF(blank);
    setTarget(null);
    setErrorMessage("");
    setModal(kind);
  };
  const showEdit = (o: FinanceObligation) => {
    setTarget(o);
    setF({
      ...blank,
      currency: o.currency,
      direction: o.direction,
      description: o.description,
      amount: financeMoneyInput(o.amountCents),
      date: o.dueDate,
      competence: o.competence ?? "",
      categoryId: o.categoryId,
    });
    setErrorMessage("");
    setModal("edit");
  };
  const showCancel = (o: FinanceObligation) => {
    setTarget(o);
    setReason("");
    setErrorMessage("");
    setModal("cancel");
  };
  const showArchive = (a: ArchiveTarget) => {
    setArchiveTarget(a);
    setErrorMessage("");
    setModal("archive");
  };
  const showSettlement = (obligation: FinanceObligation) => {
    setTarget(obligation);
    setDetailsId(null);
    setF({
      ...blank,
      currency: obligation.currency,
      amount: financeMoneyInput(obligation.remainingCents),
      accountId: "",
    });
    setErrorMessage("");
    setModal("settle");
  };

  const submit = async () => {
    if (!valid || pending) return;
    setErrorMessage("");
    const options = {
      onError: (error: unknown) => setErrorMessage(messageOf(error)),
    };
    let r = null;
    if (modal === "edit" && target)
      r = await run(
        {
          type: "financeObligation.update",
          scope,
          obligationId: target.id,
          expectedVersion: target.version,
          description: f.description.trim(),
          amountCents: amount.cents!,
          dueDate: f.date,
          competence: f.competence || null,
          categoryId: f.categoryId,
          projectIds: target.projectIds,
        },
        "Obrigação atualizada.",
        options,
      );
    if (modal === "cancel" && target)
      r = await run(
        {
          type: "financeObligation.cancel",
          scope,
          obligationId: target.id,
          expectedVersion: target.version,
          reason: reason.trim(),
        },
        "Obrigação cancelada. O histórico foi preservado.",
        options,
      );
    if (modal === "archive" && archiveTarget)
      r = await run(
        archiveTarget.kind === "account"
          ? {
              type: archiveTarget.restore
                ? "financeAccount.restore"
                : "financeAccount.archive",
              scope,
              accountId: archiveTarget.id,
              expectedVersion: archiveTarget.version,
            }
          : {
              type: archiveTarget.restore
                ? "financeCategory.restore"
                : "financeCategory.archive",
              scope,
              categoryId: archiveTarget.id,
              expectedVersion: archiveTarget.version,
            },
        archiveTarget.restore
          ? "Registro restaurado."
          : "Registro arquivado. O histórico foi preservado.",
        options,
      );
    if (modal === "account")
      r = await run(
        {
          type: "financeAccount.create",
          scope,
          name: f.name.trim(),
          institution: f.institution,
          nickname: "",
          kind: f.kind,
          currency: f.currency,
          openingCents: opening.cents!,
          openingDate: f.date,
        },
        "Conta criada.",
        options,
      );
    if (modal === "category")
      r = await run(
        {
          type: "financeCategory.create",
          scope,
          name: f.name.trim(),
          nature: f.nature,
        },
        "Categoria criada.",
        options,
      );
    if (modal === "obligation")
      r = await run(
        {
          type: "financeObligation.create",
          scope,
          direction: f.direction,
          currency: f.currency,
          description: f.description.trim(),
          amountCents: amount.cents!,
          dueDate: f.date,
          competence: f.competence || null,
          categoryId: f.categoryId,
          projectIds: [],
        },
        f.direction === "pay"
          ? "Conta a pagar registrada."
          : "Conta a receber registrada.",
        options,
      );
    if (modal === "settle" && target)
      r = await run(
        {
          type: "financeSettlement.record",
          scope,
          obligationId: target.id,
          expectedVersion: target.version,
          accountId: f.accountId,
          date: f.date,
          amountCents: amount.cents!,
        },
        "Baixa registrada.",
        options,
      );
    if (r) {
      setModal(null);
      setTarget(null);
      setArchiveTarget(null);
      setF(blank);
    }
  };
  const valid =
    modal === "cancel"
      ? !!target && !!reason.trim() && target.settledCents === 0
      : modal === "archive"
        ? !!archiveTarget
        : modal === "account"
          ? !!f.name.trim() && opening.cents !== null && !!f.date
          : modal === "category"
            ? !!f.name.trim()
            : modal === "obligation" || modal === "edit"
              ? !!f.description.trim() &&
                amount.cents !== null &&
                amount.cents > 0 &&
                !!f.date &&
                categories.some(
                  (category) =>
                    category.id === f.categoryId &&
                    category.nature ===
                      (f.direction === "pay" ? "expense" : "income"),
                ) &&
                (modal !== "edit" ||
                  !target ||
                  amount.cents! >= target.settledCents)
              : modal === "settle"
                ? !!target &&
                  compatibleAccounts.some(
                    (account) => account.id === f.accountId,
                  ) &&
                  amount.cents !== null &&
                  amount.cents > 0 &&
                  amount.cents <= target.remainingCents &&
                  !!f.date &&
                  f.date <= today
                : false;

  return (
    <div className="grid gap-5">
      <PageHead
        kicker={`Ambiente · Financeiro · ${scope === "pessoal" ? "Pessoal" : "Profissional"}`}
        title="Financeiro"
        sub={
          ov.data
            ? `Vencimentos e movimentações de ${fmtMonth(ov.data.month)} · ${cur} · sem conversão entre moedas`
            : "Lendo livro-caixa..."
        }
      >
        <Button
          type="button"
          variant="outline"
          onClick={() => open("account")}
          data-testid="button-new-account"
        >
          <Landmark className="h-4 w-4" /> Conta
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => open("category")}
          data-testid="button-new-category"
        >
          <Tags className="h-4 w-4" /> Categoria
        </Button>
        <Button
          type="button"
          disabled={!book.isSuccess}
          onClick={() => open("obligation")}
          data-testid="button-new-obligation"
        >
          <Plus className="h-4 w-4" /> Obrigação
        </Button>
      </PageHead>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
        <div className="w-36">
          <Field label="Moeda da visão">
            <DarkSelect
              value={currency}
              onChange={(value) => setCurrency(value as FinanceCurrency)}
              options={financeCurrencies.map((value) => ({
                value,
                label: value,
              }))}
              testId="select-finance-currency"
            />
          </Field>
        </div>
        <div className="w-52">
          <Field label="Mês dos vencimentos e movimentos">
            <MonthPicker
              value={month || ov.data?.month || ""}
              onChange={setMonth}
              testId="select-finance-month"
            />
          </Field>
        </div>
        <p className="min-w-[220px] flex-1 pb-1.5 text-xs leading-relaxed text-muted-foreground">
          Saldos e totais permanecem separados por moeda. O mês de competência
          só existe quando informado.
        </p>
      </div>

      {ov.isError && (
        <ErrorState error={ov.error} onRetry={() => ov.refetch()} />
      )}

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          tone="mint"
          icon={<Wallet className="h-3.5 w-3.5" />}
          label={`Saldo em ${cur}`}
          value={
            ov.isLoading || ov.isError || book.isLoading || book.isError
              ? "··"
              : formatBalanceWithAccounts(
                  t?.balanceCents ?? 0,
                  cur,
                  currencyAccounts.length,
                )
          }
          detail={
            book.isSuccess
              ? fmtCount(currencyAccounts.length, "conta ativa nesta moeda", "contas ativas nesta moeda")
              : "Contas indisponíveis"
          }
          testid="stat-balance"
        />
        <Stat
          tone="gold"
          icon={<ArrowUpRight className="h-3.5 w-3.5" />}
          label="A pagar"
          value={
            ov.isLoading || ov.isError
              ? "··"
              : fmtMoney(t?.payableCents ?? 0, cur)
          }
          detail={fmtCount(t?.overdueCount ?? 0, "obrigação vencida", "obrigações vencidas")}
          testid="stat-payable"
        />
        <Stat
          tone="sky"
          icon={<ArrowDownLeft className="h-3.5 w-3.5" />}
          label="A receber"
          value={
            ov.isLoading || ov.isError
              ? "··"
              : fmtMoney(t?.receivableCents ?? 0, cur)
          }
          detail="em aberto"
          testid="stat-receivable"
        />
        <Stat
          tone="violet"
          icon={<Banknote className="h-3.5 w-3.5" />}
          label="Realizado no mês"
          value={
            ov.isLoading || ov.isError
              ? "··"
              : fmtMoney(
                  (t?.realizedInCents ?? 0) - (t?.realizedOutCents ?? 0),
                  cur,
                )
          }
          detail={`entradas ${fmtMoney(t?.realizedInCents ?? 0, cur)}`}
          testid="stat-realized"
        />
      </section>

      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as typeof tab)}
      >
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 rounded-xl border border-border bg-muted/40 p-1">
          {(
            [
              ["obligations", "Obrigações e orçamento"],
              ["cashflow", "Fluxo de caixa"],
              ["ledger", "Movimentos e transferências"],
              ["imports", "Importar extrato"],
              ["series", "Recorrências"],
            ] as const
          ).map(([key, label]) => (
            <TabsTrigger
              key={key}
              value={key}
              data-testid={`tab-finance-${key}`}
              className="text-xs"
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {tab !== "obligations" &&
        (book.isLoading ? (
          <Skeleton rows={3} />
        ) : book.isError ? (
          <ErrorState error={book.error} onRetry={() => book.refetch()} />
        ) : (
          <>
            {tab === "cashflow" && (
              <FinanceCashflowPanel
                key={currency}
                currency={currency}
                month={month || ov.data?.month || ""}
                accounts={book.data?.accounts ?? []}
              />
            )}
            {tab === "ledger" && (
              <FinanceLedger
                accounts={book.data?.accounts ?? []}
                today={today}
              />
            )}
            {tab === "imports" && (
              <FinanceImport
                accounts={book.data?.accounts ?? []}
                today={today}
              />
            )}
            {tab === "series" && (
              <FinanceSeriesPanel
                categories={categories}
                currency={currency}
                today={today}
              />
            )}
          </>
        ))}

      {tab === "obligations" && (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_330px]">
          <section className="min-w-0 grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-chart-3" />
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Obrigações
                </h2>
                <ToneBadge tone="neutral">{obligations.length}</ToneBadge>
              </div>
              <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
                {(
                  [
                    ["all", "Todas", "filter-obl-all"],
                    ["pay", "A pagar", "filter-obl-pay"],
                    ["receive", "A receber", "filter-obl-receive"],
                  ] as const
                ).map(([value, label, tid]) => (
                  <button
                    key={value}
                    type="button"
                    data-active={dirFilter === value}
                    onClick={() => setDirFilter(value)}
                    data-testid={tid}
                    className={cn(
                      "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                      dirFilter === value
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {obl.isLoading ? (
              <Skeleton rows={4} />
            ) : obl.isError ? (
              <ErrorState error={obl.error} onRetry={() => obl.refetch()} />
            ) : obligations.length === 0 ? (
              <Empty
                icon={<Receipt className="h-4 w-4" />}
                title="Nenhuma obrigação neste mês e moeda"
                action={
                  categories.length === 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => open("category")}
                    >
                      Criar categoria primeiro
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => open("obligation")}
                    >
                      Registrar obrigação
                    </Button>
                  )
                }
              >
                Contas a pagar e a receber aparecem aqui com vencimento e baixa.
              </Empty>
            ) : (
              <div className="grid gap-2.5">
                {obligations.map((o) => (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-border/80"
                    key={o.id}
                    data-testid={`row-obligation-${o.id}`}
                  >
                    <div className="flex min-w-0 flex-1 basis-[240px] items-start gap-3">
                      <span
                        className={cn(
                          "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                          o.direction === "pay"
                            ? "border-chart-3/30 bg-chart-3/12 text-chart-3"
                            : "border-chart-4/30 bg-chart-4/12 text-chart-4",
                        )}
                      >
                        {o.direction === "pay" ? (
                          <ArrowUpRight className="h-4 w-4" />
                        ) : (
                          <ArrowDownLeft className="h-4 w-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1 grid gap-1">
                        <div className="break-words text-sm font-semibold text-foreground">
                          {o.description}
                        </div>
                        <div className="text-xs leading-relaxed text-muted-foreground">
                          Vence{" "}
                          <span className="font-mono tabular-nums">
                            {fmtDate(o.dueDate)}
                          </span>{" "}
                          · {o.currency} ·{" "}
                          {categories.find((c) => c.id === o.categoryId)
                            ?.name ?? "Categoria indisponível"}{" "}
                          · já baixado{" "}
                          <span className="font-mono tabular-nums">
                            {fmtMoney(o.settledCents, o.currency)}
                          </span>{" "}
                          · restante{" "}
                          <span className="font-mono tabular-nums">
                            {fmtMoney(o.remainingCents, o.currency)}
                          </span>{" "}
                          · competência {o.competence ?? "não informada"}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-foreground tabular-nums">
                        {fmtMoney(o.amountCents, o.currency)}
                      </span>
                      <ToneBadge tone={statusTone[o.status] ?? "neutral"}>
                        {statusText[o.status] ?? o.status}
                      </ToneBadge>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setDetailsId(o.id)}
                        data-testid={`button-obligation-history-${o.id}`}
                      >
                        Histórico
                      </Button>
                      {o.status !== "cancelled" && o.status !== "settled" && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-8 w-8"
                              aria-label={`Ações de ${o.description}`}
                              data-testid={`menu-obligation-${o.id}`}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => showEdit(o)}
                              data-testid={`button-edit-${o.id}`}
                            >
                              Editar
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => showCancel(o)}
                              data-testid={`button-cancel-${o.id}`}
                            >
                              Cancelar título
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                      {(o.status === "open" ||
                        o.status === "partial" ||
                        o.status === "overdue") && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={!book.isSuccess}
                          onClick={() => showSettlement(o)}
                          data-testid={`button-settle-${o.id}`}
                        >
                          Registrar baixa
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <FinanceBudgets
              currency={currency}
              month={month || ov.data?.month || ""}
            />
          </section>

          <aside className="grid gap-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <Landmark className="h-4 w-4 text-chart-2" />
                  <CardTitle className="text-sm font-semibold">Contas</CardTitle>
                </div>
                <ToneBadge tone="neutral">{accounts.length}</ToneBadge>
              </CardHeader>
              <CardContent className="grid gap-2">
                {book.isLoading ? (
                  <Skeleton rows={2} h={36} />
                ) : book.isError ? (
                  <ErrorState
                    error={book.error}
                    onRetry={() => book.refetch()}
                  />
                ) : accounts.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Nenhuma conta. Crie uma para registrar baixas.
                  </p>
                ) : (
                  <div className="divide-y divide-border/60">
                    {accounts.map((a) => (
                      <div
                        className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                        key={a.id}
                        data-testid={`row-account-${a.id}`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-foreground">
                            {a.name}
                          </div>
                          <div className="truncate text-label text-muted-foreground">
                            {kindLabel[a.kind]}
                            {a.institution ? ` · ${a.institution}` : ""}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <strong className="font-mono text-xs font-semibold text-foreground tabular-nums">
                            {fmtMoney(a.balanceCents, a.currency)}
                          </strong>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-label text-muted-foreground hover:text-foreground"
                            onClick={() =>
                              showArchive({
                                kind: "account",
                                id: a.id,
                                name: a.name,
                                version: a.version,
                                restore: false,
                              })
                            }
                            data-testid={`button-archive-account-${a.id}`}
                          >
                            Arquivar
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                <div className="flex items-center gap-2">
                  <Tags className="h-4 w-4 text-chart-4" />
                  <CardTitle className="text-sm font-semibold">
                    Categorias
                  </CardTitle>
                </div>
                <ToneBadge tone="neutral">{categories.length}</ToneBadge>
              </CardHeader>
              <CardContent className="grid gap-3">
                {book.isLoading ? (
                  <Skeleton rows={2} />
                ) : book.isError ? (
                  <ErrorState
                    error={book.error}
                    onRetry={() => book.refetch()}
                  />
                ) : categories.length === 0 ? (
                  <div className="grid gap-2">
                    <p className="text-xs text-muted-foreground">
                      Sem categorias ainda.
                    </p>
                    <div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void run(
                            { type: "financeCategory.seed", scope },
                            "Categorias sugeridas criadas.",
                          )
                        }
                        data-testid="button-seed-categories"
                      >
                        Criar categorias sugeridas
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((c) => (
                      <ToneBadge
                        key={c.id}
                        tone={c.nature === "income" ? "sky" : "neutral"}
                        className="h-6 gap-1 pr-1"
                      >
                        <span>{c.name}</span>
                        <button
                          type="button"
                          className="inline-flex h-4 w-4 items-center justify-center rounded-sm hover:bg-background/40"
                          aria-label={`Arquivar categoria ${c.name}`}
                          onClick={() =>
                            showArchive({
                              kind: "category",
                              id: c.id,
                              name: c.name,
                              version: c.version,
                              restore: false,
                            })
                          }
                          data-testid={`button-archive-category-${c.id}`}
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </ToneBadge>
                    ))}
                  </div>
                )}

                {(archivedAccounts.length > 0 ||
                  archivedCategories.length > 0) && (
                  <details
                    className="rounded-lg border border-border/70 bg-muted/25 px-3 py-2 text-xs"
                    data-testid="finance-archived"
                  >
                    <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                      Arquivadas (
                      {archivedAccounts.length + archivedCategories.length})
                    </summary>
                    <div className="mt-2 grid gap-2 border-t border-border/60 pt-2">
                      {archivedAccounts.map((a) => (
                        <div
                          className="flex items-center justify-between gap-2"
                          key={a.id}
                        >
                          <span className="truncate text-muted-foreground">
                            {a.name} · conta
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-label"
                            onClick={() =>
                              showArchive({
                                kind: "account",
                                id: a.id,
                                name: a.name,
                                version: a.version,
                                restore: true,
                              })
                            }
                          >
                            Restaurar
                          </Button>
                        </div>
                      ))}
                      {archivedCategories.map((c) => (
                        <div
                          className="flex items-center justify-between gap-2"
                          key={c.id}
                        >
                          <span className="truncate text-muted-foreground">
                            {c.name} · categoria
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-label"
                            onClick={() =>
                              showArchive({
                                kind: "category",
                                id: c.id,
                                name: c.name,
                                version: c.version,
                                restore: true,
                              })
                            }
                          >
                            Restaurar
                          </Button>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </CardContent>
            </Card>
          </aside>
        </div>
      )}

      {detailsId && (
        <FinanceObligationDetails
          id={detailsId}
          accounts={book.data?.accounts ?? []}
          today={today}
          onClose={() => setDetailsId(null)}
          onSettle={showSettlement}
        />
      )}

      <Modal
        open={!!modal}
        onClose={close}
        kicker={`Financeiro · ${scope}`}
        title={
          modal === "account"
            ? "Nova conta"
            : modal === "category"
              ? "Nova categoria"
              : modal === "obligation"
                ? "Nova obrigação"
                : modal === "edit"
                  ? "Editar obrigação"
                  : modal === "cancel"
                    ? "Cancelar obrigação"
                    : modal === "archive"
                      ? `${archiveTarget?.restore ? "Restaurar" : "Arquivar"} ${archiveTarget?.kind === "account" ? "conta" : "categoria"}`
                      : `Baixa: ${target?.description ?? ""}`
        }
        footer={
          <div className="flex w-full flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending || refreshing}
              onClick={close}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant={
                modal === "cancel" ||
                (modal === "archive" && !archiveTarget?.restore)
                  ? "destructive"
                  : "default"
              }
              disabled={!valid || pending || refreshing}
              onClick={submit}
              data-testid="button-submit-finance"
            >
              {modal === "settle"
                ? "Confirmar baixa ocorrida"
                : modal === "cancel"
                  ? "Cancelar obrigação"
                  : modal === "archive"
                    ? archiveTarget?.restore
                      ? "Restaurar"
                      : "Arquivar"
                    : "Salvar"}
            </Button>
          </div>
        }
      >
        {(modal === "account" || modal === "obligation") && (
          <Field label="Moeda">
            <DarkSelect
              value={f.currency}
              onChange={(value) =>
                setF({ ...f, currency: value as FinanceCurrency })
              }
              options={financeCurrencies.map((value) => ({
                value,
                label: value,
              }))}
              testId="select-finance-form-currency"
            />
          </Field>
        )}
        {(modal === "account" || modal === "category") && (
          <Field label="Nome">
            <Input
              autoFocus
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              data-testid="input-finance-name"
            />
          </Field>
        )}
        {modal === "account" && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Instituição *">
                <Input
                  value={f.institution}
                  onChange={(e) => setF({ ...f, institution: e.target.value })}
                  data-testid="input-account-institution"
                />
              </Field>
              <Field label="Tipo">
                <DarkSelect
                  value={f.kind}
                  onChange={(v) =>
                    setF({ ...f, kind: v as FinanceAccountKind })
                  }
                  options={Object.entries(kindLabel).map(([k, v]) => ({
                    value: k,
                    label: v,
                  }))}
                  testId="select-account-kind"
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={`Saldo inicial (${f.currency})`}>
                <Input
                  inputMode="decimal"
                  className="font-mono tabular-nums"
                  value={f.opening}
                  onChange={(e) => setF({ ...f, opening: e.target.value })}
                  data-testid="input-account-opening"
                />
              </Field>
              <Field label="Data do saldo">
                <DatePicker
                  value={f.date}
                  onChange={(v) => setF({ ...f, date: v })}
                  clearable={false}
                  testId="input-account-date"
                />
              </Field>
            </div>
            {opening.error && (
              <Alert
                variant="destructive"
                role="alert"
                className="border-destructive/40 bg-destructive/10 py-2.5"
              >
                <AlertDescription className="text-xs text-foreground">
                  {opening.error}
                </AlertDescription>
              </Alert>
            )}
          </>
        )}
        {modal === "category" && (
          <Field label="Natureza">
            <DarkSelect
              value={f.nature}
              onChange={(v) => setF({ ...f, nature: v as FinanceNature })}
              options={[
                { value: "expense", label: "Despesa" },
                { value: "income", label: "Receita" },
              ]}
              testId="select-category-nature"
            />
          </Field>
        )}
        {(modal === "obligation" || modal === "edit") && (
          <>
            {modal === "obligation" && (
              <div className="inline-flex w-fit items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
                <button
                  type="button"
                  data-active={f.direction === "pay"}
                  onClick={() =>
                    setF({ ...f, direction: "pay", categoryId: "" })
                  }
                  data-testid="button-direction-pay"
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    f.direction === "pay"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  A pagar
                </button>
                <button
                  type="button"
                  data-active={f.direction === "receive"}
                  onClick={() =>
                    setF({ ...f, direction: "receive", categoryId: "" })
                  }
                  data-testid="button-direction-receive"
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    f.direction === "receive"
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  A receber
                </button>
              </div>
            )}
            {modal === "edit" && target && (
              <p className="text-xs text-muted-foreground">
                {target.direction === "pay" ? "A pagar" : "A receber"} ·{" "}
                {target.currency}
                {target.settledCents > 0
                  ? ` · já baixado ${fmtMoney(target.settledCents, target.currency)}: o total não pode ficar abaixo disso.`
                  : ""}
                {target.seriesId
                  ? " · ocorrência de série: o valor fica preservado."
                  : ""}
              </p>
            )}
            <Field label="Descrição">
              <Input
                autoFocus
                value={f.description}
                onChange={(e) => setF({ ...f, description: e.target.value })}
                data-testid="input-obligation-description"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={`Valor (${f.currency})`}>
                <Input
                  inputMode="decimal"
                  className="font-mono tabular-nums"
                  value={f.amount}
                  onChange={(e) => setF({ ...f, amount: e.target.value })}
                  placeholder="187,50"
                  disabled={modal === "edit" && !!target?.seriesId}
                  data-testid="input-obligation-amount"
                />
              </Field>
              <Field label="Vencimento">
                <DatePicker
                  value={f.date}
                  onChange={(v) => setF({ ...f, date: v })}
                  clearable={false}
                  testId="input-obligation-due"
                />
              </Field>
            </div>
            <Field label="Competência declarada (opcional)">
              <MonthPicker
                value={f.competence}
                onChange={(competence) => setF({ ...f, competence })}
              />
            </Field>
            <Field label="Categoria">
              <DarkSelect
                value={f.categoryId}
                onChange={(v) => setF({ ...f, categoryId: v })}
                options={[
                  {
                    value: "",
                    label: categories.length
                      ? "Escolha"
                      : "Crie uma categoria antes",
                  },
                  ...categories
                    .filter((c) =>
                      f.direction === "pay"
                        ? c.nature === "expense"
                        : c.nature === "income",
                    )
                    .map((c) => ({ value: c.id, label: c.name })),
                ]}
                testId="select-obligation-category"
              />
            </Field>
            {!categories.some(
              (c) =>
                c.nature === (f.direction === "pay" ? "expense" : "income"),
            ) && (
              <div
                role="status"
                className="grid gap-2 rounded-lg border border-border bg-muted/30 p-3 text-xs"
                data-testid="finance-missing-category"
              >
                <p className="text-muted-foreground">
                  Ainda não há categoria de{" "}
                  {f.direction === "pay" ? "despesa" : "receita"}. Crie uma
                  aqui; o que você já preencheu fica preservado.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    className="h-8 max-w-[220px] text-xs"
                    aria-label="Nome da nova categoria"
                    placeholder="Nome da categoria"
                    value={quickCategory}
                    onChange={(e) => setQuickCategory(e.target.value)}
                    data-testid="input-quick-category"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending || !quickCategory.trim()}
                    data-testid="button-quick-category"
                    onClick={async () => {
                      const nature: FinanceNature =
                        f.direction === "pay" ? "expense" : "income";
                      const made = await run(
                        {
                          type: "financeCategory.create",
                          scope,
                          name: quickCategory.trim(),
                          nature,
                        },
                        "Categoria criada.",
                        {
                          onError: (error: unknown) =>
                            setErrorMessage(messageOf(error)),
                        },
                      );
                      if (made) {
                        setQuickCategory("");
                        await book.refetch();
                      }
                    }}
                  >
                    Criar categoria
                  </Button>
                  {categories.length === 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        void run(
                          { type: "financeCategory.seed", scope },
                          "Categorias sugeridas criadas.",
                        )
                      }
                    >
                      Usar categorias sugeridas
                    </Button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
        {modal === "cancel" && target && (
          <>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Cancelar{" "}
              <strong className="font-semibold text-foreground">
                {target.description}
              </strong>{" "}
              (
              <span className="font-mono tabular-nums">
                {fmtMoney(target.amountCents, target.currency)}
              </span>
              ) tira o título das pendências. Não registra pagamento nem apaga o
              histórico.
            </p>
            {target.settledCents > 0 ? (
              <Alert
                variant="destructive"
                role="alert"
                className="border-destructive/40 bg-destructive/10 py-2.5"
              >
                <AlertDescription className="text-xs text-foreground">
                  Há baixas ativas (
                  {fmtMoney(target.settledCents, target.currency)}). Estorne-as
                  no livro antes de cancelar.
                </AlertDescription>
              </Alert>
            ) : (
              <Field label="Motivo do cancelamento">
                <Input
                  autoFocus
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  data-testid="input-cancel-reason"
                />
              </Field>
            )}
          </>
        )}
        {modal === "archive" && archiveTarget && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {archiveTarget.restore ? "Restaurar" : "Arquivar"}{" "}
            <strong className="font-semibold text-foreground">
              {archiveTarget.name}
            </strong>
            ?{" "}
            {archiveTarget.restore
              ? "Volta a aparecer nas escolhas."
              : "Some das escolhas novas; movimentos e histórico existentes permanecem. Dá para restaurar depois."}
          </p>
        )}
        {modal === "settle" && (
          <>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Registre somente um pagamento ou recebimento já ocorrido. Esta
              confirmação grava o livro financeiro; não envia dinheiro ao banco.
            </p>
            {target && (
              <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 font-mono text-xs text-muted-foreground tabular-nums">
                Moeda {target.currency} · já baixado{" "}
                {fmtMoney(target.settledCents, target.currency)} · restante{" "}
                {fmtMoney(target.remainingCents, target.currency)}
              </p>
            )}
            <Field label="Conta">
              <DarkSelect
                value={f.accountId}
                onChange={(v) => setF({ ...f, accountId: v })}
                options={[
                  {
                    value: "",
                    label: compatibleAccounts.length
                      ? "Escolha a conta usada"
                      : `Não há conta ativa em ${target?.currency}`,
                  },
                  ...compatibleAccounts.map((a) => ({
                    value: a.id,
                    label: `${a.name} · ${a.currency}`,
                  })),
                ]}
                testId="select-settle-account"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={`Valor efetivamente baixado (${target?.currency})`}>
                <Input
                  inputMode="decimal"
                  className="font-mono tabular-nums"
                  value={f.amount}
                  onChange={(e) => setF({ ...f, amount: e.target.value })}
                  data-testid="input-settle-amount"
                />
              </Field>
              <Field label="Data">
                <DatePicker
                  value={f.date}
                  onChange={(v) => setF({ ...f, date: v })}
                  clearable={false}
                  testId="input-settle-date"
                />
              </Field>
            </div>
            {target &&
              amount.cents !== null &&
              amount.cents > target.remainingCents && (
                <Alert
                  variant="destructive"
                  role="alert"
                  className="border-destructive/40 bg-destructive/10 py-2.5"
                >
                  <AlertDescription className="text-xs text-foreground">
                    O valor supera o restante desta obrigação.
                  </AlertDescription>
                </Alert>
              )}
          </>
        )}
        {(modal === "settle" || modal === "obligation" || modal === "edit") &&
          f.amount &&
          amount.error && (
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
            className="grid gap-2 border-destructive/40 bg-destructive/10"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <AlertDescription className="grid gap-1 text-xs text-foreground">
                <p className="font-medium">{errorMessage}</p>
                <p className="text-muted-foreground">
                  Seus campos foram preservados.
                </p>
              </AlertDescription>
            </div>
            {modal === "settle" && target && (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending || refreshing}
                  onClick={async () => {
                    setRefreshing(true);
                    try {
                      const fresh = await request<{
                        obligation: FinanceObligation;
                      }>(
                        `/api/v1/finance/obligations/${target.id}?scope=${scope}`,
                      );
                      setTarget(fresh.obligation);
                      await book.refetch();
                      setErrorMessage(
                        "Valores atualizados. Confira o restante e a conta antes de confirmar.",
                      );
                    } catch (error) {
                      setErrorMessage(messageOf(error));
                    } finally {
                      setRefreshing(false);
                    }
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Atualizar saldo sem apagar valor
                </Button>
              </div>
            )}
          </Alert>
        )}
      </Modal>
    </div>
  );
}
