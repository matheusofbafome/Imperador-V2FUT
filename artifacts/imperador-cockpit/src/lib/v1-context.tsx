import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Crosshair, RotateCw, X } from 'lucide-react';
import type { Command, CommandResult, LocalSession, Scope, WorkspaceState } from '@imperador/contracts';
import { AuthGate, type AccountInfo, type AccountStatus } from '@/components/auth-gate';
import { getSession, messageOf, postCommand, postJson, request } from './v1-api';

const resolveApi = (path: string) =>
  `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;

type Toast = { id: number; text: string; tone: 'ok' | 'error'; meta?: string };
type RunOptions = { onError?: (error: unknown) => void };

interface Ctx {
  session: LocalSession;
  account: AccountInfo | null;
  lockScreen: () => Promise<void>;
  logoutAccount: () => Promise<void>;
  scope: Scope;
  setScope: (s: Scope) => void;
  stateQuery: UseQueryResult<WorkspaceState>;
  state: WorkspaceState | undefined;
  run: (command: Command, receipt?: string, options?: RunOptions) => Promise<CommandResult | null>;
  post: <T>(url: string, body?: unknown, receipt?: string, options?: RunOptions) => Promise<T | null>;
  toast: (text: string, tone?: 'ok' | 'error', meta?: string) => void;
  pending: boolean;
}

const V1 = createContext<Ctx | null>(null);

export function useV1() {
  const c = useContext(V1);
  if (!c) throw new Error('useV1 fora do provedor');
  return c;
}

/** Leitura genérica da API V1; a chave inclui o caminho completo (âmbito incluso). */
export function useV1Query<T>(path: string | null, opts?: { refetchInterval?: number }) {
  return useQuery<T>({
    queryKey: ['v1', path],
    queryFn: () => request<T>(path!),
    enabled: !!path,
    refetchInterval: opts?.refetchInterval,
  });
}

async function fetchAccountStatus(): Promise<AccountStatus | null> {
  const res = await fetch(resolveApi('/api/accounts/status'), {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Não foi possível verificar o estado da conta.');
  return (await res.json()) as AccountStatus;
}

export function V1Provider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const accountQuery = useQuery({
    queryKey: ['account-status'],
    queryFn: fetchAccountStatus,
    retry: 1,
    staleTime: 15_000,
  });
  const accountStatus = accountQuery.data;
  const needsAuthGate = Boolean(
    accountStatus?.multiUserEnabled && (!accountStatus.authenticated || accountStatus.locked),
  );
  const sessionQuery = useQuery({
    queryKey: ['session', accountStatus?.account?.id ?? 'local'],
    queryFn: getSession,
    enabled: !accountQuery.isLoading && !needsAuthGate,
    retry: 1,
    staleTime: Infinity,
  });

  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  if (accountQuery.isLoading || (!needsAuthGate && sessionQuery.isLoading))
    return (
      <div className="cockpit c-boot" data-testid="status-booting">
        <div>
          <span className="c-mark" style={{ margin: '0 auto 14px' }}><Crosshair size={17} /></span>
          <div className="c-mono" style={{ color: 'var(--quiet)', fontSize: 10, letterSpacing: '.16em' }}>ABRINDO SESSÃO</div>
          <div className="c-skel" style={{ width: 180, height: 4, margin: '14px auto 0' }} />
        </div>
      </div>
    );

  if (needsAuthGate && accountStatus) {
    return (
      <AuthGate
        status={accountStatus}
        onSuccess={async () => {
          await qc.invalidateQueries({ queryKey: ['account-status'] });
          await qc.invalidateQueries({ queryKey: ['session'] });
          await qc.invalidateQueries({ queryKey: ['v1'] });
        }}
      />
    );
  }

  if (accountQuery.isError || sessionQuery.isError || !sessionQuery.data)
    return (
      <div className="cockpit c-boot">
        <div style={{ maxWidth: 420 }}>
          <div className="c-error" role="alert">
            <AlertTriangle size={18} aria-hidden="true" />
            <span style={{ flex: 1, textAlign: 'left' }}>
              {messageOf(accountQuery.error ?? sessionQuery.error)}
            </span>
            <button
              className="c-secondary"
              onClick={() => {
                void accountQuery.refetch();
                void sessionQuery.refetch();
              }}
              data-testid="button-retry-session"
            >
              <RotateCw size={13} /> Tentar de novo
            </button>
          </div>
        </div>
      </div>
    );

  return (
    <Inner
      session={sessionQuery.data}
      account={accountStatus?.account ?? null}
      csrfForAccount={accountStatus?.csrfToken ?? sessionQuery.data.csrfToken}
    >
      {children}
    </Inner>
  );
}

function Inner({
  session,
  account,
  csrfForAccount,
  children,
}: {
  session: LocalSession;
  account: AccountInfo | null;
  csrfForAccount: string;
  children: ReactNode;
}) {
  const qc = useQueryClient();
  const [scope, setScopeRaw] = useState<Scope>(() =>
    localStorage.getItem('imperador.scope') === 'pessoal' ? 'pessoal' : 'profissional',
  );
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState(false);
  const seq = useRef(0);

  const setScope = useCallback((s: Scope) => {
    setScopeRaw(s);
    localStorage.setItem('imperador.scope', s);
  }, []);

  const stateQuery = useQuery<WorkspaceState>({
    queryKey: ['v1', `/api/state?scope=${scope}`],
    queryFn: () => request<WorkspaceState>(`/api/state?scope=${scope}`),
  });

  const toast = useCallback((text: string, tone: 'ok' | 'error' = 'ok', meta?: string) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-2), { id, text, tone, meta }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);

  const lockScreen = useCallback(async () => {
    if (!account) return;
    try {
      const res = await fetch(resolveApi('/api/accounts/lock'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfForAccount,
        },
        body: '{}',
      });
      if (!res.ok) throw new Error('Não foi possível bloquear a tela.');
      await qc.invalidateQueries({ queryKey: ['account-status'] });
    } catch (e) {
      toast(messageOf(e), 'error');
    }
  }, [account, csrfForAccount, qc, toast]);

  const logoutAccount = useCallback(async () => {
    try {
      await fetch(resolveApi('/api/accounts/logout'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      qc.clear();
      await qc.invalidateQueries({ queryKey: ['account-status'] });
    } catch (e) {
      toast(messageOf(e), 'error');
    }
  }, [qc, toast]);

  const run = useCallback(
    async (command: Command, receipt?: string, options?: RunOptions) => {
      setPending(true);
      try {
        const result = await postCommand(session.csrfToken, command);
        await qc.invalidateQueries({ queryKey: ['v1'] });
        toast(receipt ?? 'Comando confirmado.', 'ok', `REV ${result.receipt.revision} · ${result.receipt.commandType}`);
        return result;
      } catch (e) {
        if ((e as { status?: number })?.status === 423 || (e as { status?: number })?.status === 401) {
          void qc.invalidateQueries({ queryKey: ['account-status'] });
        }
        options?.onError?.(e);
        toast(messageOf(e), 'error');
        return null;
      } finally {
        setPending(false);
      }
    },
    [qc, session.csrfToken, toast],
  );

  const post = useCallback(
    async <T,>(url: string, body?: unknown, receipt?: string, options?: RunOptions) => {
      setPending(true);
      try {
        const r = await postJson<T>(session.csrfToken, url, body);
        await qc.invalidateQueries({ queryKey: ['v1'] });
        if (receipt) toast(receipt);
        return r;
      } catch (e) {
        if ((e as { status?: number })?.status === 423 || (e as { status?: number })?.status === 401) {
          void qc.invalidateQueries({ queryKey: ['account-status'] });
        }
        options?.onError?.(e);
        toast(messageOf(e), 'error');
        return null;
      } finally {
        setPending(false);
      }
    },
    [qc, session.csrfToken, toast],
  );

  const value = useMemo<Ctx>(
    () => ({
      session,
      account,
      lockScreen,
      logoutAccount,
      scope,
      setScope,
      stateQuery,
      state: stateQuery.data,
      run,
      post,
      toast,
      pending,
    }),
    [session, account, lockScreen, logoutAccount, scope, setScope, stateQuery, run, post, toast, pending],
  );

  return (
    <V1.Provider value={value}>
      {children}
      <div className="c-toasts">
        {toasts.map((t) => (
          <div key={t.id} className="c-toast" role={t.tone === 'error' ? 'alert' : 'status'} aria-atomic="true" data-tone={t.tone} data-testid={`toast-${t.tone}`}>
            {t.tone === 'ok' ? <CheckCircle2 size={15} aria-hidden="true" /> : <AlertTriangle size={15} aria-hidden="true" />}
            <span>
              {t.text}
              {t.meta && <small>{t.meta}</small>}
            </span>
            <button onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label={`Fechar aviso: ${t.text}`}>
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </V1.Provider>
  );
}
