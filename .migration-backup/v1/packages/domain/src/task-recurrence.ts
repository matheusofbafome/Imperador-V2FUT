// TAR-08: regras puras de recorrência de tarefas comuns (sem estado, sem calendário de descanso).
import type {
  TaskRecurrenceInput,
  TaskRecurrenceRule,
  TaskRecurrenceUnit,
} from '../../contracts/src/task-depth';
import { DomainError, integer, record } from './index';
import { parseCivilDate } from './task-planning';

const invalid = (message: string): never => {
  throw new DomainError('VALIDATION_ERROR', message);
};
export const recurrenceUnits: readonly TaskRecurrenceUnit[] = ['day', 'week', 'month', 'year'];
export const recurrenceMaxInterval: Record<TaskRecurrenceUnit, number> = {
  day: 365,
  week: 52,
  month: 24,
  year: 5,
};
export const RECURRENCE_MAX_EXCEPTIONS = 120;
const at = (value: string) => new Date(`${value}T12:00:00Z`);
const iso = (value: Date) => value.toISOString().slice(0, 10);
const addDays = (value: string, days: number) => {
  const date = at(value);
  date.setUTCDate(date.getUTCDate() + days);
  return iso(date);
};
/** Soma meses preservando o dia âncora; dia inexistente recua para o último dia do mês. */
function addMonths(value: string, months: number, anchorDay: number): string {
  const date = at(value);
  const total = date.getUTCFullYear() * 12 + date.getUTCMonth() + months;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const last = new Date(Date.UTC(year, month + 1, 0, 12)).getUTCDate();
  return iso(new Date(Date.UTC(year, month, Math.min(anchorDay, last), 12)));
}
const weekday = (value: string) => at(value).getUTCDay();
/** Índice de semana com início na segunda-feira, estável para paridade de intervalos. */
const weekIndex = (value: string) => Math.floor((Math.round(at(value).getTime() / 86_400_000) + 3) / 7);

/**
 * Próxima data da série estritamente depois de `previous`.
 * Calendário: parte da data da ocorrência anterior e preserva a âncora (dia do mês, paridade de semanas).
 * Após conclusão: `previous` é o dia da conclusão e a âncora é esse próprio dia.
 * Datas de exceção são puladas. Devolve null se não houver data razoável.
 */
export function nextRecurrenceDate(
  rule: TaskRecurrenceRule,
  anchor: string | null,
  previous: string,
  exceptions: readonly string[] = [],
): string | null {
  const base = rule.mode === 'after_completion' ? previous : (anchor ?? previous);
  const anchorDay = at(base).getUTCDate();
  const step = (from: string): string | null => {
    if (rule.unit === 'day') return addDays(from, rule.interval);
    if (rule.unit === 'month') return addMonths(from, rule.interval, anchorDay);
    if (rule.unit === 'year') return addMonths(from, rule.interval * 12, anchorDay);
    if (rule.mode === 'after_completion' || !rule.weekdays.length)
      return addDays(from, 7 * rule.interval);
    for (let i = 1; i <= 7 * rule.interval + 7; i++) {
      const candidate = addDays(from, i);
      if (
        rule.weekdays.includes(weekday(candidate)) &&
        (((weekIndex(candidate) - weekIndex(base)) % rule.interval) + rule.interval) %
          rule.interval ===
          0
      )
        return candidate;
    }
    return null;
  };
  const skip = new Set(exceptions);
  let next = step(previous);
  for (let guard = 0; next && skip.has(next) && guard < 500; guard++) next = step(next);
  return next && !skip.has(next) ? next : null;
}

export function parseTaskRecurrenceRule(raw: unknown): TaskRecurrenceRule {
  const r = record(raw, ['mode', 'unit', 'interval'], ['weekdays']);
  const mode = r.mode;
  if (mode !== 'calendar' && mode !== 'after_completion') return invalid('Modo de recorrência inválido.');
  const unit = r.unit;
  if (typeof unit !== 'string' || !recurrenceUnits.includes(unit as TaskRecurrenceUnit))
    return invalid('Unidade de recorrência inválida.');
  const u = unit as TaskRecurrenceUnit;
  const interval = integer(r.interval, 'Intervalo', 1);
  if (interval > recurrenceMaxInterval[u])
    invalid(`O intervalo máximo para esta unidade é ${recurrenceMaxInterval[u]}.`);
  let weekdays: number[] = [];
  if (r.weekdays !== undefined) {
    if (!Array.isArray(r.weekdays) || r.weekdays.length > 7) invalid('Dias da semana inválidos.');
    weekdays = [...new Set((r.weekdays as unknown[]).map((d) => integer(d, 'Dia da semana', 0)))].sort();
    if (weekdays.some((d) => d > 6)) invalid('Dia da semana inválido.');
    if (weekdays.length && (u !== 'week' || mode !== 'calendar'))
      invalid('Dias específicos exigem recorrência semanal por calendário.');
  }
  return { mode, unit: u, interval, weekdays };
}
/** Campos comuns a `task.recurrence.set` e `task.recurrence.update`. */
export function parseTaskRecurrenceInput(c: Record<string, unknown>): TaskRecurrenceInput {
  const rule = parseTaskRecurrenceRule(c.rule);
  if (!Array.isArray(c.exceptions) || c.exceptions.length > RECURRENCE_MAX_EXCEPTIONS)
    invalid(`Informe até ${RECURRENCE_MAX_EXCEPTIONS} exceções.`);
  const exceptions = [
    ...new Set((c.exceptions as unknown[]).map((d) => parseCivilDate(d) ?? invalid('Exceção inválida.'))),
  ].sort() as string[];
  const untilDate = parseCivilDate(c.untilDate ?? null);
  const maxOccurrences =
    c.maxOccurrences === null || c.maxOccurrences === undefined
      ? null
      : integer(c.maxOccurrences, 'Limite de ocorrências', 1);
  if (maxOccurrences !== null && maxOccurrences > 1000) invalid('O limite máximo é 1000 ocorrências.');
  return { rule, exceptions, untilDate, maxOccurrences };
}
