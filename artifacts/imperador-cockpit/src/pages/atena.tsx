import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Check, Send, ShieldCheck, Sparkles, X } from 'lucide-react';
import { Alert, AlertDescription } from '@workspace/imperador-design-system/components/ui/alert';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@workspace/imperador-design-system/components/ui/card';
import { Input } from '@workspace/imperador-design-system/components/ui/input';
import { Progress } from '@workspace/imperador-design-system/components/ui/progress';
import { Separator } from '@workspace/imperador-design-system/components/ui/separator';
import { Skeleton as UiSkeleton } from '@workspace/imperador-design-system/components/ui/skeleton';
import { cn } from '@workspace/imperador-design-system/lib/utils';
import type { AtenaConversation, AtenaUsage } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { fmtDateTime, fmtMonth } from '@/lib/v1-api';
import { formatFinanceMoney } from '@/lib/finance-money';
import { Empty, ErrorState, PageHead, Skeleton, ToneBadge } from '@/components/kit';

const usd = (micro: number) => formatFinanceMoney(Math.round(micro / 10_000), 'USD');
const suggestions = [
  'O que devo fazer agora?',
  'Quais prazos vencem esta semana?',
  'Crie uma tarefa para revisar o orçamento',
  'Como está a minha capacidade hoje?',
];

export default function Atena() {
  const { scope, post, pending } = useV1();
  const conv = useV1Query<AtenaConversation>(`/api/atena/messages?scope=${scope}`);
  const usage = useV1Query<AtenaUsage>(`/api/atena/usage`);
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const messages = [...(conv.data?.messages ?? [])].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );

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
    if (!attempt.current || attempt.current.text !== clean) {
      attempt.current = { text: clean, id: crypto.randomUUID() };
    }
    const result = await post(
      `/api/atena/messages?scope=${scope}`,
      { operationId: attempt.current.id, text: clean },
      undefined,
      {
        onError: (e) => {
          if (t !== text) setText(t);
          setSendError(
            e instanceof Error && e.message
              ? e.message
              : 'Não foi possível enviar a mensagem.',
          );
        },
      },
    );
    if (result !== null) {
      attempt.current = null;
      if (t === text) setText('');
    }
  };

  const u = usage.data;
  const usagePercent = u
    ? Math.min(100, (u.spentMicroUsd / Math.max(1, u.capMicroUsd)) * 100)
    : 0;

  return (
    <div className="space-y-5">
      <PageHead
        kicker="Sistema · Atena"
        title="Atena"
        sub="Assistente de contexto. Sugestões só viram registros com a sua confirmação."
      />

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="min-w-0 border-border bg-card">
          <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
            {conv.isLoading ? (
              <Skeleton rows={4} h={60} />
            ) : conv.isError ? (
              <ErrorState error={conv.error} onRetry={() => conv.refetch()} />
            ) : (
              <div
                className="flex max-h-[60vh] min-h-[280px] flex-col gap-3 overflow-y-auto pr-1"
                data-testid="list-messages"
              >
                {messages.length === 0 && (
                  <Empty icon={<Sparkles className="h-4 w-4" />} title="Comece uma conversa">
                    A Atena lê apenas o âmbito {scope === 'pessoal' ? 'Pessoal' : 'Profissional'} e
                    propõe ações que você confirma.
                  </Empty>
                )}

                {messages.map((m) => (
                  <div key={m.id} className="contents">
                    <div
                      className="ml-auto max-w-[85%] rounded-xl border border-primary/25 bg-primary/10 px-3.5 py-2.5 text-sm leading-relaxed text-foreground whitespace-pre-wrap break-words"
                      data-who="me"
                      data-testid={`text-message-${m.id}`}
                    >
                      <div>{m.text}</div>
                      <div className="mt-1.5 font-mono text-label tracking-compact text-muted-foreground">
                        {fmtDateTime(m.createdAt)}
                      </div>
                    </div>

                    <div
                      className="mr-auto max-w-[88%] rounded-xl border border-border bg-muted/40 px-3.5 py-3 text-sm leading-relaxed text-foreground whitespace-pre-wrap break-words"
                      data-who="atena"
                    >
                      {m.status === 'pending' ? (
                        <UiSkeleton className="h-3.5 w-44 rounded" />
                      ) : m.status === 'failed' ? (
                        <span className="text-destructive">Não foi possível responder agora.</span>
                      ) : (
                        <div>{m.reply}</div>
                      )}

                      {m.notice ? (
                        <p className="mt-2 text-xs text-muted-foreground">{m.notice}</p>
                      ) : null}

                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <ToneBadge tone={m.mode === 'generative' ? 'violet' : 'neutral'}>
                          {m.mode === 'generative' ? 'Generativa' : 'Modo local'}
                        </ToneBadge>
                        {m.costMicroUsd ? (
                          <span className="font-mono text-micro tabular-nums text-muted-foreground">
                            {usd(m.costMicroUsd)}
                          </span>
                        ) : null}
                      </div>

                      {m.proposals.length > 0 ? (
                        <div className="mt-3 grid gap-2.5">
                          {m.proposals.map((p) => (
                            <div
                              key={p.id}
                              className="rounded-lg border-l-2 border-chart-2/40 bg-chart-2/5 p-3"
                              data-testid={`card-proposal-${p.id}`}
                            >
                              <div className="flex items-start gap-2 text-xs font-semibold text-foreground">
                                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-chart-2" />
                                <span className="break-words">{p.summary}</span>
                              </div>

                              {p.details.length > 0 ? (
                                <div className="mt-2.5 divide-y divide-border/70 border-t border-border/70">
                                  {p.details.map((d) => (
                                    <div
                                      key={d.label}
                                      className="flex items-baseline justify-between gap-3 py-1.5 text-xs"
                                    >
                                      <span className="text-muted-foreground">{d.label}</span>
                                      <span className="text-right font-medium text-foreground break-words">
                                        {d.value}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : null}

                              {p.status === 'pending' ? (
                                <div className="mt-3 flex flex-wrap gap-2">
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-8 flex-1"
                                    disabled={pending}
                                    onClick={() =>
                                      void post(
                                        `/api/atena/proposals/${p.id}/accept?scope=${scope}`,
                                        {},
                                        'Proposta aceita e registrada.',
                                      )
                                    }
                                    data-testid={`button-accept-${p.id}`}
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    Aceitar
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 flex-1"
                                    disabled={pending}
                                    onClick={() =>
                                      void post(
                                        `/api/atena/proposals/${p.id}/dismiss?scope=${scope}`,
                                        {},
                                        'Proposta descartada.',
                                      )
                                    }
                                    data-testid={`button-dismiss-${p.id}`}
                                  >
                                    <X className="h-3.5 w-3.5" />
                                    Descartar
                                  </Button>
                                </div>
                              ) : (
                                <div className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                  {p.status === 'accepted' ? (
                                    <>
                                      <Check className="h-3.5 w-3.5 text-chart-2" />
                                      <span>Aceita {fmtDateTime(p.decidedAt)}</span>
                                    </>
                                  ) : (
                                    <>
                                      <X className="h-3.5 w-3.5 text-muted-foreground" />
                                      <span>Descartada</span>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
                <div ref={endRef} />
              </div>
            )}

            <Separator />

            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <Button
                  key={s}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-auto min-h-8 whitespace-normal py-1.5 text-left text-xs font-medium"
                  onClick={() => void send(s)}
                  disabled={pending}
                >
                  {s}
                </Button>
              ))}
            </div>

            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <Input
                className="min-w-0 flex-1"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (sendError) setSendError(null);
                }}
                aria-label="Mensagem para a Atena"
                placeholder="Pergunte ou peça uma proposta..."
                data-testid="input-atena-message"
              />
              <Button
                type="submit"
                className="shrink-0"
                disabled={!text.trim() || pending}
                data-testid="button-send-message"
              >
                <Send className="h-3.5 w-3.5" />
                {pending ? 'Enviando…' : 'Enviar'}
              </Button>
            </form>

            {sendError ? (
              <Alert variant="destructive" role="alert" data-testid="atena-send-error">
                <AlertDescription className="text-xs">
                  {sendError} Seu texto foi mantido; tente enviar de novo.
                </AlertDescription>
              </Alert>
            ) : null}
          </CardContent>
        </Card>

        <aside className="grid min-w-0 gap-4">
          <Card className="border-border bg-card">
            <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-chart-2/30 bg-chart-2/10 text-chart-2">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <CardTitle className="text-sm font-semibold text-foreground">Uso do mês</CardTitle>
                <p className="font-mono text-label uppercase tracking-overline text-muted-foreground">
                  {fmtMonth(u?.month)}
                </p>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
              {usage.isLoading ? (
                <Skeleton rows={3} h={20} />
              ) : u ? (
                <>
                  <div className="divide-y divide-border text-xs">
                    <div className="flex items-center justify-between gap-2 py-2">
                      <span className="text-muted-foreground">Gasto</span>
                      <strong
                        className="font-mono font-semibold tabular-nums text-foreground"
                        data-testid="text-atena-spent"
                      >
                        {usd(u.spentMicroUsd)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-2">
                      <span className="text-muted-foreground">Teto</span>
                      <strong className="font-mono font-semibold tabular-nums text-foreground">
                        {usd(u.capMicroUsd)}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-2 py-2">
                      <span className="text-muted-foreground">Chamadas</span>
                      <strong className="font-mono font-semibold tabular-nums text-foreground">
                        {u.calls}
                      </strong>
                    </div>
                  </div>

                  <Progress value={usagePercent} className="h-1.5" />

                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        u.generative.available ? 'bg-chart-2' : 'bg-destructive',
                      )}
                    />
                    <span className="break-words">
                      {u.generative.available
                        ? 'Modo generativo disponível'
                        : u.generative.reason ?? 'Modo local'}
                    </span>
                  </div>

                  {!u.generative.available ? (
                    <div
                      role="status"
                      className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground"
                      data-testid="atena-unavailable"
                    >
                      <p>
                        A IA generativa não está configurada neste ambiente. A Atena responde apenas
                        em modo local, com resumos do que já existe. Nenhuma credencial é pedida
                        aqui.
                      </p>
                      <p>
                        Isso é independente da agenda: o planejamento do dia usa a política de
                        programação (janelas e pausas), que você ajusta separadamente.
                      </p>
                      <Button asChild variant="outline" size="sm" className="mt-1 h-8 w-full">
                        <Link href="/configuracoes">Abrir política de programação</Link>
                      </Button>
                    </div>
                  ) : null}
                </>
              ) : null}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-chart-2" />
              <CardTitle className="text-sm font-semibold text-foreground">
                Como a Atena age
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-xs leading-relaxed text-muted-foreground">
                Lê um resumo estruturado do âmbito atual. Propõe tarefas, acompanhamentos e
                replanejamentos. Nada é gravado sem o seu aceite, e cada aceite fica na Atividade
                com origem Atena.
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
