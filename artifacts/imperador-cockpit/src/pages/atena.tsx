import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Check, Send, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { AtenaConversation, AtenaUsage } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { fmtDateTime } from '@/lib/v1-api';
import { Empty, ErrorState, PageHead, Skeleton } from '@/components/kit';

const usd = (micro: number) => `US$ ${(micro / 1_000_000).toFixed(2)}`;
const suggestions = ['O que devo fazer agora?', 'Quais prazos vencem esta semana?', 'Crie uma tarefa para revisar o orçamento', 'Como está a minha capacidade hoje?'];

export default function Atena() {
  const { scope, post, pending } = useV1();
  const conv = useV1Query<AtenaConversation>(`/api/atena/messages?scope=${scope}`);
  const usage = useV1Query<AtenaUsage>(`/api/atena/usage`);
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const messages = [...(conv.data?.messages ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  const [sendError, setSendError] = useState<string | null>(null);
  // Mesmo texto reenviado após falha reutiliza a operação (idempotência); texto novo ou envio concluído gera outra.
  const attempt = useRef<{ text: string; id: string } | null>(null);
  // O texto só é limpo depois do envio confirmado; em falha ele volta ao campo com a mensagem do erro.
  const send = async (t = text) => {
    if (!t.trim()) return;
    setSendError(null);
    const clean = t.trim();
    if (!attempt.current || attempt.current.text !== clean) attempt.current = { text: clean, id: crypto.randomUUID() };
    const result = await post(`/api/atena/messages?scope=${scope}`, { operationId: attempt.current.id, text: clean }, undefined, {
      onError: (e) => { if (t !== text) setText(t); setSendError(e instanceof Error && e.message ? e.message : 'Não foi possível enviar a mensagem.'); },
    });
    if (result !== null) {
      attempt.current = null;
      if (t === text) setText('');
    }
  };

  const u = usage.data;
  return (
    <>
      <PageHead kicker="Sistema · Atena" title="Atena" sub="Assistente de contexto. Sugestões só viram registros com a sua confirmação." />
      <div className="c-split">
        <section className="c-card c-pad">
          {conv.isLoading ? <Skeleton rows={4} h={60} /> : conv.isError ? <ErrorState error={conv.error} onRetry={() => conv.refetch()} /> : (
            <div className="c-chat" data-testid="list-messages">
              {messages.length === 0 && (
                <Empty icon={<Sparkles size={18} />} title="Comece uma conversa">
                  A Atena lê apenas o âmbito {scope === 'pessoal' ? 'Pessoal' : 'Profissional'} e propõe ações que você confirma.
                </Empty>
              )}
              {messages.map((m) => (
                <div key={m.id} style={{ display: 'contents' }}>
                  <div className="c-bubble" data-who="me" data-testid={`text-message-${m.id}`}>{m.text}<small>{fmtDateTime(m.createdAt)}</small></div>
                  <div className="c-bubble" data-who="atena">
                    {m.status === 'pending' ? <span className="c-skel" style={{ display: 'block', width: 160, height: 12 }} /> : m.status === 'failed' ? 'Não foi possível responder agora.' : m.reply}
                    {m.notice && <small>{m.notice}</small>}
                    <small>{m.mode === 'generative' ? 'GENERATIVA' : 'MODO LOCAL'}{m.costMicroUsd ? ` · ${usd(m.costMicroUsd)}` : ''}</small>
                    {m.proposals.map((p) => (
                      <div className="c-proposal" key={p.id} style={{ marginTop: 10 }} data-testid={`card-proposal-${p.id}`}>
                        <div className="c-proposal-label"><Sparkles size={13} /> {p.summary}</div>
                        {p.details.map((d) => <div className="c-proposal-detail" key={d.label}><span>{d.label}</span><b>{d.value}</b></div>)}
                        {p.status === 'pending' ? (
                          <div className="c-proposal-actions">
                            <button className="c-primary c-sm" disabled={pending} onClick={() => void post(`/api/atena/proposals/${p.id}/accept?scope=${scope}`, {}, 'Proposta aceita e registrada.')} data-testid={`button-accept-${p.id}`}><Check size={12} /> Aceitar</button>
                            <button className="c-secondary c-sm" disabled={pending} onClick={() => void post(`/api/atena/proposals/${p.id}/dismiss?scope=${scope}`, {}, 'Proposta descartada.')} data-testid={`button-dismiss-${p.id}`}><X size={12} /> Descartar</button>
                          </div>
                        ) : (
                          <div className="c-sync">{p.status === 'accepted' ? <><Check size={11} /> Aceita {fmtDateTime(p.decidedAt)}</> : <><X size={11} /> Descartada</>}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              <div ref={endRef} />
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {suggestions.map((s) => <button key={s} className="c-secondary c-sm" onClick={() => void send(s)} disabled={pending}>{s}</button>)}
          </div>
          <form className="c-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <input className="c-input" value={text} onChange={(e) => { setText(e.target.value); if (sendError) setSendError(null); }} aria-label="Mensagem para a Atena" placeholder="Pergunte ou peça uma proposta..." data-testid="input-atena-message" />
            <button className="c-primary" type="submit" disabled={!text.trim() || pending} data-testid="button-send-message"><Send size={14} /> {pending ? 'Enviando…' : 'Enviar'}</button>
          </form>
          {sendError && <div role="alert" className="c-error" data-testid="atena-send-error">{sendError} Seu texto foi mantido; tente enviar de novo.</div>}
        </section>

        <aside style={{ display: 'grid', gap: 12 }}>
          <article className="c-card c-pad">
            <div className="c-inspector-head"><span className="c-atena-icon"><Sparkles size={15} /></span><div><strong>Uso do mês</strong><small>{u?.month ?? '—'}</small></div></div>
            {usage.isLoading ? <Skeleton rows={3} h={20} /> : u ? (
              <>
                <div className="c-kv"><span>Gasto</span><b className="c-mono" data-testid="text-atena-spent">{usd(u.spentMicroUsd)}</b></div>
                <div className="c-kv"><span>Teto</span><b className="c-mono">{usd(u.capMicroUsd)}</b></div>
                <div className="c-kv"><span>Chamadas</span><b className="c-mono">{u.calls}</b></div>
                <div className="c-progress-track" style={{ marginTop: 10 }}><div className="c-progress" style={{ width: `${Math.min(100, (u.spentMicroUsd / Math.max(1, u.capMicroUsd)) * 100)}%` }} /></div>
                <div className="c-sync"><span className="c-presence-dot" data-state={u.generative.available ? 'on' : 'off'} />{u.generative.available ? 'Modo generativo disponível' : u.generative.reason ?? 'Modo local'}</div>
                {!u.generative.available && (
                  <div role="status" className="c-sync c-sync-stack" data-testid="atena-unavailable">
                    <p style={{ margin: 0 }}>A IA generativa não está configurada neste ambiente. A Atena responde apenas em modo local, com resumos do que já existe. Nenhuma credencial é pedida aqui.</p>
                    <p style={{ margin: 0 }}>Isso é independente da agenda: o planejamento do dia usa a política de programação (janelas e pausas), que você ajusta separadamente.</p>
                    <Link href="/configuracoes" className="c-secondary c-sm">Abrir política de programação</Link>
                  </div>
                )}
              </>
            ) : null}
          </article>
          <article className="c-card c-pad">
            <div className="c-panel-heading"><ShieldCheck size={14} color="var(--mint)" /><h3>Como a Atena age</h3></div>
            <p style={{ color: 'var(--muted-c)', fontSize: 12.5, lineHeight: 1.6, margin: '8px 0 0' }}>Lê um resumo estruturado do âmbito atual. Propõe tarefas, acompanhamentos e replanejamentos. Nada é gravado sem o seu aceite, e cada aceite fica na Atividade com origem Atena.</p>
          </article>
        </aside>
      </div>
    </>
  );
}
