// ROT-06 — marcação rápida dos hábitos do dia dentro da Central (sem abrir a Rotina).
// Hábito simples: um toque. Sequência, quantidade ou parcial levam à Rotina. Sem streak, sem pontuação.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Command, RoutineDay } from '@imperador/contracts';
import { Button } from '@imperador/interface-engine/controls';
import { SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { useEnvironmentRead } from '../environment-ui';
import { messageOf } from '../api';
import { useApp } from '../state';

export function RoutineQuickMarks() {
  const { scope, save, blocked } = useApp();
  const read = useEnvironmentRead<RoutineDay>(scope === 'pessoal' ? '/api/v1/routines/day?scope=pessoal' : null);
  const [error, setError] = useState('');
  const day = read.data;
  if (scope !== 'pessoal' || !day) return null;
  const open = day.items.filter((o) => o.date <= day.today && o.originalDate <= day.today && (o.state === 'planned' || o.state === 'partial' || o.state === 'postponed'));
  const goals = day.flexible.filter((line) => line.done < line.target && !line.doneDates.includes(day.today));
  if (!open.length && !goals.length) return null;
  async function mark(command: Record<string, unknown>) {
    setError('');
    try {
      await save({ scope: 'pessoal', type: 'routineOccurrence.record', state: 'done', completedSteps: [], quantity: null, note: '', ...command } as unknown as Command);
      read.refresh();
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  return (
    <Surface label="Hábitos de hoje">
      <SectionHeader title="Hábitos de hoje" description="Marque rápido; o que pede passos ou quantidade abre na Rotina." />
      <ul className="day-list">
        {open.map((o) => (
          <li key={`${o.routineId}:${o.originalDate}`}>
            <Link to={`/rotina/hoje?data=${o.date}`}>{o.title}</Link>
            <span className="field-help">{o.state === 'partial' ? 'Parcial, retome quando quiser' : o.minutes > 0 && o.reserve !== false ? `${o.minutes} min` : 'sem reserva de agenda'}</span>
            {o.kind === 'habit' && !o.quantityUnit && o.state !== 'partial' ? (
              <Button size="compact" disabled={blocked({ type: 'routineOccurrence.record', scope: 'pessoal', routineId: o.routineId })} onClick={() => void mark({ routineId: o.routineId, originalDate: o.originalDate, expectedVersion: o.version })}>
                Feito
              </Button>
            ) : (
              <Button asChild size="compact" variant="secondary">
                <Link to={`/rotina/hoje?data=${o.date}`}>Abrir</Link>
              </Button>
            )}
          </li>
        ))}
        {goals.map((line) => (
          <li key={line.routineId}>
            <Link to="/rotina/hoje">{line.title}</Link>
            <span className="field-help">{line.done}/{line.target} nesta semana</span>
            <Button size="compact" disabled={blocked({ type: 'routineOccurrence.record', scope: 'pessoal', routineId: line.routineId })} onClick={() => void mark({ routineId: line.routineId, originalDate: day.today, expectedVersion: 0 })}>
              Feita hoje
            </Button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </Surface>
  );
}
