import { TaskPlanning } from './TaskPlanning';
import { ActiveStudyBar, ActiveStudyProvider } from './ActiveStudySession';
import { Followups, FollowupEditor } from './Followups';
import { StageEditor, MilestoneEditor, TaskStageEditor } from './ProjectStructure';
import { ProjectLifecycle, ProjectOrganization, ProjectRelations } from './ProjectLifecycle';
import { ProjectTemplate, ProjectTemplateCreate, ProjectTemplates } from './ProjectTemplate';
import { TaskLifecycle, TaskTiming } from './TaskLifecycle';
import { TaskChecklistEditor } from './TaskChecklist';
import { SavedViewEditor } from './SavedViews';
import { Button, DialogModal } from '@imperador/interface-engine/controls';
import { tourTargets } from './tour-targets';
import { useEffect, useRef, useState } from 'react';
import {
  createBrowserRouter,
  Link,
  NavLink,
  Outlet,
  RouterProvider,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  Crosshair,
  FolderKanban,
  Grid2X2,
  ListChecks,
  Monitor,
  ShieldCheck,
  Sparkles,
  History,
  BookOpen,
  CalendarDays,
  Wallet,
  Timer,
  Bell,
  PanelLeftClose,
  PanelLeftOpen,
  Search as SearchIcon,
  Settings as SettingsIcon,
} from 'lucide-react';
import { layoutForPath, useRailPreference } from './shell-layout';
import { Atena, ContextHelp } from './assistance/Atena';
import { Activity } from './assistance/Activity';
import { commandDestination } from './command-navigation';
import { ProjectResourceLinks, ResourceEditor, TaskStudyEditor } from './ProjectResources';
import { RecordManagement } from './management/RecordManagement';
import {
  EngineProvider,
  EmptyState,
  Surface,
  type EngineDensity,
} from '@imperador/interface-engine/primitives';
import { CommandPalette, type EngineCommand } from '@imperador/interface-engine/CommandPalette';
import { AppProvider, useApp } from './state';
import { SAVE_PHASE_LABEL } from './pending-queue';
import { QuickCapture, QUICK_CAPTURE_EVENT } from './QuickCapture';
import { GlobalFocusTimer } from './focus/GlobalTimer';
import { SessionGate } from './auth/HostedAuth';
import { SecuritySettings } from './settings/Security';
import { UnifiedCalendar } from './planning/UnifiedCalendar';
import { SchedulingPreferences } from './planning/SchedulingPreferences';
import { AgentsSettings } from './settings/Agents';
import { Replan } from './planning/Replan';
import { DayPlanner } from './planning/DayPlanner';
import { NoticeCounter, NoticesPage } from './planning/Notices';
import { DataBoundary } from './ui';
import { TourTargetsProvider } from './onboarding/targets';
import {
  OnboardingProvider,
  GuideLauncher,
  GuideContent,
  useOnboarding,
} from './onboarding/Onboarding';
import {
  Missing,
  Portal,
  ProjectCreate,
  ProjectDetail,
  Projects,
  TaskCreate,
  TaskDetail,
  Tasks,
} from './pages';

function initialDensity(): EngineDensity {
  try {
    return localStorage.getItem('imperador.v1.density') === 'compact' ? 'compact' : 'default';
  } catch {
    return 'default';
  }
}
function moduleForPath(pathname: string) {
  if (pathname.startsWith('/financeiro')) return 'finance';
  if (pathname.startsWith('/estudos')) return 'studies';
  if (pathname.startsWith('/foco')) return 'focus';
  if (pathname.startsWith('/atena')) return 'atena';
  if (pathname.startsWith('/avisos')) return 'notices';
  if (
    pathname.startsWith('/calendario') ||
    pathname.startsWith('/planejar-dia') ||
    pathname.startsWith('/replanejar')
  )
    return 'planning';
  return 'workspace';
}
function Shell() {
  return (
    <TourTargetsProvider>
      <OnboardingProvider>
        <ActiveStudyProvider>
          <ShellContent />
        </ActiveStudyProvider>
      </OnboardingProvider>
    </TourTargetsProvider>
  );
}
function ShellContent() {
  const onboarding = useOnboarding();
  const {
    scope,
    setScope,
    pending,
    recoveryMessage,
    recover,
    busy,
    notice,
    savePhase,
    recovered,
    clearRecovered,
    loadError,
    retryLoad,
    state,
    session,
  } = useApp();
  const [density, setDensity] = useState<EngineDensity>(initialDensity);
  const rail = useRailPreference();
  const [nextScope, setNextScope] = useState<'pessoal' | 'profissional' | null>(null);
  const draftFocus = useRef<HTMLElement | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const focusDestination = useRef<string | null>(null);
  function changeScope(next: 'pessoal' | 'profissional') {
    window.dispatchEvent(new Event('imperador:discard-draft'));
    setScope(next);
    setNextScope(null);
    navigate('/');
  }
  useEffect(() => {
    try {
      localStorage.setItem('imperador.v1.density', density);
    } catch {
      /* Preference remains valid for this session. */
    }
  }, [density]);
  useEffect(() => {
    if (!recovered) return;
    const target = commandDestination(recovered, state);
    clearRecovered();
    navigate(target);
  }, [recovered, clearRecovered, navigate, state]);
  useEffect(() => {
    const destination = `${scope}:${location.pathname}`;
    const navigated = focusDestination.current !== null && focusDestination.current !== destination;
    focusDestination.current = destination;
    const frame = requestAnimationFrame(() => {
      // Initial data arrival must not steal focus from an interaction already in progress.
      const active = document.activeElement;
      if (document.querySelector('[role="dialog"]')) return;
      if (
        !navigated &&
        active instanceof HTMLElement &&
        active !== document.body &&
        !active.matches('main, main h1')
      )
        return;
      (
        document.querySelector<HTMLElement>('main h1') ||
        document.querySelector<HTMLElement>('main')
      )?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname, Boolean(state), scope]);
  const routeCommand = (
    id: string,
    label: string,
    path: string,
    group: EngineCommand['group'] = 'Ambientes',
  ): EngineCommand => ({
    id,
    label,
    group,
    focus: 'destination',
    current: location.pathname === path,
    run: () => {
      if (location.pathname === path) document.querySelector<HTMLElement>('main h1')?.focus();
      else navigate(path);
    },
  });
  const commands: EngineCommand[] = [
    routeCommand('portal', 'Ir para o início', '/'),
    routeCommand('projects', 'Abrir Projetos', '/projetos'),
    routeCommand('tasks', 'Abrir Tarefas', '/tarefas'),
    routeCommand('studies', 'Abrir Estudos', '/estudos'),
    routeCommand('activity', 'Consultar atividade', '/atividade'),
    routeCommand('security', 'Segurança da conta', '/configuracoes/seguranca'),
    routeCommand('search', 'Buscar em tudo', '/buscar'),
    routeCommand('settings', 'Abrir Configurações', '/configuracoes'),
    routeCommand('export', 'Exportar meus dados', '/configuracoes/dados'),
    routeCommand('new-project', 'Criar projeto', '/projetos/novo', 'Ações'),
    routeCommand('project-templates', 'Criar projeto a partir de molde', '/projetos/moldes', 'Ações'),
    {
      id: 'quick-capture',
      label: 'Capturar rapidamente (Alt+N)',
      group: 'Ações',
      keywords: ['anotar', 'capturar', 'ideia', 'tarefa rápida'],
      run: () => window.dispatchEvent(new Event(QUICK_CAPTURE_EVENT)),
    },
    routeCommand('new-task', 'Criar tarefa', '/tarefas/nova', 'Ações'),
    routeCommand('followups', 'Abrir acompanhamentos', '/tarefas/acompanhamentos', 'Ações'),
    {
      id: 'rail-toggle',
      label: rail.preferred ? 'Expandir menu lateral' : 'Recolher menu lateral',
      group: 'Ações',
      run: rail.toggle,
    },
    {
      id: 'density-default',
      label: 'Densidade padrão',
      group: 'Densidade',
      current: density === 'default',
      run: () => setDensity('default'),
    },
    {
      id: 'density-compact',
      label: 'Densidade compacta',
      group: 'Densidade',
      current: density === 'compact',
      run: () => setDensity('compact'),
    },
  ];
  return (
    <EngineProvider density={density}>
      <div className="app-shell" data-rail={rail.collapsed ? 'collapsed' : 'expanded'}>
        <a className="skip-link" href="#main">
          Ir para o conteúdo
        </a>
        <aside className="rail">
          <div className="rail-head">
            <Link
              to="/"
              className="brand"
              data-tour-id={tourTargets.portal}
            >
              <span className="brand-mark" aria-hidden>
                <Crosshair size={18} strokeWidth={1.8} />
              </span>
              <span className="brand-name">
                Imperador{' '}<small>V1.1 · Cockpit</small>
                <span className="engine-sr-only">, início</span>
              </span>
            </Link>
            <div className="rail-toggle">
              <Button
                variant="text"
                size="compact"
                aria-expanded={!rail.collapsed}
                aria-controls="primary-nav"
                aria-label={rail.preferred ? 'Expandir menu lateral' : 'Recolher menu lateral'}
                title={rail.preferred ? 'Expandir menu lateral' : 'Recolher menu lateral'}
                onClick={rail.toggle}
              >
                {rail.preferred ? (
                  <PanelLeftOpen size={18} strokeWidth={1.5} aria-hidden />
                ) : (
                  <PanelLeftClose size={18} strokeWidth={1.5} aria-hidden />
                )}
              </Button>
            </div>
          </div>
          <nav id="primary-nav" aria-label="Navegação principal" data-tour-id={tourTargets.navigation}>
            <NavLink to="/" end>
              <Grid2X2 size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Início</span>
            </NavLink>
            <p className="nav-label">Seus ambientes</p>
            <Link
              to="/projetos"
              aria-current={
                location.pathname.startsWith('/projetos') ||
                /^\/(etapas|marcos|referencias|materias|programas)\//.test(location.pathname)
                  ? 'page'
                  : undefined
              }
            >
              <FolderKanban size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Projetos</span>
            </Link>
            <NavLink to="/tarefas">
              <ListChecks size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Tarefas</span>
              {state && (
                <span className="rail-badge">
                  {state.tasks.filter((t) => !['completed', 'cancelled'].includes(t.status) && !t.archivedAt).length}
                </span>
              )}
            </NavLink>
            <NavLink to="/calendario">
              <CalendarDays size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Calendário</span>
            </NavLink>
            <NavLink to="/estudos">
              <BookOpen size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Estudos</span>
            </NavLink>
            <NavLink to="/financeiro">
              <Wallet size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Financeiro</span>
            </NavLink>
            <NavLink to="/foco">
              <Timer size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Pomodoro e Lazer</span>
            </NavLink>
            <p className="nav-label">Inteligência e sistema</p>
            <NavLink to="/atena">
              <Sparkles size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Atena</span>
            </NavLink>
            <NavLink to="/avisos">
              <Bell size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Avisos</span>
            </NavLink>
            <NavLink to="/atividade">
              <History size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Atividade</span>
            </NavLink>
            <NavLink to="/buscar">
              <SearchIcon size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Buscar</span>
            </NavLink>
            <NavLink to="/configuracoes">
              <SettingsIcon size={18} strokeWidth={1.5} aria-hidden />
              <span className="rail-label">Configurações</span>
            </NavLink>
          </nav>
          <div className="rail-footer">
            <div className="rail-footer-head">
              <ShieldCheck size={14} strokeWidth={1.8} aria-hidden />
              <span>SEU DIA, SOB CONTROLE</span>
            </div>
            <p>Contextos separados. Atenção no que move o dia.</p>
            <div className="rail-footer-meta">
              <span>V1.1</span>
              <span>{session?.mode === 'hosted' ? 'HOSPEDADO' : 'LOCAL'}</span>
            </div>
          </div>
        </aside>
        <div className="workspace">
          <header className="topbar">
            <div className="local-status">
              <div className="local-label">
                <span className="cockpit-live-dot" aria-hidden />
                {session?.mode === 'hosted' ? (
                  <ShieldCheck size={14} strokeWidth={1.6} aria-hidden />
                ) : (
                  <Monitor size={14} strokeWidth={1.6} aria-hidden />
                )}
                <span>
                  {session?.mode === 'hosted' ? (
                    <Link to="/configuracoes/seguranca">HOSPEDADO · PROTEGIDO</Link>
                  ) : (
                    'AMBIENTE LOCAL'
                  )}
                </span>
              </div>
              <div
                className="save-notice"
                role="status"
                aria-live="polite"
                data-phase={savePhase}
                title={notice}
              >
                {SAVE_PHASE_LABEL[savePhase]}
              </div>            </div>
            <div className="topbar-actions">
              <GlobalFocusTimer />
              <QuickCapture />
              <NoticeCounter />
              <GuideLauncher />
              <ContextHelp />
              <div className="c-scope" role="group" aria-label="Contexto">
                {(['pessoal', 'profissional'] as const).map((option) => (
                  <Button
                    key={option}
                    variant={scope === option ? 'secondary' : 'text'}
                    size="compact"
                    aria-pressed={scope === option}
                    disabled={
                      busy || Boolean(pending) || onboarding.busy || Boolean(onboarding.pending)
                    }
                    onClick={() => {
                      if (option === scope) return;
                      const dirty = document.querySelector('form[data-dirty="true"]');
                      if (dirty) {
                        draftFocus.current = dirty.querySelector<HTMLElement>(
                          'input, textarea, [role="combobox"], [data-draft-focus]',
                        );
                        setNextScope(option);
                        return;
                      }
                      changeScope(option);
                    }}
                  >
                    {option === 'pessoal' ? 'Pessoal' : 'Profissional'}
                  </Button>
                ))}
              </div>
              <CommandPalette commands={commands} />
            </div>
          </header>
          <DialogModal
            open={nextScope !== null}
            onOpenChange={(open) => {
              if (!open) setNextScope(null);
            }}
            title="Trocar de contexto?"
            description="O rascunho desta tela ainda não foi salvo. Trocar de contexto descarta apenas esse texto; seus registros salvos permanecem."
            returnFocusRef={draftFocus}
          >
            <div className="actions">
              <Button variant="primary" onClick={() => setNextScope(null)}>
                Continuar preenchendo
              </Button>
              <Button
                onClick={() => {
                  if (nextScope) changeScope(nextScope);
                }}
              >
                Descartar e trocar
              </Button>
            </div>
          </DialogModal>
          <main
            id="main"
            tabIndex={-1}
            className="main-content"
            data-layout={layoutForPath(location.pathname)}
            data-module={moduleForPath(location.pathname)}
          >
            {pending && !busy && (
              <section className="recovery" role="alert" aria-label="Salvamento pendente">
                <strong>Vamos conferir o salvamento.</strong>
                <p>
                  {recoveryMessage ||
                    'Existe um pedido sem confirmação nesta sessão. Consulte ou reenvie o mesmo pedido para continuar.'}
                </p>
                <div className="actions">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void recover();
                    }}
                  >
                    Consultar confirmação
                  </Button>
                  <Button
                    variant="text"
                    onClick={() => {
                      void recover(true);
                    }}
                  >
                    Reenviar mesmo pedido
                  </Button>
                </div>
              </section>
            )}
            {loadError && state && (
              <p className="error" role="alert">
                {loadError}{' '}
                <Button variant="text" onClick={retryLoad}>
                  Atualizar dados
                </Button>
              </p>
            )}
            <DataBoundary>
              <GuideContent />
              <ActiveStudyBar />
              <div className="page-stack" key={`${scope}:${location.key}`}>
                <Outlet />
              </div>
            </DataBoundary>
          </main>
          <footer className="workspace-footer">
            <span>Imperador · V1.1 Oficial</span>
            <span>Centro de comando · Projetos → tarefas → progresso</span>
          </footer>
        </div>
      </div>
    </EngineProvider>
  );
}
function RouteError() {
  return (
    <EngineProvider density="default">
      <main className="error-page">
        <Surface>
          <EmptyState
            title="Não foi possível abrir esta tela"
            description="Seus registros permanecem no banco local. Recarregue para retomar o trabalho."
            action={
              <Button asChild variant="secondary">
                <a href="/">Abrir o início</a>
              </Button>
            }
          />
        </Surface>
      </main>
    </EngineProvider>
  );
}
const router = createBrowserRouter([
  {
    path: '/',
    element: <Shell />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Portal /> },
      {
        path: 'financeiro/*',
        lazy: () => import('./finance/Finance').then((module) => ({ Component: module.FinanceRoutes })),
      },
      {
        path: 'foco/*',
        lazy: () => import('./focus/Focus').then((module) => ({ Component: module.FocusRoutes })),
      },
      {
        path: 'estudos/*',
        lazy: () =>
          import('./studies/Studies').then((module) => ({ Component: module.StudiesRoutes })),
      },
      { path: 'projetos', element: <Projects /> },
      { path: 'projetos/novo', element: <ProjectCreate /> },
      { path: 'projetos/moldes', element: <ProjectTemplates /> },
      { path: 'projetos/moldes/:templateId', element: <ProjectTemplateCreate /> },
      { path: 'projetos/:id', element: <ProjectDetail /> },
      { path: 'projetos/:id/gerenciar', element: <RecordManagement kind="project" /> },
      { path: 'projetos/:id/organizar', element: <ProjectOrganization /> },
      { path: 'projetos/:id/ciclo', element: <ProjectLifecycle /> },
      { path: 'projetos/:id/relacoes', element: <ProjectRelations /> },
      { path: 'projetos/:id/molde', element: <ProjectTemplate /> },
      { path: 'projetos/:projectId/recursos', element: <ProjectResourceLinks /> },
      { path: 'referencias/nova', element: <ResourceEditor kind="reference" /> },
      { path: 'referencias/:id', element: <ResourceEditor kind="reference" /> },
      { path: 'materias/nova', element: <ResourceEditor kind="subject" /> },
      { path: 'materias/:id', element: <ResourceEditor kind="subject" /> },
      { path: 'programas/novo', element: <ResourceEditor kind="program" /> },
      { path: 'programas/:id', element: <ResourceEditor kind="program" /> },
      { path: 'tarefas', element: <Tasks /> },
      { path: 'tarefas/nova', element: <TaskCreate /> },
      { path: 'tarefas/vistas/nova', element: <SavedViewEditor /> },
      { path: 'tarefas/vistas/:id', element: <SavedViewEditor /> },
      { path: 'tarefas/:id/ciclo', element: <TaskLifecycle /> },
      { path: 'tarefas/:id/prazo-e-horario', element: <TaskTiming /> },
      { path: 'tarefas/:id/checklist', element: <TaskChecklistEditor /> },
      { path: 'projetos/:projectId/etapas/nova', element: <StageEditor key="new-stage" /> },
      { path: 'etapas/:id', element: <StageEditor /> },
      { path: 'projetos/:projectId/marcos/novo', element: <MilestoneEditor key="new-milestone" /> },
      { path: 'marcos/:id', element: <MilestoneEditor /> },
      { path: 'tarefas/:id/etapa', element: <TaskStageEditor /> },
      { path: 'tarefas/:id/estudo', element: <TaskStudyEditor /> },
      { path: 'tarefas/:id/estudo', element: <TaskStudyEditor /> },
      { path: 'tarefas/acompanhamentos', element: <Followups /> },
      { path: 'tarefas/acompanhamentos/novo', element: <FollowupEditor key="new-followup" /> },
      { path: 'tarefas/acompanhamentos/:id', element: <FollowupEditor /> },
      { path: 'tarefas/:id', element: <TaskDetail /> },
      { path: 'tarefas/:id/planejar', element: <TaskPlanning /> },
      { path: 'tarefas/:id/gerenciar', element: <RecordManagement kind="task" /> },
      {
        path: 'tarefas/:taskId/registros/:id/gerenciar',
        element: <RecordManagement kind="activity" />,
      },
      { path: 'calendario', element: <UnifiedCalendar /> },
      { path: 'replanejar', element: <Replan /> },
      { path: 'planejar-dia', element: <DayPlanner /> },
      { path: 'avisos', element: <NoticesPage /> },
      { path: 'configuracoes/descanso-e-capacidade', element: <SchedulingPreferences /> },
      { path: 'configuracoes/agentes', element: <AgentsSettings /> },
      { path: 'configuracoes/seguranca', element: <SecuritySettings /> },
      // G2: índice de Configurações, Geral, Dados/exportação e Buscar.
      { path: 'configuracoes', lazy: () => import('./settings/SettingsPages').then((m) => ({ Component: m.SettingsIndex })) },
      { path: 'configuracoes/geral', lazy: () => import('./settings/SettingsPages').then((m) => ({ Component: m.GeneralSettings })) },
      { path: 'configuracoes/dados', lazy: () => import('./settings/SettingsPages').then((m) => ({ Component: m.DataExport })) },
      { path: 'buscar', lazy: () => import('./search/Search').then((m) => ({ Component: m.Search })) },
      { path: 'atena', element: <Atena /> },
      { path: 'atividade', element: <Activity /> },
      { path: '*', element: <Missing /> },
    ],
  },
]);
// UX-01: o Imperador funciona em celular, tablet e computador; não há bloqueio por dispositivo.
export function App() {
  return (
    <SessionGate>
      <AppProvider>
        <RouterProvider router={router} />
      </AppProvider>
    </SessionGate>
  );
}
