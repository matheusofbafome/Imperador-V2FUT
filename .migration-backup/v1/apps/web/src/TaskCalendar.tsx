import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Task } from '@imperador/contracts';
import { taskCalendar } from '@imperador/domain';
import { Button } from '@imperador/interface-engine/controls';
import { EmptyState, SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import './planning/planning.css';

const DAY_LIMIT = 3;
import { civilMonth, civilToday as todayCivil } from './settings/preferences';
import { civilLabel } from './TaskPlanning';

export function currentMonth() {
  return civilMonth();
}
export function TaskCalendar({
  tasks,
  month,
  onMonth,
}: {
  tasks: Task[];
  month: string;
  onMonth(value: string): void;
}) {
  const projection = taskCalendar(tasks, month);
  const [expanded, setExpanded] = useState<string | null>(null);
  const today = todayCivil();
  const inMonth = projection.days.filter((day) => day.inMonth).reduce((total, day) => total + day.tasks.length, 0);
  const label = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T12:00:00Z`));
  function shift(amount: number) {
    const date = new Date(`${month}-01T12:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + amount);
    onMonth(date.toISOString().slice(0, 7));
  }
  return (
    <Surface label="Calendário de prazos">
      <SectionHeader
        title={label}
        description="Data-limite das tarefas neste recorte. A execução planejada fica no Calendário unificado."
        actions={
          <div className="actions">
            <Button
              size="compact"
              aria-label="Mês anterior"
              disabled={month === '0001-01'}
              onClick={() => shift(-1)}
            >
              <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
            </Button>
            <Button size="compact" onClick={() => onMonth(currentMonth())}>
              Mês atual
            </Button>
            <Button
              size="compact"
              aria-label="Próximo mês"
              disabled={month === '9999-12'}
              onClick={() => shift(1)}
            >
              <ChevronRight size={16} strokeWidth={1.5} aria-hidden />
            </Button>
          </div>
        }
      />
      <div className="calendar-weekdays" aria-hidden>
        {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <ol className="task-calendar unified-calendar" aria-label={`Prazos em ${label}`}>
        {projection.days.map((day) => {
          const all = day.tasks;
          const shown = expanded === day.date ? all : all.slice(0, DAY_LIMIT);
          const more = all.length - shown.length;
          return (
            <li key={day.date} className="calendar-day" data-outside={!day.inMonth} data-today={day.date === today}>
              {!day.date.startsWith('outside-') && (
                <time dateTime={day.date} className="calendar-date" aria-label={`${civilLabel(day.date)}${day.date === today ? ', hoje' : ''}`}>
                  {day.date.slice(-2)}
                </time>
              )}
              {shown.map((task) => (
                <Link
                  className="calendar-task calendar-chip"
                  data-group="deadline"
                  data-done={task.status === 'completed'}
                  key={task.id}
                  data-task-link={task.id}
                  to={`/tarefas/${task.id}`}
                  aria-label={`${task.title}, prazo ${civilLabel(day.date)}${task.status === 'completed' ? ', concluída' : ''}`}
                >
                  <span className="calendar-kind">Prazo{task.dueTime ? ` · ${task.dueTime}` : ''}</span>
                  {task.title}
                  {task.status === 'completed' && <span className="field-help"> · Concluída</span>}
                </Link>
              ))}
              {more > 0 && (
                <div className="calendar-more">
                  <Button variant="text" size="compact" aria-label={`Mais ${more} prazos em ${civilLabel(day.date)}`} onClick={() => setExpanded(day.date)}>
                    +{more}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {inMonth === 0 && (
        <EmptyState title="Nenhum prazo neste mês" description="Use as setas ou “Mês atual” para navegar; prazos aparecem aqui pela data-limite (não pela execução planejada)." />
      )}
      {projection.undated.length > 0 && (
        <p className="field-help">
          {projection.undated.length}{' '}
          {projection.undated.length === 1
            ? 'tarefa anterior precisa de prazo'
            : 'tarefas anteriores precisam de prazo'}{' '}
          neste recorte. Defina em Mais opções antes de executar.
        </p>
      )}
    </Surface>
  );
}
