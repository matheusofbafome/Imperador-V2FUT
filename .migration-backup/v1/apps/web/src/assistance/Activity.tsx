import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type {
  ActivityPage,
  ActivityEntry,
  DomainEvent,
  OperationSource,
} from '@imperador/contracts';
import { Button, SelectField } from '@imperador/interface-engine/controls';
import {
  DataGrid,
  EmptyState,
  SectionHeader,
  Skeleton,
  Surface,
} from '@imperador/interface-engine/primitives';
import { request, messageOf, RequestError } from '../api';
import { useApp } from '../state';
import { dateTime, PageTitle } from '../ui';

const eventLabels: Record<DomainEvent['type'], string> = {
  'knowledge.created': 'Fonte criada',
  'knowledge.annotation.saved': 'Anotação salva',
  'knowledge.annotation.deleted': 'Anotação removida',
  'knowledge.connected': 'Fonte conectada',
  'knowledge.disconnected': 'Conexão removida',
  'knowledge.shared': 'Fonte compartilhada com outro âmbito',
  'projectTemplate.saved': 'Molde de projeto guardado',
  'projectTemplate.deleted': 'Molde de projeto excluído',
  'studyReview.generated': 'Revisões geradas do estudado',
  'studySettings.saved': 'Preferências de revisão salvas',
  'healthFactor.created': 'Fator de saúde cadastrado',
  'healthFactor.updated': 'Fator de saúde editado',
  'healthFactor.archived': 'Fator de saúde arquivado',
  'healthFactor.restored': 'Fator de saúde restaurado',
  'healthFactorDay.recorded': 'Fator marcado no dia',
  'healthFactorDay.cleared': 'Marcação de fator removida',
  'healthFactorDay.batched': 'Fatores marcados em lote',
  'financeImport.confirmed': 'Extrato importado',
  'financeScenario.created': 'Cenário financeiro salvo',
  'financeScenario.deleted': 'Cenário financeiro excluído',
  'financeImport.undone': 'Lote de importação desfeito',
  'financeEntry.recorded': 'Lançamento direto registrado',
  'financeMovement.classified': 'Movimento classificado',
  'financeMovement.classifiedBatch': 'Movimentos classificados em lote',
  'financeRule.saved': 'Regra de categorização salva',
  'financeRule.deleted': 'Regra de categorização excluída',
  'financeCategory.seeded': 'Categorias iniciais adicionadas',
  'knowledge.file.attached': 'Arquivo anexado à fonte',
  'knowledge.file.trashed': 'Arquivo movido para a lixeira',
  'knowledge.file.restored': 'Arquivo restaurado',
  'knowledge.file.reading.saved': 'Ponto de leitura do arquivo salvo',
  'notice.snoozed': 'Aviso adiado',
  'notice.dismissed': 'Aviso dispensado',
  'noticeSettings.saved': 'Preferências de avisos salvas',
  'settings.updated': 'Configurações atualizadas',
  'project.discarded': 'Projeto excluído em cascata',
  'knowledge.configured': 'Fonte atualizada',
  'knowledge.documented': 'Estado documental registrado',
  'knowledge.reviewed': 'Fonte revisada',
  'knowledge.reading.saved': 'Ponto de leitura guardado',
  'knowledge.synced': 'Fontes atualizadas por seleção',
  'studyMaterial.created': 'Material criado',
  'studyMaterial.updated': 'Material atualizado',
  'studyMaterial.archived': 'Material arquivado',
  'studyMaterial.restored': 'Material restaurado',
  'studyMaterial.deleted': 'Material excluído',
  'studyCurriculum.created': 'Currículo criado',
  'studyCurriculum.updated': 'Currículo atualizado',
  'studyCurriculum.archived': 'Currículo arquivado',
  'studyCurriculum.restored': 'Currículo restaurado',
  'studyCurriculum.deleted': 'Currículo excluído',
  'studyEvaluation.created': 'Avaliação criada',
  'studyEvaluation.updated': 'Avaliação atualizada',
  'studyEvaluation.archived': 'Avaliação arquivada',
  'studyEvaluation.restored': 'Avaliação restaurada',
  'studyReview.created': 'Revisão criada',
  'studyReview.updated': 'Revisão atualizada',
  'studyReview.archived': 'Revisão arquivada',
  'studyReview.restored': 'Revisão restaurada',
  'studyCurriculum.content_updated': 'Conteúdo de currículo revisado',
  'studyCurriculum.replanned': 'Currículo replanejado',
  'studyCurriculum.undone': 'Replanejamento desfeito',
  'studyActivity.reported': 'Realização de conteúdo registrada',
  'studyActivity.scheduled': 'Atividade agendada no cronograma',
  'studySession.started': 'Sessão iniciada',
  'studySession.recorded': 'Estudo realizado registrado',
  'studySession.heartbeat': 'Medição de sessão confirmada',
  'studySession.paused': 'Sessão pausada',
  'studySession.resumed': 'Sessão retomada',
  'studySession.recovered': 'Sessão em recuperação',
  'schedulingPolicy.saved': 'Preferências de descanso e capacidade salvas',
  'dayPlan.replanned': 'Dia replanejado',
  'dayPlan.undone': 'Replanejamento desfeito',
  'healthCheckin.created': 'Registro de saúde adicionado',
  'healthCheckin.updated': 'Registro de saúde editado',
  'healthCheckin.deleted': 'Registro de saúde removido',
  'focus.started': 'Execução de foco ou lazer iniciada',
  'focus.transitioned': 'Execução alternou de segmento',
  'focus.heartbeat': 'Sinal da execução registrado',
  'focus.gap_confirmed': 'Intervalo sem sinal confirmado',
  'focus.reclassified': 'Trecho do foco corrigido',
  'focus.recorded': 'Tempo de foco registrado',
  'focus.finished': 'Execução finalizada',
  'focus.discarded': 'Execução descartada',
  'routine.created': 'Rotina criada',
  'routine.updated': 'Rotina atualizada',
  'routine.paused': 'Rotina pausada',
  'routine.resumed': 'Rotina retomada',
  'routine.archived': 'Rotina arquivada',
  'routine.restored': 'Rotina restaurada',
  'routineOccurrence.recorded': 'Ocorrência da rotina registrada',
  'routineOccurrence.postponed': 'Ocorrência da rotina adiada',
  'routineOccurrence.reset': 'Registro da rotina desfeito',
  'financeAccount.created': 'Conta financeira criada',
  'financeAccount.updated': 'Conta financeira atualizada',
  'financeAccount.archived': 'Conta financeira arquivada',
  'financeAccount.restored': 'Conta financeira restaurada',
  'financeCategory.created': 'Categoria financeira criada',
  'financeCategory.updated': 'Categoria financeira renomeada',
  'financeCategory.archived': 'Categoria financeira arquivada',
  'financeCategory.restored': 'Categoria financeira restaurada',
  'financeObligation.created': 'Título financeiro criado',
  'financeObligation.updated': 'Título financeiro atualizado',
  'financeObligation.cancelled': 'Título financeiro cancelado',
  'financeSeries.created': 'Série financeira criada',
  'financeSeries.future_cancelled': 'Ocorrências futuras da série canceladas',
  'financeSeries.future_adjusted': 'Ocorrências futuras da série ajustadas',
  'financeSettlement.recorded': 'Baixa registrada',
  'financeTransfer.recorded': 'Transferência registrada',
  'financeMovement.reversed': 'Movimento estornado',
  'financeBudget.saved': 'Orçamento salvo',
  'financeBudget.deleted': 'Orçamento removido',
  'studySession.recovery_confirmed': 'Intervalo de sessão confirmado',
  'studySession.finished': 'Sessão encerrada',
  'studySession.discarded': 'Sessão descartada',
  'studySession.corrected': 'Duração da sessão corrigida',
  'studySession.classified': 'Sessão classificada',
  'studyReview.state_changed': 'Situação da revisão alterada',
  'studyReview.recorded': 'Resposta de revisão registrada',

  'project.prepared': 'Projeto e preparação criados',
  'reference.created': 'Referência criada',
  'reference.updated': 'Referência atualizada',
  'reference.archived': 'Referência arquivada',
  'reference.restored': 'Referência restaurada',
  'reference.deleted': 'Referência excluída',
  'reference.linked': 'Referência vinculada',
  'reference.unlinked': 'Referência desvinculada',
  'subject.created': 'Matéria criada',
  'subject.updated': 'Matéria atualizada',
  'subject.archived': 'Matéria arquivada',
  'subject.restored': 'Matéria restaurada',
  'subject.deleted': 'Matéria excluída',
  'subject.project_linked': 'Matéria vinculada ao projeto',
  'subject.project_unlinked': 'Matéria desvinculada do projeto',
  'studyProgram.created': 'Programa de estudo criado',
  'studyProgram.updated': 'Programa de estudo atualizado',
  'studyProgram.state_changed': 'Situação do programa alterada',
  'studyProgram.archived': 'Programa de estudo arquivado',
  'studyProgram.restored': 'Programa de estudo restaurado',
  'studyProgram.deleted': 'Programa de estudo excluído',
  'task.study_linked': 'Vínculo de estudo atualizado',
  'project.configured': 'Organização do projeto atualizada',
  'project.completed': 'Projeto concluído',
  'project.reopened': 'Projeto reaberto',
  'project.archived': 'Projeto arquivado',
  'project.restored': 'Projeto restaurado',
  'project.relation_created': 'Relação de projeto criada',
  'project.relation_deleted': 'Relação de projeto removida',
  'project.structure_applied': 'Molde de estrutura aplicado',
  'task.state_changed': 'Situação da tarefa alterada',
  'task.details_changed': 'Prazo e horário atualizados',
  'task.archived': 'Tarefa arquivada',
  'task.restored': 'Tarefa restaurada',
  'checklist.created': 'Passo de checklist criado',
  'checklist.updated': 'Passo de checklist atualizado',
  'checklist.deleted': 'Passo de checklist removido',
  'checklist.converted': 'Passo convertido em subtarefa',
  'view.created': 'Vista salva',
  'view.updated': 'Vista atualizada',
  'view.deleted': 'Vista removida',
  'task.batch_applied': 'Lote aplicado',
  'task.batch_undone': 'Lote desfeito',
  'task.recurrence_set': 'Recorrência criada',
  'task.recurrence_updated': 'Recorrência alterada',
  'task.recurrence_paused': 'Recorrência pausada',
  'task.recurrence_resumed': 'Recorrência retomada',
  'task.recurrence_ended': 'Recorrência encerrada',
  'stage.created': 'Etapa criada',
  'stage.updated': 'Etapa atualizada',
  'stage.deleted': 'Etapa excluída',
  'stage.reordered': 'Etapa reordenada',
  'milestone.created': 'Marco criado',
  'milestone.updated': 'Marco atualizado',
  'milestone.deleted': 'Marco excluído',
  'followup.created': 'Acompanhamento criado',
  'followup.updated': 'Acompanhamento atualizado',
  'followup.deleted': 'Acompanhamento excluído',
  'followup.checked': 'Checagem decidida',
  'calendarEvent.created': 'Compromisso criado',
  'calendarEvent.updated': 'Compromisso atualizado',
  'calendarEvent.deleted': 'Compromisso excluído',
  'calendarImport.completed': 'Calendário importado',
  'dayPlan.scheduled': 'Proposta do planejador aceita',
  'project.created': 'Projeto criado',
  'project.updated': 'Projeto atualizado',
  'project.deleted': 'Projeto excluído',
  'project.reordered': 'Projeto reordenado',
  'task.created': 'Tarefa criada',
  'task.updated': 'Tarefa atualizada',
  'task.deleted': 'Tarefa excluída',
  'task.reordered': 'Tarefa reordenada',
  'task.moved': 'Tarefa movida',
  'task.reopened': 'Tarefa reaberta',
  'task.progress_recorded': 'Progresso registrado',
  'task.completed': 'Conclusão registrada',
  'activity.updated': 'Registro de progresso corrigido',
  'activity.deleted': 'Registro de progresso excluído',
};
const sourceLabels: Record<OperationSource, string> = { user: 'Você', atena: 'Atena', dot: 'Dot' };

function RecordLink({ event }: { event: ActivityEntry }) {
  const { state } = useApp();
  const resource = event.type.startsWith('reference.')
    ? state?.references.find((item) => item.id === event.entityId)
    : event.type.startsWith('subject.')
      ? state?.subjects.find((item) => item.id === event.entityId)
      : event.type.startsWith('studyProgram.')
        ? state?.studyPrograms.find((item) => item.id === event.entityId)
        : null;
  if (resource)
    return (
      <Link
        to={`/${event.type.startsWith('reference.') ? 'referencias' : event.type.startsWith('subject.') ? 'materias' : 'programas'}/${resource.id}`}
      >
        {'name' in resource ? resource.name : resource.title}
      </Link>
    );
  if (event.type.startsWith('view.')) return <Link to="/tarefas">Vistas de tarefas</Link>;
  if (event.type.startsWith('task.batch_')) return <Link to="/tarefas">Lote de tarefas</Link>;
  if (event.record)
    return (
      <Link
        to={`/${{ project: 'projetos', task: 'tarefas', followup: 'tarefas/acompanhamentos', reference: 'conhecimento/biblioteca', subject: 'estudos/materias', curriculum: 'estudos/curriculos', session: 'estudos/sessoes', evaluation: 'estudos/avaliacoes', review: 'estudos/revisoes' }[event.record.type]}/${event.record.id}`}
      >
        {event.record.label}
      </Link>
    );
  return (
    <span className="field-help">
      {event.type.startsWith('reference.')
        ? 'Referência'
        : event.type.startsWith('subject.')
          ? 'Matéria'
          : event.type.startsWith('studyProgram.')
            ? 'Programa de estudo'
            : event.type.startsWith('stage.')
              ? 'Etapa removida'
              : event.type.startsWith('milestone.')
                ? 'Marco removido'
                : event.type.startsWith('followup.')
                  ? 'Acompanhamento removido'
                  : event.type.startsWith('project.')
                    ? 'Projeto removido'
                    : event.type.startsWith('activity.')
                      ? 'Registro removido'
                      : 'Tarefa removida'}
    </span>
  );
}

function ActivityResults({ source }: { source: OperationSource | 'all' }) {
  const { scope, state, refresh, retryLoad, session } = useApp();
  const [data, setData] = useState<ActivityPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; cursor?: number; expired: boolean } | null>(
    null,
  );
  const [announcement, setAnnouncement] = useState('');
  const controller = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const knownRevision = useRef(state!.revision);
  knownRevision.current = state!.revision;
  const load = useCallback(
    async (cursor?: number) => {
      controller.current?.abort();
      const abort = new AbortController();
      controller.current = abort;
      const current = ++generation.current;
      setLoading(true);
      setError(null);
      const query = new URLSearchParams({ scope, order: 'desc', limit: '20' });
      if (source !== 'all') query.set('source', source);
      if (cursor !== undefined) query.set('before', String(cursor));
      try {
        const result = await request<ActivityPage>(`/api/v1/activity?${query}`, {
          signal: abort.signal,
        });
        if (current !== generation.current || abort.signal.aborted) return;
        // Navigation to a newly discovered record must see at least this revision too.
        if (result.revision > knownRevision.current) await refresh();
        if (current !== generation.current || abort.signal.aborted) return;
        setData((previous) => {
          if (cursor === undefined || !previous) return result;
          const ids = new Set(previous.items.map((item) => item.id));
          return {
            items: [...previous.items, ...result.items.filter((item) => !ids.has(item.id))],
            nextCursor: result.nextCursor,
            revision: previous.revision,
          };
        });
        setAnnouncement(
          cursor === undefined
            ? 'Atividade atualizada.'
            : `${result.items.length} registros anteriores carregados.`,
        );
      } catch (problem) {
        if (current !== generation.current || abort.signal.aborted) return;
        setError({
          message: messageOf(problem),
          cursor,
          expired: problem instanceof RequestError && problem.status === 401,
        });
      } finally {
        if (current === generation.current && !abort.signal.aborted) setLoading(false);
      }
    },
    [scope, source, refresh],
  );
  useEffect(() => {
    void load();
    return () => {
      ++generation.current;
      controller.current?.abort();
    };
  }, [load, session?.csrfToken]);
  const newer = data !== null && state!.revision > data.revision;
  return (
    <Surface label="Alterações confirmadas">
      <SectionHeader
        title="Alterações confirmadas"
        description="Mais recentes primeiro · horários de Madrid"
        actions={
          <Button
            variant="text"
            size="compact"
            disabled={loading}
            onClick={() => {
              void load();
            }}
          >
            Atualizar atividade
          </Button>
        }
      />
      <p className="engine-sr-only" role="status">
        {loading ? 'Carregando atividade…' : announcement}
      </p>
      {newer && (
        <p className="activity-update" role="status">
          O contexto mudou desde esta leitura. Atualize para conferir as alterações mais recentes.
        </p>
      )}
      {error && (
        <div className="error" role="alert">
          <p>
            {error.message} {data ? 'Os registros já carregados foram preservados.' : ''}
          </p>
          <Button
            variant="text"
            onClick={() => {
              if (error.expired) retryLoad();
              else void load(error.cursor);
            }}
          >
            Tentar novamente
          </Button>
        </div>
      )}
      {!data && loading ? (
        <Skeleton label="Consultando alterações salvas…" />
      ) : data?.items.length ? (
        <>
          <DataGrid
            caption="Histórico de alterações confirmadas"
            rows={data.items}
            rowKey={(event) => event.id}
            columns={[
              { key: 'event', label: 'Alteração', render: (event) => eventLabels[event.type] },
              {
                key: 'source',
                label: 'Origem',
                render: (event) =>
                  event.actorId === 'automation:followup'
                    ? 'Regra de acompanhamento'
                    : event.source
                      ? sourceLabels[event.source]
                      : 'Não informada',
              },
              {
                key: 'record',
                label: 'Registro atual',
                render: (event) => <RecordLink event={event} />,
              },
              {
                key: 'time',
                label: 'Quando',
                mono: true,
                render: (event) => (
                  <time dateTime={event.occurredAt}>{dateTime(event.occurredAt)}</time>
                ),
              },
            ]}
          />
          <div className="activity-footer">
            <p className="field-help">
              {data.items.length} registros carregados
              {data.nextCursor !== null ? ' · há registros anteriores' : ' · início do histórico'}
            </p>
            {data.nextCursor !== null && (
              <Button
                size="compact"
                disabled={loading}
                onClick={() => {
                  void load(data.nextCursor!);
                }}
              >
                Carregar anteriores
              </Button>
            )}
          </div>
        </>
      ) : data ? (
        <EmptyState
          title={
            source === 'all'
              ? 'Nenhuma alteração confirmada ainda'
              : `Nenhuma alteração de ${source === 'user' ? 'sua autoria' : sourceLabels[source]} neste contexto`
          }
          description="Este histórico aparece conforme os registros são salvos. A ausência de eventos não informa se uma integração externa está conectada."
        />
      ) : null}
      <p className="field-help">
        A origem identifica quem registrou a alteração. Uma operação do Dot não comprova execução
        humana. Nomes e links refletem os registros disponíveis agora.
      </p>
    </Surface>
  );
}

// ARQ-09: trilha de mutações (campos alterados, valor anterior/posterior, operação, autor/origem/agente).
// Valores de módulos sensíveis vêm redigidos pelo servidor; aqui nada é reexposto além do recebido.
interface AuditField {
  field: string;
  before: unknown;
  after: unknown;
}
interface AuditEntry {
  operationId: string;
  targetType: string;
  entityId: string;
  commandType: string;
  eventType: string;
  revision: number;
  occurredAt: string;
  source: OperationSource;
  actorId: string;
  projectId: string | null;
  changedFields: AuditField[];
  sensitive: boolean;
}
interface AuditPage {
  items: AuditEntry[];
  nextCursor: number | null;
}

function fieldValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

function AuditResults() {
  const { scope, session } = useApp();
  const [data, setData] = useState<AuditPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const load = useCallback(
    async (cursor?: number) => {
      controller.current?.abort();
      const abort = new AbortController();
      controller.current = abort;
      const current = ++generation.current;
      setLoading(true);
      setError(null);
      const query = new URLSearchParams({ scope, limit: '20' });
      if (cursor !== undefined) query.set('after', String(cursor));
      try {
        const result = await request<AuditPage>(`/api/activity/audit?${query}`, {
          signal: abort.signal,
        });
        if (current !== generation.current || abort.signal.aborted) return;
        setData((previous) => {
          if (cursor === undefined || !previous) return result;
          const ids = new Set(previous.items.map((item) => item.operationId));
          return {
            items: [...previous.items, ...result.items.filter((item) => !ids.has(item.operationId))],
            nextCursor: result.nextCursor,
          };
        });
      } catch (problem) {
        if (current !== generation.current || abort.signal.aborted) return;
        setError(messageOf(problem));
      } finally {
        if (current === generation.current && !abort.signal.aborted) setLoading(false);
      }
    },
    [scope],
  );
  useEffect(() => {
    void load();
    return () => {
      ++generation.current;
      controller.current?.abort();
    };
  }, [load, session?.csrfToken]);
  return (
    <Surface label="Auditoria de alterações">
      <SectionHeader
        title="Auditoria de alterações"
        description="Campos alterados, valor anterior e posterior, por operação. Dados sensíveis aparecem ocultos."
        actions={
          <Button variant="text" size="compact" disabled={loading} onClick={() => void load()}>
            Atualizar auditoria
          </Button>
        }
      />
      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          <Button variant="text" onClick={() => void load()}>
            Tentar novamente
          </Button>
        </div>
      )}
      {!data && loading ? (
        <Skeleton label="Consultando auditoria salva…" />
      ) : data?.items.length ? (
        <>
          <DataGrid
            caption="Trilha de auditoria de mutações"
            rows={data.items}
            rowKey={(entry) => entry.operationId}
            columns={[
              {
                key: 'time',
                label: 'Quando',
                mono: true,
                render: (entry) => <time dateTime={entry.occurredAt}>{dateTime(entry.occurredAt)}</time>,
              },
              { key: 'operation', label: 'Operação', render: (entry) => eventLabels[entry.eventType as DomainEvent['type']] ?? entry.commandType },
              { key: 'target', label: 'Tipo', mono: true, render: (entry) => entry.targetType },
              {
                key: 'fields',
                label: 'Campos alterados',
                render: (entry) =>
                  entry.changedFields.length ? (
                    <ul className="audit-fields">
                      {entry.changedFields.map((field) => (
                        <li key={field.field}>
                          <code>{field.field}</code>
                          <span className="field-help">
                            {fieldValue(field.before)} → {fieldValue(field.after)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="field-help">Sem campos de nível superior alterados.</span>
                  ),
              },
              {
                key: 'source',
                label: 'Origem',
                render: (entry) =>
                  entry.actorId === 'automation:followup' || entry.actorId === 'automation:study-program'
                    ? 'Regra automática'
                    : sourceLabels[entry.source],
              },
            ]}
          />
          <div className="activity-footer">
            <p className="field-help">
              {data.items.length} operações carregadas
              {data.nextCursor !== null ? ' · há operações anteriores' : ' · início da auditoria'}
            </p>
            {data.nextCursor !== null && (
              <Button size="compact" disabled={loading} onClick={() => void load(data.nextCursor!)}>
                Carregar anteriores
              </Button>
            )}
          </div>
        </>
      ) : data ? (
        <EmptyState
          title="Nenhuma auditoria registrada ainda"
          description="A trilha de mutações aparece conforme as operações são confirmadas, no contexto selecionado."
        />
      ) : null}
    </Surface>
  );
}

export function Activity() {
  const { scope } = useApp();
  const [params] = useSearchParams();
  const origin = params.get('origem');
  const [source, setSource] = useState<OperationSource | 'all'>(
    origin === 'dot' || origin === 'atena' || origin === 'user' ? origin : 'all',
  );
  return (
    <>
      <PageTitle
        eyebrow="Imperador / Atividade"
        title="Atividade"
        description="O que mudou nos seus projetos, tarefas e registros. Somente operações confirmadas, no contexto selecionado."
        actions={
          <label className="compact-field" htmlFor="activity-source">
            Origem
            <SelectField
              id="activity-source"
              aria-label="Filtrar origem"
              size="compact"
              value={source}
              onValueChange={(value) => setSource(value as OperationSource | 'all')}
              options={[
                { value: 'all', label: 'Todas as origens' },
                { value: 'user', label: 'Você' },
                { value: 'dot', label: 'Dot' },
                { value: 'atena', label: 'Atena' },
              ]}
            />
          </label>
        }
      />
      <ActivityResults key={`${scope}:${source}`} source={source} />
      <AuditResults key={`audit:${scope}`} />
    </>
  );
}
