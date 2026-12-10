// Rodada 3 — calendário único de descanso. Fonte única para Capacidade, Central, Replanejar,
// Estudos, Revisões e Acompanhamentos: dias de descanso vêm só da política salva pelo dono
// (restDays + restDayExceptions + fuso). Nada de sábado/domingo ou fuso fixos no código.
import type { SchedulingPolicy } from '@imperador/contracts';

type RestPolicy = Pick<SchedulingPolicy, 'restDays' | 'restDayExceptions' | 'timezone'> | null;

export interface RestDayOptions {
  /**
   * Considera exceções manuais (o dono decidiu trabalhar naquela data). Geradores, comandos
   * automáticos e Atena NÃO devem passar `manual: true`: a exceção nunca autoriza automação.
   */
  manual?: boolean;
}

const civil = /^\d{4}-\d{2}-\d{2}$/;
function checkedDay(day: string): string {
  if (!civil.test(day) || Number.isNaN(Date.parse(`${day}T12:00:00Z`)))
    throw new RangeError(`Data civil inválida: ${day}`);
  return day;
}
const shift = (day: string, amount: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};

/** Fuso da política; sem política, o fuso do ambiente (nunca um fuso fixo no código). */
export function policyTimezone(policy: RestPolicy): string {
  return policy?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** Dia civil (AAAA-MM-DD) de `now` no fuso da política. */
export function policyToday(policy: RestPolicy, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: policyTimezone(policy),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Dia da semana de uma data civil (0 = domingo … 6 = sábado), independente de fuso. */
export function civilWeekday(day: string): number {
  return new Date(`${checkedDay(day)}T12:00:00Z`).getUTCDay();
}

/** Existe exceção manual registrada para a data. */
export function hasRestException(policy: RestPolicy, day: string): boolean {
  return Boolean(policy?.restDayExceptions?.some((item) => item.date === day));
}

/**
 * Descanso pela política salva. Sem política não há descanso inferido. Com `manual: true`,
 * uma exceção registrada para a data transforma o descanso em dia útil.
 */
export function isRestDay(policy: RestPolicy, day: string, options: RestDayOptions = {}): boolean {
  if (!policy) return false;
  if (!policy.restDays.includes(civilWeekday(day))) return false;
  return !(options.manual && hasRestException(policy, day));
}

/** Primeiro dia útil estritamente depois de `day` (no máximo 14 dias à frente). */
export function nextWorkingDay(policy: RestPolicy, day: string, options: RestDayOptions = {}): string {
  let cursor = checkedDay(day);
  for (let i = 0; i < 14; i += 1) {
    cursor = shift(cursor, 1);
    if (!isRestDay(policy, cursor, options)) return cursor;
  }
  return shift(day, 1);
}
