// F2 — fatores presente/ausente da Saúde. Registro pessoal, sem inferência, diagnóstico ou envio externo.
// Ausência de marcação é "sem registro" (null), nunca "ausente".
import { randomUUID } from 'node:crypto';
import type {
  DomainEvent,
  HealthFactor,
  HealthFactorCommand,
  HealthFactorDay,
  HealthFactorSeries,
  OperationSource,
} from '@imperador/contracts';
import { DomainError, HEALTH_MAX_FACTORS, healthFactorSeries } from '@imperador/domain';
import { iso, type Queryable } from './read-model';
import { civil } from './studies-storage';

type Row = Record<string, unknown>;
const fail = (code: ConstructorParameters<typeof DomainError>[0], message: string): never => {
  throw new DomainError(code, message);
};
const factorOf = (row: Row): HealthFactor => ({
  id: row.id as string,
  scope: 'pessoal',
  name: row.name as string,
  description: row.description as string,
  archivedAt: row.archived_at ? iso(row.archived_at as string | Date) : null,
  version: row.version as number,
  createdAt: iso(row.created_at as string | Date),
  updatedAt: iso(row.updated_at as string | Date),
});
const dayOf = (row: Row): HealthFactorDay => ({
  factorId: row.factor_id as string,
  date: civil(row.date)!,
  present: row.present as boolean,
  version: row.version as number,
  recordedAt: iso(row.recorded_at as string | Date),
  source: row.source as HealthFactorDay['source'],
});

export async function listFactors(tx: Queryable, owner: string, archived: unknown = 'active') {
  if (!['active', 'archived', 'all'].includes(String(archived)))
    fail('VALIDATION_ERROR', 'Filtro de arquivo inválido.');
  const filter =
    archived === 'all'
      ? ''
      : archived === 'archived'
        ? 'AND archived_at IS NOT NULL'
        : 'AND archived_at IS NULL';
  return (
    await tx.query<Row>(
      `SELECT * FROM health_factors WHERE owner_id=$1 AND scope='pessoal' ${filter} ORDER BY lower(name), id LIMIT ${HEALTH_MAX_FACTORS * 4}`,
      [owner],
    )
  ).rows.map(factorOf);
}
export async function loadFactor(tx: Queryable, owner: string, id: string, lock = false) {
  const row = (
    await tx.query<Row>(
      `SELECT * FROM health_factors WHERE owner_id=$1 AND scope='pessoal' AND id=$2${lock ? ' FOR UPDATE' : ''}`,
      [owner, id],
    )
  ).rows[0];
  return row ? factorOf(row) : fail('NOT_FOUND', 'Fator não encontrado.');
}
export async function readFactorSeries(
  tx: Queryable,
  owner: string,
  from: string,
  to: string,
): Promise<HealthFactorSeries> {
  const days = (
    await tx.query<Row>(
      "SELECT * FROM health_factor_days WHERE owner_id=$1 AND scope='pessoal' AND cleared_at IS NULL AND date BETWEEN $2::date AND $3::date",
      [owner, from, to],
    )
  ).rows.map(dayOf);
  const withRecords = new Set(days.map((d) => d.factorId));
  const factors = (await listFactors(tx, owner, 'all'))
    .filter((f) => !f.archivedAt || withRecords.has(f.id))
    .slice(0, HEALTH_MAX_FACTORS)
    .map((f) => ({ id: f.id, name: f.name, archived: Boolean(f.archivedAt) }));
  return healthFactorSeries({ from, to, factors, days });
}

type Result = {
  entityId: string;
  projectId: null;
  eventType: DomainEvent['type'];
  before: unknown;
  after: unknown;
};
async function uniqueName(tx: Queryable, owner: string, name: string, except: string | null) {
  const clash = (
    await tx.query(
      "SELECT 1 FROM health_factors WHERE owner_id=$1 AND scope='pessoal' AND archived_at IS NULL AND lower(btrim(name))=lower(btrim($2)) AND ($3::uuid IS NULL OR id<>$3::uuid)",
      [owner, name, except],
    )
  ).rows.length;
  if (clash) fail('DEPENDENCY_CONFLICT', 'Já existe um fator ativo com este nome.');
}
async function loadDay(tx: Queryable, owner: string, factorId: string, date: string) {
  const row = (
    await tx.query<Row>(
      "SELECT * FROM health_factor_days WHERE owner_id=$1 AND scope='pessoal' AND factor_id=$2 AND date=$3::date FOR UPDATE",
      [owner, factorId, date],
    )
  ).rows[0];
  return row ? { day: dayOf(row), cleared: Boolean(row.cleared_at) } : null;
}

export async function executeHealthFactor(
  tx: Queryable,
  owner: string,
  command: HealthFactorCommand,
  now: string,
  today: string,
  source: OperationSource,
): Promise<Result> {
  if (command.type === 'healthFactor.create') {
    const active = (
      await tx.query<{ total: number }>(
        "SELECT count(*)::integer total FROM health_factors WHERE owner_id=$1 AND scope='pessoal' AND archived_at IS NULL",
        [owner],
      )
    ).rows[0].total;
    if (Number(active) >= HEALTH_MAX_FACTORS)
      fail(
        'VALIDATION_ERROR',
        `Mantenha até ${HEALTH_MAX_FACTORS} fatores ativos; arquive os que não usa.`,
      );
    await uniqueName(tx, owner, command.name, null);
    const id = randomUUID();
    await tx.query(
      "INSERT INTO health_factors(id,owner_id,scope,name,description,source,created_at,updated_at) VALUES($1,$2,'pessoal',$3,$4,$5,$6,$6)",
      [id, owner, command.name, command.description, source, now],
    );
    return {
      entityId: id,
      projectId: null,
      eventType: 'healthFactor.created',
      before: null,
      after: await loadFactor(tx, owner, id),
    };
  }
  if (command.type === 'healthFactorDay.batch') {
    // SAU-02 — vários fatores numa única operação. present: true/false; null limpa (volta a "sem registro").
    if (command.date > today) fail('VALIDATION_ERROR', 'Marque hoje ou um dia anterior.');
    const before: Array<{ factorId: string; present: boolean | null }> = [];
    const after: Array<{ factorId: string; present: boolean | null }> = [];
    for (const entry of command.entries) {
      const factor = await loadFactor(tx, owner, entry.factorId, true);
      const current = await loadDay(tx, owner, entry.factorId, command.date);
      const live = current && !current.cleared ? current.day : null;
      before.push({ factorId: entry.factorId, present: live ? live.present : null });
      if (entry.present === null) {
        if (live)
          await tx.query(
            "UPDATE health_factor_days SET cleared_at=$4,version=version+1,source=$5,recorded_at=$4 WHERE owner_id=$1 AND scope='pessoal' AND factor_id=$2 AND date=$3::date",
            [owner, entry.factorId, command.date, now, source],
          );
        after.push({ factorId: entry.factorId, present: null });
        continue;
      }
      if (factor.archivedAt) fail('INVALID_STATE', 'Restaure o fator antes de marcar novos dias.');
      await tx.query(
        `INSERT INTO health_factor_days(owner_id,scope,factor_id,date,present,version,source,recorded_at,cleared_at)
         VALUES($1,'pessoal',$2,$3::date,$4,1,$5,$6,NULL)
         ON CONFLICT(owner_id,scope,factor_id,date) DO UPDATE SET present=EXCLUDED.present,version=health_factor_days.version+1,source=EXCLUDED.source,recorded_at=EXCLUDED.recorded_at,cleared_at=NULL`,
        [owner, entry.factorId, command.date, entry.present, source, now],
      );
      const saved = (await loadDay(tx, owner, entry.factorId, command.date))!.day;
      after.push({ factorId: entry.factorId, present: saved.present });
    }
    return {
      entityId: command.entries[0].factorId,
      projectId: null,
      eventType: 'healthFactorDay.batched',
      before: { date: command.date, entries: before },
      after: { date: command.date, entries: after },
    };
  }
  const before = await loadFactor(tx, owner, command.factorId, true);
  if (command.type === 'healthFactorDay.set' || command.type === 'healthFactorDay.clear') {
    if (command.date > today) fail('VALIDATION_ERROR', 'Marque hoje ou um dia anterior.');
    const current = await loadDay(tx, owner, command.factorId, command.date);
    const live = current && !current.cleared ? current.day : null;
    if (command.type === 'healthFactorDay.clear') {
      if (!live) fail('NOT_FOUND', 'Este dia não tem marcação.');
      if (live!.version !== command.expectedVersion)
        fail('VERSION_CONFLICT', 'A marcação mudou depois da leitura. Reabra para conferir.');
      await tx.query(
        "UPDATE health_factor_days SET cleared_at=$4,version=version+1,source=$5,recorded_at=$4 WHERE owner_id=$1 AND scope='pessoal' AND factor_id=$2 AND date=$3::date",
        [owner, command.factorId, command.date, now, source],
      );
      return {
        entityId: command.factorId,
        projectId: null,
        eventType: 'healthFactorDay.cleared',
        before: { factor: before, day: live },
        after: { factor: before, day: null, date: command.date },
      };
    }
    if (before.archivedAt) fail('INVALID_STATE', 'Restaure o fator antes de marcar novos dias.');
    if (live && live.version !== command.expectedVersion)
      fail(
        'VERSION_CONFLICT',
        command.expectedVersion === null
          ? 'Este dia já tem marcação. Leia a versão atual e informe If-Match.'
          : 'A marcação mudou depois da leitura. Reabra para conferir.',
      );
    // Dia limpo: aceita criação sem versão ou com a versão da limpeza lida antes.
    if (
      !live &&
      command.expectedVersion !== null &&
      current?.day.version !== command.expectedVersion
    )
      fail('VERSION_CONFLICT', 'A marcação mudou depois da leitura. Reabra para conferir.');
    await tx.query(
      `INSERT INTO health_factor_days(owner_id,scope,factor_id,date,present,version,source,recorded_at,cleared_at)
       VALUES($1,'pessoal',$2,$3::date,$4,1,$5,$6,NULL)
       ON CONFLICT(owner_id,scope,factor_id,date) DO UPDATE SET present=EXCLUDED.present,version=health_factor_days.version+1,source=EXCLUDED.source,recorded_at=EXCLUDED.recorded_at,cleared_at=NULL`,
      [owner, command.factorId, command.date, command.present, source, now],
    );
    const after = (await loadDay(tx, owner, command.factorId, command.date))!.day;
    return {
      entityId: command.factorId,
      projectId: null,
      eventType: 'healthFactorDay.recorded',
      before: { factor: before, day: live },
      after: { factor: before, day: after },
    };
  }
  if (before.version !== command.expectedVersion)
    fail('VERSION_CONFLICT', 'O fator mudou depois da leitura. Reabra para conferir.');
  if (command.type === 'healthFactor.update') {
    if (!before.archivedAt) await uniqueName(tx, owner, command.name, before.id);
    await tx.query(
      "UPDATE health_factors SET name=$3,description=$4,version=version+1,source=$5,updated_at=$6 WHERE owner_id=$1 AND scope='pessoal' AND id=$2",
      [owner, before.id, command.name, command.description, source, now],
    );
  } else if (command.type === 'healthFactor.archive') {
    if (before.archivedAt) fail('INVALID_STATE', 'O fator já está arquivado.');
    await tx.query(
      "UPDATE health_factors SET archived_at=$3,version=version+1,source=$4,updated_at=$3 WHERE owner_id=$1 AND scope='pessoal' AND id=$2",
      [owner, before.id, now, source],
    );
  } else {
    if (!before.archivedAt) fail('INVALID_STATE', 'O fator já está ativo.');
    await uniqueName(tx, owner, before.name, before.id);
    await tx.query(
      "UPDATE health_factors SET archived_at=NULL,version=version+1,source=$3,updated_at=$4 WHERE owner_id=$1 AND scope='pessoal' AND id=$2",
      [owner, before.id, source, now],
    );
  }
  const eventType = (
    {
      'healthFactor.update': 'healthFactor.updated',
      'healthFactor.archive': 'healthFactor.archived',
      'healthFactor.restore': 'healthFactor.restored',
    } as const
  )[command.type];
  return {
    entityId: before.id,
    projectId: null,
    eventType,
    before,
    after: await loadFactor(tx, owner, before.id),
  };
}
