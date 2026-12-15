import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  FolderKanban,
  Gauge,
  Keyboard,
  Link2,
  ListTodo,
  Plus,
  Sparkles,
  Timer,
} from 'lucide-react';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@workspace/imperador-design-system/components/ui/card';
import { Kbd } from '@workspace/imperador-design-system/components/ui/kbd';
import { Skeleton as UiSkeleton } from '@workspace/imperador-design-system/components/ui/skeleton';
import { cn } from '@workspace/imperador-design-system/lib/utils';
import type {
  AtenaConversation,
  AttentionKind,
  CalendarView,
  DayOverview,
  FocusReport,
  PriorityReason,
  StoredSchedulingPolicy,
} from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { useFocus } from '@/lib/use-focus';
import {
  completeCmd,
  isOpen,
  projectProgress,
  projectProgressLabel,
  sortQueue,
  taskWhen,
} from '@/lib/tasks';
import {
  fmtCount,
  fmtDate,
  fmtMinutes,
  fmtSeconds,
  isoDate,
  scopeLabel,
} from '@/lib/v1-api';
import {
  Empty,
  ErrorState,
  PageHead,
  PriorityBadge,
  Skeleton,
  Stat,
  ToneBadge,
  toneBarClasses,
  toneDotClasses,
  tones,
} from '@/components/kit';
import { AdaptivePlanning } from '@/components/adaptive-planning';

const capState: Record<string, string> = {
  unconfigured: 'Não configurada',
  rest: 'Dia de descanso',
  ok: 'Dentro da capacidade',
  overloaded: 'Sobrecarga',
  closed: 'Encerrada',
};

const priorityReasonLabel: Record<PriorityReason, string> = {
  focus: 'Em foco',
  overdue_external: 'Prazo externo vencido',
  due_today_external: 'Prazo externo hoje',
  followup_check: 'Checagem',
  planned_today: 'Planejada hoje',
  needs_replan: 'Replanejar',
  priority: 'Prioridade',
};

const attentionKindLabel: Record<AttentionKind, string> = {
  overdue_external: 'Prazo externo atrasado',
  overdue: 'Prazo atrasado',
  due_today_external: 'Prazo externo hoje',
  needs_replan: 'Data planejada passou',
  past_time: 'Horário já passou',
  unknown_duration: 'Sem estimativa hoje',
};

function fmtClock(minutes: number) {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default function Home() {
  const { scope, state, stateQuery, run, post, session } = useV1();
  const [, navigate] = useLocation();
  const day = useV1Query<DayOverview>(`/api/v1/day/overview?scope=${scope}`);
  const today = day.data?.day ?? isoDate();
  const cal = useV1Query<CalendarView>(
    day.data
      ? `/api/v1/calendar?scope=${scope}&from=${today}&to=${today}`
      : null,
  );
  const report = useV1Query<FocusReport>(`/api/v1/focus/report?scope=${scope}`);
  const policy = useV1Query<StoredSchedulingPolicy>(
    `/api/v1/scheduling-policy?scope=pessoal`,
  );
  const atena = useV1Query<AtenaConversation>(
    `/api/atena/messages?scope=${scope}`,
  );
  const focus = useFocus();
  const [filter, setFilter] = useState<'all' | 'high'>('all');
  const [planningOpen, setPlanningOpen] = useState(false);

  const projectName = (id: string | null) =>
    state?.projects.find((p) => p.id === id)?.name ?? 'Avulsa';

  const openTasks = useMemo(
    () => sortQueue((state?.tasks ?? []).filter(isOpen)),
    [state],
  );

  const nextTask =
    (day.data?.nextAction &&
      state?.tasks.find((t) => t.id === day.data!.nextAction!.taskId)) ||
    openTasks[0] ||
    null;

  const queue = openTasks.filter(
    (t) =>
      t.id !== nextTask?.id &&
      (filter === 'all' || t.priority === 'high' || t.priority === 'urgent'),
  );

  const projects = (state?.projects ?? []).filter((p) => !p.archivedAt);
  const completedToday = (state?.tasks ?? []).filter(
    (t) => t.status === 'completed' && t.updatedAt.slice(0, 10) === today,
  ).length;
  const todayReport = report.data?.days.find((d) => d.date === today);
  const proposals = (atena.data?.messages ?? [])
    .flatMap((m) => m.proposals)
    .filter((p) => p.status === 'pending')
    .slice(0, 2);

  const startFocus = () => {
    if (!nextTask || focus.execution || focus.active?.otherScope) return;
    void run(
      {
        type: 'focus.start',
        scope,
        activity: 'task',
        taskId: nextTask.id,
        label: nextTask.title,
        focusMinutes: 25,
        breakMinutes: 5,
      },
      `Foco iniciado: ${nextTask.title}`,
    );
  };

  const startRef = useRef(startFocus);
  startRef.current = startFocus;

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return;
      if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey) {
        startRef.current();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const name = session.owner.name.split(' ')[0];
  const cap = day.data?.capacity;
  const capPct =
    cap && cap.state !== 'closed' && cap.windowMinutes
      ? Math.min(
          100,
          Math.round(
            (cap.reservedMinutes / Math.max(1, cap.windowMinutes)) * 100,
          ),
        )
      : null;
  const items = [...(cal.data?.items ?? [])].sort((a, b) =>
    (a.time ?? '99').localeCompare(b.time ?? '99'),
  );
  const dayPriorities = day.data?.priorities ?? [];
  const dayAttention = day.data?.attention ?? [];
  const dayBlocked = day.data?.blocked ?? [];
  const dayConflicts = day.data?.conflicts ?? cal.data?.conflicts ?? [];

  const capDetail = cap
    ? cap.state === 'closed'
      ? 'Janela de capacidade encerrada'
      : cap.state === 'unconfigured'
      ? 'Política não confirmada'
      : cap.state === 'overloaded'
        ? `${fmtMinutes(cap.overloadMinutes)} de sobrecarga`
        : cap.remainingMinutes != null
          ? `${fmtMinutes(cap.remainingMinutes)} livres${!cap.estimateCertain ? ' · itens sem estimativa' : ''}`
          : capState[cap.state]
    : 'Calculando...';

  if (stateQuery.isError) {
    return (
      <ErrorState
        error={stateQuery.error}
        onRetry={() => void stateQuery.refetch()}
      />
    );
  }

  const todayLabel = fmtDate(day.data?.day ?? isoDate(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const signalsSummary = [
    dayConflicts.length ? fmtCount(dayConflicts.length, 'conflito', 'conflitos') : '',
    dayAttention.length ? fmtCount(dayAttention.length, 'atraso', 'atrasos') : '',
    dayBlocked.length ? fmtCount(dayBlocked.length, 'tarefa bloqueada', 'tarefas bloqueadas') : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-6">
      <PageHead
        kicker={`${todayLabel} · ${scopeLabel(scope)}`}
        title={`${greet}, ${name}.`}
        titleTestId="text-greeting"
        sub={
          day.data
            ? `${fmtCount(day.data.pendingTotal, 'pendência relevante', 'pendências relevantes')} · ${capState[day.data.capacity.state]}`
            : 'Lendo o seu dia...'
        }
      >
        <Button variant="outline" size="sm" className="h-9" asChild>
          <Link href="/atividade?tab=review">
            <Sparkles className="h-3.5 w-3.5" />
            Revisão e metas
          </Link>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9"
          disabled={!day.data}
          onClick={() => setPlanningOpen(true)}
          data-testid="button-open-planning"
        >
          <CalendarDays className="h-3.5 w-3.5" />
          Planejar dia e semana
        </Button>
        <Button
          type="button"
          size="sm"
          className="h-9"
          onClick={() => navigate('/tarefas?nova=1')}
          data-testid="button-new-task-home"
        >
          <Plus className="h-4 w-4" />
          Nova tarefa
        </Button>
      </PageHead>

      {/* Symmetrical KPI Overview */}
      <section
        aria-label="Indicadores do dia"
        className="grid grid-cols-2 gap-4 xl:grid-cols-4"
      >
        <Stat
          tone="mint"
          icon={<FolderKanban className="h-4 w-4" />}
          label="Projetos em curso"
          value={stateQuery.isLoading ? '··' : projects.length}
          detail={fmtCount(
            (state?.milestones ?? []).filter((m) => m.status === 'pending').length,
            'marco pendente',
            'marcos pendentes',
          )}
          testid="stat-projects"
        />
        <Stat
          tone="sky"
          icon={<ListTodo className="h-4 w-4" />}
          label="Fila de tarefas"
          value={stateQuery.isLoading ? '··' : openTasks.length}
          detail={`${fmtCount(dayBlocked.length, 'tarefa bloqueada', 'tarefas bloqueadas')} · ${fmtCount(
            openTasks.filter((t) => t.priority === 'high' || t.priority === 'urgent').length,
            'tarefa de alta prioridade',
            'tarefas de alta prioridade',
          )}`}
          testid="stat-queue"
        />
        <Stat
          tone="gold"
          icon={<Gauge className="h-4 w-4" />}
          label="Capacidade"
          value={
            cap?.state === 'closed'
              ? 'Encerrada'
              : capPct == null
                ? '—'
                : `${capPct}%`
          }
          detail={capDetail}
          testid="stat-capacity"
        />
        <Stat
          tone="violet"
          icon={<Timer className="h-4 w-4" />}
          label="Foco registrado"
          value={
            report.data ? fmtSeconds(report.data.totals.focusSeconds) : '··'
          }
          detail="Últimos 7 dias"
          testid="stat-focus"
        />
      </section>

      {/* Main Tactical Board + Contextual Inspector */}
      <section
        className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
        data-testid="home-main-layout"
      >
        {/* Center Column */}
        <div className="min-w-0 space-y-6">
          {/* Next Action Spotlight */}
          {stateQuery.isLoading ? (
            <UiSkeleton className="h-44 w-full rounded-xl" />
          ) : nextTask ? (
            <Card
              className="overflow-hidden border-border border-t-2 border-t-primary bg-card"
              data-testid="card-next-action"
            >
              <CardContent className="p-5 md:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-label font-medium uppercase tracking-kicker">
                  <span className="inline-flex items-center gap-2 text-primary">
                    <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                    Próxima ação
                  </span>
                  <span className="text-muted-foreground">
                    {taskWhen(nextTask)} · {fmtMinutes(nextTask.estimateMinutes)}
                  </span>
                </div>

                <h2
                  className="mt-3 text-xl font-semibold leading-snug tracking-tight text-foreground md:text-2xl"
                  data-testid="text-next-title"
                >
                  {nextTask.title}
                </h2>

                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground/85">
                    {projectName(nextTask.projectId)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <PriorityBadge priority={nextTask.priority} />
                  {nextTask.dueDate ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-label">
                        Prazo{' '}
                        {nextTask.dueDate
                          .split('-')
                          .reverse()
                          .slice(0, 2)
                          .join('/')}
                      </span>
                    </>
                  ) : null}
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <Button
                    type="button"
                    size="sm"
                    className="h-9"
                    onClick={startFocus}
                    disabled={!!focus.execution || !!focus.active?.otherScope}
                    data-testid="button-start-focus"
                  >
                    <Timer className="h-4 w-4" />
                    {focus.execution ? 'Foco em andamento' : 'Iniciar foco'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9"
                    onClick={() =>
                      void run(completeCmd(scope, nextTask), 'Tarefa concluída.')
                    }
                    data-testid="button-complete-next"
                  >
                    <Check className="h-4 w-4" />
                    Concluir
                  </Button>
                  <span className="ml-auto hidden items-center gap-1.5 text-xs text-muted-foreground sm:inline-flex">
                    <Keyboard className="h-3.5 w-3.5" />
                    Atalho <Kbd>F</Kbd>
                  </span>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Empty
              icon={<CheckCircle2 className="h-4 w-4 text-chart-2" />}
              title="Nenhuma ação pendente"
              action={
                <Button variant="outline" size="sm" asChild>
                  <Link href="/tarefas?nova=1">Capturar tarefa</Link>
                </Button>
              }
            >
              A fila está limpa neste âmbito. Capture o próximo passo quando ele
              surgir.
            </Empty>
          )}

          {/* Computed Daily Priorities */}
          {dayPriorities.length > 0 ? (
            <Card className="border-border bg-card" data-testid="card-day-priorities">
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <CardTitle className="text-sm font-semibold text-foreground">
                  Prioridades calculadas do dia
                </CardTitle>
                <span className="font-mono text-label uppercase tracking-overline text-muted-foreground">
                  Top {dayPriorities.length} de{' '}
                  {day.data?.pendingTotal ?? dayPriorities.length}
                </span>
              </CardHeader>
              <CardContent className="grid gap-2 pt-0">
                {dayPriorities.map((p) => {
                  const dotTone =
                    p.reason === 'overdue_external'
                      ? 'rose'
                      : p.reason === 'focus'
                        ? 'mint'
                        : 'gold';
                  return (
                    <Link
                      key={p.taskId}
                      href={`/tarefas?id=${p.taskId}`}
                      data-testid={`row-priority-${p.taskId}`}
                      className="group flex items-start gap-3 rounded-lg border border-border/80 bg-background/50 px-3.5 py-2.5 transition-colors hover:border-border hover:bg-accent/50"
                    >
                      <span
                        className={cn(
                          'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                          toneDotClasses[dotTone],
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-control font-medium text-foreground group-hover:text-foreground">
                          {p.title}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {priorityReasonLabel[p.reason]}
                          {p.minutes != null
                            ? ` · ${fmtMinutes(p.minutes)}`
                            : ' · sem estimativa'}
                          {p.fits === true
                            ? ' · cabe hoje'
                            : p.fits === false
                              ? ' · não cabe hoje'
                              : ''}
                        </div>
                      </div>
                      <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}

          {/* Collapsible Operational Signals */}
          {dayAttention.length > 0 ||
          dayBlocked.length > 0 ||
          dayConflicts.length > 0 ? (
            <Card
              className="border-border bg-card"
              data-testid="card-operational-signals"
            >
              <details className="group" open={dayConflicts.length > 0}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-sm font-semibold text-foreground select-none [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-chart-3" />
                    Atenção do dia
                  </span>
                  <span className="flex items-center gap-2 font-mono text-label uppercase tracking-overline text-muted-foreground">
                    <span>{signalsSummary}</span>
                    <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                  </span>
                </summary>

                <div className="space-y-4 border-t border-border px-5 py-4">
                  {dayConflicts.length > 0 ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold text-foreground">
                          <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
                          Conflitos de horário hoje
                        </h3>
                        <ToneBadge tone="rose">{dayConflicts.length}</ToneBadge>
                      </div>
                      <div className="grid gap-1.5">
                        {dayConflicts.slice(0, 5).map((c, idx) => (
                          <div
                            key={`${c.a}-${c.b}-${idx}`}
                            className="flex items-start gap-2.5 rounded-lg border border-border/80 bg-background/50 px-3 py-2"
                          >
                            <span
                              className={cn(
                                'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                                c.kind === 'fixed_conflict'
                                  ? 'bg-destructive'
                                  : 'bg-chart-3',
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-foreground">
                                {fmtClock(c.start)}–{fmtClock(c.end)} ·{' '}
                                {c.kind === 'fixed_conflict'
                                  ? 'Conflito fixo'
                                  : 'Sobreposição flexível'}
                              </div>
                              <div className="mt-0.5 text-xs text-muted-foreground">
                                {c.foreign
                                  ? 'Sobrepõe tempo ocupado do outro âmbito'
                                  : 'Sobreposição de compromissos neste âmbito'}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {dayAttention.length > 0 ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold text-foreground">
                          <AlertTriangle className="h-3.5 w-3.5 text-chart-3" />
                          Atrasos e pontos de atenção
                        </h3>
                        <ToneBadge tone="gold">{dayAttention.length}</ToneBadge>
                      </div>
                      <div className="grid gap-1.5">
                        {dayAttention.slice(0, 6).map((a, idx) => (
                          <Link
                            key={`${a.taskId}-${a.kind}-${idx}`}
                            href={`/tarefas?id=${a.taskId}`}
                            className="flex items-start gap-2.5 rounded-lg border border-border/80 bg-background/50 px-3 py-2 transition-colors hover:border-border hover:bg-accent/50"
                          >
                            <span
                              className={cn(
                                'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                                a.kind === 'overdue_external' ||
                                  a.kind === 'overdue'
                                  ? 'bg-destructive'
                                  : 'bg-chart-3',
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="line-clamp-2 text-xs font-semibold text-foreground">
                                {a.title}
                              </div>
                              <div className="mt-0.5 text-xs text-muted-foreground">
                                {attentionKindLabel[a.kind]}
                              </div>
                            </div>
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {dayBlocked.length > 0 ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold text-foreground">
                          <Link2 className="h-3.5 w-3.5 text-primary" />
                          Bloqueadas por dependência
                        </h3>
                        <ToneBadge tone="violet">{dayBlocked.length}</ToneBadge>
                      </div>
                      <div className="grid gap-1.5">
                        {dayBlocked.slice(0, 5).map((b) => (
                          <Link
                            key={b.taskId}
                            href={`/tarefas?id=${b.taskId}`}
                            className="flex items-start gap-2.5 rounded-lg border border-border/80 bg-background/50 px-3 py-2 transition-colors hover:border-border hover:bg-accent/50"
                          >
                            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                            <div className="min-w-0 flex-1">
                              <div className="line-clamp-2 text-xs font-semibold text-foreground">
                                {b.title}
                              </div>
                              <div className="mt-0.5 text-xs text-muted-foreground">
                                Aguarda: {b.blockedByTitles.join(', ')}
                              </div>
                            </div>
                          </Link>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </details>
            </Card>
          ) : null}

          {/* Priority Queue */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <h2 className="text-sm font-semibold text-foreground">
                  Fila de prioridades
                </h2>
                <span className="font-mono text-label uppercase tracking-overline text-muted-foreground">
                  {queue.length} abertas
                </span>
              </div>
              <div
                className="inline-flex items-center rounded-lg border border-border bg-muted/60 p-0.5"
                role="group"
                aria-label="Filtrar fila"
              >
                <button
                  type="button"
                  data-active={filter === 'all'}
                  onClick={() => setFilter('all')}
                  data-testid="filter-all"
                  className={cn(
                    'h-7 rounded-md px-2.5 text-xs font-medium transition-colors',
                    filter === 'all'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Todas
                </button>
                <button
                  type="button"
                  data-active={filter === 'high'}
                  onClick={() => setFilter('high')}
                  data-testid="filter-high"
                  className={cn(
                    'h-7 rounded-md px-2.5 text-xs font-medium transition-colors',
                    filter === 'high'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Alta prioridade
                </button>
              </div>
            </div>

            {stateQuery.isLoading ? (
              <Skeleton rows={4} />
            ) : queue.length === 0 ? (
              <Empty
                icon={<CheckCircle2 className="h-4 w-4 text-chart-2" />}
                title="Fila limpa"
              >
                Nada {filter === 'high' ? 'de alta prioridade ' : ''}aguardando.
              </Empty>
            ) : (
              <div className="grid gap-2">
                {queue.slice(0, 8).map((t) => (
                  <div
                    key={t.id}
                    data-testid={`row-task-${t.id}`}
                    className="group flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3 transition-colors hover:border-border/80 hover:bg-accent/40 sm:flex-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        void run(completeCmd(scope, t), 'Tarefa concluída.')
                      }
                      aria-label={`Concluir ${t.title}`}
                      data-testid={`button-complete-${t.id}`}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border bg-background text-transparent transition-colors hover:border-chart-2 hover:bg-chart-2/15 hover:text-chart-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Check className="h-3 w-3" />
                    </button>

                    <span className="w-14 shrink-0 font-mono text-label tabular-nums text-muted-foreground">
                      {taskWhen(t)}
                    </span>

                    <Link
                      href={`/tarefas?id=${t.id}`}
                      className="min-w-0 flex-1"
                    >
                      <div className="line-clamp-2 text-control font-medium leading-snug text-foreground">
                        {t.title}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {projectName(t.projectId)}
                      </div>
                    </Link>

                    <div className="ml-auto flex shrink-0 items-center gap-2.5">
                      <PriorityBadge priority={t.priority} />
                      <span className="min-w-[44px] text-right font-mono text-label tabular-nums text-muted-foreground">
                        {fmtMinutes(t.estimateMinutes)}
                      </span>
                    </div>
                  </div>
                ))}

                {queue.length > 8 ? (
                  <div className="pt-1">
                    <Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground" asChild>
                      <Link href="/tarefas">
                        Ver todas as {queue.length}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </section>

          {/* Active Projects Grid */}
          <section className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2.5">
                <h2 className="text-sm font-semibold text-foreground">
                  Projetos em movimento
                </h2>
                <span className="font-mono text-label uppercase tracking-overline text-muted-foreground">
                  {projects.length} ativos
                </span>
              </div>
              <Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground" asChild>
                <Link href="/projetos" data-testid="link-all-projects">
                  Ver todos
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>

            {stateQuery.isLoading ? (
              <Skeleton rows={1} h={96} />
            ) : projects.length === 0 ? (
              <Empty
                title="Nenhum projeto ativo"
                action={
                  <Button variant="outline" size="sm" asChild>
                    <Link href="/projetos?novo=1">Criar projeto</Link>
                  </Button>
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {projects.slice(0, 6).map((p, i) => {
                  const pr = projectProgress(state, p);
                  const tone = tones[i % tones.length];
                  return (
                    <Link
                      key={p.id}
                      href={`/projetos?id=${p.id}`}
                      data-testid={`card-project-${p.id}`}
                      className="group flex h-full flex-col justify-between rounded-xl border border-border bg-card p-4 transition-colors hover:border-border/80 hover:bg-accent/40"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            'h-2 w-2 shrink-0 rounded-full',
                            toneDotClasses[tone],
                          )}
                        />
                        <span className="truncate text-control font-semibold text-foreground">
                          {p.name}
                        </span>
                      </div>

                      <div className="mt-4">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-mono text-lg font-semibold tabular-nums text-foreground">
                            {projectProgressLabel(pr)}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            {pr.done} de {fmtCount(pr.tasks, 'tarefa', 'tarefas')}
                          </span>
                        </div>
                        {pr.tasks > 0 && (
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn(
                                'h-full rounded-full transition-all',
                                toneBarClasses[tone],
                              )}
                              style={{ width: `${pr.pct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Contextual Tactical Inspector */}
        <aside
          aria-label="Inspetor tático do dia"
          className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:sticky lg:top-[76px] lg:grid-cols-1"
        >
          {/* Atena Card */}
          <Card
            className="border-border bg-card md:col-span-2 lg:col-span-1"
            data-testid="card-atena"
          >
            <CardContent className="p-4 md:p-5">
              <div className="mb-3.5 flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold leading-tight text-foreground">
                    Atena
                  </div>
                  <div className="mt-0.5 font-mono text-label uppercase tracking-overline text-muted-foreground">
                    Confirmação humana
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 font-mono text-label uppercase tracking-overline text-chart-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-chart-2" />
                  Ativa
                </span>
              </div>

              {policy.data && !policy.data.policy ? (
                <div className="space-y-3 rounded-lg border border-primary/25 bg-primary/5 p-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <Gauge className="h-3.5 w-3.5 text-primary" />
                    Confirmar janela de capacidade
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Sem política confirmada, a capacidade não é calculada.
                    Referência: {policy.data.reference.planningStart}–
                    {policy.data.reference.planningEnd}, reserva de trabalho de{' '}
                    {fmtMinutes(policy.data.reference.workMinutes)}.
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 flex-1 text-xs"
                      onClick={() =>
                        void run(
                          {
                            type: 'schedulingPolicy.save',
                            scope: 'pessoal',
                            expectedVersion: policy.data!.version,
                            policy: policy.data!.reference,
                          },
                          'Política de programação confirmada.',
                        )
                      }
                      data-testid="button-confirm-policy"
                    >
                      Confirmar
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 flex-1 text-xs"
                      asChild
                    >
                      <Link href="/configuracoes">Ajustar</Link>
                    </Button>
                  </div>
                </div>
              ) : proposals.length > 0 ? (
                <div className="space-y-2.5">
                  {proposals.map((p) => (
                    <div
                      key={p.id}
                      className="space-y-2.5 rounded-lg border border-border bg-muted/40 p-3.5"
                    >
                      <div className="flex items-start gap-2 text-xs font-semibold text-foreground">
                        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                        <span>{p.summary}</span>
                      </div>
                      <div className="divide-y divide-border/70">
                        {p.details.slice(0, 3).map((d) => (
                          <div
                            key={d.label}
                            className="flex justify-between gap-2 py-1.5 text-xs"
                          >
                            <span className="text-muted-foreground">
                              {d.label}
                            </span>
                            <strong className="text-right font-medium text-foreground">
                              {d.value}
                            </strong>
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          className="h-8 flex-1 text-xs"
                          onClick={() =>
                            void post(
                              `/api/atena/proposals/${p.id}/accept?scope=${scope}`,
                              undefined,
                              'Proposta aceita e registrada.',
                            )
                          }
                          data-testid={`button-accept-${p.id}`}
                        >
                          Aceitar
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 flex-1 text-xs"
                          onClick={() =>
                            void post(
                              `/api/atena/proposals/${p.id}/dismiss?scope=${scope}`,
                              undefined,
                              'Proposta descartada.',
                            )
                          }
                          data-testid={`button-dismiss-${p.id}`}
                        >
                          Descartar
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 text-chart-2" />
                    Nada aguardando confirmação
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {day.data?.attention.length
                      ? `${fmtCount(day.data.attention.length, 'ponto de atenção', 'pontos de atenção')} no dia. Peça à Atena um plano.`
                      : 'Pergunte sobre o dia, prazos ou próximos passos.'}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 w-full text-xs"
                    asChild
                  >
                    <Link href="/atena" data-testid="link-open-atena">
                      Conversar com a Atena
                    </Link>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Today on Radar */}
          <Card className="border-border bg-card">
            <CardContent className="p-4 md:p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <CalendarDays className="h-4 w-4 text-chart-4" />
                  Hoje no radar
                </h3>
                <span className="font-mono text-label uppercase tracking-overline text-muted-foreground">
                  {fmtCount(items.length, 'item', 'itens')}
                </span>
              </div>

              {cal.isLoading ? (
                <div className="mt-3">
                  <Skeleton rows={3} h={34} />
                </div>
              ) : cal.isError ? (
                <div className="mt-3">
                  <ErrorState
                    error={cal.error}
                    onRetry={() => void cal.refetch()}
                  />
                </div>
              ) : items.length === 0 ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  Nada marcado para hoje.
                </p>
              ) : (
                <div className="relative mt-4 space-y-3 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-border">
                  {items.slice(0, 6).map((it) => {
                    const tone =
                      it.kind === 'event'
                        ? 'sky'
                        : it.kind === 'deadline'
                          ? 'gold'
                          : it.kind === 'focus'
                            ? 'mint'
                            : 'violet';
                    return (
                      <div
                        key={it.occurrenceKey}
                        className="relative grid grid-cols-[54px_minmax(0,1fr)] items-start gap-2 pl-4"
                      >
                        <span
                          className={cn(
                            'absolute left-0.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-card',
                            toneDotClasses[tone],
                          )}
                        />
                        <span className="font-mono text-label tabular-nums text-muted-foreground">
                          {it.time?.slice(0, 5) ?? 'dia'}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-foreground">
                            {it.title ?? 'Ocupação'}
                          </div>
                          <div className="mt-0.5 text-label text-muted-foreground">
                            {it.minutes ? fmtMinutes(it.minutes) : 'Sem duração'}
                            {it.done ? ' · feito' : ''}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <Button
                variant="outline"
                size="sm"
                className="mt-4 h-8 w-full text-xs"
                asChild
              >
                <Link href="/calendario" data-testid="link-calendar">
                  Abrir calendário
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </CardContent>
          </Card>

          {/* Daily Pulse */}
          <Card className="border-border bg-card">
            <CardContent className="p-4 md:p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Clock3 className="h-4 w-4 text-chart-3" />
                Pulso do dia
              </h3>

              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-border bg-background/50 p-3">
                  <div className="flex items-center gap-1.5 font-mono text-label uppercase tracking-compact text-muted-foreground">
                    <Timer className="h-3 w-3" />
                    Foco hoje
                  </div>
                  <div
                    className="mt-1.5 font-mono text-base font-semibold tabular-nums text-foreground"
                    data-testid="text-pulse-focus"
                  >
                    {todayReport ? fmtSeconds(todayReport.focusSeconds) : '0 min'}
                  </div>
                  <div className="mt-0.5 truncate text-label text-muted-foreground">
                    {fmtCount(todayReport?.executions ?? 0, 'execução', 'execuções')}
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-background/50 p-3">
                  <div className="flex items-center gap-1.5 font-mono text-label uppercase tracking-compact text-muted-foreground">
                    <CheckCircle2 className="h-3 w-3" />
                    Concluídas
                  </div>
                  <div
                    className="mt-1.5 font-mono text-base font-semibold tabular-nums text-foreground"
                    data-testid="text-pulse-done"
                  >
                    {completedToday}
                  </div>
                  <div className="mt-0.5 truncate text-label text-muted-foreground">
                    tarefas hoje
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-background/50 p-3">
                  <div className="flex items-center gap-1.5 font-mono text-label uppercase tracking-compact text-muted-foreground">
                    <Gauge className="h-3 w-3" />
                    Reservado
                  </div>
                  <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-foreground">
                    {cap ? fmtMinutes(cap.reservedMinutes) : '—'}
                  </div>
                  <div className="mt-0.5 truncate text-label text-muted-foreground">
                    {cap?.state === 'unconfigured'
                      ? 'sem política'
                      : cap?.overloadMinutes
                        ? `${fmtMinutes(cap.overloadMinutes)} além`
                        : cap?.foreignBusyMinutes
                          ? `${fmtMinutes(cap.foreignBusyMinutes)} outro âmbito`
                          : 'cabe no dia'}
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-background/50 p-3">
                  <div className="flex items-center gap-1.5 font-mono text-label uppercase tracking-compact text-muted-foreground">
                    <ListTodo className="h-3 w-3" />
                    Atenção
                  </div>
                  <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-foreground">
                    {dayAttention.length + dayConflicts.length}
                  </div>
                  <div className="mt-0.5 truncate text-label text-muted-foreground">
                    {fmtCount(dayBlocked.length, 'tarefa bloqueada', 'tarefas bloqueadas')} ·{' '}
                    {fmtCount(dayConflicts.length, 'conflito', 'conflitos')}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2 font-mono text-label text-muted-foreground">
                <span className="h-1.5 w-1.5 rounded-full bg-chart-2" />
                Sincronizado
              </div>
            </CardContent>
          </Card>
        </aside>
      </section>

      {planningOpen && day.data ? (
        <AdaptivePlanning
          key={scope}
          today={day.data.day}
          configured={day.data.policyConfigured}
          onClose={() => setPlanningOpen(false)}
        />
      ) : null}
    </div>
  );
}
