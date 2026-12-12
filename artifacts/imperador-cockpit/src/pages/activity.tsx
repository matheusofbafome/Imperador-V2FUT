import { useState } from 'react';
import { Activity as ActivityIcon, Bot, Sparkles, User } from 'lucide-react';
import { Button } from '@workspace/imperador-design-system/components/ui/button';
import { Card, CardContent } from '@workspace/imperador-design-system/components/ui/card';
import { cn } from '@workspace/imperador-design-system/lib/utils';
import type { ActivityPage, OperationSource } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { fmtDateTime } from '@/lib/v1-api';
import { Empty, ErrorState, PageHead, Skeleton, ToneBadge, type Tone } from '@/components/kit';
import { WeeklyReviewPanel } from '@/components/weekly-review';

const sourceLabel: Record<OperationSource, string> = {
  user: 'Você',
  atena: 'Atena',
  dot: 'Automação',
};
const sourceIcon = { user: User, atena: Sparkles, dot: Bot };
const sourceTone: Record<OperationSource, Tone> = {
  user: 'sky',
  atena: 'mint',
  dot: 'violet',
};
const sourceIconColor: Record<OperationSource, string> = {
  user: 'text-chart-4',
  atena: 'text-chart-2',
  dot: 'text-primary',
};

function describe(type: string) {
  const [entity, verb] = type.split('.');
  const verbs: Record<string, string> = {
    created: 'criado',
    updated: 'atualizado',
    deleted: 'removido',
    completed: 'concluída',
    reopened: 'reaberta',
    progress_recorded: 'avanço registrado',
    started: 'iniciado',
    finished: 'encerrado',
    discarded: 'descartado',
    saved: 'salvo',
    dismissed: 'dispensado',
    snoozed: 'adiado',
    archived: 'arquivado',
    restored: 'restaurado',
    checked: 'checado',
    transitioned: 'transição',
    recorded: 'registrado',
    details_changed: 'detalhes alterados',
    converted: 'convertido',
    moved: 'movido',
    rescheduled: 'reagendado',
    cancelled: 'cancelado',
    settled: 'baixa registrada',
    scheduled: 'agendado',
    linked: 'vinculado',
    unlinked: 'desvinculado',
  };
  const entities: Record<string, string> = {
    task: 'Tarefa',
    project: 'Projeto',
    stage: 'Etapa',
    milestone: 'Marco',
    checklist: 'Checklist',
    followup: 'Acompanhamento',
    subject: 'Matéria',
    curriculum: 'Cronograma',
    studyProgram: 'Programa',
    treatment: 'Tratamento',
    calendar: 'Calendário',
    finance: 'Financeiro',
    notice: 'Aviso',
    focus: 'Foco',
    settings: 'Configurações',
    obligation: 'Obrigação',
    Obligation: 'Obrigação',
    projectNote: 'Nota de projeto',
    account: 'Conta',
    category: 'Categoria',
    budget: 'Orçamento',
    studySession: 'Sessão de estudo',
    studyReview: 'Revisão de estudo',
    studyActivity: 'Aula',
    automation: 'Automação',
    atena: 'Atena',
  };
  // Nomes técnicos sem tradução viram texto legível (sem camelCase nem sublinhados).
  const plain = (t: string) =>
    t
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/_/g, ' ')
      .toLowerCase();
  const name = entities[entity ?? ''] ?? plain(entity ?? '');
  return `${name} · ${verbs[verb ?? ''] ?? plain(verb ?? '')}`;
}

export default function ActivityPageView() {
  const { scope } = useV1();
  const [tab, setTab] = useState<'audit' | 'review'>(() =>
    new URLSearchParams(window.location.search).get('tab') === 'review' ? 'review' : 'audit',
  );
  const [source, setSource] = useState<'all' | OperationSource>('all');
  const q = useV1Query<ActivityPage>(`/api/v1/activity?scope=${scope}&order=desc&limit=50`);
  const items = (q.data?.items ?? []).filter(
    (i) => source === 'all' || (i.source ?? 'user') === source,
  );

  return (
    <div className="space-y-5">
      <PageHead
        kicker="Sistema · Registros e resultados"
        title="Atividade"
        sub="Acompanhe os registros e escolha os próximos resultados."
      />

      <div
        className="flex flex-wrap items-center gap-1 border-b border-border"
        role="group"
        aria-label="Vista de atividade"
      >
        {(
          [
            ['audit', 'Histórico de comandos'],
            ['review', 'Revisão e metas'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={tab === value}
            data-active={tab === value}
            onClick={() => setTab(value)}
            className={cn(
              '-mb-px border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors',
              tab === value
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'review' ? (
        <WeeklyReviewPanel key={scope} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/50 p-1"
              role="group"
              aria-label="Filtrar por origem"
            >
              {(['all', 'user', 'atena', 'dot'] as const).map((s) => (
                <Button
                  key={s}
                  type="button"
                  variant={source === s ? 'secondary' : 'ghost'}
                  size="sm"
                  data-active={source === s}
                  onClick={() => setSource(s)}
                  data-testid={`filter-source-${s}`}
                  className={cn(
                    'h-8 px-3 text-xs font-medium',
                    source === s
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {s === 'all' ? 'Todas' : sourceLabel[s]}
                </Button>
              ))}
            </div>

            <ToneBadge tone="neutral">REV {q.data?.revision ?? '—'}</ToneBadge>
          </div>

          {q.isLoading ? (
            <Skeleton rows={6} h={48} />
          ) : q.isError ? (
            <ErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : items.length === 0 ? (
            <Empty icon={<ActivityIcon className="h-4 w-4" />} title="Sem atividade registrada">
              Os comandos confirmados neste âmbito aparecerão aqui.
            </Empty>
          ) : (
            <Card className="border-border bg-card">
              <CardContent className="divide-y divide-border p-0">
                {items.map((i) => {
                  const src = (i.source ?? 'user') as OperationSource;
                  const Icon = sourceIcon[src];
                  return (
                    <div
                      key={i.id}
                      className="grid grid-cols-1 items-start gap-2 px-4 py-3 sm:grid-cols-[148px_20px_minmax(0,1fr)] sm:gap-3"
                      data-testid={`row-activity-${i.id}`}
                    >
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground sm:pt-0.5">
                        {fmtDateTime(i.occurredAt)}
                      </span>
                      <Icon
                        className={cn('hidden h-4 w-4 sm:mt-0.5 sm:block', sourceIconColor[src])}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold leading-snug text-foreground break-words">
                            {i.record?.label ?? describe(i.type)}
                          </span>
                          <ToneBadge tone={sourceTone[src]}>{sourceLabel[src]}</ToneBadge>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                          <span className="font-mono text-[11px]">{describe(i.type)}</span>
                          <span>·</span>
                          <span className="font-mono text-[11px] tabular-nums">
                            rev {i.revision}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
