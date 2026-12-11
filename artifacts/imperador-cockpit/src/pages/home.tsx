import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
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
import type { AtenaConversation, AttentionKind, CalendarView, DayOverview, FocusReport, PriorityReason, StoredSchedulingPolicy } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { useFocus } from '@/lib/use-focus';
import { completeCmd, isOpen, projectProgress, sortQueue, taskWhen } from '@/lib/tasks';
import { fmtMinutes, fmtSeconds, isoDate, scopeLabel } from '@/lib/v1-api';
import { Empty, ErrorState, Skeleton, Stat, priorityLabel, tones } from '@/components/kit';
import { AdaptivePlanning } from '@/components/adaptive-planning';

const capState: Record<string, string> = {
  unconfigured: 'Não configurada',
  rest: 'Dia de descanso',
  ok: 'Dentro da capacidade',
  overloaded: 'Sobrecarga',
  closed: 'Janela encerrada',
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
  const cal = useV1Query<CalendarView>(day.data ? `/api/v1/calendar?scope=${scope}&from=${today}&to=${today}` : null);
  const report = useV1Query<FocusReport>(`/api/v1/focus/report?scope=${scope}`);
  const policy = useV1Query<StoredSchedulingPolicy>(`/api/v1/scheduling-policy?scope=pessoal`);
  const atena = useV1Query<AtenaConversation>(`/api/atena/messages?scope=${scope}`);
  const focus = useFocus();
  const [filter, setFilter] = useState<'all' | 'high'>('all');
  const [planningOpen, setPlanningOpen] = useState(false);

  const projectName = (id: string | null) => state?.projects.find((p) => p.id === id)?.name ?? 'Avulsa';
  const openTasks = useMemo(() => sortQueue((state?.tasks ?? []).filter(isOpen)), [state]);
  const nextTask =
    (day.data?.nextAction && state?.tasks.find((t) => t.id === day.data!.nextAction!.taskId)) || openTasks[0] || null;
  // A próxima ação já está em destaque; a fila lista apenas as demais (os dados continuam em Tarefas).
  const queue = openTasks.filter((t) => t.id !== nextTask?.id && (filter === 'all' || t.priority === 'high' || t.priority === 'urgent'));
  const projects = (state?.projects ?? []).filter((p) => !p.archivedAt);
  const completedToday = (state?.tasks ?? []).filter((t) => t.status === 'completed' && t.updatedAt.slice(0, 10) === today).length;
  const todayReport = report.data?.days.find((d) => d.date === today);
  const proposals = (atena.data?.messages ?? []).flatMap((m) => m.proposals).filter((p) => p.status === 'pending').slice(0, 2);

  const startFocus = () => {
    if (!nextTask || focus.execution || focus.active?.otherScope) return;
    void run(
      { type: 'focus.start', scope, activity: 'task', taskId: nextTask.id, label: nextTask.title, focusMinutes: 25, breakMinutes: 5 },
      `Foco iniciado: ${nextTask.title}`,
    );
  };
  const startRef = useRef(startFocus);
  startRef.current = startFocus;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return;
      if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey) startRef.current();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const name = session.owner.name.split(' ')[0];
  const cap = day.data?.capacity;
  const capPct = cap && cap.windowMinutes ? Math.min(100, Math.round((cap.reservedMinutes / Math.max(1, cap.windowMinutes)) * 100)) : null;
  const items = [...(cal.data?.items ?? [])].sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));
  const dayPriorities = day.data?.priorities ?? [];
  const dayAttention = day.data?.attention ?? [];
  const dayBlocked = day.data?.blocked ?? [];
  const dayConflicts = day.data?.conflicts ?? cal.data?.conflicts ?? [];
  const capDetail = cap
    ? cap.state === 'unconfigured'
      ? 'Política não confirmada'
      : cap.state === 'overloaded'
        ? `${fmtMinutes(cap.overloadMinutes)} de sobrecarga`
        : cap.remainingMinutes != null
          ? `${fmtMinutes(cap.remainingMinutes)} livres${!cap.estimateCertain ? ' · há itens sem estimativa' : ''}`
          : capState[cap.state]
    : '...';

  if (stateQuery.isError) return <ErrorState error={stateQuery.error} onRetry={() => stateQuery.refetch()} />;

  return (
    <>
      <div className="c-pagehead c-home-head">
        <div>
          <div className="c-date"><span className="c-live-dot" />{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })} · {scopeLabel(scope)}</div>
          <h1 tabIndex={-1} data-testid="text-greeting">{greet}, {name}.</h1>
          <p>{day.data ? `${day.data.pendingTotal} pendências relevantes · ${capState[day.data.capacity.state]}` : 'Lendo o seu dia...'}</p>
        </div>
        <div className="c-pagehead-actions">
          <Link className="c-secondary" href="/atividade?tab=review"><Sparkles size={14} /> Revisão e metas</Link>
          <button className="c-secondary" disabled={!day.data} onClick={() => setPlanningOpen(true)} data-testid="button-open-planning"><CalendarDays size={14} /> Planejar dia e semana</button>
          <button className="c-primary" onClick={() => navigate('/tarefas?nova=1')} data-testid="button-new-task-home"><Plus size={14} /> Nova tarefa</button>
        </div>
      </div>

      <section className="c-overview c-home-overview">
        <Stat tone="mint" icon={<FolderKanban size={13} />} label="Projetos em curso" value={stateQuery.isLoading ? '··' : projects.length} detail={`${(state?.milestones ?? []).filter((m) => m.status === 'pending').length} marcos pendentes`} testid="stat-projects" />
        <Stat tone="sky" icon={<ListTodo size={13} />} label="Fila de tarefas" value={stateQuery.isLoading ? '··' : openTasks.length} detail={`${dayBlocked.length} bloqueadas · ${openTasks.filter((t) => t.priority === 'high' || t.priority === 'urgent').length} alta prioridade`} testid="stat-queue" />
        <Stat tone="gold" icon={<Gauge size={13} />} label="Capacidade" value={capPct == null ? '—' : `${capPct}%`} detail={capDetail} testid="stat-capacity" />
        <Stat tone="violet" icon={<Timer size={13} />} label="Foco registrado" value={report.data ? fmtSeconds(report.data.totals.focusSeconds) : '··'} detail="Últimos 7 dias" testid="stat-focus" />
      </section>

      <section className="c-board c-home-board">
        <div className="c-center c-home-center">
          {stateQuery.isLoading ? (
            <div className="c-skel" style={{ height: 150, marginBottom: 18 }} />
          ) : nextTask ? (
            <article className="c-card c-next c-home-next" data-testid="card-next-action">
              <div className="c-next-top"><span className="c-live-dot" /><span>PRÓXIMA AÇÃO</span><span className="c-right">{taskWhen(nextTask)} · {fmtMinutes(nextTask.estimateMinutes)}</span></div>
              <h2 data-testid="text-next-title">{nextTask.title}</h2>
              <div className="c-next-meta">
                <span>{projectName(nextTask.projectId)}</span><span className="c-meta-dot">•</span>
                <span className="c-tag" data-priority={nextTask.priority}>{priorityLabel[nextTask.priority]}</span>
                {nextTask.dueDate && <><span className="c-meta-dot">•</span><span>Prazo {nextTask.dueDate.split('-').reverse().slice(0, 2).join('/')}</span></>}
              </div>
              <div className="c-next-bottom">
                <button className="c-primary" onClick={startFocus} disabled={!!focus.execution || !!focus.active?.otherScope} data-testid="button-start-focus">
                  <Timer size={14} /> {focus.execution ? 'Foco em andamento' : 'Iniciar foco'}
                </button>
                <button className="c-secondary" onClick={() => void run(completeCmd(scope, nextTask), 'Tarefa concluída.')} data-testid="button-complete-next"><Check size={14} /> Concluir</button>
                <span className="c-shortcut"><Keyboard size={12} /> Atalho <kbd className="c-kbd">F</kbd></span>
              </div>
            </article>
          ) : (
            <div style={{ marginBottom: 18 }}>
              <Empty icon={<CheckCircle2 size={18} />} title="Nenhuma ação pendente" action={<Link href="/tarefas?nova=1" className="c-secondary">Capturar tarefa</Link>}>
                A fila está limpa neste âmbito. Capture o próximo passo quando ele surgir.
              </Empty>
            </div>
          )}

          {dayPriorities.length > 0 && (
            <section className="c-card c-pad c-home-priorities" style={{ marginBottom: 18 }} data-testid="card-day-priorities">
              <div className="c-panel-title" style={{ marginBottom: 10 }}>
                <div className="c-panel-heading"><h3>Prioridades calculadas do dia</h3></div>
                <span className="c-panel-sub">Top {dayPriorities.length} de {day.data?.pendingTotal ?? dayPriorities.length}</span>
              </div>
              <div className="c-list">
                {dayPriorities.map((p) => (
                  <Link key={p.taskId} href={`/tarefas?id=${p.taskId}`} className="c-item" data-testid={`row-priority-${p.taskId}`}>
                    <span className="c-tone-dot" data-tone={p.reason === 'overdue_external' ? 'rose' : p.reason === 'focus' ? 'mint' : 'gold'} />
                    <div className="c-item-main">
                      <div className="c-item-title">{p.title}</div>
                      <div className="c-item-sub">
                        {priorityReasonLabel[p.reason]}
                        {p.minutes != null ? ` · ${fmtMinutes(p.minutes)}` : ' · sem estimativa'}
                        {p.fits === true ? ' · cabe hoje' : p.fits === false ? ' · não cabe hoje' : ''}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {(dayAttention.length > 0 || dayBlocked.length > 0 || dayConflicts.length > 0) && (
            <details className="c-card c-pad c-home-signals c-more-card" style={{ marginBottom: 18, display: 'grid', gap: 14 }} open={dayConflicts.length > 0} data-testid="card-operational-signals">
              <summary>
                <AlertTriangle size={13} color="var(--gold)" /> Atenção do dia
                <span className="c-panel-sub">
                  {[dayConflicts.length ? `${dayConflicts.length} conflito(s)` : '', dayAttention.length ? `${dayAttention.length} atraso(s)/ponto(s)` : '', dayBlocked.length ? `${dayBlocked.length} bloqueada(s)` : ''].filter(Boolean).join(' · ')}
                </span>
              </summary>
              {dayConflicts.length > 0 && (
                <div>
                  <div className="c-panel-title" style={{ marginBottom: 8 }}>
                    <div className="c-panel-heading"><AlertTriangle size={14} color="var(--rose)" /><h3>Conflitos de horário hoje</h3></div>
                    <span className="c-tag" data-tone="rose">{dayConflicts.length}</span>
                  </div>
                  <div className="c-list">
                    {dayConflicts.slice(0, 5).map((c, idx) => (
                      <div className="c-item" key={`${c.a}-${c.b}-${idx}`}>
                        <span className="c-tone-dot" data-tone={c.kind === 'fixed_conflict' ? 'rose' : 'gold'} />
                        <div className="c-item-main">
                          <div className="c-item-title">{fmtClock(c.start)}–{fmtClock(c.end)} · {c.kind === 'fixed_conflict' ? 'Conflito fixo' : 'Sobreposição flexível'}</div>
                          <div className="c-item-sub">{c.foreign ? 'Sobrepõe tempo ocupado do outro âmbito' : 'Sobreposição de compromissos neste âmbito'}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {dayAttention.length > 0 && (
                <div>
                  <div className="c-panel-title" style={{ marginBottom: 8 }}>
                    <div className="c-panel-heading"><AlertTriangle size={14} color="var(--gold)" /><h3>Atrasos e pontos de atenção</h3></div>
                    <span className="c-tag" data-tone="gold">{dayAttention.length}</span>
                  </div>
                  <div className="c-list">
                    {dayAttention.slice(0, 6).map((a, idx) => (
                      <Link key={`${a.taskId}-${a.kind}-${idx}`} href={`/tarefas?id=${a.taskId}`} className="c-item">
                        <span className="c-tone-dot" data-tone={a.kind === 'overdue_external' || a.kind === 'overdue' ? 'rose' : 'gold'} />
                        <div className="c-item-main">
                          <div className="c-item-title">{a.title}</div>
                          <div className="c-item-sub">{attentionKindLabel[a.kind]}</div>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {dayBlocked.length > 0 && (
                <div>
                  <div className="c-panel-title" style={{ marginBottom: 8 }}>
                    <div className="c-panel-heading"><Link2 size={14} color="var(--violet)" /><h3>Bloqueadas por dependência</h3></div>
                    <span className="c-tag" data-tone="violet">{dayBlocked.length}</span>
                  </div>
                  <div className="c-list">
                    {dayBlocked.slice(0, 5).map((b) => (
                      <Link key={b.taskId} href={`/tarefas?id=${b.taskId}`} className="c-item">
                        <span className="c-tone-dot" data-tone="violet" />
                        <div className="c-item-main">
                          <div className="c-item-title">{b.title}</div>
                          <div className="c-item-sub">Aguarda: {b.blockedByTitles.join(', ')}</div>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </details>
          )}

          <div className="c-panel-title c-home-queue">
            <div className="c-panel-heading"><h2>Fila de prioridades</h2><span className="c-panel-sub">{queue.length} abertas</span></div>
            <div className="c-filter">
              <button data-active={filter === 'all'} onClick={() => setFilter('all')} data-testid="filter-all">Todas</button>
              <button data-active={filter === 'high'} onClick={() => setFilter('high')} data-testid="filter-high">Alta prioridade</button>
            </div>
          </div>
          {stateQuery.isLoading ? (
            <Skeleton rows={4} />
          ) : queue.length === 0 ? (
            <Empty icon={<CheckCircle2 size={17} />} title="Fila limpa">Nada {filter === 'high' ? 'de alta prioridade ' : ''}aguardando.</Empty>
          ) : (
            <div className="c-tasklist">
              {queue.slice(0, 8).map((t) => (
                <div className="c-taskrow" key={t.id} data-testid={`row-task-${t.id}`}>
                  <button className="c-check" onClick={() => void run(completeCmd(scope, t), 'Tarefa concluída.')} aria-label={`Concluir ${t.title}`} data-testid={`button-complete-${t.id}`}><Check size={11} /></button>
                  <span className="c-tasktime">{taskWhen(t)}</span>
                  <div style={{ minWidth: 0 }}>
                    <div className="c-tasktitle">{t.title}</div>
                    <div className="c-taskproject">{projectName(t.projectId)}</div>
                  </div>
                  <span className="c-tag" data-priority={t.priority}>{priorityLabel[t.priority]}</span>
                  <span className="c-rowkind">{fmtMinutes(t.estimateMinutes)}</span>
                </div>
              ))}
              {queue.length > 8 && <Link href="/tarefas" className="c-tertiary">Ver todas as {queue.length} <ArrowRight size={12} /></Link>}
            </div>
          )}

          <section className="c-section c-home-projects">
            <div className="c-panel-title">
              <div className="c-panel-heading"><h2>Projetos em movimento</h2><span className="c-panel-sub">{projects.length} ativos</span></div>
              <Link href="/projetos" className="c-tertiary" data-testid="link-all-projects">Ver todos <ArrowRight size={12} /></Link>
            </div>
            {stateQuery.isLoading ? (
              <Skeleton rows={1} h={80} />
            ) : projects.length === 0 ? (
              <Empty title="Nenhum projeto ativo" action={<Link href="/projetos?novo=1" className="c-secondary">Criar projeto</Link>} />
            ) : (
              <div className="c-projectgrid">
                {projects.slice(0, 6).map((p, i) => {
                  const pr = projectProgress(state, p);
                  const tone = tones[i % tones.length];
                  return (
                    <Link key={p.id} href={`/projetos?id=${p.id}`} className="c-project" data-testid={`card-project-${p.id}`}>
                      <div className="c-project-top"><span className="c-tone-dot" data-tone={tone} /><span className="c-projectname">{p.name}</span></div>
                      <div className="c-project-bottom"><span className="c-project-percent">{pr.pct}%</span><span className="c-project-note">{pr.done} de {pr.tasks} tarefas</span></div>
                      <div className="c-progress-track"><div className="c-progress" data-tone={tone} style={{ width: `${pr.pct}%` }} /></div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <aside className="c-inspector c-home-inspector">
          <article className="c-card c-pad" data-testid="card-atena">
            <div className="c-inspector-head">
              <span className="c-atena-icon"><Sparkles size={15} /></span>
              <div><strong>Atena</strong><small>CONFIRMAÇÃO HUMANA</small></div>
              <span className="c-state"><span className="c-live-dot" />ATIVA</span>
            </div>
            {policy.data && !policy.data.policy ? (
              <div className="c-proposal">
                <div className="c-proposal-label"><Gauge size={13} /> Confirmar janela de capacidade</div>
                <p>Sem política confirmada, a capacidade não é calculada. Referência: {policy.data.reference.planningStart}–{policy.data.reference.planningEnd}, reserva de trabalho de {fmtMinutes(policy.data.reference.workMinutes)}.</p>
                <div className="c-proposal-actions">
                  <button className="c-primary c-sm" onClick={() => void run({ type: 'schedulingPolicy.save', scope: 'pessoal', expectedVersion: policy.data!.version, policy: policy.data!.reference }, 'Política de programação confirmada.')} data-testid="button-confirm-policy">Confirmar</button>
                  <Link href="/configuracoes" className="c-secondary c-sm">Ajustar</Link>
                </div>
              </div>
            ) : proposals.length > 0 ? (
              proposals.map((p) => (
                <div className="c-proposal" key={p.id}>
                  <div className="c-proposal-label"><Sparkles size={13} /> {p.summary}</div>
                  {p.details.slice(0, 3).map((d) => <div className="c-proposal-detail" key={d.label}><span>{d.label}</span><b>{d.value}</b></div>)}
                  <div className="c-proposal-actions">
                    <button className="c-primary c-sm" onClick={() => void post(`/api/atena/proposals/${p.id}/accept?scope=${scope}`, undefined, 'Proposta aceita e registrada.')} data-testid={`button-accept-${p.id}`}>Aceitar</button>
                    <button className="c-secondary c-sm" onClick={() => void post(`/api/atena/proposals/${p.id}/dismiss?scope=${scope}`, undefined, 'Proposta descartada.')} data-testid={`button-dismiss-${p.id}`}>Descartar</button>
                  </div>
                </div>
              ))
            ) : (
              <div className="c-proposal">
                <div className="c-proposal-label"><CheckCircle2 size={13} /> Nada aguardando confirmação</div>
                <p>{day.data?.attention.length ? `${day.data.attention.length} pontos de atenção no dia. Peça à Atena um plano.` : 'Pergunte sobre o dia, prazos ou próximos passos.'}</p>
                <Link href="/atena" className="c-secondary c-sm" data-testid="link-open-atena">Conversar com a Atena</Link>
              </div>
            )}
          </article>

          <article className="c-card c-pad">
            <div className="c-panel-title" style={{ marginBottom: 0 }}>
              <div className="c-panel-heading"><CalendarDays size={14} color="var(--sky)" /><h3>Hoje no radar</h3></div>
              <span className="c-panel-sub">{items.length} itens</span>
            </div>
            {cal.isLoading ? (
              <div style={{ marginTop: 12 }}><Skeleton rows={3} h={30} /></div>
            ) : cal.isError ? (
              <div style={{ marginTop: 12 }}><ErrorState error={cal.error} onRetry={() => cal.refetch()} /></div>
            ) : items.length === 0 ? (
              <p style={{ margin: '12px 0 0', color: 'var(--muted-c)', fontSize: 12 }}>Nada marcado para hoje.</p>
            ) : (
              <div className="c-agenda-list">
                {items.slice(0, 6).map((it) => (
                  <div className="c-agenda-item" key={it.occurrenceKey}>
                    <span className="c-agenda-dot" data-tone={it.kind === 'event' ? 'sky' : it.kind === 'deadline' ? 'gold' : it.kind === 'focus' ? 'mint' : 'violet'} />
                    <span className="c-agenda-time">{it.time?.slice(0, 5) ?? 'dia'}</span>
                    <div style={{ minWidth: 0 }}>
                      <div className="c-agenda-title">{it.title ?? 'Ocupação'}</div>
                      <div className="c-agenda-detail">{it.minutes ? fmtMinutes(it.minutes) : 'Sem duração'}{it.done ? ' · feito' : ''}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <Link href="/calendario" className="c-agenda-link" data-testid="link-calendar">Abrir calendário <ArrowRight size={12} /></Link>
          </article>

          <article className="c-card c-pad">
            <div className="c-panel-heading"><Clock3 size={14} color="var(--gold)" /><h3>Pulso do dia</h3></div>
            <div className="c-pulse-grid">
              <div className="c-pulse-stat"><div className="c-pulse-stat-label"><Timer size={11} /> Foco hoje</div><div className="c-pulse-value" data-testid="text-pulse-focus">{todayReport ? fmtSeconds(todayReport.focusSeconds) : '0 min'}</div><div className="c-pulse-note">{todayReport?.executions ?? 0} execuções</div></div>
              <div className="c-pulse-stat"><div className="c-pulse-stat-label"><CheckCircle2 size={11} /> Concluídas</div><div className="c-pulse-value" data-testid="text-pulse-done">{completedToday}</div><div className="c-pulse-note">tarefas hoje</div></div>
              <div className="c-pulse-stat"><div className="c-pulse-stat-label"><Gauge size={11} /> Reservado</div><div className="c-pulse-value">{cap ? fmtMinutes(cap.reservedMinutes) : '—'}</div><div className="c-pulse-note">{cap?.state === 'unconfigured' ? 'sem política' : cap?.overloadMinutes ? `${fmtMinutes(cap.overloadMinutes)} além` : cap?.foreignBusyMinutes ? `${fmtMinutes(cap.foreignBusyMinutes)} outro âmbito` : 'cabe no dia'}</div></div>
              <div className="c-pulse-stat"><div className="c-pulse-stat-label"><ListTodo size={11} /> Atenção</div><div className="c-pulse-value">{dayAttention.length + dayConflicts.length}</div><div className="c-pulse-note">{dayBlocked.length} bloqueadas · {dayConflicts.length} conflitos</div></div>
            </div>
            <div className="c-sync"><span className="c-live-dot" /> Sincronizado · revisão {state?.revision ?? '—'}</div>
          </article>
        </aside>
      </section>
      {planningOpen && day.data && <AdaptivePlanning key={scope} today={day.data.day} configured={day.data.policyConfigured} onClose={() => setPlanningOpen(false)} />}
    </>
  );
}
