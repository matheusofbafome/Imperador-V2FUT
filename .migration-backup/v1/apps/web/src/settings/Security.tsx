// Item 6 — Configurações / Segurança: segundo fator (TOTP) opcional, troca de senha e saída da sessão.
// Só tem efeito no modo hospedado; no modo local o acesso já é restrito a este computador (loopback).
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Button, TextField } from '@imperador/interface-engine/controls';
import { EmptyState, SectionHeader, Skeleton, Surface } from '@imperador/interface-engine/primitives';
import { messageOf } from '../api';
import { useApp } from '../state';
import { dateTime, PageTitle } from '../ui';
import { authPost, passwordProblem, readSecurity, totpCode, type HostedSecurity } from '../auth/auth-api';
import { MfaSetup } from '../auth/HostedAuth';
import '../auth/auth.css';

export function SecuritySettings() {
  const { session } = useApp();
  const hosted = session?.mode === 'hosted';
  return (
    <>
      <PageTitle
        eyebrow="Configurações"
        title="Segurança da conta"
        description={
          hosted
            ? 'Senha, segundo fator e sessão do acesso hospedado.'
            : 'No modo local, o Imperador só aceita conexões deste computador.'
        }
      />
      {session && !hosted && (
        <Surface label="Modo local">
          <EmptyState
            title="Sem login neste modo"
            description="Entrar com senha e o segundo fator (TOTP) existem apenas na versão hospedada. Aqui os dados ficam neste computador e o servidor escuta somente o endereço local."
          />
        </Surface>
      )}
      {hosted && <HostedSecurityPanels />}
    </>
  );
}

function HostedSecurityPanels() {
  const { session, retryLoad } = useApp();
  const csrf = session!.csrfToken;
  const [security, setSecurity] = useState<HostedSecurity | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setSecurity(await readSecurity());
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (!security) return error ? <p role="alert">{error}</p> : <Skeleton label="Carregando a segurança…" />;
  return (
    <div className="auth-panels">
      <Surface label="Segundo fator">
        <SectionHeader
          title="Segundo fator (TOTP)"
          description={
            security.mfaEnabled
              ? 'Ativo: além da senha, a entrada pede o código do aplicativo autenticador.'
              : 'Opcional e recomendado: protege a conta mesmo se a senha vazar.'
          }
        />
        <p className="auth-status" data-state={security.mfaEnabled ? 'on' : 'off'} data-testid="mfa-status">
          {security.mfaEnabled ? 'Ativo' : 'Inativo'}
          {security.mfaRequired && ' · obrigatório neste ambiente'}
        </p>
        {!security.mfaEnabled && <MfaSetup csrfToken={csrf} onEnabled={() => void load()} />}
        {security.mfaEnabled && !security.mfaRequired && <DisableMfa csrfToken={csrf} onDone={() => void load()} />}
      </Surface>
      <Surface label="Senha">
        <SectionHeader
          title="Senha"
          description={`Alterada em ${dateTime(security.passwordChangedAt)}. Trocar a senha encerra as demais sessões.`}
        />
        <ChangePassword
          csrfToken={csrf}
          needCode={security.mfaEnabled}
          onDone={() => {
            retryLoad();
            void load();
          }}
        />
      </Surface>
      <Surface label="Sessão">
        <SectionHeader
          title="Sessão atual"
          description={`Expira no máximo em ${dateTime(security.sessionExpiresAt)}, ou antes após um período sem uso.`}
        />
        <Logout csrfToken={csrf} />
      </Surface>
    </div>
  );
}

function DisableMfa({ csrfToken, onDone }: { csrfToken: string; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await authPost('/api/auth/mfa/disable', { password, code }, csrfToken);
      setPassword('');
      setCode('');
      onDone();
    } catch (cause) {
      setError(messageOf(cause));
      setCode('');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="record-form auth-form" onSubmit={(event) => void submit(event)}>
      <p className="field-help">Para desativar, confirme a senha e um código atual do aplicativo.</p>
      <div className="task-plan-row auth-row">
        <label>
          Senha
          <TextField type="password" autoComplete="current-password" required value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <label>
          Código atual
          <TextField inputMode="numeric" autoComplete="one-time-code" required value={code} disabled={busy} onChange={(event) => setCode(totpCode(event.target.value))} />
        </label>
      </div>
      {error && <p role="alert" className="auth-error">{error}</p>}
      <div className="form-actions">
        <Button type="submit" disabled={busy || !password || code.length !== 6}>
          Desativar segundo fator
        </Button>
      </div>
    </form>
  );
}

function ChangePassword({ csrfToken, needCode, onDone }: { csrfToken: string; needCode: boolean; onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const problem = next ? passwordProblem(next) : null;
  const mismatch = confirm.length > 0 && confirm !== next;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await authPost('/api/auth/password', needCode ? { currentPassword: current, newPassword: next, code } : { currentPassword: current, newPassword: next }, csrfToken);
      setCurrent('');
      setNext('');
      setConfirm('');
      setCode('');
      setStatus('Senha alterada. As outras sessões foram encerradas.');
      onDone();
    } catch (cause) {
      setError(messageOf(cause));
      setCode('');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="record-form auth-form" onSubmit={(event) => void submit(event)}>
      <label>
        Senha atual
        <TextField type="password" autoComplete="current-password" required value={current} disabled={busy} onChange={(event) => setCurrent(event.target.value)} />
      </label>
      <div className="task-plan-row auth-row">
        <label>
          Nova senha
          <TextField type="password" autoComplete="new-password" required value={next} disabled={busy} aria-invalid={Boolean(problem) || undefined} onChange={(event) => setNext(event.target.value)} />
        </label>
        <label>
          Repita a nova senha
          <TextField type="password" autoComplete="new-password" required value={confirm} disabled={busy} aria-invalid={mismatch || undefined} onChange={(event) => setConfirm(event.target.value)} />
        </label>
      </div>
      <p className="field-help">{problem ?? (mismatch ? 'As duas senhas não coincidem.' : 'Use uma frase longa: 14+ caracteres com 3 tipos (ou 20+ caracteres).')}</p>
      {needCode && (
        <label>
          Código do aplicativo autenticador
          <TextField inputMode="numeric" autoComplete="one-time-code" required value={code} disabled={busy} onChange={(event) => setCode(totpCode(event.target.value))} />
        </label>
      )}
      {error && <p role="alert" className="auth-error">{error}</p>}
      {status && <p role="status">{status}</p>}
      <div className="form-actions">
        <Button type="submit" variant="primary" disabled={busy || !current || !next || Boolean(problem) || mismatch || confirm !== next || (needCode && code.length !== 6)}>
          Trocar senha
        </Button>
      </div>
    </form>
  );
}

function Logout({ csrfToken }: { csrfToken: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function leave() {
    setBusy(true);
    setError('');
    try {
      await authPost('/api/auth/logout', {}, csrfToken);
      window.location.assign('/');
    } catch (cause) {
      setError(messageOf(cause));
      setBusy(false);
    }
  }
  return (
    <div className="record-form">
      {error && <p role="alert" className="auth-error">{error}</p>}
      <div className="form-actions">
        <Button disabled={busy} onClick={() => void leave()} data-testid="hosted-logout">
          Sair desta sessão
        </Button>
      </div>
    </div>
  );
}
