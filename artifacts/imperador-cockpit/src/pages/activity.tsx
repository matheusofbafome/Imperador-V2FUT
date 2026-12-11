import { useState } from 'react';
import { Activity as ActivityIcon, Bot, Sparkles, User } from 'lucide-react';
import type { ActivityPage, OperationSource } from '@imperador/contracts';
import { useV1, useV1Query } from '@/lib/v1-context';
import { fmtDateTime } from '@/lib/v1-api';
import { Empty, ErrorState, PageHead, Skeleton } from '@/components/kit';
import { WeeklyReviewPanel } from '@/components/weekly-review';

const sourceLabel: Record<OperationSource, string> = { user: 'Você', atena: 'Atena', dot: 'Automação' };
const sourceIcon = { user: User, atena: Sparkles, dot: Bot };

function describe(type: string) {
  const [entity, verb] = type.split('.');
  const verbs: Record<string, string> = { created: 'criado', updated: 'atualizado', deleted: 'removido', completed: 'concluída', reopened: 'reaberta', progress_recorded: 'avanço registrado', started: 'iniciado', finished: 'encerrado', discarded: 'descartado', saved: 'salvo', dismissed: 'dispensado', snoozed: 'adiado', archived: 'arquivado', restored: 'restaurado', checked: 'checado', transitioned: 'transição', recorded: 'registrado', details_changed: 'detalhes alterados', converted: 'convertido', moved: 'movido', rescheduled: 'reagendado', cancelled: 'cancelado', settled: 'baixa registrada', scheduled: 'agendado', linked: 'vinculado', unlinked: 'desvinculado' };
  const entities: Record<string, string> = { task: 'Tarefa', project: 'Projeto', stage: 'Etapa', milestone: 'Marco', checklist: 'Checklist', followup: 'Acompanhamento', subject: 'Matéria', curriculum: 'Cronograma', studyProgram: 'Programa', treatment: 'Tratamento', calendar: 'Calendário', finance: 'Financeiro', notice: 'Aviso', focus: 'Foco', settings: 'Configurações', obligation: 'Obrigação', Obligation: 'Obrigação', projectNote: 'Nota de projeto', account: 'Conta', category: 'Categoria', budget: 'Orçamento', studySession: 'Sessão de estudo', studyReview: 'Revisão de estudo', studyActivity: 'Aula', automation: 'Automação', atena: 'Atena' };
  // Nomes técnicos sem tradução viram texto legível (sem camelCase nem sublinhados).
  const plain = (t: string) => t.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  const name = entities[entity ?? ''] ?? plain(entity ?? '');
  return `${name} · ${verbs[verb ?? ''] ?? plain(verb ?? '')}`;
}

export default function ActivityPageView() {
  const { scope } = useV1();
  const [tab, setTab] = useState<'audit' | 'review'>(() => new URLSearchParams(window.location.search).get('tab') === 'review' ? 'review' : 'audit');
  const [source, setSource] = useState<'all' | OperationSource>('all');
  const q = useV1Query<ActivityPage>(`/api/v1/activity?scope=${scope}&order=desc&limit=50`);
  const items = (q.data?.items ?? []).filter((i) => source === 'all' || (i.source ?? 'user') === source);

  return (
    <>
      <PageHead kicker="Sistema · Registros e resultados" title="Atividade" sub="Acompanhe os registros e escolha os próximos resultados." />
      <div className="c-tabs" role="group" aria-label="Vista de atividade">
        <button aria-pressed={tab === 'audit'} data-active={tab === 'audit'} onClick={() => setTab('audit')}>Histórico de comandos</button>
        <button aria-pressed={tab === 'review'} data-active={tab === 'review'} onClick={() => setTab('review')}>Revisão e metas</button>
      </div>
      {tab==='review'?<WeeklyReviewPanel key={scope}/>:<>
      <div className="c-toolbar">
        <div className="c-filter">
          {(['all', 'user', 'atena', 'dot'] as const).map((s) => (
            <button key={s} data-active={source === s} onClick={() => setSource(s)} data-testid={`filter-source-${s}`}>{s === 'all' ? 'Todas' : sourceLabel[s]}</button>
          ))}
        </div>
        <span className="c-panel-sub">REV {q.data?.revision ?? '—'}</span>
      </div>
      {q.isLoading ? <Skeleton rows={6} h={40} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : items.length === 0 ? (
        <Empty icon={<ActivityIcon size={18} />} title="Sem atividade registrada">Os comandos confirmados neste âmbito aparecerão aqui.</Empty>
      ) : (
        <div className="c-card c-pad c-timeline">
          {items.map((i) => {
            const src = (i.source ?? 'user') as OperationSource;
            const Icon = sourceIcon[src];
            return (
              <div className="c-tl-item" key={i.id} data-testid={`row-activity-${i.id}`}>
                <span className="c-tl-time">{fmtDateTime(i.occurredAt)}</span>
                <Icon size={14} color={src === 'atena' ? 'var(--mint)' : src === 'dot' ? 'var(--violet)' : 'var(--sky)'} />
                <div style={{ minWidth: 0 }}>
                  <div className="c-item-title">{i.record?.label ?? describe(i.type)}</div>
                  <div className="c-item-sub"><span className="c-mono">{describe(i.type)}</span> · {sourceLabel[src]} · rev {i.revision}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}</>}
    </>
  );
}
