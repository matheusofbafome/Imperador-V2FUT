import { useEffect, useState } from 'react';
import { Check, ChevronDown, Copy, Download, Gauge, Plug, Shield, UserCog } from 'lucide-react';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@workspace/imperador-design-system/components/ui/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@workspace/imperador-design-system/components/ui/collapsible';
import { Input } from '@workspace/imperador-design-system/components/ui/input';
import { cn } from '@workspace/imperador-design-system/lib/utils';
import type { OwnerSettings, SchedulingPolicy, StoredSchedulingPolicy } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { fmtDateTime } from '@/lib/v1-api';
import {
  Checkbox,
  ErrorState,
  Field,
  PageHead,
  Skeleton,
  TimePicker,
  ToneBadge,
} from '@/components/kit';
import { AgentGovernancePanel } from '@/components/agent-governance-panel';
import { PortabilityPanel } from '@/components/portability-panel';
import { AutomationsPanel } from '@/components/automations-panel';
import { AccountsAdminPanel } from '@/components/accounts-admin-panel';

const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export default function Settings() {
  const { session, account, scope, run, toast, pending } = useV1();
  const pol = useV1Query<StoredSchedulingPolicy>('/api/v1/scheduling-policy?scope=pessoal');
  const own = useV1Query<OwnerSettings>(`/api/v1/settings?scope=${scope}`);

  const [p, setP] = useState<SchedulingPolicy | null>(null);
  const [o, setO] = useState({ displayName: '', timeZone: 'UTC', hideFinanceValues: false });
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);

  useEffect(() => {
    if (pol.data) setP(pol.data.policy ?? pol.data.reference);
  }, [pol.data]);
  useEffect(() => {
    if (own.data) {
      setO({
        displayName: own.data.displayName,
        timeZone: own.data.timeZone,
        hideFinanceValues: own.data.hideFinanceValues,
      });
    }
  }, [own.data]);

  const setTime = (
    k: 'planningStart' | 'planningEnd' | 'workWindowStart' | 'workWindowEnd',
    v: string,
  ) => p && setP({ ...p, [k]: v });

  const mcpUrl = account
    ? `${window.location.origin}${account.mcpPath}`
    : `${window.location.origin}/api/mcp`;

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
      toast('URL do MCP copiada.');
    } catch {
      toast('Não foi possível copiar automaticamente.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHead
        kicker="Sistema · Configurações"
        title="Configurações"
        sub={`Sessão ${session.mode === 'local' ? 'local' : 'hospedada'} · ${session.owner.name}`}
      >
        <Button asChild variant="outline" size="sm" data-testid="link-export-json">
          <a href={`/api/v1/export?scope=${scope}`} download={`imperador-${scope}.json`}>
            <Download className="h-3.5 w-3.5" />
            Exportar {scope === 'pessoal' ? 'Pessoal' : 'Profissional'} (JSON)
          </a>
        </Button>
      </PageHead>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Card className="min-w-0 border-border bg-card">
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 shrink-0 text-chart-3" />
              <CardTitle className="text-sm font-semibold text-foreground">
                Política de programação
              </CardTitle>
            </div>
            <ToneBadge tone={pol.data?.policy ? 'mint' : 'neutral'}>
              {pol.data?.policy ? `v${pol.data.version}` : 'Não confirmada'}
            </ToneBadge>
          </CardHeader>
          <CardContent className="pt-0">
            {pol.isLoading || !p ? (
              pol.isError ? (
                <ErrorState error={pol.error} onRetry={() => pol.refetch()} />
              ) : (
                <Skeleton rows={4} h={36} />
              )
            ) : (
              <div className="grid gap-4">
                {!pol.data?.policy ? (
                  <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    Valores de referência abaixo. Nada é aplicado até você confirmar.
                  </p>
                ) : null}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Programação início">
                    <TimePicker
                      value={p.planningStart}
                      onChange={(v) => setTime('planningStart', v)}
                      clearable={false}
                      testId="input-planning-start"
                    />
                  </Field>
                  <Field label="Programação fim">
                    <TimePicker
                      value={p.planningEnd}
                      onChange={(v) => setTime('planningEnd', v)}
                      clearable={false}
                      testId="input-planning-end"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Janela de trabalho início">
                    <TimePicker
                      value={p.workWindowStart}
                      onChange={(v) => setTime('workWindowStart', v)}
                      clearable={false}
                      testId="input-work-start"
                    />
                  </Field>
                  <Field label="Janela de trabalho fim">
                    <TimePicker
                      value={p.workWindowEnd}
                      onChange={(v) => setTime('workWindowEnd', v)}
                      clearable={false}
                      testId="input-work-end"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Reserva de trabalho (min)">
                    <Input
                      type="number"
                      min={0}
                      value={p.workMinutes}
                      onChange={(e) => setP({ ...p, workMinutes: Number(e.target.value) })}
                      data-testid="input-work-minutes"
                    />
                  </Field>
                  <Field label="Pausas (min)">
                    <Input
                      type="number"
                      min={0}
                      value={p.breakMinutes ?? ''}
                      placeholder="Desconhecido"
                      onChange={(e) =>
                        setP({
                          ...p,
                          breakMinutes: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      data-testid="input-break-minutes"
                    />
                  </Field>
                </div>

                <Field label="Fuso operacional (planejamento e prazos)">
                  <Input
                    value={p.timezone}
                    onChange={(e) => setP({ ...p, timezone: e.target.value })}
                    data-testid="input-policy-timezone"
                  />
                </Field>

                <div className="space-y-2">
                  <div className="font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-muted-foreground">
                    Dias de descanso
                  </div>
                  <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-muted/50 p-1">
                    {weekdays.map((w, i) => {
                      const active = p.restDays.includes(i);
                      return (
                        <Button
                          key={w}
                          type="button"
                          variant={active ? 'secondary' : 'ghost'}
                          size="sm"
                          data-active={active}
                          aria-pressed={active}
                          onClick={() =>
                            setP({
                              ...p,
                              restDays: active
                                ? p.restDays.filter((d) => d !== i)
                                : [...p.restDays, i].sort(),
                            })
                          }
                          data-testid={`button-restday-${i}`}
                          className={cn(
                            'h-8 px-2.5 text-xs font-medium',
                            active
                              ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {w}
                        </Button>
                      );
                    })}
                  </div>
                </div>

                <Button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    pol.data &&
                    void run(
                      {
                        type: 'schedulingPolicy.save',
                        scope: 'pessoal',
                        expectedVersion: pol.data.version,
                        policy: p,
                      },
                      'Política de programação salva.',
                    )
                  }
                  data-testid="button-save-policy"
                >
                  {pol.data?.policy ? 'Salvar política' : 'Confirmar política'}
                </Button>

                {pol.data?.updatedAt ? (
                  <p className="font-mono text-[11px] text-muted-foreground">
                    Atualizada {fmtDateTime(pol.data.updatedAt)}
                  </p>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 border-border bg-card">
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
            <div className="flex items-center gap-2">
              <UserCog className="h-4 w-4 shrink-0 text-chart-4" />
              <CardTitle className="text-sm font-semibold text-foreground">
                Preferências do proprietário
              </CardTitle>
            </div>
            <ToneBadge tone="neutral">
              {own.data?.version ? `v${own.data.version}` : 'Padrão'}
            </ToneBadge>
          </CardHeader>
          <CardContent className="pt-0">
            {own.isLoading ? (
              <Skeleton rows={3} h={36} />
            ) : own.isError ? (
              <ErrorState error={own.error} onRetry={() => own.refetch()} />
            ) : (
              <div className="grid gap-4">
                <Field label="Nome de exibição">
                  <Input
                    value={o.displayName}
                    placeholder={own.data?.ownerName}
                    onChange={(e) => setO({ ...o, displayName: e.target.value })}
                    data-testid="input-display-name"
                  />
                </Field>
                <Field label="Fuso de apresentação (como datas e horas são exibidas)">
                  <Input
                    value={o.timeZone}
                    onChange={(e) => setO({ ...o, timeZone: e.target.value })}
                    data-testid="input-timezone"
                  />
                </Field>
                <Checkbox
                  checked={o.hideFinanceValues}
                  onChange={(v) => setO({ ...o, hideFinanceValues: v })}
                  label="Ocultar valores financeiros em telas compartilhadas"
                  testId="checkbox-hide-finance"
                />
                <Button
                  type="button"
                  disabled={pending || !own.data}
                  onClick={() =>
                    own.data &&
                    void run(
                      { type: 'settings.update', scope, expectedVersion: own.data.version, ...o },
                      'Preferências salvas.',
                    )
                  }
                  data-testid="button-save-settings"
                >
                  Salvar preferências
                </Button>

                <div className="divide-y divide-border border-t border-border pt-1 text-xs">
                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <span className="text-muted-foreground">Canal de avisos: interface</span>
                    <ToneBadge tone="mint">Ativo</ToneBadge>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <span className="text-muted-foreground">E-mail e push</span>
                    <ToneBadge tone="neutral">Futuro</ToneBadge>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Collapsible open={adminOpen} onOpenChange={setAdminOpen} data-testid="settings-admin">
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5 text-left transition-colors hover:border-border/80 hover:bg-accent/40"
          >
            <span className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
              <Shield className="h-4 w-4 shrink-0 text-primary" />
              <span>Administração, agentes, dados e conexões</span>
            </span>
            <ChevronDown
              className={cn(
                'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
                adminOpen && 'rotate-180',
              )}
            />
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent className="mt-4 space-y-5">
          <AccountsAdminPanel />
          <AgentGovernancePanel />
          <PortabilityPanel />
          <AutomationsPanel />

          {/* Conector MCP para ChatGPT */}
          <Card className="min-w-0 border-border bg-card" data-testid="panel-mcp-connector">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
              <div className="flex items-center gap-2">
                <Plug className="h-4 w-4 shrink-0 text-chart-2" />
                <CardTitle className="text-sm font-semibold text-foreground">
                  Conector MCP · ChatGPT
                </CardTitle>
              </div>
              <ToneBadge tone="mint">Streamable HTTP · MCP 2025-03-26</ToneBadge>
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Conecte o <strong className="text-foreground">ChatGPT</strong> diretamente ao
                Imperador para criar, consultar, concluir e gerenciar Projetos, Tarefas, Checklists,
                Recorrências, Calendário, Estudos (matérias, cronogramas, aulas com tarefa
                automática e revisões FSRS), Financeiro, Pomodoro e Avisos em tempo real.
              </p>

              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
                <div className="grid min-w-0 gap-4">
                  <Field label="URL do servidor MCP (Endpoint)">
                    <div className="flex items-center gap-2">
                      <Input
                        className="min-w-0 flex-1 font-mono text-xs"
                        readOnly
                        value={mcpUrl}
                        data-testid="input-mcp-url"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 shrink-0"
                        onClick={() => void copyText(mcpUrl)}
                        data-testid="button-copy-mcp-url"
                      >
                        {copiedUrl ? (
                          <Check className="h-3.5 w-3.5 text-chart-2" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        Copiar
                      </Button>
                    </div>
                  </Field>

                  <div className="grid gap-2.5 rounded-xl border border-chart-2/30 bg-chart-2/5 p-4">
                    <div className="font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-chart-2">
                      OAuth 2.1 · PKCE S256 · Cliente fixo + DCR
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Suporta registro dinâmico (DCR) e também cliente OAuth explícito para o
                      ChatGPT, sempre com PKCE S256 e sua confirmação manual.
                    </p>
                    <div className="grid gap-1.5 text-xs text-foreground">
                      <div className="break-words">
                        <strong>Client ID (público, sem segredo):</strong>{' '}
                        <span className="font-mono text-muted-foreground">
                          imperador-chatgpt-mcp
                        </span>
                      </div>
                      <div className="break-words">
                        <strong>Método de autenticação:</strong>{' '}
                        <span className="font-mono text-muted-foreground">none</span> (PKCE S256)
                      </div>
                      <div className="break-words">
                        <strong>Escopos:</strong>{' '}
                        <span className="font-mono text-muted-foreground">
                          imperador offline_access
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid min-w-0 gap-2.5 rounded-xl border border-border bg-muted/40 p-4">
                  <div className="font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-muted-foreground">
                    Como conectar no ChatGPT
                  </div>
                  <ol className="list-decimal space-y-2 pl-4 text-xs leading-relaxed text-muted-foreground">
                    <li>
                      Para conectar fora do Replit, use a URL HTTPS publicada. Uma URL de
                      desenvolvimento privada não é acessível pelo ChatGPT sem autorização externa
                      do Replit.
                    </li>
                    <li>
                      No ChatGPT, abra{' '}
                      <strong className="text-foreground">
                        Configurações → Apps e Conectores → Criar conector MCP
                      </strong>
                      .
                    </li>
                    <li>
                      Cole a <strong className="text-foreground">URL do servidor MCP</strong> (
                      <span className="font-mono break-all text-foreground">
                        {account?.mcpPath ?? '/api/mcp'}
                      </span>
                      , a mesma do campo ao lado).
                    </li>
                    <li>
                      Em Autenticação, escolha{' '}
                      <strong className="text-foreground">
                        OAuth com registro dinâmico (DCR)
                      </strong>
                      , conclua a autorização do Imperador e confirme o acesso solicitado.
                    </li>
                    <li>
                      Confira os âmbitos e permissões da credencial no painel de agentes acima. O
                      acesso ao desenvolvimento de cada projeto depende também do consentimento desse
                      projeto.
                    </li>
                    <li>
                      O conector só executa operações permitidas pela credencial. Para encerrar o
                      acesso imediatamente, revogue a credencial no painel acima.
                    </li>
                  </ol>
                </div>
              </div>
            </CardContent>
          </Card>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
