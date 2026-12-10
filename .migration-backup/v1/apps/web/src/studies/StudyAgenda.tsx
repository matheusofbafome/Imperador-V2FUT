import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { StudyAgenda, StudyAgendaItem, StudyScheduleWarning } from '@imperador/contracts';
import { Button } from '@imperador/interface-engine/controls';
import { EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { QuickStudyStart, type StartContext } from './StudySession';

const WEEKDAYS = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const civil = (date: string) => {
  const [, month, day] = date.split('-');
  return `${day}/${month}`;
};

type AgendaAction =
  | { to: string; label: string; context?: undefined }
  | { to?: undefined; label: string; context: StartContext };

/** 1 clique: iniciar estudo da agenda cria a sessão direto (QuickStudyStart), sem formulário nem tópico obrigatório. */
function ActionButton({ action: item, size }: { action: AgendaAction; size?: 'compact' }) {
  if (item.context) return <QuickStudyStart context={item.context} label={item.label} size={size} />;
  return (
    <Button asChild size={size} variant="primary">
      <Link to={item.to}>{item.label}</Link>
    </Button>
  );
}

function action(item: StudyAgendaItem): AgendaAction | null {
  if (item.kind === 'review') return { to: '/estudos/revisoes/hoje', label: 'Revisar agora' };
  if (item.kind === 'session' && item.sessionId)
    return { to: `/estudos/sessoes/${item.sessionId}`, label: 'Retomar sessão agora' };
  if (item.kind === 'session' && item.taskId)
    return {
      context: { subjectId: item.subjectId, taskId: item.taskId, topic: item.title },
      label: 'Iniciar sessão agora',
    };
  if (item.kind === 'session' && item.programId)
    return { context: { subjectId: item.subjectId, topic: item.title }, label: 'Iniciar sessão agora' };
  if (item.kind === 'block')
    return {
      context: { subjectId: item.subjectId, blockId: item.blockId, topic: item.title },
      label: 'Iniciar sessão agora',
    };
  if (item.kind === 'plan')
    return {
      context: { subjectId: item.subjectId, topic: `Estudo de ${item.subjectName}` },
      label: 'Iniciar sessão agora',
    };
  return null;
}

function DayColumn({
  date,
  restDay,
  items,
}: {
  date: string;
  restDay: boolean;
  items: StudyAgendaItem[];
}) {
  return (
    <div className="study-agenda-day">
      <SectionHeader
        title={`${WEEKDAYS[weekday(date)]} · ${civil(date)}`}
        description={restDay ? 'Descanso pela sua política.' : undefined}
      />
      {items.length ? (
        <ul className="study-agenda-list">
          {items.map((item) => {
            const actionItem = action(item);
            return (
              <li key={`${item.kind}:${item.id}`} className="study-agenda-item">
                <div className="study-agenda-copy">
                  <div className="study-agenda-title">
                    <strong>{item.title}</strong>
                    {item.subjectId && <span className="field-help">{item.subjectName}</span>}
                  </div>
                  <span className="mono study-agenda-meta">
                    {item.time ?? 'sem horário'}
                    {item.minutes != null ? ` · ${item.minutes} min` : ''}
                  </span>
                </div>
                {actionItem && (
                  <ActionButton action={actionItem} size="compact" />
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          title={restDay ? 'Dia de descanso' : 'Nada previsto'}
          description={
            restDay
              ? 'As revisões aparecem no próximo dia útil.'
              : 'Comece uma sessão livre ou consulte o cronograma.'
          }
        />
      )}
    </div>
  );
}

type View = 'now' | 'today' | 'tomorrow' | 'week' | 'future';
const views: Array<[View, string]> = [
  ['now', 'Agora'],
  ['today', 'Hoje'],
  ['tomorrow', 'Amanhã'],
  ['week', 'Semana'],
  ['future', 'Planejamento futuro'],
];
export function StudyAgendaPanel({
  agenda,
  warnings,
  dueReviews = 0,
  nextReviewAt = null,
}: {
  agenda?: StudyAgenda;
  warnings?: StudyScheduleWarning[];
  dueReviews?: number;
  nextReviewAt?: string | null;
}) {
  const [view, setView] = useState<View>('now');
  const next = agenda?.today.items.find((item) => item.kind !== 'review') ?? null,
    nextAction = next ? action(next) : null;
  return (
    <>
      {agenda && (
        <Surface label="Planejamento de estudos">
          <SectionHeader
            title="O que estudar"
            description="Sessões, revisões FSRS e blocos previstos para o seu cronograma."
          />
          <span className="study-duration-chips" role="group" aria-label="Visão do planejamento">
            {views.map(([value, label]) => (
              <Button
                key={value}
                size="compact"
                variant="text"
                aria-pressed={view === value}
                onClick={() => setView(value)}
              >
                {label}
              </Button>
            ))}
          </span>
          {view === 'now' && (
            <div className="study-agenda-now">
              <p>
                {next
                  ? `Próxima ação: ${next.title}${next.minutes != null ? ` (${next.minutes} min)` : ''}.`
                  : 'Nada planejado para agora. Você pode estudar livremente.'}
              </p>
              <div className="actions">
                {nextAction ? (
                  <ActionButton action={nextAction} />
                ) : (
                  <QuickStudyStart />
                )}
                <Button asChild>
                  <Link to="/estudos/revisoes/hoje">
                    {dueReviews > 0
                      ? `Revisar (${dueReviews})`
                      : nextReviewAt
                        ? `Próxima revisão às ${new Date(nextReviewAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                        : 'Revisões'}
                  </Link>
                </Button>
              </div>
            </div>
          )}
          {view === 'today' && (
            <DayColumn
              date={agenda.today.date}
              restDay={agenda.today.restDay}
              items={agenda.today.items}
            />
          )}
          {view === 'tomorrow' && (
            <DayColumn
              date={agenda.tomorrow.date}
              restDay={agenda.tomorrow.restDay}
              items={agenda.tomorrow.items}
            />
          )}
          {view === 'week' && (
            <div className="study-agenda-days">
              {(agenda.week ?? [agenda.today, agenda.tomorrow]).map((day) => (
                <DayColumn key={day.date} date={day.date} restDay={day.restDay} items={day.items} />
              ))}
            </div>
          )}
          {view === 'future' && (
            <div className="actions">
              <p className="field-help">
                Além desta semana, planeje por currículo, programa ou cronograma.
              </p>
              <Button asChild>
                <Link to="/estudos/cronograma">Cronograma</Link>
              </Button>
              <Button asChild>
                <Link to="/estudos/curriculos">Currículos</Link>
              </Button>
              <Button asChild variant="text">
                <Link to="/estudos/programas">Programas</Link>
              </Button>
            </div>
          )}
        </Surface>
      )}
      {warnings && warnings.length > 0 && (
        <Surface label="Avisos de horário">
          <SectionHeader
            title="Avisos de horário"
            description="Informativo: reservas de programa ainda não materializadas não bloqueiam a gravação."
          />
          <ul className="study-agenda-warnings" role="status">
            {warnings.map((warning, index) => (
              <li key={`${warning.kind}:${warning.date}:${index}`} className="study-record">
                <span className="mono">{civil(warning.date)}</span>
                <p className="field-help">{warning.message}</p>
              </li>
            ))}
          </ul>
        </Surface>
      )}
    </>
  );
}
