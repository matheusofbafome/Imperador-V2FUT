// Rodada 3 / V2 — calendário único de descanso. Fonte única para Capacidade, Central, Replanejar,
// Estudos, Revisões e Acompanhamentos: dias de descanso vêm só da política salva pelo dono
// (restDays + restDayExceptions + fuso). Sem depender do fuso da máquina servidora.
import type { SchedulingPolicy } from '@imperador/contracts';
import {
  addCivilDays,
  civilDateInTimeZone,
  civilWeekday,
  resolveEffectiveTimeZone,
} from './time';

type RestPolicy = Pick<SchedulingPolicy, 'restDays' | 'restDayExceptions' | 'timezone'> | null;

export interface RestDayOptions {
  /**
   * Considera exceções manuais (o dono decidiu trabalhar naquela data). Geradores, comandos
   * automáticos e Atena NÃO devem passar `manual: true`: a exceção nunca autoriza automação.
   */
  manual?: boolean;
}

export { civilWeekday };

/**
 * Fuso efetivo da política; quando ausente, usa o fuso das configurações do proprietário (se informado)
 * ou o padrão explícito do sistema (DEFAULT_TIME_ZONE), nunca o fuso da máquina servidora.
 */
export function policyTimezone(policy: RestPolicy, ownerSettingsTimeZone?: string | null): string {
  return resolveEffectiveTimeZone({
    schedulingPolicyTimeZone: policy?.timezone ?? null,
    ownerSettingsTimeZone: ownerSettingsTimeZone ?? null,
  }).effective;
}

/** Dia civil (AAAA-MM-DD) de `now` no fuso efetivo do proprietário. */
export function policyToday(
  policy: RestPolicy,
  now: Date = new Date(),
  ownerSettingsTimeZone?: string | null,
): string {
  return civilDateInTimeZone(now, policyTimezone(policy, ownerSettingsTimeZone));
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
  let cursor = day;
  for (let i = 0; i < 14; i += 1) {
    cursor = addCivilDays(cursor, 1);
    if (!isRestDay(policy, cursor, options)) return cursor;
  }
  return addCivilDays(day, 1);
}
