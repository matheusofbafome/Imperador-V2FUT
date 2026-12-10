import { TaskCalendar, currentMonth } from './TaskCalendar';
import { civilLabel, priorityLabels, TaskMetadata } from './TaskPlanning';
import { useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import './kanban.css';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, CalendarDays, Columns3, List } from 'lucide-react';
import type {
  Scope,
  Task,
  TaskStatus,
  TaskCollection,
  TaskView,
  TaskPriority,
  TaskViewFilters,
} from '@imperador/contracts';
import { groupTasksByStatus, selectTasks } from '@imperador/domain';
import {
  Button,
  Disclosure,
  TextField,
  SelectField,
  TabGroup,
  CheckboxField,
} from '@imperador/interface-engine/controls';
import {
  DataGrid,
  EmptyState,
  Surface,
} from '@imperador/interface-engine/primitives';
import { QuickProgress, TaskQuickActions } from './QuickProgress';
import { useApp } from './state';
import { PageTitle, Status, statusLabels } from './ui';
import { messageOf } from './api';
import {
  adjacentStatus,
  addCivilDays,
  nextPriority,
  priorityPlan,
  reorderPlan,
  reschedulePlan,
  statusDropPlan,
  stepPlan,
  titlePlan,
  type DropPlan,
} from './kanban-moves';
import { civilToday } from './settings/preferences';
import {
  InlineTitleEditor,
  KanbanCardTools,
  WaitingReasonDialog,
  type KanbanActions,
} from './KanbanCardTools';
import { SavedViews } from './SavedViews';
import { TaskBatches } from './TaskBatches';
import { taskArchived, taskReadOnly } from './TaskLifecycle';
type Selection = { ids: Set<string>; toggle(task: Task, checked: boolean): void };
const compactPreferenceKey = 'imperador.kanban.compactEmpty';
function readCompactPreference() {
  try {
    return window.localStorage.getItem(compactPreferenceKey) !== 'false';
  } catch {
    return true;
  }
}
function TaskBoard({
  tasks,
  onProgress,
  onComplete,
  selection,
  scope,
}: {
  tasks: Task[];
  onProgress(task: Task): void;
  onComplete(id: string): void;
  selection?: Selection;
  scope?: string;
}) {
  const { state, scope: appScope, save, blocked } = useApp();
  const groups = groupTasksByStatus(tasks);
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<Task | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropStatus, setDropStatus] = useState<TaskStatus | null>(null);
  const focusAfter = useRef<string | null>(null);
  const currentTask = (id: string) => state!.tasks.find((item) => item.id === id);
  // ARQ-01: bloqueio por entidade — só o próprio cartão com pendência espera.
  const blockedTask = (task: Task) =>
    blocked({ type: 'task.state', scope: appScope as Scope, taskId: task.id });
  const draggingBlocked = dragId ? Boolean(currentTask(dragId) && blockedTask(currentTask(dragId)!)) : false;
  async function run(plan: DropPlan, focusId?: string) {
    setMessage('');
    if (plan.kind === 'refused') setMessage(plan.reason);
    if (plan.kind !== 'command') return plan;
    try {
      if (focusId) focusAfter.current = focusId;
      await save(plan.command);
    } catch (error) {
      setMessage(messageOf(error));
    }
    return plan;
  }
  const dropOn = (task: Task, target: TaskStatus, waitingReason?: string) => {
    const plan = statusDropPlan(task, target, appScope as Scope, {
      readOnly: taskReadOnly(task, state!.projects),
      waitingReason,
    });
    if (plan.kind === 'needs-reason') setWaiting(task);
    else void run(plan, task.id);
  };
  const actions: KanbanActions = {
    setStatus: (task, status) => dropOn(task, status),
    setPriority: (task, priority) => void run(priorityPlan(task, priority, appScope as Scope), task.id),
    reschedule: (task, date) => void run(reschedulePlan(task, date, appScope as Scope), task.id),
    step: (task, delta) => {
      const column = groups[task.status];
      const sequence = state!.tasks.filter((item) => item.projectId === task.projectId);
      void run(stepPlan(column, sequence, task.id, delta, appScope as Scope), task.id);
    },
    edit: (task) => setEditing(task.id),
  };
  function dropOnCard(event: DragEvent<HTMLLIElement>, target: Task) {
    event.preventDefault();
    event.stopPropagation();
    const id = dragId ?? event.dataTransfer.getData('text/plain');
    setDragId(null);
    setDropStatus(null);
    const moved = currentTask(id);
    if (!moved) return;
    if (moved.status !== target.status) return dropOn(moved, target.status);
    const rect = event.currentTarget.getBoundingClientRect();
    const placement = event.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
    const sequence = state!.tasks.filter((item) => item.projectId === moved.projectId);
    void run(reorderPlan(sequence, moved.id, target.id, placement, appScope as Scope), moved.id);
  }
  function cardKey(event: KeyboardEvent<HTMLLIElement>, task: Task) {
    if (event.target !== event.currentTarget || blockedTask(task)) return;
    const key = event.key;
    const cards = (status: TaskStatus) =>
      Array.from(
        boardRef.current?.querySelectorAll<HTMLElement>(
          `[data-status="${status}"] [data-kanban-card]`,
        ) ?? [],
      );
    const column = cards(task.status);
    const index = column.indexOf(event.currentTarget);
    const focus = (element?: HTMLElement) => {
      if (!element) return;
      event.preventDefault();
      element.focus();
    };
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const delta = key === 'ArrowUp' ? -1 : 1;
      if (event.altKey) {
        event.preventDefault();
        actions.step(task, delta);
      } else focus(column[index + delta]);
    } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const delta = key === 'ArrowLeft' ? -1 : 1;
      if (event.altKey) {
        event.preventDefault();
        const target = adjacentStatus(task.status, delta);
        if (target) dropOn(task, target);
      } else {
        let status = adjacentStatus(task.status, delta);
        while (status && !groups[status].length) status = adjacentStatus(status, delta);
        if (status) {
          const next = cards(status);
          focus(next[Math.min(index, next.length - 1)]);
        }
      }
    } else if ((key === ' ' || key === 'x') && selection) {
      event.preventDefault();
      if (!taskReadOnly(task, state!.projects))
        selection.toggle(task, !selection.ids.has(task.id));
    } else if (key === '+' || key === '-') {
      event.preventDefault();
      actions.setPriority(task, nextPriority(task.priority, key === '+' ? 1 : -1));
    } else if (key === 'h' || key === 'm') {
      event.preventDefault();
      actions.reschedule(task, addCivilDays(civilToday(), key === 'h' ? 0 : 1));
    } else if (key === 'e' || key === 'F2') {
      event.preventDefault();
      setEditing(task.id);
    }
  }
  const statuses = Object.keys(groups) as TaskStatus[];
  const emptyCount = statuses.filter((status) => !groups[status].length).length;
  const [compactEmpty, setCompactEmpty] = useState(readCompactPreference);
  const [expanded, setExpanded] = useState<Set<TaskStatus>>(() => new Set());
  const boardRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ start: false, end: false });
  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    const measure = () => {
      const max = board.scrollWidth - board.clientWidth;
      const next = { start: max > 1 && board.scrollLeft > 1, end: max > 1 && board.scrollLeft < max - 1 };
      setOverflow((previous) =>
        previous.start === next.start && previous.end === next.end ? previous : next,
      );
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(board);
    board.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer?.disconnect();
      board.removeEventListener('scroll', measure);
    };
  }, [tasks, compactEmpty, expanded]);
  useLayoutEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    const element = boardRef.current?.querySelector<HTMLElement>(`[data-kanban-card="${id}"]`);
    if (element && !element.contains(document.activeElement)) {
      element.focus();
      focusAfter.current = null;
    }
  }, [tasks]);
  const scrollable = overflow.start || overflow.end;
  const toggleCompact = () => {
    const next = !compactEmpty;
    setCompactEmpty(next);
    setExpanded(new Set());
    try {
      window.localStorage.setItem(compactPreferenceKey, String(next));
    } catch {
      /* Preferência só da sessão quando o armazenamento local não está disponível. */
    }
  };
  return (
    <div className="kanban">
      <div className="kanban-summary">
        <p className="kanban-total" aria-live="polite">
          <strong>{tasks.length === 1 ? '1 tarefa' : `${tasks.length} tarefas`}</strong>
          {scope ? <span> · Recorte: {scope}</span> : null}
        </p>
        {emptyCount > 0 && (
          <Button variant="text" size="compact" aria-pressed={compactEmpty} onClick={toggleCompact}>
            {compactEmpty
              ? `Expandir colunas vazias (${emptyCount})`
              : `Compactar colunas vazias (${emptyCount})`}
          </Button>
        )}
      </div>
      {message && (
        <p role="alert" className="error">
          {message}
        </p>
      )}
      <Disclosure label="Atalhos de teclado do quadro">
        <p className="field-help">
          Com um cartão focado: setas movem o foco; Alt + setas verticais reordenam; Alt + setas
          horizontais mudam a situação; Espaço seleciona; + e - mudam a prioridade; h agenda para
          hoje e m para amanhã; e ou F2 edita o título. Arrastar um cartão para outra coluna muda a
          situação e soltá-lo sobre outro cartão reordena.
        </p>
      </Disclosure>
      {scrollable && (
        <p className="kanban-hint field-help">
          {overflow.end ? 'Há mais colunas à direita: role o quadro na horizontal.' : 'Há colunas à esquerda: role o quadro na horizontal.'}
        </p>
      )}
      <div
        ref={boardRef}
        className="kanban-board"
        aria-label="Quadro de tarefas"
        data-scrollable={scrollable || undefined}
        data-overflow-start={overflow.start || undefined}
        data-overflow-end={overflow.end || undefined}
        tabIndex={scrollable ? 0 : undefined}
        role={scrollable ? 'region' : undefined}
      >
        {statuses.map((status) => {
          const label = status === 'completed' ? 'Concluídas' : statusLabels[status];
          const count = groups[status].length;
          const compact = compactEmpty && count === 0 && !expanded.has(status);
          return (
            <section
              key={status}
              className="kanban-column"
              aria-label={label}
              data-status={status}
              data-compact={compact || undefined}
              data-drop={dropStatus === status || undefined}
              onDragOver={(event) => {
                if (!dragId || draggingBlocked) return;
                event.preventDefault();
                setDropStatus(status);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const moved = currentTask(dragId ?? event.dataTransfer.getData('text/plain'));
                setDragId(null);
                setDropStatus(null);
                if (moved) dropOn(moved, status);
              }}
            >
              <header className="kanban-column-header">
                <h2>{label}</h2>
                <span className="task-count" aria-label={count === 1 ? '1 tarefa' : `${count} tarefas`}>
                  {count}
                </span>
              </header>
              {count ? (
                <ul className="kanban-cards">
                  {groups[status].map((task) => (
                    <li
                      key={task.id}
                      className="kanban-card"
                      data-testid={`task-card-${task.id}`}
                      data-kanban-card={task.id}
                      data-dragging={dragId === task.id || undefined}
                      tabIndex={0}
                      aria-label={`${task.title}. ${label}`}
                      draggable={!blockedTask(task) && !taskReadOnly(task, state!.projects) && editing !== task.id}
                      onDragStart={(event) => {
                        event.dataTransfer.setData('text/plain', task.id);
                        event.dataTransfer.effectAllowed = 'move';
                        setDragId(task.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setDropStatus(null);
                      }}
                      onDragOver={(event) => {
                        if (!dragId || draggingBlocked) return;
                        event.preventDefault();
                        event.stopPropagation();
                        setDropStatus(status);
                      }}
                      onDrop={(event) => dropOnCard(event, task)}
                      onKeyDown={(event) => cardKey(event, task)}
                    >
                      {selection && (
                        <CheckboxField
                          label={`Selecionar ${task.title}`}
                          checked={selection.ids.has(task.id)}
                          disabled={
                            taskReadOnly(task, state!.projects) ||
                            (!selection.ids.has(task.id) && selection.ids.size >= 100)
                          }
                          onCheckedChange={(value) => selection.toggle(task, value === true)}
                        />
                      )}
                      {editing === task.id ? (
                        <InlineTitleEditor
                          value={task.title}
                          disabled={blockedTask(task)}
                          onCancel={() => {
                            setEditing(null);
                            focusAfter.current = task.id;
                            boardRef.current
                              ?.querySelector<HTMLElement>(`[data-kanban-card="${task.id}"]`)
                              ?.focus();
                          }}
                          onSave={(title) => {
                            const plan = titlePlan(task, title, appScope as Scope);
                            if (plan.kind !== 'refused') setEditing(null);
                            void run(plan, task.id);
                          }}
                        />
                      ) : (
                        <Link className="record-link" data-task-link={task.id} to={`/tarefas/${task.id}`}>
                          {task.title}
                        </Link>
                      )}
                      <p className="field-help">
                        {task.projectId === null
                          ? 'Avulsa'
                          : state!.projects.find((project) => project.id === task.projectId)?.name ||
                            'Projeto indisponível'}
                      </p>
                      <TaskMetadata task={task} />
                      {task.status === 'completed' ? (
                        <Button asChild variant="text" size="compact">
                          <Link to={`/tarefas/${task.id}/gerenciar?acao=reabrir`}>Reabrir tarefa</Link>
                        </Button>
                      ) : (
                        <TaskQuickActions task={task} onProgress={onProgress} onComplete={onComplete} />
                      )}
                      {!taskReadOnly(task, state!.projects) && (
                        <KanbanCardTools task={task} actions={actions} locked={blockedTask(task)} />
                      )}
                    </li>
                  ))}
                </ul>
              ) : compact ? (
                <Button
                  variant="text"
                  size="compact"
                  aria-label={`Expandir coluna ${label}`}
                  onClick={() => setExpanded((previous) => new Set(previous).add(status))}
                >
                  Expandir
                </Button>
              ) : (
                <p className="board-empty">Sem tarefas nesta situação</p>
              )}
            </section>
          );
        })}
      </div>
      {waiting && (
        <WaitingReasonDialog
          key={waiting.id}
          task={currentTask(waiting.id) ?? waiting}
          busy={blockedTask(waiting)}
          onClose={() => setWaiting(null)}
          onConfirm={(reason) => {
            const task = currentTask(waiting.id);
            setWaiting(null);
            if (task) dropOn(task, 'waiting', reason);
          }}
        />
      )}
    </div>
  );
}
export function Tasks() {
  const { state } = useApp();
  const [params] = useSearchParams();
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState<TaskPriority | 'all'>('all');
  const [collection, setCollection] = useState<TaskCollection>('all');
  const [view, setView] = useState<TaskView>(
    params.get('visao') === 'list'
      ? 'list'
      : params.get('visao') === 'calendar'
        ? 'calendar'
        : 'kanban',
  );
  const [projectFilter, setProjectFilter] = useState(
    state!.projects.some((project) => project.id === params.get('projeto'))
      ? params.get('projeto')!
      : 'all',
  );
  const [statuses, setStatuses] = useState<TaskStatus[]>([]);
  const [records, setRecords] = useState<TaskViewFilters['records']>('active');
  const [selectedView, setSelectedView] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const singleStatus = statuses.length === 1 ? statuses[0] : 'all';
  const filters: TaskViewFilters = {
    collection,
    status: singleStatus,
    query,
    priority,
    projectId: projectFilter === 'all' ? null : projectFilter,
    records,
  };
  const tasks = selectTasks(
    state!.tasks.filter(
      (task) =>
        records === 'all' || taskArchived(task, state!.projects) === (records === 'archived'),
    ),
    {
      collection,
      status: singleStatus,
      query,
      priority,
      projectId: projectFilter === 'all' ? undefined : projectFilter,
    },
  ).filter((task) =>
    statuses.length
      ? statuses.includes(task.status)
      : view === 'kanban'
        ? true
        : task.status !== 'completed',
  );
  const hasFilters =
    collection !== 'all' ||
    projectFilter !== 'all' ||
    statuses.length > 0 ||
    Boolean(query.trim()) ||
    priority !== 'all';
  const advancedCount = (priority !== 'all' ? 1 : 0) + (records !== 'active' ? 1 : 0);
  const scopeLabel = [
    collection === 'standalone' ? 'Avulsas' : collection === 'project' ? 'De projetos' : 'Todas',
    projectFilter !== 'all'
      ? `Projeto ${state!.projects.find((project) => project.id === projectFilter)?.name ?? 'indisponível'}`
      : null,
    statuses.length ? `Situação ${statuses.map((value) => statusLabels[value]).join(', ')}` : null,
    priority !== 'all' ? `Prioridade ${priorityLabels[priority]}` : null,
    query.trim() ? `Busca “${query.trim()}”` : null,
    records === 'archived' ? 'Arquivadas' : records === 'all' ? 'Ativas e arquivadas' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const selectionControl: Selection = {
    ids: selection,
    toggle: (task, checked) =>
      setSelection((previous) => {
        const next = new Set(previous);
        if (checked) next.add(task.id);
        else next.delete(task.id);
        return next;
      }),
  };
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Tarefas"
        title="Tarefas"
        description="Uma ação por vez. Com projeto ou por conta própria."
        actions={
          <>
            <Button asChild variant="text">
              <Link to="/tarefas/acompanhamentos">Acompanhamentos</Link>
            </Button>
            <Button asChild variant="primary">
              <Link to="/tarefas/nova">Criar tarefa</Link>
            </Button>
          </>
        }
      />
      <TabGroup
        label="Coleção de tarefas"
        value={collection}
        onValueChange={(value) => {
          setCollection(value);
          if (value === 'standalone') setProjectFilter('all');
        }}
        options={[
          { value: 'all', label: 'Todas' },
          { value: 'standalone', label: 'Avulsas' },
          { value: 'project', label: 'De projetos' },
        ]}
      >
        <div className="task-toolbar">
          <div className="actions">
            <label className="compact-field">
              Buscar
              <TextField
                aria-label="Buscar tarefa"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Nome da tarefa"
                size="compact"
              />
            </label>
            <div className="compact-field" role="group" aria-label="Filtrar situação">
              <span className="field-help">Situação (múltipla)</span>
              <div className="actions">
                {(Object.keys(statusLabels) as TaskStatus[]).map((value) => (
                  <Button
                    key={value}
                    size="compact"
                    variant="text"
                    aria-pressed={statuses.includes(value)}
                    onClick={() =>
                      setStatuses((current) =>
                        current.includes(value)
                          ? current.filter((item) => item !== value)
                          : [...current, value],
                      )
                    }
                  >
                    {statusLabels[value]}
                  </Button>
                ))}
              </div>
            </div>
            {collection !== 'standalone' && (
              <label className="compact-field">
                Projeto
                <SelectField
                  aria-label="Filtrar projeto"
                  value={projectFilter}
                  onValueChange={setProjectFilter}
                  size="compact"
                  options={[
                    { value: 'all', label: 'Todos' },
                    ...state!.projects.map((project) => ({
                      value: project.id,
                      label: project.name,
                    })),
                  ]}
                />
              </label>
            )}
          </div>
          <div className="actions" role="group" aria-label="Visualização das tarefas">
            <Button size="compact" aria-pressed={view === 'list'} onClick={() => setView('list')}>
              <List size={16} strokeWidth={1.5} aria-hidden />
              Lista
            </Button>
            <Button
              size="compact"
              aria-pressed={view === 'kanban'}
              onClick={() => setView('kanban')}
            >
              <Columns3 size={16} strokeWidth={1.5} aria-hidden />
              Quadro Kanban
            </Button>
            <Button
              size="compact"
              aria-pressed={view === 'calendar'}
              onClick={() => setView('calendar')}
            >
              <CalendarDays size={16} strokeWidth={1.5} aria-hidden />
              Calendário
            </Button>
          </div>
        </div>
        <Disclosure
          label={
            advancedCount ? `Mais filtros (${advancedCount} ativo${advancedCount > 1 ? 's' : ''})` : 'Mais filtros'
          }
        >
          <div className="task-plan-row">
            <label>
              Arquivo
              <SelectField
                aria-label="Arquivo das tarefas"
                value={records}
                onValueChange={(value) => setRecords(value as TaskViewFilters['records'])}
                options={[
                  { value: 'active', label: 'Não arquivadas' },
                  { value: 'archived', label: 'Arquivadas' },
                  { value: 'all', label: 'Todas' },
                ]}
              />
            </label>
            <label>
              Prioridade
              <SelectField
                aria-label="Filtrar prioridade"
                value={priority}
                onValueChange={(value) => setPriority(value as TaskPriority | 'all')}
                options={[
                  { value: 'all', label: 'Todas' },
                  ...Object.entries(priorityLabels).map(([value, label]) => ({ value, label })),
                ]}
              />
            </label>
          </div>
          <SavedViews
            filters={filters}
            view={view}
            selectedId={selectedView}
            onApply={(saved) => {
              setSelectedView(saved?.id ?? '');
              if (saved) {
                setCollection(saved.filters.collection);
                setStatuses(saved.filters.status === 'all' ? [] : [saved.filters.status as TaskStatus]);
                setQuery(saved.filters.query);
                setPriority(saved.filters.priority);
                setProjectFilter(saved.filters.projectId ?? 'all');
                setRecords(saved.filters.records);
                setView(saved.view);
              }
              setSelection(new Set());
            }}
          />
        </Disclosure>
        <div className="task-toolbar">
          <Button
            variant="text"
            size="compact"
            aria-pressed={selecting}
            onClick={() => {
              setSelecting(!selecting);
              if (selecting) setSelection(new Set());
            }}
          >
            {selecting ? 'Encerrar seleção' : 'Selecionar tarefas'}
          </Button>
          {selecting && (
            <Button
              variant="text"
              size="compact"
              disabled={tasks.length === 0 || tasks.length > 100}
              onClick={() =>
                setSelection(
                  new Set(
                    tasks
                      .filter((task) => !taskReadOnly(task, state!.projects))
                      .map((task) => task.id),
                  ),
                )
              }
            >
              Selecionar visíveis
            </Button>
          )}
          {selecting && tasks.length > 100 && (
            <p className="field-help">Selecione até 100 tarefas por lote.</p>
          )}
        </div>
        <TaskBatches tasks={tasks} selected={selection} onClear={() => setSelection(new Set())} />
        <TaskTable
          tasks={tasks}
          quick
          view={view}
          selection={selecting ? selectionControl : undefined}
          scope={scopeLabel}
        />
        {tasks.length === 0 && view !== 'calendar' && (
          <Surface>
            <EmptyState
              title={
                state!.tasks.length ? 'Nenhuma tarefa neste recorte' : 'Sua lista ainda está vazia'
              }
              description={
                state!.tasks.length
                  ? 'Ajuste os filtros para ver outras tarefas.'
                  : 'Crie uma ação. Você pode vinculá-la a um projeto depois.'
              }
              action={
                hasFilters ? (
                  <Button
                    onClick={() => {
                      setCollection('all');
                      setProjectFilter('all');
                      setStatuses([]);
                      setQuery('');
                      setPriority('all');
                    }}
                  >
                    Limpar filtros
                  </Button>
                ) : (
                  <Button asChild>
                    <Link to="/tarefas/nova">Criar primeira tarefa</Link>
                  </Button>
                )
              }
            />
          </Surface>
        )}
      </TabGroup>
    </>
  );
}
export function TaskTable({
  tasks,
  showProject = true,
  quick = false,
  view = 'list',
  selection,
  scope,
}: {
  tasks: Task[];
  showProject?: boolean;
  quick?: boolean;
  view?: TaskView;
  selection?: Selection;
  scope?: string;
}) {
  const [month, setMonth] = useState(currentMonth);
  const [selected, setSelected] = useState<Task | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!focusId) return;
    document.querySelector<HTMLAnchorElement>(`[data-task-link="${focusId}"]`)?.focus();
    setFocusId(null);
  }, [focusId, tasks]);
  const [drafts, setDrafts] = useState<Record<string, { note: string; version: number }>>({});
  const { state } = useApp();
  const table = (
    <DataGrid
      caption="Tarefas e situação atual"
      rows={tasks}
      rowKey={(task) => task.id}
      columns={[
        ...(selection
          ? [
              {
                key: 'selection',
                label: 'Seleção',
                render: (task: Task) => (
                  <CheckboxField
                    label={`Selecionar ${task.title}`}
                    checked={selection.ids.has(task.id)}
                    disabled={
                      taskReadOnly(task, state!.projects) ||
                      (!selection.ids.has(task.id) && selection.ids.size >= 100)
                    }
                    onCheckedChange={(value) => selection.toggle(task, value === true)}
                  />
                ),
              },
            ]
          : []),
        {
          key: 'title',
          label: 'Tarefa',
          render: (task) => (
            <div className="task-title-cell">
              <Link className="record-link" data-task-link={task.id} to={`/tarefas/${task.id}`}>
                {task.title}
                <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden />
              </Link>
              <TaskMetadata task={task} />
            </div>
          ),
        },
        ...(showProject
          ? [
              {
                key: 'project',
                label: 'Projeto',
                render: (task: Task) =>
                  task.projectId === null ? (
                    <span className="field-help">Avulsa</span>
                  ) : (
                    <Link to={`/projetos/${task.projectId}`}>
                      {state!.projects.find((project) => project.id === task.projectId)?.name ||
                        'Projeto indisponível'}
                    </Link>
                  ),
              },
            ]
          : []),
        {
          key: 'due',
          label: 'Prazo',
          render: (task) =>
            task.dueDate ? (
              <span className="task-due">
                {civilLabel(task.dueDate)}
                {task.dueTime ? ` ${task.dueTime}` : ''}
              </span>
            ) : (
              <span className="field-help">Sem prazo</span>
            ),
        },
        {
          key: 'priority',
          label: 'Prioridade',
          render: (task) =>
            task.priority !== 'none' ? (
              <span className="task-priority" data-priority={task.priority}>
                {priorityLabels[task.priority]}
              </span>
            ) : (
              <span className="field-help">Sem prioridade</span>
            ),
        },
        { key: 'status', label: 'Situação', render: (task) => <Status value={task.status} /> },
        ...(quick
          ? [
              {
                key: 'actions',
                label: 'Ações',
                render: (task: Task) => (
                  <TaskQuickActions task={task} onProgress={setSelected} onComplete={setFocusId} />
                ),
              },
            ]
          : []),
      ]}
    />
  );
  return (
    <>
      {view === 'calendar' && <TaskCalendar tasks={tasks} month={month} onMonth={setMonth} />}
      {view !== 'calendar' &&
        tasks.length > 0 &&
        (view === 'kanban' ? (
          <TaskBoard
            tasks={tasks}
            onProgress={setSelected}
            onComplete={setFocusId}
            selection={selection}
            scope={scope}
          />
        ) : quick ? (
          <Surface padding="none">{table}</Surface>
        ) : (
          table
        ))}
      {selected && (
        <QuickProgress
          key={selected.id}
          task={selected}
          draft={drafts[selected.id] || { note: '', version: selected.version }}
          onDraft={(draft) => setDrafts((previous) => ({ ...previous, [selected.id]: draft }))}
          onClose={(saved) => {
            if (saved)
              setDrafts((previous) => {
                const next = { ...previous };
                delete next[selected.id];
                return next;
              });
            setSelected(null);
          }}
        />
      )}
    </>
  );
}
