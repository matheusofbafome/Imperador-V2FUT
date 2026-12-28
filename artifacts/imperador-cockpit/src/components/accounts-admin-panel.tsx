import { useState } from 'react';
import { Check, Copy, Plus, Ticket, Trash2, Users } from 'lucide-react';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@workspace/imperador-design-system/components/ui/card';
import { Input } from '@workspace/imperador-design-system/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@workspace/imperador-design-system/components/ui/select';
import { useV1, useV1Query } from '@/lib/v1-context';
import { fmtCount, fmtDateTime } from '@/lib/v1-api';
import { Empty, ErrorState, Field, Skeleton, ToneBadge, type Tone } from '@/components/kit';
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

const statusTag: Record<InviteSummary['status'], { label: string; tone: Tone }> = {
  active: { label: 'Ativo', tone: 'mint' },
  used: { label: 'Usado', tone: 'sky' },
  revoked: { label: 'Revogado', tone: 'rose' },
  expired: { label: 'Expirado', tone: 'neutral' },
};

export function AccountsAdminPanel() {
  const { account, post, toast, pending } = useV1();
  const isAdmin = account?.role === 'admin';
  const query = useV1Query<InvitesResponse>(isAdmin ? '/api/accounts/invites' : null);

  const [label, setLabel] = useState('');
  const [inviteExpiry, setInviteExpiry] = useState('7');
  const [customExpiryDays, setCustomExpiryDays] = useState('7');
  const [freshCode, setFreshCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!isAdmin) return null;

  const createInvite = async () => {
    const expiresInDays =
      inviteExpiry === 'unlimited'
        ? null
        : Number(inviteExpiry === 'custom' ? customExpiryDays : inviteExpiry);
    const res = await post<{ invite: InviteSummary; code: string }>(
      '/api/accounts/invites',
      { label: label.trim(), expiresInDays },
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
    <Card className="min-w-0 border-border bg-card" data-testid="panel-accounts-admin">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 shrink-0 text-chart-2" />
          <CardTitle className="text-sm font-semibold text-foreground">Contas e convites</CardTitle>
        </div>
        <ToneBadge tone="neutral">
          {query.data ? fmtCount(query.data.accounts.length, 'conta', 'contas') : 'Admin'}
        </ToneBadge>
      </CardHeader>

      <CardContent className="space-y-4 pt-0">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Cada conta convidada recebe seu próprio banco isolado e seu próprio endpoint MCP
          exclusivo. Gere um código de uso único abaixo para convidar alguém.
        </p>

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <div className="grid min-w-0 gap-3 rounded-xl border border-border bg-muted/30 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Ticket className="h-4 w-4 shrink-0 text-chart-3" />
              <h3>Gerar novo convite</h3>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Identificação (opcional)">
                <Input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Ex.: Maria, Sócio, Teste..."
                  data-testid="input-invite-label"
                />
              </Field>
              <Field label="Prazo para usar o convite">
                <Select value={inviteExpiry} onValueChange={setInviteExpiry}>
                  <SelectTrigger aria-label="Prazo para usar o convite">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="7">7 dias</SelectItem>
                    <SelectItem value="30">30 dias</SelectItem>
                    <SelectItem value="90">90 dias</SelectItem>
                    <SelectItem value="custom">Outro prazo</SelectItem>
                    <SelectItem value="unlimited">Ilimitado</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {inviteExpiry === 'custom' ? (
              <Field label="Outro prazo (dias)">
                <Input
                  type="number"
                  min={1}
                  max={90}
                  value={customExpiryDays}
                  onChange={(e) => setCustomExpiryDays(e.target.value)}
                  data-testid="input-invite-expiry-days"
                />
              </Field>
            ) : null}
            {inviteExpiry === 'unlimited' ? (
              <p className="text-xs text-muted-foreground">
                Este código não expira até ser usado ou revogado.
              </p>
            ) : null}

            <Button
              type="button"
              disabled={pending}
              onClick={() => void createInvite()}
              data-testid="button-create-invite"
            >
              <Plus className="h-3.5 w-3.5" />
              Gerar código de convite
            </Button>

            {freshCode ? (
              <div
                className="grid gap-2 rounded-lg border border-chart-2/30 bg-chart-2/5 p-3"
                data-testid="box-fresh-invite-code"
              >
                <div className="font-mono text-label font-medium uppercase tracking-label text-chart-2">
                  Código gerado (exibido apenas uma vez)
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    className="min-w-0 flex-1 font-mono text-xs"
                    readOnly
                    value={freshCode}
                    data-testid="input-fresh-invite-code"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 shrink-0"
                    onClick={() => void copyCode(freshCode)}
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-chart-2" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    Copiar
                  </Button>
                </div>
              </div>
            ) : null}

            {query.isLoading ? (
              <Skeleton rows={2} />
            ) : query.isError ? (
              <ErrorState error={query.error} onRetry={() => void query.refetch()} />
            ) : !query.data?.invites.length ? (
              <Empty icon={<Ticket className="h-4 w-4" />} title="Nenhum convite emitido">
                Gere um código acima para permitir o cadastro de um novo usuário.
              </Empty>
            ) : (
              <div className="grid gap-2">
                {query.data.invites.map((inv) => {
                  const st = statusTag[inv.status];
                  return (
                    <div
                      key={inv.id}
                      className="flex flex-col gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-foreground">
                          <span className="font-mono">{inv.codePrefix}…</span>
                          {inv.label ? <span className="break-words">· {inv.label}</span> : null}
                          <ToneBadge tone={st.tone}>{st.label}</ToneBadge>
                        </div>
                        <p className="text-xs text-muted-foreground break-words">
                          {inv.usedByEmail
                            ? `Usado por ${inv.usedByEmail} em ${fmtDateTime(inv.usedAt)}`
                            : inv.expiresAt
                              ? `Expira em ${fmtDateTime(inv.expiresAt)}`
                              : `Sem prazo de validade · criado em ${fmtDateTime(inv.createdAt)}`}
                        </p>
                      </div>

                      {inv.status === 'active' ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 shrink-0"
                          disabled={pending}
                          onClick={() => void revokeInvite(inv.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Revogar
                        </Button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid min-w-0 gap-3 rounded-xl border border-border bg-muted/30 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Users className="h-4 w-4 shrink-0 text-chart-4" />
              <h3>Contas cadastradas</h3>
            </div>

            {query.isLoading ? (
              <Skeleton rows={2} />
            ) : query.isError ? (
              <ErrorState error={query.error} onRetry={() => void query.refetch()} />
            ) : (
              <div className="grid gap-2">
                {query.data?.accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="rounded-lg border border-border bg-card px-3.5 py-2.5 space-y-0.5"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-foreground">
                      <span className="break-words">{acc.name}</span>
                      <ToneBadge tone={acc.role === 'admin' ? 'mint' : 'sky'}>
                        {acc.role === 'admin' ? 'Admin' : 'Membro'}
                      </ToneBadge>
                    </div>
                    <p className="text-xs text-muted-foreground break-all">{acc.email}</p>
                    <p className="font-mono text-label text-muted-foreground break-all">
                      MCP: {acc.mcpPath}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
