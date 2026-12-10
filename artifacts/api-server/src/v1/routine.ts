// Item 4 — persistência, leituras e comandos da Rotina. Contrato: design/v1/Demais ambientes.md
import { randomUUID } from 'node:crypto';
import type {
  CalendarItem,
  DomainEvent,
  OperationSource,
  Routine,
  RoutineCommand,
  RoutineConflicts,
  RoutineDay,
  RoutineReview,
  SchedulingPolicy,
  Scope,
} from '@imperador/contracts';
import {
  DomainError,
  ROUTINE_MAX_REVISIONS,
  ROUTINE_POSTPONE_DAYS,
  addDays,
  civilDay,
  hasManualRestException,
  isPolicyRestDay,
  record,
  routineAcceptsDate,
  routineFlexibleLines,
  routineIsFlexible,
  routineOccurrences,
  routineReview,
  routineSpecAt,
  weekStartOf,
  routineSlots,
  routineTaskConflicts,
  type RoutineRecord,
  type RoutineSlot,
} from '@imperador/domain';
import { loadPolicy } from './day-plan';
import { iso, type Queryable } from './read-model';
import { civil } from './studies-storage';

type Row = Record<string, unknown>;
const fail = (code: ConstructorParameters<typeof DomainError>[0], message: string): never => {
  throw new DomainError(code, message);
};
const conflict = (label: string) =>
  fail('VERSION_CONFLICT', `${label} mudou depois da leitura. Reabra para conferir a versão atual.`);
const notFound = (label: string) => fail('NOT_FOUND', `${label} não encontrada neste âmbito.`);

const routineOf = (row: Row): Routine => ({
  id: row.id as string,
  scope: 'pessoal',
  title: row.title as string,
  kind: row.kind as Routine['kind'],
  steps: row.steps as string[],
  minutes: row.minutes as number,
  time: (row.time as string | null) ?? null,
  recurrence: {
    perWeek: null,
    everyDays: null,
    pausedRanges: [],
    ...(row.recurrence as Routine['recurrence']),
  },
  restMode: ((row.rest_mode as string | undefined) ?? 'respect') as Routine['restMode'],
  reserveCapacity: (row.reserve_capacity as boolean | undefined) ?? true,
  revisions: ((row.revisions as Routine['revisions'] | undefined) ?? []).map((r) => ({
    ...r,
    spec: { ...r.spec, recurrence: { perWeek: null, everyDays: null, pausedRanges: [], ...r.spec.recurrence } },
  })),
  quantityUnit: (row.quantity_unit as string | null) ?? null,
  quantityTarget: (row.quantity_target as number | null) ?? null,
  status: row.status as Routine['status'],
  archivedAt: row.archived_at ? iso(row.archived_at as string | Date) : null,
  version: row.version as number,
});
const recordOf = (row: Row): RoutineRecord => ({
  routineId: row.routine_id as string,
  originalDate: civil(row.original_date)!,
  date: civil(row.date)!,
  time: (row.time as string | null) ?? null,
  status: row.status as RoutineRecord['status'],
  doneOn: row.done_on ? civil(row.done_on)! : null,
  snapshot: (row.snapshot as RoutineRecord['snapshot'] | undefined) ?? null,
  completedSteps: row.completed_steps as number[],
  quantity: (row.quantity as number | null) ?? null,
  note: row.note as string,
  minutes: row.minutes as number,
  version: row.version as number,
});
async function routinesOf(tx: Queryable, owner: string, extra = '', params: unknown[] = []) {
  return (
    await tx.query<Row>(
      `SELECT * FROM routines WHERE owner_id=$1 AND scope='pessoal' ${extra} ORDER BY archived_at NULLS FIRST, lower(title), id LIMIT 500`,
      [owner, ...params],
    )
  ).rows.map(routineOf);
}
async function recordsBetween(tx: Queryable, owner: string, from: string, to: string) {
  return (
    await tx.query<Row>(
      `SELECT * FROM routine_occurrences WHERE owner_id=$1 AND scope='pessoal'
       AND ((original_date BETWEEN $2::date AND $3::date) OR (date BETWEEN $2::date AND $3::date))`,
      [owner, from, to],
    )
  ).rows.map(recordOf);
}
async function context(tx: Queryable, owner: string, now: Date) {
  const policy = (await loadPolicy(tx, owner)).policy;
  return { policy, today: civilDay(now, policy?.timezone ?? 'Europe/Madrid') };
}
async function occurrencesBetween(tx: Queryable, owner: string, from: string, to: string, policy: SchedulingPolicy | null) {
  // Records may move up to ROUTINE_POSTPONE_DAYS away from their original day.
  const routines = await routinesOf(tx, owner);
  const records = await recordsBetween(tx, owner, from, to);
  return { routines, occurrences: routineOccurrences({ routines, records, from, to, policy }) };
}

// ---------- Leitura ----------
const checkDate = (value: unknown, label = 'Data') => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T12:00:00Z`)))
    fail('VALIDATION_ERROR', `${label}: use AAAA-MM-DD.`);
  return value as string;
};
const checkId = (value: unknown) => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) fail('VALIDATION_ERROR', 'Identificador inválido.');
  return (value as string).toLowerCase();
};
export async function readRoutine(tx: Queryable, owner: string, scope: Scope, input: unknown, now: Date): Promise<unknown> {
  if (scope !== 'pessoal') fail('VALIDATION_ERROR', 'A Rotina pertence ao âmbito pessoal.');
  const q = record(input, ['view'], ['id', 'date', 'from', 'to']);
  const { policy, today } = await context(tx, owner, now);
  switch (q.view) {
    case 'rules':
      return routinesOf(tx, owner);
    case 'rule': {
      const id = checkId(q.id);
      const routine = (await routinesOf(tx, owner, 'AND id=$2', [id]))[0] ?? notFound('Rotina');
      const from = addDays(today, -27),
        to = addDays(today, 14);
      const { occurrences } = await occurrencesBetween(tx, owner, from, to, policy);
      return { routine, occurrences: occurrences.filter((o) => o.routineId === id) };
    }
    case 'day': {
      const date = q.date === undefined ? today : checkDate(q.date);
      const { routines, occurrences } = await occurrencesBetween(tx, owner, date, date, policy);
      const items = occurrences.filter((o) => o.date === date || o.originalDate === date);
      const weekStart = weekStartOf(date);
      const flexible = routineFlexibleLines(routines, await recordsBetween(tx, owner, weekStart, addDays(weekStart, 6)), date);
      return {
        date,
        today,
        rest: isPolicyRestDay(policy, date) && !hasManualRestException(policy, date),
        items,
        plannedMinutes: routineSlots(items, date).filter((s) => s.date === date).reduce((sum, s) => sum + s.minutes, 0),
        flexible,
      } satisfies RoutineDay;
    }
    case 'review': {
      const to = today,
        from = addDays(today, -6);
      const { routines, occurrences } = await occurrencesBetween(tx, owner, from, to, policy);
      return { from, to, lines: routineReview(occurrences, routines, from, to) } satisfies RoutineReview;
    }
    case 'conflicts': {
      const from = q.from === undefined ? today : checkDate(q.from, 'Início');
      const to = q.to === undefined ? addDays(from, 13) : checkDate(q.to, 'Fim');
      if (to < from) fail('VALIDATION_ERROR', 'O fim do período vem antes do início.');
      if (addDays(from, 61) < to) fail('VALIDATION_ERROR', 'Consulte no máximo 62 dias por vez.');
      return { from, to, items: await routineConflicts(tx, owner, from, to, policy) } satisfies RoutineConflicts;
    }
    default:
      return fail('VALIDATION_ERROR', 'Consulta da Rotina desconhecida.');
  }
}
/** Personal timed tasks (open, not archived) against still-planned timed routine blocks. */
export async function routineConflicts(
  tx: Queryable,
  owner: string,
  from: string,
  to: string,
  policy: SchedulingPolicy | null,
) {
  const { occurrences } = await occurrencesBetween(tx, owner, from, to, policy);
  const tasks = (
    await tx.query<{ id: string; title: string; plannedDate: string; plannedTime: string; estimateMinutes: number | null }>(
      `SELECT id,title,to_char(planned_date,'YYYY-MM-DD') AS "plannedDate",planned_time AS "plannedTime",estimate_minutes AS "estimateMinutes"
       FROM tasks WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND archived_at IS NULL
       AND status NOT IN ('completed','cancelled') AND planned_time IS NOT NULL AND planned_date BETWEEN $2::date AND $3::date`,
      [owner, from, to],
    )
  ).rows;
  return routineTaskConflicts(
    occurrences.filter((o) => o.date >= from && o.date <= to),
    tasks,
  );
}
/** Capacity input for the Central (day-plan): still-planned occurrences in [from, to]. */
export async function routineCapacitySlots(
  tx: Queryable,
  owner: string,
  scope: Scope,
  from: string,
  to: string,
  today: string,
  policy: SchedulingPolicy | null,
): Promise<RoutineSlot[]> {
  if (scope !== 'pessoal' || to < today) return [];
  const { occurrences } = await occurrencesBetween(tx, owner, from > today ? from : today, to, policy);
  return routineSlots(occurrences, today);
}
export async function routineCalendarItems(
  tx: Queryable,
  owner: string,
  scope: Scope,
  from: string,
  to: string,
  policy: SchedulingPolicy | null,
): Promise<CalendarItem[]> {
  if (scope !== 'pessoal') return [];
  const { occurrences } = await occurrencesBetween(tx, owner, from, to, policy);
  return occurrences
    .filter((o) => o.date >= from && o.date <= to && o.state !== 'skipped')
    .map((o) => ({
      sourceType: 'routine',
      sourceId: o.routineId,
      occurrenceKey: o.originalDate,
      kind: 'routine',
      date: o.date,
      time: o.time,
      minutes: o.minutes,
      title: o.title,
      dueKind: null,
      done: o.state === 'done',
      projected: !o.materialized,
      linkedTaskId: null,
    }));
}

// ---------- Escrita ----------
type Result = { entityId: string; projectId: null; eventType: DomainEvent['type']; before: unknown; after: unknown };
async function lockedRoutine(tx: Queryable, owner: string, id: string) {
  const row = (await tx.query<Row>("SELECT * FROM routines WHERE owner_id=$1 AND scope='pessoal' AND id=$2 FOR UPDATE", [owner, id])).rows[0];
  return row ? routineOf(row) : notFound('Rotina');
}
async function lockedRecord(tx: Queryable, owner: string, routineId: string, originalDate: string) {
  const row = (
    await tx.query<Row>(
      "SELECT * FROM routine_occurrences WHERE owner_id=$1 AND scope='pessoal' AND routine_id=$2 AND original_date=$3::date FOR UPDATE",
      [owner, routineId, originalDate],
    )
  ).rows[0];
  return row ? recordOf(row) : null;
}
const dayDistance = (a: string, b: string) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000;

export async function executeRoutine(
  tx: Queryable,
  owner: string,
  command: RoutineCommand,
  now: string,
  source: OperationSource,
): Promise<Result> {
  const { policy, today } = await context(tx, owner, new Date(now));
  switch (command.type) {
    case 'routine.create': {
      const id = randomUUID();
      await tx.query(
        `INSERT INTO routines(id,owner_id,scope,title,kind,steps,minutes,time,recurrence,quantity_unit,quantity_target,source,created_at,updated_at,rest_mode,reserve_capacity)
         VALUES($1,$2,'pessoal',$3,$4,$5::jsonb,$6,$7,$8::jsonb,$9,$10,$11,$12,$12,$13,$14)`,
        [id, owner, command.title, command.kind, JSON.stringify(command.steps), command.minutes, command.time, JSON.stringify(command.recurrence), command.quantityUnit, command.quantityTarget, source, now, command.restMode ?? 'respect', command.reserveCapacity ?? true],
      );
      return { entityId: id, projectId: null, eventType: 'routine.created', before: null, after: await lockedRoutine(tx, owner, id) };
    }
    case 'routine.update': {
      const before = await lockedRoutine(tx, owner, command.routineId);
      if (before.version !== command.expectedVersion) conflict('A rotina');
      if (before.archivedAt) fail('INVALID_STATE', 'Restaure a rotina antes de editar.');
      // ROT-05: the previous rule stays valid for the days before today; records keep their own snapshot.
      const nextSpec = {
        time: command.time,
        minutes: command.minutes,
        recurrence: command.recurrence,
        restMode: command.restMode ?? 'respect',
        reserveCapacity: command.reserveCapacity ?? true,
      };
      const previousSpec = routineSpecAt({ ...before, revisions: [] }, today);
      const stored = (spec: typeof nextSpec) =>
        JSON.stringify({ ...spec, recurrence: { perWeek: null, everyDays: null, pausedRanges: [], ...spec.recurrence } });
      const revisions =
        stored(previousSpec) === stored(nextSpec)
          ? before.revisions
          : [...before.revisions, { until: today, spec: previousSpec }].slice(-ROUTINE_MAX_REVISIONS);
      await tx.query(
        `UPDATE routines SET title=$3,kind=$4,steps=$5::jsonb,minutes=$6,time=$7,recurrence=$8::jsonb,quantity_unit=$9,quantity_target=$10,version=version+1,source=$11,updated_at=$12,
         rest_mode=$13,reserve_capacity=$14,revisions=$15::jsonb
         WHERE owner_id=$1 AND id=$2`,
        [owner, command.routineId, command.title, command.kind, JSON.stringify(command.steps), command.minutes, command.time, JSON.stringify(command.recurrence), command.quantityUnit, command.quantityTarget, source, now, nextSpec.restMode, nextSpec.reserveCapacity, JSON.stringify(revisions)]
      );
      return { entityId: command.routineId, projectId: null, eventType: 'routine.updated', before, after: await lockedRoutine(tx, owner, command.routineId) };
    }
    case 'routine.pause':
    case 'routine.resume':
    case 'routine.archive':
    case 'routine.restore': {
      const before = await lockedRoutine(tx, owner, command.routineId);
      if (before.version !== command.expectedVersion) conflict('A rotina');
      const t = command.type;
      if (t === 'routine.pause' || t === 'routine.resume') {
        if (before.archivedAt) fail('INVALID_STATE', 'A rotina está arquivada.');
        const status = t === 'routine.pause' ? 'paused' : 'active';
        if (before.status === status) fail('INVALID_STATE', status === 'paused' ? 'A rotina já está pausada.' : 'A rotina já está ativa.');
        await tx.query('UPDATE routines SET status=$3,version=version+1,source=$4,updated_at=$5 WHERE owner_id=$1 AND id=$2', [owner, command.routineId, status, source, now]);
      } else {
        const archive = t === 'routine.archive';
        if (archive === Boolean(before.archivedAt)) fail('INVALID_STATE', archive ? 'A rotina já está arquivada.' : 'A rotina não está arquivada.');
        await tx.query('UPDATE routines SET archived_at=$3,version=version+1,source=$4,updated_at=$5 WHERE owner_id=$1 AND id=$2', [owner, command.routineId, archive ? now : null, source, now]);
      }
      const eventType = ({ 'routine.pause': 'routine.paused', 'routine.resume': 'routine.resumed', 'routine.archive': 'routine.archived', 'routine.restore': 'routine.restored' } as const)[t];
      return { entityId: command.routineId, projectId: null, eventType, before, after: await lockedRoutine(tx, owner, command.routineId) };
    }
    case 'routineOccurrence.record':
    case 'routineOccurrence.postpone':
    case 'routineOccurrence.reset': {
      const routine = await lockedRoutine(tx, owner, command.routineId);
      if (routine.archivedAt) fail('INVALID_STATE', 'A rotina está arquivada.');
      const before = await lockedRecord(tx, owner, command.routineId, command.originalDate);
      if ((before?.version ?? 0) !== command.expectedVersion) conflict('A ocorrência');
      const spec = routineSpecAt(routine, command.originalDate);
      const flexible = routineIsFlexible(spec.recurrence);
      if (!before) {
        if (command.type === 'routineOccurrence.reset') return notFound('Ocorrência registrada');
        if (routine.status !== 'active') fail('INVALID_STATE', 'Retome a rotina para registrar novas ocorrências.');
        if (!routineAcceptsDate(routine, command.originalDate, policy))
          fail('VALIDATION_ERROR', 'Esta data não é uma ocorrência desta rotina.');
      }
      if (flexible && command.type === 'routineOccurrence.postpone')
        fail('VALIDATION_ERROR', 'Meta por semana não tem dia fixo: não há o que adiar. Registre quando fizer.');
      const key = { routineId: command.routineId, originalDate: command.originalDate };
      if (command.type === 'routineOccurrence.reset') {
        await tx.query("DELETE FROM routine_occurrences WHERE owner_id=$1 AND scope='pessoal' AND routine_id=$2 AND original_date=$3::date", [owner, command.routineId, command.originalDate]);
        return { entityId: command.routineId, projectId: null, eventType: 'routineOccurrence.reset', before: { ...key, ...before }, after: null };
      }
      const effective = before?.date ?? command.originalDate;
      // ROT-05: a record keeps the rule as it was when materialized (steps, unit), even after later edits.
      const snap = before?.snapshot ?? null;
      const steps = snap?.steps ?? routine.steps;
      const kind = snap?.kind ?? routine.kind;
      const unit = snap ? snap.quantityUnit : routine.quantityUnit;
      let doneOn: string | null = before?.doneOn ?? null;
      if (command.type === 'routineOccurrence.record') {
        // Execução antecipada (dia previsto no futuro) é aceita e guarda o dia real; nunca um fato futuro.
        const early = effective > today;
        if (command.state === 'skipped' && early) fail('INVALID_STATE', 'Só é possível pular ocorrências de hoje ou de dias anteriores.');
        if (flexible && (early || command.state === 'skipped'))
          fail('INVALID_STATE', 'Meta por semana registra só o que já aconteceu; não se pula.');
        if (command.state === 'skipped') doneOn = null;
        else {
          doneOn = command.doneOn ?? (early ? today : effective);
          if (doneOn > today) fail('VALIDATION_ERROR', 'O dia da execução não pode estar no futuro.');
        }
        if (command.completedSteps.some((s) => s >= steps.length)) fail('VALIDATION_ERROR', 'Passo inexistente nesta rotina.');
        if (command.state === 'done' || command.state === 'partial') {
          if (kind === 'sequence') {
            const all = steps.map((_, i) => i);
            const complete = command.completedSteps.length === all.length && command.completedSteps.every((s, i) => s === all[i]);
            if (command.state === 'done' && !complete)
              fail('VALIDATION_ERROR', 'Marque todos os passos da sequência para registrar como feita.');
            if (command.state === 'partial' && (complete || !command.completedSteps.length))
              fail('VALIDATION_ERROR', 'Execução parcial: marque alguns passos, não todos nem nenhum.');
          } else {
            if (command.completedSteps.length) fail('VALIDATION_ERROR', 'Hábito não tem passos.');
            if (command.state === 'partial' && (command.quantity === null || !unit))
              fail('VALIDATION_ERROR', 'Execução parcial de hábito pede a quantidade já feita.');
          }
          if (command.quantity !== null && !unit) fail('VALIDATION_ERROR', 'Esta rotina não mede quantidade.');
        }
      } else {
        if (before && before.status !== 'pending') fail('INVALID_STATE', 'Ocorrência já registrada. Desfaça o registro antes de adiar.');
        if (command.date === command.originalDate) fail('VALIDATION_ERROR', 'Escolha uma data diferente do dia original (ou desfaça o adiamento).');
        if (command.date < today) fail('VALIDATION_ERROR', 'Adie para hoje ou um dia futuro.');
        if (dayDistance(command.date, command.originalDate) > ROUTINE_POSTPONE_DAYS)
          fail('VALIDATION_ERROR', `Adie no máximo ${ROUTINE_POSTPONE_DAYS} dias a partir do dia original.`);
        if (spec.restMode !== 'also' && isPolicyRestDay(policy, command.date) && !hasManualRestException(policy, command.date))
          fail('INVALID_STATE', 'É um dia de descanso. Registre uma exceção para essa data ou escolha um dia útil.');
      }
      const values =
        command.type === 'routineOccurrence.record'
          ? { date: effective, time: before?.time ?? spec.time, status: command.state, steps: command.completedSteps, quantity: command.quantity, note: command.note }
          : { date: command.date, time: command.time, status: 'pending', steps: [], quantity: null, note: '' };
      const snapshot = JSON.stringify({ title: routine.title, kind: routine.kind, steps: routine.steps, quantityUnit: routine.quantityUnit, quantityTarget: routine.quantityTarget, reserve: spec.reserveCapacity });
      if (before)
        await tx.query(
          `UPDATE routine_occurrences SET date=$4::date,time=$5,status=$6,completed_steps=$7::jsonb,quantity=$8,note=$9,version=version+1,source=$10,updated_at=$11,done_on=$12::date
           WHERE owner_id=$1 AND routine_id=$2 AND original_date=$3::date`,
          [owner, command.routineId, command.originalDate, values.date, values.time, values.status, JSON.stringify(values.steps), values.quantity, values.note, source, now, command.type === 'routineOccurrence.record' ? doneOn : null],
        );
      else
        await tx.query(
          `INSERT INTO routine_occurrences(id,owner_id,scope,routine_id,original_date,date,time,status,completed_steps,quantity,note,minutes,source,created_at,updated_at,snapshot,done_on)
           VALUES($1,$2,'pessoal',$3,$4::date,$5::date,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$13,$14::jsonb,$15::date)`,
          [randomUUID(), owner, command.routineId, command.originalDate, values.date, values.time, values.status, JSON.stringify(values.steps), values.quantity, values.note, spec.minutes, source, now, snapshot, command.type === 'routineOccurrence.record' ? doneOn : null],
        );
      const after = await lockedRecord(tx, owner, command.routineId, command.originalDate);
      return {
        entityId: command.routineId,
        projectId: null,
        eventType: command.type === 'routineOccurrence.record' ? 'routineOccurrence.recorded' : 'routineOccurrence.postponed',
        before: before ? { ...key, ...before } : null,
        after,
      };
    }
  }
}
/** Per original date: occurrences planned and done (for Saúde series; no streak). */
export async function routineDailyCounts(tx: Queryable, owner: string, from: string, to: string, policy: SchedulingPolicy | null) {
  const { occurrences } = await occurrencesBetween(tx, owner, from, to, policy);
  const map = new Map<string, { done: number; planned: number }>();
  for (const o of occurrences) {
    if (o.originalDate < from || o.originalDate > to) continue;
    const entry = map.get(o.originalDate) ?? { done: 0, planned: 0 };
    entry.planned += 1;
    if (o.state === 'done') entry.done += 1;
    map.set(o.originalDate, entry);
  }
  return map;
}
