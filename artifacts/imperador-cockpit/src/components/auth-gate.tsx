import { useState, type FormEvent } from 'react';
import { useTheme } from 'next-themes';
import {
  AlertTriangle,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  Ticket,
  UserPlus,
} from 'lucide-react';
import { ImperadorMark } from '@workspace/imperador-design-system/components/imperador-logo';
import { Alert, AlertDescription } from '@workspace/imperador-design-system/components/ui/alert';
import { Avatar, AvatarFallback } from '@workspace/imperador-design-system/components/ui/avatar';
import { Badge } from '@workspace/imperador-design-system/components/ui/badge';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from '@workspace/imperador-design-system/components/ui/card';
import { Input } from '@workspace/imperador-design-system/components/ui/input';
import { Label } from '@workspace/imperador-design-system/components/ui/label';
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '@workspace/imperador-design-system/components/ui/tabs';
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
  const { resolvedTheme, setTheme } = useTheme();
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

  const isDark = resolvedTheme !== 'light';

  return (
    <div
      className="relative flex min-h-dvh items-center justify-center bg-background p-6 text-foreground"
      data-testid={isLocked ? 'screen-lock' : 'screen-auth'}
    >
      <div className="absolute right-6 top-6">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 text-muted-foreground hover:text-foreground"
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
          aria-label={isDark ? 'Ativar modo claro' : 'Ativar modo escuro'}
          data-testid="button-auth-theme"
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>

      <Card className="w-full max-w-[440px] border-border bg-card shadow-lg">
        <CardHeader className="space-y-0 pb-5">
          <div className="flex items-center gap-3.5">
            {isLocked ? (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                <Lock className="h-4 w-4" />
              </div>
            ) : (
              <ImperadorMark size={40} />
            )}
            <div className="min-w-0">
              <div className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {isLocked
                  ? 'Sessão bloqueada'
                  : isBootstrap
                    ? 'Primeiro acesso · Administrador'
                    : 'Imperador · Acesso multi-usuário'}
              </div>
              <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-foreground">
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
        </CardHeader>

        <CardContent className="space-y-4">
          {isLocked ? (
            <form onSubmit={(e) => void handleUnlock(e)} className="space-y-4">
              <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/50 p-3">
                <Avatar className="h-10 w-10 rounded-lg border border-primary/25">
                  <AvatarFallback className="rounded-lg bg-primary/15 font-mono text-xs font-semibold text-primary">
                    {status.account!.name.slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-foreground">
                    {status.account!.name}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {status.account!.email}
                  </div>
                </div>
                <Badge variant="secondary" className="shrink-0 font-mono text-[10px] uppercase">
                  {status.account!.role === 'admin' ? 'Admin' : 'Conta'}
                </Badge>
              </div>

              <p className="text-xs leading-relaxed text-muted-foreground">
                Sua sessão continua aberta e protegida no servidor. Informe sua
                senha para retomar o trabalho.
              </p>

              {error ? (
                <Alert variant="destructive" role="alert">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs">{error}</AlertDescription>
                </Alert>
              ) : null}

              <div className="space-y-2">
                <Label
                  htmlFor="unlock-password"
                  className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground"
                >
                  Senha da conta
                </Label>
                <Input
                  id="unlock-password"
                  type="password"
                  autoFocus
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Digite sua senha para desbloquear"
                  className="h-10"
                  data-testid="input-unlock-password"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="submit"
                  className="h-10 flex-1"
                  disabled={busy || !password}
                  data-testid="button-unlock-submit"
                >
                  <KeyRound className="h-4 w-4" />
                  {busy ? 'Verificando...' : 'Desbloquear'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  disabled={busy}
                  onClick={() => void handleLogoutFromLock()}
                  data-testid="button-lock-logout"
                >
                  <LogOut className="h-4 w-4" />
                  Trocar de conta
                </Button>
              </div>
            </form>
          ) : (
            <>
              {!isBootstrap ? (
                <Tabs
                  value={tab}
                  onValueChange={(next) => {
                    setTab(next as 'login' | 'register');
                    setError('');
                  }}
                >
                  <TabsList className="grid w-full grid-cols-2" aria-label="Modo de acesso">
                    <TabsTrigger value="login">Entrar</TabsTrigger>
                    <TabsTrigger value="register">Tenho um convite</TabsTrigger>
                  </TabsList>
                </Tabs>
              ) : null}

              {isBootstrap ? (
                <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                  Esta primeira conta será a{' '}
                  <strong className="font-semibold text-foreground">administradora</strong>{' '}
                  do ambiente, manterá seus dados atuais intactos e poderá gerar
                  códigos de convite para novos usuários com banco e MCP isolados.
                </p>
              ) : null}

              {error ? (
                <Alert variant="destructive" role="alert">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="text-xs">{error}</AlertDescription>
                </Alert>
              ) : null}

              {tab === 'login' && !isBootstrap ? (
                <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
                  <div className="space-y-2">
                    <Label
                      htmlFor="login-email"
                      className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground"
                    >
                      E-mail
                    </Label>
                    <Input
                      id="login-email"
                      type="email"
                      autoFocus
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="voce@exemplo.com"
                      required
                      className="h-10"
                      data-testid="input-login-email"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label
                      htmlFor="login-password"
                      className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground"
                    >
                      Senha
                    </Label>
                    <Input
                      id="login-password"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      className="h-10"
                      data-testid="input-login-password"
                    />
                  </div>
                  <Button
                    type="submit"
                    className="h-10 w-full"
                    disabled={busy || !email.trim() || !password}
                    data-testid="button-login-submit"
                  >
                    <LogIn className="h-4 w-4" />
                    {busy ? 'Entrando...' : 'Entrar'}
                  </Button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleRegister(e)} className="space-y-4">
                  {!isBootstrap ? (
                    <div className="space-y-2">
                      <Label
                        htmlFor="register-invite"
                        className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground"
                      >
                        Código de convite *
                      </Label>
                      <Input
                        id="register-invite"
                        type="text"
                        autoFocus
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                        placeholder="IMP-XXXX-XXXX-XXXX"
                        required
                        className="h-10 font-mono"
                        data-testid="input-register-invite"
                      />
                    </div>
                  ) : null}
                  <div className="space-y-2">
                    <Label
                      htmlFor="register-name"
                      className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground"
                    >
                      Seu nome *
                    </Label>
                    <Input
                      id="register-name"
                      type="text"
                      autoFocus={isBootstrap}
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Como você quer ser chamado"
                      required
                      className="h-10"
                      data-testid="input-register-name"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label
                      htmlFor="register-email"
                      className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground"
                    >
                      E-mail *
                    </Label>
                    <Input
                      id="register-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="voce@exemplo.com"
                      required
                      className="h-10"
                      data-testid="input-register-email"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label
                      htmlFor="register-password"
                      className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground"
                    >
                      Senha * (mínimo 8 caracteres)
                    </Label>
                    <Input
                      id="register-password"
                      type="password"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 8 caracteres"
                      minLength={8}
                      required
                      className="h-10"
                      data-testid="input-register-password"
                    />
                  </div>
                  <Button
                    type="submit"
                    className="h-10 w-full"
                    disabled={
                      busy ||
                      !name.trim() ||
                      !email.trim() ||
                      password.length < 8 ||
                      (!isBootstrap && !inviteCode.trim())
                    }
                    data-testid="button-register-submit"
                  >
                    {isBootstrap ? (
                      <ShieldCheck className="h-4 w-4" />
                    ) : (
                      <UserPlus className="h-4 w-4" />
                    )}
                    {busy
                      ? 'Provisionando banco isolado...'
                      : isBootstrap
                        ? 'Criar conta administradora'
                        : 'Criar conta com convite'}
                  </Button>
                </form>
              )}
            </>
          )}
        </CardContent>

        <CardFooter className="border-t border-border pt-4">
          <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
            <Ticket className="h-3.5 w-3.5 shrink-0" />
            <span>Dados, banco e MCP isolados por conta · Acesso por convite</span>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
