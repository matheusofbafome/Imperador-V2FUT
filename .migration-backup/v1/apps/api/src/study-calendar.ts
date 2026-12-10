// L1 — Estudos e Revisões usam o calendário único de descanso (rest-calendar) e o fuso da política
// salva pelo dono. Nada de sábado/domingo ou Europe/Madrid fixos neste módulo.
import type { SchedulingPolicy } from '@imperador/contracts';
import { parseSchedulingPolicy } from '../../../packages/domain/src/day-plan';
import {
  isRestDay,
  nextWorkingDay,
  policyTimezone,
  policyToday,
} from '../../../packages/domain/src/rest-calendar';
import type { Queryable } from './read-model';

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
  return policyToday(await studyPolicy(tx, owner), new Date(now));
}
/** Comando explícito do dono: a exceção manual registrada transforma o descanso em dia útil. */
export const studyRestDay = (policy: SchedulingPolicy | null, day: string) =>
  isRestDay(policy, day, { manual: true });
export const shiftDay = (day: string, amount: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};
/** Data de apresentação do cartão FSRS: o dueAt calculado nunca é substituído pelo descanso. */
export function fsrsPresentationDate(dueAt: string, policy: SchedulingPolicy | null): string {
  const day = new Intl.DateTimeFormat('sv-SE', {
    timeZone: policyTimezone(policy),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(dueAt));
  return isRestDay(policy, day) ? nextWorkingDay(policy, day) : day;
}
