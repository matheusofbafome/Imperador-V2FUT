// Item 6 — Portão de sessão, entrada hospedada e cadastro do segundo fator (TOTP).
// Modo local (padrão): o portão só confirma /api/session e entrega o aplicativo, sem nenhuma tela extra.
// Modo hospedado: sem sessão → tela de entrada; com MFA obrigatório e ainda não cadastrado → cadastro do TOTP.
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { LocalSession } from '@imperador/contracts';
import { Button, Disclosure, TextField } from '@imperador/interface-engine/controls';
import { EngineProvider, SectionHeader, Skeleton, Surface } from '@imperador/interface-engine/primitives';
import { messageOf, request, RequestError } from '../api';
import {
  authPost,
  groupSecret,
  LOGIN_REQUIRED_EVENT,
  readSecurity,
  totpCode,
  type LoginResult,
  type MfaSetup as MfaSetupData,
} from './auth-api';
import { TotpQr } from './TotpQr';
import './auth.css';

type Phase =
  | { kind: 'checking' }
  | { kind: 'ready' }
  | { kind: 'login' }
  | { kind: 'mfa'; csrfToken: string };

/** Envolve o aplicativo. Em qualquer erro que não seja de autenticação, entrega o aplicativo, que já sabe exibir falhas de carga. */
export function SessionGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
  const check = useCallback(async () => {
    try {
      const session = await request<LocalSession>('/api/session');
      if (session.mode !== 'hosted') return setPhase({ kind: 'ready' });
      const security = await readSecurity();
      setPhase(
        security.mfaRequired && !security.mfaEnabled
          ? { kind: 'mfa', csrfToken: session.csrfToken }
          : { kind: 'ready' },
      );
    } catch (error) {
      if (error instanceof RequestError && error.status === 401) return setPhase({ kind: 'login' });
      setPhase({ kind: 'ready' });
    }
  }, []);
  useEffect(() => {
    void check();
  }, [check]);
  useEffect(() => {
    const expired = () => setPhase({ kind: 'login' });
    window.addEventListener(LOGIN_REQUIRED_EVENT, expired);
    return () => window.removeEventListener(LOGIN_REQUIRED_EVENT, expired);
  }, []);
  if (phase.kind === 'ready') return <>{children}</>;
  return (
    <EngineProvider density="default">
      <main className="auth-page" data-testid="auth-gate">
        <div className="auth-column">
          <p className="auth-brand">
            <span className="brand-mark" aria-hidden>
              i.
            </span>
            Imperador <small>V1</small>
          </p>
          {phase.kind === 'checking' && <Skeleton label="Conferindo a sessão…" rows={2} />}
          {phase.kind === 'login' && (
            <HostedLogin
              onSignedIn={(result) =>
                result.mfaSetupRequired ? setPhase({ kind: 'mfa', csrfToken: result.csrfToken }) : void check()
              }
            />
          )}
          {phase.kind === 'mfa' && (
            <Surface label="Segundo fator obrigatório">
              <SectionHeader
                title="Configure o segundo fator"
                description="A política deste ambiente exige um código do aplicativo autenticador além da senha. Conclua o cadastro para continuar."
              />
              <MfaSetup csrfToken={phase.csrfToken} onEnabled={() => void check()} />
            </Surface>
          )}
        </div>
      </main>
    </EngineProvider>
  );
}

function HostedLogin({ onSignedIn }: { onSignedIn: (result: LoginResult) => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await authPost<LoginResult>('/api/auth/login', needCode ? { password, code } : { password });
      setPassword('');
      setCode('');
      onSignedIn(result);
    } catch (cause) {
      if (cause instanceof RequestError && cause.code === 'MFA_REQUIRED') {
        setNeedCode(true);
        setError('');
      } else {
        setError(messageOf(cause));
        setCode('');
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <Surface label="Entrar">
      <SectionHeader
        title="Entrar"
        description="Acesso hospedado do Imperador. A sessão expira após um período sem uso."
      />
      <form className="record-form auth-form" onSubmit={(event) => void submit(event)}>
        <label>
          Senha
          <TextField
            type="password"
            autoComplete="current-password"
            required
            value={password}
            disabled={busy}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {needCode && (
          <label>
            Código do aplicativo autenticador
            <TextField
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={code}
              disabled={busy}
              autoFocus
              onChange={(event) => setCode(totpCode(event.target.value))}
            />
          </label>
        )}
        {needCode && <p className="field-help">Digite os 6 dígitos que o aplicativo mostra agora.</p>}
        {error && (
          <p role="alert" className="auth-error">
            {error}
          </p>
        )}
        <div className="form-actions">
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !password || (needCode && code.length !== 6)}
          >
            {busy ? 'Entrando…' : 'Entrar'}
          </Button>
        </div>
      </form>
    </Surface>
  );
}

/** Cadastro do TOTP em duas etapas: senha → segredo exibido → código de confirmação. */
export function MfaSetup({ csrfToken, onEnabled }: { csrfToken: string; onEnabled: () => void }) {
  const [password, setPassword] = useState('');
  const [setup, setSetup] = useState<MfaSetupData | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  async function start(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      setSetup(await authPost<MfaSetupData>('/api/auth/mfa/setup', { password }, csrfToken));
      setPassword('');
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }
  async function enable(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await authPost('/api/auth/mfa/enable', { code }, csrfToken);
      setSetup(null);
      setCode('');
      onEnabled();
    } catch (cause) {
      setError(messageOf(cause));
      setCode('');
    } finally {
      setBusy(false);
    }
  }
  if (!setup)
    return (
      <form className="record-form auth-form" onSubmit={(event) => void start(event)}>
        <label>
          Confirme a senha para começar
          <TextField
            type="password"
            autoComplete="current-password"
            required
            value={password}
            disabled={busy}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="auth-error">
            {error}
          </p>
        )}
        <div className="form-actions">
          <Button type="submit" variant="primary" disabled={busy || !password}>
            Gerar segredo
          </Button>
        </div>
      </form>
    );
  return (
    <form className="record-form auth-form" onSubmit={(event) => void enable(event)} data-testid="mfa-setup">
      <ol className="auth-steps">
        <li>No aplicativo autenticador, escolha adicionar conta e leia o código QR ou digite a chave abaixo (tipo: baseada em tempo).</li>
        <li>Digite o código de 6 dígitos que o aplicativo passar a mostrar.</li>
      </ol>
      <TotpQr uri={setup.otpauthUri} />
      <div className="auth-secret">
        <span className="field-help">Chave do autenticador</span>
        <code data-testid="mfa-secret">{groupSecret(setup.secret)}</code>
        <Button
          size="compact"
          onClick={() =>
            void navigator.clipboard
              ?.writeText(setup.secret)
              .then(() => setCopied(true))
              .catch(() => setCopied(false))
          }
        >
          {copied ? 'Chave copiada' : 'Copiar chave'}
        </Button>
      </div>
      <Disclosure label="Endereço otpauth (para importar)">
        <p className="field-help">Alguns aplicativos aceitam este endereço colado diretamente.</p>
        <code className="auth-uri">{setup.otpauthUri}</code>
      </Disclosure>
      <p className="field-help">
        A chave aparece só agora e dá acesso ao segundo fator: não a envie por mensagem nem a guarde junto da senha.
      </p>
      <label>
        Código de confirmação
        <TextField
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={code}
          disabled={busy}
          onChange={(event) => setCode(totpCode(event.target.value))}
        />
      </label>
      {error && (
        <p role="alert" className="auth-error">
          {error}
        </p>
      )}
      <div className="form-actions">
        <Button type="submit" variant="primary" disabled={busy || code.length !== 6}>
          Ativar segundo fator
        </Button>
      </div>
    </form>
  );
}
