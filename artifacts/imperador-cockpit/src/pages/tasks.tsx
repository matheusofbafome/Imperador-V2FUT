import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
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
import type {
  Command,
  Followup,
  FollowupCheckAction,
  FollowupCheckRecord,
  FollowupMode,
  FollowupStatus,
  FollowupUnit,
  Task,
  TaskDueKind,
  TaskPriority,
  TaskRecurrenceMode,
  TaskRecurrenceUnit,
  TaskStatus,
} from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { TaskBatchReview } from '@/components/task-batch-review';
import { KanbanDropColumn, KanbanGrip, TaskKanbanDnd } from '@/components/task-kanban-dnd';
import { completeCmd, reopenCmd, sortQueue, taskWhen } from '@/lib/tasks';
import { addDays, fmtDate, fmtDateTime, fmtMinutes, isoDate } from '@/lib/v1-api';
import { Checkbox, DarkSelect, DatePicker, Empty, ErrorState, Field, Modal, PageHead, Skeleton, TimePicker, priorityLabel, statusLabel } from '@/components/kit';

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
  const [sortBy, setSortBy] = useState<'queue' | 'dueDate' | 'plannedDate' | 'updatedAt' | 'title'>('queue');
  const [page, setPage] = useState(0);
  const [q, setQ] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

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
        .filter((t) => t.title.toLowerCase().includes(q.toLowerCase())),
    [state, collection, projectFilter, priorityFilter, q],
  );

  const base = useMemo(
    () => commonFiltered.filter((t) => (status === 'archived' ? !!t.archivedAt : !t.archivedAt)),
    [commonFiltered, status],
  );
  // Kanban nunca mistura tarefas arquivadas, mesmo se a Lista estiver no filtro "Arquivadas".
  const kanbanBase = useMemo(() => commonFiltered.filter((t) => !t.archivedAt), [commonFiltered]);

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

  useEffect(() => {
    setPage(0);
  }, [collection, status, projectFilter, priorityFilter, q, sortBy, scope]);

  const PAGE_SIZE = 25;
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const pagedList = list.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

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
  const projectSelectOptions = [{ value: '', label: 'Avulsa (sem projeto)' }, ...activeProjects.map((p) => ({ value: p.id, label: p.name }))];
  const parentTaskOptions = [
    { value: '', label: 'Nenhuma' },
    ...(state?.tasks ?? [])
      .filter((t) => !t.archivedAt && t.status !== 'completed' && t.status !== 'cancelled')
      .map((t) => ({ value: t.id, label: t.title })),
  ];

  return (
    <>
      <PageHead
        kicker="Ambiente · Tarefas"
        title="Tarefas"
        sub={`${(state?.tasks ?? []).filter((t) => t.status !== 'completed' && t.status !== 'cancelled' && !t.archivedAt).length} abertas · clique em qualquer tarefa para checklist, planejamento, recorrência e progresso.`}
      >
        {lastBatch && (
          <button className="c-secondary" disabled={pending} onClick={() => void run({ type: 'task.batch.undo', scope, batchId: lastBatch.id, expectedVersion: lastBatch.version }, 'Último lote desfeito.')}>
            <Undo2 size={13} /> Desfazer lote
          </button>
        )}
        <button className="c-secondary" aria-pressed={selecting} onClick={() => { setSelecting((s) => !s); setSelectedIds([]); }} data-testid="button-toggle-batch">
          <CheckSquare size={13} /> {selecting ? 'Sair da seleção' : 'Selecionar em lote'}
        </button>
        {view === 'followups' ? (
          <button className="c-primary" onClick={() => setNewFollowupSignal((n) => n + 1)} data-testid="button-header-new-followup">
            <Plus size={14} /> Novo acompanhamento
          </button>
        ) : (
          <button className="c-primary" onClick={() => setCreating(true)} data-testid="button-new-task">
            <Plus size={14} /> Nova tarefa
          </button>
        )}
      </PageHead>

      <div className="c-tabs">
        <button data-active={view === 'list'} aria-pressed={view === 'list'} onClick={() => setView('list')} data-testid="tab-list"><List size={13} style={{ display: 'inline', marginRight: 6 }} />Lista</button>
        <button data-active={view === 'kanban'} aria-pressed={view === 'kanban'} onClick={() => setView('kanban')} data-testid="tab-kanban"><Columns3 size={13} style={{ display: 'inline', marginRight: 6 }} />Quadro Kanban</button>
        <button data-active={view === 'followups'} aria-pressed={view === 'followups'} onClick={() => setView('followups')} data-testid="tab-followups"><RefreshCcw size={13} style={{ display: 'inline', marginRight: 6 }} />Acompanhamentos</button>
      </div>

      {view === 'followups' ? (
        <Followups newSignal={newFollowupSignal} />
      ) : (
        <>
          {savedViews.length > 0 && (
            <div className="c-toolbar" style={{ marginBottom: 8 }}>
              <span className="c-panel-sub">Visões salvas:</span>
              {savedViews.map((sv) => (
                <span key={sv.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <button
                    className="c-secondary c-sm"
                    onClick={() => {
                      setCollection(sv.filters.collection);
                      setProjectFilter(sv.filters.projectId ?? '');
                      setPriorityFilter(sv.filters.priority);
                      setQ(sv.filters.query);
                      setStatus(sv.filters.records === 'archived' ? 'archived' : sv.filters.status === 'all' ? 'open_all' : sv.filters.status);
                      if (sv.view === 'kanban' || sv.view === 'list') setView(sv.view);
                    }}
                  >
                    <Bookmark size={11} /> {sv.name}
                  </button>
                  <button className="c-iconbtn" style={{ width: 24, height: 24 }} onClick={() => void run({ type: 'view.delete', scope, viewId: sv.id, expectedVersion: sv.version }, 'Visão removida.')} aria-label="Remover visão">
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="c-toolbar">
            <div className="c-filter">
              {(['all', 'standalone', 'project'] as const).map((c) => (
                <button key={c} data-active={collection === c} aria-pressed={collection === c} onClick={() => setCollection(c)} data-testid={`filter-collection-${c}`}>
                  {c === 'all' ? 'Todas' : c === 'standalone' ? 'Avulsas' : 'De projetos'}
                </button>
              ))}
            </div>
            <DarkSelect
              value={projectFilter}
              onChange={setProjectFilter}
              options={projectFilterOptions}
              ariaLabel="Filtrar por projeto"
              style={{ width: 170 }}
            />
            <DarkSelect
              value={priorityFilter}
              onChange={(v) => setPriorityFilter(v as TaskPriority | 'all')}
              options={priorityFilterOptions}
              ariaLabel="Filtrar por prioridade"
              style={{ width: 162 }}
            />
            {view === 'list' && (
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
                style={{ width: 146 }}
              />
            )}
            <div className="c-search c-grow" style={{ minWidth: 120 }}><Search size={14} aria-hidden="true" /><input aria-label="Buscar tarefa por título" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar tarefa" data-testid="input-search-tasks" /></div>
            <button className="c-secondary" style={{ height: 36, whiteSpace: 'nowrap' }} onClick={() => setSavingView(true)} title="Salvar filtro atual"><Bookmark size={13} /> Salvar visão</button>
          </div>

          {view === 'list' && (
            <div className="c-toolbar">
              <div className="c-filter">
                <button data-active={status === 'open_all'} aria-pressed={status === 'open_all'} onClick={() => setStatus('open_all')} data-testid="filter-status-open">Abertas</button>
                {statuses.map((s) => (
                  <button key={s} data-active={status === s} aria-pressed={status === s} onClick={() => setStatus(s)} data-testid={`filter-status-${s}`}>
                    {statusLabel[s]} <span className="c-mono" style={{ opacity: 0.6 }}>{(state?.tasks ?? []).filter((t) => !t.archivedAt && t.status === s).length}</span>
                  </button>
                ))}
                <button data-active={status === 'archived'} aria-pressed={status === 'archived'} onClick={() => setStatus('archived')}>
                  Arquivadas <span className="c-mono" style={{ opacity: 0.6 }}>{(state?.tasks ?? []).filter((t) => !!t.archivedAt).length}</span>
                </button>
              </div>
            </div>
          )}

          {stateQuery.isLoading ? (
            <Skeleton rows={5} />
          ) : stateQuery.isError ? (
            <ErrorState error={stateQuery.error} onRetry={() => stateQuery.refetch()} />
          ) : view === 'list' ? (
            list.length === 0 ? (
              <Empty icon={<ListTodo size={18} />} title="Nenhuma tarefa neste recorte" action={<button className="c-primary" onClick={() => setCreating(true)}><Plus size={13} /> Nova tarefa</button>}>
                Ajuste os filtros ou crie uma nova tarefa com prazo, planejamento, checklist e recorrência.
              </Empty>
            ) : (
              <>
                <div className="c-tasklist">
                  {pagedList.map((t) => {
                    const done = t.status === 'completed';
                    const chk = checklistCount(t.id);
                    const stg = stageName(t.stageId);
                    const isSel = selectedIds.includes(t.id);
                    const blocked = !done && t.status !== 'cancelled' && isBlocked(t);
                    const recurring = hasRecurrence(t.id);
                    return (
                      <div
                        className="c-taskrow c-task-list-row"
                        key={t.id}
                        data-done={done}
                        data-selecting={selecting}
                        data-testid={`row-task-${t.id}`}
                      >
                        {selecting && (
                          <button className="c-iconbtn" style={{ width: 22, height: 22 }} onClick={() => toggleSelect(t.id)} aria-label={`Selecionar tarefa ${t.title}`} aria-pressed={isSel}>
                            {isSel ? <CheckSquare size={15} color="var(--mint)" /> : <Square size={15} />}
                          </button>
                        )}
                        <button
                          className="c-check"
                          data-done={done}
                          onClick={() => void run(done ? reopenCmd(scope, t) : completeCmd(scope, t), done ? 'Tarefa reaberta.' : 'Tarefa concluída.')}
                          aria-label={`${done ? 'Reabrir' : 'Concluir'} tarefa ${t.title}`}
                          data-testid={`button-toggle-${t.id}`}
                        >
                          <Check size={11} />
                        </button>
                        <span className="c-tasktime">{taskWhen(t)}</span>
                        <button
                          type="button"
                          className="c-task-open"
                          style={{ minWidth: 0, textAlign: 'left', background: 'transparent', border: 0, padding: 0 }}
                          onClick={() => setSelectedTaskId(t.id)}
                          data-testid={`button-open-task-${t.id}`}
                        >
                          <div className="c-tasktitle">
                            {t.title}
                            {blocked && <span className="c-tag" data-tone="violet" style={{ marginLeft: 6 }}>Bloqueada</span>}
                            {recurring && <span className="c-tag" data-tone="sky" style={{ marginLeft: 6 }}>Recorrente</span>}
                          </div>
                          <div className="c-taskproject">
                            {projectName(t.projectId)}
                            {stg ? ` · ${stg}` : ''}
                            {t.estimateMinutes ? ` · ${fmtMinutes(t.estimateMinutes)}` : ''}
                            {t.plannedDate ? ` · plan. ${fmtDate(t.plannedDate)}${t.plannedTime ? ` ${t.plannedTime}` : ''}` : ''}
                            {t.dueDate ? ` · prazo ${fmtDate(t.dueDate)}` : ''}
                            {chk ? ` · checklist ${chk.done}/${chk.total}` : ''}
                            {t.status === 'waiting' && t.waitingReason ? ` · aguardando: ${t.waitingReason}` : ''}
                          </div>
                        </button>
                        <div className="c-item-actions">
                          <DarkSelect
                            compact
                            value={t.status}
                            onChange={(v) => setTaskStatus(t, v as TaskStatus)}
                            options={statusOptions}
                            ariaLabel="Situação"
                            style={{ width: 132 }}
                            testId={`select-status-${t.id}`}
                          />
                          <DarkSelect
                            compact
                            value={t.priority}
                            onChange={(v) => setPriority(t, v as TaskPriority)}
                            options={priorityOptions}
                            ariaLabel="Prioridade"
                            style={{ width: 132 }}
                            testId={`select-priority-${t.id}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                {totalPages > 1 && (
                  <div className="c-toolbar" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
                    <span className="c-panel-sub">Mostrando {page * PAGE_SIZE + 1}–{Math.min(list.length, (page + 1) * PAGE_SIZE)} de {list.length}</span>
                    <button className="c-secondary c-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Anterior</button>
                    <button className="c-secondary c-sm" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>Próxima</button>
                  </div>
                )}
              </>
            )
          ) : (
            <TaskKanbanDnd tasks={kanbanBase} onMove={setTaskStatus} disabled={pending}>
            <div className="c-kanban">
              {(['inbox', 'open', 'in_progress', 'waiting'] as TaskStatus[]).map((s) => {
                const col = sortQueue(kanbanBase.filter((t) => t.status === s));
                return (
                  <KanbanDropColumn status={s} key={s} data-testid={`column-${s}`}>
                    <div className="c-col-head"><span>{statusLabel[s]}</span><span>{col.length}</span></div>
                    {col.length === 0 && (
                      <div className="c-col-empty">
                        <Inbox size={18} />
                        <span>Sem tarefas em {statusLabel[s]}</span>
                      </div>
                    )}
                    {col.map((t) => {
                      const chk = checklistCount(t.id);
                      const blocked = isBlocked(t);
                      const recurring = hasRecurrence(t.id);
                      return (
                        <div className="c-kcard" key={t.id} data-testid={`card-task-${t.id}`}>
                          <KanbanGrip task={t} disabled={pending} />
                          <button type="button" style={{ textAlign: 'left', background: 'transparent', border: 0, padding: 0, width: '100%' }} onClick={() => setSelectedTaskId(t.id)}>
                            <div className="c-kcard-title">{t.title}</div>
                            <div className="c-taskproject" style={{ marginTop: 4 }}>{projectName(t.projectId)}{t.estimateMinutes ? ` · ${fmtMinutes(t.estimateMinutes)}` : ''}</div>
                          </button>
                          <div className="c-kcard-meta">
                            <span className="c-tag" data-priority={t.priority}>{priorityLabel[t.priority]}</span>
                            {t.plannedDate && <span className="c-tag" data-tone="sky">Plan. {fmtDate(t.plannedDate)}</span>}
                            {t.dueDate && <span className="c-tag" data-tone="gold">Prazo {fmtDate(t.dueDate)}</span>}
                            {blocked && <span className="c-tag" data-tone="violet">Bloqueada</span>}
                            {recurring && <span className="c-tag" data-tone="sky">Recorrente</span>}
                            {chk && <span className="c-tag" data-tone="sky">{chk.done}/{chk.total}</span>}
                          </div>
                          <div className="c-kcard-foot">
                            <DarkSelect
                              compact
                              value={t.status}
                              onChange={(v) => setTaskStatus(t, v as TaskStatus)}
                              options={statusOptions}
                              ariaLabel="Mover situação"
                              style={{ flex: 1 }}
                              testId={`select-move-${t.id}`}
                            />
                            <button
                              className="c-kcard-check"
                              onClick={() => void run(completeCmd(scope, t), 'Tarefa concluída.')}
                              aria-label="Concluir tarefa"
                              title="Concluir tarefa"
                              data-testid={`button-kanban-complete-${t.id}`}
                            >
                              <Check size={14} />
                            </button>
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
            <div className="c-batch-bar" data-testid="bar-batch-actions">
              <strong style={{ fontSize: 12.5 }}>{selectedIds.length} selecionada(s)</strong>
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
                style={{ width: 140 }}
              />
              <DarkSelect
                compact
                value={batchPriority}
                onChange={(v) => setBatchPriority(v as TaskPriority | '')}
                options={[{ value: '', label: 'Prioridade...' }, ...priorityOptions]}
                style={{ width: 145 }}
              />
              <DatePicker compact value={batchDate} onChange={setBatchDate} placeholder="Reagendar data" style={{ width: 156 }} />
              <button className="c-primary c-sm" disabled={pending || (!batchStatus && !batchPriority && !batchDate)} onClick={() => void applyBatch()}>Revisar lote</button>
              <button className="c-secondary c-sm" onClick={() => setSelectedIds([])}>Limpar</button>
            </div>
          )}
        </>
      )}

      {selectedTask && <TaskDrawer task={selectedTask} onClose={() => setSelectedTaskId(null)} />}
      {batchReview && <TaskBatchReview command={batchReview} onClose={() => setBatchReview(null)} onApplied={() => { setBatchReview(null); setSelectedIds([]); setBatchPriority(''); setBatchStatus(''); setBatchDate(''); }} />}

      {/* Modal: Nova tarefa — mesma ordem lógica do painel de Detalhes da tarefa */}
      <Modal
        open={creating}
        onClose={() => { if (!pending) closeCreate(); }}
        kicker={`Captura ${createMode === 'quick' ? 'rápida' : 'completa'} · ${scope}`}
        title="Nova tarefa"
        footer={
          <>
            <button className="c-secondary" disabled={pending} onClick={closeCreate}>Cancelar</button>
            <button className="c-primary" disabled={!form.title.trim() || pending} onClick={create} data-testid="button-submit-task">Criar tarefa</button>
          </>
        }
      >
        <div className="c-tabs" aria-label="Modo de criação"><button disabled={pending} data-active={createMode === 'quick'} aria-pressed={createMode === 'quick'} onClick={() => setCreateMode('quick')}>Captura rápida</button><button disabled={pending} data-active={createMode === 'full'} aria-pressed={createMode === 'full'} onClick={() => setCreateMode('full')}>Editor completo</button></div>
        <p className="c-note">Alternar preserva todos os campos. A captura sugere Entrada; a situação escolhida no editor completo será respeitada.</p>
        {createError && <div role="alert" className="c-error" style={{ marginBottom: 12 }}>{createError} Os campos foram preservados.</div>}
        <div className="c-form-stack">
        <Field label="Título *">
          <input className="c-input" autoFocus value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="O que precisa acontecer?" data-testid="input-task-title" />
        </Field>
        <div hidden={createMode !== 'full'} className="c-form-stack">
        <div className="c-row">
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
        <div className="c-row">
          <Field label="Prioridade">
            <DarkSelect
              value={form.priority}
              onChange={(v) => setForm({ ...form, priority: v as TaskPriority })}
              options={priorityOptions}
              testId="select-task-priority"
            />
          </Field>
          <Field label="Estimativa (min)">
            <input className="c-input" type="number" min={1} value={form.estimate} onChange={(e) => setForm({ ...form, estimate: e.target.value })} placeholder="30" data-testid="input-task-estimate" />
          </Field>
        </div>
        <div className="c-row">
          <Field label="Data planejada">
            <DatePicker value={form.plannedDate} onChange={(v) => setForm({ ...form, plannedDate: v })} />
          </Field>
          <Field label="Horário planejado">
            <TimePicker value={form.plannedTime} onChange={(v) => setForm({ ...form, plannedTime: v })} />
          </Field>
        </div>
        <Checkbox checked={form.flexible} onChange={flexible=>setForm({...form,flexible})} label="Planejamento flexível (permite mover no calendário com confirmação)" />
        <div className="c-row3">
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
            <input className="c-input" value={form.dueSource} onChange={(e) => setForm({ ...form, dueSource: e.target.value })} placeholder="Ex.: Cliente, prova, boleto, contrato" />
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
        <Field label="Observações de contexto"><textarea className="c-input" rows={3} maxLength={10000} value={form.notes} onChange={e => setForm({...form, notes:e.target.value})} placeholder="Contexto, referências ou critérios..." /></Field>
        <div className="c-form-group" role="group" aria-label="Pré-requisitos">
          <div className="c-form-group-title">Pré-requisitos</div>
          {(state?.tasks ?? []).filter(t => !t.archivedAt && t.projectId === (form.projectId || null)).length === 0 ? (
            <p className="c-note">Nenhuma tarefa disponível neste projeto para marcar como pré-requisito.</p>
          ) : (
            <div className="c-check-grid">
              {(state?.tasks ?? []).filter(t => !t.archivedAt && t.projectId === (form.projectId || null)).map(t => <Checkbox key={t.id} label={t.title} checked={form.dependencyIds.includes(t.id)} onChange={yes => setForm({...form,dependencyIds:yes ? [...form.dependencyIds,t.id] : form.dependencyIds.filter(id=>id!==t.id)})} />)}
            </div>
          )}
        </div>
        <div className="c-form-group" role="group" aria-label="Checklist inicial">
          <div className="c-panel-title" style={{ marginBottom: 0 }}>
            <div className="c-form-group-title">Checklist inicial</div>
            <button type="button" className="c-secondary c-sm" onClick={()=>setForm({...form,checklist:[...form.checklist,{text:'',required:false}]})}><Plus size={12} /> Adicionar item</button>
          </div>
          {form.checklist.length === 0 ? (
            <p className="c-note">Opcional: adicione etapas verificáveis antes de criar a tarefa.</p>
          ) : form.checklist.map((item,index) => (
            <div key={index} className="c-card c-pad" style={{ display: 'grid', gap: 8 }}>
              <Field label={`Item ${index+1}`}><input className="c-input" value={item.text} onChange={e => setForm({...form,checklist:form.checklist.map((it,i)=>i===index?{...it,text:e.target.value}:it)})} /></Field>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <Checkbox label="Obrigatório para concluir" checked={item.required} onChange={required=>setForm({...form,checklist:form.checklist.map((it,i)=>i===index?{...it,required}:it)})}/>
                <button type="button" className="c-secondary c-sm" onClick={()=>setForm({...form,checklist:form.checklist.filter((_,i)=>i!==index)})}>Remover</button>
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
            <button className="c-secondary" onClick={() => setSavingView(false)}>Cancelar</button>
            <button className="c-primary" disabled={!viewName.trim() || pending} onClick={async () => {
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
                },
              }, 'Visão salva.');
              if (r) { setSavingView(false); setViewName(''); }
            }}>Salvar</button>
          </>
        }
      >
        <Field label="Nome da visão"><input className="c-input" autoFocus value={viewName} onChange={(e) => setViewName(e.target.value)} placeholder="Ex.: Urgentes desta semana" /></Field>
      </Modal>
    </>
  );
}

function TaskDrawer({ task, onClose }: { task: Task; onClose: () => void }) {
  const { scope, state, stateQuery, run: runCommand, post, pending } = useV1();
  const [baseVersion, setBaseVersion] = useState(task.version);
  // O servidor só aplica um comando de checklist se a versão enviada for exatamente a atual.
  // Com o recibo confirmando esta tarefa, a nova versão confirmada é `enviada + 1`: ela é adotada
  // como base do rascunho somente se a base já era a versão enviada. Qualquer outra mudança
  // (externa, anterior ou posterior) mantém o aviso de conflito e a verificação do servidor.
  const run: typeof runCommand = async (command, receipt, options) => {
    const sent = task.version;
    const inSync = sent === baseVersion;
    const result = await runCommand(command, receipt, options);
    if (result && inSync && command.type.startsWith('checklist.') && result.receipt.entityId === task.id)
      setBaseVersion(sent + 1);
    return result;
  };
  const [draftError, setDraftError] = useState('');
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
  }, [task.id, reloadDraft]); // Atualização remota não substitui o rascunho aberto.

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
        <DialogPrimitive.Overlay className="c-drawer-scrim" />
        <DialogPrimitive.Content
          asChild
          aria-modal="true"
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (document.querySelector('.c-cal-pop, .c-time-pop, .c-dselect-menu')) {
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
          <aside className="c-drawer c-drawer-wide" data-testid="drawer-task">
        <div className="c-modal-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <small>TAREFA · {statusLabel[task.status].toUpperCase()} · {priorityLabel[task.priority].toUpperCase()}</small>
            <DialogPrimitive.Title asChild><h2>{task.title}</h2></DialogPrimitive.Title>
          </div>
          <DialogPrimitive.Close asChild>
            <button className="c-iconbtn" aria-label={`Fechar tarefa ${task.title}`}><X size={15} /></button>
          </DialogPrimitive.Close>
        </div>

        <div style={{ padding: '0 20px', borderBottom: '1px solid var(--line)' }}>
          <div className="c-tabs" style={{ marginBottom: 0, borderBottom: 0 }}>
            <button data-active={dtab === 'details'} aria-pressed={dtab === 'details'} onClick={() => setDtab('details')}><CalendarClock size={12} style={{ display: 'inline', marginRight: 5 }} />Detalhes</button>
            <button data-active={dtab === 'checklist'} aria-pressed={dtab === 'checklist'} onClick={() => setDtab('checklist')}><ListChecks size={12} style={{ display: 'inline', marginRight: 5 }} />Checklist ({checklist.length})</button>
            <button data-active={dtab === 'progress'} aria-pressed={dtab === 'progress'} onClick={() => setDtab('progress')}><MessageSquarePlus size={12} style={{ display: 'inline', marginRight: 5 }} />Progresso ({activities.length})</button>
            <button data-active={dtab === 'recurrence'} aria-pressed={dtab === 'recurrence'} onClick={() => setDtab('recurrence')}><Repeat size={12} style={{ display: 'inline', marginRight: 5 }} />Recorrência</button>
          </div>
        </div>

        <div className="c-modal-body">
          {draftError && <div role="alert" className="c-sync"><p>{draftError}</p><button className="c-secondary c-sm" disabled={pending || stateQuery.isFetching} onClick={() => void stateQuery.refetch()}>Consultar versão atual sem apagar rascunho</button></div>}
          {!pending && task.version !== baseVersion && <div role="status" className="c-sync">Este registro mudou após a abertura. Seu rascunho foi preservado. <button className="c-secondary c-sm" disabled={pending} onClick={() => setReloadDraft(v => v + 1)}>Descartar rascunho e carregar versão atual</button></div>}
          {dtab === 'details' && (
            <>
              <div className="c-action-bar">
                {task.status === 'completed' ? (
                  <button className="c-secondary" onClick={() => void run(reopenCmd(scope, task), 'Tarefa reaberta.')}><RotateCcw size={13} /> Reabrir</button>
                ) : (
                  <button className="c-secondary c-complete" onClick={() => void run(completeCmd(scope, task), 'Tarefa concluída.')} data-testid="button-complete-task-now"><Check size={13} /> Concluir agora</button>
                )}
                {task.archivedAt ? (
                  <button className="c-secondary" onClick={() => void run({ type: 'task.restore', scope, taskId: task.id, expectedVersion: task.version }, 'Tarefa restaurada.')}><ArchiveRestore size={13} /> Restaurar</button>
                ) : (
                  <button className="c-secondary" onClick={() => void run({ type: 'task.archive', scope, taskId: task.id, expectedVersion: task.version }, 'Tarefa arquivada.')}><Archive size={13} /> Arquivar</button>
                )}
                <button className="c-secondary c-danger" onClick={async () => { if (await run({ type: 'task.delete', scope, taskId: task.id, expectedVersion: task.version }, 'Tarefa excluída.')) onClose(); }}><Trash2 size={13} /> Excluir</button>
              </div>

              <div className="c-editor-grid" data-testid="task-editor-grid">
                <div className="c-editor-main c-card c-pad">
                  <Field label="Título *"><input className="c-input c-title-input" value={title} onChange={(e) => setTitle(e.target.value)} data-testid="input-task-title" /></Field>

                  <Field label="Conteúdo e notas"><textarea className="c-input c-editor-notes" maxLength={10000} value={notes} onChange={event => setNotes(event.target.value)} /></Field>

                  <section className="c-editor-block" aria-label="Resumo do checklist" data-testid="editor-checklist-summary">
                    <div className="c-editor-block-head">
                      <h3><ListChecks size={13} /> Checklist</h3>
                      <span className="c-panel-sub">{checkDone}/{checklist.length} · {checkPct}%</span>
                    </div>
                    <div className="c-progress-lg" role="progressbar" aria-label="Progresso do checklist" aria-valuemin={0} aria-valuemax={100} aria-valuenow={checkPct}>
                      <div className="c-progress" data-tone="mint" style={{ width: `${checkPct}%` }} />
                    </div>
                    {checklist.slice(0, 4).map((item) => (
                      <div className="c-editor-check" key={item.id}>
                        <button
                          className="c-check"
                          data-done={item.done}
                          aria-label={`${item.done ? 'Desmarcar' : 'Marcar'}: ${item.text}`}
                          aria-pressed={item.done}
                          disabled={pending}
                          onClick={() => void run({ type: 'checklist.update', scope, taskId: task.id, expectedVersion: task.version, itemId: item.id, text: item.text, done: !item.done, required: item.required })}
                        ><Check size={11} /></button>
                        <span data-done={item.done}>{item.text}</span>
                      </div>
                    ))}
                    {checklist.length === 0 && <p className="c-editor-empty">Nenhum item. Abra a aba Checklist para adicionar passos.</p>}
                    {checklist.length > 4 && <button className="c-tertiary" onClick={() => setDtab('checklist')}>Ver todos os {checklist.length} itens</button>}
                  </section>

                  <details className="c-more" data-testid="editor-more">
                  <summary>Subtarefas, dependências e histórico</summary>
                  <section className="c-editor-block" aria-label="Subtarefas" data-testid="editor-subtasks">
                    <div className="c-editor-block-head"><h3>Subtarefas</h3><span className="c-panel-sub">{subtasks.filter((t) => t.status === 'completed').length}/{subtasks.length}</span></div>
                    {subtasks.map((t) => (
                      <div className="c-editor-check" key={t.id}><span data-done={t.status === 'completed'}>{t.title}</span><small>{statusLabel[t.status]}</small></div>
                    ))}
                    {subtasks.length === 0 && <p className="c-editor-empty">Nenhuma subtarefa vinculada.</p>}
                  </section>

                  {otherTasks.length > 0 && (
                    <Field label="Dependências (depende de)">
                      {otherTasks.length > 10 && (
                        <input
                          className="c-input"
                          style={{ marginBottom: 6, minHeight: 30, fontSize: 12 }}
                          value={depQuery}
                          onChange={(e) => setDepQuery(e.target.value)}
                          placeholder="Filtrar pré-requisitos..."
                        />
                      )}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {otherTasks
                          .filter((ot) => depIds.includes(ot.id) || !depQuery.trim() || ot.title.toLowerCase().includes(depQuery.trim().toLowerCase()))
                          .slice(0, 24)
                          .map((ot) => {
                            const active = depIds.includes(ot.id);
                            return (
                              <button
                                key={ot.id}
                                type="button"
                                className={active ? 'c-primary c-sm' : 'c-secondary c-sm'}
                                aria-pressed={active}
                                onClick={() => setDepIds((prev) => (prev.includes(ot.id) ? prev.filter((x) => x !== ot.id) : [...prev, ot.id]))}
                              >
                                {active ? <Check size={11} /> : <Plus size={11} />} {ot.title}
                              </button>
                            );
                          })}
                      </div>
                    </Field>
                  )}

                  <section className="c-editor-block" aria-label="Histórico" data-testid="editor-history">
                    <div className="c-editor-block-head"><h3><MessageSquarePlus size={13} /> Histórico</h3><span className="c-panel-sub">{activities.length}</span></div>
                    {activities.slice(0, 3).map((a) => (
                      <div className="c-editor-check" key={a.id}><span>{a.kind === 'complete' ? 'Conclusão' : 'Avanço'} · {a.note || 'Sem observação'}</span><small>{fmtDateTime(a.createdAt)}</small></div>
                    ))}
                    {activities.length === 0 && <p className="c-editor-empty">Nenhum registro ainda.</p>}
                    {activities.length > 3 && <button className="c-tertiary" onClick={() => setDtab('progress')}>Ver histórico completo</button>}
                  </section>
                  </details>
                </div>

                <aside className="c-editor-side c-card c-pad" aria-label="Propriedades da tarefa" data-testid="editor-properties">
                  <Field label="Situação">
                    <DarkSelect value={status} onChange={(v) => setStatus(v as TaskStatus)} options={statusOptions} />
                  </Field>
                  {status === 'waiting' && (
                    <Field label="Motivo de aguardando"><input className="c-input" value={waitingReason} onChange={(e) => setWaitingReason(e.target.value)} placeholder="De quem ou do que depende?" /></Field>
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
                  <div className="c-row">
                    <Field label="Prioridade">
                      <DarkSelect value={priority} onChange={(v) => setPriority(v as TaskPriority)} options={priorityOptions} />
                    </Field>
                    <Field label="Duração (min)">
                      <input className="c-input" type="number" min={1} value={estimate} onChange={(e) => setEstimate(e.target.value)} placeholder="30" />
                    </Field>
                  </div>

                  <div className="c-editor-group" role="group" aria-label="Planejamento interno">
                    <small>PLANEJADO (interno)</small>
                    <div className="c-row">
                      <Field label="Data planejada"><DatePicker value={plannedDate} onChange={setPlannedDate} /></Field>
                      <Field label="Horário"><TimePicker value={plannedTime} onChange={setPlannedTime} /></Field>
                    </div>
                    <Checkbox checked={flexible} onChange={setFlexible} label="Planejamento flexível" />
                  </div>

                  <div className="c-editor-group" role="group" aria-label="Prazo">
                    <small>PRAZO (compromisso externo ou meta)</small>
                    <div className="c-row">
                      <Field label="Prazo"><DatePicker value={dueDate} onChange={setDueDate} /></Field>
                      <Field label="Horário do prazo"><TimePicker value={dueTime} onChange={setDueTime} /></Field>
                    </div>
                    <Field label="Natureza do prazo">
                      <DarkSelect value={dueKind} onChange={(v) => setDueKind(v as TaskDueKind)} options={dueKindOptions} />
                    </Field>
                    {dueKind === 'external' && (
                      <Field label="Origem do prazo externo"><input className="c-input" value={dueSource} onChange={(e) => setDueSource(e.target.value)} placeholder="Ex.: Cliente, prova, boleto, contrato" /></Field>
                    )}
                  </div>

                  <Field label="Tarefa principal (subtarefa de)">
                    <DarkSelect
                      value={parentTaskId}
                      onChange={setParentTaskId}
                      options={[{ value: '', label: 'Nenhuma' }, ...otherTasks.map((t) => ({ value: t.id, label: t.title }))]}
                    />
                  </Field>
                  <p className="c-editor-hint">Recorrência: aba Recorrência.</p>
                </aside>
              </div>

              <div className="c-editor-savebar">
                <span className="c-panel-sub" aria-live="polite">{pending ? 'Salvando…' : 'Alterações só são confirmadas após salvar.'}</span>
                <button className="c-primary" disabled={pending || !title.trim()} onClick={() => void saveAll()} data-testid="button-save-task-details">
                  <Save size={13} /> Salvar tarefa
                </button>
              </div>
            </>
          )}

          {dtab === 'checklist' && (
            <section className="c-card c-pad">
              <div className="c-panel-title">
                <div className="c-panel-heading"><ListChecks size={14} color="var(--mint)" /><h3>Checklist da tarefa</h3></div>
                <span className="c-panel-sub">{checklist.filter((c) => c.done).length}/{checklist.length}</span>
              </div>
              <div className="c-list" style={{ marginBottom: 12 }}>
                {checklist.map((item) => (
                  <div className="c-item" key={item.id}>
                    <button
                      className="c-check"
                      data-done={item.done}
                      aria-label={`${item.done ? "Desmarcar" : "Marcar"}: ${item.text}`}
                      aria-pressed={item.done}
                      onClick={() => void run({ type: 'checklist.update', scope, taskId: task.id, expectedVersion: task.version, itemId: item.id, text: item.text, done: !item.done, required: item.required })}
                    >
                      <Check size={11} />
                    </button>
                    <div className="c-item-main">
                      <div className="c-item-title" style={{ textDecoration: item.done ? 'line-through' : 'none', opacity: item.done ? 0.6 : 1 }}>{item.text}</div>
                      {item.required && <div className="c-item-sub">Item obrigatório para concluir</div>}
                    </div>
                    <button
                      className="c-secondary c-sm"
                      onClick={() => void run({ type: 'checklist.convert', scope, taskId: task.id, expectedVersion: task.version, itemId: item.id, dueDate: task.dueDate }, 'Convertido em subtarefa.')}
                      title="Converter em subtarefa independente"
                    >
                      Virar subtarefa
                    </button>
                    <button className="c-secondary c-sm c-danger" onClick={() => { setDeleteCheck(item); setDeleteCheckError(''); }} aria-label={`Excluir permanentemente: ${item.text}`}><Trash2 size={11} /></button>
                  </div>
                ))}
                {checklist.length === 0 && <p style={{ color: 'var(--muted-c)', fontSize: 12.5 }}>Nenhum item no checklist.</p>}
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="c-input" aria-label="Novo item do checklist" value={newCheck} onChange={(e) => setNewCheck(e.target.value)} placeholder="Novo passo do checklist..." onKeyDown={(e) => { if (e.key === 'Enter' && newCheck.trim()) void run({ type: 'checklist.create', scope, taskId: task.id, expectedVersion: task.version, text: newCheck.trim(), required: newCheckReq }, 'Item adicionado.').then((r) => r && setNewCheck('')); }} />
                  <button className="c-primary" disabled={!newCheck.trim() || pending} onClick={async () => { if (await run({ type: 'checklist.create', scope, taskId: task.id, expectedVersion: task.version, text: newCheck.trim(), required: newCheckReq }, 'Item adicionado.')) setNewCheck(''); }}><Plus size={13} /> Adicionar</button>
                </div>
                <Checkbox checked={newCheckReq} onChange={setNewCheckReq} label="Obrigatório (bloqueia conclusão até ser marcado)" />
              </div>
            </section>
          )}

          {dtab === 'progress' && (
            <section className="c-card c-pad" style={{ display: 'grid', gap: 12 }}>
              <div className="c-panel-heading"><MessageSquarePlus size={14} color="var(--sky)" /><h3>Registrar avanço ou conclusão</h3></div>
              <textarea className="c-input" aria-label="Progresso, bloqueio ou evidência" value={progNote} onChange={(e) => setProgNote(e.target.value)} placeholder="Descreva o progresso realizado, bloqueios ou evidência de conclusão..." />
              <div className="c-action-bar">
                <button className="c-secondary" disabled={!progNote.trim() || pending} onClick={async () => {
                  if (await run({ type: 'task.progress', scope, taskId: task.id, expectedVersion: task.version, kind: 'progress', note: progNote.trim() }, 'Avanço registrado.')) setProgNote('');
                }}>Registrar avanço</button>
                {task.status !== 'completed' && (
                  <button className="c-primary" disabled={pending} onClick={async () => {
                    if (await run({ type: 'task.progress', scope, taskId: task.id, expectedVersion: task.version, kind: 'complete', note: progNote.trim(), resolveChecklist: true }, 'Tarefa concluída com nota.')) setProgNote('');
                  }}><Check size={13} /> Concluir com nota</button>
                )}
              </div>
              <div className="c-list">
                {activities.map((a) => (
                  <div className="c-item" key={a.id}>
                    <span className="c-tone-dot" data-tone={a.kind === 'complete' ? 'mint' : 'sky'} />
                    <div className="c-item-main">
                      <div className="c-item-title">{a.kind === 'complete' ? 'Conclusão' : 'Avanço'}</div>
                      <div className="c-item-sub">{a.note || 'Sem observação'} · {fmtDateTime(a.createdAt)}</div>
                    </div>
                  </div>
                ))}
                {activities.length === 0 && <p style={{ color: 'var(--muted-c)', fontSize: 12.5 }}>Nenhum registro de progresso ainda.</p>}
              </div>
            </section>
          )}

          {dtab === 'recurrence' && (
            <section className="c-card c-pad" style={{ display: 'grid', gap: 12 }}>
              <div className="c-panel-heading"><Repeat size={14} color="var(--violet)" /><h3>Recorrência da tarefa</h3></div>
              {existingRec ? (
                <div className="c-item">
                  <Repeat size={14} color="var(--violet)" />
                  <div className="c-item-main">
                    <div className="c-item-title">A cada {existingRec.rule.interval} {existingRec.rule.unit === 'day' ? 'dia(s)' : existingRec.rule.unit === 'week' ? 'semana(s)' : existingRec.rule.unit === 'month' ? 'mês(es)' : 'ano(s)'}</div>
                    <div className="c-item-sub">Modo: {existingRec.rule.mode === 'calendar' ? 'Por calendário' : 'Após conclusão'} · Estado: {({ active: 'Ativa', paused: 'Pausada', ended: 'Encerrada', completed: 'Concluída', cancelled: 'Cancelada' } as Record<string, string>)[existingRec.status] ?? existingRec.status} · {existingRec.generation} geradas</div>
                  </div>
                  {existingRec.status === 'active' ? (
                    <button className="c-secondary c-sm" onClick={() => void run({ type: 'task.recurrence.pause', scope, recurrenceId: existingRec.id, expectedVersion: existingRec.version }, 'Recorrência pausada.')}>Pausar</button>
                  ) : existingRec.status === 'paused' ? (
                    <button className="c-primary c-sm" onClick={() => void run({ type: 'task.recurrence.resume', scope, recurrenceId: existingRec.id, expectedVersion: existingRec.version }, 'Recorrência retomada.')}>Retomar</button>
                  ) : null}
                  <button className="c-secondary c-sm c-danger" onClick={() => void run({ type: 'task.recurrence.end', scope, recurrenceId: existingRec.id, expectedVersion: existingRec.version }, 'Recorrência encerrada.')}>Encerrar</button>
                </div>
              ) : (
                <>
                  <div className="c-row3">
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
                      <input className="c-input" type="number" min={1} value={recInterval} onChange={(e) => setRecInterval(e.target.value)} />
                    </Field>
                    <Field label="Unidade">
                      <DarkSelect
                        value={recUnit}
                        onChange={(v) => setRecUnit(v as TaskRecurrenceUnit)}
                        options={[
                          { value: 'day', label: 'Dia(s)' },
                          { value: 'week', label: 'Semana(s)' },
                          { value: 'month', label: 'Mês(es)' },
                          { value: 'year', label: 'Ano(s)' },
                        ]}
                      />
                    </Field>
                  </div>
                  <Field label="Repetir até (opcional)">
                    <DatePicker value={recUntil} onChange={setRecUntil} />
                  </Field>
                  <button className="c-primary" disabled={pending} onClick={() => void run({
                    type: 'task.recurrence.set',
                    scope,
                    taskId: task.id,
                    expectedVersion: task.version,
                    rule: { mode: recMode, unit: recUnit, interval: Math.max(1, Number(recInterval) || 1), weekdays: [] },
                    exceptions: [],
                    untilDate: recUntil || null,
                    maxOccurrences: null,
                  }, 'Recorrência configurada.')}>
                    <Repeat size={13} /> Ativar recorrência
                  </button>
                </>
              )}
            </section>
          )}
        </div>
          </aside>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
      <Modal open={!!deleteCheck} onClose={() => { if (!pending) setDeleteCheck(null); }} title="Excluir item permanentemente" kicker="Checklist · Sem restauração" footer={<><button className="c-secondary" disabled={pending} onClick={() => setDeleteCheck(null)}>Cancelar</button><button className="c-primary c-danger" disabled={pending} onClick={async () => {
        if (!deleteCheck) return;
        setDeleteCheckError('');
        const result = await run({ type: 'checklist.delete', scope, taskId: task.id, expectedVersion: task.version, itemId: deleteCheck.id }, 'Item excluído permanentemente.', { onError: error => setDeleteCheckError(error instanceof Error ? error.message : 'Não foi possível excluir o item.') });
        if (result) setDeleteCheck(null);
      }}>Confirmar exclusão permanente</button></>}><p>O item “{deleteCheck?.text}” será removido permanentemente. Ele não será enviado à lixeira.</p>{deleteCheckError && <p role="alert">{deleteCheckError}</p>}</Modal>

    </DialogPrimitive.Root>
  );
}

const followupUnitLabel: Record<FollowupUnit, string> = {
  hours: 'hora(s)',
  days: 'dia(s)',
  weeks: 'semana(s)',
  months: 'mês(es)',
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
    <>
      <div className="c-toolbar">
        <div className="c-filter">
          <button data-active={statusFilter === 'open'} onClick={() => setStatusFilter('open')}>Em aberto ({activeCount})</button>
          <button data-active={statusFilter === 'active'} onClick={() => setStatusFilter('active')}>Ativos</button>
          <button data-active={statusFilter === 'paused'} onClick={() => setStatusFilter('paused')}>Pausados</button>
          <button data-active={statusFilter === 'resolved'} onClick={() => setStatusFilter('resolved')}>Resolvidos ({resolvedCount})</button>
        </div>
        <div className="c-search c-grow">
          <Search size={14} />
          <input aria-label="Buscar acompanhamento por assunto, responsável ou contato" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar assunto, responsável, contato ou próximo passo..." data-testid="input-search-followups" />
        </div>
        <button className="c-primary" onClick={() => setOpen(true)} data-testid="button-new-followup"><Plus size={14} /> Novo acompanhamento</button>
      </div>
      {paged.length === 0 ? (
        <Empty icon={<RefreshCcw size={18} />} title="Nada em acompanhamento" action={<button className="c-primary" onClick={() => setOpen(true)} data-testid="button-new-followup-empty"><Plus size={13} /> Novo acompanhamento</button>}>Acompanhe pendências com responsáveis, contatos, próximos passos e checagens periódicas.</Empty>
      ) : (
        <>
          <div className="c-list">
            {paged.map((x) => (
              <div className="c-item" key={x.id} data-testid={`row-followup-${x.id}`}>
                <RefreshCcw size={14} color={x.status === 'resolved' ? 'var(--mint)' : x.nextCheckDate <= today ? 'var(--gold)' : 'var(--sky)'} />
                <button
                  type="button"
                  className="c-item-main"
                  style={{ textAlign: 'left', background: 'transparent', border: 0, padding: 0, cursor: 'pointer' }}
                  onClick={() => setSelectedId(x.id)}
                  data-testid={`button-open-followup-${x.id}`}
                >
                  <div className="c-item-title">{x.title}</div>
                  <div className="c-item-sub">
                    Próxima checagem {fmtDate(x.nextCheckDate)}{x.nextCheckTime ? ` ${x.nextCheckTime}` : ''} · a cada {x.intervalValue ?? x.intervalDays} {followupUnitLabel[x.intervalUnit ?? 'days']}
                    {x.responsible ? ` · resp.: ${x.responsible}` : ''}
                    {x.contact ? ` (${x.contact})` : ''}
                    {x.nextStep ? ` · próximo: ${x.nextStep}` : ''}
                    {x.externalDueDate ? ` · prazo externo ${fmtDate(x.externalDueDate)}` : ''}
                    {x.status === 'paused' ? ' · pausado' : x.status === 'resolved' ? ' · resolvido' : ''}
                  </div>
                </button>
                {x.status === 'active' && x.nextCheckDate <= today && <span className="c-tag" data-tone="gold">Hoje</span>}
                <div className="c-item-actions">
                  {x.status === 'active' && (
                    <button className="c-primary c-sm" onClick={() => void run({ type: 'followup.check', scope, followupId: x.id, expectedVersion: x.version, action: 'verified', note: '', until: null, untilTime: null }, 'Check-in registrado.')} data-testid={`button-checkin-${x.id}`}><Check size={11} /> Check-in</button>
                  )}
                  <button className="c-secondary c-sm" onClick={() => setSelectedId(x.id)} data-testid={`button-detail-followup-${x.id}`}>Detalhes</button>
                  <button className="c-secondary c-sm c-danger" onClick={() => void run({ type: 'followup.delete', scope, followupId: x.id, expectedVersion: x.version }, 'Acompanhamento removido.')} aria-label="Remover" data-testid={`button-delete-followup-${x.id}`}><Trash2 size={11} /></button>
                </div>
              </div>
            ))}
          </div>
          {totalPages > 1 && (
            <div className="c-toolbar" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
              <span className="c-panel-sub">Mostrando {page * PAGE_SIZE + 1}–{Math.min(filtered.length, (page + 1) * PAGE_SIZE)} de {filtered.length}</span>
              <button className="c-secondary c-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Anterior</button>
              <button className="c-secondary c-sm" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>Próxima</button>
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
        footer={<><button className="c-secondary" onClick={() => setOpen(false)}>Cancelar</button><button className="c-primary" disabled={!f.title.trim() || pending} onClick={create} data-testid="button-submit-followup">Criar</button></>}
      >
        <Field label="O que acompanhar *"><input className="c-input" autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Retorno do fornecedor" data-testid="input-followup-title" /></Field>
        <div className="c-row">
          <Field label="Responsável"><input className="c-input" value={f.responsible} onChange={(e) => setF({ ...f, responsible: e.target.value })} placeholder="Nome ou equipe" data-testid="input-followup-responsible" /></Field>
          <Field label="Contato"><input className="c-input" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} placeholder="Email, WhatsApp, canal..." data-testid="input-followup-contact" /></Field>
        </div>
        <Field label="Próximo passo esperado"><input className="c-input" value={f.nextStep} onChange={(e) => setF({ ...f, nextStep: e.target.value })} placeholder="Ex.: Validar orçamento atualizado e aprovar envio" data-testid="input-followup-next-step" /></Field>
        <Field label="Projeto">
          <DarkSelect
            value={f.projectId}
            onChange={(v) => setF({ ...f, projectId: v })}
            options={[{ value: '', label: 'Sem projeto' }, ...(state?.projects ?? []).filter((p) => !p.archivedAt).map((p) => ({ value: p.id, label: p.name }))]}
            testId="select-followup-project"
          />
        </Field>
        <div className="c-row3">
          <Field label="A cada"><input className="c-input" type="number" min={1} value={f.intervalValue} onChange={(e) => setF({ ...f, intervalValue: e.target.value })} data-testid="input-followup-interval" /></Field>
          <Field label="Unidade">
            <DarkSelect
              value={f.intervalUnit}
              onChange={(v) => setF({ ...f, intervalUnit: v as FollowupUnit })}
              options={[
                { value: 'hours', label: 'Hora(s)' },
                { value: 'days', label: 'Dia(s)' },
                { value: 'weeks', label: 'Semana(s)' },
                { value: 'months', label: 'Mês(es)' },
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
        <div className="c-row3">
          <Field label="Primeira checagem"><DatePicker value={f.next} onChange={(v) => setF({ ...f, next: v })} clearable={false} testId="input-followup-next" /></Field>
          <Field label="Horário (opcional)"><TimePicker value={f.nextTime} onChange={(v) => setF({ ...f, nextTime: v })} /></Field>
          <Field label="Prazo externo final"><DatePicker value={f.externalDue} onChange={(v) => setF({ ...f, externalDue: v })} /></Field>
        </div>
      </Modal>
    </>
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
        <DialogPrimitive.Overlay className="c-drawer-scrim" />
        <DialogPrimitive.Content asChild aria-modal="true" aria-describedby={undefined}>
          <aside className="c-drawer" data-testid="drawer-followup">
            <div className="c-modal-head">
              <div style={{ flex: 1, minWidth: 0 }}>
                <small>ACOMPANHAMENTO · {({ active: 'ATIVO', paused: 'PAUSADO', resolved: 'RESOLVIDO' } as Record<string, string>)[followup.status] ?? followup.status.toUpperCase()}</small>
                <DialogPrimitive.Title asChild><h2>{followup.title}</h2></DialogPrimitive.Title>
              </div>
              <DialogPrimitive.Close asChild>
                <button className="c-iconbtn" aria-label={`Fechar acompanhamento ${followup.title}`}><X size={15} /></button>
              </DialogPrimitive.Close>
            </div>
            <div className="c-modal-body" style={{ display: 'grid', gap: 14 }}>
              {followup.status !== 'resolved' && (
                <section className="c-card c-pad" style={{ display: 'grid', gap: 10 }}>
                  <div className="c-panel-heading"><RefreshCcw size={14} color="var(--gold)" /><h3>Registrar decisão na checagem</h3></div>
                  <div className="c-row">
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
                    <input className="c-input" value={checkNote} onChange={(e) => setCheckNote(e.target.value)} placeholder="Resumo do contato ou retorno obtido..." />
                  </Field>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button className="c-primary" disabled={pending} onClick={() => void applyCheck()} data-testid="button-apply-followup-check">
                      <Check size={13} /> Aplicar decisão
                    </button>
                  </div>
                </section>
              )}

              <section className="c-card c-pad" style={{ display: 'grid', gap: 12 }}>
                <div className="c-panel-heading"><h3>Detalhes, responsável e próximo passo</h3></div>
                <Field label="Assunto *"><input className="c-input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
                <div className="c-row">
                  <Field label="Responsável"><input className="c-input" value={responsible} onChange={(e) => setResponsible(e.target.value)} /></Field>
                  <Field label="Contato"><input className="c-input" value={contact} onChange={(e) => setContact(e.target.value)} /></Field>
                </div>
                <Field label="Próximo passo"><textarea className="c-input" value={nextStep} onChange={(e) => setNextStep(e.target.value)} /></Field>
                <div className="c-row">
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
                <div className="c-row3">
                  <Field label="A cada"><input className="c-input" type="number" min={1} value={intervalValue} onChange={(e) => setIntervalValue(e.target.value)} /></Field>
                  <Field label="Unidade">
                    <DarkSelect
                      value={intervalUnit}
                      onChange={(v) => setIntervalUnit(v as FollowupUnit)}
                      options={[
                        { value: 'hours', label: 'Hora(s)' },
                        { value: 'days', label: 'Dia(s)' },
                        { value: 'weeks', label: 'Semana(s)' },
                        { value: 'months', label: 'Mês(es)' },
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
                <div className="c-row3">
                  <Field label="Próxima checagem"><DatePicker value={nextCheckDate} onChange={setNextCheckDate} clearable={false} /></Field>
                  <Field label="Horário"><TimePicker value={nextCheckTime} onChange={setNextCheckTime} /></Field>
                  <Field label="Prazo externo"><DatePicker value={externalDueDate} onChange={setExternalDueDate} /></Field>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button className="c-primary" disabled={pending || !title.trim()} onClick={() => void save()} data-testid="button-save-followup">
                    <Save size={13} /> Salvar acompanhamento
                  </button>
                </div>
              </section>

              <section className="c-card c-pad" style={{ display: 'grid', gap: 8 }}>
                <div className="c-panel-heading"><h3>Histórico de checagens</h3></div>
                {checks.isLoading ? (
                  <Skeleton rows={2} h={28} />
                ) : (checks.data?.items ?? []).length === 0 ? (
                  <p style={{ color: 'var(--muted-c)', fontSize: 12.5, margin: 0 }}>Nenhuma checagem registrada ainda.</p>
                ) : (
                  <div className="c-list">
                    {(checks.data?.items ?? []).map((c) => (
                      <div className="c-item" key={c.id}>
                        <span className="c-tone-dot" data-tone={c.action === 'resolve' || c.action === 'verified' ? 'mint' : 'gold'} />
                        <div className="c-item-main">
                          <div className="c-item-title">{followupActionLabel[c.action]} · {fmtDate(c.actualDate)}</div>
                          <div className="c-item-sub">
                            {c.scheduledDate ? `Previsto ${fmtDate(c.scheduledDate)} · ` : ''}
                            {c.note || 'Sem observação'}
                            {c.untilDate ? ` · próximo em ${fmtDate(c.untilDate)}` : ''}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </aside>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
