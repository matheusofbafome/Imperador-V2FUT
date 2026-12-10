// V2 — Resolução única do fuso horário efetivo do proprietário no banco de dados.
// Precedência: scheduling_policies.policy.timezone → owner_settings.time_zone → DEFAULT_TIME_ZONE.
import type { EffectiveTimeZone } from '@imperador/contracts';
import { civilDateInTimeZone, resolveEffectiveTimeZone } from '@imperador/domain';
import type { Queryable } from './read-model';

export async function readEffectiveTimeZone(tx: Queryable, ownerId: string): Promise<EffectiveTimeZone> {
  const [policyRes, settingsRes] = await Promise.all([
    tx.query<{ tz: string | null }>(
      "SELECT policy->>'timezone' AS tz FROM scheduling_policies WHERE owner_id=$1",
      [ownerId],
    ),
    tx.query<{ time_zone: string | null }>(
      'SELECT time_zone FROM owner_settings WHERE owner_id=$1',
      [ownerId],
    ),
  ]);
  return resolveEffectiveTimeZone({
    schedulingPolicyTimeZone: policyRes.rows[0]?.tz ?? null,
    ownerSettingsTimeZone: settingsRes.rows[0]?.time_zone ?? null,
  });
}

export async function effectiveTimeZoneName(tx: Queryable, ownerId: string): Promise<string> {
  return (await readEffectiveTimeZone(tx, ownerId)).effective;
}

export async function effectiveToday(tx: Queryable, ownerId: string, now: Date | string): Promise<string> {
  const tz = await effectiveTimeZoneName(tx, ownerId);
  return civilDateInTimeZone(now, tz);
}
