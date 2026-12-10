import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Activity,
  ArrowRight,
  Bell,
  BookOpen,
  CalendarDays,
  ChevronRight,
  Command as CommandIcon,
  Compass,
  Crosshair,
  FolderKanban,
  ListTodo,
  Pause,
  Play,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  Timer,
  Wallet,
} from 'lucide-react';
import type { NoticeList, Scope } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { useFocus } from '@/lib/use-focus';
import { fmtClock } from '@/lib/v1-api';

const navGroups = [
  {
    label: 'Ambientes',
    items: [
      { label: 'Início', path: '/', icon: Compass },
      { label: 'Projetos', path: '/projetos', icon: FolderKanban },
      { label: 'Tarefas', path: '/tarefas', icon: ListTodo },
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
const allNav = navGroups.flatMap((g) => g.items);

export function useFocusControls() {
  const { scope, run } = useV1();
  const f = useFocus();
  const ex = f.execution;
  const toggle = async () => {
    if (f.active?.otherScope) return;
    if (!ex) {
      await run({ type: 'focus.start', scope, activity: 'free', taskId: null, label: 'Bloco de foco', focusMinutes: 25, breakMinutes: 5 }, 'Bloco de foco iniciado.');
    } else if (ex.current === 'focus' || ex.current === 'leisure') {
      await run({ type: 'focus.transition', scope, executionId: ex.id, expectedVersion: ex.version, to: 'interruption', note: '' }, 'Foco pausado.');
    } else {
      await run({ type: 'focus.transition', scope, executionId: ex.id, expectedVersion: ex.version, to: 'focus', note: '' }, 'Foco retomado.');
    }
  };
  const finish = async () => {
    if (!ex) return;
    await run({ type: 'focus.finish', scope, executionId: ex.id, expectedVersion: ex.version }, 'Execução encerrada e registrada.');
  };
  return { ...f, toggle, finish };
}

export function Shell({ children }: { children: ReactNode }) {
  const [location, navigate] = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const previousLocation = useRef(location);
  const { scope, setScope, state, stateQuery } = useV1();
  const focus = useFocusControls();
  const notices = useV1Query<NoticeList>(`/api/v1/notices?scope=${scope}`, { refetchInterval: 60000 });
  const [cmdOpen, setCmdOpen] = useState(false);
  const [q, setQ] = useState('');
  const [activeAction, setActiveAction] = useState(0);
  const commandReturnFocusRef = useRef<HTMLElement | null>(null);

  const openTasks = useMemo(
    () => (state?.tasks ?? []).filter((t) => t.status !== 'completed' && t.status !== 'cancelled' && !t.archivedAt).length,
    [state],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((wasOpen) => {
          if (wasOpen) return false;
          commandReturnFocusRef.current =
            document.activeElement instanceof HTMLElement && document.activeElement !== document.body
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
  }, []);

  useEffect(() => {
    if (previousLocation.current === location) return;
    previousLocation.current = location;
    const frame = window.requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>('[data-testid="text-page-title"], [data-testid="text-greeting"]');
      (heading ?? mainRef.current)?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location]);

  const go = (p: string) => {
    navigate(p);
    setCmdOpen(false);
  };
  const openCommandPalette = () => {
    commandReturnFocusRef.current =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    setQ('');
    setActiveAction(0);
    setCmdOpen(true);
  };
  const actions = [
    { name: 'Criar uma tarefa', icon: Plus, run: () => go('/tarefas?nova=1') },
    { name: 'Criar um projeto', icon: FolderKanban, run: () => go('/projetos?novo=1') },
    { name: 'Novo compromisso no calendário', icon: CalendarDays, run: () => go('/calendario?novo=1') },
    { name: focus.kind === 'focus' ? 'Pausar bloco de foco' : 'Iniciar bloco de foco', icon: Timer, run: () => { void focus.toggle(); setCmdOpen(false); } },
    { name: `Alternar para ${scope === 'pessoal' ? 'Profissional' : 'Pessoal'}`, icon: Compass, run: () => { setScope(scope === 'pessoal' ? 'profissional' : 'pessoal'); setCmdOpen(false); } },
    ...allNav.map((n) => ({ name: `Abrir ${n.label}`, icon: n.icon, run: () => go(n.path) })),
    ...(q.trim().length > 1 ? [{ name: `Buscar "${q.trim()}"`, icon: Search, run: () => go(`/buscar?q=${encodeURIComponent(q.trim())}`) }] : []),
  ].filter((a) => a.name.toLowerCase().includes(q.toLowerCase()) || a.name.startsWith('Buscar'));

  const isActive = (p: string) => (p === '/' ? location === '/' : location.startsWith(p));
  const noticeCount = notices.data?.activeCount ?? 0;
  const hudLabel = focus.active?.otherScope
    ? 'Outro âmbito'
    : focus.kind === 'idle'
      ? 'Pronto'
      : focus.kind === 'focus'
        ? 'Foco'
        : focus.kind === 'interruption'
          ? 'Pausado'
          : 'Pausa';

  return (
    <div className="cockpit">
      <a className="c-skip-link" href="#main-content">Pular para o conteúdo</a>
      <div className="c-shell">
        <aside className="c-rail" aria-label="Navegação principal">
          <Link href="/" className="c-brand" aria-label="Imperador V1.1 — início" data-testid="link-brand">
            <span className="c-mark"><Crosshair size={17} /></span>
            <span className="c-brand-copy">
              <span className="c-brand-name">IMPERADOR <span style={{ color: 'var(--mint)' }}>V1.1</span></span>
              <span className="c-brand-meta">SISTEMA OPERACIONAL</span>
            </span>
          </Link>
          {navGroups.map((group) => (
            <div className="c-navgroup" key={group.label}>
              <div className="c-navtitle">{group.label}</div>
              <nav className="c-nav" aria-label={group.label}>
                {group.items.map(({ label, path, icon: Icon }) => (
                  <Link
                    key={path}
                    href={path}
                    className="c-navbtn"
                    data-active={isActive(path)}
                    title={label}
                    aria-current={isActive(path) ? 'page' : undefined}
                    data-testid={`link-nav-${path.replace('/', '') || 'inicio'}`}
                  >
                    <Icon size={16} strokeWidth={1.8} />
                    <span className="c-navlabel">{label}</span>
                    {path === '/tarefas' && <span className="c-navbadge" aria-label={`${openTasks} tarefas abertas`} data-testid="text-open-task-count">{stateQuery.isLoading ? '··' : openTasks}</span>}
                    {path === '/avisos' && noticeCount > 0 && <span className="c-navbadge" aria-label={`${noticeCount} avisos ativos`}>{noticeCount}</span>}
                  </Link>
                ))}
              </nav>
            </div>
          ))}
          <div className="c-rail-note">
            <div className="c-rail-note-head"><ShieldCheck size={13} style={{ color: 'var(--mint)' }} /> SEU DIA, SOB CONTROLE</div>
            <p>Contextos separados. Atenção no que move o dia.</p>
            <div className="c-rail-version"><span>V1.1.04</span><span>REV {state?.revision ?? '—'}</span></div>
          </div>
        </aside>

        <div className="c-workspace">
          <header className="c-topbar">
            <div className="c-top-left">
              <div className="c-presence" data-testid="status-environment">
                <span className="c-presence-dot" data-state={stateQuery.isError ? 'off' : 'on'} />
                <span>{stateQuery.isError ? 'API INDISPONÍVEL' : 'AMBIENTE LOCAL'}</span>
              </div>
              <div className="c-hud-timer" data-kind={focus.kind}>
                <Timer size={15} />
                <span className="c-hud-label c-hide-md">{hudLabel}</span>
                <strong data-testid="text-hud-clock">{focus.overdue ? '+' : ''}{fmtClock(focus.overdue ? -(focus.remaining ?? 0) : focus.display)}</strong>
                <button
                  className="c-tinybtn"
                  onClick={() => void focus.toggle()}
                  disabled={!!focus.active?.otherScope}
                  aria-label={focus.kind === 'focus' ? 'Pausar foco' : 'Iniciar foco'}
                  title={focus.kind === 'focus' ? 'Pausar foco' : 'Iniciar foco'}
                  data-testid="button-hud-toggle"
                >
                  {focus.kind === 'focus' ? <Pause size={12} /> : <Play size={12} fill="currentColor" />}
                </button>
                <button className="c-iconbtn" onClick={() => void focus.finish()} disabled={!focus.execution} aria-label="Encerrar foco" title="Encerrar e registrar" data-testid="button-hud-finish">
                  <Square size={11} />
                </button>
              </div>
            </div>
            <div className="c-top-right">
              <div className="c-scope" role="group" aria-label="Âmbito">
                {(['pessoal', 'profissional'] as Scope[]).map((o) => (
                  <button key={o} data-active={scope === o} aria-pressed={scope === o} onClick={() => setScope(o)} data-testid={`button-scope-${o}`}>
                    {o === 'pessoal' ? 'Pessoal' : 'Profissional'}
                  </button>
                ))}
              </div>
              <button className="c-command-trigger" onClick={openCommandPalette} aria-label="Abrir comandos" data-testid="button-open-commands">
                <CommandIcon size={13} /><span className="c-cmd-text">Comandos</span><kbd className="c-kbd">Ctrl K</kbd>
              </button>
              <Link href="/avisos" className="c-iconbtn" aria-label="Avisos" data-testid="link-top-notices">
                <Bell size={15} />
                {noticeCount > 0 && <span className="c-dotbadge" />}
              </Link>
              <Link href="/configuracoes" className="c-iconbtn" data-live="true" aria-label="Configurações e exportação" data-testid="link-top-settings">
                <ShieldCheck size={15} />
              </Link>
            </div>
          </header>
          <main id="main-content" ref={mainRef} className="c-main" key={location} tabIndex={-1}>{children}</main>
        </div>
      </div>

      <DialogPrimitive.Root open={cmdOpen} onOpenChange={setCmdOpen}>
        <DialogPrimitive.Portal>
          {cmdOpen && (
            <div className="c-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setCmdOpen(false)}>
              <DialogPrimitive.Content
                className="c-command"
                aria-modal="true"
                aria-describedby={undefined}
                onCloseAutoFocus={(event) => {
                  if (commandReturnFocusRef.current?.isConnected) {
                    event.preventDefault();
                    commandReturnFocusRef.current.focus();
                  }
                }}
              >
                <DialogPrimitive.Title className="sr-only">Comandos e navegação</DialogPrimitive.Title>
            <div className="c-command-input">
              <Search size={15} />
              <input
                autoFocus
                value={q}
                aria-label="Buscar comandos e destinos"
                role="combobox"
                aria-expanded="true"
                aria-controls="command-options"
                aria-autocomplete="list"
                aria-activedescendant={actions[activeAction] ? `command-option-${activeAction}` : undefined}
                onChange={(e) => { setQ(e.target.value); setActiveAction(0); }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && actions.length) {
                    e.preventDefault();
                    setActiveAction((i) => (i + 1) % actions.length);
                  } else if (e.key === 'ArrowUp' && actions.length) {
                    e.preventDefault();
                    setActiveAction((i) => (i - 1 + actions.length) % actions.length);
                  } else if (e.key === 'Enter' && actions[activeAction]) {
                    e.preventDefault();
                    actions[activeAction].run();
                  }
                }}
                placeholder="Ir para, criar ou buscar..."
                data-testid="input-command"
              />
            </div>
            <div className="c-command-label">AÇÕES E DESTINOS</div>
            <div className="c-command-list" id="command-options" role="listbox" aria-label="Ações e destinos">
              {actions.map(({ name, icon: Icon, run }, i) => (
                <button id={`command-option-${i}`} key={name} className="c-command-option" role="option" aria-selected={i === activeAction} tabIndex={-1} data-active={i === activeAction} onMouseEnter={() => setActiveAction(i)} onClick={run} data-testid={`button-command-${i}`}>
                  <Icon size={14} />
                  {name}
                  <ChevronRight size={13} className="c-end" />
                </button>
              ))}
              {actions.length === 0 && <div className="c-command-option" role="status">Nenhum comando corresponde.</div>}
            </div>
            <div className="c-command-footer"><span>ENTER executa · ESC fecha</span><span className="flex items-center gap-1">ÂMBITO {scope.toUpperCase()} <ArrowRight size={10} /></span></div>
              </DialogPrimitive.Content>
            </div>
          )}
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  );
}
