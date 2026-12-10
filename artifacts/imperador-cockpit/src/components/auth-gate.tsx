import { useState, type FormEvent } from 'react';
import {
  Crosshair,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
  Ticket,
  UserPlus,
} from 'lucide-react';
import { messageOf } from '@/lib/v1-api';

const resolveApi = (path: string) =>
  `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;

export interface AccountInfo {
  id: string;
  slug: string;
  name: string;
  email: string;
  role: 'admin' | 'member';
  tenantId: string;
  mcpPath: string;
  createdAt: string;
}

export interface AccountStatus {
  multiUserEnabled: boolean;
  hasUsers: boolean;
  registrationMode: 'invite';
  authenticated: boolean;
  locked: boolean;
  account: AccountInfo | null;
  csrfToken: string | null;
}

async function accountPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(resolveApi(path), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(data.message ?? data.error ?? 'Falha na autenticação.');
  }
  return data as T;
}

export function AuthGate({
  status,
  onSuccess,
}: {
  status: AccountStatus;
  onSuccess: () => Promise<void> | void;
}) {
  const [tab, setTab] = useState<'login' | 'register'>(
    status.hasUsers ? 'login' : 'register',
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const isLocked = status.authenticated && status.locked && status.account;
  const isBootstrap = !status.hasUsers;

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setError('');
    setBusy(true);
    try {
      await accountPost('/api/accounts/unlock', { password });
      setPassword('');
      await onSuccess();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLogoutFromLock = async () => {
    setError('');
    setBusy(true);
    try {
      await accountPost('/api/accounts/logout', {});
      setPassword('');
      await onSuccess();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await accountPost('/api/accounts/login', { email, password });
      setPassword('');
      await onSuccess();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await accountPost('/api/accounts/register', {
        name,
        email,
        password,
        ...(isBootstrap ? {} : { inviteCode }),
      });
      setPassword('');
      await onSuccess();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cockpit c-auth-screen" data-testid={isLocked ? 'screen-lock' : 'screen-auth'}>
      <div className="c-auth-card">
        <div className="c-auth-head">
          <span className="c-mark">
            {isLocked ? <Lock size={17} /> : <Crosshair size={17} />}
          </span>
          <div>
            <div className="c-kicker">
              {isLocked
                ? 'SESSÃO BLOQUEADA'
                : isBootstrap
                  ? 'PRIMEIRO ACESSO · ADMINISTRADOR'
                  : 'IMPERADOR · ACESSO MULTI-USUÁRIO'}
            </div>
            <h1>
              {isLocked
                ? 'Cockpit bloqueado'
                : isBootstrap
                  ? 'Crie sua conta principal'
                  : tab === 'login'
                    ? 'Entrar no Imperador'
                    : 'Cadastrar com convite'}
            </h1>
          </div>
        </div>

        {isLocked ? (
          <form onSubmit={(e) => void handleUnlock(e)} className="c-form-stack">
            <div className="c-auth-identity">
              <div className="c-auth-avatar">
                {status.account!.name.slice(0, 2).toUpperCase()}
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="c-item-title">{status.account!.name}</div>
                <div className="c-item-sub">{status.account!.email}</div>
              </div>
              <span className="c-tag" data-tone="mint" style={{ marginLeft: 'auto' }}>
                {status.account!.role === 'admin' ? 'Admin' : 'Conta'}
              </span>
            </div>
            <p className="c-note" style={{ marginBottom: 0 }}>
              Sua sessão continua aberta e protegida no servidor. Informe sua senha para retomar o trabalho.
            </p>
            {error && (
              <div className="c-error" role="alert">
                {error}
              </div>
            )}
            <label className="c-field">
              <span>Senha da conta</span>
              <input
                type="password"
                className="c-input"
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Digite sua senha para desbloquear"
                data-testid="input-unlock-password"
              />
            </label>
            <div className="c-auth-actions">
              <button
                type="submit"
                className="c-primary"
                disabled={busy || !password}
                data-testid="button-unlock-submit"
              >
                <KeyRound size={14} /> {busy ? 'Verificando...' : 'Desbloquear'}
              </button>
              <button
                type="button"
                className="c-secondary"
                disabled={busy}
                onClick={() => void handleLogoutFromLock()}
                data-testid="button-lock-logout"
              >
                <LogOut size={13} /> Trocar de conta
              </button>
            </div>
          </form>
        ) : (
          <>
            {!isBootstrap && (
              <div className="c-tabs" role="tablist" aria-label="Modo de acesso">
                <button
                  type="button"
                  data-active={tab === 'login'}
                  onClick={() => {
                    setTab('login');
                    setError('');
                  }}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  data-active={tab === 'register'}
                  onClick={() => {
                    setTab('register');
                    setError('');
                  }}
                >
                  Tenho um convite
                </button>
              </div>
            )}

            {isBootstrap && (
              <p className="c-note">
                Esta primeira conta será a <strong>administradora</strong> do ambiente, manterá seus dados atuais intactos e poderá gerar códigos de convite para novos usuários com banco e MCP isolados.
              </p>
            )}

            {error && (
              <div className="c-error" role="alert" style={{ marginBottom: 12 }}>
                {error}
              </div>
            )}

            {tab === 'login' && !isBootstrap ? (
              <form onSubmit={(e) => void handleLogin(e)} className="c-form-stack">
                <label className="c-field">
                  <span>E-mail</span>
                  <input
                    type="email"
                    className="c-input"
                    autoFocus
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    required
                    data-testid="input-login-email"
                  />
                </label>
                <label className="c-field">
                  <span>Senha</span>
                  <input
                    type="password"
                    className="c-input"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    data-testid="input-login-password"
                  />
                </label>
                <div className="c-auth-actions">
                  <button
                    type="submit"
                    className="c-primary"
                    disabled={busy || !email.trim() || !password}
                    data-testid="button-login-submit"
                  >
                    <LogIn size={14} /> {busy ? 'Entrando...' : 'Entrar'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={(e) => void handleRegister(e)} className="c-form-stack">
                {!isBootstrap && (
                  <label className="c-field">
                    <span>Código de convite *</span>
                    <input
                      type="text"
                      className="c-input"
                      autoFocus
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                      placeholder="IMP-XXXX-XXXX-XXXX"
                      required
                      data-testid="input-register-invite"
                    />
                  </label>
                )}
                <label className="c-field">
                  <span>Seu nome *</span>
                  <input
                    type="text"
                    className="c-input"
                    autoFocus={isBootstrap}
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Como você quer ser chamado"
                    required
                    data-testid="input-register-name"
                  />
                </label>
                <label className="c-field">
                  <span>E-mail *</span>
                  <input
                    type="email"
                    className="c-input"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    required
                    data-testid="input-register-email"
                  />
                </label>
                <label className="c-field">
                  <span>Senha * (mínimo 8 caracteres)</span>
                  <input
                    type="password"
                    className="c-input"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 8 caracteres"
                    minLength={8}
                    required
                    data-testid="input-register-password"
                  />
                </label>
                <div className="c-auth-actions">
                  <button
                    type="submit"
                    className="c-primary"
                    disabled={
                      busy ||
                      !name.trim() ||
                      !email.trim() ||
                      password.length < 8 ||
                      (!isBootstrap && !inviteCode.trim())
                    }
                    data-testid="button-register-submit"
                  >
                    {isBootstrap ? <ShieldCheck size={14} /> : <UserPlus size={14} />}{' '}
                    {busy
                      ? 'Provisionando banco isolado...'
                      : isBootstrap
                        ? 'Criar conta administradora'
                        : 'Criar conta com convite'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}

        <div className="c-auth-foot">
          <Ticket size={12} />
          <span>Dados, banco e MCP isolados por conta · Acesso por convite</span>
        </div>
      </div>
    </div>
  );
}
