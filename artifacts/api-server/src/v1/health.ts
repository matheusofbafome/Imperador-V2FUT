// Item 4 — persistência, leituras e comandos da Saúde. Contrato: design/v1/Demais ambientes.md
// Sem diagnóstico, interpretação ou envio externo: só registro e visualização descritiva.
import { randomUUID } from 'node:crypto';
import type { DomainEvent, HealthCheckin, HealthCommand, HealthSeries, OperationSource, Scope } from '@imperador/contracts';
import { DomainError, HEALTH_MAX_SERIES_DAYS, addDays, civilDay, healthSeries, isHealthFactor, record } from '@imperador/domain';
import { executeHealthFactor, listFactors, loadFactor, readFactorSeries } from './health-factors';
import { loadPolicy } from './day-plan';
import { iso, type Queryable } from './read-model';
import { routineDailyCounts } from './routine';
import { civil } from './studies-storage';

type Row = Record<string, unknown>;
const fail = (code: ConstructorParameters<typeof DomainError>[0], message: string): never => {
  throw new DomainError(code, message);
};
const checkinOf = (row: Row): HealthCheckin => ({
  id: row.id as string,
  scope: 'pessoal',
  date: civil(row.date)!,
  mood: (row.mood as HealthCheckin['mood']) ?? null,
  energy: (row.energy as number | null) ?? null,
  sleepMinutes: (row.sleep_minutes as number | null) ?? null,
  trainingMinutes: (row.training_minutes as number | null) ?? null,
  note: row.note as string,
  recordedAt: iso(row.recorded_at as string | Date),
  version: row.version as number,
});
/** SAU-05 — a nota em texto livre não entra na auditoria; só permanece no próprio registro. */
const auditSafe = (checkin: HealthCheckin | null) =>
  checkin ? { ...checkin, note: checkin.note ? '[omitido na auditoria]' : '' } : null;
const checkDate = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T12:00:00Z`)))
    fail('VALIDATION_ERROR', `${label}: use AAAA-MM-DD.`);
  return value as string;
};
async function context(tx: Queryable, owner: string, now: Date) {
  const policy = (await loadPolicy(tx, owner)).policy;
  return { policy, today: civilDay(now, policy?.timezone ?? 'Europe/Madrid') };
}
async function checkins(tx: Queryable, owner: string, from: string, to: string) {
  return (
    await tx.query<Row>(
      "SELECT * FROM health_checkins WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND date BETWEEN $2::date AND $3::date ORDER BY date DESC, recorded_at DESC LIMIT 2000",
      [owner, from, to],
    )
  ).rows.map(checkinOf);
}
export async function readHealth(tx: Queryable, owner: string, scope: Scope, input: unknown, now: Date): Promise<unknown> {
  if (scope !== 'pessoal') fail('VALIDATION_ERROR', 'A Saúde pertence ao âmbito pessoal.');
  const q = record(input, ['view'], ['id', 'from', 'to', 'archived']);
  const { policy, today } = await context(tx, owner, now);
  if (q.view === 'factors') return listFactors(tx, owner, q.archived);
  if (q.view === 'factor') {
    if (typeof q.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(q.id)) fail('VALIDATION_ERROR', 'Identificador inválido.');
    return loadFactor(tx, owner, String(q.id).toLowerCase());
  }
  if (q.view === 'checkin') {
    if (typeof q.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(q.id)) fail('VALIDATION_ERROR', 'Identificador inválido.');
    const row = (await tx.query<Row>("SELECT * FROM health_checkins WHERE owner_id=$1 AND scope='pessoal' AND id=$2 AND deleted_at IS NULL", [owner, String(q.id).toLowerCase()])).rows[0];
    return row ? checkinOf(row) : fail('NOT_FOUND', 'Registro não encontrado.');
  }
  const to = q.to === undefined ? today : checkDate(q.to, 'Fim');
  const from = q.from === undefined ? addDays(to, q.view === 'series' || q.view === 'factorSeries' ? 29 * -1 : -13) : checkDate(q.from, 'Início');
  if (to < from) fail('VALIDATION_ERROR', 'O fim do período vem antes do início.');
  if (addDays(from, HEALTH_MAX_SERIES_DAYS - 1) < to) fail('VALIDATION_ERROR', `Consulte no máximo ${HEALTH_MAX_SERIES_DAYS} dias por vez.`);
  if (q.view === 'checkins') return checkins(tx, owner, from, to);
  if (q.view === 'factorSeries') return readFactorSeries(tx, owner, from, to);
  if (q.view === 'series') {
    const list = await checkins(tx, owner, from, to);
    const routine = await routineDailyCounts(tx, owner, from, to < today ? to : today, policy);
    return healthSeries({ from, to, checkins: list, routine }) satisfies HealthSeries;
  }
  return fail('VALIDATION_ERROR', 'Consulta da Saúde desconhecida.');
}

type Result = { entityId: string; projectId: null; eventType: DomainEvent['type']; before: unknown; after: unknown };
export async function executeHealth(tx: Queryable, owner: string, command: HealthCommand, now: string, source: OperationSource): Promise<Result> {
  const { today } = await context(tx, owner, new Date(now));
  if (isHealthFactor(command)) return executeHealthFactor(tx, owner, command, now, today, source);
  const load = async (id: string) => {
    const row = (await tx.query<Row>("SELECT * FROM health_checkins WHERE owner_id=$1 AND scope='pessoal' AND id=$2 AND deleted_at IS NULL FOR UPDATE", [owner, id])).rows[0];
    return row ? checkinOf(row) : fail('NOT_FOUND', 'Registro não encontrado.');
  };
  if (command.type !== 'healthCheckin.delete' && command.date > today) fail('VALIDATION_ERROR', 'Registre hoje ou um dia anterior.');
  if (command.type === 'healthCheckin.create') {
    const id = randomUUID();
    await tx.query(
      `INSERT INTO health_checkins(id,owner_id,scope,date,mood,energy,sleep_minutes,training_minutes,note,recorded_at,source,created_at,updated_at)
       VALUES($1,$2,'pessoal',$3::date,$4,$5,$6,$7,$8,$9,$10,$9,$9)`,
      [id, owner, command.date, command.mood, command.energy, command.sleepMinutes, command.trainingMinutes, command.note, now, source],
    );
    return { entityId: id, projectId: null, eventType: 'healthCheckin.created', before: null, after: auditSafe(await load(id)) };
  }
  const before = await load(command.checkinId);
  if (before.version !== command.expectedVersion) fail('VERSION_CONFLICT', 'O registro mudou depois da leitura. Reabra para conferir.');
  if (command.type === 'healthCheckin.delete') {
    await tx.query("UPDATE health_checkins SET deleted_at=$3,version=version+1,source=$4,updated_at=$3 WHERE owner_id=$1 AND id=$2", [owner, command.checkinId, now, source]);
    return { entityId: command.checkinId, projectId: null, eventType: 'healthCheckin.deleted', before: auditSafe(before), after: null };
  }
  // Editing keeps recordedAt: the order of records in a day does not change.
  await tx.query(
    `UPDATE health_checkins SET date=$3::date,mood=$4,energy=$5,sleep_minutes=$6,training_minutes=$7,note=$8,version=version+1,source=$9,updated_at=$10
     WHERE owner_id=$1 AND id=$2`,
    [owner, command.checkinId, command.date, command.mood, command.energy, command.sleepMinutes, command.trainingMinutes, command.note, source, now],
  );
  return { entityId: command.checkinId, projectId: null, eventType: 'healthCheckin.updated', before: auditSafe(before), after: auditSafe(await load(command.checkinId)) };
}
