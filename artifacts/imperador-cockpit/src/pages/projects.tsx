import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  CalendarDays,
  Check,
  CheckCircle2,
  Flag,
  FolderKanban,
  GitBranch,
  Layers,
  ListChecks,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Project,
  Task,
  ProjectLifecycle,
  ProjectRelationStrength,
  ProjectRelationType,
  ProjectTargetPrecision,
  TaskPriority,
} from '@imperador/contracts';
import { useV1 } from '@/lib/v1-context';
import { ProjectTemplateCatalog } from '@/components/project-template-catalog';
import { completeCmd, projectProgress, reopenCmd, stageExecutionStats } from '@/lib/tasks';
import { fmtDate, fmtDateTime } from '@/lib/v1-api';
import { DarkSelect, DatePicker, Empty, ErrorState, Field, Modal, MonthPicker, PageHead, Skeleton, Stat, priorityLabel, statusLabel, tones } from '@/components/kit';

const lifecycleLabel: Record<ProjectLifecycle, string> = {
  planned: 'Planejado',
  active: 'Ativo',
  paused: 'Pausado',
  abandoned: 'Abandonado',
  completed: 'Concluído',
};

const lifecycleTone: Record<ProjectLifecycle, string> = {
  planned: 'sky',
  active: 'mint',
  paused: 'gold',
  abandoned: 'rose',
  completed: 'violet',
};

const relationLabel: Record<ProjectRelationType, string> = {
  depends_on: 'Depende de',
  parent_of: 'Projeto pai de',
  related_to: 'Relacionado a',
};

const priorities: TaskPriority[] = ['urgent', 'high', 'normal', 'low', 'none'];

function formatTarget(p: Project) {
  if (p.targetPrecision === 'none' || !p.targetValue) return null;
  if (p.targetPrecision === 'day') return fmtDate(p.targetValue);
  if (p.targetPrecision === 'month') {
    const [y, m] = p.targetValue.split('-');
    return `${m}/${y}`;
  }
  return p.targetValue;
}

export default function Projects() {
  const { scope, state, stateQuery, run, pending } = useV1();
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(search);
  const [tab, setTab] = useState<'active' | 'completed' | 'archived'>('active');
  const [lifeFilter, setLifeFilter] = useState<'all' | Exclude<ProjectLifecycle, 'completed'>>('all');
  const [sortBy, setSortBy] = useState<'position' | 'name' | 'target' | 'progress' | 'updatedAt'>('position');
  const [page, setPage] = useState(0);
  const [q, setQ] = useState('');
  const [templateCatalog, setTemplateCatalog] = useState(false);
  const [createError, setCreateError] = useState('');
  const [createMode, setCreateMode] = useState<'quick' | 'full'>('quick');
  const [creating, setCreating] = useState(params.get('novo') === '1');
  const [form, setForm] = useState({
    name: '',
    outcome: '',
    description: '',
    criteria: '',
    lifecycle: 'planned' as Exclude<ProjectLifecycle, 'completed'>,
    targetPrecision: 'none' as ProjectTargetPrecision,
    targetValue: '',
  });
  const selectedId = params.get('id');

  useEffect(() => {
    if (params.get('novo') === '1') setCreating(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const allProjects = state?.projects ?? [];
  const activeCount = allProjects.filter((p) => !p.archivedAt && p.lifecycle !== 'completed').length;
  const completedCount = allProjects.filter((p) => !p.archivedAt && p.lifecycle === 'completed').length;
  const archivedCount = allProjects.filter((p) => !!p.archivedAt).length;

  const list = useMemo(() => {
    const filtered = allProjects
      .filter((p) =>
        tab === 'archived'
          ? !!p.archivedAt
          : tab === 'completed'
            ? !p.archivedAt && p.lifecycle === 'completed'
            : !p.archivedAt && p.lifecycle !== 'completed',
      )
      .filter((p) => (tab === 'active' && lifeFilter !== 'all' ? p.lifecycle === lifeFilter : true))
      .filter((p) => {
        const term = q.trim().toLowerCase();
        if (!term) return true;
        return (
          p.name.toLowerCase().includes(term) ||
          (p.outcome ?? '').toLowerCase().includes(term) ||
          (p.description ?? '').toLowerCase().includes(term)
        );
      });
    return [...filtered].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'pt-BR');
      if (sortBy === 'target') return (a.targetValue ?? '9999').localeCompare(b.targetValue ?? '9999');
      if (sortBy === 'progress') return projectProgress(state, b).pct - projectProgress(state, a).pct;
      if (sortBy === 'updatedAt') return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
      return (a.position ?? 0) - (b.position ?? 0);
    });
  }, [allProjects, tab, lifeFilter, q, sortBy, state]);

  useEffect(() => {
    setPage(0);
  }, [tab, lifeFilter, q, sortBy, scope]);

  const PAGE_SIZE = 18;
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const pagedList = list.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const selected = allProjects.find((p) => p.id === selectedId) ?? null;

  const summary = useMemo(() => {
    const active = allProjects.filter((p) => !p.archivedAt && p.lifecycle !== 'completed');
    const avgPct = active.length
      ? Math.round(active.reduce((acc, p) => acc + projectProgress(state, p).pct, 0) / active.length)
      : 0;
    const msDone = (state?.milestones ?? []).filter((m) => m.status === 'achieved').length;
    const msTotal = (state?.milestones ?? []).length;
    const openTasks = (state?.tasks ?? []).filter(
      (t) => !!t.projectId && !t.archivedAt && t.status !== 'completed' && t.status !== 'cancelled',
    ).length;
    return { avgPct, msDone, msTotal, openTasks };
  }, [allProjects, state]);

  const create = async () => {
    if (!form.name.trim() || pending) return;
    setCreateError('');
    const targetVal =
      form.targetPrecision === 'none' ? null : form.targetValue.trim() || null;
    const r = await run(
      {
        type: 'project.create',
        scope,
        name: form.name.trim(),
        outcome: form.outcome.trim(),
        details: {
          description: form.description.trim(),
          criteria: form.criteria.trim(),
          lifecycle: form.lifecycle,
          targetPrecision: targetVal ? form.targetPrecision : 'none',
          targetValue: targetVal,
        },
      },
      'Projeto criado.',
      { onError: (error) => setCreateError(error instanceof Error ? error.message : 'Não foi possível criar o projeto.') },
    );
    if (r) {
      setCreating(false);
      setForm({
        name: '',
        outcome: '',
        description: '',
        criteria: '',
        lifecycle: 'planned',
        targetPrecision: 'none',
        targetValue: '',
      });
      navigate(`/projetos?id=${r.receipt.entityId}`);
    }
  };

  return (
    <>
      <PageHead kicker="Ambiente · Projetos" title="Projetos" sub="Resultados esperados, critérios, ciclo de vida, etapas, marcos, relações e conclusão.">
        <button className="c-secondary" onClick={() => setTemplateCatalog(true)} data-testid="button-project-templates"><BookmarkPlus size={14} /> Modelos</button>
        <button className="c-primary" onClick={() => setCreating(true)} data-testid="button-new-project">
          <Plus size={14} /> Novo projeto
        </button>
      </PageHead>

      <section className="c-overview">
        <Stat tone="mint" icon={<FolderKanban size={13} />} label="Projetos em curso" value={activeCount} detail={`${completedCount} concluídos`} testid="stat-projects-active" />
        <Stat tone="sky" icon={<ListChecks size={13} />} label="Tarefas em projetos" value={summary.openTasks} detail="abertas neste âmbito" testid="stat-projects-tasks" />
        <Stat tone="gold" icon={<Flag size={13} />} label="Marcos atingidos" value={`${summary.msDone}/${summary.msTotal}`} detail="metas verificáveis" testid="stat-projects-milestones" />
        <Stat tone="violet" icon={<Target size={13} />} label="Progresso médio" value={`${summary.avgPct}%`} detail="projetos ativos" testid="stat-projects-avg" />
      </section>

      <div className="c-toolbar">
        <div className="c-filter">
          <button data-active={tab === 'active'} aria-pressed={tab === 'active'} onClick={() => setTab('active')} data-testid="tab-active">
            Em curso <span className="c-mono" style={{ opacity: 0.6 }}>{activeCount}</span>
          </button>
          <button data-active={tab === 'completed'} aria-pressed={tab === 'completed'} onClick={() => setTab('completed')} data-testid="tab-completed">
            Concluídos <span className="c-mono" style={{ opacity: 0.6 }}>{completedCount}</span>
          </button>
          <button data-active={tab === 'archived'} aria-pressed={tab === 'archived'} onClick={() => setTab('archived')} data-testid="tab-archived">
            Arquivados <span className="c-mono" style={{ opacity: 0.6 }}>{archivedCount}</span>
          </button>
        </div>

        {tab === 'active' && (
          <div className="c-filter">
            <button data-active={lifeFilter === 'all'} aria-pressed={lifeFilter === 'all'} onClick={() => setLifeFilter('all')}>Todos</button>
            {(['active', 'planned', 'paused', 'abandoned'] as const).map((lf) => (
              <button key={lf} data-active={lifeFilter === lf} aria-pressed={lifeFilter === lf} onClick={() => setLifeFilter(lf)}>
                {lifecycleLabel[lf]}
              </button>
            ))}
          </div>
        )}

        <DarkSelect
          value={sortBy}
          onChange={(v) => setSortBy(v as typeof sortBy)}
          options={[
            { value: 'position', label: 'Ordem manual' },
            { value: 'name', label: 'Nome (A–Z)' },
            { value: 'target', label: 'Prazo-alvo' },
            { value: 'progress', label: 'Maior progresso' },
            { value: 'updatedAt', label: 'Atualizados recentemente' },
          ]}
          ariaLabel="Ordenar projetos"
          style={{ width: 195 }}
        />

        <div className="c-search c-grow">
          <Search size={14} />
          <input aria-label="Buscar projetos por nome, resultado ou descrição" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome, resultado ou descrição" data-testid="input-search-projects" />
        </div>
      </div>

      {stateQuery.isLoading ? (
        <Skeleton rows={3} h={100} />
      ) : stateQuery.isError ? (
        <ErrorState error={stateQuery.error} onRetry={() => stateQuery.refetch()} />
      ) : list.length === 0 ? (
        <Empty
          icon={<FolderKanban size={18} />}
          title={tab === 'active' ? 'Nenhum projeto neste filtro' : tab === 'completed' ? 'Nenhum projeto concluído' : 'Nenhum projeto arquivado'}
          action={tab === 'active' ? <button className="c-primary" onClick={() => setCreating(true)}><Plus size={13} /> Criar projeto</button> : undefined}
        >
          {tab === 'active'
            ? 'Defina nome, resultado esperado, critérios de conclusão, prazo-alvo e ciclo de vida.'
            : tab === 'completed'
              ? 'Projetos encerrados com evidência ou conclusão simples ficam registrados aqui.'
              : 'Projetos arquivados podem ser consultados ou restaurados a qualquer momento.'}
        </Empty>
      ) : (
        <>
          <div className="c-projectgrid">
            {pagedList.map((p, i) => {
              const pr = projectProgress(state, p);
              const tone = tones[i % tones.length];
              const targetStr = formatTarget(p);
              const stageCount = (state?.stages ?? []).filter((s) => s.projectId === p.id).length;
              return (
                <button
                  key={p.id}
                  className="c-project"
                  data-active={p.id === selectedId}
                  onClick={() => navigate(`/projetos?id=${p.id}`)}
                  data-testid={`card-project-${p.id}`}
                >
                  <div className="c-project-top">
                    <span className="c-tone-dot" data-tone={tone} />
                    <span className="c-projectname" style={{ flex: 1 }}>{p.name}</span>
                    <span className="c-tag" data-tone={lifecycleTone[p.lifecycle]}>{lifecycleLabel[p.lifecycle]}</span>
                  </div>
                  <div className="c-item-sub" style={{ minHeight: 20, marginTop: 6 }}>
                    {p.outcome || p.description || 'Sem resultado definido'}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {targetStr && (
                      <span className="c-tag" data-tone="sky"><CalendarDays size={10} /> Alvo {targetStr}</span>
                    )}
                    {stageCount > 0 && <span className="c-tag">{stageCount} etapas</span>}
                    {p.criteria && <span className="c-tag" data-tone="mint">Critério definido</span>}
                  </div>
                  <div className="c-project-bottom">
                    <span className="c-project-percent">{pr.pct}%</span>
                    <span className="c-project-note">{pr.done}/{pr.tasks} tarefas · {pr.milestonesDone}/{pr.milestones} marcos</span>
                  </div>
                  <div className="c-progress-lg">
                    <div className="c-progress" data-tone={tone} style={{ width: `${pr.pct}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
          {totalPages > 1 && (
            <div className="c-toolbar" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
              <span className="c-panel-sub">Mostrando {page * PAGE_SIZE + 1}–{Math.min(list.length, (page + 1) * PAGE_SIZE)} de {list.length}</span>
              <button className="c-secondary c-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Anterior</button>
              <button className="c-secondary c-sm" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>Próxima</button>
            </div>
          )}
        </>
      )}

      {templateCatalog && <ProjectTemplateCatalog key={scope} onClose={() => setTemplateCatalog(false)} onCreated={(id) => { setTemplateCatalog(false); navigate(`/projetos?id=${id}`); }} />}
      {selected && <ProjectDrawer project={selected} onClose={() => navigate('/projetos')} />}

      <Modal
        open={creating}
        onClose={() => { if (!pending) setCreating(false); }}
        kicker={`Novo projeto · ${scope}`}
        title="Criar projeto"
        footer={
          <>
            <button className="c-secondary" onClick={() => setCreating(false)}>Cancelar</button>
            <button className="c-primary" disabled={!form.name.trim() || pending} onClick={create} data-testid="button-submit-project">
              Criar projeto
            </button>
          </>
        }
      >
        <div className="c-tabs" aria-label="Modo de criação"><button data-active={createMode === 'quick'} aria-pressed={createMode === 'quick'} onClick={() => setCreateMode('quick')}>Captura rápida</button><button data-active={createMode === 'full'} aria-pressed={createMode === 'full'} onClick={() => setCreateMode('full')}>Editor completo</button></div><p className="c-panel-sub">Alternar preserva todos os campos. A captura sugere Planejado; a situação escolhida no editor completo será respeitada.</p>{createError && <p role="alert">{createError} Os campos foram preservados.</p>}
        <Field label="Nome do projeto *">
          <input className="c-input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Lançamento do portal V2" data-testid="input-project-name" />
        </Field>
        <Field label="Resultado esperado">
          <input className="c-input" value={form.outcome} onChange={(e) => setForm({ ...form, outcome: e.target.value })} placeholder="Qual entrega concreta define o sucesso?" data-testid="input-project-outcome" />
        </Field>
        <div hidden={createMode !== 'full'}>
        <div className="c-row">
          <Field label="Ciclo de vida">
            <DarkSelect
              value={form.lifecycle}
              onChange={(v) => setForm({ ...form, lifecycle: v as Exclude<ProjectLifecycle, 'completed'> })}
              options={[
                { value: 'active', label: 'Ativo' },
                { value: 'planned', label: 'Planejado' },
                { value: 'paused', label: 'Pausado' },
                { value: 'abandoned', label: 'Abandonado' },
              ]}
              testId="select-project-lifecycle"
            />
          </Field>
          <Field label="Precisão do prazo-alvo">
            <DarkSelect
              value={form.targetPrecision}
              onChange={(v) => setForm({ ...form, targetPrecision: v as ProjectTargetPrecision, targetValue: '' })}
              options={[
                { value: 'none', label: 'Sem prazo-alvo' },
                { value: 'day', label: 'Dia exato' },
                { value: 'month', label: 'Mês / Ano' },
                { value: 'year', label: 'Ano' },
              ]}
              testId="select-project-target-precision"
            />
          </Field>
        </div>
        {form.targetPrecision !== 'none' && (
          <Field label={form.targetPrecision === 'day' ? 'Data-alvo' : form.targetPrecision === 'month' ? 'Mês-alvo (MM/AAAA)' : 'Ano-alvo (AAAA)'}>
            {form.targetPrecision === 'day' ? (
              <DatePicker value={form.targetValue} onChange={(v) => setForm({ ...form, targetValue: v })} testId="input-project-target" />
            ) : form.targetPrecision === 'month' ? (
              <MonthPicker value={form.targetValue} onChange={(v) => setForm({ ...form, targetValue: v })} testId="input-project-target" />
            ) : (
              <input className="c-input" type="number" min={2024} max={2050} placeholder="2026" value={form.targetValue} onChange={(e) => setForm({ ...form, targetValue: e.target.value })} data-testid="input-project-target" />
            )}
          </Field>
        )}
        <Field label="Critérios de conclusão">
          <textarea className="c-input" value={form.criteria} onChange={(e) => setForm({ ...form, criteria: e.target.value })} placeholder="Checklist objetivo para confirmar que o projeto foi concluído" data-testid="input-project-criteria" />
        </Field>
        <Field label="Descrição e contexto">
          <textarea className="c-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Escopo, restrições, premissas e notas importantes..." data-testid="input-project-description" />
        </Field>
        <p className="c-panel-sub">Após criar, o editor permite organizar etapas, marcos, relações e acompanhamentos; modelos com estrutura completa estão no catálogo.</p>
        </div>
      </Modal>
    </>
  );
}

function ProjectDrawer({ project, onClose }: { project: Project; onClose: () => void }) {
  const { scope, state, stateQuery, run, post, pending } = useV1();
  const [baseVersion, setBaseVersion] = useState(project.version);
  const [draftError, setDraftError] = useState('');
  const [reloadDraft, setReloadDraft] = useState(0);
  const editAttempt = useRef<{ payload: string; id: string } | null>(null);
  const taskCreateAttempt = useRef<{ payload: string; id: string } | null>(null);
  const [dtab, setDtab] = useState<'overview' | 'structure' | 'tasks' | 'relations'>('overview');
  const returnFocusRef = useRef<HTMLElement | null>(
    document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : document.querySelector<HTMLElement>('[data-testid="text-page-title"], [data-testid="text-greeting"]'),
  );

  // Editable details
  const [name, setName] = useState(project.name);
  const [outcome, setOutcome] = useState(project.outcome ?? '');
  const [description, setDescription] = useState(project.description ?? '');
  const [criteria, setCriteria] = useState(project.criteria ?? '');
  const [lifecycle, setLifecycle] = useState<Exclude<ProjectLifecycle, 'completed'>>(
    project.lifecycle === 'completed' ? 'active' : project.lifecycle,
  );
  const [targetPrecision, setTargetPrecision] = useState<ProjectTargetPrecision>(project.targetPrecision ?? 'none');
  const [targetValue, setTargetValue] = useState(project.targetValue ?? '');

  useEffect(() => {
    setName(project.name);
    setOutcome(project.outcome ?? '');
    setDescription(project.description ?? '');
    setCriteria(project.criteria ?? '');
    setLifecycle(project.lifecycle === 'completed' ? 'active' : project.lifecycle);
    setTargetPrecision(project.targetPrecision ?? 'none');
    setTargetValue(project.targetValue ?? '');
    setBaseVersion(project.version);
    setDraftError('');
  }, [project.id, reloadDraft]); // Atualização remota não apaga edição em andamento.

  // Structure state
  const [stageName, setStageName] = useState('');
  const [editingStageId, setEditingStageId] = useState<string | null>(null);
  const [editingStageName, setEditingStageName] = useState('');
  const [msForm, setMsForm] = useState({ title: '', criteria: '', dueDate: '' });
  const [msEvidence, setMsEvidence] = useState<Record<string, string>>({});
  const [msCriteria, setMsCriteria] = useState<Record<string, string>>({});

  // Linked task form
  const [taskForm, setTaskForm] = useState({ title: '', stageId: '', priority: 'normal' as TaskPriority, dueDate: '', estimate: '' });

  // Relations form
  const [relTarget, setRelTarget] = useState('');
  const [relType, setRelType] = useState<ProjectRelationType>('depends_on');
  const [relStrength, setRelStrength] = useState<ProjectRelationStrength>('required');

  // Lifecycle modals
  const [completeModal, setCompleteModal] = useState(false);
  const [completeSimple, setCompleteSimple] = useState(true);
  const [completeEvidence, setCompleteEvidence] = useState('');
  const [completeBulk, setCompleteBulk] = useState<'keep' | 'complete' | 'archive'>('keep');
  const [archiveModal, setArchiveModal] = useState(false);
  const [archiveHandling, setArchiveHandling] = useState<'keep' | 'detach' | 'archive'>('keep');
  const [tplError, setTplError] = useState('');
  const [tplModal, setTplModal] = useState(false);
  const [tplName, setTplName] = useState(`${project.name} (Modelo)`);
  const [tplDesc, setTplDesc] = useState('');
  const [discardConfirm, setDiscardConfirm] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);

  const stages = (state?.stages ?? []).filter((s) => s.projectId === project.id).sort((a, b) => a.position - b.position);
  const milestones = (state?.milestones ?? []).filter((m) => m.projectId === project.id);
  const tasks = (state?.tasks ?? []).filter((t) => t.projectId === project.id && !t.archivedAt);
  const relations = (state?.relations ?? []).filter((r) => r.fromProjectId === project.id || r.toProjectId === project.id);
  const completions = (state?.completions ?? []).filter((c) => c.projectId === project.id).sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
  const otherProjects = (state?.projects ?? []).filter((p) => p.id !== project.id && !p.archivedAt);
  const pr = projectProgress(state, project);
  const isBlocked = (t: { dependencyIds?: string[] }) =>
    (t.dependencyIds ?? []).some((id) => {
      const dep = state?.tasks.find((x) => x.id === id);
      return !dep || dep.status !== 'completed';
    });

  const saveGeneral = async () => {
    if (!name.trim()) return;
    setDraftError('');
    const tv = targetPrecision === 'none' ? null : targetValue.trim() || null;
    const body = { expectedVersion: baseVersion, draft: { name: name.trim(), outcome: outcome.trim(), description: description.trim(), criteria: criteria.trim(), lifecycle, targetPrecision: tv ? targetPrecision : 'none', targetValue: tv } };
    const payload = JSON.stringify(body);
    if (editAttempt.current?.payload !== payload) editAttempt.current = { payload, id: crypto.randomUUID() };
    const result = await post<{ item: Project }>(`/api/v1/projects/${project.id}/editor?scope=${project.scope}`, { ...body, operationId: editAttempt.current!.id }, 'Projeto salvo.', { onError: e => { setDraftError(e instanceof Error ? e.message : 'Não foi possível salvar. O rascunho foi preservado.'); void stateQuery.refetch(); } });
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
          <aside className="c-drawer" data-testid="drawer-project">
        <div className="c-modal-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <small>PROJETO · {project.archivedAt ? 'ARQUIVADO' : lifecycleLabel[project.lifecycle].toUpperCase()}</small>
            <DialogPrimitive.Title asChild><h2 data-testid="text-project-name">{project.name}</h2></DialogPrimitive.Title>
          </div>
          <DialogPrimitive.Close asChild>
            <button className="c-iconbtn" aria-label={`Fechar projeto ${project.name}`} data-testid="button-close-drawer"><X size={15} /></button>
          </DialogPrimitive.Close>
        </div>

        <div style={{ padding: '0 18px', borderBottom: '1px solid var(--line)' }}>
          <div className="c-tabs" style={{ marginBottom: 0, borderBottom: 0 }}>
            <button data-active={dtab === 'overview'} aria-pressed={dtab === 'overview'} onClick={() => setDtab('overview')}>Visão e Detalhes</button>
            <button data-active={dtab === 'structure'} aria-pressed={dtab === 'structure'} onClick={() => setDtab('structure')}>Etapas ({stages.length}) & Marcos ({milestones.length})</button>
            <button data-active={dtab === 'tasks'} aria-pressed={dtab === 'tasks'} onClick={() => setDtab('tasks')}>Tarefas ({tasks.length})</button>
            <button data-active={dtab === 'relations'} aria-pressed={dtab === 'relations'} onClick={() => setDtab('relations')}>Relações ({relations.length})</button>
          </div>
        </div>

        <div className="c-modal-body">
          {draftError && <div role="alert" className="c-sync"><p>{draftError}</p><button className="c-secondary c-sm" disabled={pending || stateQuery.isFetching} onClick={() => void stateQuery.refetch()}>Consultar versão atual sem apagar rascunho</button></div>}
          {!pending && project.version !== baseVersion && <div role="status" className="c-sync">Este registro mudou após a abertura. Seu rascunho foi preservado. <button className="c-secondary c-sm" disabled={pending} onClick={() => setReloadDraft(v => v + 1)}>Descartar rascunho e carregar versão atual</button></div>}
          {dtab === 'overview' && (
            <>
              <div className="c-card c-pad">
                <div className="c-project-bottom" style={{ marginTop: 0 }}>
                  <span className="c-project-percent" data-testid="text-project-progress">{pr.pct}%</span>
                  <span className="c-project-note">{pr.done}/{pr.tasks} tarefas · {pr.milestonesDone}/{pr.milestones} marcos</span>
                </div>
                <div className="c-progress-lg"><div className="c-progress" style={{ width: `${pr.pct}%` }} /></div>
                <div className="c-action-bar" style={{ marginTop: 12 }}>
                  <Link className="c-primary" href={`/projetos/${project.id}/desenvolvimento`}>Abrir execução do projeto</Link>
                  <details className="c-more c-row-menu" data-testid="menu-project-actions">
                    <summary aria-label="Mais ações do projeto">Mais ações</summary>
                    <div className="c-row-menu-list">
                  {!project.archivedAt && project.lifecycle !== 'completed' && (
                    <button className="c-secondary" onClick={() => setCompleteModal(true)} data-testid="button-open-complete-project">
                      <CheckCircle2 size={13} /> Concluir projeto
                    </button>
                  )}
                  {project.lifecycle === 'completed' && !project.archivedAt && (
                    <button className="c-secondary" onClick={() => void run({ type: 'project.reopen', scope, projectId: project.id, expectedVersion: project.version }, 'Projeto reaberto.')} data-testid="button-reopen-project">
                      <RotateCcw size={13} /> Reabrir
                    </button>
                  )}
                  <button className="c-secondary" onClick={() => { setTplName(`${project.name} (Modelo)`); setTplError(''); setTplModal(true); }}>
                    <BookmarkPlus size={13} /> Salvar modelo
                  </button>
                  {project.archivedAt ? (
                    <button className="c-secondary" onClick={() => void run({ type: 'project.restore', scope, projectId: project.id, expectedVersion: project.version, reviewRevision: state?.revision }, 'Projeto restaurado.')} data-testid="button-restore-project">
                      <ArchiveRestore size={13} /> Restaurar
                    </button>
                  ) : (
                    <button className="c-secondary" onClick={() => setArchiveModal(true)} data-testid="button-archive-project">
                      <Archive size={13} /> Arquivar
                    </button>
                  )}
                  <button className="c-secondary c-danger" onClick={() => { setDiscardConfirm(''); setDiscardOpen(true); }} data-testid="button-discard-project">
                    <Trash2 size={13} /> Descartar
                  </button>
                    </div>
                  </details>
                </div>
              </div>

              {completions.length > 0 && (
                <details className="c-card c-pad c-more-card" style={{ display: 'grid', gap: 6 }} data-testid="card-project-completions">
                  <summary><CheckCircle2 size={13} color="var(--mint)" /> Registro de conclusão e evidência <span className="c-panel-sub">{completions.length}</span></summary>
                  {completions.slice(0, 3).map((c) => (
                    <div key={c.id} className="c-item" style={{ padding: '8px 10px' }}>
                      <div className="c-item-main">
                        <div className="c-item-title">{c.mode === 'simple' ? 'Conclusão simples' : 'Conclusão formal'} · {fmtDateTime(c.confirmedAt)}</div>
                        <div className="c-item-sub">
                          {c.evidence ? `Evidência: ${c.evidence}` : 'Sem evidência adicional'}
                          {c.criteria ? ` · Critério: ${c.criteria}` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </details>
              )}

              <details className="c-card c-pad c-more-card" data-testid="project-registry">
                <summary><Pencil size={13} color="var(--mint)" /> Cadastro do projeto <span className="c-panel-sub">nome, resultado, prazo e critérios</span></summary>
                <Field label="Nome">
                  <input className="c-input" value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label="Resultado esperado">
                  <input className="c-input" value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="Qual entrega concreta comprova o resultado?" />
                </Field>
                <div className="c-row">
                  <Field label="Ciclo de vida">
                    <DarkSelect
                      disabled={project.lifecycle === 'completed'}
                      value={lifecycle}
                      onChange={(v) => setLifecycle(v as Exclude<ProjectLifecycle, 'completed'>)}
                      options={[
                        { value: 'active', label: 'Ativo' },
                        { value: 'planned', label: 'Planejado' },
                        { value: 'paused', label: 'Pausado' },
                        { value: 'abandoned', label: 'Abandonado' },
                      ]}
                    />
                  </Field>
                  <Field label="Precisão do prazo-alvo">
                    <DarkSelect
                      disabled={project.lifecycle === 'completed'}
                      value={targetPrecision}
                      onChange={(v) => { setTargetPrecision(v as ProjectTargetPrecision); setTargetValue(''); }}
                      options={[
                        { value: 'none', label: 'Sem prazo-alvo' },
                        { value: 'day', label: 'Dia exato' },
                        { value: 'month', label: 'Mês / Ano' },
                        { value: 'year', label: 'Ano' },
                      ]}
                    />
                  </Field>
                </div>
                {targetPrecision !== 'none' && (
                  <Field label="Prazo-alvo">
                    {targetPrecision === 'day' ? (
                      <DatePicker value={targetValue} onChange={setTargetValue} />
                    ) : targetPrecision === 'month' ? (
                      <MonthPicker value={targetValue} onChange={setTargetValue} />
                    ) : (
                      <input className="c-input" type="number" min={2024} max={2050} value={targetValue} onChange={(e) => setTargetValue(e.target.value)} />
                    )}
                  </Field>
                )}
                <Field label="Critérios de conclusão">
                  <textarea className="c-input" value={criteria} onChange={(e) => setCriteria(e.target.value)} placeholder="O que precisa estar verificado para encerrar?" />
                </Field>
                <Field label="Descrição e notas">
                  <textarea className="c-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Detalhes, escopo, decisões..." />
                </Field>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button className="c-primary" disabled={pending || !name.trim()} onClick={() => void saveGeneral()} data-testid="button-save-project-details">
                    <Save size={13} /> Salvar alterações
                  </button>
                </div>
              </details>
            </>
          )}

          {dtab === 'structure' && (
            <>
              <section className="c-card c-pad">
                <div className="c-panel-title">
                  <div className="c-panel-heading"><Layers size={14} color="var(--sky)" /><h3>Etapas do projeto</h3></div>
                  <span className="c-panel-sub">{stages.length} etapas</span>
                </div>
                <div className="c-list">
                  {stages.map((s, stageIndex) => (
                    <div className="c-item" key={s.id}>
                      <span className="c-tone-dot" data-tone="sky" />
                      {editingStageId === s.id ? (
                        <div style={{ display: 'flex', gap: 6, flex: 1 }}>
                          <input className="c-input" aria-label="Nome da etapa" value={editingStageName} onChange={(e) => setEditingStageName(e.target.value)} />
                          <button className="c-primary c-sm" onClick={async () => {
                            if (await run({ type: 'stage.update', scope, stageId: s.id, expectedVersion: s.version, name: editingStageName.trim() }, 'Etapa renomeada.')) setEditingStageId(null);
                          }}>Salvar</button>
                          <button className="c-secondary c-sm" onClick={() => setEditingStageId(null)}>Cancelar</button>
                        </div>
                      ) : (
                        <>
                          <div className="c-item-main">
                            <div className="c-item-title">{s.name}</div>
                            {(() => {
                              const st = stageExecutionStats(tasks, s.id, stages);
                              const stageTasks = tasks.filter((t) => t.stageId === s.id && t.status !== 'completed' && t.status !== 'cancelled' && !t.archivedAt);
                              const blocked = stageTasks.filter((t) => isBlocked(t)).length;
                              return (
                                <>
                                  <div className="c-item-sub" data-testid={`stage-progress-${s.id}`}>
                                    {st.total === 0 ? 'Etapa sem tarefas · não é concluída automaticamente' : `${st.done}/${st.total} concluídas · ${st.open} pendentes${blocked ? ` · ${blocked} bloqueada(s)` : ''}`}
                                  </div>
                                  <div className="c-progress-lg" role="progressbar" aria-label={`Progresso da etapa ${s.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={st.pct}>
                                    <div className="c-progress" data-tone="sky" style={{ width: `${st.pct}%` }} />
                                  </div>
                                </>
                              );
                            })()}
                          </div>
                          <div className="c-item-actions">
                            <button className="c-secondary c-sm" disabled={pending || stageIndex === 0} onClick={() => void run({ type: 'stage.reorder', scope, stageId: s.id, expectedVersion: s.version, position: stageIndex - 1 }, 'Etapa movida.')} aria-label={`Mover etapa ${s.name} para cima`}><ArrowUp size={11} /></button>
                            <button className="c-secondary c-sm" disabled={pending || stageIndex === stages.length - 1} onClick={() => void run({ type: 'stage.reorder', scope, stageId: s.id, expectedVersion: s.version, position: stageIndex + 1 }, 'Etapa movida.')} aria-label={`Mover etapa ${s.name} para baixo`}><ArrowDown size={11} /></button>
                            <button className="c-secondary c-sm" onClick={() => { setEditingStageId(s.id); setEditingStageName(s.name); }} aria-label="Renomear etapa"><Pencil size={11} /></button>
                            <button className="c-secondary c-sm c-danger" onClick={() => void run({ type: 'stage.delete', scope, stageId: s.id, expectedVersion: s.version, destinationStageId: null }, 'Etapa removida.')} aria-label="Remover etapa"><Trash2 size={11} /></button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                  <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                    <input className="c-input" value={stageName} onChange={(e) => setStageName(e.target.value)} placeholder="Nome da nova etapa (ex.: Descoberta, Execução, Validação)" data-testid="input-stage-name" />
                    <button className="c-primary" disabled={!stageName.trim() || pending} onClick={async () => { if (await run({ type: 'stage.create', scope, projectId: project.id, name: stageName.trim() }, 'Etapa criada.')) setStageName(''); }} data-testid="button-add-stage"><Plus size={13} /> Adicionar</button>
                  </div>
                </div>
              </section>

              <section className="c-card c-pad">
                <div className="c-panel-title">
                  <div className="c-panel-heading"><Flag size={14} color="var(--gold)" /><h3>Marcos verificáveis</h3></div>
                  <span className="c-panel-sub">{milestones.filter((m) => m.status === 'achieved').length}/{milestones.length}</span>
                </div>
                <div className="c-list">
                  {milestones.map((m) => (
                    <div className="c-card c-pad" key={m.id} style={{ background: '#0d141b' }} data-testid={`row-milestone-${m.id}`}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Target size={14} color={m.status === 'achieved' ? 'var(--mint)' : 'var(--gold)'} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="c-item-title">{m.title}</div>
                          <div className="c-item-sub">
                            {m.dueDate ? `Alvo ${fmtDate(m.dueDate)}` : 'Sem data-alvo'}
                            {m.criteria ? ` · Critério: ${m.criteria}` : ''}
                          </div>
                        </div>
                        <button
                          className={m.status === 'achieved' ? 'c-secondary c-sm' : 'c-primary c-sm'}
                          onClick={() => void run({
                            type: 'milestone.update',
                            scope,
                            milestoneId: m.id,
                            expectedVersion: m.version,
                            title: m.title,
                            criteria: (msCriteria[m.id] ?? m.criteria).trim(),
                            dueDate: m.dueDate,
                            evidence: (msEvidence[m.id] ?? m.evidence).trim(),
                            status: m.status === 'achieved' ? 'pending' : 'achieved',
                          }, m.status === 'achieved' ? 'Marco reaberto.' : 'Marco atingido.')}
                          data-testid={`button-toggle-milestone-${m.id}`}
                          aria-label={m.status === 'achieved' ? `Reabrir marco ${m.title}` : `Marcar marco ${m.title} como atingido`}
                        >
                          {m.status === 'achieved' ? <><RotateCcw size={11} /> Reabrir</> : <><Check size={11} /> Atingido</>}
                        </button>
                        <button className="c-secondary c-sm c-danger" onClick={() => void run({ type: 'milestone.delete', scope, milestoneId: m.id, expectedVersion: m.version }, 'Marco removido.')} aria-label={`Remover marco ${m.title}`}><Trash2 size={11} /></button>
                      </div>
                      <details className="c-more" style={{ marginTop: 8 }} open={m.status !== 'achieved' && !(m.criteria && m.evidence)} data-testid={`details-milestone-${m.id}`}>
                      <summary>Critério e evidência{m.status === 'achieved' ? ' (registrados)' : m.criteria && m.evidence ? ' (preenchidos)' : ' (obrigatórios para atingir)'}</summary>
                      <div className="c-row">
                        <input
                          className="c-input"
                          style={{ minHeight: 30, fontSize: 12 }}
                          aria-label={`Critério do marco ${m.title}`}
                          value={msCriteria[m.id] ?? m.criteria}
                          onChange={(e) => setMsCriteria({ ...msCriteria, [m.id]: e.target.value })}
                          placeholder="Critério verificável do marco (obrigatório para atingir)"
                        />
                        <input
                          className="c-input"
                          style={{ minHeight: 30, fontSize: 12 }}
                          value={msEvidence[m.id] ?? m.evidence}
                          onChange={(e) => setMsEvidence({ ...msEvidence, [m.id]: e.target.value })}
                          placeholder="Evidência de conclusão do marco (obrigatória para atingir)"
                          aria-label={`Evidência do marco ${m.title}`}
                        />
                      </div>
                      </details>
                    </div>
                  ))}
                  <div className="c-card c-pad" style={{ background: '#0c131a', display: 'grid', gap: 8, marginTop: 4 }}>
                    <div className="c-panel-sub">Novo marco</div>
                    <div className="c-row">
                      <input className="c-input" value={msForm.title} onChange={(e) => setMsForm({ ...msForm, title: e.target.value })} placeholder="Título do marco" data-testid="input-milestone-title" />
                      <DatePicker value={msForm.dueDate} onChange={(v) => setMsForm({ ...msForm, dueDate: v })} placeholder="Data-alvo" testId="input-milestone-due" />
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input className="c-input" value={msForm.criteria} onChange={(e) => setMsForm({ ...msForm, criteria: e.target.value })} placeholder="Critério de aceitação do marco" />
                      <button className="c-primary" disabled={!msForm.title.trim() || pending} onClick={async () => {
                        if (await run({ type: 'milestone.create', scope, projectId: project.id, title: msForm.title.trim(), criteria: msForm.criteria.trim(), dueDate: msForm.dueDate || null }, 'Marco criado.')) {
                          setMsForm({ title: '', criteria: '', dueDate: '' });
                        }
                      }} data-testid="button-add-milestone"><Plus size={13} /> Criar marco</button>
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}

          {dtab === 'tasks' && (
            <section className="c-card c-pad">
              <div className="c-panel-title">
                <div className="c-panel-heading"><Check size={14} color="var(--mint)" /><h3>Tarefas do projeto</h3></div>
                <span className="c-panel-sub">{pr.done}/{tasks.length} concluídas</span>
              </div>
              <div className="c-card c-pad" style={{ background: '#0c131a', display: 'grid', gap: 8, marginBottom: 12 }}>
                <input className="c-input" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} placeholder="Título da nova tarefa neste projeto" data-testid="input-project-task" />
                <div className="c-row3">
                  <DarkSelect
                    value={taskForm.stageId}
                    onChange={(v) => setTaskForm({ ...taskForm, stageId: v })}
                    options={[{ value: '', label: 'Sem etapa' }, ...stages.map((s) => ({ value: s.id, label: s.name }))]}
                  />
                  <DarkSelect
                    value={taskForm.priority}
                    onChange={(v) => setTaskForm({ ...taskForm, priority: v as TaskPriority })}
                    options={priorities.map((p) => ({ value: p, label: priorityLabel[p] }))}
                  />
                  <DatePicker value={taskForm.dueDate} onChange={(v) => setTaskForm({ ...taskForm, dueDate: v })} placeholder="Prazo" />
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input className="c-input" style={{ maxWidth: 160 }} type="number" min={1} value={taskForm.estimate} onChange={(e) => setTaskForm({ ...taskForm, estimate: e.target.value })} placeholder="Estimativa (min)" />
                  <button
                    className="c-primary"
                    disabled={!taskForm.title.trim() || pending}
                    onClick={async () => {
                      // Uma única operação atômica: tarefa, projeto e etapa são gravados juntos ou não são gravados.
                      const draft = { title: taskForm.title.trim(), projectId: project.id, stageId: taskForm.stageId || null, priority: taskForm.priority, inbox: false, dueDate: taskForm.dueDate || null, dueTime: null, dueKind: 'unspecified', dueSource: '', plannedDate: null, plannedTime: null, planningFlexible: false, estimateMinutes: taskForm.estimate ? Number(taskForm.estimate) : null, parentTaskId: null, dependencyIds: [] as string[], checklist: [] as { text: string; required: boolean }[], notes: '' };
                      const payload = JSON.stringify([project.scope, draft]);
                      if (taskCreateAttempt.current?.payload !== payload) taskCreateAttempt.current = { payload, id: crypto.randomUUID() };
                      const r = await post<{ item: Task }>(`/api/v1/tasks/editor/create?scope=${project.scope}`, { operationId: taskCreateAttempt.current!.id, draft }, 'Tarefa criada no projeto.');
                      if (r) {
                        taskCreateAttempt.current = null;
                        setTaskForm({ title: '', stageId: '', priority: 'normal', dueDate: '', estimate: '' });
                      }
                    }}
                    data-testid="button-add-project-task"
                  >
                    <Plus size={13} /> Adicionar tarefa
                  </button>
                </div>
              </div>
              <div className="c-tasklist">
                {tasks.map((t) => {
                  const done = t.status === 'completed';
                  return (
                    <div className="c-taskrow" key={t.id} data-done={done} style={{ gridTemplateColumns: '22px minmax(0,1fr) auto auto' }}>
                      <button className="c-check" data-done={done} onClick={() => void run(done ? reopenCmd(scope, t) : completeCmd(scope, t), done ? 'Tarefa reaberta.' : 'Tarefa concluída.')} data-testid={`button-toggle-task-${t.id}`}><Check size={11} /></button>
                      <div style={{ minWidth: 0 }}>
                        <Link href={`/tarefas?id=${t.id}`} className="c-tasktitle" style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>{t.title}</Link>
                        <div className="c-taskproject">
                          {statusLabel[t.status]} · {priorityLabel[t.priority]}
                          {t.plannedDate ? ` · plan. ${fmtDate(t.plannedDate)}` : ''}
                          {t.dueDate ? ` · prazo ${fmtDate(t.dueDate)}` : ''}
                          {isBlocked(t) ? ' · bloqueada' : ''}
                        </div>
                      </div>
                      {stages.length > 0 && (
                        <DarkSelect
                          compact
                          value={t.stageId ?? ''}
                          onChange={(v) => void run({ type: 'task.stage', scope, taskId: t.id, expectedVersion: t.version, stageId: v || null }, 'Etapa atualizada.')}
                          options={[{ value: '', label: 'Sem etapa' }, ...stages.map((s) => ({ value: s.id, label: s.name }))]}
                          style={{ width: 138 }}
                        />
                      )}
                      <span className="c-tag" data-priority={t.priority}>{priorityLabel[t.priority]}</span>
                    </div>
                  );
                })}
                {tasks.length === 0 && <p style={{ color: 'var(--muted-c)', fontSize: 12.5 }}>Nenhuma tarefa ligada a este projeto.</p>}
              </div>
            </section>
          )}

          {dtab === 'relations' && (
            <section className="c-card c-pad">
              <div className="c-panel-title">
                <div className="c-panel-heading"><GitBranch size={14} color="var(--violet)" /><h3>Relações entre projetos</h3></div>
                <span className="c-panel-sub">{relations.length}</span>
              </div>
              <div className="c-list" style={{ marginBottom: 12 }}>
                {relations.map((r) => {
                  const otherId = r.fromProjectId === project.id ? r.toProjectId : r.fromProjectId;
                  const other = state?.projects.find((p) => p.id === otherId);
                  return (
                    <div className="c-item" key={r.id}>
                      <GitBranch size={14} color="var(--violet)" />
                      <div className="c-item-main">
                        <div className="c-item-title">{relationLabel[r.type]}: {other?.name ?? otherId}</div>
                        <div className="c-item-sub">Força: {r.strength === 'required' ? 'Obrigatória' : 'Recomendada'}</div>
                      </div>
                      <button className="c-secondary c-sm c-danger" onClick={() => void run({ type: 'project.relation.delete', scope, relationId: r.id, expectedVersion: r.version }, 'Relação removida.')} aria-label="Remover relação entre projetos"><Trash2 size={11} /></button>
                    </div>
                  );
                })}
                {relations.length === 0 && <p style={{ color: 'var(--muted-c)', fontSize: 12.5 }}>Sem relações cadastradas com outros projetos.</p>}
              </div>
              {otherProjects.length > 0 && (
                <div className="c-card c-pad" style={{ background: '#0c131a', display: 'grid', gap: 8 }}>
                  <div className="c-panel-sub">Nova relação</div>
                  <div className="c-row3">
                    <DarkSelect
                      value={relType}
                      onChange={(v) => setRelType(v as ProjectRelationType)}
                      options={[
                        { value: 'depends_on', label: 'Depende de' },
                        { value: 'parent_of', label: 'Projeto pai de' },
                        { value: 'related_to', label: 'Relacionado a' },
                      ]}
                    />
                    <DarkSelect
                      value={relTarget}
                      onChange={setRelTarget}
                      options={[{ value: '', label: 'Escolha o projeto' }, ...otherProjects.map((p) => ({ value: p.id, label: p.name }))]}
                    />
                    <DarkSelect
                      value={relStrength}
                      onChange={(v) => setRelStrength(v as ProjectRelationStrength)}
                      options={[
                        { value: 'required', label: 'Obrigatória' },
                        { value: 'recommended', label: 'Recomendada' },
                      ]}
                    />
                  </div>
                  <p className="c-panel-sub" style={{ margin: 0 }}>
                    Força vale só para "Depende de": Obrigatória impede concluir tarefas deste projeto enquanto o projeto escolhido não for resolvido; Recomendada apenas avisa. Os outros tipos são sempre recomendados.
                  </p>
                  <button className="c-primary" disabled={!relTarget || pending} onClick={async () => {
                    if (await run({ type: 'project.relation.create', scope, projectId: project.id, expectedVersion: project.version, toProjectId: relTarget, relationType: relType, strength: relStrength }, 'Relação criada.')) {
                      setRelTarget('');
                    }
                  }}><Plus size={13} /> Vincular projeto</button>
                </div>
              )}
            </section>
          )}
        </div>
          </aside>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>

      <Modal
        open={completeModal}
        onClose={() => setCompleteModal(false)}
        kicker="Encerramento"
        title={`Concluir "${project.name}"`}
        footer={
          <>
            <button className="c-secondary" onClick={() => setCompleteModal(false)}>Cancelar</button>
            <button
              className="c-primary"
              disabled={pending || (!completeSimple && !completeEvidence.trim())}
              onClick={async () => {
                const r = await run({
                  type: 'project.complete',
                  scope,
                  projectId: project.id,
                  expectedVersion: project.version,
                  reviewRevision: state?.revision ?? 0,
                  simple: completeSimple,
                  criteriaChecked: true,
                  evidence: completeEvidence.trim(),
                  acknowledgePending: true,
                  bulkDecision: { action: completeBulk, note: completeEvidence.trim() || 'Decisão de encerramento' },
                }, 'Projeto concluído.');
                if (r) setCompleteModal(false);
              }}
            >
              Confirmar conclusão
            </button>
          </>
        }
      >
        <div className="c-filter" style={{ width: 'fit-content' }}>
          <button data-active={completeSimple} onClick={() => setCompleteSimple(true)}>Conclusão simples</button>
          <button data-active={!completeSimple} onClick={() => setCompleteSimple(false)}>Conclusão formal com evidência</button>
        </div>
        <Field label="Destino das pendências abertas">
          <DarkSelect
            value={completeBulk}
            onChange={(v) => setCompleteBulk(v as 'keep' | 'complete' | 'archive')}
            options={[
              { value: 'keep', label: 'Manter registradas como estão' },
              { value: 'complete', label: 'Concluir todas as tarefas/marcos pendentes' },
              { value: 'archive', label: 'Arquivar tarefas pendentes' },
            ]}
          />
        </Field>
        <Field label={completeSimple ? 'Observação (opcional)' : 'Evidência de conclusão *'}>
          <textarea className="c-input" value={completeEvidence} onChange={(e) => setCompleteEvidence(e.target.value)} placeholder="O que comprova o encerramento deste projeto?" />
        </Field>
      </Modal>

      <Modal
        open={archiveModal}
        onClose={() => setArchiveModal(false)}
        kicker="Arquivamento"
        title={`Arquivar "${project.name}"`}
        footer={
          <>
            <button className="c-secondary" onClick={() => setArchiveModal(false)}>Cancelar</button>
            <button className="c-primary" disabled={pending} onClick={async () => {
              if (await run({ type: 'project.archive', scope, projectId: project.id, expectedVersion: project.version, reviewRevision: state?.revision ?? 0, taskHandling: archiveHandling }, 'Projeto arquivado.')) {
                setArchiveModal(false);
              }
            }}>Arquivar</button>
          </>
        }
      >
        <Field label="O que fazer com as tarefas pendentes?">
          <DarkSelect
            value={archiveHandling}
            onChange={(v) => setArchiveHandling(v as 'keep' | 'detach' | 'archive')}
            options={[
              { value: 'keep', label: 'Manter suspensas junto com o projeto' },
              { value: 'detach', label: 'Desvincular e manter como tarefas avulsas' },
              { value: 'archive', label: 'Arquivar todas as tarefas pendentes' },
            ]}
          />
        </Field>
      </Modal>

      <Modal
        open={tplModal}
        onClose={() => setTplModal(false)}
        kicker="Reutilização"
        title="Salvar estrutura como modelo"
        footer={
          <>
            <button className="c-secondary" onClick={() => setTplModal(false)}>Cancelar</button>
            <button className="c-primary" disabled={!tplName.trim() || pending} onClick={async () => {
              if (await run({ type: 'projectTemplate.save', scope, projectId: project.id, expectedVersion: project.version, name: tplName.trim(), description: tplDesc.trim() }, 'Modelo salvo.', { onError: error => setTplError(error instanceof Error ? error.message : 'Não foi possível salvar o modelo.') })) {
                setTplModal(false);
              }
            }}>Salvar modelo</button>
          </>
        }
      >
        {tplError && <p role="alert">{tplError} Seu rascunho foi preservado.</p>}
        <Field label="Nome do modelo"><input className="c-input" value={tplName} onChange={(e) => setTplName(e.target.value)} /></Field>
        <Field label="Descrição"><textarea className="c-input" value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} placeholder="Quando reutilizar este modelo?" /></Field>
      </Modal>

      <Modal
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        kicker="Descarte definitivo"
        title="Descartar projeto sem progresso"
        footer={
          <>
            <button className="c-secondary" onClick={() => setDiscardOpen(false)}>Cancelar</button>
            <button className="c-primary c-danger" disabled={discardConfirm.trim() !== project.name || pending} onClick={async () => {
              if (await run({ type: 'project.discard', scope, projectId: project.id, expectedVersion: project.version, confirmName: discardConfirm.trim() }, 'Projeto descartado.')) {
                setDiscardOpen(false);
                onClose();
              }
            }}>Descartar</button>
          </>
        }
      >
        <p style={{ margin: 0, fontSize: 13, color: 'var(--muted-c)' }}>
          Digite o nome exato <b>{project.name}</b> para confirmar. Projetos com progresso registrado devem ser concluídos ou arquivados.
        </p>
        <input className="c-input" value={discardConfirm} onChange={(e) => setDiscardConfirm(e.target.value)} placeholder={project.name} />
      </Modal>
    </DialogPrimitive.Root>
  );
}
