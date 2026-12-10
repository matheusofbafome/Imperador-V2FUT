import { isRestDay, nextWorkingDay, policyToday, projectExecution } from '@imperador/domain';
import { ProjectStructure } from './ProjectStructure';
import { ProjectContext, projectStateLabels, projectTargetLabel } from './ProjectLifecycle';
import { ProjectResources, TaskStudyContext } from './ProjectResources';
import { TaskChecklist } from './TaskChecklist';
import { TaskRecurrencePanel } from './TaskRecurrencePanel';
import { taskReadOnly } from './TaskLifecycle';
import { projectPrerequisites } from './execution-context';
import { TaskMetadata } from './TaskPlanning';
import { TaskPlanFields, TaskRelations, planDraft, draftPlan } from './TaskPlanning';
import { usePolicy } from './planning/shared';
import {
  DateField,
  Disclosure,
  TextField,
  TextAreaField,
  Button,
  SelectField,
} from '@imperador/interface-engine/controls';
import { TaskTable } from './TaskViews';
export { Tasks } from './TaskViews';
import { useOnboarding } from './onboarding/Onboarding';
import { useTourRefs } from './onboarding/targets';
import { tourTargets } from './tour-targets';
import { HomeDay, HomeShortcuts } from './home/HomeDay';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  CheckCheck,
  CircleHelp,
  FolderKanban,
  Heart,
  ListChecks,
  Sparkles,
  Timer,
  Wallet,
} from 'lucide-react';
import type { Project, Task } from '@imperador/contracts';
import {
  DataGrid,
  EmptyState,
  EngineGrid,
  SectionHeader,
  StatBlock,
  Surface,
} from '@imperador/interface-engine/primitives';
import { messageOf } from './api';
import { useApp } from './state';
import { dateTime, PageTitle, Status, statusLabels, useDraftGuard } from './ui';
function ProjectTable({ projects }: { projects: Project[] }) {
  const { state } = useApp();
  return (
    <DataGrid
      caption="Projetos e progresso registrado"
      rows={projects}
      rowKey={(project) => project.id}
      columns={[
        {
          key: 'name',
          label: 'Projeto',
          render: (project) => (
            <Link className="record-link" to={`/projetos/${project.id}`}>
              {project.name}
              <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden />
            </Link>
          ),
        },
        {
          key: 'state',
          label: 'Situação',
          render: (project) => (
            <span
              className="project-state-chip"
              data-state={project.archivedAt ? 'archived' : (project.lifecycle ?? 'planned')}
            >
              {project.archivedAt ? 'Arquivado' : projectStateLabels[project.lifecycle ?? 'planned']}
            </span>
          ),
        },
        {
          key: 'target',
          label: 'Meta',
          render: (project) => projectTargetLabel(project),
        },
        {
          key: 'tasks',
          label: 'Tarefas concluídas',
          render: (project) => {
            const linked = state!.tasks.filter((task) => task.projectId === project.id);
            const done = linked.filter((task) => task.status === 'completed').length;
            if (!linked.length) return <span className="field-help">Sem tarefas</span>;
            return (
              <span className="project-task-progress">
                <span
                  className="project-task-bar"
                  role="img"
                  aria-label={`${done} de ${linked.length} tarefas concluídas`}
                >
                  <span data-step={Math.round((done / linked.length) * 10)} />
                </span>
                <span className="project-task-count">
                  {done}/{linked.length}
                </span>
              </span>
            );
          },
        },
      ]}
    />
  );
}
const environments = [
  {
    name: 'Projetos',
    icon: FolderKanban,
    description: 'Objetivos, resultados e tarefas vinculadas.',
    path: '/projetos',
  },
  {
    name: 'Tarefas',
    icon: ListChecks,
    description: 'Execução, avanços e conclusões.',
    path: '/tarefas',
  },
  { name: 'Estudos', icon: BookOpen, description: 'Aprendizagem e evidências.', path: '/estudos' },
  { name: 'Financeiro', icon: Wallet, description: 'Pagar, receber, contas e orçamento.', path: '/financeiro' },
  { name: 'Pomodoro Lazer', icon: Timer, description: 'Foco, pausas e lazer intencional.', path: '/foco' },
];
export function Portal() {
  const { guide, visible } = useOnboarding();
  const tourRef = useTourRefs();
  const { state } = useApp();
  if (!state) return null;
  const activeProjects = state.projects.filter((project) => !project.archivedAt);
  return (
    <div className="portal-home">
      <PageTitle
        eyebrow="Imperador V1.1 / Centro de Comando"
        title="Hoje"
        actions={
          <div className="actions">
            <Button asChild variant="primary">
              <Link
                to="/projetos/novo"
                data-tour-id={tourTargets.createProject}
                ref={tourRef(tourTargets.createProject)}
              >
                Criar projeto
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link to="/tarefas/nova">Criar tarefa</Link>
            </Button>
          </div>
        }
      />
      {/* G2 (auditoria 01–02): próxima ação, prioridades e pendências na primeira dobra; atalhos compactos depois. */}
      <HomeDay />
      <section
        data-tour-id={tourTargets.dashboardProgress}
        ref={tourRef(tourTargets.dashboardProgress)}
      >
        <Surface>
          <SectionHeader
            eyebrow="Acompanhamento"
            title="O que já ganhou forma"
            description="Conclusões de tarefas mostram a execução; o objetivo do projeto continua sob sua decisão."
            actions={
              <Button asChild variant="text">
                <Link to="/projetos">
                  Ver projetos <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden />
                </Link>
              </Button>
            }
          />
          {activeProjects.length ? (
            <ProjectTable
              projects={
                visible && guide?.projectId
                  ? [
                      ...activeProjects.filter((p) => p.id === guide.projectId),
                      ...activeProjects.filter((p) => p.id !== guide.projectId),
                    ].slice(0, 6)
                  : activeProjects.slice(0, 6)
              }
            />
          ) : (
            <EmptyState
              title="Seu primeiro projeto começa aqui"
              description="Escolha algo concreto que quer realizar. Depois, crie a primeira tarefa e registre seu avanço."
              action={
                <Button asChild variant="secondary">
                  <Link to="/projetos/novo">Começar um projeto</Link>
                </Button>
              }
            />
          )}
        </Surface>
      </section>
      <section
        className="environment-section"
        data-tour-id={tourTargets.environments}
        ref={tourRef(tourTargets.environments)}
        aria-label="Ambientes"
      >
        <SectionHeader eyebrow="Ambientes" title="Atalhos" />
        <HomeShortcuts />
      </section>
    </div>
  );
}
export function Projects() {
  const tourRef = useTourRefs();
  const { state } = useApp();
  const [records, setRecords] = useState('active');
  const [query, setQuery] = useState('');
  const [lifecycle, setLifecycle] = useState('all');
  const projects = state!.projects.filter(
    (project) =>
      (records === 'all' || Boolean(project.archivedAt) === (records === 'archived')) &&
      (lifecycle === 'all' || project.lifecycle === lifecycle) &&
      `${project.name} ${project.outcome}`
        .toLocaleLowerCase('pt')
        .includes(query.toLocaleLowerCase('pt')),
  );
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Projetos"
        title="Projetos"
        description="Cada objetivo reúne suas tarefas e o progresso que você registrou."
        actions={
          <Button asChild variant="primary">
            <Link
              to="/projetos/novo"
              data-tour-id={tourTargets.createProject}
              ref={tourRef(tourTargets.createProject)}
            >
              Criar projeto
            </Link>
          </Button>
        }
      />
      <div className="task-toolbar">
        <div className="actions">
          <label className="compact-field">
            Buscar
            <TextField
              aria-label="Buscar projeto"
              size="compact"
              value={query}
              placeholder="Nome ou resultado"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label className="compact-field">
            Situação
            <SelectField
              aria-label="Filtrar situação do projeto"
              size="compact"
              value={lifecycle}
              onValueChange={setLifecycle}
              options={[
                { value: 'all', label: 'Todas' },
                ...Object.entries(projectStateLabels).map(([value, label]) => ({ value, label })),
              ]}
            />
          </label>
          <label className="compact-field">
            Arquivo
            <SelectField
              aria-label="Arquivo dos projetos"
              size="compact"
              value={records}
              onValueChange={setRecords}
              options={[
                { value: 'active', label: 'Não arquivados' },
                { value: 'archived', label: 'Arquivados' },
                { value: 'all', label: 'Todos' },
              ]}
            />
          </label>
        </div>
        <div className="actions">
          <p className="field-help" aria-live="polite">
            {projects.length === 1 ? '1 projeto' : `${projects.length} projetos`}
          </p>
          {(records !== 'active' || lifecycle !== 'all' || query.trim()) && (
            <Button
              variant="text"
              size="compact"
              onClick={() => {
                setRecords('active');
                setLifecycle('all');
                setQuery('');
              }}
            >
              Limpar filtros
            </Button>
          )}
        </div>
      </div>
      <Surface>
        {projects.length ? (
          <ProjectTable projects={projects} />
        ) : (
          <EmptyState
            title={
              state!.projects.length ? 'Nenhum projeto neste recorte' : 'Nenhum projeto por aqui'
            }
            description="Dê um nome ao seu objetivo e descreva o resultado que quer alcançar."
            action={
              <Button asChild variant="secondary">
                <Link to="/projetos/novo">Criar primeiro projeto</Link>
              </Button>
            }
          />
        )}
      </Surface>
    </>
  );
}
export { ProjectCreate } from './ProjectCreate';
export function ProjectDetail() {
  const tourRef = useTourRefs();
  const { id } = useParams();
  const { state } = useApp();
  const project = state!.projects.find((item) => item.id === id);
  if (!project) return <Missing kind="projeto" />;
  const tasks = state!.tasks.filter((task) => task.projectId === project.id);
  const execution = projectExecution(project.id, state!.tasks);
  const prerequisites = projectPrerequisites(project.id, state!);
  return (
    <>
      <PageTitle
        eyebrow="Projetos / Detalhe"
        title={project.name}
        actions={
          <>
            <Button
              asChild
              variant="primary"
              disabled={Boolean(project.archivedAt) || project.lifecycle === 'completed'}
            >
              <Link
                to={`/tarefas/nova?projeto=${project.id}`}
                data-tour-id={tourTargets.createLinkedTask}
                ref={tourRef(tourTargets.createLinkedTask)}
              >
                Criar tarefa
              </Link>
            </Button>
            <Button asChild variant="text">
              <Link to={`/projetos/${project.id}/gerenciar`}>Gerenciar projeto</Link>
            </Button>
            <Button asChild variant="text">
              <Link to={`/projetos/${project.id}/ciclo`}>
                {project.archivedAt ? 'Restaurar projeto' : 'Revisar ciclo'}
              </Link>
            </Button>
          </>
        }
      />
      {project.archivedAt && (
        <p className="activity-update" role="status">
          Projeto arquivado. Registros e estados preservados; alterações e geração de tarefas
          suspensas.
        </p>
      )}
      <Surface>
        <SectionHeader title="Resultado esperado" />
        <p className="prose">{project.outcome || 'Resultado ainda não definido.'}</p>
      </Surface>
      <EngineGrid variant="stats">
        <Surface>
          <StatBlock
            label="Ações principais"
            value={String(execution.roots.length)}
            detail={`${execution.subtaskCount} subtarefas vinculadas`}
          />
        </Surface>
        <Surface>
          <StatBlock
            label="Ações principais concluídas"
            value={`${execution.completedRoots} / ${execution.roots.length}`}
            detail="Conclusões confirmadas"
          />
        </Surface>
        <Surface>
          <StatBlock
            label="Registros de progresso"
            value={String(
              state!.activities.filter((activity) => activity.projectId === project.id).length,
            )}
            detail="Avanços e conclusões"
          />
        </Surface>
      </EngineGrid>
      <ProjectStructure projectId={project.id} />
      <ProjectContext project={project} />
      <ProjectResources project={project} />
      {tasks.length > 0 && (
        <Surface>
          <SectionHeader
            title="Próxima ação disponível"
            actions={
              <Button asChild size="compact" variant="text">
                <Link to={`/tarefas?projeto=${project.id}&visao=kanban`}>Ver no quadro</Link>
              </Button>
            }
          />
          {prerequisites.length ? (
            <p className="field-help">
              Depende de{' '}
              {prerequisites.map((item, index) => (
                <span key={item.id}>
                  {index > 0 ? ', ' : ''}
                  <Link to={`/projetos/${item.id}`}>{item.name}</Link>
                </span>
              ))}
              . Retome a execução após os pré-requisitos.
            </p>
          ) : execution.next && !project.archivedAt && project.lifecycle !== 'completed' ? (
            <>
              <Link className="record-link" to={`/tarefas/${execution.next.id}`}>
                {execution.next.title}
              </Link>
              <TaskMetadata task={execution.next} />
              <p className="field-help">Sem impedimentos. Ordem por prioridade, prazo e posição.</p>
            </>
          ) : (
            <p className="field-help">
              {execution.pending
                ? 'Defina os prazos e resolva os impedimentos das tarefas abaixo para continuar.'
                : 'As ações registradas estão concluídas. Revise o resultado do projeto.'}
            </p>
          )}
        </Surface>
      )}
      <Surface>
        <SectionHeader
          title="Próximos passos"
          description="Cada tarefa aparece aqui e no ambiente de execução, com o mesmo registro."
        />
        {tasks.length ? (
          <TaskTable tasks={tasks} showProject={false} />
        ) : (
          <EmptyState
            title="Qual é a primeira ação?"
            description="Escolha uma tarefa pequena o suficiente para começar."
            action={
              <Button asChild variant="secondary">
                <Link
                  to={
                    project.archivedAt
                      ? `/projetos/${project.id}/ciclo`
                      : `/tarefas/nova?projeto=${project.id}`
                  }
                >
                  {project.archivedAt ? 'Restaurar projeto' : 'Criar primeira tarefa'}
                </Link>
              </Button>
            }
          />
        )}
      </Surface>
      <Button asChild variant="text">
        <Link to="/projetos">Voltar aos projetos</Link>
      </Button>
    </>
  );
}
const isoOf = (value: string) => {
  const clean = value.trim();
  return /^\d{2}\/\d{2}\/\d{4}$/.test(clean) ? clean.split('/').reverse().join('-') : clean;
};
export function TaskCreate() {
  const tourRef = useTourRefs();
  const { scope, state, save, busy, pending, blocked } = useApp();
  const [params] = useSearchParams();
  const initialProject =
    state!.projects.find(
      (item) =>
        item.id === params.get('projeto') && !item.archivedAt && item.lifecycle !== 'completed',
    )?.id || null;
  const draft = pending?.request.command;
  const [projectId, setProjectId] = useState<string | null>(
    draft?.type === 'task.create' ? draft.projectId : initialProject,
  );
  const [title, setTitle] = useState(draft?.type === 'task.create' ? draft.title : '');
  const [plan, setPlan] = useState(() =>
    planDraft(
      draft?.type === 'task.create'
        ? draft
        : { parentTaskId: state!.tasks.find((task) => task.id === params.get('pai'))?.id ?? null },
    ),
  );
  const planDirty = JSON.stringify(plan) !== JSON.stringify(planDraft());
  // L2: dia planejado opcional (padrão: mesmo dia do prazo) e estimativa já na criação.
  const draftPlanned = draft?.type === 'task.create' ? (draft.plannedDate ?? null) : undefined;
  const [plannedMode, setPlannedMode] = useState<'due' | 'custom' | 'none'>(
    draftPlanned === undefined ? 'due' : draftPlanned === null ? 'none' : 'custom',
  );
  const [plannedCustom, setPlannedCustom] = useState(draftPlanned ?? '');
  const policy = usePolicy().data?.policy ?? null;
  const today = policyToday(policy);
  const dueIso = isoOf(plan.due);
  const plannedDate =
    plannedMode === 'none'
      ? null
      : plannedMode === 'custom'
        ? plannedCustom || null
        : dueIso && dueIso >= today && !isRestDay(policy, dueIso, { manual: true })
          ? dueIso
          : null;
  const [error, setError] = useState('');
  const { release, confirmLeave } = useDraftGuard(
    Boolean(title || projectId !== initialProject || planDirty),
  );
  const navigate = useNavigate();
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const result = await save({
        type: 'task.create',
        scope,
        projectId,
        title,
        ...draftPlan(plan),
        plannedDate,
      });
      if (result) {
        release();
        navigate(`/tarefas/${result.receipt.entityId}`);
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Tarefas / Nova tarefa"
        title="Qual é a próxima ação?"
        description="Escreva algo que você possa executar e reconhecer quando terminar."
      />
      <div className="form-layout">
        <Surface>
          <form
            onSubmit={submit}
            className="record-form"
            data-dirty={Boolean(title || projectId !== initialProject || planDirty)}
          >
            <fieldset disabled={blocked({ type: 'task.create', scope })}>
              <legend className="engine-sr-only">Nova tarefa</legend>
              <label htmlFor="task-title">Nome da tarefa</label>
              <TextField
                id="task-title"
                data-tour-id={tourTargets.taskTitle}
                ref={tourRef(tourTargets.taskTitle)}
                required
                maxLength={180}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Ex.: Selecionar três trabalhos para o portfólio"
              />
              <label htmlFor="task-due">Prazo</label>
              <DateField
                id="task-due"
                value={dueIso}
                today={today}
                nextWorkingDay={nextWorkingDay(policy, today)}
                onValueChange={(value) => setPlan({ ...plan, due: value })}
              />
              <label htmlFor="task-planned-mode">
                Dia planejado <span className="field-help">· opcional</span>
              </label>
              <SelectField
                id="task-planned-mode"
                aria-label="Dia planejado"
                value={plannedMode}
                onValueChange={(value) => setPlannedMode(value as typeof plannedMode)}
                options={[
                  { value: 'due', label: 'Mesmo dia do prazo' },
                  { value: 'custom', label: 'Escolher outro dia' },
                  { value: 'none', label: 'Sem dia planejado' },
                ]}
              />
              {plannedMode === 'custom' && (
                <DateField
                  aria-label="Outro dia planejado"
                  value={plannedCustom}
                  today={today}
                  nextWorkingDay={nextWorkingDay(policy, today)}
                  shortcuts={dueIso ? [{ label: 'Mesmo dia do prazo', value: dueIso }] : []}
                  onValueChange={setPlannedCustom}
                />
              )}
              {plannedMode === 'due' && dueIso && plannedDate === null && (
                <p className="field-help">
                  O prazo já passou ou cai em dia de descanso; a tarefa fica sem dia planejado.
                </p>
              )}
              <label htmlFor="task-estimate">Estimativa · minutos</label>
              <TextField
                id="task-estimate"
                value={plan.estimate}
                inputMode="numeric"
                maxLength={5}
                placeholder="Ex.: 45"
                onChange={(event) => setPlan({ ...plan, estimate: event.target.value })}
              />
              <p className="field-help">Com dia e estimativa, a capacidade da Central já conta esta tarefa.</p>
              <p className="field-help">
                Espera sem data certa?{' '}
                <Link to="/tarefas/acompanhamentos/novo">Criar acompanhamento</Link>.
              </p>
              <label htmlFor="task-project">
                Projeto <span className="field-help">· opcional</span>
              </label>
              <SelectField
                id="task-project"
                aria-label="Projeto"
                data-tour-id={tourTargets.taskProject}
                ref={tourRef(tourTargets.taskProject)}
                value={projectId ?? 'none'}
                onValueChange={(value) => setProjectId(value === 'none' ? null : value)}
                placeholder="Escolha um projeto"
                disabled={blocked({ type: 'task.create', scope })}
                options={[
                  { value: 'none', label: 'Sem projeto' },
                  ...state!.projects
                    .filter((project) => !project.archivedAt && project.lifecycle !== 'completed')
                    .map((project) => ({ value: project.id, label: project.name })),
                ]}
              />
              <p className="field-help">Sem projeto, a tarefa fica na sua lista de avulsas.</p>
              <Disclosure label="Mais opções" defaultOpen={planDirty}>
                <TaskPlanFields
                  draft={plan}
                  onChange={setPlan}
                  projectId={projectId}
                  showDue={false}
                  showEstimate={false}
                />
              </Disclosure>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <div className="form-actions">
                <Button
                  type="submit"
                  variant="primary"
                  data-tour-id={tourTargets.taskSubmit}
                  ref={tourRef(tourTargets.taskSubmit)}
                >
                  {busy ? 'Salvando…' : 'Salvar tarefa'}
                </Button>
                <Button asChild variant="text">
                  <Link to={projectId ? `/projetos/${projectId}` : '/tarefas'}>Cancelar</Link>
                </Button>
              </div>
            </fieldset>
          </form>
        </Surface>
        <aside className="form-aside">
          <span className="step-index">02 / 03</span>
          <h2>Um passo possível.</h2>
          <p>Nome e prazo definem a próxima ação. O projeto é opcional.</p>
          <p>Registre o que aconteceu quando fizer um avanço.</p>
        </aside>
      </div>
    </>
  );
}
export function TaskDetail() {
  const { id } = useParams();
  const { state } = useApp();
  const task = state!.tasks.find((item) => item.id === id);
  const [lastTask, setLastTask] = useState(task);
  useEffect(() => {
    if (task) setLastTask(task);
  }, [task]);
  const shown = task ?? lastTask;
  return shown ? (
    <TaskRecord key={shown.id} task={shown} removed={!task} />
  ) : (
    <Missing kind="tarefa" />
  );
}
function TaskRecord({ task, removed = false }: { task: Task; removed?: boolean }) {
  const tourRef = useTourRefs();
  const { state, scope, save, busy, pending, blocked } = useApp();
  const draft = pending?.request.command;
  const pendingProgress =
    draft?.type === 'task.progress' && draft.taskId === task.id ? draft : null;
  const [note, setNote] = useState(pendingProgress?.note || '');
  const [error, setError] = useState('');
  const [expectedVersion, setExpectedVersion] = useState(
    pendingProgress?.expectedVersion ?? task.version,
  );
  const { confirmLeave } = useDraftGuard(Boolean(note));
  const completedFocus = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (task.status === 'completed') completedFocus.current?.focus();
  }, [task.status]);
  useEffect(() => {
    if (!note && !busy) setExpectedVersion(task.version);
  }, [task.version, note, busy]);
  const project = state!.projects.find((item) => item.id === task.projectId);
  const readOnly = taskReadOnly(task, state!.projects);
  const prerequisites = projectPrerequisites(task.projectId, state!);
  const inactive = readOnly || task.status === 'cancelled';
  const activities = state!.activities
    .filter((activity) => activity.taskId === task.id)
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (removed) return;
    setError('');
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const kind = submitter?.value === 'complete' ? 'complete' : 'progress';
    if (kind === 'progress' && !note.trim()) {
      setError('Conte o que avançou antes de registrar.');
      return;
    }
    try {
      const result = await save({
        type: 'task.progress',
        scope,
        taskId: task.id,
        expectedVersion,
        kind,
        note,
      });
      if (result) {
        setNote('');
        setExpectedVersion(expectedVersion + 1);
      }
    } catch (reason) {
      setError(messageOf(reason));
    }
  }
  if (removed)
    return (
      <>
        {confirmLeave}
        <PageTitle eyebrow="Tarefas / Execução" title="Esta tarefa foi removida" />
        <Surface>
          <p role="alert">
            A tarefa deixou de estar disponível. Nenhum novo progresso será enviado.
          </p>
          {note && (
            <form className="record-form" data-dirty onSubmit={(event) => event.preventDefault()}>
              <label htmlFor="removed-task-draft">Rascunho preservado</label>
              <TextAreaField id="removed-task-draft" value={note} readOnly rows={4} />
              <Button variant="text" onClick={() => setNote('')}>
                Dispensar rascunho
              </Button>
            </form>
          )}
          <Button asChild variant="secondary">
            <Link to="/tarefas">Voltar às tarefas</Link>
          </Button>
        </Surface>
      </>
    );
  return (
    <>
      {confirmLeave}
      <PageTitle
        eyebrow="Tarefas / Execução"
        title={task.title}
        actions={
          <>
            <Status value={task.status} />
            <Button asChild variant="text">
              <Link to={`/tarefas/${task.id}/gerenciar`}>Gerenciar tarefa</Link>
            </Button>
            <Button asChild variant="text">
              <Link to={`/tarefas/${task.id}/ciclo`}>
                {task.archivedAt ? 'Restaurar tarefa' : 'Mudar situação'}
              </Link>
            </Button>
          </>
        }
      />
      <p className="project-context">
        {project ? (
          <>
            Projeto{' '}
            <Link to={`/projetos/${project.id}`}>
              {project.name}
              <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden />
            </Link>
          </>
        ) : (
          'Tarefa avulsa'
        )}
      </p>
      <div className="detail-grid">
        <Surface>
          {task.status === 'completed' || inactive ? (
            <div className="completed-state" tabIndex={-1} ref={completedFocus}>
              <CheckCheck size={26} strokeWidth={1.5} aria-hidden />
              <SectionHeader
                title={
                  readOnly
                    ? 'Tarefa arquivada ou suspensa'
                    : task.status === 'cancelled'
                      ? 'Tarefa cancelada'
                      : 'Tarefa concluída'
                }
                description="O histórico abaixo conserva o que foi registrado."
              />
              <Button asChild variant="secondary">
                <Link to={project ? `/projetos/${project.id}` : '/tarefas'}>
                  {project ? 'Acompanhar o projeto' : 'Voltar às tarefas'}
                </Link>
              </Button>
              {note && (
                <form className="recovery" data-dirty onSubmit={(event) => event.preventDefault()}>
                  <p>A tarefa mudou de situação. Seu rascunho abaixo não foi salvo.</p>
                  <label htmlFor="preserved-note">Rascunho preservado</label>
                  <TextAreaField id="preserved-note" value={note} readOnly rows={4} />
                  <Button variant="text" onClick={() => setNote('')}>
                    Dispensar rascunho
                  </Button>
                </form>
              )}
            </div>
          ) : (
            <>
              <SectionHeader
                eyebrow="Progresso"
                title="O que aconteceu nesta tarefa?"
                description="Um avanço pode ser parcial. Conclua somente quando a ação estiver terminada."
              />
              <form className="record-form" onSubmit={submit} data-dirty={Boolean(note)}>
                {prerequisites.length > 0 && (
                  <p className="field-help">
                    Execução depende de{' '}
                    {prerequisites.map((item, index) => (
                      <span key={item.id}>
                        {index > 0 ? ', ' : ''}
                        <Link to={`/projetos/${item.id}`}>{item.name}</Link>
                      </span>
                    ))}
                    . Seu rascunho permanece disponível.
                  </p>
                )}
                {task.status === 'waiting' && (
                  <p className="field-help">
                    Aguardando: {task.waitingReason}.{' '}
                    <Link to={`/tarefas/${task.id}/ciclo`}>Retomar a execução</Link>
                  </p>
                )}
                <fieldset
                  disabled={
                    blocked({ type: 'task.progress', scope, taskId: task.id }) ||
                    task.status === 'waiting' ||
                    prerequisites.length > 0
                  }
                >
                  <legend className="engine-sr-only">Registrar progresso</legend>
                  <label htmlFor="progress-note">Seu registro</label>
                  <TextAreaField
                    id="progress-note"
                    data-tour-id={tourTargets.progressNote}
                    ref={tourRef(tourTargets.progressNote)}
                    maxLength={2000}
                    rows={4}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Ex.: Separei dois trabalhos; falta revisar o terceiro."
                    aria-describedby="progress-help"
                  />
                  <p className="field-help" id="progress-help">
                    Descreva o avanço. Na conclusão, a observação é opcional.
                  </p>
                  {error && (
                    <p className="error" role="alert">
                      {error}
                    </p>
                  )}
                  {expectedVersion !== task.version && (
                    <p className="error" role="alert">
                      Esta tarefa mudou em outra janela. Seu texto foi preservado; revise a situação
                      e atualize antes de registrar.
                      <Button
                        type="button"
                        variant="text"
                        onClick={() => {
                          setExpectedVersion(task.version);
                          setError('');
                        }}
                      >
                        Usar situação atual
                      </Button>
                    </p>
                  )}
                  <div className="form-actions">
                    <Button
                      type="submit"
                      name="kind"
                      value="progress"
                      variant="primary"
                      data-tour-id={tourTargets.progressSubmit}
                      ref={tourRef(tourTargets.progressSubmit)}
                      disabled={expectedVersion !== task.version}
                    >
                      {busy ? 'Salvando…' : 'Registrar avanço'}
                    </Button>
                    <Button
                      type="submit"
                      name="kind"
                      value="complete"
                      variant="secondary"
                      data-tour-id={tourTargets.completeTask}
                      ref={tourRef(tourTargets.completeTask)}
                      disabled={expectedVersion !== task.version}
                    >
                      Concluir tarefa
                    </Button>
                  </div>
                </fieldset>
              </form>
            </>
          )}
        </Surface>
        <TaskRelations task={task} />
      </div>
      <TaskChecklist task={task} />
      <TaskRecurrencePanel task={task} />
      <TaskStudyContext task={task} />
      <section data-tour-id={tourTargets.taskHistory} ref={tourRef(tourTargets.taskHistory)}>
        <Surface>
          <SectionHeader
            title="Histórico desta tarefa"
            description="Registros confirmados, do mais recente ao mais antigo. Horários de Madrid."
          />
          {activities.length ? (
            <ol className="activity-list">
              {activities.map((activity) => (
                <li key={activity.id} data-testid={`activity-record-${activity.id}`}>
                  <div className="activity-heading">
                    <strong>
                      {activity.kind === 'complete' ? 'Conclusão registrada' : 'Avanço registrado'}
                    </strong>
                    <time className="mono" dateTime={activity.createdAt}>
                      {dateTime(activity.createdAt)}
                    </time>
                  </div>
                  {activity.note && <p className="prose">{activity.note}</p>}
                  <p className="field-help">
                    Origem:{' '}
                    {activity.source === 'dot'
                      ? 'Dot'
                      : activity.source === 'atena'
                        ? 'Atena'
                        : 'Você'}
                  </p>
                  {activity.updatedAt && activity.updatedAt !== activity.createdAt && (
                    <p className="field-help">Atualizado em {dateTime(activity.updatedAt)}</p>
                  )}
                  <Button asChild variant="text" size="compact" disabled={readOnly}>
                    <Link to={`/tarefas/${task.id}/registros/${activity.id}/gerenciar`}>
                      Corrigir registro
                    </Link>
                  </Button>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState
              title="Ainda sem registros"
              description="Quando você registrar um avanço ou concluir, a confirmação aparecerá aqui."
            />
          )}
        </Surface>
      </section>
    </>
  );
}
export function Missing({ kind = 'página' }: { kind?: string }) {
  return (
    <Surface>
      <EmptyState
        title={`Não encontramos esta ${kind === 'projeto' ? 'referência de projeto' : kind}`}
        description="Ela pode pertencer a outro contexto. Confira a seleção Pessoal ou Profissional."
        action={
          <Button asChild variant="secondary">
            <Link to="/">Voltar ao início</Link>
          </Button>
        }
      />
    </Surface>
  );
}
