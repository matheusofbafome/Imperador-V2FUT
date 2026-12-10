import { Link } from 'react-router-dom';
import type { StudyPlanProposal, StudyPlanReason } from '@imperador/contracts';
import { Button } from '@imperador/interface-engine/controls';
import { Surface } from '@imperador/interface-engine/primitives';

const REASON: Record<StudyPlanReason, string> = {
  no_estimate: 'sem estimativa: informe os minutos para planejar',
  blocked_dependency: 'depende de uma atividade que ainda não foi concluída nem planejada',
  no_capacity: 'não coube no tempo livre declarado',
};
const minutesLabel = (value: number) =>
  value >= 60 ? `${Math.floor(value / 60)} h${value % 60 ? ` ${value % 60} min` : ''}` : `${value} min`;
const dayLabel = (date: string) => date.split('-').reverse().slice(0, 2).join('/');

/** EST-12: proposta de plano. Sugestão revisável, nunca um compromisso: a capacidade vem do cronograma semanal declarado. */
export function StudyPlanPanel({ plan }: { plan: StudyPlanProposal }) {
  const days = plan.days.filter((day) => day.suggestions.length > 0);
  if (!days.length && !plan.unplaced.length && !plan.exams.length) return null;
  return (
    <Surface label="Plano sugerido">
      <h2>Plano sugerido</h2>
      <p className="field-help">
        Sugestão a partir do tempo livre declarado nas matérias e das estimativas das atividades.
        Nada aqui é agendado sem a sua confirmação.
      </p>
      {plan.exams.map((exam) => (
        <p key={exam.evaluationId} role={exam.enough ? undefined : 'alert'}>
          <strong>{exam.title}</strong> em {dayLabel(exam.date)}: carga estimada{' '}
          {minutesLabel(exam.remainingMinutes)}, tempo declarado até lá{' '}
          {minutesLabel(exam.availableMinutes)}.{' '}
          {exam.enough
            ? 'O tempo declarado comporta a carga estimada.'
            : `Faltam ${minutesLabel(exam.shortageMinutes)}: reduza o conteúdo, adie ou aumente o tempo disponível.`}
          {exam.unestimatedActivities > 0 &&
            ` ${exam.unestimatedActivities} atividade(s) sem estimativa podem aumentar a carga.`}
        </p>
      ))}
      {days.map((day) => (
        <div key={day.date}>
          <h3>
            {dayLabel(day.date)} · {minutesLabel(day.freeMinutes)} livres
          </h3>
          <ul>
            {day.suggestions.map((s, index) => (
              <li key={`${s.activityId}-${index}`}>
                {s.title} · {minutesLabel(s.minutes)}
                {s.partial ? ' (parte)' : ''}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {plan.unplaced.length > 0 && (
        <>
          <h3>Fora do plano</h3>
          <ul>
            {plan.unplaced.slice(0, 8).map((item) => (
              <li key={item.activityId}>
                {item.title}: {REASON[item.reason]}
                {item.minutes ? ` (${minutesLabel(item.minutes)})` : ''}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="actions">
        <Button asChild variant="secondary">
          <Link to="/estudos/cronograma">Ajustar cronograma e adiar</Link>
        </Button>
      </div>
    </Surface>
  );
}
