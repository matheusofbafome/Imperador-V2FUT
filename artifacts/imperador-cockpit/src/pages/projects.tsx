import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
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
import { Alert, AlertDescription } from '@workspace/imperador-design-system/components/ui/alert';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@workspace/imperador-design-system/components/ui/card';
import { Input } from '@workspace/imperador-design-system/components/ui/input';
import { Textarea } from '@workspace/imperador-design-system/components/ui/textarea';
import { cn } from '@workspace/imperador-design-system/lib/utils';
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
import { DeletionImpactDialog } from '@/components/deletion-impact-dialog';
import {
  completeCmd,
  projectProgress,
  projectProgressLabel,
  reopenCmd,
  sortQueue,
  stageExecutionStats,
} from '@/lib/tasks';
import { fmtCount, fmtDate, fmtDateTime, fmtMonth } from '@/lib/v1-api';
import {
  DarkSelect,
  DatePicker,
  Empty,
  ErrorState,
  Field,
  Modal,
  MonthPicker,
  PageHead,
  PriorityBadge,
  Skeleton,
  Stat,
  ToneBadge,
  priorityLabel,
  statusLabel,
  toneBarClasses,
  toneDotClasses,
  tones,
  type Tone,
} from '@/components/kit';

type ProjectEditorDraft = {
  name: string;
  outcome: string;
  description: string;
  criteria: string;
  lifecycle: Exclude<ProjectLifecycle, 'completed'>;
  targetPrecision: ProjectTargetPrecision;
  targetValue: string;
};

function projectEditorDraft(project: Project): ProjectEditorDraft {
  return {
    name: project.name,
    outcome: project.outcome ?? '',
    description: project.description ?? '',
    criteria: project.criteria ?? '',
    lifecycle: project.lifecycle === 'completed' ? 'active' : project.lifecycle,
    targetPrecision: project.targetPrecision ?? 'none',
    targetValue: project.targetValue ?? '',
  };
}

const lifecycleLabel: Record<ProjectLifecycle, string> = {
  planned: 'Planejado',
  active: 'Ativo',
  paused: 'Pausado',
  abandoned: 'Abandonado',
  completed: 'Concluído',
};

const lifecycleTone: Record<ProjectLifecycle, Tone> = {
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
  if (p.targetPrecision === 'month') return fmtMonth(p.targetValue);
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
    const activeProgress = active
      .map((project) => projectProgress(state, project))
      .filter((progress) => progress.tasks > 0);
    const avgPct = activeProgress.length
      ? Math.round(activeProgress.reduce((acc, progress) => acc + progress.pct, 0) / activeProgress.length)
      : null;
    const msDone = (state?.milestones ?? []).filter((m) => m.status === 'achieved').length;
    const msTotal = (state?.milestones ?? []).length;
    const openTasks = (state?.tasks ?? []).filter(
      (t) => !!t.projectId && !t.archivedAt && t.status !== 'completed' && t.status !== 'cancelled',
    ).length;
    return { avgPct, activeWithTasks: activeProgress.length, msDone, msTotal, openTasks };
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
    <div className="space-y-5">
      <PageHead
        kicker="Execução · Projetos"
        title="Projetos"
        sub="Transforme objetivos em execução rastreável: defina o resultado, organize etapas e avance pelo próximo passo."
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-10"
          onClick={() => setTemplateCatalog(true)}
          data-testid="button-project-templates"
        >
          <BookmarkPlus className="h-3.5 w-3.5" />
          Modelos
        </Button>
        <Button
          type="button"
          size="sm"
          className="h-10"
          onClick={() => setCreating(true)}
          data-testid="button-new-project"
        >
          <Plus className="h-3.5 w-3.5" />
          Novo projeto
        </Button>
      </PageHead>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Resumo da execução">
        <Stat tone="mint" icon={<FolderKanban className="h-3.5 w-3.5" />} label="Projetos em curso" value={activeCount} detail={fmtCount(completedCount, 'projeto concluído', 'projetos concluídos')} testid="stat-projects-active" />
        <Stat tone="sky" icon={<ListChecks className="h-3.5 w-3.5" />} label="Tarefas em projetos" value={summary.openTasks} detail="abertas neste âmbito" testid="stat-projects-tasks" />
        <Stat tone="gold" icon={<Flag className="h-3.5 w-3.5" />} label="Marcos atingidos" value={`${summary.msDone}/${summary.msTotal}`} detail="metas verificáveis" testid="stat-projects-milestones" />
        <Stat
          tone="violet"
          icon={<Target className="h-3.5 w-3.5" />}
          label="Progresso médio"
          value={summary.avgPct == null ? 'Sem tarefas definidas' : `${summary.avgPct}%`}
          detail={fmtCount(summary.activeWithTasks, 'projeto ativo com tarefas', 'projetos ativos com tarefas')}
          testid="stat-projects-avg"
        />
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-label="Diretório de projetos">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Diretório de projetos</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Filtre por estado, encontre um objetivo e escolha a próxima frente de execução.</p>
          </div>
          <span className="font-mono text-xs tabular-nums text-muted-foreground" aria-live="polite">
            {list.length} {list.length === 1 ? 'projeto' : 'projetos'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
        <div className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/40 p-1">
          {(
            [
              ['active', 'Em curso', activeCount, 'tab-active'],
              ['completed', 'Concluídos', completedCount, 'tab-completed'],
              ['archived', 'Arquivados', archivedCount, 'tab-archived'],
            ] as const
          ).map(([key, label, count, testId]) => (
            <Button
              key={key}
              type="button"
              variant={tab === key ? 'secondary' : 'ghost'}
              size="sm"
              className={cn(
                'h-9 gap-1.5 px-3 text-xs',
                tab === key && 'bg-card text-foreground shadow-xs',
              )}
              data-active={tab === key}
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
              data-testid={testId}
            >
              {label}
              <span className="font-mono text-label tabular-nums opacity-70">
                {count}
              </span>
            </Button>
          ))}
        </div>

        {tab === 'active' && (
          <div className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/40 p-1">
            <Button
              type="button"
              variant={lifeFilter === 'all' ? 'secondary' : 'ghost'}
              size="sm"
              className={cn(
                'h-9 px-3 text-xs',
                lifeFilter === 'all' && 'bg-card text-foreground shadow-xs',
              )}
              data-active={lifeFilter === 'all'}
              aria-pressed={lifeFilter === 'all'}
              onClick={() => setLifeFilter('all')}
            >
              Todos
            </Button>
            {(['active', 'planned', 'paused', 'abandoned'] as const).map((lf) => (
              <Button
                key={lf}
                type="button"
                variant={lifeFilter === lf ? 'secondary' : 'ghost'}
                size="sm"
                className={cn(
                  'h-9 px-3 text-xs',
                  lifeFilter === lf && 'bg-card text-foreground shadow-xs',
                )}
                data-active={lifeFilter === lf}
                aria-pressed={lifeFilter === lf}
                onClick={() => setLifeFilter(lf)}
              >
                {lifecycleLabel[lf]}
              </Button>
            ))}
          </div>
        )}

        <div className="w-full sm:w-48">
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
          />
        </div>

        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-10 pl-8"
            aria-label="Buscar projetos por nome, resultado ou descrição"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nome, resultado ou descrição"
            data-testid="input-search-projects"
          />
        </div>
        </div>
      </section>

      {stateQuery.isLoading ? (
        <Skeleton rows={3} h={100} />
      ) : stateQuery.isError ? (
        <ErrorState error={stateQuery.error} onRetry={() => stateQuery.refetch()} />
      ) : list.length === 0 ? (
        <Empty
          icon={<FolderKanban className="h-4 w-4" />}
          title={
            tab === 'active'
              ? 'Nenhum projeto neste filtro'
              : tab === 'completed'
                ? 'Nenhum projeto concluído'
                : 'Nenhum projeto arquivado'
          }
          action={
            tab === 'active' ? (
              <Button type="button" size="sm" onClick={() => setCreating(true)}>
                <Plus className="h-3.5 w-3.5" />
                Criar projeto
              </Button>
            ) : undefined
          }
        >
          {tab === 'active'
            ? 'Defina nome, resultado esperado, critérios de conclusão, prazo-alvo e ciclo de vida.'
            : tab === 'completed'
              ? 'Projetos encerrados com evidência ou conclusão simples ficam registrados aqui.'
              : 'Projetos arquivados podem ser consultados ou restaurados a qualquer momento.'}
        </Empty>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {pagedList.map((p, i) => {
              const pr = projectProgress(state, p);
              const tone = tones[i % tones.length];
              const targetStr = formatTarget(p);
              const stageCount = (state?.stages ?? []).filter((s) => s.projectId === p.id).length;
              const openProjectTasks = (state?.tasks ?? []).filter(
                (task) =>
                  task.projectId === p.id &&
                  !task.archivedAt &&
                  task.status !== 'completed' &&
                  task.status !== 'cancelled',
              );
              const nextProjectTask =
                sortQueue(
                  openProjectTasks.filter(
                    (task) => task.status !== 'waiting' && !task.dependencyIds.length,
                  ),
                )[0] ?? sortQueue(openProjectTasks)[0];
              const isSelected = p.id === selectedId;
              return (
                <Button
                  key={p.id}
                  type="button"
                  variant="ghost"
                  data-active={isSelected}
                  onClick={() => navigate(`/projetos?id=${p.id}`)}
                  data-testid={`card-project-${p.id}`}
                  className={cn(
                    'flex h-full flex-col justify-between gap-4 whitespace-normal rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isSelected ? 'border-primary/60 ring-1 ring-primary/30' : 'border-border',
                  )}
                >
                  <div className="space-y-3">
                    <div className="flex items-start gap-2.5">
                      <span
                        className={cn(
                          'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                          toneDotClasses[tone] ?? toneDotClasses.neutral,
                        )}
                      />
                      <span className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-foreground">
                        {p.name}
                      </span>
                      <ToneBadge tone={lifecycleTone[p.lifecycle]} className="shrink-0">
                        {lifecycleLabel[p.lifecycle]}
                      </ToneBadge>
                    </div>
                    <p className="line-clamp-2 min-h-9 text-sm leading-relaxed text-muted-foreground">
                      {p.outcome || p.description || 'Sem resultado definido'}
                    </p>
                    <p className="line-clamp-1 text-xs text-muted-foreground">
                      Próxima ação:{' '}
                      <span className="font-medium text-foreground">
                        {nextProjectTask
                          ? nextProjectTask.title
                          : p.archivedAt
                            ? 'Abrir para consultar ou restaurar'
                            : p.lifecycle === 'completed'
                              ? 'Projeto concluído'
                              : 'Adicionar uma tarefa ou marco'}
                      </span>
                    </p>
                    {(targetStr || stageCount > 0 || p.criteria) && (
                      <div className="flex flex-wrap gap-1.5">
                        {targetStr && (
                          <ToneBadge tone="sky">
                            <CalendarDays className="mr-1 h-2.5 w-2.5" />
                            Alvo {targetStr}
                          </ToneBadge>
                        )}
                        {stageCount > 0 && (
                          <ToneBadge tone="neutral">{fmtCount(stageCount, 'etapa', 'etapas')}</ToneBadge>
                        )}
                        {p.criteria && (
                          <ToneBadge tone="mint">Critério definido</ToneBadge>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 pt-1">
                    {pr.tasks === 0 ? (
                      <p className="text-xs font-medium text-muted-foreground">Sem tarefas definidas</p>
                    ) : (
                      <>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-mono text-base font-semibold tabular-nums text-foreground">
                            {projectProgressLabel(pr)}
                          </span>
                          <span className="font-mono text-label tabular-nums text-muted-foreground">
                            {pr.done}/{pr.tasks} {pr.tasks === 1 ? 'tarefa' : 'tarefas'} · {pr.milestonesDone}/{pr.milestones} {pr.milestones === 1 ? 'marco' : 'marcos'}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className={cn(
                              'h-full rounded-full transition-all',
                              toneBarClasses[tone] ?? toneBarClasses.neutral,
                            )}
                            style={{ width: `${pr.pct}%` }}
                          />
                        </div>
                      </>
                    )}
                  </div>
                </Button>
              );
            })}
          </div>
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                Mostrando {page * PAGE_SIZE + 1}–{Math.min(list.length, (page + 1) * PAGE_SIZE)} de {list.length}
              </span>
              <Button type="button" variant="outline" size="sm" className="h-10" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                Anterior
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-10" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>
                Próxima
              </Button>
            </div>
          )}
        </>
      )}

      {templateCatalog && (
        <ProjectTemplateCatalog
          key={scope}
          onClose={() => setTemplateCatalog(false)}
          onCreated={(id) => {
            setTemplateCatalog(false);
            navigate(`/projetos?id=${id}`);
          }}
        />
      )}
      {selected && <ProjectDrawer project={selected} onClose={() => navigate('/projetos')} />}

      <Modal
        open={creating}
        onClose={() => { if (!pending) setCreating(false); }}
        kicker={`Novo projeto · ${scope}`}
        title="Criar projeto"
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setCreating(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={!form.name.trim() || pending}
              onClick={create}
              data-testid="button-submit-project"
            >
              Criar projeto
            </Button>
          </>
        }
      >
        <div className="inline-flex w-fit items-center rounded-lg border border-border bg-muted/40 p-1" aria-label="Modo de criação">
          <Button
            type="button"
            variant={createMode === 'quick' ? 'secondary' : 'ghost'}
            size="sm"
            className={cn('h-9 px-3 text-xs', createMode === 'quick' && 'bg-card text-foreground shadow-xs')}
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
            className={cn('h-9 px-3 text-xs', createMode === 'full' && 'bg-card text-foreground shadow-xs')}
            data-active={createMode === 'full'}
            aria-pressed={createMode === 'full'}
            onClick={() => setCreateMode('full')}
          >
            Editor completo
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Alternar preserva todos os campos. A captura sugere Planejado; a situação escolhida no editor completo será respeitada.
        </p>
        {createError && (
          <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="text-xs text-foreground">
              {createError} Os campos foram preservados.
            </AlertDescription>
          </Alert>
        )}
        <Field label="Nome do projeto *">
          <Input
            autoFocus
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Ex.: Lançamento do portal V2"
            data-testid="input-project-name"
          />
        </Field>
        <Field label="Resultado esperado">
          <Input
            value={form.outcome}
            onChange={(e) => setForm({ ...form, outcome: e.target.value })}
            placeholder="Qual entrega concreta define o sucesso?"
            data-testid="input-project-outcome"
          />
        </Field>
        <div hidden={createMode !== 'full'} className={cn(createMode === 'full' && 'grid gap-4')}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                <Input type="number" min={2024} max={2050} placeholder="2026" value={form.targetValue} onChange={(e) => setForm({ ...form, targetValue: e.target.value })} data-testid="input-project-target" />
              )}
            </Field>
          )}
          <Field label="Critérios de conclusão">
            <Textarea value={form.criteria} onChange={(e) => setForm({ ...form, criteria: e.target.value })} placeholder="Checklist objetivo para confirmar que o projeto foi concluído" data-testid="input-project-criteria" />
          </Field>
          <Field label="Descrição e contexto">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Escopo, restrições, premissas e notas importantes..." data-testid="input-project-description" />
          </Field>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Após criar, o editor permite organizar etapas, marcos, relações e acompanhamentos; modelos com estrutura completa estão no catálogo.
          </p>
        </div>
      </Modal>
    </div>
  );
}

function ProjectDrawer({ project, onClose }: { project: Project; onClose: () => void }) {
  const { state, stateQuery, run, post, pending } = useV1();
  const scope = project.scope;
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
  const savedDraftRef = useRef<ProjectEditorDraft>(projectEditorDraft(project));

  useEffect(() => {
    savedDraftRef.current = projectEditorDraft(project);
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
  const [discardOpen, setDiscardOpen] = useState(false);
  const [closeDraftOpen, setCloseDraftOpen] = useState(false);

  const currentDraft: ProjectEditorDraft = {
    name,
    outcome,
    description,
    criteria,
    lifecycle,
    targetPrecision,
    targetValue,
  };
  const hasUnsavedChanges = () =>
    JSON.stringify(currentDraft) !== JSON.stringify(savedDraftRef.current);
  const requestClose = () => {
    if (hasUnsavedChanges()) {
      setCloseDraftOpen(true);
      return;
    }
    onClose();
  };

  const stages = (state?.stages ?? []).filter((s) => s.projectId === project.id).sort((a, b) => a.position - b.position);
  const milestones = (state?.milestones ?? []).filter((m) => m.projectId === project.id);
  const tasks = (state?.tasks ?? []).filter((t) => t.projectId === project.id && !t.archivedAt);
  const relations = (state?.relations ?? []).filter((r) => r.fromProjectId === project.id || r.toProjectId === project.id);
  const completions = (state?.completions ?? []).filter((c) => c.projectId === project.id).sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
  const otherProjects = (state?.projects ?? []).filter((p) => p.id !== project.id && !p.archivedAt);
  const pr = projectProgress(state, project);
  const openTasks = tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled');
  const nextTask =
    sortQueue(openTasks.filter((t) => t.status !== 'waiting' && !t.dependencyIds.length))[0] ??
    sortQueue(openTasks)[0];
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
    if (result) {
      savedDraftRef.current = currentDraft;
      setBaseVersion(result.item.version);
    }
  };

  return (
    <DialogPrimitive.Root open onOpenChange={(nextOpen) => !nextOpen && requestClose()}>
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
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[680px] flex-col border-l border-border bg-background text-foreground shadow-2xl focus:outline-none"
            data-testid="drawer-project"
          >
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-mono text-label font-medium uppercase tracking-kicker text-muted-foreground">
                  PROJETO · {project.archivedAt ? 'ARQUIVADO' : lifecycleLabel[project.lifecycle].toUpperCase()}
                </div>
                <DialogPrimitive.Title asChild>
                  <h2 className="break-words text-lg font-semibold leading-snug tracking-tight text-foreground" data-testid="text-project-name">
                    {project.name}
                  </h2>
                </DialogPrimitive.Title>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <ToneBadge tone={project.archivedAt ? 'neutral' : lifecycleTone[project.lifecycle]}>
                    {project.archivedAt ? 'Arquivado' : lifecycleLabel[project.lifecycle]}
                  </ToneBadge>
                  {formatTarget(project) && (
                    <ToneBadge tone="sky">
                      <CalendarDays className="mr-1 h-3 w-3" />
                      Alvo {formatTarget(project)}
                    </ToneBadge>
                  )}
                  <span className="line-clamp-1 text-xs text-muted-foreground">
                    {project.outcome || 'Resultado esperado não informado'}
                  </span>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-10 w-10 shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={`Fechar projeto ${project.name}`}
                data-testid="button-close-drawer"
                onClick={requestClose}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="border-b border-border px-5 py-2.5">
              <div className="flex flex-nowrap items-center gap-1 overflow-x-auto rounded-lg border border-border bg-muted/40 p-1" role="group" aria-label="Área do projeto">
                {(
                  [
                    ['overview', 'Visão e Detalhes'],
                    ['structure', `Etapas (${stages.length}) & Marcos (${milestones.length})`],
                    ['tasks', `Tarefas (${tasks.length})`],
                    ['relations', `Relações (${relations.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <Button
                    key={key}
                    type="button"
                    variant={dtab === key ? 'secondary' : 'ghost'}
                    size="sm"
                    className={cn(
                      'h-10 shrink-0 px-3 text-xs',
                      dtab === key && 'bg-card text-foreground shadow-xs',
                    )}
                    data-active={dtab === key}
                    aria-pressed={dtab === key}
                    onClick={() => setDtab(key)}
                  >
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
                      <Button type="button" variant="outline" size="sm" className="h-10" disabled={pending || stateQuery.isFetching} onClick={() => void stateQuery.refetch()}>
                        Consultar versão atual sem apagar rascunho
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              )}
              {!pending && project.version !== baseVersion && (
                <Alert role="status" className="border-chart-3/40 bg-chart-3/10">
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs text-foreground">
                    <span>Este registro mudou após a abertura. Seu rascunho foi preservado.</span>
                    <Button type="button" variant="outline" size="sm" className="h-10" disabled={pending} onClick={() => setReloadDraft(v => v + 1)}>
                      Descartar rascunho e carregar versão atual
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              {dtab === 'overview' && (
                <>
                  <Card>
                    <CardContent className="space-y-3 p-4">
                      {pr.tasks === 0 ? (
                        <p className="text-sm font-medium text-muted-foreground" data-testid="text-project-progress">
                          Sem tarefas definidas
                        </p>
                      ) : (
                        <>
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-mono text-2xl font-semibold tabular-nums text-foreground" data-testid="text-project-progress">
                              {projectProgressLabel(pr)}
                            </span>
                            <span className="font-mono text-xs tabular-nums text-muted-foreground">
                              {pr.done}/{pr.tasks} {pr.tasks === 1 ? 'tarefa' : 'tarefas'} · {pr.milestonesDone}/{pr.milestones} {pr.milestones === 1 ? 'marco' : 'marcos'}
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                            <div className="h-full rounded-full bg-chart-2 transition-all" style={{ width: `${pr.pct}%` }} />
                          </div>
                        </>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                        <div className="min-w-0">
                          <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                            Próxima ação
                          </div>
                          {nextTask ? (
                            <Link
                              href={`/tarefas?id=${nextTask.id}`}
                              className="mt-0.5 block break-words text-sm font-medium text-foreground hover:text-primary hover:underline"
                            >
                              {nextTask.title}
                            </Link>
                          ) : (
                            <p className="mt-0.5 text-sm text-muted-foreground">
                              Nenhuma tarefa pendente neste projeto.
                            </p>
                          )}
                        </div>
                        {nextTask && (
                          <ToneBadge tone={isBlocked(nextTask) ? 'gold' : 'mint'}>
                            {isBlocked(nextTask) ? 'Bloqueada' : statusLabel[nextTask.status]}
                          </ToneBadge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button size="sm" className="h-9" asChild>
                          <Link href={`/projetos/${project.id}/desenvolvimento`}>
                            Abrir execução do projeto
                          </Link>
                        </Button>
                        <details className="relative" data-testid="menu-project-actions">
                          <summary
                            aria-label="Mais ações do projeto"
                            className="inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                          >
                            Mais ações
                            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                          </summary>
                          <div className="absolute left-0 top-10 z-30 grid min-w-[210px] gap-1 rounded-xl border border-border bg-popover p-1.5 shadow-xl">
                            {!project.archivedAt && project.lifecycle !== 'completed' && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-10 justify-start"
                                onClick={() => setCompleteModal(true)}
                                data-testid="button-open-complete-project"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 text-chart-2" />
                                Concluir projeto
                              </Button>
                            )}
                            {project.lifecycle === 'completed' && !project.archivedAt && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-10 justify-start"
                                onClick={() => void run({ type: 'project.reopen', scope, projectId: project.id, expectedVersion: project.version }, 'Projeto reaberto.')}
                                data-testid="button-reopen-project"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Reabrir
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-10 justify-start"
                              onClick={() => { setTplName(`${project.name} (Modelo)`); setTplError(''); setTplModal(true); }}
                            >
                              <BookmarkPlus className="h-3.5 w-3.5" />
                              Salvar modelo
                            </Button>
                            {project.archivedAt ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-10 justify-start"
                                onClick={() => void run({ type: 'project.restore', scope, projectId: project.id, expectedVersion: project.version, reviewRevision: state?.revision }, 'Projeto restaurado.')}
                                data-testid="button-restore-project"
                              >
                                <ArchiveRestore className="h-3.5 w-3.5" />
                                Restaurar
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-10 justify-start"
                                onClick={() => setArchiveModal(true)}
                                data-testid="button-archive-project"
                              >
                                <Archive className="h-3.5 w-3.5" />
                                Arquivar
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-10 justify-start text-destructive hover:text-destructive"
                              onClick={() => setDiscardOpen(true)}
                              data-testid="button-discard-project"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Descartar
                            </Button>
                          </div>
                        </details>
                      </div>
                    </CardContent>
                  </Card>

                  {completions.length > 0 && (
                    <details className="rounded-xl border border-border bg-card p-4" data-testid="card-project-completions">
                      <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-foreground">
                        <CheckCircle2 className="h-4 w-4 text-chart-2" />
                        Registro de conclusão e evidência
                        <span className="ml-auto font-mono text-xs tabular-nums text-muted-foreground">
                          {completions.length}
                        </span>
                      </summary>
                      <div className="mt-3 grid gap-2">
                        {completions.slice(0, 3).map((c) => (
                          <div key={c.id} className="rounded-lg border border-border bg-muted/20 p-3">
                            <div className="text-xs font-semibold text-foreground">
                              {c.mode === 'simple' ? 'Conclusão simples' : 'Conclusão formal'} · {fmtDateTime(c.confirmedAt)}
                            </div>
                            <div className="mt-1 text-xs text-muted-foreground">
                              {c.evidence ? `Evidência: ${c.evidence}` : 'Sem evidência adicional'}
                              {c.criteria ? ` · Critério: ${c.criteria}` : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}

                  <details className="rounded-xl border border-border bg-card p-4" open data-testid="project-registry">
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                      <Pencil className="h-3.5 w-3.5 text-primary" />
                      Cadastro do projeto
                      <span className="ml-auto text-xs font-normal text-muted-foreground">
                        nome, resultado, prazo e critérios
                      </span>
                    </summary>
                    <div className="mt-4 grid gap-3.5">
                      <Field label="Nome">
                        <Input value={name} onChange={(e) => setName(e.target.value)} />
                      </Field>
                      <Field label="Resultado esperado">
                        <Input value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="Qual entrega concreta comprova o resultado?" />
                      </Field>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                            <Input type="number" min={2024} max={2050} value={targetValue} onChange={(e) => setTargetValue(e.target.value)} />
                          )}
                        </Field>
                      )}
                      <Field label="Critérios de conclusão">
                        <Textarea rows={2} value={criteria} onChange={(e) => setCriteria(e.target.value)} placeholder="O que precisa estar verificado para encerrar?" />
                      </Field>
                      <Field label="Descrição e notas">
                        <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Detalhes, escopo, decisões..." />
                      </Field>
                      <div className="flex justify-end pt-1">
                        <Button
                          type="button"
                          size="sm"
                          className="h-9"
                          disabled={pending || !name.trim()}
                          onClick={() => void saveGeneral()}
                          data-testid="button-save-project-details"
                        >
                          <Save className="h-3.5 w-3.5" />
                          Salvar alterações
                        </Button>
                      </div>
                    </div>
                  </details>
                </>
              )}

              {dtab === 'structure' && (
                <>
                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
                      <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                        <Layers className="h-4 w-4 text-chart-4" />
                        Etapas do projeto
                      </CardTitle>
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {fmtCount(stages.length, 'etapa', 'etapas')}
                      </span>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {stages.map((s, stageIndex) => (
                        <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-muted/20 p-3" key={s.id}>
                          <span className="h-2 w-2 shrink-0 rounded-full bg-chart-4" />
                          {editingStageId === s.id ? (
                            <div className="flex flex-1 flex-wrap items-center gap-2">
                              <Input
                                className="h-10 min-w-[160px] flex-1"
                                aria-label="Nome da etapa"
                                value={editingStageName}
                                onChange={(e) => setEditingStageName(e.target.value)}
                              />
                              <Button
                                type="button"
                                size="sm"
                                className="h-10"
                                onClick={async () => {
                                  if (await run({ type: 'stage.update', scope, stageId: s.id, expectedVersion: s.version, name: editingStageName.trim() }, 'Etapa renomeada.')) setEditingStageId(null);
                                }}
                              >
                                Salvar
                              </Button>
                              <Button type="button" variant="outline" size="sm" className="h-10" onClick={() => setEditingStageId(null)}>
                                Cancelar
                              </Button>
                            </div>
                          ) : (
                            <>
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="break-words text-sm font-medium text-foreground">{s.name}</div>
                                {(() => {
                                  const st = stageExecutionStats(tasks, s.id, stages);
                                  const stageTasks = tasks.filter((t) => t.stageId === s.id && t.status !== 'completed' && t.status !== 'cancelled' && !t.archivedAt);
                                  const blocked = stageTasks.filter((t) => isBlocked(t)).length;
                                  return (
                                    <>
                                      <div className="font-mono text-label tabular-nums text-muted-foreground" data-testid={`stage-progress-${s.id}`}>
                                        {st.total === 0
                                          ? 'Etapa sem tarefas · não é concluída automaticamente'
                                          : `${st.done}/${st.total} ${st.total === 1 ? 'tarefa concluída' : 'tarefas concluídas'} · ${fmtCount(st.open, 'tarefa pendente', 'tarefas pendentes')}${blocked ? ` · ${fmtCount(blocked, 'tarefa bloqueada', 'tarefas bloqueadas')}` : ''}`}
                                      </div>
                                      {st.total > 0 && (
                                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`Progresso da etapa ${s.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={st.pct}>
                                          <div className="h-full rounded-full bg-chart-4 transition-all" style={{ width: `${st.pct}%` }} />
                                        </div>
                                      )}
                                    </>
                                  );
                                })()}
                              </div>
                              <div className="flex items-center gap-1">
                                <Button type="button" variant="outline" size="icon" className="h-10 w-10" disabled={pending || stageIndex === 0} onClick={() => void run({ type: 'stage.reorder', scope, stageId: s.id, expectedVersion: s.version, position: stageIndex - 1 }, 'Etapa movida.')} aria-label={`Mover etapa ${s.name} para cima`}>
                                  <ArrowUp className="h-3 w-3" />
                                </Button>
                                <Button type="button" variant="outline" size="icon" className="h-10 w-10" disabled={pending || stageIndex === stages.length - 1} onClick={() => void run({ type: 'stage.reorder', scope, stageId: s.id, expectedVersion: s.version, position: stageIndex + 1 }, 'Etapa movida.')} aria-label={`Mover etapa ${s.name} para baixo`}>
                                  <ArrowDown className="h-3 w-3" />
                                </Button>
                                <Button type="button" variant="outline" size="icon" className="h-10 w-10" onClick={() => { setEditingStageId(s.id); setEditingStageName(s.name); }} aria-label="Renomear etapa">
                                  <Pencil className="h-3 w-3" />
                                </Button>
                                <Button type="button" variant="outline" size="icon" className="h-10 w-10 text-destructive hover:text-destructive" onClick={() => void run({ type: 'stage.delete', scope, stageId: s.id, expectedVersion: s.version, destinationStageId: null }, 'Etapa removida.')} aria-label="Remover etapa">
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Input
                          className="min-w-[200px] flex-1"
                          value={stageName}
                          onChange={(e) => setStageName(e.target.value)}
                          placeholder="Nome da nova etapa (ex.: Descoberta, Execução, Validação)"
                          data-testid="input-stage-name"
                        />
                        <Button
                          type="button"
                          size="sm"
                          className="h-9"
                          disabled={!stageName.trim() || pending}
                          onClick={async () => {
                            if (await run({ type: 'stage.create', scope, projectId: project.id, name: stageName.trim() }, 'Etapa criada.')) setStageName('');
                          }}
                          data-testid="button-add-stage"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Adicionar
                        </Button>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
                      <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                        <Flag className="h-4 w-4 text-chart-3" />
                        Marcos verificáveis
                      </CardTitle>
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {milestones.filter((m) => m.status === 'achieved').length}/{milestones.length}
                      </span>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {milestones.map((m) => (
                        <div className="rounded-lg border border-border bg-muted/20 p-3.5" key={m.id} data-testid={`row-milestone-${m.id}`}>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <Target className={cn('h-4 w-4 shrink-0', m.status === 'achieved' ? 'text-chart-2' : 'text-chart-3')} />
                            <div className="min-w-0 flex-1">
                              <div className="break-words text-sm font-medium text-foreground">{m.title}</div>
                              <div className="mt-0.5 text-xs text-muted-foreground">
                                {m.dueDate ? `Alvo ${fmtDate(m.dueDate)}` : 'Sem data-alvo'}
                                {m.criteria ? ` · Critério: ${m.criteria}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant={m.status === 'achieved' ? 'outline' : 'default'}
                                size="sm"
                                className="h-10"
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
                                {m.status === 'achieved' ? <><RotateCcw className="h-3 w-3" /> Reabrir</> : <><Check className="h-3 w-3" /> Atingido</>}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-10 w-10 text-destructive hover:text-destructive"
                                onClick={() => void run({ type: 'milestone.delete', scope, milestoneId: m.id, expectedVersion: m.version }, 'Marco removido.')}
                                aria-label={`Remover marco ${m.title}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                          <details className="mt-2.5" open={m.status !== 'achieved' && !(m.criteria && m.evidence)} data-testid={`details-milestone-${m.id}`}>
                            <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                              Critério e evidência{m.status === 'achieved' ? ' (registrados)' : m.criteria && m.evidence ? ' (preenchidos)' : ' (obrigatórios para atingir)'}
                            </summary>
                            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <Input
                                className="h-8 text-xs"
                                aria-label={`Critério do marco ${m.title}`}
                                value={msCriteria[m.id] ?? m.criteria}
                                onChange={(e) => setMsCriteria({ ...msCriteria, [m.id]: e.target.value })}
                                placeholder="Critério verificável do marco (obrigatório para atingir)"
                              />
                              <Input
                                className="h-8 text-xs"
                                value={msEvidence[m.id] ?? m.evidence}
                                onChange={(e) => setMsEvidence({ ...msEvidence, [m.id]: e.target.value })}
                                placeholder="Evidência de conclusão do marco (obrigatória para atingir)"
                                aria-label={`Evidência do marco ${m.title}`}
                              />
                            </div>
                          </details>
                        </div>
                      ))}

                      <div className="grid gap-2.5 rounded-lg border border-border bg-muted/30 p-3.5">
                        <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                          Novo marco
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <Input
                            value={msForm.title}
                            onChange={(e) => setMsForm({ ...msForm, title: e.target.value })}
                            placeholder="Título do marco"
                            data-testid="input-milestone-title"
                          />
                          <DatePicker value={msForm.dueDate} onChange={(v) => setMsForm({ ...msForm, dueDate: v })} placeholder="Data-alvo" testId="input-milestone-due" />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Input
                            className="min-w-[180px] flex-1"
                            value={msForm.criteria}
                            onChange={(e) => setMsForm({ ...msForm, criteria: e.target.value })}
                            placeholder="Critério de aceitação do marco"
                          />
                          <Button
                            type="button"
                            size="sm"
                            className="h-9"
                            disabled={!msForm.title.trim() || pending}
                            onClick={async () => {
                              if (await run({ type: 'milestone.create', scope, projectId: project.id, title: msForm.title.trim(), criteria: msForm.criteria.trim(), dueDate: msForm.dueDate || null }, 'Marco criado.')) {
                                setMsForm({ title: '', criteria: '', dueDate: '' });
                              }
                            }}
                            data-testid="button-add-milestone"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Criar marco
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </>
              )}

              {dtab === 'tasks' && (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
                    <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                      <Check className="h-4 w-4 text-chart-2" />
                      Tarefas do projeto
                    </CardTitle>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {pr.done}/{pr.tasks} {pr.tasks === 1 ? 'tarefa concluída' : 'tarefas concluídas'}
                    </span>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-2.5 rounded-lg border border-border bg-muted/30 p-3.5">
                      <Input
                        value={taskForm.title}
                        onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                        placeholder="Título da nova tarefa neste projeto"
                        data-testid="input-project-task"
                      />
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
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
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          className="max-w-[160px]"
                          type="number"
                          min={1}
                          value={taskForm.estimate}
                          onChange={(e) => setTaskForm({ ...taskForm, estimate: e.target.value })}
                          placeholder="Estimativa (min)"
                        />
                        <Button
                          type="button"
                          size="sm"
                          className="h-9"
                          disabled={!taskForm.title.trim() || pending}
                          onClick={async () => {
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
                          <Plus className="h-3.5 w-3.5" />
                          Adicionar tarefa
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-2">
                      {tasks.map((t) => {
                        const done = t.status === 'completed';
                        return (
                          <div
                            key={t.id}
                            data-done={done}
                            className={cn(
                              'flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/20 p-3',
                              done && 'opacity-65',
                            )}
                          >
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className={cn(
                                'flex h-10 w-10 shrink-0 items-center justify-center rounded-md border transition-colors',
                                done
                                  ? 'border-chart-2 bg-chart-2 text-background'
                                  : 'border-border bg-card text-transparent hover:border-primary',
                              )}
                              data-done={done}
                              onClick={() => void run(done ? reopenCmd(scope, t) : completeCmd(scope, t), done ? 'Tarefa reaberta.' : 'Tarefa concluída.')}
                              data-testid={`button-toggle-task-${t.id}`}
                              aria-label={`${done ? 'Reabrir' : 'Concluir'} ${t.title}`}
                            >
                              <Check className="h-3 w-3" />
                            </Button>
                            <div className="min-w-0 flex-1">
                              <Link
                                href={`/tarefas?id=${t.id}`}
                                className={cn(
                                  'block break-words text-sm font-medium leading-snug text-foreground hover:text-primary',
                                  done && 'line-through text-muted-foreground',
                                )}
                              >
                                {t.title}
                              </Link>
                              <div className="mt-0.5 text-xs text-muted-foreground">
                                {statusLabel[t.status]} · {priorityLabel[t.priority]}
                                {t.plannedDate ? ` · plan. ${fmtDate(t.plannedDate)}` : ''}
                                {t.dueDate ? ` · prazo ${fmtDate(t.dueDate)}` : ''}
                                {isBlocked(t) ? ' · bloqueada' : ''}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {stages.length > 0 && (
                                <div className="w-[144px]">
                                  <DarkSelect
                                    compact
                                    value={t.stageId ?? ''}
                                    onChange={(v) => void run({ type: 'task.stage', scope, taskId: t.id, expectedVersion: t.version, stageId: v || null }, 'Etapa atualizada.')}
                                    options={[{ value: '', label: 'Sem etapa' }, ...stages.map((s) => ({ value: s.id, label: s.name }))]}
                                  />
                                </div>
                              )}
                              <PriorityBadge priority={t.priority} />
                            </div>
                          </div>
                        );
                      })}
                      {tasks.length === 0 && (
                        <p className="text-sm text-muted-foreground">
                          Nenhuma tarefa ligada a este projeto.
                        </p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}

              {dtab === 'relations' && (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
                    <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                      <GitBranch className="h-4 w-4 text-primary" />
                      Relações entre projetos
                    </CardTitle>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {relations.length}
                    </span>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-2">
                      {relations.map((r) => {
                        const otherId = r.fromProjectId === project.id ? r.toProjectId : r.fromProjectId;
                        const other = state?.projects.find((p) => p.id === otherId);
                        return (
                          <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/20 p-3" key={r.id}>
                            <GitBranch className="h-4 w-4 shrink-0 text-primary" />
                            <div className="min-w-0 flex-1">
                              <div className="break-words text-sm font-medium text-foreground">
                                {relationLabel[r.type]}: {other?.name ?? otherId}
                              </div>
                              <div className="text-xs text-muted-foreground">
                                Força: {r.strength === 'required' ? 'Obrigatória' : 'Recomendada'}
                              </div>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-10 w-10 text-destructive hover:text-destructive"
                              onClick={() => void run({ type: 'project.relation.delete', scope, relationId: r.id, expectedVersion: r.version }, 'Relação removida.')}
                              aria-label="Remover relação entre projetos"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        );
                      })}
                      {relations.length === 0 && (
                        <p className="text-sm text-muted-foreground">
                          Sem relações cadastradas com outros projetos.
                        </p>
                      )}
                    </div>

                    {otherProjects.length > 0 && (
                      <div className="grid gap-3 rounded-lg border border-border bg-muted/30 p-3.5">
                        <div className="font-mono text-label font-medium uppercase tracking-label text-muted-foreground">
                          Nova relação
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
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
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          Força vale só para &quot;Depende de&quot;: Obrigatória impede concluir tarefas deste projeto enquanto o projeto escolhido não for resolvido; Recomendada apenas avisa. Os outros tipos são sempre recomendados.
                        </p>
                        <div>
                          <Button
                            type="button"
                            size="sm"
                            className="h-9"
                            disabled={!relTarget || pending}
                            onClick={async () => {
                              if (await run({ type: 'project.relation.create', scope, projectId: project.id, expectedVersion: project.version, toProjectId: relTarget, relationType: relType, strength: relStrength }, 'Relação criada.')) {
                                setRelTarget('');
                              }
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Vincular projeto
                          </Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          </aside>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>

      <Modal
        open={closeDraftOpen}
        onClose={() => setCloseDraftOpen(false)}
        kicker="Rascunho não salvo"
        title="Descartar as alterações do projeto?"
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setCloseDraftOpen(false)}>
              Continuar editando
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setCloseDraftOpen(false);
                onClose();
              }}
              data-testid="button-discard-project-draft"
            >
              Descartar rascunho
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-muted-foreground">
          Suas alterações ainda não foram salvas. Se fechar agora, elas serão perdidas.
        </p>
      </Modal>

      <Modal
        open={completeModal}
        onClose={() => setCompleteModal(false)}
        kicker="Encerramento"
        title={`Concluir "${project.name}"`}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setCompleteModal(false)}>Cancelar</Button>
            <Button
              type="button"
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
            </Button>
          </>
        }
      >
        <div className="inline-flex w-fit items-center rounded-lg border border-border bg-muted/40 p-1">
          <Button
            type="button"
            variant={completeSimple ? 'secondary' : 'ghost'}
            size="sm"
            className={cn('h-9 px-3 text-xs', completeSimple && 'bg-card text-foreground shadow-xs')}
            data-active={completeSimple}
            onClick={() => setCompleteSimple(true)}
          >
            Conclusão simples
          </Button>
          <Button
            type="button"
            variant={!completeSimple ? 'secondary' : 'ghost'}
            size="sm"
            className={cn('h-9 px-3 text-xs', !completeSimple && 'bg-card text-foreground shadow-xs')}
            data-active={!completeSimple}
            onClick={() => setCompleteSimple(false)}
          >
            Conclusão formal com evidência
          </Button>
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
          <Textarea rows={3} value={completeEvidence} onChange={(e) => setCompleteEvidence(e.target.value)} placeholder="O que comprova o encerramento deste projeto?" />
        </Field>
      </Modal>

      <Modal
        open={archiveModal}
        onClose={() => setArchiveModal(false)}
        kicker="Arquivamento"
        title={`Arquivar "${project.name}"`}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setArchiveModal(false)}>Cancelar</Button>
            <Button
              type="button"
              disabled={pending}
              onClick={async () => {
                if (await run({ type: 'project.archive', scope, projectId: project.id, expectedVersion: project.version, reviewRevision: state?.revision ?? 0, taskHandling: archiveHandling }, 'Projeto arquivado.')) {
                  setArchiveModal(false);
                }
              }}
            >
              Arquivar
            </Button>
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
            <Button type="button" variant="outline" onClick={() => setTplModal(false)}>Cancelar</Button>
            <Button
              type="button"
              disabled={!tplName.trim() || pending}
              onClick={async () => {
                if (await run({ type: 'projectTemplate.save', scope, projectId: project.id, expectedVersion: project.version, name: tplName.trim(), description: tplDesc.trim() }, 'Modelo salvo.', { onError: error => setTplError(error instanceof Error ? error.message : 'Não foi possível salvar o modelo.') })) {
                  setTplModal(false);
                }
              }}
            >
              Salvar modelo
            </Button>
          </>
        }
      >
        {tplError && (
          <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription className="text-xs text-foreground">
              {tplError} Seu rascunho foi preservado.
            </AlertDescription>
          </Alert>
        )}
        <Field label="Nome do modelo">
          <Input value={tplName} onChange={(e) => setTplName(e.target.value)} />
        </Field>
        <Field label="Descrição">
          <Textarea rows={3} value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} placeholder="Quando reutilizar este modelo?" />
        </Field>
      </Modal>

      <DeletionImpactDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        scope={scope}
        entity="project"
        entityId={project.id}
        busy={pending}
        onArchive={() => {
          setDiscardOpen(false);
          setArchiveModal(true);
        }}
        onConfirmDelete={async (preview, confirmName) => {
          if (await run({
            type: 'project.discard',
            scope,
            projectId: project.id,
            expectedVersion: preview.version,
            confirmName,
            ...(preview.hasHistory || preview.requiresCascade ? { allowHistory: true } : {}),
          }, 'Projeto enviado para a Lixeira.')) {
            setDiscardOpen(false);
            onClose();
          }
        }}
      />
    </DialogPrimitive.Root>
  );
}
