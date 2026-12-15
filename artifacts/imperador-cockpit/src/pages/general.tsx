import { useState } from 'react';
import { useLocation, useSearch } from 'wouter';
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
} from 'lucide-react';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@workspace/imperador-design-system/components/ui/card';
import { Input } from '@workspace/imperador-design-system/components/ui/input';
import { cn } from '@workspace/imperador-design-system/lib/utils';
import type {
  CalendarView,
  FinanceOverview,
  FocusActive,
  NoticeList,
  Scope,
  TreatmentQueue,
  WorkspaceState,
} from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import {
  addDays,
  fmtCount,
  fmtDate,
  fmtMonth,
  fmtMinutes,
  isoDate,
  scopeLabel,
} from '@/lib/v1-api';
import { generalCounts, generalRows } from '@/lib/general-view';
import { formatFinanceMoney as moneyLabel } from '@/lib/finance-money';
import {
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  PageHead,
  ScopeBadge,
  Skeleton,
  Stat,
  statusLabel,
} from '@/components/kit';

const sections = {
  inicio: 'Visão geral',
  projetos: 'Projetos',
  tarefas: 'Tarefas',
  tratamento: 'Tratamento',
  calendario: 'Agenda',
  acompanhamentos: 'Acompanhamentos',
  avisos: 'Avisos',
  foco: 'Foco',
  financeiro: 'Financeiro',
  estudos: 'Estudos',
};
type Section = keyof typeof sections;
const scopes: Scope[] = ['pessoal', 'profissional'];

const itemKindLabel: Record<string, string> = {
  event: 'Compromisso',
  execution: 'Planejado',
  deadline: 'Prazo',
  study_block: 'Bloco de estudo',
  study_reservation: 'Reserva de estudo',
  finance_due: 'Vencimento',
  routine: 'Rotina',
  milestone: 'Marco',
  focus: 'Foco realizado',
};
const withoutDuration = new Set(['deadline', 'finance_due', 'milestone']);

const stateLabels: Record<string, string> = {
  planned: 'Planejado',
  active: 'Ativo',
  paused: 'Pausado',
  abandoned: 'Abandonado',
  completed: 'Concluído',
  ended: 'Encerrado',
  cancelled: 'Cancelado',
  draft: 'Rascunho',
  skipped: 'Pulado',
  treated: 'Tratado',
  focus: 'Foco',
  short_break: 'Pausa curta',
  long_break: 'Pausa longa',
  interruption: 'Interrompido',
  leisure: 'Lazer',
  unmeasured: 'Tempo a conferir',
};

type OpenRecord = (scope: Scope, path: string) => void;

export default function General() {
  const { setScope } = useV1();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(useSearch());
  const section = (
    Object.hasOwn(sections, params.get('view') ?? '')
      ? params.get('view')
      : 'inicio'
  ) as Section;
  const [creating, setCreating] = useState<string | null>(null);
  const create = creating ?? params.get('create');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  const personal = useV1Query<WorkspaceState>('/api/state?scope=pessoal');
  const professional = useV1Query<WorkspaceState>(
    '/api/state?scope=profissional',
  );

  const open: OpenRecord = (scope, path) => {
    setScope(scope);
    navigate(path);
  };

  const choose = (scope: Scope) => {
    const path =
      create === 'project'
        ? '/projetos?novo=1'
        : create === 'event'
          ? '/calendario?novo=1'
          : create === 'focus'
            ? '/foco'
            : '/tarefas?nova=1';
    setCreating(null);
    open(scope, path);
  };

  const select = (value: Section) => {
    setSearch('');
    setPage(0);
    navigate(`/geral?view=${value}`);
  };

  if (personal.isLoading || professional.isLoading) {
    return <Skeleton rows={5} />;
  }

  const failed = personal.error ?? professional.error;
  if (failed || !personal.data || !professional.data) {
    return (
      <ErrorState
        error={failed}
        onRetry={() => {
          void personal.refetch();
          void professional.refetch();
        }}
      />
    );
  }

  const p = personal.data;
  const r = professional.data;
  const counts = generalCounts(p, r);

  const records =
    section === 'projetos'
      ? generalRows(p.projects, r.projects)
          .filter(({ item }) => !item.archivedAt)
          .map(({ scope, item }) => ({
            scope,
            id: item.id,
            title: item.name,
            detail: stateLabels[item.lifecycle] ?? item.lifecycle,
            path: `/projetos?id=${item.id}`,
          }))
      : section === 'acompanhamentos'
        ? generalRows(p.followups, r.followups).map(({ scope, item }) => ({
            scope,
            id: item.id,
            title: item.title,
            detail: stateLabels[item.status] ?? item.status,
            path: '/tarefas?view=followups',
          }))
        : generalRows(p.tasks, r.tasks)
            .filter(({ item }) => !item.archivedAt)
            .map(({ scope, item }) => ({
              scope,
              id: item.id,
              title: item.title,
              detail: `${statusLabel[item.status]}${item.plannedDate ? ` · planejada ${fmtDate(item.plannedDate)}` : ''}${item.dueDate ? ` · prazo ${fmtDate(item.dueDate)}` : ''}`,
              path: `/tarefas?id=${item.id}`,
            }));

  const filtered = records.filter((it) =>
    it.title
      .toLocaleLowerCase('pt-BR')
      .includes(search.toLocaleLowerCase('pt-BR')),
  );

  const totalProjects = counts.reduce((sum, c) => sum + c.projects, 0);
  const totalTasks = counts.reduce((sum, c) => sum + c.tasks, 0);
  const totalFollowups = counts.reduce((sum, c) => sum + c.followups, 0);

  return (
    <div className="space-y-6">
      <PageHead
        title="Modo Geral"
        kicker="Visão consolidada"
        sub="Pessoal e profissional lado a lado. Abrir um registro mantém seu âmbito de origem."
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9"
          onClick={() => setCreating('project')}
        >
          <FolderKanban className="h-3.5 w-3.5" />
          Novo projeto
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9"
          onClick={() => setCreating('event')}
        >
          <CalendarDays className="h-3.5 w-3.5" />
          Novo compromisso
        </Button>
        <Button
          type="button"
          size="sm"
          className="h-9"
          onClick={() => setCreating('task')}
        >
          <Plus className="h-4 w-4" />
          Nova tarefa
        </Button>
      </PageHead>

      {/* Section Navigation Bar */}
      <div
        className="flex items-center gap-1 overflow-x-auto border-b border-border pb-px"
        aria-label="Seções do Modo Geral"
      >
        {Object.entries(sections).map(([key, label]) => {
          const active = section === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              data-active={active}
              onClick={() => select(key as Section)}
              className={cn(
                'shrink-0 border-b-2 px-3 py-2.5 text-control font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active
                  ? 'border-primary text-foreground font-semibold'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          );
        })}
      </div>

      {section === 'inicio' ? (
        <div className="space-y-6">
          <section className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Stat
              tone="mint"
              icon={<FolderKanban className="h-4 w-4" />}
              label="Projetos em curso"
              value={totalProjects}
              detail="Nos dois âmbitos"
              testid="stat-general-projects"
            />
            <Stat
              tone="sky"
              icon={<ListTodo className="h-4 w-4" />}
              label="Tarefas abertas"
              value={totalTasks}
              detail="Mesmos registros originais"
              testid="stat-general-tasks"
            />
            <Stat
              tone="gold"
              icon={<Users className="h-4 w-4" />}
              label="Acompanhamentos"
              value={totalFollowups}
              detail="Ativos no momento"
              testid="stat-general-followups"
            />
            <Stat
              tone="violet"
              icon={<Layers className="h-4 w-4" />}
              label="Âmbitos separados"
              value={2}
              detail="Pessoal e Profissional"
              testid="stat-general-scopes"
            />
          </section>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {counts.map((c) => (
              <Card
                key={c.scope}
                className="flex h-full flex-col justify-between border-border bg-card"
              >
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <CardTitle className="text-base font-semibold text-foreground">
                    {scopeLabel(c.scope)}
                  </CardTitle>
                  <ScopeBadge scope={c.scope} />
                </CardHeader>
                <CardContent className="flex flex-1 flex-col justify-between space-y-4 pt-0">
                  <div className="divide-y divide-border/70">
                    <div className="flex items-center justify-between py-2.5 text-sm">
                      <span className="text-muted-foreground">
                        Projetos em curso
                      </span>
                      <strong className="font-mono font-semibold tabular-nums text-foreground">
                        {c.projects}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between py-2.5 text-sm">
                      <span className="text-muted-foreground">
                        Tarefas abertas
                      </span>
                      <strong className="font-mono font-semibold tabular-nums text-foreground">
                        {c.tasks}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between py-2.5 text-sm">
                      <span className="text-muted-foreground">
                        Acompanhamentos ativos
                      </span>
                      <strong className="font-mono font-semibold tabular-nums text-foreground">
                        {c.followups}
                      </strong>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 w-full"
                    onClick={() => open(c.scope, '/')}
                  >
                    Abrir central {scopeLabel(c.scope).toLowerCase()}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground">
            Os indicadores contam os mesmos registros originais. Valores
            financeiros permanecem separados por âmbito e moeda.
          </p>
        </div>
      ) : null}

      {['projetos', 'tarefas', 'acompanhamentos'].includes(section) ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label="Buscar nos dois âmbitos"
                placeholder="Buscar nos dois âmbitos…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                className="h-9 pl-9"
              />
            </div>
            <span className="font-mono text-label uppercase tracking-overline text-muted-foreground">
              {fmtCount(filtered.length, 'registro', 'registros')}
            </span>
          </div>

          {filtered.length === 0 ? (
            <Empty
              icon={<Layers className="h-4 w-4" />}
              title="Nenhum registro encontrado"
            >
              Ajuste a busca ou crie um novo registro escolhendo o âmbito.
            </Empty>
          ) : (
            <div className="grid gap-2">
              {filtered.slice(page * 25, (page + 1) * 25).map((it) => (
                <div
                  key={`${it.scope}:${it.id}`}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-border/80 hover:bg-accent/40 sm:flex-nowrap"
                >
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-control font-semibold text-foreground">
                      {it.title}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {it.detail}
                    </div>
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-2">
                    <ScopeBadge scope={it.scope} />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => open(it.scope, it.path)}
                      aria-label={`Abrir ${it.title} (${scopeLabel(it.scope).toLowerCase()})`}
                    >
                      Abrir
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {filtered.length > 25 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page === 0}
                onClick={() => setPage((v) => v - 1)}
              >
                Anterior
              </Button>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                Página {page + 1} de {Math.ceil(filtered.length / 25)}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={(page + 1) * 25 >= filtered.length}
                onClick={() => setPage((v) => v + 1)}
              >
                Próxima
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {section === 'calendario' ? <GeneralCalendar open={open} /> : null}

      {section === 'tratamento' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {scopes.map((scope) => (
            <GeneralTreatments key={scope} scope={scope} open={open} />
          ))}
        </div>
      ) : null}

      {section === 'avisos' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {scopes.map((scope) => (
            <GeneralNotices key={scope} scope={scope} open={open} />
          ))}
        </div>
      ) : null}

      {section === 'foco' ? (
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Uma única execução ativa por pessoa. Estudos usam a sessão acadêmica
            original.
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {scopes.map((scope) => (
              <GeneralFocus key={scope} scope={scope} open={open} />
            ))}
          </div>
          <div>
            <Button type="button" onClick={() => setCreating('focus')}>
              Escolher âmbito para iniciar foco
            </Button>
          </div>
        </div>
      ) : null}

      {section === 'financeiro' ? (
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Sem conversão ou soma entre âmbitos e moedas.
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {scopes.map((scope) => (
              <GeneralFinance key={scope} scope={scope} open={open} />
            ))}
          </div>
        </div>
      ) : null}

      {section === 'estudos' ? (
        <Card className="border-border bg-card">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <CardTitle className="flex items-center gap-2 text-base font-semibold text-foreground">
              <BookOpen className="h-4 w-4 text-chart-2" />
              Estudos · Pessoal
            </CardTitle>
            <ScopeBadge scope="pessoal" />
          </CardHeader>
          <CardContent className="space-y-4 pt-0">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Currículos, atividades, avaliações e revisões permanecem
              vinculados ao âmbito pessoal.
            </p>
            <Button
              type="button"
              onClick={() => open('pessoal', '/estudos')}
            >
              Abrir Estudos pessoais
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Modal
        open={!!create}
        title="Escolher âmbito"
        kicker="Criação no Modo Geral"
        onClose={() => {
          setCreating(null);
          navigate(`/geral?view=${section}`);
        }}
      >
        <p className="text-sm text-muted-foreground">
          Onde este registro deve ficar? Nenhum registro será criado antes dessa
          escolha.
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button type="button" className="flex-1" onClick={() => choose('pessoal')}>
            Pessoal
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={() => choose('profissional')}
          >
            Profissional
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function GeneralCalendar({ open }: { open: OpenRecord }) {
  const [date, setDate] = useState(isoDate());
  const to = isoDate(addDays(new Date(`${date}T12:00:00`), 6));
  const p = useV1Query<CalendarView>(
    `/api/v1/calendar?scope=pessoal&from=${date}&to=${to}`,
  );
  const r = useV1Query<CalendarView>(
    `/api/v1/calendar?scope=profissional&from=${date}&to=${to}`,
  );

  if (p.error || r.error) {
    return (
      <ErrorState
        error={p.error ?? r.error}
        onRetry={() => {
          void p.refetch();
          void r.refetch();
        }}
      />
    );
  }

  const rows = generalRows(p.data?.items ?? [], r.data?.items ?? []).sort(
    (a, b) =>
      `${a.item.date}${a.item.time ?? '99'}`.localeCompare(
        `${b.item.date}${b.item.time ?? '99'}`,
      ),
  );

  return (
    <div className="space-y-4">
      <div className="max-w-xs">
        <Field label="Semana a partir de">
          <DatePicker
            value={date}
            onChange={(v) => {
              if (v) setDate(v);
            }}
            clearable={false}
          />
        </Field>
      </div>

      {p.isLoading || r.isLoading ? (
        <Skeleton rows={3} />
      ) : rows.length === 0 ? (
        <Empty
          icon={<CalendarDays className="h-4 w-4" />}
          title="Nenhum item nesta semana"
        >
          Não há compromissos, prazos ou blocos agendados neste período.
        </Empty>
      ) : (
        <div className="grid gap-2">
          {rows.map(({ scope, item }) => (
            <div
              key={`${scope}:${item.sourceType}:${item.sourceId}:${item.occurrenceKey}`}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 sm:flex-nowrap"
            >
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 text-control font-semibold text-foreground">
                  {item.title ?? 'Ocupação'}
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {fmtDate(item.date)} {item.time ?? 'sem horário'} ·{' '}
                  {item.minutes !== null
                    ? `${item.minutes === 0 && item.kind === 'focus' ? 'menos de 1 min' : fmtMinutes(item.minutes)} · `
                    : withoutDuration.has(item.kind)
                      ? ''
                      : 'duração não informada · '}
                  {itemKindLabel[item.kind] ?? 'Item'}
                  {item.done ? ' · realizado' : ''}
                </div>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <ScopeBadge scope={scope} />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => open(scope, `/calendario?date=${item.date}`)}
                  aria-label={`Abrir dia ${fmtDate(item.date)}: ${item.title ?? 'Ocupação'}`}
                >
                  Abrir dia
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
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
  if (q.error) {
    return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  }

  return (
    <Card className="border-border bg-card">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base font-semibold text-foreground">
          {scopeLabel(scope)}
        </CardTitle>
        <ScopeBadge scope={scope} />
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        {q.data && !Array.isArray(q.data.groups) ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
          >
            Resposta do servidor em versão anterior. Recarregue a página.
          </p>
        ) : q.data ? (
          <>
            <p className="text-xs text-muted-foreground">
              {q.data.pending} precisam de decisão · {q.data.treated} decididas
              hoje · {q.data.totalOpen} abertas
            </p>
            <div className="grid gap-2">
              {q.data.items
                .filter((i) => i.pending)
                .map(({ task, need }) => (
                  <div
                    key={task.id}
                    className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border/80 bg-background/50 px-3 py-2.5 sm:flex-nowrap"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-xs font-semibold text-foreground">
                        {task.title}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {need.reason}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 shrink-0 text-xs"
                      onClick={() => open(scope, `/tratamento?id=${task.id}`)}
                      aria-label={`Abrir prontuário de ${task.title}`}
                    >
                      Abrir prontuário
                    </Button>
                  </div>
                ))}
            </div>
          </>
        ) : (
          <Skeleton rows={2} />
        )}
      </CardContent>
    </Card>
  );
}

function GeneralNotices({ scope, open }: { scope: Scope; open: OpenRecord }) {
  const q = useV1Query<NoticeList>(`/api/v1/notices?scope=${scope}`);
  if (q.error) {
    return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  }

  return (
    <Card className="border-border bg-card">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base font-semibold text-foreground">
          {scopeLabel(scope)} · {q.data?.activeCount ?? '…'} avisos ativos
        </CardTitle>
        <ScopeBadge scope={scope} />
      </CardHeader>
      <CardContent className="grid gap-2 pt-0">
        {q.isLoading ? (
          <Skeleton rows={2} />
        ) : (q.data?.items ?? []).length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhum aviso ativo neste âmbito.
          </p>
        ) : (
          q.data?.items.map((n) => (
            <div
              key={n.id}
              className="flex flex-wrap items-start gap-2.5 rounded-lg border border-border/80 bg-background/50 px-3 py-2.5 sm:flex-nowrap"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-foreground">
                  {n.title}
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {n.body}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 shrink-0 text-xs"
                onClick={() => open(scope, n.link)}
              >
                Abrir origem
              </Button>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

function GeneralFocus({ scope, open }: { scope: Scope; open: OpenRecord }) {
  const q = useV1Query<FocusActive>(`/api/v1/focus/active?scope=${scope}`);
  if (q.error) {
    return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  }
  const ex = q.data?.execution;
  const study = scope === 'pessoal' && q.data?.studySession;

  return (
    <Card className="flex h-full flex-col justify-between border-border bg-card">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base font-semibold text-foreground">
          {scopeLabel(scope)}
        </CardTitle>
        <ScopeBadge scope={scope} />
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        <p className="text-xs leading-relaxed text-muted-foreground">
          {ex
            ? `${ex.label || 'Foco em andamento'} · ${ex.current ? (stateLabels[ex.current] ?? ex.current) : 'Encerrado'}`
            : study
              ? 'Sessão de estudo em andamento'
              : q.isLoading
                ? 'Consultando…'
                : 'Sem sessão ativa neste âmbito.'}
        </p>
        {ex || study ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              open(scope, study ? '/foco?modo=estudo' : '/foco')
            }
          >
            Abrir sessão original
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

function GeneralFinance({ scope, open }: { scope: Scope; open: OpenRecord }) {
  const q = useV1Query<FinanceOverview>(
    `/api/v1/finance/overview?scope=${scope}`,
  );
  if (q.error) {
    return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  }

  return (
    <Card className="flex h-full flex-col justify-between border-border bg-card">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base font-semibold text-foreground">
          {scopeLabel(scope)} · {fmtMonth(q.data?.month)}
        </CardTitle>
        <ScopeBadge scope={scope} />
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        {q.isLoading ? (
          <Skeleton rows={2} />
        ) : (q.data?.totals ?? []).length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Sem lançamentos no período.
          </p>
        ) : (
          <div className="grid gap-2.5">
            {q.data?.totals.map((t) => (
              <div
                key={t.currency}
                className="space-y-1.5 rounded-lg border border-border/80 bg-background/50 p-3"
              >
                <div className="font-mono text-xs font-semibold text-foreground">
                  {t.currency} · {scopeLabel(scope)}
                </div>
                <div className="font-mono text-xs tabular-nums text-muted-foreground">
                  Saldo: {moneyLabel(t.balanceCents, t.currency)} · A pagar:{' '}
                  {moneyLabel(t.payableCents, t.currency)} · A receber:{' '}
                  {moneyLabel(t.receivableCents, t.currency)}
                </div>
                <div className="font-mono text-xs tabular-nums text-muted-foreground">
                  Realizado: entradas{' '}
                  {moneyLabel(t.realizedInCents, t.currency)} · saídas{' '}
                  {moneyLabel(t.realizedOutCents, t.currency)}
                </div>
              </div>
            ))}
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 w-full"
          onClick={() => open(scope, '/financeiro')}
        >
          Abrir financeiro {scopeLabel(scope).toLowerCase()}
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </CardContent>
    </Card>
  );
}
