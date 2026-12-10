// Central V1.1 — Cockpit Tático graduado sobre leitura única (/api/v1/day/overview)
// e dados reais do banco local/hospedado, preservando recibos, atalhos e acessibilidade.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FolderKanban,
  Gauge,
  ListChecks,
  Play,
  Sparkles,
  Timer,
  Wallet,
} from 'lucide-react';
import { Button } from '@imperador/interface-engine/controls';
import { Surface } from '@imperador/interface-engine/primitives';
import { useApp } from '../state';
import {
  attentionLabels,
  capacityReasonLabels,
  capacityStateLabels,
  civilLabel,
  minutesLabel,
  priorityReasonLabels,
  useOverview,
  usePolicy,
} from '../planning/shared';
import { PlanningQuickActions, PriorityReason } from '../planning/central';
import { DataState } from '../states/DataState';
import '../states/states.css';

export function HomeDay() {
  const { scope, save, blocked, state } = useApp();
  const { data: day, error } = useOverview(scope);
  const { data: stored } = usePolicy();
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'urgent'>('all');

  if (error) return <Surface><DataState kind="error" subject="o resumo do dia" error={error} /></Surface>;
  if (!day) return <Surface><DataState kind="loading" subject="o resumo do dia" /></Surface>;

  const capacity = day.capacity;
  const calculable = capacity.state !== 'unconfigured' && capacity.freeMinutes !== null;
  const activeProjects = (state?.projects ?? []).filter((project) => !project.archivedAt);
  const openTasks = (state?.tasks ?? []).filter(
    (task) => !['completed', 'cancelled'].includes(task.status) && !task.archivedAt,
  );
  const followupsDue =
    state?.followups.filter((item) => item.status === 'active' && item.nextCheckDate <= day.day).length ?? 0;

  const taskById = new Map((state?.tasks ?? []).map((task) => [task.id, task]));
  const projectById = new Map((state?.projects ?? []).map((project) => [project.id, project]));

  const visiblePriorities = day.priorities.filter((item) => {
    if (priorityFilter === 'all') return true;
    return (
      item.reason === 'overdue_external' ||
      item.reason === 'due_today_external' ||
      item.reason === 'focus'
    );
  });

  const capacityPercent =
    calculable && capacity.occupiedMinutes !== null && capacity.freeMinutes !== null
      ? Math.min(
          100,
          Math.round(
            (capacity.occupiedMinutes / Math.max(1, capacity.occupiedMinutes + capacity.freeMinutes)) * 100,
          ),
        )
      : null;

  async function confirmReference() {
    if (!stored) return;
    await save({
      type: 'schedulingPolicy.save',
      scope: 'pessoal',
      expectedVersion: stored.version,
      policy: stored.reference,
    });
  }

  return (
    <section className="cockpit-home" aria-label="Cockpit do dia">
      <div className="g2-today-strip">
        <span className="cmd-pill" data-tone="accent">
          <span className="cockpit-live-dot" aria-hidden />
          {civilLabel(day.day)}
        </span>
        <span className="cmd-pill">Contexto {scope === 'pessoal' ? 'Pessoal' : 'Profissional'}</span>
        <span className="cmd-pill" data-tone={day.rest ? 'muted' : 'accent'}>
          {day.rest ? 'Dia de descanso' : capacityStateLabels[capacity.state]}
        </span>
      </div>

      {/* 4-card Cockpit Overview Strip */}
      <section className="c-overview" aria-label="Resumo do dia">
        <article className="c-stat" data-tone="primary">
          <div className="c-stat-label">
            <FolderKanban size={14} strokeWidth={1.7} aria-hidden />
            <span>Projetos em curso</span>
          </div>
          <div className="c-stat-value">{String(activeProjects.length).padStart(2, '0')}</div>
          <div className="c-stat-detail">No contexto {scope}</div>
        </article>
        <article className="c-stat" data-tone="info">
          <div className="c-stat-label">
            <ListChecks size={14} strokeWidth={1.7} aria-hidden />
            <span>Fila de tarefas</span>
          </div>
          <div className="c-stat-value">{String(openTasks.length).padStart(2, '0')}</div>
          <div className="c-stat-detail">Abertas no âmbito atual</div>
        </article>
        <article className="c-stat" data-tone="warning">
          <div className="c-stat-label">
            <Gauge size={14} strokeWidth={1.7} aria-hidden />
            <span>Capacidade</span>
          </div>
          <div className="c-stat-value">
            {capacityPercent !== null ? `${capacityPercent}%` : '—'}
          </div>
          <div className="c-stat-detail">
            {calculable
              ? `Livre ${minutesLabel(capacity.freeMinutes)}`
              : day.rest
                ? 'Dia de descanso'
                : 'Confirme a janela'}
          </div>
        </article>
        <article className="c-stat" data-tone="focus">
          <div className="c-stat-label">
            <Clock3 size={14} strokeWidth={1.7} aria-hidden />
            <span>Acompanhamentos</span>
          </div>
          <div className="c-stat-value">{String(followupsDue).padStart(2, '0')}</div>
          <div className="c-stat-detail">{followupsDue === 0 ? 'Em dia' : 'Para conferir hoje'}</div>
        </article>
      </section>

      {/* 2-Column Cockpit Board */}
      <div className="c-board">
        {/* Left / Center execution column */}
        <div className="c-center">
          <article className="c-card c-next" aria-label="Próxima ação">
            <div className="c-next-top">
              <span className="cockpit-live-dot" aria-hidden />
              <span>PRÓXIMA AÇÃO</span>
              <span className="c-next-index">
                {day.nextAction ? `01 / ${String(Math.max(1, day.priorities.length)).padStart(2, '0')}` : '00 / 00'}
              </span>
            </div>
            <h2>
              {day.rest
                ? 'Hoje é dia de descanso'
                : day.nextAction
                  ? day.nextAction.title
                  : 'Nenhuma tarefa pede ação agora'}
            </h2>
            <div className="c-next-meta">
              {day.rest ? (
                <span>Nada é sugerido como próxima ação em dias de descanso.</span>
              ) : day.nextAction ? (
                <>
                  <span>{priorityReasonLabels[day.nextAction.reason]}</span>
                  {taskById.get(day.nextAction.taskId)?.projectId && (
                    <span>
                      · {projectById.get(taskById.get(day.nextAction.taskId)!.projectId!)?.name}
                    </span>
                  )}
                </>
              ) : (
                <span>Crie uma tarefa ou projeto para acionar a fila tática do dia.</span>
              )}
            </div>
            <div className="c-next-bottom">
              {day.nextAction && !day.rest ? (
                <>
                  <Button asChild variant="primary">
                    <Link to="/foco">
                      <Play size={14} strokeWidth={2} aria-hidden /> Iniciar foco
                    </Link>
                  </Button>
                  <Button asChild variant="secondary">
                    <Link to={`/tarefas/${day.nextAction.taskId}`}>Abrir tarefa</Link>
                  </Button>
                  <PlanningQuickActions taskId={day.nextAction.taskId} />
                </>
              ) : (
                <>
                  <Button asChild variant="primary">
                    <Link to="/tarefas/nova">Criar tarefa</Link>
                  </Button>
                  <Button asChild variant="secondary">
                    <Link to="/foco">
                      <Timer size={14} strokeWidth={1.8} aria-hidden /> Abrir Pomodoro
                    </Link>
                  </Button>
                </>
              )}
              <Button asChild variant="text">
                <Link to="/calendario">
                  Calendário <ArrowUpRight size={15} strokeWidth={1.6} aria-hidden />
                </Link>
              </Button>
            </div>
            <p className="c-capacity-foot">
              {calculable
                ? `Livre ${minutesLabel(capacity.freeMinutes)} · Ocupado ${minutesLabel(capacity.occupiedMinutes)}${
                    capacity.remainingMinutes !== null
                      ? ` · Folga após reserva ${minutesLabel(capacity.remainingMinutes)}`
                      : ''
                  }${capacity.unscheduledMinutes ? ` · ${minutesLabel(capacity.unscheduledMinutes)} sem horário` : ''}`
                : day.rest
                  ? 'Capacidade não se aplica em dia de descanso.'
                  : 'Capacidade ainda não calculada — confirme a janela de trabalho no inspetor ao lado.'}
            </p>
            {capacity.reasons.length > 0 && (
              <ul className="g2-list" aria-label="Motivos da capacidade">
                {capacity.reasons.map((reason) => (
                  <li key={reason}>{capacityReasonLabels[reason]}</li>
                ))}
              </ul>
            )}
          </article>

          {/* Priority Queue */}
          <section className="c-section" aria-labelledby="queue-title">
            <div className="c-panel-title">
              <div className="c-panel-heading">
                <h2 id="queue-title">Fila de prioridades</h2>
                <span className="c-panel-sub">
                  {String(visiblePriorities.length).padStart(2, '0')} na fila
                </span>
              </div>
              <div className="c-filter" role="group" aria-label="Filtrar prioridades">
                <Button
                  variant={priorityFilter === 'all' ? 'secondary' : 'text'}
                  size="compact"
                  onClick={() => setPriorityFilter('all')}
                >
                  Todas
                </Button>
                <Button
                  variant={priorityFilter === 'urgent' ? 'secondary' : 'text'}
                  size="compact"
                  onClick={() => setPriorityFilter('urgent')}
                >
                  Urgentes
                </Button>
              </div>
            </div>
            {visiblePriorities.length ? (
              <ol className="c-tasklist">
                {visiblePriorities.map((item) => {
                  const fullTask = taskById.get(item.taskId);
                  const projectName = fullTask?.projectId ? projectById.get(fullTask.projectId)?.name : null;
                  return (
                    <li key={item.taskId} className="c-taskrow">
                      <span className="c-tasktime">{fullTask?.dueDate ? fullTask.dueDate.slice(5) : 'Hoje'}</span>
                      <div className="c-taskmain">
                        <Link className="c-tasktitle" to={`/tarefas/${item.taskId}`}>
                          {item.title}
                        </Link>
                        <div className="c-taskproject">
                          {projectName ? projectName : 'Tarefa avulsa'}
                        </div>
                      </div>
                      <PriorityReason reason={item.reason} />
                      <PlanningQuickActions taskId={item.taskId} />
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div className="c-empty">
                <CheckCircle2 size={18} strokeWidth={1.7} aria-hidden />
                <p>
                  {day.rest
                    ? 'Dia de descanso: nenhuma prioridade sugerida.'
                    : 'Fila limpa neste recorte. Crie uma tarefa para começar.'}
                </p>
              </div>
            )}
          </section>

          {/* Active Projects Grid */}
          <section className="c-section" aria-labelledby="projects-title">
            <div className="c-panel-title">
              <div className="c-panel-heading">
                <h2 id="projects-title">Projetos em movimento</h2>
                <span className="c-panel-sub">
                  {String(activeProjects.length).padStart(2, '0')} ativos
                </span>
              </div>
              <Button asChild variant="text" size="compact">
                <Link to="/projetos">
                  Ver projetos <ArrowRight size={14} strokeWidth={1.6} aria-hidden />
                </Link>
              </Button>
            </div>
            {activeProjects.length > 0 ? (
              <div className="c-projectgrid">
                {activeProjects.slice(0, 6).map((project, index) => {
                  const projectTasks = (state?.tasks ?? []).filter(
                    (task) => task.projectId === project.id && !task.archivedAt,
                  );
                  const completedCount = projectTasks.filter((task) => task.status === 'completed').length;
                  const pct = projectTasks.length
                    ? Math.round((completedCount / projectTasks.length) * 100)
                    : 0;
                  const tone = index % 3 === 0 ? 'primary' : index % 3 === 1 ? 'info' : 'warning';
                  return (
                    <Link key={project.id} to={`/projetos/${project.id}`} className="c-project">
                      <div className="c-project-top">
                        <span className="c-tone-dot" data-tone={tone} aria-hidden />
                        <span className="c-projectname">{project.name}</span>
                      </div>
                      <div className="c-project-bottom">
                        <span className="c-project-percent">{pct}%</span>
                        <span className="c-project-note">
                          {completedCount} de {projectTasks.length} tarefa{projectTasks.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="c-progress-track" aria-hidden>
                        <div className="c-progress" data-tone={tone} data-pct={Math.min(100, Math.round(pct / 10) * 10)} />
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="c-empty">
                <FolderKanban size={18} strokeWidth={1.7} aria-hidden />
                <p>Nenhum projeto ativo ainda neste contexto.</p>
                <Button asChild variant="secondary" size="compact">
                  <Link to="/projetos/novo">Criar primeiro projeto</Link>
                </Button>
              </div>
            )}
          </section>
        </div>

        {/* Right Sticky Inspector: Atena + Radar/Pendências */}
        <aside className="c-inspector" aria-label="Inspetor tático">
          <div className="c-card c-inspector-card">
            <div className="c-inspector-head">
              <span className="c-atena-icon" aria-hidden>
                <Sparkles size={15} strokeWidth={1.8} />
              </span>
              <div>
                <strong>Atena</strong>
                <small>ASSISTENTE DE CONTEXTO</small>
              </div>
              <span className="c-state">
                <span className="cockpit-live-dot" aria-hidden /> ATIVA
              </span>
            </div>

            {!day.policyConfigured && stored ? (
              <div className="c-proposal">
                <div className="c-proposal-label">Confirmar janela de capacidade</div>
                <p>
                  Referência sugerida: {stored.reference.planningStart}–{stored.reference.planningEnd},{' '}
                  {minutesLabel(stored.reference.workMinutes)} de trabalho ({stored.reference.timezone}).
                </p>
                <div className="c-proposal-actions">
                  <Button
                    variant="primary"
                    size="compact"
                    disabled={blocked({ type: 'schedulingPolicy.save', scope: 'pessoal' })}
                    onClick={() => void confirmReference()}
                  >
                    Confirmar
                  </Button>
                  <Button asChild variant="secondary" size="compact">
                    <Link to="/configuracoes/descanso-e-capacidade">Ajustar</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="c-proposal">
                <div className="c-proposal-label">Propostas sob sua confirmação</div>
                <p>
                  Consulte o contexto {scope} com a Atena para priorizar o dia, criar tarefas ou revisar prazos sem gravar nada sem aprovação.
                </p>
                <div className="c-proposal-actions">
                  <Button asChild variant="primary" size="compact">
                    <Link to="/atena">Conversar com Atena</Link>
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="c-card c-agenda">
            <div className="c-panel-title">
              <div className="c-panel-heading">
                <h3>Pendências no radar</h3>
              </div>
              {day.attention.some(
                (item) => item.kind === 'needs_replan' || item.kind.startsWith('overdue'),
              ) && (
                <Button asChild variant="text" size="compact">
                  <Link to="/replanejar">Replanejar</Link>
                </Button>
              )}
            </div>
            {day.attention.length ? (
              <ul className="c-agenda-list">
                {day.attention.map((item) => (
                  <li key={`${item.kind}-${item.taskId}`} className="c-agenda-item">
                    <span className="c-agenda-dot" data-tone="warning" aria-hidden />
                    <div>
                      <Link className="c-agenda-title" to={`/tarefas/${item.taskId}`}>
                        {item.title}
                      </Link>
                      <div className="c-agenda-detail">{attentionLabels[item.kind]}</div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="field-help">Nenhuma pendência fora do lugar neste recorte.</p>
            )}
            {followupsDue > 0 && (
              <p className="field-help">
                <Link to="/tarefas/acompanhamentos">
                  {followupsDue} acompanhamento{followupsDue === 1 ? '' : 's'} para conferir
                </Link>
              </p>
            )}
            <Button asChild variant="secondary" size="compact">
              <Link to="/calendario" className="c-agenda-link">
                Abrir calendário completo <ArrowRight size={13} strokeWidth={1.6} aria-hidden />
              </Link>
            </Button>
          </div>
        </aside>
      </div>
    </section>
  );
}

/** Atalhos dos seis ambientes ativos da V1.1. */
export function HomeShortcuts() {
  const { state } = useApp();
  const open = state?.tasks.filter((task) => !['completed', 'cancelled'].includes(task.status) && !task.archivedAt).length;
  const projects = state?.projects.filter((project) => !project.archivedAt).length;
  const items = [
    { name: 'Projetos', icon: FolderKanban, path: '/projetos', detail: projects === undefined ? 'Objetivos e resultados' : `${projects} ativo${projects === 1 ? '' : 's'}` },
    { name: 'Tarefas', icon: ListChecks, path: '/tarefas', detail: open === undefined ? 'Execução' : `${open} aberta${open === 1 ? '' : 's'}` },
    { name: 'Calendário', icon: CalendarDays, path: '/calendario', detail: 'Semana e mês' },
    { name: 'Estudos', icon: BookOpen, path: '/estudos', detail: 'Agenda e revisões FSRS' },
    { name: 'Financeiro', icon: Wallet, path: '/financeiro', detail: 'Pagar, receber e cenários' },
    { name: 'Pomodoro e Lazer', icon: Timer, path: '/foco', detail: 'Foco e pausas' },
  ];
  return (
    <ul className="g2-shortcuts">
      {items.map(({ name, icon: Icon, path, detail }) => (
        <li key={path}>
          <Link to={path}>
            <Icon size={18} strokeWidth={1.6} aria-hidden />
            <span>{name}</span>
            <small>{detail}</small>
          </Link>
        </li>
      ))}
    </ul>
  );
}
