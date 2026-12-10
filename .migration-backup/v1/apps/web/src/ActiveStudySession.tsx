import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import type { Command, StudyOverview, StudySession } from '@imperador/contracts';
import { Button } from '@imperador/interface-engine/controls';
import { useApp } from './state';
import { messageOf, request } from './api';

type SessionAction =
  'heartbeat' | 'pause' | 'resume' | 'recover' | 'confirmRecovery' | 'finish' | 'discard';
interface SessionController {
  active: StudySession | null;
  error: string;
  working: boolean;
  run(action: SessionAction, fields?: { seconds?: number; note?: string }): Promise<boolean>;
  reload(): void;
}
const Context = createContext<SessionController | null>(null);
/** One controller survives route changes. Every pulse uses the same durable command executor. */
export function ActiveStudyProvider({ children }: { children: ReactNode }) {
  const app = useApp(),
    appRef = useRef(app);
  appRef.current = app;
  const [active, setActive] = useState<StudySession | null>(null),
    [error, setError] = useState(''),
    [working, setWorking] = useState(false),
    [generation, setGeneration] = useState(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const inFlight = useRef(false),
    needsRecovery = useRef(false),
    initialized = useRef(false),
    // Automatic recovery waits one pulse after a failure instead of retrying on every render.
    retryAfter = useRef(0);
  const reload = useCallback(() => setGeneration((value) => value + 1), []);
  /** A server snapshot never replaces a newer version of the same session already held. */
  const adopt = useCallback((next: StudySession | null) => {
    const current = activeRef.current;
    if (next && current && next.id === current.id && next.version < current.version) return;
    activeRef.current =
      next && ['active', 'paused', 'recovery_required'].includes(next.status) ? next : null;
    // Paused or already in recovery: the server holds the checkpoint, nothing is left to recover.
    if (activeRef.current?.status !== 'active') needsRecovery.current = false;
    setActive(activeRef.current);
  }, []);
  const canAutoRecover = () => Date.now() >= retryAfter.current;
  const run = useCallback(
    async (
      action: SessionAction,
      fields: { seconds?: number; note?: string } = {},
      // Automatic recovery re-reads first; only the page-hide path skips it to send at once.
      verify = action === 'recover',
    ) => {
      const current = appRef.current;
      let selected = activeRef.current;
      // ARQ-01/03: outro salvamento (tarefa, gasto…) não segura o cronômetro; o próprio save() só
      // espera quando existe pedido sem confirmação sobre esta mesma sessão.
      if (!selected || inFlight.current || current.scope !== 'pessoal') return false;
      inFlight.current = true;
      setWorking(true);
      setError('');
      try {
        if (verify) {
          // Another path (a resent pending operation, another tab or Dot) may have moved it.
          const latest = await request<StudySession>(
            `/api/v1/study/sessions/${selected.id}?scope=pessoal`,
          );
          if (appRef.current.scope === 'pessoal') adopt(latest);
          if (latest.status !== 'active') return false;
          selected = latest;
        }
        const command = {
          type: `studySession.${action}`,
          scope: 'pessoal',
          id: selected.id,
          expectedVersion: selected.version,
          ...fields,
        } as Command;
        const result = await current.save(command, `/estudos/sessoes/${selected.id}`, {
          quiet: action === 'heartbeat',
        });
        if (!result) return false;
        const fresh = await request<StudySession>(
          `/api/v1/study/sessions/${selected.id}?scope=pessoal`,
        );
        if (appRef.current.scope === 'pessoal') adopt(fresh);
        if (action === 'recover') needsRecovery.current = false;
        retryAfter.current = 0;
        return true;
      } catch (reason) {
        setError(messageOf(reason));
        needsRecovery.current = true;
        retryAfter.current = Date.now() + 10000;
        // Re-read before releasing the lock, so no retry is built from the rejected version.
        try {
          const fresh = await request<StudySession>(
            `/api/v1/study/sessions/${selected.id}?scope=pessoal`,
          );
          if (appRef.current.scope === 'pessoal') adopt(fresh);
        } catch {
          // The overview reload below remains the fallback when this read also fails.
        }
        reload();
        return false;
      } finally {
        inFlight.current = false;
        setWorking(false);
      }
    },
    [reload, adopt],
  );
  useEffect(() => {
    if (app.scope !== 'pessoal' || !app.session) {
      setActive(null);
      activeRef.current = null;
      initialized.current = false;
      return;
    }
    const abort = new AbortController();
    void request<StudyOverview>('/api/v1/study/overview?scope=pessoal', { signal: abort.signal })
      .then((result) => {
        if (abort.signal.aborted) return;
        // L1 (A10): ao reabrir, o servidor decide pelo intervalo real; sem recuperação forçada.
        initialized.current = true;
        adopt(result.activeSession);
      })
      .catch((reason) => {
        if (!abort.signal.aborted) setError(messageOf(reason));
      });
    return () => abort.abort();
  }, [app.scope, app.session?.owner.id, app.state?.revision, generation, adopt]);
  useEffect(() => {
    if (app.scope !== 'pessoal') return;
    const tick = () => {
      const current = activeRef.current;
      if (!current || inFlight.current) return;
      if (needsRecovery.current && current.status === 'active') {
        if (canAutoRecover()) void run('recover');
      } else if (current.status === 'active') void run('heartbeat');
    };
    // L1 (A10): ocultar a aba não interrompe a sessão; os pulsos seguem (espaçados pelo navegador)
    // e, ao voltar, um pulso imediato fecha o intervalo pelo relógio do servidor.
    const visibility = () => {
      if (document.visibilityState === 'visible') {
        if (activeRef.current?.status === 'active' && !inFlight.current) void run('heartbeat');
        else reload();
      }
    };
    const timer = window.setInterval(tick, 10000);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [app.scope, run, reload]);
  useEffect(() => {
    if (needsRecovery.current && active?.status === 'active' && canAutoRecover())
      void run('recover');
  }, [active?.id, active?.status, app.busy, app.pending, run]);
  return (
    <Context.Provider value={{ active, error, working, run, reload }}>{children}</Context.Provider>
  );
}
export function useActiveStudy() {
  const context = useContext(Context);
  if (!context) throw Error('Controlador de estudo ausente.');
  return context;
}
export function ActiveStudyBar() {
  const { active, error, working, run } = useActiveStudy(),
    { blocked } = useApp();
  if (!active) return null;
  return (
    <aside className="study-session-bar" aria-label="Sessão de estudo em andamento">
      <div>
        <strong>{active.topic}</strong>
        <p className="field-help">
          {active.status === 'active'
            ? 'Em foco'
            : active.status === 'paused'
              ? 'Pausada'
              : 'Intervalo a conferir'}{' '}
          ·{' '}
          <span className="mono">
            {Math.floor(active.effectiveSeconds / 60)}min {active.effectiveSeconds % 60}s
          </span>{' '}
          confirmados
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
      <div className="actions">
        {active.status !== 'recovery_required' && (
          <Button
            size="compact"
            disabled={working || blocked({ type: 'studySession.pause', scope: 'pessoal', id: active.id } as Command)}
            onClick={() => void run(active.status === 'active' ? 'pause' : 'resume')}
          >
            {active.status === 'active' ? 'Pausar' : 'Retomar'}
          </Button>
        )}
        <Button asChild size="compact">
          <Link to={`/estudos/sessoes/${active.id}`}>
            {active.status === 'recovery_required' ? 'Conferir intervalo' : 'Abrir sessão'}
          </Link>
        </Button>
      </div>
    </aside>
  );
}
