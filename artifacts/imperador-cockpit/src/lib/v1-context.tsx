import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { toast as sonnerToast } from 'sonner';
import { ImperadorMark } from '@workspace/imperador-design-system/components/imperador-logo';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import { Skeleton } from '@workspace/imperador-design-system/components/ui/skeleton';
import type { Command, CommandResult, LocalSession, Scope, WorkspaceState } from '@imperador/contracts';
import { AuthGate, type AccountInfo, type AccountStatus } from '@/components/auth-gate';
import { getSession, messageOf, postCommand, postJson, request } from './v1-api';

const resolveApi = (path: string) =>
  `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;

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

  if (accountQuery.isLoading || (!needsAuthGate && sessionQuery.isLoading))
    return (
      <div
        className="min-h-dvh flex flex-col items-center justify-center bg-background text-foreground p-6"
        data-testid="status-booting"
      >
        <div className="flex flex-col items-center gap-4">
          <ImperadorMark size={40} />
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
            Abrindo sessão
          </p>
          <Skeleton className="h-1.5 w-44 rounded-full" />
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
      <div className="min-h-dvh flex items-center justify-center bg-background text-foreground p-6">
        <div
          role="alert"
          className="w-full max-w-md rounded-xl border border-destructive/40 bg-card p-6 shadow-sm"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-destructive/15 text-destructive">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-sm font-semibold text-foreground">
                Não foi possível iniciar a sessão
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {messageOf(accountQuery.error ?? sessionQuery.error)}
              </p>
              <div className="mt-4">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void accountQuery.refetch();
                    void sessionQuery.refetch();
                  }}
                  data-testid="button-retry-session"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Tentar de novo
                </Button>
              </div>
            </div>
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
  const [pendingCount, setPendingCount] = useState(0);
  const pending = pendingCount > 0;

  const setScope = useCallback((s: Scope) => {
    setScopeRaw(s);
    localStorage.setItem('imperador.scope', s);
  }, []);

  const stateQuery = useQuery<WorkspaceState>({
    queryKey: ['v1', `/api/state?scope=${scope}`],
    queryFn: () => request<WorkspaceState>(`/api/state?scope=${scope}`),
  });

  const toast = useCallback((text: string, tone: 'ok' | 'error' = 'ok', meta?: string) => {
    const options = meta ? { description: meta } : undefined;
    if (tone === 'error') sonnerToast.error(text, options);
    else sonnerToast.success(text, options);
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
      setPendingCount((count) => count + 1);
      try {
        const result = await postCommand(session.csrfToken, command);
        await qc.invalidateQueries({ queryKey: ['v1'] });
        toast(receipt ?? 'Comando confirmado.', 'ok', `REV ${result.receipt.revision} · ${result.receipt.commandType}`);
        return result;
      } catch (e) {
        if ((e as { status?: number })?.status === 423 || (e as { status?: number })?.status === 401) {
          void qc.invalidateQueries({ queryKey: ['account-status'] });
        }
        if ((e as { code?: string })?.code === 'VERSION_CONFLICT') {
          await qc.invalidateQueries({ queryKey: ['v1'] });
        }
        options?.onError?.(e);
        toast(messageOf(e), 'error');
        return null;
      } finally {
        setPendingCount((count) => Math.max(0, count - 1));
      }
    },
    [qc, session.csrfToken, toast],
  );

  const post = useCallback(
    async <T,>(url: string, body?: unknown, receipt?: string, options?: RunOptions) => {
      setPendingCount((count) => count + 1);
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
        setPendingCount((count) => Math.max(0, count - 1));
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
    </V1.Provider>
  );
}
