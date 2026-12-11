import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  FolderKanban,
  Layers,
  ListTodo,
  Plus,
  Search,
  Users,
} from "lucide-react";
import type {
  CalendarView,
  FinanceOverview,
  FocusActive,
  NoticeList,
  Scope,
  TreatmentQueue,
  WorkspaceState,
} from "@imperador/contracts";
import { useV1, useV1Query } from "@/lib/v1-context";
import {
  addDays,
  fmtDate,
  fmtMinutes,
  isoDate,
  scopeLabel,
} from "@/lib/v1-api";
import { generalCounts, generalRows } from "@/lib/general-view";
import { formatFinanceMoney as moneyLabel } from "@/lib/finance-money";
import {
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  PageHead,
  Skeleton,
  Stat,
  statusLabel,
} from "@/components/kit";

const sections = {
  inicio: "Visão geral",
  projetos: "Projetos",
  tarefas: "Tarefas",
  tratamento: "Tratamento",
  calendario: "Agenda",
  acompanhamentos: "Acompanhamentos",
  avisos: "Avisos",
  foco: "Foco",
  financeiro: "Financeiro",
  estudos: "Estudos",
};
type Section = keyof typeof sections;
const scopes: Scope[] = ["pessoal", "profissional"];
// Mesmos rótulos do calendário: o tipo da origem (Prazo, Compromisso, Marco...) não vira "planejado".
const itemKindLabel: Record<string, string> = {
  event: "Compromisso",
  execution: "Planejado",
  deadline: "Prazo",
  study_block: "Bloco de estudo",
  study_reservation: "Reserva de estudo",
  finance_due: "Vencimento",
  routine: "Rotina",
  milestone: "Marco",
  focus: "Foco realizado",
};
const withoutDuration = new Set(["deadline", "finance_due", "milestone"]);
const stateLabels: Record<string, string> = {
  planned: "Planejado",
  active: "Ativo",
  paused: "Pausado",
  abandoned: "Abandonado",
  completed: "Concluído",
  ended: "Encerrado",
  cancelled: "Cancelado",
  draft: "Rascunho",
  skipped: "Pulado",
  treated: "Tratado",
  focus: "Foco",
  short_break: "Pausa curta",
  long_break: "Pausa longa",
  interruption: "Interrompido",
  leisure: "Lazer",
  unmeasured: "Tempo a conferir",
};
type OpenRecord = (scope: Scope, path: string) => void;
const badge = (scope: Scope) => (
  <span className="c-tag" data-tone={scope === "pessoal" ? "mint" : "sky"}>
    {scopeLabel(scope)}
  </span>
);

export default function General() {
  const { setScope } = useV1();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(useSearch());
  const section = (
    Object.hasOwn(sections, params.get("view") ?? "")
      ? params.get("view")
      : "inicio"
  ) as Section;
  const [creating, setCreating] = useState<string | null>(null);
  const create = creating ?? params.get("create");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const personal = useV1Query<WorkspaceState>("/api/state?scope=pessoal");
  const professional = useV1Query<WorkspaceState>(
    "/api/state?scope=profissional",
  );
  const open: OpenRecord = (scope, path) => {
    setScope(scope);
    navigate(path);
  };
  const choose = (scope: Scope) => {
    const path =
      create === "project"
        ? "/projetos?novo=1"
        : create === "event"
          ? "/calendario?novo=1"
          : create === "focus"
            ? "/foco"
            : "/tarefas?nova=1";
    setCreating(null);
    open(scope, path);
  };
  const select = (value: Section) => {
    setSearch("");
    setPage(0);
    navigate(`/geral?view=${value}`);
  };
  if (personal.isLoading || professional.isLoading)
    return <Skeleton rows={5} />;
  const failed = personal.error ?? professional.error;
  if (failed || !personal.data || !professional.data)
    return (
      <ErrorState
        error={failed}
        onRetry={() => {
          void personal.refetch();
          void professional.refetch();
        }}
      />
    );
  const p = personal.data,
    r = professional.data;
  const counts = generalCounts(p, r);
  const records =
    section === "projetos"
      ? generalRows(p.projects, r.projects)
          .filter(({ item }) => !item.archivedAt)
          .map(({ scope, item }) => ({
            scope,
            id: item.id,
            title: item.name,
            detail: stateLabels[item.lifecycle] ?? item.lifecycle,
            path: `/projetos?id=${item.id}`,
          }))
      : section === "acompanhamentos"
        ? generalRows(p.followups, r.followups).map(({ scope, item }) => ({
            scope,
            id: item.id,
            title: item.title,
            detail: stateLabels[item.status] ?? item.status,
            path: "/tarefas?view=followups",
          }))
        : generalRows(p.tasks, r.tasks)
            .filter(({ item }) => !item.archivedAt)
            .map(({ scope, item }) => ({
              scope,
              id: item.id,
              title: item.title,
              detail: `${statusLabel[item.status]}${item.plannedDate ? ` · planejada ${fmtDate(item.plannedDate)}` : ""}${item.dueDate ? ` · prazo ${fmtDate(item.dueDate)}` : ""}`,
              path: `/tarefas?id=${item.id}`,
            }));
  const filtered = records.filter((it) =>
    it.title
      .toLocaleLowerCase("pt-BR")
      .includes(search.toLocaleLowerCase("pt-BR")),
  );
  const totalProjects = counts.reduce((sum, c) => sum + c.projects, 0);
  const totalTasks = counts.reduce((sum, c) => sum + c.tasks, 0);
  const totalFollowups = counts.reduce((sum, c) => sum + c.followups, 0);
  return (
    <>
      <PageHead
        title="Modo Geral"
        kicker="Visão consolidada"
        sub="Pessoal e profissional lado a lado. Abrir um registro mantém seu âmbito de origem."
      >
        <button className="c-secondary" onClick={() => setCreating("project")}>
          <FolderKanban size={14} /> Novo projeto
        </button>
        <button className="c-secondary" onClick={() => setCreating("event")}>
          <CalendarDays size={14} /> Novo compromisso
        </button>
        <button className="c-primary" onClick={() => setCreating("task")}>
          <Plus size={14} /> Nova tarefa
        </button>
      </PageHead>
      <div className="c-tabs" aria-label="Seções do Modo Geral">
        {Object.entries(sections).map(([key, label]) => (
          <button
            key={key}
            aria-pressed={section === key}
            data-active={section === key}
            onClick={() => select(key as Section)}
          >
            {label}
          </button>
        ))}
      </div>
      {section === "inicio" && (
        <>
          <section className="c-overview">
            <Stat
              tone="mint"
              icon={<FolderKanban size={13} />}
              label="Projetos em curso"
              value={totalProjects}
              detail="Nos dois âmbitos"
              testid="stat-general-projects"
            />
            <Stat
              tone="sky"
              icon={<ListTodo size={13} />}
              label="Tarefas abertas"
              value={totalTasks}
              detail="Mesmos registros originais"
              testid="stat-general-tasks"
            />
            <Stat
              tone="gold"
              icon={<Users size={13} />}
              label="Acompanhamentos"
              value={totalFollowups}
              detail="Ativos no momento"
              testid="stat-general-followups"
            />
            <Stat
              tone="violet"
              icon={<Layers size={13} />}
              label="Âmbitos separados"
              value={2}
              detail="Pessoal e Profissional"
              testid="stat-general-scopes"
            />
          </section>
          <div className="c-grid2">
            {counts.map((c) => (
              <section key={c.scope} className="c-card c-pad">
                <div className="c-panel-title">
                  <div className="c-panel-heading">
                    <h3>{scopeLabel(c.scope)}</h3>
                  </div>
                  {badge(c.scope)}
                </div>
                <div className="c-kv">
                  <span>Projetos em curso</span>
                  <b>{c.projects}</b>
                </div>
                <div className="c-kv">
                  <span>Tarefas abertas</span>
                  <b>{c.tasks}</b>
                </div>
                <div className="c-kv">
                  <span>Acompanhamentos ativos</span>
                  <b>{c.followups}</b>
                </div>
                <button
                  className="c-secondary"
                  style={{ marginTop: 14, width: "100%" }}
                  onClick={() => open(c.scope, "/")}
                >
                  Abrir central {scopeLabel(c.scope).toLowerCase()}{" "}
                  <ArrowRight size={13} />
                </button>
              </section>
            ))}
          </div>
          <p className="c-note" style={{ marginTop: 14 }}>
            Os indicadores contam os mesmos registros originais. Valores
            financeiros permanecem separados por âmbito e moeda.
          </p>
        </>
      )}
      {["projetos", "tarefas", "acompanhamentos"].includes(section) && (
        <>
          <div className="c-toolbar">
            <label className="c-search" style={{ flex: 1 }}>
              <Search size={14} color="var(--quiet)" />
              <input
                aria-label="Buscar nos dois âmbitos"
                placeholder="Buscar nos dois âmbitos…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
              />
            </label>
            <span className="c-panel-sub">{filtered.length} registros</span>
          </div>
          {filtered.length === 0 ? (
            <Empty
              icon={<Layers size={18} />}
              title="Nenhum registro encontrado"
            >
              Ajuste a busca ou crie um novo registro escolhendo o âmbito.
            </Empty>
          ) : (
            <div className="c-list">
              {filtered.slice(page * 25, (page + 1) * 25).map((it) => (
                <div className="c-item" key={`${it.scope}:${it.id}`}>
                  <div className="c-item-main">
                    <div className="c-item-title">{it.title}</div>
                    <div className="c-item-sub">{it.detail}</div>
                  </div>
                  {badge(it.scope)}
                  <button
                    className="c-secondary c-sm"
                    onClick={() => open(it.scope, it.path)}
                    aria-label={`Abrir ${it.title} (${scopeLabel(it.scope).toLowerCase()})`}
                  >
                    Abrir
                  </button>
                </div>
              ))}
            </div>
          )}
          {filtered.length > 25 && (
            <div className="c-pagination">
              <button
                className="c-secondary c-sm"
                disabled={page === 0}
                onClick={() => setPage((v) => v - 1)}
              >
                Anterior
              </button>
              <span className="c-pagination-info">
                Página {page + 1} de {Math.ceil(filtered.length / 25)}
              </span>
              <button
                className="c-secondary c-sm"
                disabled={(page + 1) * 25 >= filtered.length}
                onClick={() => setPage((v) => v + 1)}
              >
                Próxima
              </button>
            </div>
          )}
        </>
      )}
      {section === "calendario" && <GeneralCalendar open={open} />}
      {section === "tratamento" && (
        <div className="c-grid2">
          {scopes.map((scope) => (
            <GeneralTreatments key={scope} scope={scope} open={open} />
          ))}
        </div>
      )}
      {section === "avisos" && (
        <div className="c-grid2">
          {scopes.map((scope) => (
            <GeneralNotices key={scope} scope={scope} open={open} />
          ))}
        </div>
      )}
      {section === "foco" && (
        <>
          <p className="c-note">
            Uma única execução ativa por pessoa. Estudos usam a sessão acadêmica
            original.
          </p>
          <div className="c-grid2" style={{ marginBottom: 14 }}>
            {scopes.map((scope) => (
              <GeneralFocus key={scope} scope={scope} open={open} />
            ))}
          </div>
          <button className="c-primary" onClick={() => setCreating("focus")}>
            Escolher âmbito para iniciar foco
          </button>
        </>
      )}
      {section === "financeiro" && (
        <>
          <p className="c-note">
            Sem conversão ou soma entre âmbitos e moedas.
          </p>
          <div className="c-grid2">
            {scopes.map((scope) => (
              <GeneralFinance key={scope} scope={scope} open={open} />
            ))}
          </div>
        </>
      )}
      {section === "estudos" && (
        <section className="c-card c-pad">
          <div className="c-panel-title">
            <div className="c-panel-heading">
              <BookOpen size={14} color="var(--mint)" />
              <h3>Estudos · Pessoal</h3>
            </div>
            {badge("pessoal")}
          </div>
          <p className="c-note">
            Currículos, atividades, avaliações e revisões permanecem vinculados
            ao âmbito pessoal.
          </p>
          <button
            className="c-primary"
            onClick={() => open("pessoal", "/estudos")}
          >
            Abrir Estudos pessoais <ArrowRight size={13} />
          </button>
        </section>
      )}
      <Modal
        open={!!create}
        title="Escolher âmbito"
        kicker="Criação no Modo Geral"
        onClose={() => {
          setCreating(null);
          navigate(`/geral?view=${section}`);
        }}
      >
        <p>
          Onde este registro deve ficar? Nenhum registro será criado antes dessa
          escolha.
        </p>
        <div className="c-toolbar">
          <button className="c-primary" onClick={() => choose("pessoal")}>
            Pessoal
          </button>
          <button className="c-primary" onClick={() => choose("profissional")}>
            Profissional
          </button>
        </div>
      </Modal>
    </>
  );
}

function GeneralCalendar({ open }: { open: OpenRecord }) {
  const [date, setDate] = useState(isoDate());
  const to = isoDate(addDays(new Date(`${date}T12:00:00`), 6));
  const p = useV1Query<CalendarView>(
      `/api/v1/calendar?scope=pessoal&from=${date}&to=${to}`,
    ),
    r = useV1Query<CalendarView>(
      `/api/v1/calendar?scope=profissional&from=${date}&to=${to}`,
    );
  if (p.error || r.error)
    return (
      <ErrorState
        error={p.error ?? r.error}
        onRetry={() => {
          void p.refetch();
          void r.refetch();
        }}
      />
    );
  const rows = generalRows(p.data?.items ?? [], r.data?.items ?? []).sort(
    (a, b) =>
      `${a.item.date}${a.item.time ?? "99"}`.localeCompare(
        `${b.item.date}${b.item.time ?? "99"}`,
      ),
  );
  return (
    <>
      <Field label="Semana a partir de">
        <DatePicker
          value={date}
          onChange={(v) => {
            if (v) setDate(v);
          }}
          clearable={false}
        />
      </Field>
      {p.isLoading || r.isLoading ? (
        <Skeleton rows={3} />
      ) : (
        <div className="c-list">
          {rows.map(({ scope, item }) => (
            <div
              key={`${scope}:${item.sourceType}:${item.sourceId}:${item.occurrenceKey}`}
              className="c-item"
            >
              <div className="c-item-main">
                <strong>{item.title ?? "Ocupação"}</strong>
                <div className="c-item-sub">
                  {fmtDate(item.date)} {item.time ?? "sem horário"} ·{" "}
                  {item.minutes !== null
                    ? `${item.minutes === 0 && item.kind === "focus" ? "menos de 1 min" : fmtMinutes(item.minutes)} · `
                    : withoutDuration.has(item.kind)
                      ? ""
                      : "duração não informada · "}
                  {itemKindLabel[item.kind] ?? "Item"}
                  {item.done ? " · realizado" : ""}
                </div>
              </div>
              {badge(scope)}
              <button
                className="c-secondary c-sm"
                onClick={() => open(scope, `/calendario?date=${item.date}`)}
                aria-label={`Abrir dia ${fmtDate(item.date)}: ${item.title ?? "Ocupação"}`}
              >
                Abrir dia
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
function GeneralTreatments({
  scope,
  open,
}: {
  scope: Scope;
  open: OpenRecord;
}) {
  const q = useV1Query<TreatmentQueue>(`/api/v1/treatments?scope=${scope}`);
  if (q.error)
    return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <section className="c-card c-pad">
      <h2>{scopeLabel(scope)}</h2>
      {q.data && !Array.isArray(q.data.groups) ? (
        <p role="alert" className="c-error">
          Resposta do servidor em versão anterior. Recarregue a página.
        </p>
      ) : q.data ? (
        <>
          <p>
            {q.data.pending} precisam de decisão · {q.data.treated} decididas hoje ·{" "}
            {q.data.totalOpen} abertas
          </p>
          <div className="c-list">
            {q.data.items.filter((i) => i.pending).map(({ task, need }) => (
              <div className="c-item" key={task.id}>
                <span className="c-item-main">
                  {task.title} · {need.reason}
                </span>
                {badge(scope)}
                <button
                  className="c-secondary c-sm"
                  onClick={() => open(scope, `/tratamento?id=${task.id}`)}
                  aria-label={`Abrir prontuário de ${task.title}`}
                >
                  Abrir prontuário
                </button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <Skeleton rows={2} />
      )}
    </section>
  );
}
function GeneralNotices({ scope, open }: { scope: Scope; open: OpenRecord }) {
  const q = useV1Query<NoticeList>(`/api/v1/notices?scope=${scope}`);
  if (q.error)
    return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <section className="c-card c-pad">
      <h2>
        {scopeLabel(scope)} · {q.data?.activeCount ?? "…"} avisos ativos
      </h2>
      {q.data?.items.map((n) => (
        <div className="c-item" key={n.id}>
          <div className="c-item-main">
            <strong>{n.title}</strong>
            <p>{n.body}</p>
          </div>
          {badge(scope)}
          <button
            className="c-secondary c-sm"
            onClick={() => open(scope, n.link)}
          >
            Abrir origem
          </button>
        </div>
      ))}
    </section>
  );
}
function GeneralFocus({ scope, open }: { scope: Scope; open: OpenRecord }) {
  const q = useV1Query<FocusActive>(`/api/v1/focus/active?scope=${scope}`);
  if (q.error)
    return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const ex = q.data?.execution,
    study = scope === "pessoal" && q.data?.studySession;
  return (
    <section className="c-card c-pad">
      <h2>{scopeLabel(scope)}</h2>
      <p>
        {ex
          ? `${ex.label || "Foco em andamento"} · ${ex.current ? (stateLabels[ex.current] ?? ex.current) : "Encerrado"}`
          : study
            ? "Sessão de estudo em andamento"
            : q.isLoading
              ? "Consultando…"
              : "Sem sessão ativa neste âmbito."}
      </p>
      {(ex || study) && (
        <button
          className="c-secondary"
          onClick={() => open(scope, study ? "/foco?modo=estudo" : "/foco")}
        >
          Abrir sessão original
        </button>
      )}
    </section>
  );
}
function GeneralFinance({ scope, open }: { scope: Scope; open: OpenRecord }) {
  const q = useV1Query<FinanceOverview>(
    `/api/v1/finance/overview?scope=${scope}`,
  );
  if (q.error)
    return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <section className="c-card c-pad">
      <h2>
        {scopeLabel(scope)} · {q.data?.month ?? "…"}
      </h2>
      {q.data?.totals.map((t) => (
        <div className="c-card c-pad" key={t.currency}>
          <strong>
            {t.currency} · {scopeLabel(scope)}
          </strong>
          <p>
            Saldo: {moneyLabel(t.balanceCents, t.currency)} · A pagar:{" "}
            {moneyLabel(t.payableCents, t.currency)} · A receber:{" "}
            {moneyLabel(t.receivableCents, t.currency)}
          </p>
          <p>
            Realizado: entradas {moneyLabel(t.realizedInCents, t.currency)} ·
            saídas {moneyLabel(t.realizedOutCents, t.currency)}
          </p>
        </div>
      ))}
      <button
        className="c-secondary"
        onClick={() => open(scope, "/financeiro")}
      >
        Abrir financeiro {scopeLabel(scope).toLowerCase()}
      </button>
    </section>
  );
}
