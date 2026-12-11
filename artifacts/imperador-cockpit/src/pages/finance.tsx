import { useEffect, useState } from "react";
import { useSearch } from "wouter";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Landmark,
  Plus,
  Receipt,
  Tags,
  Wallet,
} from "lucide-react";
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
import { fmtDate, isoDate, itemsOf, messageOf, request } from "@/lib/v1-api";
import {
  financeCurrencies,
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
} from "@/components/kit";
import "@/components/finance.css";
import {
  FinanceLedger,
  FinanceObligationDetails,
} from "@/components/finance-ledger";
import { FinanceImport } from "@/components/finance-import";
import { FinanceSeriesPanel } from "@/components/finance-series";
import { FinanceBudgets } from "@/components/finance-budgets";
import { FinanceCashflowPanel } from "@/components/finance-cashflow";

type ModalKind = "account" | "category" | "obligation" | "settle" | "edit" | "cancel" | "archive" | null;
type ArchiveTarget = { kind: "account" | "category"; id: string; name: string; version: number; restore: boolean };
const kindLabel: Record<FinanceAccountKind, string> = {
  checking: "Conta corrente",
  savings: "Poupança",
  payment: "Pagamento",
  cash: "Dinheiro",
};
const statusTone: Record<string, string> = {
  open: "sky",
  partial: "violet",
  overdue: "rose",
  settled: "mint",
  cancelled: "",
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
  const [archiveTarget, setArchiveTarget] = useState<ArchiveTarget | null>(null);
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
  const categories = (book.data?.categories ?? []).filter((c) => !c.archivedAt);
  const archivedAccounts = (book.data?.accounts ?? []).filter((a) => a.archivedAt);
  const archivedCategories = (book.data?.categories ?? []).filter((c) => c.archivedAt);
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
    setF({ ...blank, currency: o.currency, direction: o.direction, description: o.description, amount: financeMoneyInput(o.amountCents), date: o.dueDate, competence: o.competence ?? "", categoryId: o.categoryId });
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
        { type: "financeObligation.update", scope, obligationId: target.id, expectedVersion: target.version, description: f.description.trim(), amountCents: amount.cents!, dueDate: f.date, competence: f.competence || null, categoryId: f.categoryId, projectIds: target.projectIds },
        "Obrigação atualizada.",
        options,
      );
    if (modal === "cancel" && target)
      r = await run(
        { type: "financeObligation.cancel", scope, obligationId: target.id, expectedVersion: target.version, reason: reason.trim() },
        "Obrigação cancelada. O histórico foi preservado.",
        options,
      );
    if (modal === "archive" && archiveTarget)
      r = await run(
        archiveTarget.kind === "account"
          ? { type: archiveTarget.restore ? "financeAccount.restore" : "financeAccount.archive", scope, accountId: archiveTarget.id, expectedVersion: archiveTarget.version }
          : { type: archiveTarget.restore ? "financeCategory.restore" : "financeCategory.archive", scope, categoryId: archiveTarget.id, expectedVersion: archiveTarget.version },
        archiveTarget.restore ? "Registro restaurado." : "Registro arquivado. O histórico foi preservado.",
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
            (modal !== "edit" || !target || amount.cents! >= target.settledCents)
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
    <>
      <PageHead
        kicker={`Ambiente · Financeiro · ${scope === "pessoal" ? "Pessoal" : "Profissional"}`}
        title="Financeiro"
        sub={
          ov.data
            ? `Vencimentos e movimentações de ${ov.data.month} · ${cur} · sem conversão entre moedas`
            : "Lendo livro-caixa..."
        }
      >
        <button
          className="c-secondary"
          onClick={() => open("account")}
          data-testid="button-new-account"
        >
          <Landmark size={13} /> Conta
        </button>
        <button
          className="c-secondary"
          onClick={() => open("category")}
          data-testid="button-new-category"
        >
          <Tags size={13} /> Categoria
        </button>
        <button
          className="c-primary"
          disabled={!book.isSuccess}
          onClick={() => open("obligation")}
          data-testid="button-new-obligation"
        >
          <Plus size={14} /> Obrigação
        </button>
      </PageHead>

      <div className="c-toolbar" style={{ alignItems: "flex-end", gap: 12 }}>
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
        <Field label="Mês dos vencimentos e movimentos">
          <MonthPicker
            value={month || ov.data?.month || ""}
            onChange={setMonth}
            testId="select-finance-month"
          />
        </Field>
        <p className="c-note" style={{ margin: "0 0 8px", flex: "1 1 260px" }}>
          Saldos e totais permanecem separados por moeda. O mês de competência
          só existe quando informado.
        </p>
      </div>

      {ov.isError && (
        <ErrorState error={ov.error} onRetry={() => ov.refetch()} />
      )}
      <section className="c-overview">
        <Stat
          tone="mint"
          icon={<Wallet size={13} />}
          label={`Saldo em ${cur}`}
          value={
            ov.isLoading || ov.isError
              ? "··"
              : fmtMoney(t?.balanceCents ?? 0, cur)
          }
          detail={
            book.isSuccess
              ? `${accounts.filter((account) => account.currency === cur).length} contas ativas nesta moeda`
              : "Contas indisponíveis"
          }
          testid="stat-balance"
        />
        <Stat
          tone="gold"
          icon={<ArrowUpRight size={13} />}
          label="A pagar"
          value={
            ov.isLoading || ov.isError
              ? "··"
              : fmtMoney(t?.payableCents ?? 0, cur)
          }
          detail={`${t?.overdueCount ?? 0} vencidas`}
          testid="stat-payable"
        />
        <Stat
          tone="sky"
          icon={<ArrowDownLeft size={13} />}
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
          icon={<Banknote size={13} />}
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

      <div className="c-tabs">
        {(
          [
            ["obligations", "Obrigações e orçamento"],
            ["cashflow", "Fluxo de caixa"],
            ["ledger", "Movimentos e transferências"],
            ["imports", "Importar extrato"],
            ["series", "Recorrências"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            data-active={tab === key}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
            data-testid={`tab-finance-${key}`}
          >
            {label}
          </button>
        ))}
      </div>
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
        <div className="c-split">
          <section>
            <div className="c-panel-title">
              <div className="c-panel-heading">
                <Receipt size={14} color="var(--gold)" />
                <h2>Obrigações</h2>
                <span className="c-panel-sub">{obligations.length}</span>
              </div>
              <div className="c-filter">
                <button
                  data-active={dirFilter === "all"}
                  onClick={() => setDirFilter("all")}
                  data-testid="filter-obl-all"
                >
                  Todas
                </button>
                <button
                  data-active={dirFilter === "pay"}
                  onClick={() => setDirFilter("pay")}
                  data-testid="filter-obl-pay"
                >
                  A pagar
                </button>
                <button
                  data-active={dirFilter === "receive"}
                  onClick={() => setDirFilter("receive")}
                  data-testid="filter-obl-receive"
                >
                  A receber
                </button>
              </div>
            </div>
            {obl.isLoading ? (
              <Skeleton rows={4} />
            ) : obl.isError ? (
              <ErrorState error={obl.error} onRetry={() => obl.refetch()} />
            ) : obligations.length === 0 ? (
              <Empty
                icon={<Receipt size={18} />}
                title="Nenhuma obrigação neste mês e moeda"
                action={
                  categories.length === 0 ? (
                    <button
                      className="c-secondary"
                      onClick={() => open("category")}
                    >
                      Criar categoria primeiro
                    </button>
                  ) : (
                    <button
                      className="c-secondary"
                      onClick={() => open("obligation")}
                    >
                      Registrar obrigação
                    </button>
                  )
                }
              >
                Contas a pagar e a receber aparecem aqui com vencimento e baixa.
              </Empty>
            ) : (
              <div className="c-list">
                {obligations.map((o) => (
                  <div
                    className="c-item c-finance-item"
                    key={o.id}
                    data-testid={`row-obligation-${o.id}`}
                  >
                    {o.direction === "pay" ? (
                      <ArrowUpRight size={15} color="var(--gold)" />
                    ) : (
                      <ArrowDownLeft size={15} color="var(--sky)" />
                    )}
                    <div className="c-item-main">
                      <div className="c-item-title">{o.description}</div>
                      <div className="c-item-sub">
                        Vence {fmtDate(o.dueDate)} · {o.currency} ·{" "}
                        {categories.find((c) => c.id === o.categoryId)?.name ??
                          "Categoria indisponível"}{" "}
                        · já baixado {fmtMoney(o.settledCents, o.currency)} ·
                        restante {fmtMoney(o.remainingCents, o.currency)} ·
                        competência {o.competence ?? "não informada"}
                      </div>
                    </div>
                    <span className="c-mono" style={{ fontSize: 14 }}>
                      {fmtMoney(o.amountCents, o.currency)}
                    </span>
                    <span className="c-tag" data-tone={statusTone[o.status]}>
                      {statusText[o.status] ?? o.status}
                    </span>
                    <button
                      className="c-secondary c-sm"
                      onClick={() => setDetailsId(o.id)}
                      data-testid={`button-obligation-history-${o.id}`}
                    >
                      Histórico
                    </button>
                    {o.status !== "cancelled" && o.status !== "settled" && (
                      <details className="c-more c-row-menu" data-testid={`menu-obligation-${o.id}`}>
                        <summary aria-label={`Ações de ${o.description}`}>Ações</summary>
                        <div style={{ display: "grid", gap: 4, marginTop: 6 }}>
                          <button className="c-secondary c-sm" onClick={() => showEdit(o)} data-testid={`button-edit-${o.id}`}>Editar</button>
                          <button className="c-secondary c-sm c-danger" onClick={() => showCancel(o)} data-testid={`button-cancel-${o.id}`}>Cancelar título</button>
                        </div>
                      </details>
                    )}
                    {(o.status === "open" ||
                      o.status === "partial" ||
                      o.status === "overdue") && (
                      <button
                        className="c-primary c-sm"
                        disabled={!book.isSuccess}
                        onClick={() => showSettlement(o)}
                        data-testid={`button-settle-${o.id}`}
                      >
                        Registrar baixa
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <FinanceBudgets
              currency={currency}
              month={month || ov.data?.month || ""}
            />
          </section>

          <aside style={{ display: "grid", gap: 12 }}>
            <article className="c-card c-pad">
              <div className="c-panel-title">
                <div className="c-panel-heading">
                  <Landmark size={14} color="var(--mint)" />
                  <h3>Contas</h3>
                </div>
                <span className="c-panel-sub">{accounts.length}</span>
              </div>
              {book.isLoading ? (
                <Skeleton rows={2} h={36} />
              ) : book.isError ? (
                <ErrorState error={book.error} onRetry={() => book.refetch()} />
              ) : accounts.length === 0 ? (
                <p
                  style={{ color: "var(--muted-c)", fontSize: 12.5, margin: 0 }}
                >
                  Nenhuma conta. Crie uma para registrar baixas.
                </p>
              ) : (
                accounts.map((a) => (
                  <div
                    className="c-kv"
                    key={a.id}
                    data-testid={`row-account-${a.id}`}
                  >
                    <span>
                      {a.name}
                      <br />
                      <small style={{ color: "var(--quiet)" }}>
                        {kindLabel[a.kind]}
                        {a.institution ? ` · ${a.institution}` : ""}
                      </small>
                    </span>
                    <b className="c-mono">
                      {fmtMoney(a.balanceCents, a.currency)}
                    </b>
                    <button className="c-tertiary" onClick={() => showArchive({ kind: "account", id: a.id, name: a.name, version: a.version, restore: false })} data-testid={`button-archive-account-${a.id}`}>Arquivar</button>
                  </div>
                ))
              )}
            </article>
            <article className="c-card c-pad">
              <div className="c-panel-title">
                <div className="c-panel-heading">
                  <Tags size={14} color="var(--sky)" />
                  <h3>Categorias</h3>
                </div>
                <span className="c-panel-sub">{categories.length}</span>
              </div>
              {book.isLoading ? (
                <Skeleton rows={2} />
              ) : book.isError ? (
                <ErrorState error={book.error} onRetry={() => book.refetch()} />
              ) : categories.length === 0 ? (
                <div style={{ display: "grid", gap: 8 }}>
                  <p
                    style={{
                      color: "var(--muted-c)",
                      fontSize: 12.5,
                      margin: 0,
                    }}
                  >
                    Sem categorias ainda.
                  </p>
                  <button
                    className="c-secondary c-sm"
                    onClick={() =>
                      void run(
                        { type: "financeCategory.seed", scope },
                        "Categorias sugeridas criadas.",
                      )
                    }
                    data-testid="button-seed-categories"
                  >
                    Criar categorias sugeridas
                  </button>
                </div>
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {categories.map((c) => (
                    <span
                      key={c.id}
                      className="c-tag"
                      data-tone={c.nature === "income" ? "sky" : undefined}
                    >
                      {c.name}
                      <button className="c-tertiary" style={{ padding: 0 }} aria-label={`Arquivar categoria ${c.name}`} onClick={() => showArchive({ kind: "category", id: c.id, name: c.name, version: c.version, restore: false })} data-testid={`button-archive-category-${c.id}`}>×</button>
                    </span>
                  ))}
                </div>
              )}
              {(archivedAccounts.length > 0 || archivedCategories.length > 0) && (
                <details className="c-more" style={{ marginTop: 10 }} data-testid="finance-archived">
                  <summary>Arquivadas ({archivedAccounts.length + archivedCategories.length})</summary>
                  {archivedAccounts.map((a) => (
                    <div className="c-kv" key={a.id}><span>{a.name} · conta</span><button className="c-secondary c-sm" onClick={() => showArchive({ kind: "account", id: a.id, name: a.name, version: a.version, restore: true })}>Restaurar</button></div>
                  ))}
                  {archivedCategories.map((c) => (
                    <div className="c-kv" key={c.id}><span>{c.name} · categoria</span><button className="c-secondary c-sm" onClick={() => showArchive({ kind: "category", id: c.id, name: c.name, version: c.version, restore: true })}>Restaurar</button></div>
                  ))}
                </details>
              )}
            </article>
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
          <div className="c-finance-actions">
            <button
              className="c-secondary"
              disabled={pending || refreshing}
              onClick={close}
            >
              Cancelar
            </button>
            <button
              className="c-primary"
              disabled={!valid || pending || refreshing}
              onClick={submit}
              data-testid="button-submit-finance"
            >
              {modal === "settle" ? "Confirmar baixa ocorrida" : modal === "cancel" ? "Cancelar obrigação" : modal === "archive" ? (archiveTarget?.restore ? "Restaurar" : "Arquivar") : "Salvar"}
            </button>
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
            <input
              className="c-input"
              autoFocus
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              data-testid="input-finance-name"
            />
          </Field>
        )}
        {modal === "account" && (
          <>
            <div className="c-row">
              <Field label="Instituição">
                <input
                  className="c-input"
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
            <div className="c-row">
              <Field label={`Saldo inicial (${f.currency})`}>
                <input
                  className="c-input"
                  inputMode="decimal"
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
            {opening.error && <p role="alert">{opening.error}</p>}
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
            {modal === "obligation" && <div className="c-filter" style={{ width: "fit-content" }}>
              <button
                data-active={f.direction === "pay"}
                onClick={() => setF({ ...f, direction: "pay", categoryId: "" })}
                data-testid="button-direction-pay"
              >
                A pagar
              </button>
              <button
                data-active={f.direction === "receive"}
                onClick={() =>
                  setF({ ...f, direction: "receive", categoryId: "" })
                }
                data-testid="button-direction-receive"
              >
                A receber
              </button>
            </div>}
            {modal === "edit" && target && (
              <p className="c-item-sub">
                {target.direction === "pay" ? "A pagar" : "A receber"} · {target.currency}
                {target.settledCents > 0 ? ` · já baixado ${fmtMoney(target.settledCents, target.currency)}: o total não pode ficar abaixo disso.` : ""}
                {target.seriesId ? " · ocorrência de série: o valor fica preservado." : ""}
              </p>
            )}
            <Field label="Descrição">
              <input
                className="c-input"
                autoFocus
                value={f.description}
                onChange={(e) => setF({ ...f, description: e.target.value })}
                data-testid="input-obligation-description"
              />
            </Field>
            <div className="c-row">
              <Field label={`Valor (${f.currency})`}>
                <input
                  className="c-input"
                  inputMode="decimal"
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
            {!categories.some((c) => c.nature === (f.direction === "pay" ? "expense" : "income")) && (
              <div role="status" className="c-sync" data-testid="finance-missing-category">
                <p style={{ margin: 0 }}>
                  Ainda não há categoria de {f.direction === "pay" ? "despesa" : "receita"}. Crie uma aqui; o que você já preencheu fica preservado.
                </p>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <input className="c-input" style={{ maxWidth: 220 }} aria-label="Nome da nova categoria" placeholder="Nome da categoria" value={quickCategory} onChange={(e) => setQuickCategory(e.target.value)} data-testid="input-quick-category" />
                  <button
                    className="c-secondary c-sm"
                    disabled={pending || !quickCategory.trim()}
                    data-testid="button-quick-category"
                    onClick={async () => {
                      const nature: FinanceNature = f.direction === "pay" ? "expense" : "income";
                      const made = await run({ type: "financeCategory.create", scope, name: quickCategory.trim(), nature }, "Categoria criada.", { onError: (error: unknown) => setErrorMessage(messageOf(error)) });
                      if (made) {
                        setQuickCategory("");
                        await book.refetch();
                      }
                    }}
                  >
                    Criar categoria
                  </button>
                  {categories.length === 0 && (
                    <button className="c-secondary c-sm" disabled={pending} onClick={() => void run({ type: "financeCategory.seed", scope }, "Categorias sugeridas criadas.")}>
                      Usar categorias sugeridas
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
        {modal === "cancel" && target && (
          <>
            <p>
              Cancelar <b>{target.description}</b> ({fmtMoney(target.amountCents, target.currency)}) tira o título das pendências. Não registra pagamento nem apaga o histórico.
            </p>
            {target.settledCents > 0 ? (
              <p role="alert">Há baixas ativas ({fmtMoney(target.settledCents, target.currency)}). Estorne-as no livro antes de cancelar.</p>
            ) : (
              <Field label="Motivo do cancelamento">
                <input className="c-input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} data-testid="input-cancel-reason" />
              </Field>
            )}
          </>
        )}
        {modal === "archive" && archiveTarget && (
          <p>
            {archiveTarget.restore ? "Restaurar" : "Arquivar"} <b>{archiveTarget.name}</b>?{" "}
            {archiveTarget.restore
              ? "Volta a aparecer nas escolhas."
              : "Some das escolhas novas; movimentos e histórico existentes permanecem. Dá para restaurar depois."}
          </p>
        )}
        {modal === "settle" && (
          <>
            <p>
              Registre somente um pagamento ou recebimento já ocorrido. Esta
              confirmação grava o livro financeiro; não envia dinheiro ao banco.
            </p>
            {target && (
              <p className="c-item-sub">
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
            <div className="c-row">
              <Field label={`Valor efetivamente baixado (${target?.currency})`}>
                <input
                  className="c-input"
                  inputMode="decimal"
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
                <p role="alert">O valor supera o restante desta obrigação.</p>
              )}
          </>
        )}
        {(modal === "settle" || modal === "obligation" || modal === "edit") &&
          f.amount &&
          amount.error && <p role="alert">{amount.error}</p>}
        {errorMessage && (
          <div role="alert">
            <p>{errorMessage}</p>
            <p className="c-item-sub">Seus campos foram preservados.</p>
            {modal === "settle" && target && (
              <button
                className="c-secondary"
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
                Atualizar saldo sem apagar valor
              </button>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
