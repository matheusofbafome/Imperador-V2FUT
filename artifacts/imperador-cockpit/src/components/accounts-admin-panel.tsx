import { useState } from 'react';
import { Check, Copy, Plus, Ticket, Trash2, Users } from 'lucide-react';
import { useV1, useV1Query } from '@/lib/v1-context';
import { fmtDateTime } from '@/lib/v1-api';
import { Empty, ErrorState, Field, Skeleton } from '@/components/kit';
import type { AccountInfo } from '@/components/auth-gate';

interface InviteSummary {
  id: string;
  codePrefix: string;
  label: string;
  createdBy: string;
  usedBy: string | null;
  usedByEmail: string | null;
  usedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  status: 'active' | 'used' | 'revoked' | 'expired';
}

interface InvitesResponse {
  invites: InviteSummary[];
  accounts: AccountInfo[];
}

const statusTag: Record<InviteSummary['status'], { label: string; tone: string }> = {
  active: { label: 'Ativo', tone: 'mint' },
  used: { label: 'Usado', tone: 'sky' },
  revoked: { label: 'Revogado', tone: 'rose' },
  expired: { label: 'Expirado', tone: 'muted' },
};

export function AccountsAdminPanel() {
  const { account, post, toast, pending } = useV1();
  const isAdmin = account?.role === 'admin';
  const query = useV1Query<InvitesResponse>(isAdmin ? '/api/accounts/invites' : null);

  const [label, setLabel] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('7');
  const [freshCode, setFreshCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!isAdmin) return null;

  const createInvite = async () => {
    const days = Number(expiresInDays);
    const res = await post<{ invite: InviteSummary; code: string }>(
      '/api/accounts/invites',
      { label: label.trim(), expiresInDays: Number.isFinite(days) && days > 0 ? days : 7 },
      'Código de convite gerado.',
    );
    if (res?.code) {
      setFreshCode(res.code);
      setLabel('');
      void query.refetch();
    }
  };

  const revokeInvite = async (id: string) => {
    const res = await post(`/api/accounts/invites/${id}/revoke`, {}, 'Convite revogado.');
    if (res) void query.refetch();
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      toast('Código de convite copiado.');
    } catch {
      toast('Não foi possível copiar automaticamente.', 'error');
    }
  };

  return (
    <section className="c-card c-pad c-section" data-testid="panel-accounts-admin">
      <div className="c-panel-title">
        <div className="c-panel-heading">
          <Users size={15} color="var(--mint)" />
          <h2>Contas e convites</h2>
        </div>
        <span className="c-panel-sub">
          {query.data ? `${query.data.accounts.length} conta(s)` : 'Admin'}
        </span>
      </div>
      <p className="c-note">
        Cada conta convidada recebe seu próprio banco isolado e seu próprio endpoint MCP exclusivo. Gere um código de uso único abaixo para convidar alguém.
      </p>

      <div className="c-grid2" style={{ alignItems: 'start', gap: 16 }}>
        <div className="c-card c-pad" style={{ display: 'grid', gap: 12 }}>
          <div className="c-panel-title" style={{ marginBottom: 0 }}>
            <div className="c-panel-heading">
              <Ticket size={14} color="var(--gold)" />
              <h3>Gerar novo convite</h3>
            </div>
          </div>
          <div className="c-row">
            <Field label="Identificação (opcional)">
              <input
                className="c-input"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Ex.: Maria, Sócio, Teste..."
                data-testid="input-invite-label"
              />
            </Field>
            <Field label="Validade (dias)">
              <input
                className="c-input"
                type="number"
                min={1}
                max={90}
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
              />
            </Field>
          </div>
          <button
            type="button"
            className="c-primary"
            disabled={pending}
            onClick={() => void createInvite()}
            data-testid="button-create-invite"
          >
            <Plus size={14} /> Gerar código de convite
          </button>

          {freshCode && (
            <div
              className="c-card c-pad"
              style={{ borderColor: 'var(--mint-line)', background: '#0f2018', display: 'grid', gap: 8 }}
              data-testid="box-fresh-invite-code"
            >
              <div className="c-panel-sub" style={{ color: 'var(--mint)' }}>
                Código gerado (exibido apenas uma vez)
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  className="c-input c-mono"
                  readOnly
                  value={freshCode}
                  data-testid="input-fresh-invite-code"
                />
                <button
                  type="button"
                  className="c-secondary"
                  onClick={() => void copyCode(freshCode)}
                >
                  {copied ? <Check size={13} color="var(--mint)" /> : <Copy size={13} />} Copiar
                </button>
              </div>
            </div>
          )}

          {query.isLoading ? (
            <Skeleton rows={2} />
          ) : query.isError ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : !query.data?.invites.length ? (
            <Empty icon={<Ticket size={16} />} title="Nenhum convite emitido">
              Gere um código acima para permitir o cadastro de um novo usuário.
            </Empty>
          ) : (
            <div className="c-list">
              {query.data.invites.map((inv) => {
                const st = statusTag[inv.status];
                return (
                  <div className="c-item" key={inv.id}>
                    <div className="c-item-main">
                      <div className="c-item-title">
                        <span className="c-mono">{inv.codePrefix}…</span>{' '}
                        {inv.label && <span>· {inv.label}</span>}{' '}
                        <span className="c-tag" data-tone={st.tone}>
                          {st.label}
                        </span>
                      </div>
                      <div className="c-item-sub">
                        {inv.usedByEmail
                          ? `Usado por ${inv.usedByEmail} em ${fmtDateTime(inv.usedAt)}`
                          : inv.expiresAt
                            ? `Expira em ${fmtDateTime(inv.expiresAt)}`
                            : `Criado em ${fmtDateTime(inv.createdAt)}`}
                      </div>
                    </div>
                    {inv.status === 'active' && (
                      <div className="c-item-actions">
                        <button
                          type="button"
                          className="c-secondary c-sm"
                          disabled={pending}
                          onClick={() => void revokeInvite(inv.id)}
                        >
                          <Trash2 size={12} /> Revogar
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="c-card c-pad" style={{ display: 'grid', gap: 12 }}>
          <div className="c-panel-title" style={{ marginBottom: 0 }}>
            <div className="c-panel-heading">
              <Users size={14} color="var(--sky)" />
              <h3>Contas cadastradas</h3>
            </div>
          </div>
          {query.isLoading ? (
            <Skeleton rows={2} />
          ) : query.isError ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : (
            <div className="c-list">
              {query.data?.accounts.map((acc) => (
                <div className="c-item" key={acc.id}>
                  <div className="c-item-main">
                    <div className="c-item-title">
                      {acc.name}{' '}
                      <span className="c-tag" data-tone={acc.role === 'admin' ? 'mint' : 'sky'}>
                        {acc.role === 'admin' ? 'Admin' : 'Membro'}
                      </span>
                    </div>
                    <div className="c-item-sub">{acc.email}</div>
                    <div className="c-item-sub c-mono">MCP: {acc.mcpPath}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
