// Item 5 — Configurações / Agentes: token agent:dot (gerar, ver escopo, revogar) e ajustes da Atena.
// O token é exibido uma única vez; o servidor guarda somente o hash. A chave da OpenAI nunca passa por aqui.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { AtenaSettings, AtenaUsage } from '@imperador/contracts';
import { Button, DialogModal, Disclosure, SwitchField, TextField } from '@imperador/interface-engine/controls';
import { DataGrid, SectionHeader, Skeleton, Surface } from '@imperador/interface-engine/primitives';
import { Link } from 'react-router-dom';
import { messageOf, request } from '../api';
import { useApp } from '../state';
import { PageTitle } from '../ui';
import { usd } from '../assistance/AtenaChat';

interface Credential {
  id: string;
  createdAt: string;
  revokedAt: string | null;
  replacesId: string | null;
}
const when = (value: string) =>
  new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const dollars = (micro: number | null) => (micro === null ? '' : String(micro / 1_000_000).replace('.', ','));
function micro(value: string, label: string, required: boolean): number | null {
  const text = value.trim().replace(',', '.');
  if (!text) {
    if (required) throw new Error(`${label}: informe o valor em dólares.`);
    return null;
  }
  if (!/^\d{1,4}(?:\.\d{1,6})?$/.test(text)) throw new Error(`${label}: use um número com até 6 casas decimais.`);
  return Math.round(Number(text) * 1_000_000);
}

function DotAccess() {
  const { session } = useApp();
  const [items, setItems] = useState<Credential[] | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revoking, setRevoking] = useState<Credential | null>(null);
  const revokeReturn = useRef<HTMLButtonElement>(null);
  const load = useCallback(async () => {
    try {
      setItems(await request<Credential[]>('/api/agents/dot/credentials'));
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const write = (path: string, body: unknown) =>
    request<any>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session!.csrfToken },
      body: JSON.stringify(body),
    });
  const active = items?.find((c) => !c.revokedAt) ?? null;
  async function issue() {
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      const result = await write('/api/agents/dot/credentials', active ? { replacesId: active.id } : {});
      setToken(result.token);
      await load();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    if (!revoking) return;
    setBusy(true);
    setError('');
    try {
      await write(`/api/agents/dot/credentials/${revoking.id}/revoke`, {});
      setRevoking(null);
      setToken(null);
      await load();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch {
      setError('Não foi possível copiar. Selecione o token e copie manualmente.');
    }
  }
  return (
    <Surface label="Operador Dot">
      <SectionHeader
        eyebrow="Agente · agent:dot"
        title="Operador Dot"
        description="Token de acesso do Dot à API V1. Cada ação dele fica registrada com origem Dot."
        actions={
          <Button variant={active ? 'secondary' : 'primary'} size="compact" disabled={busy || !items} onClick={() => void issue()} data-testid="dot-issue">
            {active ? 'Substituir token' : 'Gerar token'}
          </Button>
        }
      />
      {token && (
        <div className="agents-token" role="status" data-testid="dot-token">
          <strong>Copie agora: este token não será exibido de novo.</strong>
          <code>{token}</code>
          <div className="actions">
            <Button variant="secondary" size="compact" onClick={() => void copy()}>
              {copied ? 'Copiado' : 'Copiar token'}
            </Button>
            <Button variant="text" size="compact" onClick={() => setToken(null)}>
              Já guardei em local seguro
            </Button>
          </div>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!items ? (
        <Skeleton label="Carregando credenciais…" />
      ) : (
        <DataGrid
          caption="Credenciais do Dot"
          rows={items}
          rowKey={(c) => c.id}
          rowLabel={(c) => `Credencial de ${when(c.createdAt)}`}
          columns={[
            { key: 'id', label: 'Credencial', mono: true, size: 'identity', render: (c) => c.id.slice(0, 8) },
            { key: 'created', label: 'Criada em', mono: true, render: (c) => when(c.createdAt) },
            { key: 'state', label: 'Situação', render: (c) => (c.revokedAt ? `Revogada em ${when(c.revokedAt)}` : 'Ativa') },
            {
              key: 'actions',
              label: 'Ações',
              align: 'end',
              render: (c) =>
                c.revokedAt ? (
                  <span className="atena-decided">Sem ações</span>
                ) : (
                  <Button ref={revokeReturn} variant="text" size="compact" onClick={() => setRevoking(c)} data-testid="dot-revoke">
                    Revogar
                  </Button>
                ),
            },
          ]}
        />
      )}
      <Disclosure label="Escopo do token">
        <ul className="agents-steps">
          <li>Lê e opera as rotas /api/v1 nos âmbitos Pessoal e Profissional, com a mesma validação da interface (versões, idempotência e conflitos).</li>
          <li>Não abre sessão humana, não conduz o percurso guiado, não conversa com a Atena nem confirma propostas e não gere credenciais.</li>
          <li>Uma credencial ativa por vez: substituir revoga a anterior na mesma operação.</li>
          <li>Recomendado: registrar a emissão e a revogação em chamado, com dupla validação, como em qualquer acesso privilegiado.</li>
        </ul>
      </Disclosure>
      <Disclosure label="Como conectar o Dot">
        <ol className="agents-steps">
          <li>Gere o token acima e guarde-o num cofre de senhas. Nunca o cole em arquivos do projeto.</li>
          <li>
            Exponha a API local por um túnel HTTPS aprovado pela segurança da informação (ou use um ambiente hospedado) apontando para <code>http://127.0.0.1:8762</code>. Antes de adotar o serviço, confirme o DPA, os subprocessadores e a localização dos dados. Use o túnel só em testes controlados: para operação contínua, o caminho previsto é o ambiente hospedado.
          </li>
          <li>
            Inicie a API informando a origem pública: <code>V1_AGENT_PUBLIC_ORIGIN=https://seu-endereco.exemplo</code>. Por esse endereço só o token do Dot é aceito, e somente em /api/v1.
          </li>
          <li>
            Gere o contrato com o endereço: <code>node scripts/export-dot-openapi.mjs --server https://seu-endereco.exemplo</code>, depois importe <code>packages/contracts/openapi.json</code> como ação ou conector no Dot.
          </li>
          <li>Na autenticação da ação, escolha Bearer e cole o token. Teste com a operação getIdentity, que deve responder source dot.</li>
          <li>Ao terminar, revogue o token aqui e encerre o túnel.</li>
        </ol>
      </Disclosure>
      <DialogModal
        open={Boolean(revoking)}
        onOpenChange={(open) => !open && setRevoking(null)}
        returnFocusRef={revokeReturn}
        title="Revogar o token do Dot?"
        description="O Dot perde o acesso imediatamente. As ações já registradas permanecem no histórico."
      >
        <div className="actions">
          <Button variant="primary" disabled={busy} onClick={() => void revoke()}>
            Revogar agora
          </Button>
          <Button variant="text" onClick={() => setRevoking(null)}>
            Cancelar
          </Button>
        </div>
      </DialogModal>
    </Surface>
  );
}

function AtenaSettingsForm() {
  const { session } = useApp();
  const [stored, setStored] = useState<AtenaSettings | null>(null);
  const [usage, setUsage] = useState<AtenaUsage | null>(null);
  const [draft, setDraft] = useState({ enabled: false, model: '', cap: '20', input: '', output: '' });
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const [settings, nextUsage] = await Promise.all([request<AtenaSettings>('/api/atena/settings'), request<AtenaUsage>('/api/atena/usage')]);
      setStored(settings);
      setUsage(nextUsage);
      setDraft({
        enabled: settings.enabled,
        model: settings.model,
        cap: dollars(settings.monthlyCapMicroUsd),
        input: dollars(settings.inputPriceMicroUsd),
        output: dollars(settings.outputPriceMicroUsd),
      });
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!stored) return;
    setError('');
    setSaved(false);
    let body;
    try {
      body = {
        enabled: draft.enabled,
        model: draft.model.trim(),
        monthlyCapMicroUsd: micro(draft.cap, 'Teto mensal', true),
        inputPriceMicroUsd: micro(draft.input, 'Preço de entrada', false),
        outputPriceMicroUsd: micro(draft.output, 'Preço de saída', false),
        expectedVersion: stored.version,
      };
    } catch (cause) {
      setError((cause as Error).message);
      return;
    }
    setBusy(true);
    try {
      await request<AtenaSettings>('/api/atena/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session!.csrfToken },
        body: JSON.stringify(body),
      });
      setSaved(true);
      await load();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }
  if (!stored) return error ? <p role="alert">{error}</p> : <Skeleton label="Carregando Atena…" />;
  return (
    <Surface label="Atena generativa">
      <SectionHeader
        eyebrow="Agente · agent:atena · OpenAI"
        title="Atena generativa"
        description="Provedor único: OpenAI. A chave fica somente na variável OPENAI_API_KEY do servidor; nunca nesta tela nem no banco."
      />
      {usage && (
        <p className="atena-notice agents-usage" data-testid="atena-settings-usage">
          Neste mês ({usage.month}): <span className="atena-numeric">{usd(usage.spentMicroUsd)}</span> de{' '}
          <span className="atena-numeric">{usd(usage.capMicroUsd)}</span> · {usage.calls} chamadas.{' '}
          {usage.generative.available ? 'IA generativa disponível.' : usage.generative.reason}
        </p>
      )}
      <form className="record-form" onSubmit={submit}>
        <SwitchField
          label="Conversa generativa ligada"
          checked={draft.enabled}
          onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
        />
        <div className="task-plan-row">
          <label htmlFor="atena-model">
            Modelo
            <TextField id="atena-model" value={draft.model} maxLength={80} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder="identificador exato do provedor" />
          </label>
          <label htmlFor="atena-cap">
            Teto mensal (US$, até 20)
            <TextField id="atena-cap" inputMode="decimal" value={draft.cap} onChange={(e) => setDraft({ ...draft, cap: e.target.value })} />
          </label>
        </div>
        <div className="task-plan-row">
          <label htmlFor="atena-input-price">
            Entrada (US$ por 1 milhão de tokens)
            <TextField id="atena-input-price" inputMode="decimal" value={draft.input} onChange={(e) => setDraft({ ...draft, input: e.target.value })} />
          </label>
          <label htmlFor="atena-output-price">
            Saída (US$ por 1 milhão de tokens)
            <TextField id="atena-output-price" inputMode="decimal" value={draft.output} onChange={(e) => setDraft({ ...draft, output: e.target.value })} />
          </label>
        </div>
        <p className="guidance-note">
          Copie os preços da tabela oficial da OpenAI para o modelo escolhido; sem eles a Atena não faz chamadas. Antes de cada chamada, o custo máximo é reservado; ao atingir o teto, ela passa ao modo local. Confirme com o DPO o DPA e a transferência internacional antes de ligar.
        </p>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Configuração salva.</p>}
        <div className="actions">
          <Button type="submit" variant="primary" disabled={busy}>
            Salvar configuração
          </Button>
        </div>
      </form>
    </Surface>
  );
}

export function AgentsSettings() {
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Configurações / Agentes"
        title="Agentes"
        description="Acesso do operador Dot e limites da Atena. Cada ação de agente fica registrada com sua origem."
        actions={
          <Button asChild size="compact" variant="text">
            <Link to="/atividade?origem=dot">Ver ações do Dot</Link>
          </Button>
        }
      />
      <div className="assistance-main" data-testid="agents-settings">
        <DotAccess />
        <AtenaSettingsForm />
      </div>
    </>
  );
}
