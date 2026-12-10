// L1 — Estudos e Revisões usam o calendário único de descanso (rest-calendar) e o fuso da política
// salva pelo dono. Nada de sábado/domingo ou Europe/Madrid fixos neste módulo.
import type { SchedulingPolicy } from '@imperador/contracts';
import { parseSchedulingPolicy } from '@imperador/domain/src/day-plan';
import {
  addCivilDays,
  civilDateInTimeZone,
  isRestDay,
  nextWorkingDay,
  policyTimezone,
} from '@imperador/domain';
import type { Queryable } from './read-model';
import { effectiveToday } from './timezone';

export async function studyPolicy(tx: Queryable, owner: string): Promise<SchedulingPolicy | null> {
  const row = (
    await tx.query<{ policy: SchedulingPolicy }>(
      'SELECT policy FROM scheduling_policies WHERE owner_id=$1',
      [owner],
    )
  ).rows[0];
  return row ? parseSchedulingPolicy(row.policy) : null;
}
export async function studyToday(tx: Queryable, owner: string, now: Date | string) {
  return effectiveToday(tx, owner, now);
}
/** Comando explícito do dono: a exceção manual registrada transforma o descanso em dia útil. */
export const studyRestDay = (policy: SchedulingPolicy | null, day: string) =>
  isRestDay(policy, day, { manual: true });
export const shiftDay = (day: string, amount: number) => addCivilDays(day, amount);
/** Data de apresentação do cartão FSRS: o dueAt calculado nunca é substituído pelo descanso. */
export function fsrsPresentationDate(
  dueAt: string,
  policy: SchedulingPolicy | null,
  ownerSettingsTimeZone?: string | null,
): string {
  const day = civilDateInTimeZone(dueAt, policyTimezone(policy, ownerSettingsTimeZone));
  return isRestDay(policy, day) ? nextWorkingDay(policy, day) : day;
}
