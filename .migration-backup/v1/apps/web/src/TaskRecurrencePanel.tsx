// TAR-08: recorrência geral de tarefas (calendário, após conclusão, dias específicos, intervalos livres,
// exceções, pausa e encerramento). Componente autônomo: o coordenador o liga à tela da tarefa/lista com
// `<TaskRecurrencePanel task={task} />`. Não depende de Acompanhamentos nem de Rotina.
import { useState, type FormEvent } from 'react';
import type {
  Task,
  TaskRecurrence,
  TaskRecurrenceMode,
  TaskRecurrenceUnit,
} from '@imperador/contracts';
import { parseCivilDate } from '@imperador/domain';
import {
  Button,
  CheckboxField,
  Disclosure,
  SelectField,
  TextField,
} from '@imperador/interface-engine/controls';
import { SectionHeader, Surface } from '@imperador/interface-engine/primitives';
import { useApp } from './state';
import { messageOf } from './api';

const unitLabels: Record<TaskRecurrenceUnit, string> = {
  day: 'dia(s)',
  week: 'semana(s)',
  month: 'mês(es)',
  year: 'ano(s)',
};
const weekdayLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const statusLabels = { active: 'Ativa', paused: 'Pausada', ended: 'Encerrada' } as const;
const endedLabels = {
  '': '',
  manual: 'encerrada por você',
  until: 'data final alcançada',
  limit: 'limite de ocorrências alcançado',
} as const;
const show = (day: string | null) => (day ? day.split('-').reverse().join('/') : '');
const read = (value: string) =>
  parseCivilDate(
    /^\d{2}\/\d{2}\/\d{4}$/.test(value.trim())
      ? value.trim().split('/').reverse().join('-')
      : value.trim() || null,
  );

export function describeRecurrence(series: TaskRecurrence): string {
  const { rule } = series;
  const every = `a cada ${rule.interval} ${unitLabels[rule.unit]}`;
  const days = rule.weekdays.length ? ` (${rule.weekdays.map((d) => weekdayLabels[d]).join(', ')})` : '';
  return `${rule.mode === 'calendar' ? 'Por calendário' : 'Após a conclusão'}, ${every}${days}`;
}

export function TaskRecurrencePanel({ task }: { task: Task }) {
  const { state, scope, save, busy, pending, blocked } = useApp();
  // A série é encontrada pela ocorrência aberta; tarefas fora de série mostram o formulário de criação.
  const series = (state!.recurrences ?? []).find((item) => item.openTaskId === task.id);
  const [mode, setMode] = useState<TaskRecurrenceMode>(series?.rule.mode ?? 'calendar'),
    [unit, setUnit] = useState<TaskRecurrenceUnit>(series?.rule.unit ?? 'week'),
    [interval, setInterval] = useState(String(series?.rule.interval ?? 1)),
    [weekdays, setWeekdays] = useState<number[]>(series?.rule.weekdays ?? []),
    [exceptions, setExceptions] = useState((series?.exceptions ?? []).map(show).join(', ')),
    [until, setUntil] = useState(show(series?.untilDate ?? null)),
    [max, setMax] = useState(series?.maxOccurrences ? String(series.maxOccurrences) : ''),
    [error, setError] = useState('');
  const locked = blocked(
    series
      ? { type: 'task.recurrence.update', scope, recurrenceId: series.id }
      : { type: 'task.recurrence.set', scope, taskId: task.id },
  );
  const ended = series?.status === 'ended';
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const input = {
        rule: {
          mode,
          unit,
          interval: Number(interval),
          weekdays: mode === 'calendar' && unit === 'week' ? weekdays : [],
        },
        exceptions: exceptions
          .split(/[,;\n]/)
          .map((item) => item.trim())
          .filter(Boolean)
          .map((item) => read(item)!),
        untilDate: read(until),
        maxOccurrences: max.trim() ? Number(max) : null,
      };
      await save(
        series
          ? {
              type: 'task.recurrence.update',
              scope,
              recurrenceId: series.id,
              expectedVersion: series.version,
              ...input,
            }
          : {
              type: 'task.recurrence.set',
              scope,
              taskId: task.id,
              expectedVersion: task.version,
              ...input,
            },
        `/tarefas/${task.id}`,
      );
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  async function act(type: 'task.recurrence.pause' | 'task.recurrence.resume' | 'task.recurrence.end') {
    if (!series) return;
    setError('');
    try {
      await save(
        { type, scope, recurrenceId: series.id, expectedVersion: series.version },
        `/tarefas/${task.id}`,
      );
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  return (
    <Surface>
      <Disclosure label={series ? `Repetição · ${statusLabels[series.status]}` : 'Repetição'}>
        <SectionHeader
          title="Repetir esta tarefa"
          description={
            series
              ? `${describeRecurrence(series)}. ${series.generation} ocorrência(s) criada(s)${
                  ended ? ` · ${endedLabels[series.endedReason]}` : ''
                }.`
              : 'A próxima ocorrência surge quando esta for concluída ou cancelada.'
          }
        />
        <form className="record-form" onSubmit={submit}>
          <fieldset disabled={locked || ended}>
            <legend className="engine-sr-only">Regra de repetição</legend>
            <div className="task-plan-row">
              <label>
                Contar
                <SelectField
                  aria-label="Modo de repetição"
                  value={mode}
                  onValueChange={(value) => setMode(value as TaskRecurrenceMode)}
                  options={[
                    { value: 'calendar', label: 'Por calendário (datas fixas)' },
                    { value: 'after_completion', label: 'A partir da conclusão' },
                  ]}
                />
              </label>
              <label>
                A cada
                <TextField
                  aria-label="Intervalo"
                  inputMode="numeric"
                  maxLength={3}
                  value={interval}
                  onChange={(event) => setInterval(event.target.value)}
                />
              </label>
              <label>
                Unidade
                <SelectField
                  aria-label="Unidade"
                  value={unit}
                  onValueChange={(value) => setUnit(value as TaskRecurrenceUnit)}
                  options={(Object.keys(unitLabels) as TaskRecurrenceUnit[]).map((value) => ({
                    value,
                    label: unitLabels[value],
                  }))}
                />
              </label>
            </div>
            {mode === 'calendar' && unit === 'week' && (
              <div role="group" aria-label="Dias da semana">
                {weekdayLabels.map((label, day) => (
                  <CheckboxField
                    key={label}
                    label={label}
                    checked={weekdays.includes(day)}
                    onCheckedChange={(value) =>
                      setWeekdays((current) =>
                        value === true
                          ? [...current, day].sort()
                          : current.filter((item) => item !== day),
                      )
                    }
                  />
                ))}
              </div>
            )}
            <label htmlFor="recurrence-exceptions">Datas puladas (dd/mm/aaaa, separadas por vírgula)</label>
            <TextField
              id="recurrence-exceptions"
              value={exceptions}
              onChange={(event) => setExceptions(event.target.value)}
            />
            <div className="task-plan-row">
              <label>
                Repetir até (opcional)
                <TextField
                  aria-label="Repetir até"
                  maxLength={10}
                  placeholder="dd/mm/aaaa"
                  value={until}
                  onChange={(event) => setUntil(event.target.value)}
                />
              </label>
              <label>
                Máximo de ocorrências (opcional)
                <TextField
                  aria-label="Máximo de ocorrências"
                  inputMode="numeric"
                  maxLength={4}
                  value={max}
                  onChange={(event) => setMax(event.target.value)}
                />
              </label>
            </div>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <Button variant="primary" type="submit">
                {series ? 'Salvar repetição' : 'Repetir tarefa'}
              </Button>
            </div>
          </fieldset>
        </form>
        {series && !ended && (
          <div className="actions">
            {series.status === 'active' ? (
              <Button disabled={locked} onClick={() => void act('task.recurrence.pause')}>
                Pausar repetição
              </Button>
            ) : (
              <Button disabled={locked} onClick={() => void act('task.recurrence.resume')}>
                Retomar repetição
              </Button>
            )}
            <Button variant="text" disabled={locked} onClick={() => void act('task.recurrence.end')}>
              Encerrar repetição
            </Button>
          </div>
        )}
      </Disclosure>
    </Surface>
  );
}
