import { useEffect, useState } from 'react';
import { Check, Copy, Download, Gauge, Plug, UserCog } from 'lucide-react';
import type { OwnerSettings, SchedulingPolicy, StoredSchedulingPolicy } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { fmtDateTime } from '@/lib/v1-api';
import { Checkbox, ErrorState, Field, PageHead, Skeleton, TimePicker } from '@/components/kit';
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

  useEffect(() => {
    if (pol.data) setP(pol.data.policy ?? pol.data.reference);
  }, [pol.data]);
  useEffect(() => {
    if (own.data) setO({ displayName: own.data.displayName, timeZone: own.data.timeZone, hideFinanceValues: own.data.hideFinanceValues });
  }, [own.data]);

  const setTime = (k: 'planningStart' | 'planningEnd' | 'workWindowStart' | 'workWindowEnd', v: string) => p && setP({ ...p, [k]: v });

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
    <>
      <PageHead kicker="Sistema · Configurações" title="Configurações" sub={`Sessão ${session.mode === 'local' ? 'local' : 'hospedada'} · ${session.owner.name}`}>
        <a className="c-secondary" href={`/api/v1/export?scope=${scope}`} download={`imperador-${scope}.json`} data-testid="link-export-json"><Download size={13} /> Exportar {scope === 'pessoal' ? 'Pessoal' : 'Profissional'} (JSON)</a>
      </PageHead>

      <div className="c-grid2">
        <section className="c-card c-pad">
          <div className="c-panel-title"><div className="c-panel-heading"><Gauge size={14} color="var(--gold)" /><h2>Política de programação</h2></div><span className="c-panel-sub">{pol.data?.policy ? `v${pol.data.version}` : 'Não confirmada'}</span></div>
          {pol.isLoading || !p ? (pol.isError ? <ErrorState error={pol.error} onRetry={() => pol.refetch()} /> : <Skeleton rows={4} h={36} />) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {!pol.data?.policy && <div className="c-sync" style={{ marginTop: 0 }}>Valores de referência abaixo. Nada é aplicado até você confirmar.</div>}
              <div className="c-row">
                <Field label="Programação início"><TimePicker value={p.planningStart} onChange={(v) => setTime('planningStart', v)} clearable={false} testId="input-planning-start" /></Field>
                <Field label="Programação fim"><TimePicker value={p.planningEnd} onChange={(v) => setTime('planningEnd', v)} clearable={false} testId="input-planning-end" /></Field>
              </div>
              <div className="c-row">
                <Field label="Janela de trabalho início"><TimePicker value={p.workWindowStart} onChange={(v) => setTime('workWindowStart', v)} clearable={false} testId="input-work-start" /></Field>
                <Field label="Janela de trabalho fim"><TimePicker value={p.workWindowEnd} onChange={(v) => setTime('workWindowEnd', v)} clearable={false} testId="input-work-end" /></Field>
              </div>
              <div className="c-row">
                <Field label="Reserva de trabalho (min)"><input className="c-input" type="number" min={0} value={p.workMinutes} onChange={(e) => setP({ ...p, workMinutes: Number(e.target.value) })} data-testid="input-work-minutes" /></Field>
                <Field label="Pausas (min)"><input className="c-input" type="number" min={0} value={p.breakMinutes ?? ''} placeholder="Desconhecido" onChange={(e) => setP({ ...p, breakMinutes: e.target.value === '' ? null : Number(e.target.value) })} data-testid="input-break-minutes" /></Field>
              </div>
              <Field label="Fuso operacional (planejamento e prazos)"><input className="c-input" value={p.timezone} onChange={(e) => setP({ ...p, timezone: e.target.value })} data-testid="input-policy-timezone" /></Field>
              <div>
                <div className="c-panel-sub" style={{ marginBottom: 6 }}>Dias de descanso</div>
                <div className="c-filter" style={{ width: 'fit-content' }}>
                  {weekdays.map((w, i) => (
                    <button key={w} data-active={p.restDays.includes(i)} aria-pressed={p.restDays.includes(i)} onClick={() => setP({ ...p, restDays: p.restDays.includes(i) ? p.restDays.filter((d) => d !== i) : [...p.restDays, i].sort() })} data-testid={`button-restday-${i}`}>{w}</button>
                  ))}
                </div>
              </div>
              <button className="c-primary" disabled={pending} onClick={() => pol.data && void run({ type: 'schedulingPolicy.save', scope: 'pessoal', expectedVersion: pol.data.version, policy: p }, 'Política de programação salva.')} data-testid="button-save-policy">
                {pol.data?.policy ? 'Salvar política' : 'Confirmar política'}
              </button>
              {pol.data?.updatedAt && <div className="c-sync" style={{ marginTop: 0 }}>Atualizada {fmtDateTime(pol.data.updatedAt)}</div>}
            </div>
          )}
        </section>

        <section className="c-card c-pad">
          <div className="c-panel-title"><div className="c-panel-heading"><UserCog size={14} color="var(--sky)" /><h2>Preferências do proprietário</h2></div><span className="c-panel-sub">{own.data?.version ? `v${own.data.version}` : 'Padrão'}</span></div>
          {own.isLoading ? <Skeleton rows={3} h={36} /> : own.isError ? <ErrorState error={own.error} onRetry={() => own.refetch()} /> : (
            <div style={{ display: 'grid', gap: 12 }}>
              <Field label="Nome de exibição"><input className="c-input" value={o.displayName} placeholder={own.data?.ownerName} onChange={(e) => setO({ ...o, displayName: e.target.value })} data-testid="input-display-name" /></Field>
              <Field label="Fuso de apresentação (como datas e horas são exibidas)"><input className="c-input" value={o.timeZone} onChange={(e) => setO({ ...o, timeZone: e.target.value })} data-testid="input-timezone" /></Field>
              <Checkbox checked={o.hideFinanceValues} onChange={(v) => setO({ ...o, hideFinanceValues: v })} label="Ocultar valores financeiros em telas compartilhadas" testId="checkbox-hide-finance" />
              <button className="c-primary" disabled={pending || !own.data} onClick={() => own.data && void run({ type: 'settings.update', scope, expectedVersion: own.data.version, ...o }, 'Preferências salvas.')} data-testid="button-save-settings">Salvar preferências</button>
              <div className="c-kv"><span>Canal de avisos: interface</span><b>Ativo</b></div>
              <div className="c-kv"><span>E-mail e push</span><b style={{ color: 'var(--quiet)' }}>Futuro</b></div>
            </div>
          )}
        </section>
      </div>

      <details className="c-more c-section" data-testid="settings-admin">
        <summary>Administração, agentes, dados e conexões</summary>
      <AccountsAdminPanel />
      <AgentGovernancePanel />
      <PortabilityPanel />
      <AutomationsPanel />
      {/* Conector MCP para ChatGPT */}
      <section className="c-card c-pad c-section" data-testid="panel-mcp-connector">
        <div className="c-panel-title">
          <div className="c-panel-heading"><Plug size={15} color="var(--mint)" /><h2>Conector MCP · ChatGPT</h2></div>
          <span className="c-tag" data-tone="mint">Streamable HTTP · MCP 2025-03-26</span>
        </div>
        <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--muted-c)', lineHeight: 1.55 }}>
          Conecte o <b>ChatGPT</b> diretamente ao Imperador para criar, consultar, concluir e gerenciar Projetos, Tarefas, Checklists, Recorrências, Calendário, Estudos (matérias, cronogramas, aulas com tarefa automática e revisões FSRS), Financeiro, Pomodoro e Avisos em tempo real.
        </p>

        <div className="c-grid2" style={{ alignItems: 'start' }}>
          <div style={{ display: 'grid', gap: 12 }}>
            <Field label="URL do servidor MCP (Endpoint)">
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="c-input c-mono" readOnly value={mcpUrl} data-testid="input-mcp-url" />
                <button className="c-secondary" onClick={() => void copyText(mcpUrl)} data-testid="button-copy-mcp-url">
                  {copiedUrl ? <Check size={13} color="var(--mint)" /> : <Copy size={13} />} Copiar
                </button>
              </div>
            </Field>

            <div className="c-card c-pad" style={{ borderColor: '#2e6b50', background: '#0f2018', display: 'grid', gap: 8 }}>
              <div className="c-panel-sub" style={{ color: 'var(--mint)' }}>OAuth 2.1 · PKCE S256 · Cliente fixo + DCR</div>
              <p style={{ margin: 0, fontSize: 12, color: '#bfd0c8', lineHeight: 1.55 }}>
                Suporta registro dinâmico (DCR) e também cliente OAuth explícito para o ChatGPT, sempre com PKCE S256 e sua confirmação manual.
              </p>
              <div style={{ display: 'grid', gap: 6, fontSize: 12, color: '#d7e6df' }}>
                <div><b>Client ID (público, sem segredo):</b> <span className="c-mono">imperador-chatgpt-mcp</span></div>
                <div><b>Método de autenticação:</b> <span className="c-mono">none</span> (PKCE S256)</div>
                <div><b>Escopos:</b> <span className="c-mono">imperador offline_access</span></div>
              </div>
            </div>
          </div>

          <div className="c-card c-pad" style={{ background: '#0c131a', display: 'grid', gap: 10 }}>
            <div className="c-panel-sub">Como conectar no ChatGPT</div>
            <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 8, fontSize: 12.5, color: '#bfd0d8', lineHeight: 1.55 }}>
              <li>Para conectar fora do Replit, use a URL HTTPS publicada. Uma URL de desenvolvimento privada não é acessível pelo ChatGPT sem autorização externa do Replit.</li>
              <li>No ChatGPT, abra <b>Configurações → Apps e Conectores → Criar conector MCP</b>.</li>
              <li>Cole a <b>URL do servidor MCP</b> (<span className="c-mono">{account?.mcpPath ?? "/api/mcp"}</span>, a mesma do campo ao lado).</li>
              <li>Em Autenticação, escolha <b>OAuth com registro dinâmico (DCR)</b>, conclua a autorização do Imperador e confirme o acesso solicitado.</li>
              <li>Confira os âmbitos e permissões da credencial no painel de agentes acima. O acesso ao desenvolvimento de cada projeto depende também do consentimento desse projeto.</li>
              <li>O conector só executa operações permitidas pela credencial. Para encerrar o acesso imediatamente, revogue a credencial no painel acima.</li>
            </ol>
          </div>
        </div>
      </section>
      </details>
    </>
  );
}
