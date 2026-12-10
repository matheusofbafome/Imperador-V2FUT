// Item 5 — Conversa com a Atena por âmbito. O servidor monta o contexto autorizado e decide entre o modo
// generativo (OpenAI, teto mensal) e o local. Propostas só viram fatos após confirmação explícita.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { AtenaContext, AtenaConversation, AtenaMessage, AtenaProposal, AtenaUsage, Scope } from '@imperador/contracts';
import { Button, Disclosure, TextAreaField } from '@imperador/interface-engine/controls';
import { EmptyState, SectionHeader, Skeleton, Surface } from '@imperador/interface-engine/primitives';
import { messageOf, request } from '../api';
import { useApp } from '../state';

export const usd = (micro: number) =>
  `US$ ${(micro / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: micro && micro < 10_000 ? 4 : 2 })}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const kindLabel: Record<AtenaProposal['kind'], string> = {
  'task.create': 'Nova tarefa',
  'followup.create': 'Novo acompanhamento',
  'dayPlan.replan': 'Replanejamento do dia',
};
const statusLabel: Record<AtenaProposal['status'], string> = { pending: 'Aguardando sua decisão', accepted: 'Confirmada', dismissed: 'Descartada' };

/** Discreet usage indicator: accumulated monthly cost against the cap and the current mode. */
export function AtenaUsageIndicator({ usage, busy }: { usage: AtenaUsage | null; busy: boolean }) {
  if (!usage) return null;
  return (
    <p className="atena-usage" data-testid="atena-usage" aria-live="polite">
      <span className="atena-mode" data-mode={usage.generative.available ? 'generative' : 'local'}>
        {busy ? 'Processando…' : usage.generative.available ? 'IA generativa ativa' : 'Modo local — IA externa não ativa'}
      </span>
      <span className="atena-numeric atena-budget">
        {usd(usage.spentMicroUsd)} de {usd(usage.capMicroUsd)} em {usage.month}
      </span>
    </p>
  );
}

function ProposalCard({ proposal, scope, onDecided }: { proposal: AtenaProposal; scope: Scope; onDecided: (p: AtenaProposal) => void }) {
  const { session, refresh } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function decide(decision: 'accept' | 'dismiss') {
    setBusy(true);
    setError('');
    try {
      const result = await request<{ proposal: AtenaProposal }>(`/api/atena/proposals/${proposal.id}/${decision}?scope=${scope}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session!.csrfToken },
        body: '{}',
      });
      onDecided(result.proposal);
      if (decision === 'accept') await refresh();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="atena-proposal" data-testid="atena-proposal" data-status={proposal.status} aria-label={`Proposta: ${proposal.summary}`}>
      <header>
        <span className="eyebrow">{kindLabel[proposal.kind]} · proposta da Atena</span>
        <strong>{proposal.summary}</strong>
      </header>
      <dl className="management-values">
        {proposal.details.map((detail, index) => (
          <div key={`${detail.label}-${index}`} className="atena-detail">
            <dt>{detail.label}</dt>
            <dd>{detail.value}</dd>
          </div>
        ))}
      </dl>
      {error && <p role="alert">{error}</p>}
      {proposal.status === 'pending' ? (
        <div className="actions">
          <Button variant="primary" size="compact" disabled={busy} onClick={() => void decide('accept')}>
            Confirmar e gravar
          </Button>
          <Button variant="text" size="compact" disabled={busy} onClick={() => void decide('dismiss')}>
            Descartar
          </Button>
        </div>
      ) : (
        <p className="atena-decided">{statusLabel[proposal.status]}{proposal.status === 'accepted' ? ' · registrada com origem Atena' : ''}</p>
      )}
    </article>
  );
}

function Exchange({ message, onDecided }: { message: AtenaMessage; onDecided: (p: AtenaProposal) => void }) {
  return (
    <li className="atena-exchange" data-testid="atena-exchange">
      <p className="atena-user">
        <span className="engine-sr-only">Você: </span>
        {message.text}
      </p>
      <div className="atena-reply">
        <span className="eyebrow">
          Atena · {message.mode === 'generative' ? 'IA generativa' : message.mode === 'local' ? 'modo local' : 'processando'}
          {message.costMicroUsd > 0 && <span className="atena-numeric"> · {usd(message.costMicroUsd)}</span>}
        </span>
        {message.notice && <p className="atena-notice">{message.notice}</p>}
        <p>{message.reply ?? (message.status === 'pending' ? 'Processando…' : '')}</p>
        {message.proposals.map((proposal) => (
          <ProposalCard key={proposal.id} proposal={proposal} scope={message.scope} onDecided={onDecided} />
        ))}
      </div>
    </li>
  );
}

export function AtenaChat() {
  const { scope, session } = useApp();
  const [conversation, setConversation] = useState<AtenaConversation | null>(null);
  const [usage, setUsage] = useState<AtenaUsage | null>(null);
  const [context, setContext] = useState<AtenaContext | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Kept across a failed attempt so a retry replays the same operation instead of paying twice.
  const pendingOperation = useRef<{ id: string; text: string } | null>(null);
  const thread = useRef<HTMLOListElement>(null);
  const count = conversation?.messages.length ?? 0;
  useEffect(() => {
    // Keep the latest exchange in view when the history loads or grows.
    const node = thread.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [count]);
  const load = useCallback(async () => {
    try {
      const [nextConversation, nextUsage] = await Promise.all([
        request<AtenaConversation>(`/api/atena/messages?scope=${scope}`),
        request<AtenaUsage>('/api/atena/usage'),
      ]);
      if (nextConversation.scope === scope) setConversation(nextConversation);
      setUsage(nextUsage);
    } catch (cause) {
      setError(messageOf(cause));
    }
  }, [scope]);
  useEffect(() => {
    setConversation(null);
    setContext(null);
    pendingOperation.current = null;
    void load();
  }, [load]);
  function decided(proposal: AtenaProposal) {
    setConversation((current) =>
      current && {
        ...current,
        messages: current.messages.map((m) => ({ ...m, proposals: m.proposals.map((p) => (p.id === proposal.id ? proposal : p)) })),
      },
    );
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    if (pendingOperation.current?.text !== value) pendingOperation.current = { id: crypto.randomUUID(), text: value };
    setBusy(true);
    setError('');
    try {
      const message = await request<AtenaMessage>(
        `/api/atena/messages?scope=${scope}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session!.csrfToken },
          body: JSON.stringify({ operationId: pendingOperation.current.id, text: value }),
        },
        40_000,
      );
      pendingOperation.current = null;
      setText('');
      setConversation((current) =>
        current && message.scope === current.scope
          ? { ...current, messages: [...current.messages.filter((m) => m.id !== message.id), message] }
          : current,
      );
      setUsage(await request<AtenaUsage>('/api/atena/usage'));
    } catch (cause) {
      setError(`${messageOf(cause)} Ao tentar de novo com o mesmo texto, o pedido não é cobrado em dobro.`);
    } finally {
      setBusy(false);
    }
  }
  const [contextLoading, setContextLoading] = useState(false);
  async function showContext() {
    setContextLoading(true);
    try {
      setContext(await request<AtenaContext>(`/api/atena/context?scope=${scope}`));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setContextLoading(false);
    }
  }
  const scopeLabel = scope === 'pessoal' ? 'Pessoal' : 'Profissional';
  return (
    <Surface label="Conversa com a Atena">
      <SectionHeader
        eyebrow={`Conversa · âmbito ${scopeLabel}`}
        title="Converse com a Atena"
        description="Ela vê apenas um resumo do âmbito ativo e propõe ações para você confirmar. Nada é gravado sem a sua confirmação."
        actions={<AtenaUsageIndicator usage={usage} busy={busy} />}
      />
      {usage && !usage.generative.available && usage.generative.reason && (
        <p className="atena-notice" data-testid="atena-mode-reason">
          {usage.generative.reason} <Link to="/configuracoes/agentes">Configurações / Agentes</Link>
        </p>
      )}
      {!conversation ? (
        <Skeleton label="Carregando conversa…" />
      ) : conversation.messages.length === 0 ? (
        <div className="atena-empty">
          <EmptyState title="Nenhuma conversa neste âmbito" description="Pergunte sobre o seu dia ou peça, por exemplo: “Criar tarefa: Revisar orçamento até 2030-03-01”." />
          <div className="actions atena-suggestions" aria-label="Sugestões de pergunta">
            {['O que priorizo hoje?', 'Quais tarefas estão abertas?', 'Criar tarefa: '].map((suggestion) => (
              <Button key={suggestion} size="compact" onClick={() => { setText(suggestion); document.getElementById('atena-text')?.focus(); }}>
                {suggestion.trim()}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <ol ref={thread} className="atena-thread" tabIndex={0} aria-label={`Histórico da conversa · ${scopeLabel}`}>
          {conversation.messages.map((message) => (
            <Exchange key={message.id} message={message} onDecided={decided} />
          ))}
        </ol>
      )}
      <form className="atena-compose" onSubmit={send} aria-busy={busy}>
        <label htmlFor="atena-text">
          Mensagem
          <TextAreaField
            id="atena-text"
            value={text}
            maxLength={2000}
            rows={3}
            onChange={(event) => setText(event.target.value)}
            placeholder="Ex.: o que priorizo hoje?"
            aria-describedby="atena-privacy"
          />
        </label>
        <p id="atena-privacy" className="guidance-note">
          Não escreva dados de saúde, documentos ou informações de terceiros. Com a IA ligada, o texto e o resumo do âmbito vão ao provedor configurado.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="atena-context-panel">
          <Disclosure label="Contexto usado">
            <p className="field-help" role="status">
              {contextLoading
                ? 'Carregando o resumo…'
                : context
                  ? `Disponível · âmbito ${scopeLabel} · referente a ${context.today}`
                  : 'Não carregado · o servidor monta este resumo a cada mensagem.'}
            </p>
            {context && (
              <div className="atena-context" data-testid="atena-context">
                <p>
                  Incluído: {plural(context.tasks.length, 'tarefa aberta', 'tarefas abertas')}, {plural(context.projects.length, 'projeto', 'projetos')},{' '}
                  {plural(context.followups.active, 'acompanhamento ativo', 'acompanhamentos ativos')}.
                  {context.routine ? ` Rotina hoje: ${context.routine.doneToday}/${context.routine.plannedToday}.` : ''}
                </p>
                <p className="guidance-note">Fora do resumo: {context.excluded.join('; ')}.</p>
              </div>
            )}
            <div className="actions">
              <Button variant="text" size="compact" disabled={contextLoading} onClick={() => void showContext()}>
                {context ? 'Atualizar resumo' : 'Carregar resumo'}
              </Button>
            </div>
          </Disclosure>
        </div>
        <div className="actions atena-send">
          <Button type="submit" variant="primary" disabled={busy || !text.trim()} data-testid="atena-send">
            {busy ? 'Processando…' : 'Enviar'}
          </Button>
        </div>
      </form>
    </Surface>
  );
}
