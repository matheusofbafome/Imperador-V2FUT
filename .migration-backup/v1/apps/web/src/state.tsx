import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  Command,
  CommandRequest,
  CommandResult,
  LocalSession,
  Scope,
  WorkspaceState,
} from '@imperador/contracts';
import { messageOf, request, RequestError } from './api';
import { isRecordDestination, type RecoveredCommand } from './command-navigation';
import {
  blockingOperation,
  readQueue,
  savePhaseForFailure,
  writeQueue,
  type BlockableCommand,
  type PendingOperation,
  type SavePhase,
} from './pending-queue';

type Pending = PendingOperation;
function readPending(): Pending[] {
  return readQueue(sessionStorage);
}
function persistPending(value: Pending[]) {
  writeQueue(sessionStorage, value);
}
function initialScope(): Scope {
  const pendingScope = readPending()[0]?.request.command.scope;
  if (pendingScope === 'pessoal' || pendingScope === 'profissional') return pendingScope;
  try {
    return localStorage.getItem('imperador.v1.scope') === 'profissional'
      ? 'profissional'
      : 'pessoal';
  } catch {
    return 'pessoal';
  }
}

interface AppState {
  scope: Scope;
  setScope(scope: Scope): void;
  session: LocalSession | null;
  state: WorkspaceState | null;
  loading: boolean;
  loadError: string;
  busy: boolean;
  pending: Pending | null;
  recoveryMessage: string;
  notice: string;
  recovered: RecoveredCommand | null;
  clearRecovered(): void;
  refresh(): Promise<void>;
  retryLoad(): void;
  save(
    command: Command,
    returnTo?: string,
    options?: { quiet?: boolean },
  ): Promise<CommandResult | null>;
  recover(retry?: boolean, operationId?: string): Promise<void>;
  /** Pedidos aguardando conferência (o primeiro também aparece em `pending`). */
  pendingCount: number;
  /** Há pedido em voo ou sem confirmação sobre a mesma entidade deste comando? */
  blocked(command: BlockableCommand): boolean;
  /** Estado visível do salvamento (ARQ-01): Salvando / Salvo / Aguardando conexão / Conflito / Necessita revisão. */
  savePhase: SavePhase;
  setGuideRunId(id: string | null): void;
}
const Context = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [scope, setScope] = useState<Scope>(initialScope);
  useEffect(() => {
    try {
      localStorage.setItem('imperador.v1.scope', scope);
    } catch {
      /* Context preference is optional. */
    }
  }, [scope]);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const [session, setSession] = useState<LocalSession | null>(null);
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  // ARQ-01: vários pedidos podem estar em voo; só os que tocam a mesma entidade esperam um ao outro.
  const inflight = useRef(new Map<string, { quiet: boolean; request: CommandRequest }>());
  const busyRef = useRef(false);
  const [queue, setQueue] = useState<Pending[]>(readPending);
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const pending = queue[0] ?? null;
  const syncBusy = () => {
    const visible = [...inflight.current.values()].some((item) => !item.quiet);
    busyRef.current = visible;
    setBusy(visible);
  };
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [savePhase, setSavePhase] = useState<SavePhase>('idle');
  const [recovered, setRecovered] = useState<RecoveredCommand | null>(null);
  const sequence = useRef(0);
  const guideRunId = useRef<string | null>(null);
  const setGuideRunId = useCallback((id: string | null) => {
    guideRunId.current = id;
  }, []);

  const refresh = useCallback(async () => {
    const expectedScope = scopeRef.current;
    const token = ++sequence.current;
    const next = await request<WorkspaceState>(`/api/state?scope=${expectedScope}`);
    if (token === sequence.current && scopeRef.current === expectedScope) {
      setState((previous) => (previous && previous.revision > next.revision ? previous : next));
      setLoadError('');
    }
  }, []);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const current = await request<LocalSession>('/api/session');
      setSession(current);
      const outstanding = queueRef.current.find((item) => item.ownerId !== current.owner.id);
      if (outstanding) {
        setRecoveryMessage(
          'Este pedido pertence a outro banco local. Reabra o banco original para conferir o salvamento.',
        );
      }
      await refresh();
    } catch (error) {
      setLoadError(messageOf(error));
    } finally {
      setLoading(false);
    }
  }, [refresh]);
  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);
  useEffect(() => {
    if (!session) return;
    setState(null);
    setLoading(true);
    setNotice('');
    void refresh()
      .catch((error) => setLoadError(messageOf(error)))
      .finally(() => setLoading(false));
  }, [scope, session?.owner.id, refresh]);
  useEffect(() => {
    function onFocus() {
      if (session && !busyRef.current) void refresh().catch(() => undefined);
    }
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => {
      if (!document.hidden) onFocus();
    }, 60_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, [session, refresh]);

  function remember(value: Pending) {
    const next = [...queueRef.current.filter((item) => item.request.operationId !== value.request.operationId), value];
    queueRef.current = next;
    setQueue(next);
    persistPending(next);
  }
  function forget(operationId: string) {
    const next = queueRef.current.filter((item) => item.request.operationId !== operationId);
    queueRef.current = next;
    setQueue(next);
    persistPending(next);
    if (!next.length) setRecoveryMessage('');
  }
  async function accept(result: CommandResult, quiet = false) {
    forget(result.receipt.operationId);
    if (quiet) return result;
    setNotice('Salvamento confirmado.');
    setSavePhase('saved');
    try {
      await refresh();
    } catch {
      setNotice('Salvo. Não foi possível atualizar a tela; recarregue os dados para continuar.');
      setLoadError('Os dados exibidos podem estar desatualizados.');
    }
    return result;
  }
  async function send(value: Pending): Promise<CommandResult | null> {
    if (!session || value.ownerId !== session.owner.id)
      throw new Error('Sessão local indisponível.');
    const operationId = value.request.operationId;
    try {
      const result = await request<CommandResult>('/api/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
        body: JSON.stringify(value.request),
      });
      return await accept(result, value.quiet);
    } catch (error) {
      if (
        error instanceof RequestError &&
        error.status < 500 &&
        ![401, 403, 408].includes(error.status)
      ) {
        forget(operationId);
        if (!value.quiet) setSavePhase(savePhaseForFailure(error.status, error.code));
        if ([404, 409].includes(error.status)) await refresh().catch(() => undefined);
        throw error;
      }
      // Pulsos silenciosos são descartáveis: a próxima batida refaz o sinal, sem pedir conferência.
      if (value.quiet) {
        forget(operationId);
        return null;
      }
      setRecoveryMessage(
        'O servidor ainda não confirmou este salvamento. Consulte a confirmação ou reenvie o mesmo pedido, sem duplicá-lo.',
      );
      setSavePhase('awaiting');
      return null;
    }
  }
  async function save(command: Command, returnTo?: string, options?: { quiet?: boolean }) {
    if (!session) return null;
    // Só espera quando outro pedido (em voo ou sem confirmação) depende da mesma entidade.
    const inFlight = [...inflight.current.values()].map((item) => ({ request: item.request }));
    if (blockingOperation([...queueRef.current, ...inFlight], command)) {
      if (!options?.quiet)
        setRecoveryMessage(
          'Este registro ainda tem um salvamento sem confirmação. Confira ou reenvie esse pedido antes de alterá-lo de novo.',
        );
      return null;
    }
    if (!options?.quiet) {
      setNotice('');
      setSavePhase('saving');
    }
    const value: Pending = {
      ownerId: session.owner.id,
      ...(options?.quiet ? { quiet: true } : {}),
      ...(isRecordDestination(returnTo) ? { returnTo } : {}),
      request: {
        operationId: crypto.randomUUID(),
        command,
        ...(guideRunId.current ? { guideRunId: guideRunId.current } : {}),
      },
    };
    inflight.current.set(value.request.operationId, {
      quiet: Boolean(options?.quiet),
      request: value.request,
    });
    syncBusy();
    remember(value);
    try {
      return await send(value);
    } finally {
      inflight.current.delete(value.request.operationId);
      syncBusy();
    }
  }
  async function recover(retry = false, operationId?: string) {
    const value =
      queueRef.current.find((item) => item.request.operationId === operationId) ??
      queueRef.current[0];
    if (!value || !session || inflight.current.has(value.request.operationId)) return;
    inflight.current.set(value.request.operationId, { quiet: false, request: value.request });
    syncBusy();
    let resending = false;
    try {
      const renewed = await request<LocalSession>('/api/session');
      setSession(renewed);
      if (renewed.owner.id !== value.ownerId) {
        setRecoveryMessage(
          'O banco aberto pertence a outro proprietário. Reabra o banco original para conferir este pedido.',
        );
        return;
      }
      let existing: CommandResult | null = null;
      try {
        existing = await request<CommandResult>(
          `/api/receipts/${value.request.operationId}?scope=${value.request.command.scope}`,
        );
      } catch (error) {
        if (!(error instanceof RequestError && error.status === 404)) throw error;
      }
      if (existing) {
        await accept(existing);
        setRecovered({ ...existing, returnTo: value.returnTo });
        return;
      }
      if (!retry) {
        setRecoveryMessage(
          'Confirmação ainda não encontrada. Você pode reenviar o mesmo pedido com segurança; ele conserva sua identificação.',
        );
        return;
      }
      resending = true;
      const result = await request<CommandResult>('/api/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': renewed.csrfToken },
        body: JSON.stringify(value.request),
      });
      await accept(result);
      setRecovered({ ...result, returnTo: value.returnTo });
    } catch (error) {
      if (
        resending &&
        error instanceof RequestError &&
        ([400, 404, 413, 415, 422].includes(error.status) ||
          ['VERSION_CONFLICT', 'TASK_COMPLETED', 'DEPENDENCY_CONFLICT', 'INVALID_STATE'].includes(
            error.code,
          ))
      ) {
        forget(value.request.operationId);
        setSavePhase(savePhaseForFailure(error.status, error.code));
        await refresh().catch(() => undefined);
        setLoadError(
          `O pedido não foi salvo. ${error.message} Seu rascunho foi preservado para revisão.`,
        );
        return;
      }
      setSavePhase('awaiting');
      setRecoveryMessage(
        error instanceof RequestError && error.status === 404
          ? 'Confirmação ainda não encontrada. Você pode reenviar o mesmo pedido com segurança; ele conserva sua identificação.'
          : messageOf(error),
      );
    } finally {
      inflight.current.delete(value.request.operationId);
      syncBusy();
    }
  }
  return (
    <Context.Provider
      value={{
        scope,
        setScope,
        session,
        state,
        loading,
        loadError,
        busy,
        pending,
        pendingCount: queue.length,
        blocked: (command: BlockableCommand) =>
          Boolean(
            blockingOperation(
              [...queueRef.current, ...[...inflight.current.values()].map((item) => ({ request: item.request }))],
              command,
            ),
          ),
        recoveryMessage,
        notice,
        savePhase,
        recovered,
        clearRecovered: () => setRecovered(null),
        refresh,
        retryLoad: () => {
          void bootstrap();
        },
        save,
        recover,
        setGuideRunId,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useApp() {
  const context = useContext(Context);
  if (!context) throw new Error('AppProvider ausente.');
  return context;
}
