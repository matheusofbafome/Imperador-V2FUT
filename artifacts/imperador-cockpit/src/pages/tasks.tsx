import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Bookmark,
  CalendarClock,
  Check,
  CheckSquare,
  Columns3,
  Inbox,
  List,
  ListChecks,
  ListTodo,
  MessageSquarePlus,
  Plus,
  RefreshCcw,
  Repeat,
  RotateCcw,
  Save,
  Search,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Alert, AlertDescription } from '@workspace/imperador-design-system/components/ui/alert';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@workspace/imperador-design-system/components/ui/card';
import { Input } from '@workspace/imperador-design-system/components/ui/input';
import { Textarea } from '@workspace/imperador-design-system/components/ui/textarea';
import { cn } from '@workspace/imperador-design-system/lib/utils';
import { DeletionImpactDialog } from '@/components/deletion-impact-dialog';
import type {
  Command,
  Followup,
  FollowupCheckAction,
  FollowupCheckRecord,
  FollowupMode,
  FollowupStatus,
  FollowupUnit,
  Task,
  TaskDateFilter,
  TaskDueKind,
  TaskPriority,
  TaskRecurrenceMode,
  TaskRecurrenceUnit,
  TaskStatus,
} from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { TaskBatchReview } from '@/components/task-batch-review';
import { KanbanDropColumn, KanbanGrip, TaskKanbanDnd } from '@/components/task-kanban-dnd';
import {
  completeCmd,
  kanbanStatuses,
  kanbanVisibleTasks,
  reopenCmd,
  sortQueue,
  taskMatchesDateFilters,
  taskWhen,
} from '@/lib/tasks';
import { addDays, fmtCount, fmtDate, fmtDateTime, fmtMinutes, isoDate } from '@/lib/v1-api';
import {
  Checkbox,
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  PageHead,
  PriorityBadge,
  Skeleton,
  TimePicker,
  ToneBadge,
  priorityLabel,
  statusLabel,
} from '@/components/kit';

const statuses: TaskStatus[] = ['inbox', 'open', 'in_progress', 'waiting', 'completed', 'cancelled'];
const priorities: TaskPriority[] = ['urgent', 'high', 'normal', 'low', 'none'];
const dueKindLabel: Record<TaskDueKind, string> = {
  unspecified: 'Sem tipo',
  target: 'Meta pessoal',
  external: 'Prazo externo',
};

const statusOptions = statuses.map((s) => ({ value: s, label: statusLabel[s] }));
const priorityOptions = priorities.map((p) => ({ value: p, label: priorityLabel[p] }));
const dueKindOptions = (Object.keys(dueKindLabel) as TaskDueKind[]).map((k) => ({ value: k, label: dueKindLabel[k] }));

export default function Tasks() {
  const { scope, state, stateQuery, run, post, pending } = useV1();
  const search = useSearch();
  const [, navigate] = useLocation();
  const [view, setView] = useState<'list' | 'kanban' | 'followups'>('list');
  const [newFollowupSignal, setNewFollowupSignal] = useState(0);
  const [collection, setCollection] = useState<'all' | 'standalone' | 'project'>('all');
  const [status, setStatus] = useState<TaskStatus | 'open_all' | 'archived'>('open_all');
  const [projectFilter, setProjectFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | 'all'>('all');
  const [dueDateFilter, setDueDateFilter] = useState<TaskDateFilter>({ mode: 'all', date: null });
  const [plannedDateFilter, setPlannedDateFilter] = useState<TaskDateFilter>({ mode: 'all', date: null });
  const [dateFiltersOpen, setDateFiltersOpen] = useState(false);
  const [sortBy, setSortBy] = useState<'queue' | 'dueDate' | 'plannedDate' | 'updatedAt' | 'title'>('queue');
  const [page, setPage] = useState(0);
  const [q, setQ] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const today = isoDate();

  // Batch selection
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchPriority, setBatchPriority] = useState<TaskPriority | ''>('');
  const [batchStatus, setBatchStatus] = useState<'inbox' | 'open' | 'waiting' | 'cancelled' | 'completed' | ''>('');
  const [batchDate, setBatchDate] = useState('');
  const [batchReview, setBatchReview] = useState<Extract<Command, { type: 'task.batch' }> | null>(null);

  // Saved views
  const [savingView, setSavingView] = useState(false);
  const [viewName, setViewName] = useState('');

  // Create modal
  const [creating, setCreating] = useState(false);
  const [createMode, setCreateMode] = useState<'quick' | 'full'>('quick');
  const [createError, setCreateError] = useState('');
  const createAttempt = useRef<{ payload: string; id: string } | null>(null);
  const [form, setForm] = useState({
    title: '',
    projectId: '',
    stageId: '',
    priority: 'normal' as TaskPriority,
    inbox: true,
    dueDate: '',
    dueTime: '',
    dueKind: 'unspecified' as TaskDueKind,
    dueSource: '',
    plannedDate: '',
    plannedTime: '',
    flexible: true,
    estimate: '',
    parentTaskId: '',
    notes: '',
    dependencyIds: [] as string[],
    checklist: [] as { text: string; required: boolean }[],
  });

  useEffect(() => {
    const p = new URLSearchParams(search);
    if (p.get('nova') === '1') setCreating(true);
    if (p.get('id')) setSelectedTaskId(p.get('id'));
    if (p.get('view') === 'followups') setView('followups');
  }, [search]);

  const activeProjects = (state?.projects ?? []).filter((p) => !p.archivedAt);
  const projectName = (id: string | null) => state?.projects.find((p) => p.id === id)?.name ?? 'Avulsa';
  const stageName = (id: string | null) => state?.stages.find((s) => s.id === id)?.name ?? null;
  const checklistCount = (taskId: string) => {
    const items = (state?.checklist ?? []).filter((c) => c.taskId === taskId);
    return items.length ? { done: items.filter((c) => c.done).length, total: items.length } : null;
  };

  const isBlocked = (task: Task) =>
    (task.dependencyIds ?? []).some((id) => {
      const dep = state?.tasks.find((x) => x.id === id);
      return !dep || dep.status !== 'completed';
    });
  const hasRecurrence = (taskId: string) =>
    (state?.recurrences ?? []).some((r) => r.openTaskId === taskId && r.status === 'active');

  const commonFiltered = useMemo(
    () =>
      (state?.tasks ?? [])
        .filter((t) => (collection === 'all' ? true : collection === 'standalone' ? !t.projectId : !!t.projectId))
        .filter((t) => (projectFilter ? t.projectId === projectFilter : true))
        .filter((t) => (priorityFilter === 'all' ? true : t.priority === priorityFilter))
        .filter((t) => taskMatchesDateFilters(t, dueDateFilter, plannedDateFilter, today))
        .filter((t) => t.title.toLowerCase().includes(q.toLowerCase())),
    [state, collection, projectFilter, priorityFilter, dueDateFilter, plannedDateFilter, today, q],
  );

  const base = useMemo(
    () => commonFiltered.filter((t) => (status === 'archived' ? !!t.archivedAt : !t.archivedAt)),
    [commonFiltered, status],
  );
  const list = useMemo(() => {
    const filtered = base.filter((t) =>
      status === 'archived'
        ? true
        : status === 'open_all'
          ? t.status !== 'completed' && t.status !== 'cancelled'
          : t.status === status,
    );
    if (sortBy === 'queue') return sortQueue(filtered);
    return [...filtered].sort((a, b) => {
      if (sortBy === 'dueDate') return (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
      if (sortBy === 'plannedDate') return (a.plannedDate ?? '9999').localeCompare(b.plannedDate ?? '9999');
      if (sortBy === 'updatedAt') return b.updatedAt.localeCompare(a.updatedAt);
      return a.title.localeCompare(b.title, 'pt-BR');
    });
  }, [base, status, sortBy]);

  const kanbanTasks = useMemo(() => kanbanVisibleTasks(list), [list]);
  const kanbanColumns = useMemo(
    () =>
      kanbanStatuses.map((columnStatus) => ({
        status: columnStatus,
        tasks: sortQueue(kanbanTasks.filter((task) => task.status === columnStatus)),
      })),
    [kanbanTasks],
  );

  useEffect(() => {
    setPage(0);
  }, [collection, status, projectFilter, priorityFilter, dueDateFilter, plannedDateFilter, q, sortBy, scope, today]);

  const PAGE_SIZE = 25;
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const pagedList = list.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const visibleTaskCount =
    view === 'list'
      ? list.length
      : kanbanColumns.reduce((count, column) => count + column.tasks.length, 0);
  const activeDateFilterCount = [dueDateFilter, plannedDateFilter].filter(
    (filter) => filter.mode === 'overdue' || (filter.mode === 'exact' && !!filter.date),
  ).length;
  const hasDateFilterSelection =
    dueDateFilter.mode !== 'all' || plannedDateFilter.mode !== 'all';
  const resetDateFilters = () => {
    setDueDateFilter({ mode: 'all', date: null });
    setPlannedDateFilter({ mode: 'all', date: null });
  };

  const selectedTask = (state?.tasks ?? []).find((t) => t.id === selectedTaskId) ?? null;
  const savedViews = state?.savedViews ?? [];
  const lastBatch = (state?.batches ?? []).find((b) => !b.undoneAt) ?? null;

  const setTaskStatus = (t: Task, s: TaskStatus) => {
    if (s === t.status) return;
    if (s === 'completed') return void run(completeCmd(scope, t), 'Tarefa concluída.');
    if (t.status === 'completed') return void run(reopenCmd(scope, t), 'Tarefa reaberta.');
    void run(
      { type: 'task.state', scope, taskId: t.id, expectedVersion: t.version, status: s, waitingReason: s === 'waiting' ? 'Aguardando retorno' : '' },
      `Situação: ${statusLabel[s]}.`,
    );
  };

  const setPriority = (t: Task, p: TaskPriority) =>
    void run(
      {
        type: 'task.configure',
        scope,
        taskId: t.id,
        expectedVersion: t.version,
        priority: p,
        dueDate: t.dueDate,
        estimateMinutes: t.estimateMinutes,
        parentTaskId: t.parentTaskId,
        dependencyIds: t.dependencyIds,
      },
      `Prioridade: ${priorityLabel[p]}.`,
    );

  const closeCreate = () => {
    setCreating(false);
    if (new URLSearchParams(search).get('nova') === '1') navigate('/tarefas', { replace: true });
  };

  const create = async () => {
    if (!form.title.trim() || pending) return;
    setCreateError('');
    const draft = { title: form.title.trim(), projectId: form.projectId || null, stageId: form.projectId ? form.stageId || null : null, priority: form.priority, inbox: form.inbox, dueDate: form.dueDate || null, dueTime: form.dueTime || null, dueKind: form.dueKind, dueSource: form.dueSource, plannedDate: form.plannedDate || null, plannedTime: form.plannedTime || null, planningFlexible: !!form.plannedDate && form.flexible, estimateMinutes: form.estimate ? Number(form.estimate) : null, parentTaskId: form.parentTaskId || null, dependencyIds: form.dependencyIds, checklist: form.checklist, notes: form.notes };
    const payload = JSON.stringify([scope, draft]);
    if (createAttempt.current?.payload !== payload) createAttempt.current = { payload, id: crypto.randomUUID() };
    const result = await post<{ item: Task }>(`/api/v1/tasks/editor/create?scope=${scope}`, { operationId: createAttempt.current!.id, draft }, 'Tarefa criada com todos os campos.', { onError: error => setCreateError(error instanceof Error ? error.message : 'Não foi possível criar a tarefa.') });
    if (!result) return;
    createAttempt.current = null;
    setCreating(false);
    setSelectedTaskId(result.item.id);
    // Consume the creation trigger: a reload must open the created record, not a new modal.
    navigate(`/tarefas?id=${result.item.id}`, { replace: true });
    setForm({ title: '', projectId: '', stageId: '', priority: 'normal', inbox: true, dueDate: '', dueTime: '', dueKind: 'unspecified', dueSource: '', plannedDate: '', plannedTime: '', flexible: true, estimate: '', parentTaskId: '', notes: '', dependencyIds: [], checklist: [] });
  };

  const applyBatch = async () => {
    const items = selectedIds
      .map((id) => state?.tasks.find((t) => t.id === id))
      .filter((t): t is Task => !!t)
      .map((t) => ({ taskId: t.id, expectedVersion: t.version }));
    if (!items.length) return;
    const patch: Record<string, unknown> = {};
    if (batchStatus) patch.status = batchStatus;
    if (batchPriority) patch.priority = batchPriority;
    if (batchDate) patch.plannedDate = batchDate;
    if (!Object.keys(patch).length) return;
    setBatchReview({ type: 'task.batch', scope, items, patch });
  };

  const toggleSelect = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const formStages = (state?.stages ?? []).filter((s) => s.projectId === form.projectId);
  const projectFilterOptions = [{ value: '', label: 'Todos os projetos' }, ...activeProjects.map((p) => ({ value: p.id, label: p.name }))];
  const priorityFilterOptions = [{ value: 'all', label: 'Todas prioridades' }, ...priorityOptions];
  const taskDateFilterOptions = [
    { value: 'all', label: 'Todas as datas' },
    { value: 'overdue', label: 'Atrasadas' },
    { value: 'exact', label: 'Data específica' },
  ];
  const projectSelectOptions = [{ value: '', label: 'Avulsa (sem projeto)' }, ...activeProjects.map((p) => ({ value: p.id, label: p.name }))];
  const parentTaskOptions = [
    { value: '', label: 'Nenhuma' },
    ...(state?.tasks ?? [])
      .filter((t) => !t.archivedAt && t.status !== 'completed' && t.status !== 'cancelled')
      .map((t) => ({ value: t.id, label: t.title })),
  ];

  return (
    <div className="space-y-5">
      <PageHead
        kicker="Ambiente · Tarefas"
        title="Tarefas"
        sub={`${(state?.tasks ?? []).filter((t) => t.status !== 'completed' && t.status !== 'cancelled' && !t.archivedAt).length} abertas · clique em qualquer tarefa para checklist, planejamento, recorrência e progresso.`}
      >
        {lastBatch && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            disabled={pending}
            onClick={() => void run({ type: 'task.batch.undo', scope, batchId: lastBatch.id, expectedVersion: lastBatch.version }, 'Último lote desfeito.')}
          >
            <Undo2 className="h-3.5 w-3.5" />
            Desfazer lote
          </Button>
        )}
        <Button
          type="button"
          variant={selecting ? 'secondary' : 'outline'}
          size="sm"
          className="h-9"
          aria-pressed={selecting}
          onClick={() => { setSelecting((s) => !s); setSelectedIds([]); }}
          data-testid="button-toggle-batch"
        >
          <CheckSquare className="h-3.5 w-3.5" />
          {selecting ? 'Sair da seleção' : 'Selecionar em lote'}
        </Button>
        {view === 'followups' ? (
          <Button
            type="button"
            size="sm"
            className="h-9"
            onClick={() => setNewFollowupSignal((n) => n + 1)}
            data-testid="button-header-new-followup"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo acompanhamento
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            className="h-9"
            onClick={() => setCreating(true)}
            data-testid="button-new-task"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova tarefa
          </Button>
        )}
      </PageHead>

      <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/40 p-1">
        <Button
          type="button"
          variant={view === 'list' ? 'secondary' : 'ghost'}
          size="sm"
          className={cn('h-8 px-3 text-xs', view === 'list' && 'bg-card text-foreground shadow-xs')}
          data-active={view === 'list'}
          aria-pressed={view === 'list'}
          onClick={() => setView('list')}
          data-testid="tab-list"
        >
          <List className="h-3.5 w-3.5" />
          Lista
        </Button>
        <Button
          type="button"
          variant={view === 'kanban' ? 'secondary' : 'ghost'}
          size="sm"
          className={cn('h-8 px-3 text-xs', view === 'kanban' && 'bg-card text-foreground shadow-xs')}
          data-active={view === 'kanban'}
          aria-pressed={view === 'kanban'}
          onClick={() => setView('kanban')}
          data-testid="tab-kanban"
        >
          <Columns3 className="h-3.5 w-3.5" />
          Quadro Kanban
        </Button>
        <Button
          type="button"
          variant={view === 'followups' ? 'secondary' : 'ghost'}
          size="sm"
          className={cn('h-8 px-3 text-xs', view === 'followups' && 'bg-card text-foreground shadow-xs')}
          data-active={view === 'followups'}
          aria-pressed={view === 'followups'}
          onClick={() => setView('followups')}
          data-testid="tab-followups"
        >
          <RefreshCcw className="h-3.5 w-3.5" />
          Acompanhamentos
        </Button>
      </div>

      {view === 'followups' ? (
        <Followups newSignal={newFollowupSignal} />
      ) : (
        <div className="space-y-4">
          {savedViews.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-label uppercase tracking-overline text-muted-foreground">
                Visões salvas:
              </span>
              {savedViews.map((sv) => (
                <span key={sv.id} className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => {
                      setCollection(sv.filters.collection);
                      setProjectFilter(sv.filters.projectId ?? '');
                      setPriorityFilter(sv.filters.priority);
                      setDueDateFilter(
                        sv.filters.dueDateFilter ??
                          { mode: 'all', date: null },
                      );
                      setPlannedDateFilter(
                        sv.filters.plannedDateFilter ??
                          { mode: 'all', date: null },
                      );
                      setQ(sv.filters.query);
                      setStatus(sv.filters.records === 'archived' ? 'archived' : sv.filters.status === 'all' ? 'open_all' : sv.filters.status);
                      if (sv.view === 'kanban' || sv.view === 'list') setView(sv.view);
                    }}
                  >
                    <Bookmark className="h-3 w-3 text-primary" />
                    {sv.name}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 text-muted-foreground hover:text-destructive"
                    onClick={() => void run({ type: 'view.delete', scope, viewId: sv.id, expectedVersion: sv.version }, 'Visão removida.')}
                    aria-label="Remover visão"
                  >
                    <X className="h-3 w-3" />
                  </Button>
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-1">
              {(['all', 'standalone', 'project'] as const).map((c) => (
                <Button
                  key={c}
                  type="button"
                  variant={collection === c ? 'secondary' : 'ghost'}
                  size="sm"
                  className={cn('h-7 px-2.5 text-xs', collection === c && 'bg-card text-foreground shadow-xs')}
                  data-active={collection === c}
                  aria-pressed={collection === c}
                  onClick={() => setCollection(c)}
                  data-testid={`filter-collection-${c}`}
                >
                  {c === 'all' ? 'Todas' : c === 'standalone' ? 'Avulsas' : 'De projetos'}
                </Button>
              ))}
            </div>
            <div className="w-[175px]">
              <DarkSelect
                value={projectFilter}
                onChange={setProjectFilter}
                options={projectFilterOptions}
                ariaLabel="Filtrar por projeto"
              />
            </div>
            <div className="w-[165px]">
              <DarkSelect
                value={priorityFilter}
                onChange={(v) => setPriorityFilter(v as TaskPriority | 'all')}
                options={priorityFilterOptions}
                ariaLabel="Filtrar por prioridade"
              />
            </div>
            <Button
              type="button"
              variant={dateFiltersOpen || activeDateFilterCount > 0 ? 'secondary' : 'outline'}
              size="sm"
              className="h-10 whitespace-nowrap"
              aria-pressed={dateFiltersOpen}
              aria-expanded={dateFiltersOpen}
              aria-controls={dateFiltersOpen ? 'task-date-filters' : undefined}
              data-active={dateFiltersOpen || activeDateFilterCount > 0}
              data-testid="button-toggle-date-filters"
              onClick={() => setDateFiltersOpen((open) => !open)}
            >
              <CalendarClock className="h-3.5 w-3.5" />
              Datas
              {activeDateFilterCount > 0 && (
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-label tabular-nums text-foreground">
                  {activeDateFilterCount}
                </span>
              )}
            </Button>
            {view === 'list' && (
              <div className="w-[165px]">
                <DarkSelect
                  value={sortBy}
                  onChange={(v) => setSortBy(v as typeof sortBy)}
                  options={[
                    { value: 'queue', label: 'Ordem da fila' },
                    { value: 'dueDate', label: 'Prazo mais próximo' },
                    { value: 'plannedDate', label: 'Data planejada' },
                    { value: 'updatedAt', label: 'Recentes' },
                    { value: 'title', label: 'Título (A–Z)' },
                  ]}
                  ariaLabel="Ordenar tarefas"
                />
              </div>
            )}
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                className="h-9 pl-8"
                aria-label="Buscar tarefa por título"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar tarefa"
                data-testid="input-search-tasks"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 whitespace-nowrap"
              onClick={() => setSavingView(true)}
              title="Salvar filtro atual"
            >
              <Bookmark className="h-3.5 w-3.5" />
              Salvar visão
            </Button>
          </div>

          <div
            className="text-meta text-muted-foreground"
            role="status"
            aria-live="polite"
            data-testid="text-task-filtered-count"
          >
            {visibleTaskCount} {visibleTaskCount === 1 ? 'tarefa neste recorte' : 'tarefas neste recorte'}
          </div>

          {dateFiltersOpen && (
            <div
              id="task-date-filters"
              className="grid gap-3 rounded-xl border border-border bg-card p-3 sm:p-4"
              data-testid="panel-task-date-filters"
            >
              <div className="grid gap-4 md:grid-cols-2">
                {[
                  {
                    label: 'Prazo',
                    value: dueDateFilter,
                    setValue: setDueDateFilter,
                    modeTestId: 'filter-due-date-mode',
                    dateTestId: 'filter-due-date-exact',
                    dateLabel: 'Filtrar por prazo em uma data',
                  },
                  {
                    label: 'Dia planejado',
                    value: plannedDateFilter,
                    setValue: setPlannedDateFilter,
                    modeTestId: 'filter-planned-date-mode',
                    dateTestId: 'filter-planned-date-exact',
                    dateLabel: 'Filtrar por dia planejado em uma data',
                  },
                ].map((filter) => (
                  <div key={filter.label} className="grid min-w-0 gap-2">
                    <span className="font-mono text-label font-medium uppercase tracking-section text-muted-foreground">
                      {filter.label}
                    </span>
                    <div className="grid gap-2">
                      <DarkSelect
                        value={filter.value.mode}
                        onChange={(mode) => {
                          const nextMode = mode as TaskDateFilter['mode'];
                          filter.setValue({
                            mode: nextMode,
                            date: nextMode === 'exact'
                              ? filter.value.date ?? today
                              : null,
                          });
                        }}
                        options={taskDateFilterOptions}
                        ariaLabel={`Filtrar tarefas por ${filter.label.toLowerCase()}`}
                        testId={filter.modeTestId}
                      />
                      {filter.value.mode === 'exact' && (
                        <DatePicker
                          value={filter.value.date ?? ''}
                          onChange={(date) => {
                            filter.setValue(
                              date
                                ? { mode: 'exact', date }
                                : { mode: 'all', date: null },
                            );
                          }}
                          placeholder="Escolher data"
                          ariaLabel={filter.dateLabel}
                          testId={filter.dateTestId}
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <p className="text-meta text-muted-foreground">
                  Atrasadas considera apenas tarefas abertas com data anterior a hoje.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-10"
                  disabled={!hasDateFilterSelection}
                  onClick={resetDateFilters}
                  data-testid="button-clear-date-filters"
                >
                  Limpar datas
                </Button>
              </div>
            </div>
          )}

          {view === 'list' && (
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
              <Button
                type="button"
                variant={status === 'open_all' ? 'secondary' : 'ghost'}
                size="sm"
                className={cn('h-7 px-2.5 text-xs', status === 'open_all' && 'bg-card text-foreground shadow-xs')}
                data-active={status === 'open_all'}
                aria-pressed={status === 'open_all'}
                onClick={() => setStatus('open_all')}
                data-testid="filter-status-open-all"
              >
                Abertas
              </Button>
              {statuses.map((s) => (
                <Button
                  key={s}
                  type="button"
                  variant={status === s ? 'secondary' : 'ghost'}
                  size="sm"
                  className={cn('h-7 gap-1.5 px-2.5 text-xs', status === s && 'bg-card text-foreground shadow-xs')}
                  data-active={status === s}
                  aria-pressed={status === s}
                  onClick={() => setStatus(s)}
                  data-testid={`filter-status-${s}`}
                >
                  {statusLabel[s]}
                  <span className="font-mono text-label tabular-nums opacity-70">
                    {(state?.tasks ?? []).filter((t) => !t.archivedAt && t.status === s).length}
                  </span>
                </Button>
              ))}
              <Button
                type="button"
                variant={status === 'archived' ? 'secondary' : 'ghost'}
                size="sm"
                className={cn('h-7 gap-1.5 px-2.5 text-xs', status === 'archived' && 'bg-card text-foreground shadow-xs')}
                data-active={status === 'archived'}
                aria-pressed={status === 'archived'}
                onClick={() => setStatus('archived')}
                data-testid="filter-status-archived"
              >
                Arquivadas
                <span className="font-mono text-label tabular-nums opacity-70">
                  {(state?.tasks ?? []).filter((t) => !!t.archivedAt).length}
                </span>
              </Button>
            </div>
          )}

          {stateQuery.isLoading ? (
            <Skeleton rows={5} />
          ) : stateQuery.isError ? (
            <ErrorState error={stateQuery.error} onRetry={() => stateQuery.refetch()} />
          ) : view === 'list' ? (
            list.length === 0 ? (
              <Empty
                icon={<ListTodo className="h-4 w-4" />}
                title="Nenhuma tarefa neste recorte"
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {activeDateFilterCount > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-10"
                        onClick={resetDateFilters}
                        data-testid="button-clear-date-filters-empty"
                      >
                        Limpar datas
                      </Button>
                    )}
                    <Button type="button" size="sm" onClick={() => setCreating(true)}>
                      <Plus className="h-3.5 w-3.5" />
                      Nova tarefa
                    </Button>
                  </div>
                }
              >
                Ajuste os filtros ou crie uma nova tarefa com prazo, planejamento, checklist e recorrência.
              </Empty>
            ) : (
              <>
                <div className="grid gap-2">
                  {pagedList.map((t) => {
                    const done = t.status === 'completed';
                    const chk = checklistCount(t.id);
                    const stg = stageName(t.stageId);
                    const isSel = selectedIds.includes(t.id);
                    const blocked = !done && t.status !== 'cancelled' && isBlocked(t);
                    const recurring = hasRecurrence(t.id);
                    const when = taskWhen(t);
                    return (
                      <div
                        key={t.id}
                        data-done={done}
                        data-selecting={selecting}
                        data-testid={`row-task-${t.id}`}
                        className={cn(
                          'flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-border/80',
                          done && 'opacity-65',
                          isSel && 'border-primary/50 bg-primary/5',
                        )}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          {selecting && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="mt-0.5 h-6 w-6 shrink-0"
                              onClick={() => toggleSelect(t.id)}
                              aria-label={`Selecionar tarefa ${t.title}`}
                              aria-pressed={isSel}
                            >
                              {isSel ? (
                                <CheckSquare className="h-4 w-4 text-primary" />
                              ) : (
                                <Square className="h-4 w-4 text-muted-foreground" />
                              )}
                            </Button>
                          )}
                          <button
                            type="button"
                            data-done={done}
                            onClick={() => void run(done ? reopenCmd(scope, t) : completeCmd(scope, t), done ? 'Tarefa reaberta.' : 'Tarefa concluída.')}
                            aria-label={`${done ? 'Reabrir' : 'Concluir'} tarefa ${t.title}`}
                            data-testid={`button-toggle-${t.id}`}
                            className={cn(
                              'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors',
                              done
                                ? 'border-chart-2 bg-chart-2 text-background'
                                : 'border-border bg-background text-transparent hover:border-primary',
                            )}
                          >
                            <Check className="h-3 w-3" />
                          </button>

                          <button
                            type="button"
                            className="min-w-0 flex-1 space-y-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                            onClick={() => setSelectedTaskId(t.id)}
                            data-testid={`button-open-task-${t.id}`}
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={cn(
                                  'break-words text-sm font-medium leading-snug text-foreground',
                                  done && 'line-through text-muted-foreground',
                                )}
                              >
                                {t.title}
                              </span>
                              {when && (
                                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-micro tabular-nums text-muted-foreground">
                                  {when}
                                </span>
                              )}
                              {blocked && <ToneBadge tone="violet">Bloqueada</ToneBadge>}
                              {recurring && <ToneBadge tone="sky">Recorrente</ToneBadge>}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                              <span>{projectName(t.projectId)}</span>
                              {stg && <span>· {stg}</span>}
                              {t.estimateMinutes && (
                                <span className="font-mono tabular-nums">· {fmtMinutes(t.estimateMinutes)}</span>
                              )}
                              {t.plannedDate && (
                                <span className="font-mono tabular-nums">
                                  · plan. {fmtDate(t.plannedDate)}{t.plannedTime ? ` ${t.plannedTime}` : ''}
                                </span>
                              )}
                              {t.dueDate && (
                                <span className="font-mono tabular-nums">· prazo {fmtDate(t.dueDate)}</span>
                              )}
                              {chk && (
                                <span className="font-mono tabular-nums">· checklist {chk.done}/{chk.total}</span>
                              )}
                              {t.status === 'waiting' && t.waitingReason && (
                                <span>· aguardando: {t.waitingReason}</span>
                              )}
                            </div>
                          </button>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <div className="w-[136px]">
                            <DarkSelect
                              compact
                              value={t.status}
                              onChange={(v) => setTaskStatus(t, v as TaskStatus)}
                              options={statusOptions}
                              ariaLabel="Situação"
                              testId={`select-status-${t.id}`}
                            />
                          </div>
                          <div className="w-[136px]">
                            <DarkSelect
                              compact
                              value={t.priority}
                              onChange={(v) => setPriority(t, v as TaskPriority)}
                              options={priorityOptions}
                              ariaLabel="Prioridade"
                              testId={`select-priority-${t.id}`}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {totalPages > 1 && (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      Mostrando {page * PAGE_SIZE + 1}–{Math.min(list.length, (page + 1) * PAGE_SIZE)} de {list.length}
                    </span>
                    <Button type="button" variant="outline" size="sm" className="h-8" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                      Anterior
                    </Button>
                    <Button type="button" variant="outline" size="sm" className="h-8" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>
                      Próxima
                    </Button>
                  </div>
                )}
              </>
            )
          ) : kanbanTasks.length === 0 ? (
            <Empty
              icon={<ListTodo className="h-4 w-4" />}
              title="Nenhuma tarefa neste recorte"
              action={
                activeDateFilterCount > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-10"
                    onClick={resetDateFilters}
                    data-testid="button-clear-date-filters-kanban"
                  >
                    Limpar datas
                  </Button>
                ) : undefined
              }
            >
              Ajuste os filtros para ver tarefas no quadro Kanban.
            </Empty>
          ) : (
            <TaskKanbanDnd tasks={kanbanTasks} onMove={setTaskStatus} disabled={pending}>
              <div className="flex items-start gap-4 overflow-x-auto pb-2 xl:grid xl:grid-cols-4">
                {kanbanColumns.map(({ status: s, tasks: col }) => {
                  return (
                    <KanbanDropColumn status={s} key={s} data-testid={`column-${s}`}>
                      <div className="flex items-center justify-between gap-2 px-1 pb-1">
                        <span className="text-xs font-semibold uppercase tracking-overline text-foreground">
                          {statusLabel[s]}
                        </span>
                        <span className="rounded-md border border-border bg-card px-2 py-0.5 font-mono text-label font-medium tabular-nums text-muted-foreground">
                          {col.length}
                        </span>
                      </div>
                      {col.length === 0 && (
                        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
                          <Inbox className="h-4 w-4 opacity-70" />
                          <span>Sem tarefas em {statusLabel[s]}</span>
                        </div>
                      )}
                      {col.map((t) => {
                        const chk = checklistCount(t.id);
                        const blocked = isBlocked(t);
                        const recurring = hasRecurrence(t.id);
                        return (
                          <div
                            className="grid gap-2.5 rounded-xl border border-border bg-card p-3.5 transition-colors hover:border-border/80"
                            key={t.id}
                            data-testid={`card-task-${t.id}`}
                          >
                            <div className="flex items-start gap-2">
                              <KanbanGrip task={t} disabled={pending} />
                              <button
                                type="button"
                                className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                                onClick={() => setSelectedTaskId(t.id)}
                              >
                                <div className="break-words text-sm font-medium leading-snug text-foreground">
                                  {t.title}
                                </div>
                                <div className="mt-1 text-xs text-muted-foreground">
                                  {projectName(t.projectId)}
                                  {t.estimateMinutes ? ` · ${fmtMinutes(t.estimateMinutes)}` : ''}
                                </div>
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <PriorityBadge priority={t.priority} />
                              {t.plannedDate && (
                                <ToneBadge tone="sky">Plan. {fmtDate(t.plannedDate)}</ToneBadge>
                              )}
                              {t.dueDate && (
                                <ToneBadge tone="gold">Prazo {fmtDate(t.dueDate)}</ToneBadge>
                              )}
                              {blocked && <ToneBadge tone="violet">Bloqueada</ToneBadge>}
                              {recurring && <ToneBadge tone="sky">Recorrente</ToneBadge>}
                              {chk && <ToneBadge tone="neutral">{chk.done}/{chk.total}</ToneBadge>}
                            </div>
                            <div className="flex items-center gap-2 pt-0.5">
                              <div className="min-w-0 flex-1">
                                <DarkSelect
                                  compact
                                  value={t.status}
                                  onChange={(v) => setTaskStatus(t, v as TaskStatus)}
                                  options={statusOptions}
                                  ariaLabel="Mover situação"
                                  testId={`select-move-${t.id}`}
                                />
                              </div>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-8 w-8 shrink-0 hover:border-chart-2/50 hover:bg-chart-2/10 hover:text-chart-2"
                                onClick={() => void run(completeCmd(scope, t), 'Tarefa concluída.')}
                                aria-label="Concluir tarefa"
                                title="Concluir tarefa"
                                data-testid={`button-kanban-complete-${t.id}`}
                              >
                                <Check className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </KanbanDropColumn>
                  );
                })}
              </div>
            </TaskKanbanDnd>
          )}

          {selecting && selectedIds.length > 0 && (
            <div
              className="sticky bottom-4 z-20 flex flex-wrap items-center gap-2.5 rounded-xl border border-primary/40 bg-popover/95 px-4 py-3 shadow-xl backdrop-blur"
              data-testid="bar-batch-actions"
            >
              <strong className="font-mono text-xs font-semibold tabular-nums text-foreground">
                {fmtCount(selectedIds.length, 'tarefa selecionada', 'tarefas selecionadas')}
              </strong>
              <div className="w-[144px]">
                <DarkSelect
                  compact
                  value={batchStatus}
                  onChange={(v) => setBatchStatus(v as typeof batchStatus)}
                  options={[
                    { value: '', label: 'Situação...' },
                    { value: 'inbox', label: 'Entrada' },
                    { value: 'open', label: 'A fazer' },
                    { value: 'waiting', label: 'Aguardando' },
                    { value: 'completed', label: 'Concluída' },
                    { value: 'cancelled', label: 'Cancelada' },
                  ]}
                />
              </div>
              <div className="w-[148px]">
                <DarkSelect
                  compact
                  value={batchPriority}
                  onChange={(v) => setBatchPriority(v as TaskPriority | '')}
                  options={[{ value: '', label: 'Prioridade...' }, ...priorityOptions]}
                />
              </div>
              <div className="w-[162px]">
                <DatePicker compact value={batchDate} onChange={setBatchDate} placeholder="Reagendar data" />
              </div>
              <Button
                type="button"
                size="sm"
                className="h-8"
                disabled={pending || (!batchStatus && !batchPriority && !batchDate)}
                onClick={() => void applyBatch()}
              >
                Revisar lote
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8"
                onClick={() => setSelectedIds([])}
              >
                Limpar
              </Button>
            </div>
          )}
        </div>
      )}

      {selectedTask && <TaskDrawer task={selectedTask} onClose={() => setSelectedTaskId(null)} />}
      {batchReview && (
        <TaskBatchReview
          command={batchReview}
          onClose={() => setBatchReview(null)}
          onApplied={() => {
            setBatchReview(null);
            setSelectedIds([]);
            setBatchPriority('');
            setBatchStatus('');
            setBatchDate('');
          }}
        />
      )}

      {/* Modal: Nova tarefa — mesma ordem lógica do painel de Detalhes da tarefa */}
      <Modal
        open={creating}
        onClose={() => { if (!pending) closeCreate(); }}
        kicker={`Captura ${createMode === 'quick' ? 'rápida' : 'completa'} · ${scope}`}
        title="Nova tarefa"
        footer={
          <>
            <Button type="button" variant="outline" disabled={pending} onClick={closeCreate}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={!form.title.trim() || pending}
              onClick={create}
              data-testid="button-submit-task"
            >
              Criar tarefa
            </Button>
          </>
        }
      >
        <div className="inline-flex w-fit items-center rounded-lg border border-border bg-muted/40 p-1" aria-label="Modo de criação">
          <Button
            type="button"
            variant={createMode === 'quick' ? 'secondary' : 'ghost'}
            size="sm"
            className={cn('h-7 px-3 text-xs', createMode === 'quick' && 'bg-card text-foreground shadow-xs')}
            disabled={pending}
            data-active={createMode === 'quick'}
            aria-pressed={createMode === 'quick'}
            onClick={() => setCreateMode('quick')}
          >
            Captura rápida
          </Button>
          <Button
            type="button"
            variant={createMode === 'full' ? 'secondary' : 'ghost'}
            size="sm"
            className={cn('h-7 px-3 text-xs', createMode === 'full' && 'bg-card text-foreground shadow-xs')}
            disabled={pending}
            data-active={createMode === 'full'}
            aria-pressed={createMode === 'full'}
            onClick={() => setCreateMode('full')}
          >
            Editor completo
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Alternar preserva todos os campos. A captura sugere Entrada; a situação escolhida no editor completo será respeitada.
        </p>
        {createError && (
          <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="text-xs text-foreground">
              {createError} Os campos foram preservados.
            </AlertDescription>
          </Alert>
        )}
        <div className="grid gap-3.5">
          <Field label="Título *">
            <Input
              autoFocus
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="O que precisa acontecer?"
              data-testid="input-task-title"
            />
          </Field>
          <div hidden={createMode !== 'full'} className={cn(createMode === 'full' && 'grid gap-3.5')}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Projeto">
                <DarkSelect
                  value={form.projectId}
                  onChange={(v) => setForm({ ...form, projectId: v, stageId: '' })}
                  options={projectSelectOptions}
                  testId="select-task-project"
                />
              </Field>
              <Field label="Etapa do projeto">
                <DarkSelect
                  disabled={!form.projectId || formStages.length === 0}
                  value={form.stageId}
                  onChange={(v) => setForm({ ...form, stageId: v })}
                  options={[{ value: '', label: 'Sem etapa' }, ...formStages.map((s) => ({ value: s.id, label: s.name }))]}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Prioridade">
                <DarkSelect
                  value={form.priority}
                  onChange={(v) => setForm({ ...form, priority: v as TaskPriority })}
                  options={priorityOptions}
                  testId="select-task-priority"
                />
              </Field>
              <Field label="Estimativa (min)">
                <Input
                  type="number"
                  min={1}
                  value={form.estimate}
                  onChange={(e) => setForm({ ...form, estimate: e.target.value })}
                  placeholder="30"
                  data-testid="input-task-estimate"
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Data planejada">
                <DatePicker value={form.plannedDate} onChange={(v) => setForm({ ...form, plannedDate: v })} />
              </Field>
              <Field label="Horário planejado">
                <TimePicker value={form.plannedTime} onChange={(v) => setForm({ ...form, plannedTime: v })} />
              </Field>
            </div>
            <Checkbox
              checked={form.flexible}
              onChange={(flexible) => setForm({ ...form, flexible })}
              label="Planejamento flexível (permite mover no calendário com confirmação)"
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Prazo">
                <DatePicker value={form.dueDate} onChange={(v) => setForm({ ...form, dueDate: v })} testId="input-task-due" />
              </Field>
              <Field label="Horário do prazo">
                <TimePicker value={form.dueTime} onChange={(v) => setForm({ ...form, dueTime: v })} />
              </Field>
              <Field label="Natureza do prazo">
                <DarkSelect
                  value={form.dueKind}
                  onChange={(v) => setForm({ ...form, dueKind: v as TaskDueKind })}
                  options={dueKindOptions}
                />
              </Field>
            </div>
            {form.dueKind === 'external' && (
              <Field label="Origem do prazo externo">
                <Input value={form.dueSource} onChange={(e) => setForm({ ...form, dueSource: e.target.value })} placeholder="Ex.: Cliente, prova, boleto, contrato" />
              </Field>
            )}
            <Checkbox checked={form.inbox} onChange={(v) => setForm({ ...form, inbox: v })} label="Criar na Entrada (Inbox) para processar depois" />
            <Field label="Tarefa principal (subtarefa de)">
              <DarkSelect
                value={form.parentTaskId}
                onChange={(v) => setForm({ ...form, parentTaskId: v })}
                options={parentTaskOptions}
              />
            </Field>
            <Field label="Observações de contexto">
              <Textarea rows={3} maxLength={10000} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Contexto, referências ou critérios..." />
            </Field>
            <div className="grid gap-2.5 rounded-xl border border-border bg-muted/20 p-3.5" role="group" aria-label="Pré-requisitos">
              <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                Pré-requisitos
              </div>
              {(state?.tasks ?? []).filter(t => !t.archivedAt && t.projectId === (form.projectId || null)).length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Nenhuma tarefa disponível neste projeto para marcar como pré-requisito.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {(state?.tasks ?? []).filter(t => !t.archivedAt && t.projectId === (form.projectId || null)).map(t => (
                    <Checkbox
                      key={t.id}
                      label={t.title}
                      checked={form.dependencyIds.includes(t.id)}
                      onChange={yes => setForm({ ...form, dependencyIds: yes ? [...form.dependencyIds, t.id] : form.dependencyIds.filter(id => id !== t.id) })}
                    />
                  ))}
                </div>
              )}
            </div>
            <div className="grid gap-2.5 rounded-xl border border-border bg-muted/20 p-3.5" role="group" aria-label="Checklist inicial">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                  Checklist inicial
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setForm({ ...form, checklist: [...form.checklist, { text: '', required: false }] })}
                >
                  <Plus className="h-3 w-3" />
                  Adicionar item
                </Button>
              </div>
              {form.checklist.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Opcional: adicione etapas verificáveis antes de criar a tarefa.
                </p>
              ) : form.checklist.map((item, index) => (
                <div key={index} className="grid gap-2 rounded-lg border border-border bg-card p-3">
                  <Field label={`Item ${index + 1}`}>
                    <Input
                      value={item.text}
                      onChange={e => setForm({ ...form, checklist: form.checklist.map((it, i) => i === index ? { ...it, text: e.target.value } : it) })}
                    />
                  </Field>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Checkbox
                      label="Obrigatório para concluir"
                      checked={item.required}
                      onChange={required => setForm({ ...form, checklist: form.checklist.map((it, i) => i === index ? { ...it, required } : it) })}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2.5 text-xs text-destructive hover:text-destructive"
                      onClick={() => setForm({ ...form, checklist: form.checklist.filter((_, i) => i !== index) })}
                    >
                      Remover
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={savingView}
        onClose={() => setSavingView(false)}
        kicker="Visão salva"
        title="Salvar filtro atual"
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setSavingView(false)}>Cancelar</Button>
            <Button
              type="button"
              disabled={!viewName.trim() || pending}
              onClick={async () => {
                const r = await run({
                  type: 'view.create',
                  scope,
                  name: viewName.trim(),
                  view: view === 'kanban' ? 'kanban' : 'list',
                  filters: {
                    collection,
                    status: status === 'open_all' || status === 'archived' ? 'all' : status,
                    projectId: projectFilter || null,
                    priority: priorityFilter,
                    query: q,
                    records: status === 'archived' ? 'archived' : 'active',
                    dueDateFilter,
                    plannedDateFilter,
                  },
                }, 'Visão salva.');
                if (r) { setSavingView(false); setViewName(''); }
              }}
            >
              Salvar
            </Button>
          </>
        }
      >
        <Field label="Nome da visão">
          <Input autoFocus value={viewName} onChange={(e) => setViewName(e.target.value)} placeholder="Ex.: Urgentes desta semana" />
        </Field>
      </Modal>
    </div>
  );
}

function TaskDrawer({ task, onClose }: { task: Task; onClose: () => void }) {
  const { scope, state, stateQuery, run: runCommand, post, pending } = useV1();
  const [baseVersion, setBaseVersion] = useState(task.version);
  const run: typeof runCommand = async (command, receipt, options) => {
    const sent = task.version;
    const inSync = sent === baseVersion;
    const result = await runCommand(command, receipt, options);
    if (result && inSync && command.type.startsWith('checklist.') && result.receipt.entityId === task.id)
      setBaseVersion(sent + 1);
    return result;
  };
  const [draftError, setDraftError] = useState('');
  const [deleteImpactOpen, setDeleteImpactOpen] = useState(false);
  const [reloadDraft, setReloadDraft] = useState(0);
  const editAttempt = useRef<{ payload: string; id: string } | null>(null);
  const [dtab, setDtab] = useState<'details' | 'checklist' | 'progress' | 'recurrence'>('details');
  const returnFocusRef = useRef<HTMLElement | null>(
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : document.querySelector<HTMLElement>('[data-testid="text-page-title"], [data-testid="text-greeting"]'),
  );

  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? '');
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [waitingReason, setWaitingReason] = useState(task.waitingReason ?? '');
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [estimate, setEstimate] = useState(task.estimateMinutes ? String(task.estimateMinutes) : '');
  const [dueDate, setDueDate] = useState(task.dueDate ?? '');
  const [dueTime, setDueTime] = useState(task.dueTime ?? '');
  const [dueKind, setDueKind] = useState<TaskDueKind>(task.dueKind ?? 'unspecified');
  const [dueSource, setDueSource] = useState(task.dueSource ?? '');
  const [plannedDate, setPlannedDate] = useState(task.plannedDate ?? '');
  const [plannedTime, setPlannedTime] = useState(task.plannedTime ?? '');
  const [flexible, setFlexible] = useState(task.planningFlexible ?? true);
  const [projectId, setProjectId] = useState(task.projectId ?? '');
  const [stageId, setStageId] = useState(task.stageId ?? '');
  const [parentTaskId, setParentTaskId] = useState(task.parentTaskId ?? '');
  const [depIds, setDepIds] = useState<string[]>(task.dependencyIds ?? []);
  const [depQuery, setDepQuery] = useState('');

  // Checklist
  const [deleteCheck, setDeleteCheck] = useState<{ id: string; text: string } | null>(null);
  const [deleteCheckError, setDeleteCheckError] = useState('');
  const [newCheck, setNewCheck] = useState('');
  const [newCheckReq, setNewCheckReq] = useState(false);

  // Progress log
  const [progNote, setProgNote] = useState('');

  // Recurrence
  const existingRec = (state?.recurrences ?? []).find((r) => r.openTaskId === task.id) ?? null;
  const [recMode, setRecMode] = useState<TaskRecurrenceMode>(existingRec?.rule.mode ?? 'calendar');
  const [recUnit, setRecUnit] = useState<TaskRecurrenceUnit>(existingRec?.rule.unit ?? 'week');
  const [recInterval, setRecInterval] = useState(String(existingRec?.rule.interval ?? 1));
  const [recUntil, setRecUntil] = useState(existingRec?.untilDate ?? '');

  useEffect(() => {
    setTitle(task.title);
    setNotes(task.notes ?? '');
    setStatus(task.status);
    setWaitingReason(task.waitingReason ?? '');
    setPriority(task.priority);
    setEstimate(task.estimateMinutes ? String(task.estimateMinutes) : '');
    setDueDate(task.dueDate ?? '');
    setDueTime(task.dueTime ?? '');
    setDueKind(task.dueKind ?? 'unspecified');
    setDueSource(task.dueSource ?? '');
    setPlannedDate(task.plannedDate ?? '');
    setPlannedTime(task.plannedTime ?? '');
    setFlexible(task.planningFlexible ?? true);
    setProjectId(task.projectId ?? '');
    setStageId(task.stageId ?? '');
    setParentTaskId(task.parentTaskId ?? '');
    setDepIds(task.dependencyIds ?? []);
    setBaseVersion(task.version);
    setDraftError('');
  }, [task.id, reloadDraft]);

  const checklist = (state?.checklist ?? []).filter((c) => c.taskId === task.id).sort((a, b) => a.position - b.position);
  const activities = (state?.activities ?? []).filter((a) => a.taskId === task.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const checkDone = checklist.filter((c) => c.done).length;
  const checkPct = checklist.length ? Math.round((checkDone / checklist.length) * 100) : 0;
  const subtasks = (state?.tasks ?? []).filter((t) => t.parentTaskId === task.id && !t.archivedAt);
  const stages = (state?.stages ?? []).filter((s) => s.projectId === projectId);
  const otherTasks = (state?.tasks ?? []).filter((t) => t.id !== task.id && !t.archivedAt);
  const activeProjects = (state?.projects ?? []).filter((p) => !p.archivedAt);

  const saveAll = async () => {
    if (!title.trim()) return;
    setDraftError('');
    const body = { expectedVersion: baseVersion, draft: { title: title.trim(), notes, status, waitingReason: waitingReason.trim(), priority, dueDate: dueDate || null, estimateMinutes: estimate ? Number(estimate) : null, parentTaskId: parentTaskId || null, dependencyIds: depIds, dueKind, dueSource: dueSource.trim(), dueTime: dueTime || null, plannedDate: plannedDate || null, plannedTime: plannedTime || null, planningFlexible: flexible, projectId: projectId || null, stageId: projectId ? stageId || null : null } };
    const payload = JSON.stringify(body);
    if (editAttempt.current?.payload !== payload) editAttempt.current = { payload, id: crypto.randomUUID() };
    const result = await post<{ item: Task }>(`/api/v1/tasks/${task.id}/editor?scope=${task.scope}`, { ...body, operationId: editAttempt.current!.id }, 'Tarefa salva.', { onError: e => { setDraftError(e instanceof Error ? e.message : 'Não foi possível salvar. O rascunho foi preservado.'); void stateQuery.refetch(); } });
    if (result) setBaseVersion(result.item.version);
  };

  return (
    <DialogPrimitive.Root open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          asChild
          aria-modal="true"
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (document.querySelector('[data-floating-popover]')) {
              event.preventDefault();
            }
          }}
          onPointerDownOutside={(event) => {
            if ((event.target as HTMLElement | null)?.closest('[data-floating-popover]')) {
              event.preventDefault();
            }
          }}
          onFocusOutside={(event) => {
            if ((event.target as HTMLElement | null)?.closest('[data-floating-popover]')) {
              event.preventDefault();
            }
          }}
          onCloseAutoFocus={(event) => {
            if (returnFocusRef.current?.isConnected) {
              event.preventDefault();
              returnFocusRef.current.focus();
            }
          }}
        >
          <aside
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[920px] flex-col border-l border-border bg-background text-foreground shadow-2xl focus:outline-none"
            data-testid="drawer-task"
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-mono text-label font-medium uppercase tracking-kicker text-muted-foreground">
                  TAREFA · {statusLabel[task.status].toUpperCase()} · {priorityLabel[task.priority].toUpperCase()}
                </div>
                <DialogPrimitive.Title asChild>
                  <h2 className="break-words text-lg font-semibold leading-snug tracking-tight text-foreground">
                    {task.title}
                  </h2>
                </DialogPrimitive.Title>
              </div>
              <DialogPrimitive.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label={`Fechar tarefa ${task.title}`}
                >
                  <X className="h-4 w-4" />
                </Button>
              </DialogPrimitive.Close>
            </div>

            <div className="border-b border-border px-5 py-2.5">
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
                {(
                  [
                    ['details', 'Detalhes', CalendarClock],
                    ['checklist', `Checklist (${checklist.length})`, ListChecks],
                    ['progress', `Progresso (${activities.length})`, MessageSquarePlus],
                    ['recurrence', 'Recorrência', Repeat],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <Button
                    key={key}
                    type="button"
                    variant={dtab === key ? 'secondary' : 'ghost'}
                    size="sm"
                    className={cn('h-7 gap-1.5 px-2.5 text-xs', dtab === key && 'bg-card text-foreground shadow-xs')}
                    data-active={dtab === key}
                    aria-pressed={dtab === key}
                    onClick={() => setDtab(key)}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {draftError && (
                <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="grid gap-2 text-xs text-foreground">
                    <p>{draftError}</p>
                    <div>
                      <Button type="button" variant="outline" size="sm" className="h-8" disabled={pending || stateQuery.isFetching} onClick={() => void stateQuery.refetch()}>
                        Consultar versão atual sem apagar rascunho
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              )}
              {!pending && task.version !== baseVersion && (
                <Alert role="status" className="border-chart-3/40 bg-chart-3/10">
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs text-foreground">
                    <span>Este registro mudou após a abertura. Seu rascunho foi preservado.</span>
                    <Button type="button" variant="outline" size="sm" className="h-8" disabled={pending} onClick={() => setReloadDraft(v => v + 1)}>
                      Descartar rascunho e carregar versão atual
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              {dtab === 'details' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {task.status === 'completed' ? (
                      <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => void run(reopenCmd(scope, task), 'Tarefa reaberta.')}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reabrir
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 border-chart-2/40 text-chart-2 hover:bg-chart-2/10 hover:text-chart-2"
                        onClick={() => void run(completeCmd(scope, task), 'Tarefa concluída.')}
                        data-testid="button-complete-task-now"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Concluir agora
                      </Button>
                    )}
                    {task.archivedAt ? (
                      <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => void run({ type: 'task.restore', scope, taskId: task.id, expectedVersion: task.version }, 'Tarefa restaurada.')}>
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        Restaurar
                      </Button>
                    ) : (
                      <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => void run({ type: 'task.archive', scope, taskId: task.id, expectedVersion: task.version }, 'Tarefa arquivada.')}>
                        <Archive className="h-3.5 w-3.5" />
                        Arquivar
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 text-destructive hover:text-destructive"
                      onClick={() => setDeleteImpactOpen(true)}
                      data-testid="button-task-delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Excluir
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]" data-testid="task-editor-grid">
                    <Card>
                      <CardContent className="space-y-4 p-4">
                        <Field label="Título *">
                          <Input
                            className="text-base font-medium"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            data-testid="input-task-title"
                          />
                        </Field>

                        <Field label="Conteúdo e notas">
                          <Textarea
                            rows={6}
                            maxLength={10000}
                            value={notes}
                            onChange={event => setNotes(event.target.value)}
                          />
                        </Field>

                        <section className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5" aria-label="Resumo do checklist" data-testid="editor-checklist-summary">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-overline text-foreground">
                              <ListChecks className="h-3.5 w-3.5 text-chart-2" />
                              Checklist
                            </h3>
                            <span className="font-mono text-xs tabular-nums text-muted-foreground">
                              {checkDone}/{checklist.length} · {checkPct}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Progresso do checklist" aria-valuemin={0} aria-valuemax={100} aria-valuenow={checkPct}>
                            <div className="h-full rounded-full bg-chart-2 transition-all" style={{ width: `${checkPct}%` }} />
                          </div>
                          {checklist.slice(0, 4).map((item) => (
                            <div className="flex items-center gap-2.5 text-sm" key={item.id}>
                              <button
                                type="button"
                                data-done={item.done}
                                aria-label={`${item.done ? 'Desmarcar' : 'Marcar'}: ${item.text}`}
                                aria-pressed={item.done}
                                disabled={pending}
                                onClick={() => void run({ type: 'checklist.update', scope, taskId: task.id, expectedVersion: task.version, itemId: item.id, text: item.text, done: !item.done, required: item.required })}
                                className={cn(
                                  'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                                  item.done
                                    ? 'border-chart-2 bg-chart-2 text-background'
                                    : 'border-border bg-card text-transparent hover:border-primary',
                                )}
                              >
                                <Check className="h-2.5 w-2.5" />
                              </button>
                              <span data-done={item.done} className={cn('min-w-0 flex-1 break-words text-xs', item.done && 'line-through text-muted-foreground')}>
                                {item.text}
                              </span>
                            </div>
                          ))}
                          {checklist.length === 0 && (
                            <p className="text-xs text-muted-foreground">Nenhum item. Abra a aba Checklist para adicionar passos.</p>
                          )}
                          {checklist.length > 4 && (
                            <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setDtab('checklist')}>
                              Ver todos os {fmtCount(checklist.length, 'item', 'itens')}
                            </Button>
                          )}
                        </section>

                        <details className="rounded-lg border border-border bg-muted/20 p-3.5" data-testid="editor-more">
                          <summary className="cursor-pointer text-xs font-semibold text-foreground">
                            Subtarefas, dependências e histórico
                          </summary>
                          <div className="mt-3 space-y-4">
                            <section className="space-y-1.5" aria-label="Subtarefas" data-testid="editor-subtasks">
                              <div className="flex items-center justify-between gap-2">
                                <h3 className="text-xs font-semibold text-foreground">Subtarefas</h3>
                                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                                  {subtasks.filter((t) => t.status === 'completed').length}/{subtasks.length}
                                </span>
                              </div>
                              {subtasks.map((t) => (
                                <div className="flex items-center justify-between gap-2 text-xs" key={t.id}>
                                  <span data-done={t.status === 'completed'} className={cn(t.status === 'completed' && 'line-through text-muted-foreground')}>
                                    {t.title}
                                  </span>
                                  <span className="font-mono text-label text-muted-foreground">{statusLabel[t.status]}</span>
                                </div>
                              ))}
                              {subtasks.length === 0 && (
                                <p className="text-xs text-muted-foreground">Nenhuma subtarefa vinculada.</p>
                              )}
                            </section>

                            {otherTasks.length > 0 && (
                              <Field label="Dependências (depende de)">
                                {otherTasks.length > 10 && (
                                  <Input
                                    className="mb-1.5 h-8 text-xs"
                                    value={depQuery}
                                    onChange={(e) => setDepQuery(e.target.value)}
                                    placeholder="Filtrar pré-requisitos..."
                                  />
                                )}
                                <div className="flex flex-wrap gap-1.5">
                                  {otherTasks
                                    .filter((ot) => depIds.includes(ot.id) || !depQuery.trim() || ot.title.toLowerCase().includes(depQuery.trim().toLowerCase()))
                                    .slice(0, 24)
                                    .map((ot) => {
                                      const active = depIds.includes(ot.id);
                                      return (
                                        <Button
                                          key={ot.id}
                                          type="button"
                                          variant={active ? 'default' : 'outline'}
                                          size="sm"
                                          className="h-7 px-2 text-xs"
                                          aria-pressed={active}
                                          onClick={() => setDepIds((prev) => (prev.includes(ot.id) ? prev.filter((x) => x !== ot.id) : [...prev, ot.id]))}
                                        >
                                          {active ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                                          {ot.title}
                                        </Button>
                                      );
                                    })}
                                </div>
                              </Field>
                            )}

                            <section className="space-y-1.5" aria-label="Histórico" data-testid="editor-history">
                              <div className="flex items-center justify-between gap-2">
                                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                  <MessageSquarePlus className="h-3.5 w-3.5 text-chart-4" />
                                  Histórico
                                </h3>
                                <span className="font-mono text-xs tabular-nums text-muted-foreground">{activities.length}</span>
                              </div>
                              {activities.slice(0, 3).map((a) => (
                                <div className="flex items-baseline justify-between gap-2 text-xs" key={a.id}>
                                  <span className="min-w-0 flex-1 break-words text-foreground/90">
                                    {a.kind === 'complete' ? 'Conclusão' : 'Avanço'} · {a.note || 'Sem observação'}
                                  </span>
                                  <small className="shrink-0 font-mono text-micro tabular-nums text-muted-foreground">
                                    {fmtDateTime(a.createdAt)}
                                  </small>
                                </div>
                              ))}
                              {activities.length === 0 && (
                                <p className="text-xs text-muted-foreground">Nenhum registro ainda.</p>
                              )}
                              {activities.length > 3 && (
                                <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setDtab('progress')}>
                                  Ver histórico completo
                                </Button>
                              )}
                            </section>
                          </div>
                        </details>
                      </CardContent>
                    </Card>

                    <aside className="space-y-3.5 rounded-xl border border-border bg-card p-4" aria-label="Propriedades da tarefa" data-testid="editor-properties">
                      <Field label="Situação">
                        <DarkSelect value={status} onChange={(v) => setStatus(v as TaskStatus)} options={statusOptions} />
                      </Field>
                      {status === 'waiting' && (
                        <Field label="Motivo de aguardando">
                          <Input value={waitingReason} onChange={(e) => setWaitingReason(e.target.value)} placeholder="De quem ou do que depende?" />
                        </Field>
                      )}
                      <Field label="Projeto">
                        <DarkSelect
                          value={projectId}
                          onChange={(v) => { setProjectId(v); setStageId(''); }}
                          options={[{ value: '', label: 'Avulsa (sem projeto)' }, ...activeProjects.map((p) => ({ value: p.id, label: p.name }))]}
                        />
                      </Field>
                      <Field label="Etapa do projeto">
                        <DarkSelect
                          disabled={!projectId || stages.length === 0}
                          value={stageId}
                          onChange={setStageId}
                          options={[{ value: '', label: 'Sem etapa' }, ...stages.map((s) => ({ value: s.id, label: s.name }))]}
                        />
                      </Field>
                      <div className="grid grid-cols-2 gap-2.5">
                        <Field label="Prioridade">
                          <DarkSelect value={priority} onChange={(v) => setPriority(v as TaskPriority)} options={priorityOptions} />
                        </Field>
                        <Field label="Duração (min)">
                          <Input type="number" min={1} value={estimate} onChange={(e) => setEstimate(e.target.value)} placeholder="30" />
                        </Field>
                      </div>

                      <div className="grid gap-2.5 rounded-lg border border-border bg-muted/25 p-3" role="group" aria-label="Planejamento interno">
                        <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                          PLANEJADO (interno)
                        </div>
                        <div className="grid gap-2">
                          <Field label="Data planejada"><DatePicker value={plannedDate} onChange={setPlannedDate} /></Field>
                          <Field label="Horário"><TimePicker value={plannedTime} onChange={setPlannedTime} /></Field>
                        </div>
                        <Checkbox checked={flexible} onChange={setFlexible} label="Planejamento flexível" />
                      </div>

                      <div className="grid gap-2.5 rounded-lg border border-border bg-muted/25 p-3" role="group" aria-label="Prazo">
                        <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                          PRAZO (compromisso externo ou meta)
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Field label="Prazo"><DatePicker value={dueDate} onChange={setDueDate} /></Field>
                          <Field label="Horário do prazo"><TimePicker value={dueTime} onChange={setDueTime} /></Field>
                        </div>
                        <Field label="Natureza do prazo">
                          <DarkSelect value={dueKind} onChange={(v) => setDueKind(v as TaskDueKind)} options={dueKindOptions} />
                        </Field>
                        {dueKind === 'external' && (
                          <Field label="Origem do prazo externo">
                            <Input value={dueSource} onChange={(e) => setDueSource(e.target.value)} placeholder="Ex.: Cliente, prova, boleto, contrato" />
                          </Field>
                        )}
                      </div>

                      <Field label="Tarefa principal (subtarefa de)">
                        <DarkSelect
                          value={parentTaskId}
                          onChange={setParentTaskId}
                          options={[{ value: '', label: 'Nenhuma' }, ...otherTasks.map((t) => ({ value: t.id, label: t.title }))]}
                        />
                      </Field>
                      <p className="text-xs text-muted-foreground">Recorrência: aba Recorrência.</p>
                    </aside>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
                    <span className="text-xs text-muted-foreground" aria-live="polite">
                      {pending ? 'Salvando…' : 'Alterações só são confirmadas após salvar.'}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      className="h-9"
                      disabled={pending || !title.trim()}
                      onClick={() => void saveAll()}
                      data-testid="button-save-task-details"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Salvar tarefa
                    </Button>
                  </div>
                </div>
              )}

              {dtab === 'checklist' && (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
                    <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                      <ListChecks className="h-4 w-4 text-chart-2" />
                      Checklist da tarefa
                    </CardTitle>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {checklist.filter((c) => c.done).length}/{checklist.length}
                    </span>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-2">
                      {checklist.map((item) => (
                        <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-muted/20 p-3" key={item.id}>
                          <button
                            type="button"
                            data-done={item.done}
                            aria-label={`${item.done ? 'Desmarcar' : 'Marcar'}: ${item.text}`}
                            aria-pressed={item.done}
                            onClick={() => void run({ type: 'checklist.update', scope, taskId: task.id, expectedVersion: task.version, itemId: item.id, text: item.text, done: !item.done, required: item.required })}
                            className={cn(
                              'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors',
                              item.done
                                ? 'border-chart-2 bg-chart-2 text-background'
                                : 'border-border bg-card text-transparent hover:border-primary',
                            )}
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className={cn('break-words text-sm text-foreground', item.done && 'line-through opacity-60')}>
                              {item.text}
                            </div>
                            {item.required && (
                              <div className="text-xs text-muted-foreground">Item obrigatório para concluir</div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 text-xs"
                              onClick={() => void run({ type: 'checklist.convert', scope, taskId: task.id, expectedVersion: task.version, itemId: item.id, dueDate: task.dueDate }, 'Convertido em subtarefa.')}
                              title="Converter em subtarefa independente"
                            >
                              Virar subtarefa
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              onClick={() => { setDeleteCheck(item); setDeleteCheckError(''); }}
                              aria-label={`Excluir permanentemente: ${item.text}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      ))}
                      {checklist.length === 0 && (
                        <p className="text-sm text-muted-foreground">Nenhum item no checklist.</p>
                      )}
                    </div>
                    <div className="grid gap-2.5">
                      <div className="flex flex-wrap gap-2">
                        <Input
                          className="min-w-[200px] flex-1"
                          aria-label="Novo item do checklist"
                          value={newCheck}
                          onChange={(e) => setNewCheck(e.target.value)}
                          placeholder="Novo passo do checklist..."
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && newCheck.trim())
                              void run({ type: 'checklist.create', scope, taskId: task.id, expectedVersion: task.version, text: newCheck.trim(), required: newCheckReq }, 'Item adicionado.').then((r) => r && setNewCheck(''));
                          }}
                        />
                        <Button
                          type="button"
                          size="sm"
                          className="h-9"
                          disabled={!newCheck.trim() || pending}
                          onClick={async () => {
                            if (await run({ type: 'checklist.create', scope, taskId: task.id, expectedVersion: task.version, text: newCheck.trim(), required: newCheckReq }, 'Item adicionado.')) setNewCheck('');
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Adicionar
                        </Button>
                      </div>
                      <Checkbox checked={newCheckReq} onChange={setNewCheckReq} label="Obrigatório (bloqueia conclusão até ser marcado)" />
                    </div>
                  </CardContent>
                </Card>
              )}

              {dtab === 'progress' && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                      <MessageSquarePlus className="h-4 w-4 text-chart-4" />
                      Registrar avanço ou conclusão
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <Textarea
                      rows={3}
                      aria-label="Progresso, bloqueio ou evidência"
                      value={progNote}
                      onChange={(e) => setProgNote(e.target.value)}
                      placeholder="Descreva o progresso realizado, bloqueios ou evidência de conclusão..."
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9"
                        disabled={!progNote.trim() || pending}
                        onClick={async () => {
                          if (await run({ type: 'task.progress', scope, taskId: task.id, expectedVersion: task.version, kind: 'progress', note: progNote.trim() }, 'Avanço registrado.')) setProgNote('');
                        }}
                      >
                        Registrar avanço
                      </Button>
                      {task.status !== 'completed' && (
                        <Button
                          type="button"
                          size="sm"
                          className="h-9"
                          disabled={pending}
                          onClick={async () => {
                            if (await run({ type: 'task.progress', scope, taskId: task.id, expectedVersion: task.version, kind: 'complete', note: progNote.trim(), resolveChecklist: true }, 'Tarefa concluída com nota.')) setProgNote('');
                          }}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Concluir com nota
                        </Button>
                      )}
                    </div>
                    <div className="grid gap-2">
                      {activities.map((a) => (
                        <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/20 p-3" key={a.id}>
                          <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', a.kind === 'complete' ? 'bg-chart-2' : 'bg-chart-4')} />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-foreground">
                              {a.kind === 'complete' ? 'Conclusão' : 'Avanço'}
                            </div>
                            <div className="mt-0.5 break-words text-xs text-muted-foreground">
                              {a.note || 'Sem observação'} · <span className="font-mono tabular-nums">{fmtDateTime(a.createdAt)}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                      {activities.length === 0 && (
                        <p className="text-sm text-muted-foreground">Nenhum registro de progresso ainda.</p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}

              {dtab === 'recurrence' && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                      <Repeat className="h-4 w-4 text-primary" />
                      Recorrência da tarefa
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {existingRec ? (
                      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/20 p-3.5">
                        <Repeat className="h-4 w-4 shrink-0 text-primary" />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-foreground">
                            A cada {fmtCount(
                              existingRec.rule.interval,
                              existingRec.rule.unit === 'day'
                                ? 'dia'
                                : existingRec.rule.unit === 'week'
                                  ? 'semana'
                                  : existingRec.rule.unit === 'month'
                                    ? 'mês'
                                    : 'ano',
                              existingRec.rule.unit === 'day'
                                ? 'dias'
                                : existingRec.rule.unit === 'week'
                                  ? 'semanas'
                                  : existingRec.rule.unit === 'month'
                                    ? 'meses'
                                    : 'anos',
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Modo: {existingRec.rule.mode === 'calendar' ? 'Por calendário' : 'Após conclusão'} · Estado: {({ active: 'Ativa', paused: 'Pausada', ended: 'Encerrada', completed: 'Concluída', cancelled: 'Cancelada' } as Record<string, string>)[existingRec.status] ?? existingRec.status} · {existingRec.generation} geradas
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {existingRec.status === 'active' ? (
                            <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => void run({ type: 'task.recurrence.pause', scope, recurrenceId: existingRec.id, expectedVersion: existingRec.version }, 'Recorrência pausada.')}>Pausar</Button>
                          ) : existingRec.status === 'paused' ? (
                            <Button type="button" size="sm" className="h-8" onClick={() => void run({ type: 'task.recurrence.resume', scope, recurrenceId: existingRec.id, expectedVersion: existingRec.version }, 'Recorrência retomada.')}>Retomar</Button>
                          ) : null}
                          <Button type="button" variant="outline" size="sm" className="h-8 text-destructive hover:text-destructive" onClick={() => void run({ type: 'task.recurrence.end', scope, recurrenceId: existingRec.id, expectedVersion: existingRec.version }, 'Recorrência encerrada.')}>Encerrar</Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <Field label="Modo">
                            <DarkSelect
                              value={recMode}
                              onChange={(v) => setRecMode(v as TaskRecurrenceMode)}
                              options={[
                                { value: 'calendar', label: 'Por calendário' },
                                { value: 'after_completion', label: 'Após conclusão' },
                              ]}
                            />
                          </Field>
                          <Field label="A cada">
                            <Input type="number" min={1} value={recInterval} onChange={(e) => setRecInterval(e.target.value)} />
                          </Field>
                          <Field label="Unidade">
                            <DarkSelect
                              value={recUnit}
                              onChange={(v) => setRecUnit(v as TaskRecurrenceUnit)}
                              options={[
                                { value: 'day', label: 'Dia' },
                                { value: 'week', label: 'Semana' },
                                { value: 'month', label: 'Mês' },
                                { value: 'year', label: 'Ano' },
                              ]}
                            />
                          </Field>
                        </div>
                        <Field label="Repetir até (opcional)">
                          <DatePicker value={recUntil} onChange={setRecUntil} />
                        </Field>
                        <div>
                          <Button
                            type="button"
                            size="sm"
                            className="h-9"
                            disabled={pending}
                            onClick={() => void run({
                              type: 'task.recurrence.set',
                              scope,
                              taskId: task.id,
                              expectedVersion: task.version,
                              rule: { mode: recMode, unit: recUnit, interval: Math.max(1, Number(recInterval) || 1), weekdays: [] },
                              exceptions: [],
                              untilDate: recUntil || null,
                              maxOccurrences: null,
                            }, 'Recorrência configurada.')}
                          >
                            <Repeat className="h-3.5 w-3.5" />
                            Ativar recorrência
                          </Button>
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          </aside>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>

      <Modal
        open={!!deleteCheck}
        onClose={() => { if (!pending) setDeleteCheck(null); }}
        title="Excluir item permanentemente"
        kicker="Checklist · Sem restauração"
        footer={
          <>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setDeleteCheck(null)}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={async () => {
                if (!deleteCheck) return;
                setDeleteCheckError('');
                const result = await run({ type: 'checklist.delete', scope, taskId: task.id, expectedVersion: task.version, itemId: deleteCheck.id }, 'Item excluído permanentemente.', { onError: error => setDeleteCheckError(error instanceof Error ? error.message : 'Não foi possível excluir o item.') });
                if (result) setDeleteCheck(null);
              }}
            >
              Confirmar exclusão permanente
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted-foreground">
          O item “<strong className="text-foreground">{deleteCheck?.text}</strong>” será removido permanentemente. Ele não será enviado à lixeira.
        </p>
        {deleteCheckError && (
          <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="text-xs text-foreground">{deleteCheckError}</AlertDescription>
          </Alert>
        )}
      </Modal>
      <DeletionImpactDialog
        open={deleteImpactOpen}
        onOpenChange={setDeleteImpactOpen}
        scope={scope}
        entity="task"
        entityId={task.id}
        busy={pending}
        onArchive={async (preview) => {
          if (await run({ type: 'task.archive', scope, taskId: task.id, expectedVersion: preview.version }, 'Tarefa arquivada.')) {
            setDeleteImpactOpen(false);
          }
        }}
        onConfirmDelete={async (preview) => {
          if (await run({
            type: 'task.delete',
            scope,
            taskId: task.id,
            expectedVersion: preview.version,
            ...(preview.requiresCascade ? { cascade: true } : {}),
          }, 'Tarefa enviada para a Lixeira.')) {
            setDeleteImpactOpen(false);
            onClose();
          }
        }}
      />
    </DialogPrimitive.Root>
  );
}

const followupUnitLabel: Record<FollowupUnit, [string, string]> = {
  hours: ['hora', 'horas'],
  days: ['dia', 'dias'],
  weeks: ['semana', 'semanas'],
  months: ['mês', 'meses'],
};
const followupModeLabel: Record<FollowupMode, string> = {
  after_contact: 'Após último contato',
  fixed: 'Série fixa no calendário',
  date: 'Data única',
};
const followupActionLabel: Record<FollowupCheckAction, string> = {
  verified: 'Verificado',
  waiting: 'Ainda aguardando',
  remind_later: 'Lembrar depois',
  postpone: 'Adiar para data',
  skip: 'Pular ocorrência',
  pause: 'Pausar acompanhamento',
  resolve: 'Resolver assunto',
};

function Followups({ newSignal = 0 }: { newSignal?: number }) {
  const { scope, state, run, pending } = useV1();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (newSignal > 0) setOpen(true);
  }, [newSignal]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'open' | 'active' | 'paused' | 'resolved' | 'all'>('open');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [f, setF] = useState({
    title: '',
    projectId: '',
    responsible: '',
    contact: '',
    nextStep: '',
    intervalValue: '7',
    intervalUnit: 'days' as FollowupUnit,
    recurrenceMode: 'after_contact' as FollowupMode,
    next: isoDate(addDays(new Date(), 7)),
    nextTime: '',
    externalDue: '',
  });
  const allFollowups = state?.followups ?? [];
  const activeCount = allFollowups.filter((x) => x.status !== 'resolved').length;
  const resolvedCount = allFollowups.filter((x) => x.status === 'resolved').length;
  const today = isoDate();

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return allFollowups
      .filter((x) =>
        statusFilter === 'all'
          ? true
          : statusFilter === 'open'
            ? x.status !== 'resolved'
            : x.status === statusFilter,
      )
      .filter((x) => {
        if (!term) return true;
        return `${x.title} ${x.responsible ?? ''} ${x.contact ?? ''} ${x.nextStep ?? ''}`.toLowerCase().includes(term);
      })
      .sort((a, b) => a.nextCheckDate.localeCompare(b.nextCheckDate));
  }, [allFollowups, statusFilter, q]);

  useEffect(() => {
    setPage(0);
  }, [statusFilter, q, scope]);

  const PAGE_SIZE = 20;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const selected = allFollowups.find((x) => x.id === selectedId) ?? null;

  const create = async () => {
    const intervalValue = Math.max(1, Number(f.intervalValue) || 7);
    const intervalDays =
      f.intervalUnit === 'hours'
        ? Math.max(1, Math.ceil(intervalValue / 24))
        : f.intervalUnit === 'weeks'
          ? intervalValue * 7
          : f.intervalUnit === 'months'
            ? intervalValue * 30
            : intervalValue;
    const r = await run({
      type: 'followup.create',
      scope,
      title: f.title.trim(),
      projectId: f.projectId || null,
      intervalDays,
      intervalUnit: f.intervalUnit,
      intervalValue,
      recurrenceMode: f.recurrenceMode,
      nextCheckDate: f.next,
      nextCheckTime: f.nextTime || null,
      externalDueDate: f.externalDue || null,
      responsible: f.responsible.trim(),
      contact: f.contact.trim(),
      nextStep: f.nextStep.trim(),
    }, 'Acompanhamento criado.');
    if (r) {
      setOpen(false);
      setF({
        ...f,
        title: '',
        responsible: '',
        contact: '',
        nextStep: '',
        externalDue: '',
        nextTime: '',
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/40 p-1">
          {(
            [
              ['open', `Em aberto (${activeCount})`],
              ['active', 'Ativos'],
              ['paused', 'Pausados'],
              ['resolved', `Resolvidos (${resolvedCount})`],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              variant={statusFilter === key ? 'secondary' : 'ghost'}
              size="sm"
              className={cn('h-7 px-2.5 text-xs', statusFilter === key && 'bg-card text-foreground shadow-xs')}
              data-active={statusFilter === key}
              onClick={() => setStatusFilter(key)}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-9 pl-8"
            aria-label="Buscar acompanhamento por assunto, responsável ou contato"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar assunto, responsável, contato ou próximo passo..."
            data-testid="input-search-followups"
          />
        </div>
        <Button type="button" size="sm" className="h-9" onClick={() => setOpen(true)} data-testid="button-new-followup">
          <Plus className="h-3.5 w-3.5" />
          Novo acompanhamento
        </Button>
      </div>

      {paged.length === 0 ? (
        <Empty
          icon={<RefreshCcw className="h-4 w-4" />}
          title="Nada em acompanhamento"
          action={
            <Button type="button" size="sm" onClick={() => setOpen(true)} data-testid="button-new-followup-empty">
              <Plus className="h-3.5 w-3.5" />
              Novo acompanhamento
            </Button>
          }
        >
          Acompanhe pendências com responsáveis, contatos, próximos passos e checagens periódicas.
        </Empty>
      ) : (
        <>
          <div className="grid gap-2.5">
            {paged.map((x) => (
              <div
                className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3"
                key={x.id}
                data-testid={`row-followup-${x.id}`}
              >
                <RefreshCcw
                  className={cn(
                    'h-4 w-4 shrink-0',
                    x.status === 'resolved'
                      ? 'text-chart-2'
                      : x.nextCheckDate <= today
                        ? 'text-chart-3'
                        : 'text-chart-4',
                  )}
                />
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                  onClick={() => setSelectedId(x.id)}
                  data-testid={`button-open-followup-${x.id}`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-words text-sm font-medium leading-snug text-foreground">
                      {x.title}
                    </span>
                    {x.status === 'active' && x.nextCheckDate <= today && (
                      <ToneBadge tone="gold">Hoje</ToneBadge>
                    )}
                    {x.status === 'paused' && <ToneBadge tone="neutral">Pausado</ToneBadge>}
                    {x.status === 'resolved' && <ToneBadge tone="mint">Resolvido</ToneBadge>}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Próxima checagem{' '}
                    <span className="font-mono tabular-nums">
                      {fmtDate(x.nextCheckDate)}{x.nextCheckTime ? ` ${x.nextCheckTime}` : ''}
                    </span>{' '}
                    · a cada {fmtCount(
                      x.intervalValue ?? x.intervalDays,
                      ...followupUnitLabel[x.intervalUnit ?? 'days'],
                    )}
                    {x.responsible ? ` · resp.: ${x.responsible}` : ''}
                    {x.contact ? ` (${x.contact})` : ''}
                    {x.nextStep ? ` · próximo: ${x.nextStep}` : ''}
                    {x.externalDueDate ? ` · prazo externo ${fmtDate(x.externalDueDate)}` : ''}
                  </div>
                </button>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {x.status === 'active' && (
                    <Button
                      type="button"
                      size="sm"
                      className="h-8"
                      onClick={() => void run({ type: 'followup.check', scope, followupId: x.id, expectedVersion: x.version, action: 'verified', note: '', until: null, untilTime: null }, 'Check-in registrado.')}
                      data-testid={`button-checkin-${x.id}`}
                    >
                      <Check className="h-3 w-3" />
                      Check-in
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    onClick={() => setSelectedId(x.id)}
                    data-testid={`button-detail-followup-${x.id}`}
                  >
                    Detalhes
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                    onClick={() => void run({ type: 'followup.delete', scope, followupId: x.id, expectedVersion: x.version }, 'Acompanhamento removido.')}
                    aria-label="Remover"
                    data-testid={`button-delete-followup-${x.id}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                Mostrando {page * PAGE_SIZE + 1}–{Math.min(filtered.length, (page + 1) * PAGE_SIZE)} de {filtered.length}
              </span>
              <Button type="button" variant="outline" size="sm" className="h-8" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
              <Button type="button" variant="outline" size="sm" className="h-8" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>Próxima</Button>
            </div>
          )}
        </>
      )}

      {selected && <FollowupDrawer followup={selected} onClose={() => setSelectedId(null)} />}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        kicker="Acompanhamento"
        title="Novo acompanhamento"
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="button" disabled={!f.title.trim() || pending} onClick={create} data-testid="button-submit-followup">Criar</Button>
          </>
        }
      >
        <Field label="O que acompanhar *">
          <Input autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Retorno do fornecedor" data-testid="input-followup-title" />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Responsável">
            <Input value={f.responsible} onChange={(e) => setF({ ...f, responsible: e.target.value })} placeholder="Nome ou equipe" data-testid="input-followup-responsible" />
          </Field>
          <Field label="Contato">
            <Input value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} placeholder="Email, WhatsApp, canal..." data-testid="input-followup-contact" />
          </Field>
        </div>
        <Field label="Próximo passo esperado">
          <Input value={f.nextStep} onChange={(e) => setF({ ...f, nextStep: e.target.value })} placeholder="Ex.: Validar orçamento atualizado e aprovar envio" data-testid="input-followup-next-step" />
        </Field>
        <Field label="Projeto">
          <DarkSelect
            value={f.projectId}
            onChange={(v) => setF({ ...f, projectId: v })}
            options={[{ value: '', label: 'Sem projeto' }, ...(state?.projects ?? []).filter((p) => !p.archivedAt).map((p) => ({ value: p.id, label: p.name }))]}
            testId="select-followup-project"
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="A cada">
            <Input type="number" min={1} value={f.intervalValue} onChange={(e) => setF({ ...f, intervalValue: e.target.value })} data-testid="input-followup-interval" />
          </Field>
          <Field label="Unidade">
            <DarkSelect
              value={f.intervalUnit}
              onChange={(v) => setF({ ...f, intervalUnit: v as FollowupUnit })}
              options={[
                { value: 'hours', label: 'Hora' },
                { value: 'days', label: 'Dia' },
                { value: 'weeks', label: 'Semana' },
                { value: 'months', label: 'Mês' },
              ]}
            />
          </Field>
          <Field label="Modo">
            <DarkSelect
              value={f.recurrenceMode}
              onChange={(v) => setF({ ...f, recurrenceMode: v as FollowupMode })}
              options={[
                { value: 'after_contact', label: 'Após contato' },
                { value: 'fixed', label: 'Calendário fixo' },
                { value: 'date', label: 'Data única' },
              ]}
            />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Primeira checagem"><DatePicker value={f.next} onChange={(v) => setF({ ...f, next: v })} clearable={false} testId="input-followup-next" /></Field>
          <Field label="Horário (opcional)"><TimePicker value={f.nextTime} onChange={(v) => setF({ ...f, nextTime: v })} /></Field>
          <Field label="Prazo externo final"><DatePicker value={f.externalDue} onChange={(v) => setF({ ...f, externalDue: v })} /></Field>
        </div>
      </Modal>
    </div>
  );
}

function FollowupDrawer({ followup, onClose }: { followup: Followup; onClose: () => void }) {
  const { scope, state, run, pending } = useV1();
  const checks = useV1Query<{ items: FollowupCheckRecord[] }>(`/api/v1/followup-checks?scope=${scope}&followupId=${followup.id}`);
  const [title, setTitle] = useState(followup.title);
  const [projectId, setProjectId] = useState(followup.projectId ?? '');
  const [responsible, setResponsible] = useState(followup.responsible ?? '');
  const [contact, setContact] = useState(followup.contact ?? '');
  const [nextStep, setNextStep] = useState(followup.nextStep ?? '');
  const [intervalValue, setIntervalValue] = useState(String(followup.intervalValue ?? followup.intervalDays));
  const [intervalUnit, setIntervalUnit] = useState<FollowupUnit>(followup.intervalUnit ?? 'days');
  const [recurrenceMode, setRecurrenceMode] = useState<FollowupMode>(followup.recurrenceMode ?? 'after_contact');
  const [nextCheckDate, setNextCheckDate] = useState(followup.nextCheckDate);
  const [nextCheckTime, setNextCheckTime] = useState(followup.nextCheckTime ?? '');
  const [externalDueDate, setExternalDueDate] = useState(followup.externalDueDate ?? '');
  const [status, setStatus] = useState<FollowupStatus>(followup.status);
  const [checkAction, setCheckAction] = useState<FollowupCheckAction>('verified');
  const [checkNote, setCheckNote] = useState('');
  const [checkUntil, setCheckUntil] = useState('');
  const [checkUntilTime, setCheckUntilTime] = useState('');

  useEffect(() => {
    setTitle(followup.title);
    setProjectId(followup.projectId ?? '');
    setResponsible(followup.responsible ?? '');
    setContact(followup.contact ?? '');
    setNextStep(followup.nextStep ?? '');
    setIntervalValue(String(followup.intervalValue ?? followup.intervalDays));
    setIntervalUnit(followup.intervalUnit ?? 'days');
    setRecurrenceMode(followup.recurrenceMode ?? 'after_contact');
    setNextCheckDate(followup.nextCheckDate);
    setNextCheckTime(followup.nextCheckTime ?? '');
    setExternalDueDate(followup.externalDueDate ?? '');
    setStatus(followup.status);
  }, [followup]);

  const save = async () => {
    if (!title.trim()) return;
    const val = Math.max(1, Number(intervalValue) || 7);
    const intervalDays =
      intervalUnit === 'hours'
        ? Math.max(1, Math.ceil(val / 24))
        : intervalUnit === 'weeks'
          ? val * 7
          : intervalUnit === 'months'
            ? val * 30
            : val;
    await run({
      type: 'followup.update',
      scope,
      followupId: followup.id,
      expectedVersion: followup.version,
      title: title.trim(),
      projectId: projectId || null,
      intervalDays,
      intervalUnit,
      intervalValue: val,
      recurrenceMode,
      nextCheckDate,
      nextCheckTime: nextCheckTime || null,
      externalDueDate: externalDueDate || null,
      responsible: responsible.trim(),
      contact: contact.trim(),
      nextStep: nextStep.trim(),
      status,
    }, 'Acompanhamento atualizado.');
  };

  const applyCheck = async () => {
    const r = await run({
      type: 'followup.check',
      scope,
      followupId: followup.id,
      expectedVersion: followup.version,
      action: checkAction,
      note: checkNote.trim(),
      until: checkUntil || null,
      untilTime: checkUntil && checkUntilTime ? checkUntilTime : null,
    }, `Decisão registrada: ${followupActionLabel[checkAction]}.`);
    if (r) {
      setCheckNote('');
      setCheckUntil('');
      setCheckUntilTime('');
      void checks.refetch();
    }
  };

  return (
    <DialogPrimitive.Root open onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          asChild
          aria-modal="true"
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (document.querySelector('[data-floating-popover]')) {
              event.preventDefault();
            }
          }}
          onPointerDownOutside={(event) => {
            if ((event.target as HTMLElement | null)?.closest('[data-floating-popover]')) {
              event.preventDefault();
            }
          }}
          onFocusOutside={(event) => {
            if ((event.target as HTMLElement | null)?.closest('[data-floating-popover]')) {
              event.preventDefault();
            }
          }}
        >
          <aside
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[680px] flex-col border-l border-border bg-background text-foreground shadow-2xl focus:outline-none"
            data-testid="drawer-followup"
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-mono text-label font-medium uppercase tracking-kicker text-muted-foreground">
                  ACOMPANHAMENTO · {({ active: 'ATIVO', paused: 'PAUSADO', resolved: 'RESOLVIDO' } as Record<string, string>)[followup.status] ?? followup.status.toUpperCase()} · {followupModeLabel[followup.recurrenceMode ?? 'after_contact']}
                </div>
                <DialogPrimitive.Title asChild>
                  <h2 className="break-words text-lg font-semibold leading-snug tracking-tight text-foreground">
                    {followup.title}
                  </h2>
                </DialogPrimitive.Title>
              </div>
              <DialogPrimitive.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label={`Fechar acompanhamento ${followup.title}`}
                >
                  <X className="h-4 w-4" />
                </Button>
              </DialogPrimitive.Close>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {followup.status !== 'resolved' && (
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                      <RefreshCcw className="h-4 w-4 text-chart-3" />
                      Registrar decisão na checagem
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Ação">
                        <DarkSelect
                          value={checkAction}
                          onChange={(v) => setCheckAction(v as FollowupCheckAction)}
                          options={(Object.keys(followupActionLabel) as FollowupCheckAction[]).map((k) => ({ value: k, label: followupActionLabel[k] }))}
                        />
                      </Field>
                      <Field label="Nova data (opcional / adiar)">
                        <DatePicker value={checkUntil} onChange={setCheckUntil} />
                      </Field>
                    </div>
                    {checkUntil && (
                      <Field label="Horário da nova checagem">
                        <TimePicker value={checkUntilTime} onChange={setCheckUntilTime} />
                      </Field>
                    )}
                    <Field label="Observação">
                      <Input value={checkNote} onChange={(e) => setCheckNote(e.target.value)} placeholder="Resumo do contato ou retorno obtido..." />
                    </Field>
                    <div className="flex justify-end">
                      <Button type="button" size="sm" className="h-9" disabled={pending} onClick={() => void applyCheck()} data-testid="button-apply-followup-check">
                        <Check className="h-3.5 w-3.5" />
                        Aplicar decisão
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold">Detalhes, responsável e próximo passo</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Field label="Assunto *"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Responsável"><Input value={responsible} onChange={(e) => setResponsible(e.target.value)} /></Field>
                    <Field label="Contato"><Input value={contact} onChange={(e) => setContact(e.target.value)} /></Field>
                  </div>
                  <Field label="Próximo passo"><Textarea rows={2} value={nextStep} onChange={(e) => setNextStep(e.target.value)} /></Field>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Projeto">
                      <DarkSelect
                        value={projectId}
                        onChange={setProjectId}
                        options={[{ value: '', label: 'Sem projeto' }, ...(state?.projects ?? []).filter((p) => !p.archivedAt).map((p) => ({ value: p.id, label: p.name }))]}
                      />
                    </Field>
                    <Field label="Situação">
                      <DarkSelect
                        value={status}
                        onChange={(v) => setStatus(v as FollowupStatus)}
                        options={[
                          { value: 'active', label: 'Ativo' },
                          { value: 'paused', label: 'Pausado' },
                          { value: 'resolved', label: 'Resolvido' },
                        ]}
                      />
                    </Field>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Field label="A cada"><Input type="number" min={1} value={intervalValue} onChange={(e) => setIntervalValue(e.target.value)} /></Field>
                    <Field label="Unidade">
                      <DarkSelect
                        value={intervalUnit}
                        onChange={(v) => setIntervalUnit(v as FollowupUnit)}
                        options={[
                          { value: 'hours', label: 'Hora' },
                          { value: 'days', label: 'Dia' },
                          { value: 'weeks', label: 'Semana' },
                          { value: 'months', label: 'Mês' },
                        ]}
                      />
                    </Field>
                    <Field label="Modo">
                      <DarkSelect
                        value={recurrenceMode}
                        onChange={(v) => setRecurrenceMode(v as FollowupMode)}
                        options={[
                          { value: 'after_contact', label: 'Após contato' },
                          { value: 'fixed', label: 'Calendário fixo' },
                          { value: 'date', label: 'Data única' },
                        ]}
                      />
                    </Field>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Field label="Próxima checagem"><DatePicker value={nextCheckDate} onChange={setNextCheckDate} clearable={false} /></Field>
                    <Field label="Horário"><TimePicker value={nextCheckTime} onChange={setNextCheckTime} /></Field>
                    <Field label="Prazo externo"><DatePicker value={externalDueDate} onChange={setExternalDueDate} /></Field>
                  </div>
                  <div className="flex justify-end pt-1">
                    <Button type="button" size="sm" className="h-9" disabled={pending || !title.trim()} onClick={() => void save()} data-testid="button-save-followup">
                      <Save className="h-3.5 w-3.5" />
                      Salvar acompanhamento
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold">Histórico de checagens</CardTitle>
                </CardHeader>
                <CardContent>
                  {checks.isLoading ? (
                    <Skeleton rows={2} h={28} />
                  ) : (checks.data?.items ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nenhuma checagem registrada ainda.</p>
                  ) : (
                    <div className="grid gap-2">
                      {(checks.data?.items ?? []).map((c) => (
                        <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/20 p-3" key={c.id}>
                          <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', c.action === 'resolve' || c.action === 'verified' ? 'bg-chart-2' : 'bg-chart-3')} />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-foreground">
                              {followupActionLabel[c.action]} · <span className="font-mono tabular-nums">{fmtDate(c.actualDate)}</span>
                            </div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {c.scheduledDate ? `Previsto ${fmtDate(c.scheduledDate)} · ` : ''}
                              {c.note || 'Sem observação'}
                              {c.untilDate ? ` · próximo em ${fmtDate(c.untilDate)}` : ''}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </aside>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
