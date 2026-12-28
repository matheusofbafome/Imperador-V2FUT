import { PRODUCT_VERSION } from '@imperador/contracts';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTheme } from 'next-themes';
import { Link, useLocation } from 'wouter';
import {
  Activity,
  ArrowRight,
  Bell,
  BookOpen,
  CalendarDays,
  ChevronRight,
  Compass,
  FolderKanban,
  Layers,
  ListTodo,
  Lock,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  Sun,
  Timer,
  Wallet,
} from 'lucide-react';
import {
  ImperadorLogo,
  ImperadorMark,
} from '@workspace/imperador-design-system/components/imperador-logo';
import { Avatar, AvatarFallback } from '@workspace/imperador-design-system/components/ui/avatar';
import { Badge } from '@workspace/imperador-design-system/components/ui/badge';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@workspace/imperador-design-system/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@workspace/imperador-design-system/components/ui/dropdown-menu';
import { Kbd } from '@workspace/imperador-design-system/components/ui/kbd';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@workspace/imperador-design-system/components/ui/tooltip';
import { cn } from '@workspace/imperador-design-system/lib/utils';
import type { NoticeList, Scope } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { useFocus } from '@/lib/use-focus';
import { generalNavigation } from '@/lib/general-view';
import { preloadRoute } from '@/lib/route-loaders';
import { fmtClock, fmtCount } from '@/lib/v1-api';

const navGroups = [
  {
    label: 'Ambientes',
    items: [
      { label: 'Início', path: '/', icon: Compass },
      { label: 'Projetos', path: '/projetos', icon: FolderKanban },
      { label: 'Tarefas', path: '/tarefas', icon: ListTodo },
      { label: 'Tratamento diário', path: '/tratamento', icon: Layers },
      { label: 'Calendário', path: '/calendario', icon: CalendarDays },
      { label: 'Estudos', path: '/estudos', icon: BookOpen },
      { label: 'Financeiro', path: '/financeiro', icon: Wallet },
      { label: 'Foco e Lazer', path: '/foco', icon: Timer },
    ],
  },
  {
    label: 'Sistema',
    items: [
      { label: 'Atena', path: '/atena', icon: Sparkles },
      { label: 'Avisos', path: '/avisos', icon: Bell },
      { label: 'Atividade', path: '/atividade', icon: Activity },
      { label: 'Buscar', path: '/buscar', icon: Search },
      { label: 'Configurações', path: '/configuracoes', icon: Settings2 },
    ],
  },
];

const allNav = navGroups.flatMap((g) =>
  g.items.map((item) => ({ ...item, group: g.label })),
);

const FocusControls = createContext<ReturnType<
  typeof useCreateFocusControls
> | null>(null);

export function useFocusControls() {
  const controls = useContext(FocusControls);
  if (!controls) throw new Error('Controles de foco fora do Shell');
  return controls;
}

function useCreateFocusControls() {
  const { scope, run } = useV1();
  const f = useFocus();
  const ex = f.execution;
  const toggle = async () => {
    if (f.active?.otherScope) return;
    if (f.active?.studySession) {
      if (!f.study || f.studyUncertain) return;
      await run(
        {
          type:
            f.study.status === 'active'
              ? 'studySession.pause'
              : 'studySession.resume',
          scope: 'pessoal',
          id: f.study.id,
          expectedVersion: f.study.version,
        },
        f.study.status === 'active' ? 'Estudo pausado.' : 'Estudo retomado.',
      );
      return;
    }
    if (!ex) {
      await run(
        {
          type: 'focus.start',
          scope,
          activity: 'free',
          taskId: null,
          label: 'Bloco de foco',
          focusMinutes: 25,
          breakMinutes: 5,
        },
        'Bloco de foco iniciado.',
      );
    } else if (ex.current === 'focus' || ex.current === 'leisure') {
      await run(
        {
          type: 'focus.transition',
          scope,
          executionId: ex.id,
          expectedVersion: ex.version,
          to: 'interruption',
          note: '',
        },
        'Foco pausado.',
      );
    } else {
      await run(
        {
          type: 'focus.transition',
          scope,
          executionId: ex.id,
          expectedVersion: ex.version,
          to: 'focus',
          note: '',
        },
        'Foco retomado.',
      );
    }
  };
  const finish = async () => {
    if (!ex) return;
    await run(
      {
        type: 'focus.finish',
        scope,
        executionId: ex.id,
        expectedVersion: ex.version,
      },
      'Execução encerrada e registrada.',
    );
  };
  return { ...f, toggle, finish };
}

function getSavedSidebarPreference(): boolean | null {
  if (typeof window === 'undefined') return null;
  const saved = localStorage.getItem('imperador.sidebar.collapsed');
  if (saved === '1') return true;
  if (saved === '0') return false;
  return null;
}

export function Shell({ children }: { children: ReactNode }) {
  const [location, navigate] = useLocation();
  const { resolvedTheme, setTheme } = useTheme();
  const general = location === '/geral';
  const mainRef = useRef<HTMLElement>(null);
  const previousLocation = useRef(location);
  const {
    scope,
    setScope,
    state,
    stateQuery,
    account,
    session,
    lockScreen,
    logoutAccount,
  } = useV1();
  const focus = useCreateFocusControls();
  const notices = useV1Query<NoticeList>(`/api/v1/notices?scope=${scope}`, {
    refetchInterval: 60000,
  });
  const [savedSidebarPreference] = useState(getSavedSidebarPreference);
  const sidebarPreferenceRef = useRef<boolean | null>(savedSidebarPreference);
  const shellRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<boolean>(
    savedSidebarPreference ?? false,
  );
  const [cmdOpen, setCmdOpen] = useState(false);
  const [q, setQ] = useState('');
  const [activeAction, setActiveAction] = useState(0);
  const commandReturnFocusRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell || sidebarPreferenceRef.current !== null) return;

    const applyAutomaticSidebarLayout = () => {
      if (sidebarPreferenceRef.current !== null) return;
      setCollapsed(shell.getBoundingClientRect().width < 1180);
    };

    applyAutomaticSidebarLayout();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(applyAutomaticSidebarLayout);
    observer.observe(shell);
    return () => observer.disconnect();
  }, []);

  const toggleSidebar = () => {
    const next = !collapsed;
    sidebarPreferenceRef.current = next;
    localStorage.setItem('imperador.sidebar.collapsed', next ? '1' : '0');
    setCollapsed(next);
  };

  const openTasks = useMemo(
    () =>
      (state?.tasks ?? []).filter(
        (t) =>
          t.status !== 'completed' && t.status !== 'cancelled' && !t.archivedAt,
      ).length,
    [state],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === 'l' &&
        account
      ) {
        e.preventDefault();
        void lockScreen();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((wasOpen) => {
          if (wasOpen) return false;
          commandReturnFocusRef.current =
            document.activeElement instanceof HTMLElement &&
            document.activeElement !== document.body
              ? document.activeElement
              : null;
          setQ('');
          setActiveAction(0);
          return true;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [account, lockScreen]);

  useEffect(() => {
    if (previousLocation.current === location) return;
    previousLocation.current = location;
    const frame = window.requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>(
        '[data-testid="text-page-title"], [data-testid="text-greeting"]',
      );
      (heading ?? mainRef.current)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location]);

  const go = (p: string) => {
    const creation =
      p === '/tarefas?nova=1'
        ? 'task'
        : p === '/projetos?novo=1'
          ? 'project'
          : p === '/calendario?novo=1'
            ? 'event'
            : null;
    navigate(
      general ? (creation ? `/geral?create=${creation}` : generalNavigation(p)) : p,
    );
    setCmdOpen(false);
  };

  const openCommandPalette = () => {
    commandReturnFocusRef.current =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;
    setQ('');
    setActiveAction(0);
    setCmdOpen(true);
  };

  const isDark = resolvedTheme !== 'light';

  const actions = [
    { name: 'Criar uma tarefa', icon: Plus, run: () => go('/tarefas?nova=1') },
    {
      name: 'Criar um projeto',
      icon: FolderKanban,
      run: () => go('/projetos?novo=1'),
    },
    {
      name: 'Novo compromisso no calendário',
      icon: CalendarDays,
      run: () => go('/calendario?novo=1'),
    },
    {
      name:
        focus.kind === 'focus'
          ? 'Pausar bloco de foco'
          : 'Iniciar bloco de foco',
      icon: Timer,
      run: () => {
        if (general && !focus.execution && !focus.study) {
          navigate('/geral?create=focus');
        } else {
          void focus.toggle();
        }
        setCmdOpen(false);
      },
    },
    {
      name: `Alternar para ${scope === 'pessoal' ? 'Profissional' : 'Pessoal'}`,
      icon: Compass,
      run: () => {
        setScope(scope === 'pessoal' ? 'profissional' : 'pessoal');
        if (general) navigate('/');
        setCmdOpen(false);
      },
    },
    {
      name: isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro',
      icon: isDark ? Sun : Moon,
      run: () => {
        setTheme(isDark ? 'light' : 'dark');
        setCmdOpen(false);
      },
    },
    ...allNav.map((n) => ({
      name: `Abrir ${n.label}`,
      icon: n.icon,
      run: () => go(n.path),
    })),
    ...(q.trim().length > 1
      ? [
          {
            name: `Buscar "${q.trim()}"`,
            icon: Search,
            run: () => go(`/buscar?q=${encodeURIComponent(q.trim())}`),
          },
        ]
      : []),
  ].filter(
    (a) =>
      a.name.toLowerCase().includes(q.toLowerCase()) ||
      a.name.startsWith('Buscar'),
  );

  const isActive = (p: string) =>
    p === '/' ? location === '/' : location.startsWith(p);

  const activeNav = general
    ? { group: 'Consolidado', label: 'Modo Geral' }
    : allNav.find((n) => isActive(n.path)) ?? {
        group: 'Imperador',
        label: 'Cockpit',
      };

  const noticeCount = notices.data?.activeCount ?? 0;

  const hudLabel =
    focus.active?.studySession && scope === 'pessoal'
      ? 'Estudo'
      : focus.active?.otherScope ||
          (focus.active?.studySession && scope !== 'pessoal')
        ? 'Outro âmbito'
        : focus.kind === 'idle'
          ? 'Pronto'
          : focus.kind === 'focus'
            ? 'Foco'
            : focus.kind === 'interruption'
              ? 'Pausado'
              : 'Pausa';

  const hudToneClass =
    focus.kind === 'focus'
      ? 'text-chart-2'
      : focus.kind === 'break'
        ? 'text-chart-4'
        : focus.kind === 'interruption'
          ? 'text-chart-3'
          : 'text-muted-foreground';

  const ownerName = account?.name ?? session.owner.name;
  const ownerInitials = ownerName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <FocusControls.Provider value={focus}>
      <div
        ref={shellRef}
        className="cockpit flex min-h-dvh bg-background text-foreground"
      >
        <a
          className="fixed left-2 top-2 z-50 -translate-y-40 rounded-md border border-primary bg-popover px-3 py-2 text-xs font-semibold text-foreground shadow-md transition-transform focus:translate-y-0"
          href="#main-content"
        >
          Pular para o conteúdo
        </a>

        {/* Persistent PC & iPad Sidebar Rail */}
        <aside
          aria-label="Navegação principal"
          className={cn(
            'sticky top-0 flex h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-out',
            collapsed ? 'w-[68px]' : 'w-[236px]',
          )}
        >
          <div
            className={cn(
              'flex h-14 shrink-0 items-center border-b border-sidebar-border',
              collapsed ? 'justify-center px-2' : 'justify-between px-4',
            )}
          >
            <Link
              href="/"
              aria-label={`Imperador ${PRODUCT_VERSION} — início`}
              data-testid="link-brand"
              className="flex min-w-0 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              {collapsed ? (
                <ImperadorMark size={30} />
              ) : (
                <ImperadorLogo
                  size={30}
                  subtitle={`Cockpit V${PRODUCT_VERSION}`}
                />
              )}
            </Link>
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 py-3">
            {navGroups.map((group, groupIdx) => (
              <div
                key={group.label}
                className={cn(groupIdx > 0 && 'mt-5 border-t border-sidebar-border/70 pt-4')}
              >
                {!collapsed ? (
                  <div className="mb-1.5 px-2.5 font-mono text-label font-medium uppercase tracking-broad text-muted-foreground">
                    {group.label}
                  </div>
                ) : null}
                <nav
                  className="grid gap-1"
                  aria-label={group.label}
                >
                  {group.items.map(({ label, path, icon: Icon }) => {
                    const active = !general && isActive(path);
                    const href = general ? generalNavigation(path) : path;
                    const badgeValue =
                      !general && path === '/tarefas'
                        ? stateQuery.isLoading
                          ? '··'
                          : openTasks
                        : !general && path === '/avisos' && noticeCount > 0
                          ? noticeCount
                          : null;

                    const linkEl = (
                      <Link
                        key={path}
                        href={href}
                        onPointerDown={() => preloadRoute(path)}
                        onMouseEnter={() => preloadRoute(path)}
                        onFocus={() => preloadRoute(path)}
                        aria-label={label}
                        aria-current={active ? 'page' : undefined}
                        data-active={active}
                        data-testid={`link-nav-${path.replace('/', '') || 'inicio'}`}
                        className={cn(
                          'group relative flex min-h-10 items-center rounded-lg text-control font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                          collapsed
                            ? 'mx-auto w-10 justify-center px-0'
                            : 'gap-2.5 px-2.5',
                          active
                            ? 'bg-sidebar-accent text-sidebar-accent-foreground font-semibold'
                            : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                        )}
                      >
                        {active ? (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r-full bg-sidebar-primary"
                          />
                        ) : null}
                        <Icon
                          className={cn(
                            'h-4 w-4 shrink-0',
                            active
                              ? 'text-sidebar-primary'
                              : 'text-muted-foreground group-hover:text-sidebar-accent-foreground',
                          )}
                        />
                        {!collapsed ? (
                          <>
                            <span className="min-w-0 flex-1 truncate">
                              {label}
                            </span>
                            {badgeValue !== null ? (
                              <span
                                className={cn(
                                  'rounded-md px-1.5 py-0.5 font-mono text-micro tabular-nums',
                                  active
                                    ? 'bg-sidebar-primary/15 text-sidebar-primary'
                                    : 'bg-muted text-muted-foreground',
                                )}
                                aria-label={
                                  path === '/tarefas'
                                    ? fmtCount(openTasks, 'tarefa aberta', 'tarefas abertas')
                                    : `${noticeCount} avisos ativos`
                                }
                                data-testid={
                                  path === '/tarefas'
                                    ? 'text-open-task-count'
                                    : undefined
                                }
                              >
                                {badgeValue}
                              </span>
                            ) : null}
                          </>
                        ) : null}
                      </Link>
                    );

                    if (collapsed) {
                      return (
                        <Tooltip key={path}>
                          <TooltipTrigger asChild>{linkEl}</TooltipTrigger>
                          <TooltipContent side="right" className="flex items-center gap-2">
                            <span>{label}</span>
                            {badgeValue !== null ? (
                              <span className="font-mono text-micro text-muted-foreground">
                                ({badgeValue})
                              </span>
                            ) : null}
                          </TooltipContent>
                        </Tooltip>
                      );
                    }
                    return linkEl;
                  })}
                </nav>
              </div>
            ))}
          </div>

          {/* Sidebar Footer: Environment & Revision */}
          <div className="shrink-0 border-t border-sidebar-border p-2.5">
            {collapsed ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <div
                    className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-sidebar-border bg-card/60"
                    data-testid="status-environment"
                  >
                    <span
                      className={cn(
                        'h-2 w-2 rounded-full',
                        stateQuery.isError ? 'bg-destructive' : 'bg-chart-2',
                      )}
                    />
                  </div>
                </TooltipTrigger>
                <TooltipContent side="right">
                  {stateQuery.isError ? 'API indisponível' : 'Ambiente local'}
                </TooltipContent>
              </Tooltip>
            ) : (
              <div
                className="rounded-lg border border-sidebar-border bg-card/60 px-3 py-2.5"
                data-testid="status-environment"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-label font-medium text-foreground">
                    <span
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        stateQuery.isError ? 'bg-destructive' : 'bg-chart-2',
                      )}
                    />
                    <span className="truncate">
                      {stateQuery.isError ? 'API indisponível' : 'Ambiente local'}
                    </span>
                  </div>
                </div>
                <p className="mt-1 text-label leading-snug text-muted-foreground">
                  Contextos separados. Atenção no que move o dia.
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Separated Location & View Control Header Bar */}
          <header className="sticky top-0 z-20 flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-border bg-background/85 px-4 py-2 backdrop-blur-md md:px-6">
            {/* Left: Rail Toggle + Current Location */}
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0 text-muted-foreground hover:text-foreground"
                onClick={toggleSidebar}
                aria-label={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
                title={collapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
                data-testid="button-toggle-sidebar"
              >
                {collapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </Button>

              <div className="flex min-w-0 items-center gap-1.5 text-sm">
                <span className="hidden text-muted-foreground md:inline">
                  {activeNav.group}
                </span>
                <ChevronRight className="hidden h-3.5 w-3.5 text-muted-foreground/60 md:inline" />
                <span className="truncate font-semibold text-foreground">
                  {activeNav.label}
                </span>
              </div>
            </div>

            {/* Right: Scope Switcher + Focus Control + Utilities */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Persistent Scope Switcher */}
              <div
                className="inline-flex h-9 items-center rounded-lg border border-border bg-muted/60 p-0.5"
                role="group"
                aria-label="Âmbito"
              >
                {(['pessoal', 'profissional'] as Scope[]).map((o) => {
                  const active = !general && scope === o;
                  return (
                    <button
                      key={o}
                      type="button"
                      data-active={active}
                      aria-pressed={active}
                      onClick={() => {
                        setScope(o);
                        if (general) navigate('/');
                      }}
                      data-testid={`button-scope-${o}`}
                      className={cn(
                        'h-7.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        active
                          ? 'bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {o === 'pessoal' ? 'Pessoal' : 'Profissional'}
                    </button>
                  );
                })}
                <button
                  type="button"
                  data-active={general}
                  aria-pressed={general}
                  onClick={() => navigate('/geral')}
                  data-testid="button-scope-geral"
                  className={cn(
                    'h-7.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    general
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Geral
                </button>
              </div>

              {/* Active Focus Timer Control */}
              <div
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-2.5"
                data-kind={focus.kind}
              >
                <Timer className={cn('h-3.5 w-3.5 shrink-0', hudToneClass)} />
                <span
                  className={cn(
                    'hidden font-mono text-label font-medium uppercase tracking-overline xl:inline',
                    hudToneClass,
                  )}
                >
                  {hudLabel}
                </span>
                <strong
                  className="font-mono text-xs font-semibold tabular-nums text-foreground"
                  data-testid="text-hud-clock"
                >
                  {focus.overdue ? '+' : ''}
                  {fmtClock(
                    focus.overdue ? -(focus.remaining ?? 0) : focus.display,
                  )}
                </strong>
                <Button
                  type="button"
                  variant={focus.kind === 'focus' ? 'secondary' : 'default'}
                  size="icon"
                  className="h-6 w-6 rounded-md"
                  onClick={() =>
                    general && !focus.execution && !focus.study
                      ? navigate('/geral?create=focus')
                      : void focus.toggle()
                  }
                  disabled={
                    !!focus.active?.otherScope ||
                    (!!focus.active?.studySession &&
                      (!focus.study || focus.studyUncertain))
                  }
                  aria-label={
                    focus.kind === 'focus' ? 'Pausar foco' : 'Iniciar foco'
                  }
                  title={focus.kind === 'focus' ? 'Pausar foco' : 'Iniciar foco'}
                  data-testid="button-hud-toggle"
                >
                  {focus.kind === 'focus' ? (
                    <Pause className="h-3 w-3" />
                  ) : (
                    <Play className="h-3 w-3 fill-current" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 rounded-md text-muted-foreground hover:text-foreground"
                  onClick={() =>
                    focus.active?.studySession
                      ? navigate('/foco?modo=estudo')
                      : void focus.finish()
                  }
                  disabled={!focus.execution && !focus.study}
                  aria-label={
                    focus.study
                      ? 'Abrir encerramento do estudo'
                      : 'Encerrar foco'
                  }
                  title="Encerrar e registrar"
                  data-testid="button-hud-finish"
                >
                  <Square className="h-3 w-3" />
                </Button>
              </div>

              {/* Command Palette Trigger */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 gap-2 border-border bg-card px-2.5 text-xs text-muted-foreground hover:text-foreground"
                onClick={openCommandPalette}
                aria-label="Abrir comandos"
                data-testid="button-open-commands"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Comandos</span>
                <Kbd className="hidden xl:inline-flex">Ctrl K</Kbd>
              </Button>

              {/* Theme Toggle */}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 text-muted-foreground hover:text-foreground"
                onClick={() => setTheme(isDark ? 'light' : 'dark')}
                aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
                title={isDark ? 'Modo claro' : 'Modo escuro'}
                data-testid="button-toggle-theme"
              >
                {isDark ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </Button>

              {/* Notifications */}
              <Button
                variant="ghost"
                size="icon"
                className="relative h-9 w-9 text-muted-foreground hover:text-foreground"
                asChild
              >
                <Link
                  href="/avisos"
                  aria-label="Avisos"
                  data-testid="link-top-notices"
                >
                  <Bell className="h-4 w-4" />
                  {noticeCount > 0 ? (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-chart-3 ring-2 ring-background" />
                  ) : null}
                </Link>
              </Button>

              {/* Account / System Menu */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 rounded-lg"
                    aria-label="Menu da conta e configurações"
                    data-testid="button-account-menu"
                  >
                    <Avatar className="h-7 w-7 rounded-md border border-border">
                      <AvatarFallback className="rounded-md bg-primary/15 font-mono text-label font-semibold text-primary">
                        {ownerInitials || 'IM'}
                      </AvatarFallback>
                    </Avatar>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex flex-col gap-0.5">
                      <span className="truncate text-sm font-semibold text-foreground">
                        {ownerName}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {account?.email ?? 'Sessão local'}
                      </span>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => navigate('/configuracoes')}
                    data-testid="link-top-settings"
                  >
                    <ShieldCheck className="mr-2 h-4 w-4" />
                    Configurações e exportação
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setTheme(isDark ? 'light' : 'dark')}
                  >
                    {isDark ? (
                      <Sun className="mr-2 h-4 w-4" />
                    ) : (
                      <Moon className="mr-2 h-4 w-4" />
                    )}
                    {isDark ? 'Usar modo claro' : 'Usar modo escuro'}
                  </DropdownMenuItem>
                  {account ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => void lockScreen()}
                        data-testid="button-lock-screen"
                      >
                        <Lock className="mr-2 h-4 w-4" />
                        Bloquear tela
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => void logoutAccount()}
                        className="text-destructive focus:text-destructive"
                        data-testid="button-logout-account"
                      >
                        <LogOut className="mr-2 h-4 w-4" />
                        Sair da conta
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <main
            id="main-content"
            ref={mainRef}
            className="cq-content mx-auto w-full max-w-none flex-1 px-5 py-6 focus:outline-none md:px-7 md:py-7"
            key={location}
            tabIndex={-1}
          >
            {children}
          </main>
        </div>

        {/* Command Palette Dialog */}
        <Dialog open={cmdOpen} onOpenChange={setCmdOpen}>
          <DialogContent
            aria-describedby={undefined}
            className="top-[18%] max-w-[540px] translate-y-0 gap-0 overflow-hidden border-border bg-popover p-0 text-popover-foreground shadow-2xl [&>button]:hidden"
            onCloseAutoFocus={(event) => {
              if (commandReturnFocusRef.current?.isConnected) {
                event.preventDefault();
                commandReturnFocusRef.current.focus();
              }
            }}
          >
            <DialogTitle className="sr-only">Comandos e navegação</DialogTitle>
            <div className="flex items-center gap-3 border-b border-border px-4">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                autoFocus
                value={q}
                aria-label="Buscar comandos e destinos"
                role="combobox"
                aria-expanded="true"
                aria-controls="command-options"
                aria-autocomplete="list"
                aria-activedescendant={
                  actions[activeAction]
                    ? `command-option-${activeAction}`
                    : undefined
                }
                onChange={(e) => {
                  setQ(e.target.value);
                  setActiveAction(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && actions.length) {
                    e.preventDefault();
                    setActiveAction((i) => (i + 1) % actions.length);
                  } else if (e.key === 'ArrowUp' && actions.length) {
                    e.preventDefault();
                    setActiveAction(
                      (i) => (i - 1 + actions.length) % actions.length,
                    );
                  } else if (e.key === 'Enter' && actions[activeAction]) {
                    e.preventDefault();
                    actions[activeAction].run();
                  }
                }}
                placeholder="Ir para, criar ou buscar..."
                className="h-12 w-full border-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                data-testid="input-command"
              />
            </div>

            <div className="px-3 pb-1.5 pt-2.5 font-mono text-label font-medium uppercase tracking-kicker text-muted-foreground">
              Ações e destinos
            </div>

            <div
              className="max-h-[50vh] overflow-y-auto px-1.5 pb-2"
              id="command-options"
              role="listbox"
              aria-label="Ações e destinos"
            >
              {actions.map(({ name, icon: Icon, run }, i) => {
                const selected = i === activeAction;
                return (
                  <button
                    id={`command-option-${i}`}
                    key={name}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    tabIndex={-1}
                    data-active={selected}
                    onMouseEnter={() => setActiveAction(i)}
                    onClick={run}
                    data-testid={`button-command-${i}`}
                    className={cn(
                      'flex h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-control transition-colors',
                      selected
                        ? 'bg-accent text-accent-foreground font-medium'
                        : 'text-foreground/85 hover:bg-accent/60',
                    )}
                  >
                    <Icon
                      className={cn(
                        'h-4 w-4 shrink-0',
                        selected ? 'text-primary' : 'text-muted-foreground',
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </button>
                );
              })}
              {actions.length === 0 ? (
                <div
                  className="px-3 py-6 text-center text-xs text-muted-foreground"
                  role="status"
                >
                  Nenhum comando corresponde.
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-between border-t border-border bg-muted/40 px-3.5 py-2 font-mono text-label text-muted-foreground">
              <span>ENTER executa · ESC fecha</span>
              <Badge
                variant="outline"
                className="h-5 gap-1 font-mono text-label uppercase"
              >
                Âmbito {scope}
                <ArrowRight className="h-2.5 w-2.5" />
              </Badge>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </FocusControls.Provider>
  );
}
