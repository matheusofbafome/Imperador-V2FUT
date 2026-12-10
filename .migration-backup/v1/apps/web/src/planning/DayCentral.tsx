// Item 3 — Central Executiva: "Como será seu dia?" (uma verdade: lê /api/v1/day/overview).
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '@imperador/interface-engine/controls';
import { EngineGrid, SectionHeader, Skeleton, StatBlock, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from '../state';
import { FollowupCheckActions } from '../FollowupCheckActions';
import { RoutineQuickMarks } from '../routine/QuickMarks';
import { PlanningQuickActions, PriorityReason } from './central';
import {
  attentionLabels,
  capacityReasonLabels,
  capacityStateLabels,
  civilLabel,
  minutesLabel,
  usePolicy,
  useOverview,
} from './shared';

const weekdayNames = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const restDaysLabel = (days: readonly number[]) =>
  days.length ? `descanso: ${days.map((d) => weekdayNames[d]).join(', ')}` : 'sem dias de descanso';

export function DayCentral() {
  const { scope, save, blocked, state } = useApp();
  const { data: day, error } = useOverview(scope);
  const { data: stored } = usePolicy();
  if (error) return <Surface label="Como será seu dia?"><p role="alert">{error}</p></Surface>;
  if (!day) return <Surface label="Como será seu dia?"><Skeleton /></Surface>;
  const capacity = day.capacity;
  // ACO-03 / CEN-05: checagens que pedem decisão ficam na própria Central.
  const checks = (state?.followups ?? []).filter(
    (item) => item.status === 'active' && (item.activeTaskId || item.nextCheckDate <= day.day),
  );
  const foreignLabel = scope === 'pessoal' ? 'Ocupado — compromisso profissional' : 'Ocupado — compromisso pessoal';
  async function confirmReference() {
    if (!stored) return;
    await save({
      type: 'schedulingPolicy.save',
      scope: 'pessoal',
      expectedVersion: stored.version,
      policy: stored.reference,
    });
  }
  return (
    <section className="day-central" aria-label="Como será seu dia?">
      <Surface>
        <SectionHeader
          eyebrow={`Central executiva · ${civilLabel(day.day)}`}
          title="Como será seu dia?"
          description={
            day.rest
              ? 'Hoje é descanso. Nada é sugerido como próxima ação.'
              : day.nextAction
                ? `${day.nextAction.reason === 'focus' ? 'Em foco agora' : 'Próxima ação'}: ${day.nextAction.title}`
                : 'Nenhuma tarefa pede ação agora.'
          }
          actions={
            <div className="actions">
              {day.nextAction && !day.rest && <PlanningQuickActions taskId={day.nextAction.taskId} />}
              <Button asChild variant="secondary">
                <Link to="/planejar-dia">Planejar o dia</Link>
              </Button>
              {day.nextAction && !day.rest && (
                <Button asChild variant="secondary">
                  <Link to={`/tarefas/${day.nextAction.taskId}`}>Abrir próxima ação</Link>
                </Button>
              )}
              <Button asChild variant="text">
                <Link to="/calendario">
                  Calendário <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden />
                </Link>
              </Button>
            </div>
          }
        />
        {!day.policyConfigured && stored && (
          <div className="day-confirm" role="note">
            <p>
              A capacidade só é calculada depois que você confirmar sua rotina. Referência:{' '}
              {stored.reference.planningStart}–{stored.reference.planningEnd},{' '}
              {minutesLabel(stored.reference.workMinutes)} de trabalho entre{' '}
              {stored.reference.workWindowStart} e {stored.reference.workWindowEnd},{' '}
              {restDaysLabel(stored.reference.restDays)} ({stored.reference.timezone}).
            </p>
            <div className="actions">
              <Button variant="primary" disabled={blocked({ type: 'schedulingPolicy.save', scope: 'pessoal' })} onClick={() => void confirmReference()}>
                Confirmar referência
              </Button>
              <Button asChild variant="text">
                <Link to="/configuracoes/descanso-e-capacidade">Ajustar antes</Link>
              </Button>
            </div>
          </div>
        )}
        {capacity.reasons.length > 0 && (
          <ul className="day-reasons" aria-label="Motivos da capacidade">
            {capacity.reasons.map((reason) => (
              <li key={reason}>{capacityReasonLabels[reason]}</li>
            ))}
          </ul>
        )}
      </Surface>
      <EngineGrid variant="stats">
        <Surface>
          <StatBlock
            label="Capacidade"
            valueKind="text"
            value={capacityStateLabels[capacity.state]}
            detail={capacity.manualException ? 'Exceção manual de descanso nesta data' : undefined}
          />
        </Surface>
        <Surface>
          <StatBlock
            label="Livre daqui para frente"
            value={minutesLabel(capacity.freeMinutes)}
            detail={capacity.nowMinutes === null ? 'Janela menos horários marcados' : 'Só a janela que ainda resta hoje, menos horários marcados'}
          />
        </Surface>
        <Surface>
          <StatBlock
            label="Reservado"
            value={minutesLabel(capacity.reservedMinutes)}
            detail={`${minutesLabel(capacity.occupiedMinutes)} com horário · ${minutesLabel(capacity.unscheduledMinutes)} sem horário${capacity.workReserveBalance ? ` · ${minutesLabel(capacity.workReserveBalance)} de reserva de trabalho ainda sem alocação` : ''}`}
          />
        </Surface>
        <Surface>
          <StatBlock
            label={capacity.overloadMinutes > 0 ? 'Sobrecarga' : 'Ainda não alocado'}
            value={capacity.overloadMinutes > 0 ? minutesLabel(capacity.overloadMinutes) : `${capacity.estimateCertain ? '' : 'pelo menos '}${minutesLabel(capacity.unallocatedMinutes)}`}
            detail={
              capacity.estimateCertain
                ? scope === 'pessoal' ? `Reserva de trabalho ${minutesLabel(capacity.workMinutes)}, abatida pelo que já é profissional` : 'Sem reserva no Profissional'
                : `${capacity.unknownDurations + capacity.foreignUnknownDurations} item(ns) sem duração: estimativa, não certeza`
            }
          />
        </Surface>
        {capacity.foreignBusyMinutes + capacity.foreignUnscheduledMinutes > 0 && (
          <Surface>
            <StatBlock
              label={foreignLabel}
              value={minutesLabel(capacity.foreignBusyMinutes + capacity.foreignUnscheduledMinutes)}
              detail="Só o tempo é contado; o conteúdo continua no outro âmbito"
            />
          </Surface>
        )}
      </EngineGrid>
      <div className="day-columns">
        <Surface label="Prioridades do dia">
          <SectionHeader title="Prioridades" />
          {day.priorities.length ? (
            <ol className="day-list">
              {day.priorities.map((item) => (
                <li key={item.taskId}>
                  <Link to={`/tarefas/${item.taskId}`}>{item.title}</Link>
                  <PriorityReason reason={item.reason} />
                  <PlanningQuickActions taskId={item.taskId} />
                </li>
              ))}
            </ol>
          ) : (
            <p className="field-help">{day.rest ? 'Descanso: sem prioridades sugeridas.' : 'Sem tarefas abertas elegíveis.'}</p>
          )}
          {day.pendingTotal > day.priorities.length && (
            <Button asChild variant="text" size="compact">
              <Link to="/tarefas">Ver todas as pendências ({day.pendingTotal})</Link>
            </Button>
          )}
        </Surface>
        {day.studyReviews && (day.studyReviews.due > 0 || day.studyReviews.upcoming > 0) && (
          <Surface label="Revisões de estudo">
            <SectionHeader title="Revisões de estudo" />
            <p role="status">
              {day.studyReviews.due} vencida(s)
              {day.studyReviews.estimatedMinutes !== null &&
                ` · cerca de ${day.studyReviews.estimatedMinutes} min (estimativa de 30 s por cartão)`}
              {' · '}
              {day.studyReviews.upcoming} nos próximos {day.studyReviews.upcomingDays} dias.
            </p>
            <p className="field-help">Informação: não ocupa a capacidade do dia nem é compromisso com horário.</p>
            <Button asChild variant="text" size="compact">
              <Link to="/estudos">Abrir revisões</Link>
            </Button>
          </Surface>
        )}
        <Surface label="Pede atenção">
          <SectionHeader
            title="Pede atenção"
            actions={
              day.attention.some((item) => item.kind === 'needs_replan' || item.kind.startsWith('overdue')) ? (
                <Button asChild variant="text" size="compact">
                  <Link to="/replanejar">Replanejar</Link>
                </Button>
              ) : undefined
            }
          />
          {day.attention.length ? (
            <ul className="day-list">
              {day.attention.map((item) => (
                <li key={`${item.kind}-${item.taskId}`}>
                  <Link to={`/tarefas/${item.taskId}`}>{item.title}</Link>
                  <span className="field-help">{attentionLabels[item.kind]}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="field-help">Nada fora do lugar.</p>
          )}
        </Surface>
      </div>
      <RoutineQuickMarks />
      {checks.length > 0 && (
        <Surface label="Acompanhamentos">
          <SectionHeader title="Acompanhamentos" description="Decida a checagem aqui, sem abrir outra tela." />
          <ul className="day-list">
            {checks.map((item) => (
              <li key={item.id}>
                <Link to={`/tarefas/acompanhamentos/${item.id}`}>{item.title}</Link>
                <span className="field-help">{item.activeTaskId ? 'Checagem aberta' : `Próxima em ${civilLabel(item.nextCheckDate)}`}</span>
                <FollowupCheckActions followup={item} />
              </li>
            ))}
          </ul>
        </Surface>
      )}
    </section>
  );
}
