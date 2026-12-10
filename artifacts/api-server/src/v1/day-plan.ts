// Item 3 — persistence and commands for the scheduling policy, Central, calendar and replanning.
// Contract: design/v1/Calendario e capacidade.md
import { createHash, randomUUID } from 'node:crypto';
import type {
  CalendarItem,
  CalendarView,
  OccupancyInterval,
  PlanProposal,
  DayOverview,
  DayPlanBatch,
  DayPlanCommand,
  DomainEvent,
  OperationSource,
  ReplanPreview,
  ReplanRequest,
  SchedulingPolicy,
  Scope,
  StoredSchedulingPolicy,
  StudyBlock,
  Task,
} from '@imperador/contracts';
import {
  type BusyInput,
  DomainError,
  addCivilDays,
  civilDay,
  civilMinutesInTimeZone,
  dayOccupations,
  detectConflicts,
  dayOverview,
  parseSchedulingPolicy,
  previewReplan,
  proposePlan,
  projectCalendar,
  referenceSchedulingPolicy,
  restCalendar,
} from '@imperador/domain';
import { effectiveTimeZoneName } from './timezone';
import { assertTaskSchedule } from '@imperador/domain/src/task-depth';
import { iso, readState, type Queryable } from './read-model';
import { civil, studyEntity } from './studies-storage';
import { financeCalendarItems } from './finance';
import { routineCalendarItems, routineCapacitySlots } from './routine';
import { focusCalendarItems, milestoneCalendarItems, studySessionCalendarItems } from './calendar-sources';
import { eventBusyForDay, eventCalendarItems, readCalendarEvents } from './calendar-events';


export async function loadPolicy(tx: Queryable, owner: string): Promise<StoredSchedulingPolicy> {
  const row = (
    await tx.query<{ policy: SchedulingPolicy; version: number; updated_at: unknown }>(
      'SELECT policy, version, updated_at FROM scheduling_policies WHERE owner_id=$1',
      [owner],
    )
  ).rows[0];
  return {
    policy: row ? parseSchedulingPolicy(row.policy) : null,
    version: row?.version ?? 0,
    updatedAt: row ? iso(row.updated_at as string | Date) : null,
    reference: referenceSchedulingPolicy(),
  };
}
/** Rest calendar for explicit commands; generators never consult the manual exception. */
export async function ownerRestCalendar(tx: Queryable, owner: string) {
  return restCalendar((await loadPolicy(tx, owner)).policy);
}
async function readBlocks(tx: Queryable, owner: string, scope: Scope): Promise<StudyBlock[]> {
  if (scope !== 'pessoal') return [];
  const rows = (
    await tx.query<Record<string, unknown> & { data: Record<string, unknown> }>(
      "SELECT * FROM study_blocks WHERE owner_id=$1 AND scope='pessoal' AND status='planned' AND deleted_at IS NULL AND archived_at IS NULL",
      [owner],
    )
  ).rows;
  return rows.map((row) => ({
    ...studyEntity<StudyBlock>(row as never),
    curriculumId: row.curriculum_id as string,
    subjectId: row.subject_id as string,
    taskId: (row.task_id as string | null) ?? null,
    date: civil(row.date)!,
    status: row.status as StudyBlock['status'],
  }));
}
export async function planningInputs(tx: Queryable, owner: string, scope: Scope, now: Date, range?: { from: string; to: string }) {
  const stored = await loadPolicy(tx, owner);
  const state = await readState(tx, owner, scope, now);
  const timezone = await effectiveTimeZoneName(tx, owner);
  const today = civilDay(now, timezone);
  const { from, to } = range ?? { from: today, to: today };
  const routines = await routineCapacitySlots(tx, owner, scope, from, to, today, stored.policy);
  const blocks = await readBlocks(tx, owner, scope);
  const ownEvents = await readCalendarEvents(tx, owner, scope, from, to);
  const events: BusyInput[] = [];
  const days: string[] = [];
  const okDay = (d: string) => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d);
  if (okDay(from) && okDay(to)) for (let day = from; day <= to && days.length < 62; day = addCivilDays(day, 1)) days.push(day);
  for (const day of days)
    for (const busy of eventBusyForDay(ownEvents, day))
      events.push({ date: day, time: busy.time, minutes: busy.minutes, class: busy.class });
  // CEN-03: o outro âmbito disputa o mesmo tempo físico; só o tempo atravessa, nunca o conteúdo.
  const other: Scope = scope === 'pessoal' ? 'profissional' : 'pessoal';
  const otherState = await readState(tx, owner, other, now);
  const otherBlocks = await readBlocks(tx, owner, other);
  const otherRoutines = await routineCapacitySlots(tx, owner, other, from, to, today, stored.policy);
  const otherEvents = await readCalendarEvents(tx, owner, other, from, to);
  const foreign: BusyInput[] = [];
  for (const day of days) {
    const otherBusy = eventBusyForDay(otherEvents, day).map((b) => ({ date: day, time: b.time, minutes: b.minutes, class: b.class }));
    const occ = dayOccupations({ day, scope: other, today, policy: stored.policy, tasks: otherState.tasks as Task[], blocks: otherBlocks, programs: otherState.studyPrograms, routines: otherRoutines, events: otherBusy });
    const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    for (const interval of occ.timed) foreign.push({ date: day, time: clock(interval.start), minutes: interval.end - interval.start, class: 'fixed' });
    if (occ.unscheduledMinutes) foreign.push({ date: day, time: null, minutes: occ.unscheduledMinutes, class: 'flexible' });
    for (let i = 0; i < occ.unknownDurations; i += 1) foreign.push({ date: day, time: null, minutes: null, class: 'flexible' });
  }
  return {
    stored,
    policy: stored.policy,
    timeZone: timezone,
    today,
    tasks: state.tasks as Task[],
    programs: state.studyPrograms,
    blocks,
    // Personal routines enter the capacity union directly (Item 4).
    routines,
    events,
    foreign,
    ownEvents,
  };
}
export async function readDayOverview(
  tx: Queryable,
  owner: string,
  scope: Scope,
  now: Date,
): Promise<DayOverview> {
  const input = await planningInputs(tx, owner, scope, now);
  // Foco na Central: a tarefa da execução de foco ativa (mesmo âmbito) sobe com "Em foco agora".
  const focus = (
    await tx.query<{ task_id: string | null }>(
      "SELECT task_id FROM focus_executions WHERE owner_id=$1 AND scope=$2 AND status='active' AND task_id IS NOT NULL LIMIT 1",
      [owner, scope],
    )
  ).rows[0];
  const lifecycle = (
    await tx.query<{ id: string; lifecycle: string; archived: boolean }>(
      "SELECT id,lifecycle,archived_at IS NOT NULL AS archived FROM projects WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND (archived_at IS NOT NULL OR lifecycle IN ('paused','abandoned','planned'))",
      [owner, scope],
    )
  ).rows;
  const overview = dayOverview({
    ...input,
    day: input.today,
    now,
    scope,
    focusTaskId: focus?.task_id ?? null,
    pausedProjectIds: lifecycle.filter((p) => p.archived || p.lifecycle === 'paused' || p.lifecycle === 'abandoned').map((p) => p.id),
    plannedProjectIds: lifecycle.filter((p) => !p.archived && p.lifecycle === 'planned').map((p) => p.id),
  });
  // V2: incluir conflitos do dia na Central (mesma fonte única de ocupação do calendário).
  const todayItems = [
    ...projectCalendar({ ...input, scope, from: input.today, to: input.today }),
    ...eventCalendarItems(input.ownEvents, input.today, input.today),
  ];
  const conflicts = conflictsWithOtherScope(todayItems, input.foreign, input.today, input.today);
  const overviewWithConflicts: DayOverview = { ...overview, conflicts };
  if (scope !== 'pessoal') return overviewWithConflicts;
  // Revisões de estudo: só contagem (e a heurística de 30 s/cartão); nunca entram na capacidade.
  const upcomingDays = 7;
  const counts = (
    await tx.query<{ due: number; upcoming: number }>(
      `SELECT count(*) FILTER (WHERE planned_date <= $2::date)::integer AS due,
              count(*) FILTER (WHERE planned_date > $2::date AND planned_date <= ($2::date + $3::integer))::integer AS upcoming
       FROM study_reviews WHERE owner_id=$1 AND scope='pessoal' AND status='active' AND archived_at IS NULL AND deleted_at IS NULL`,
      [owner, input.today, upcomingDays],
    )
  ).rows[0];
  const due = Number(counts?.due ?? 0);
  return { ...overviewWithConflicts, studyReviews: { due, upcoming: Number(counts?.upcoming ?? 0), upcomingDays, estimatedMinutes: due > 0 ? Math.max(1, Math.round((due * 30) / 60)) : null } };
}
export async function readCalendar(
  tx: Queryable,
  owner: string,
  scope: Scope,
  from: unknown,
  to: unknown,
  now: Date,
): Promise<CalendarView> {
  const input = await planningInputs(tx, owner, scope, now, { from: from as string, to: to as string });
  const items = projectCalendar({
    ...input,
    scope,
    from: from as string,
    to: to as string,
  });
  // Finance obligations join by due date with their own ID (one truth, another view).
  const finance = await financeCalendarItems(tx, owner, scope, from as string, to as string, input.today);
  const routine = await routineCalendarItems(tx, owner, scope, from as string, to as string, input.policy);
  // G1: project milestones and registered focus blocks, also by their own IDs.
  const milestones = await milestoneCalendarItems(tx, owner, scope, from as string, to as string);
  const focus = await focusCalendarItems(tx, owner, scope, from as string, to as string, input.timeZone);
  const studied = await studySessionCalendarItems(tx, owner, scope, from as string, to as string, input.timeZone);
  const eventItems = eventCalendarItems(input.ownEvents, from as string, to as string);
  const merged = [...items, ...finance, ...routine, ...milestones, ...focus, ...studied, ...eventItems].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
  return { from: from as string, to: to as string, today: input.today, items: merged, events: input.ownEvents, conflicts: conflictsWithOtherScope(merged, input.foreign, from as string, to as string) };
}
/** CAL-04: conflitos do próprio âmbito + sobreposições com o tempo ocupado do outro (sem conteúdo; nunca bloqueiam). */
function conflictsWithOtherScope(items: readonly CalendarItem[], foreignBusy: readonly BusyInput[], from: string, to: string) {
  const foreign: OccupancyInterval[] = foreignBusy
    .filter((b): b is BusyInput & { date: string } => Boolean(b.time && b.minutes && b.date && b.date >= from && b.date <= to))
    .map((b) => {
      const start = Number(b.time!.slice(0, 2)) * 60 + Number(b.time!.slice(3, 5));
      return { key: `foreign:${b.date}:${b.time}`, date: b.date, start, end: start + b.minutes!, class: 'flexible' as const, title: null, foreign: true };
    });
  return detectConflicts([...occupancyOf(items), ...foreign]).map((c) => (c.a.startsWith('foreign:') || c.b.startsWith('foreign:') ? { ...c, kind: 'flexible_overlap' as const, foreign: true } : c));
}
/** CAL-04: ocupações com horário e duração conhecidos; informação sem impacto temporal fica de fora. */
function occupancyOf(items: readonly CalendarItem[]): OccupancyInterval[] {
  const out: OccupancyInterval[] = [];
  for (const item of items) {
    if (!item.time || item.minutes === null || item.done) continue;
    const cls =
      item.kind === 'event' ? (item.nature === 'flexible' ? 'flexible' : 'fixed') : item.kind === 'study_reservation' ? 'optional' : item.kind === 'execution' || item.kind === 'study_block' || item.kind === 'routine' ? 'flexible' : null;
    if (!cls) continue;
    const [h, m] = item.time.split(':').map(Number);
    out.push({ key: `${item.sourceType}:${item.sourceId}:${item.occurrenceKey}`, date: item.date, start: h * 60 + m, end: h * 60 + m + item.minutes, class: cls, title: item.title, foreign: false });
  }
  return out;
}
function fingerprintOf(material: string) {
  return createHash('sha256').update(material).digest('hex');
}
export async function readReplanPreview(
  tx: Queryable,
  owner: string,
  scope: Scope,
  request: ReplanRequest,
  now: Date,
): Promise<ReplanPreview> {
  const input = await planningInputs(tx, owner, scope, now, { from: request.day, to: request.day });
  const { material, ...preview } = previewReplan({ ...input, request, scope, nowMinutes: civilMinutesInTimeZone(now, input.timeZone) });
  return { ...preview, fingerprint: fingerprintOf(material) };
}
/** CAL-06: proposta determinística do planejador (somente leitura; o aceite é um comando próprio). */
export async function readPlanProposal(
  tx: Queryable,
  owner: string,
  scope: Scope,
  request: { from: string; to: string; taskIds: string[] | null },
  now: Date,
): Promise<PlanProposal> {
  const input = await planningInputs(tx, owner, scope, now, { from: request.from, to: request.to });
  const nowMinutes = civilMinutesInTimeZone(now, input.timeZone);
  const { material, versions: _versions, ...proposal } = proposePlan({ ...input, scope, from: request.from, to: request.to, nowMinutes, taskIds: request.taskIds });
  return { ...proposal, fingerprint: fingerprintOf(material) };
}
export async function readDayPlanBatch(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
): Promise<DayPlanBatch> {
  const row = (
    await tx.query<Record<string, unknown>>(
      'SELECT * FROM day_plan_batches WHERE owner_id=$1 AND scope=$2 AND id=$3',
      [owner, scope, id],
    )
  ).rows[0];
  if (!row) throw new DomainError('NOT_FOUND', 'Replanejamento não encontrado neste âmbito.');
  return batchOf(row);
}
/** CEN-07: histórico recuperável (aplicados e desfeitos), do mais recente para o mais antigo. */
export async function listDayPlanBatches(
  tx: Queryable,
  owner: string,
  scope: Scope,
  limit = 200,
): Promise<DayPlanBatch[]> {
  const rows = (
    await tx.query<Record<string, unknown>>(
      'SELECT b.* FROM day_plan_batches b WHERE b.owner_id=$1 AND b.scope=$2 ORDER BY b.created_at DESC, (SELECT max(r.revision) FROM command_receipts r WHERE r.owner_id=b.owner_id AND r.scope=b.scope AND r.operation_id=b.operation_id) DESC NULLS LAST, b.id DESC LIMIT $3',
      [owner, scope, Math.max(1, Math.min(500, Math.trunc(limit)))],
    )
  ).rows;
  return rows.map(batchOf);
}
function batchOf(row: Record<string, unknown>): DayPlanBatch {
  return {
    id: row.id as string,
    scope: row.scope as Scope,
    day: civil(row.day)!,
    status: row.status as DayPlanBatch['status'],
    items: row.items as DayPlanBatch['items'],
    version: row.version as number,
    createdAt: iso(row.created_at as string | Date)!,
    undoneAt: row.undone_at ? iso(row.undone_at as string | Date) : null,
  };
}
async function setPlanning(
  tx: Queryable,
  owner: string,
  scope: Scope,
  taskId: string,
  expectedVersion: number,
  plannedDate: string | null,
  plannedTime: string | null,
  now: string,
  planningFlexible?: boolean,
) {
  const updated = await tx.query<{ version: number }>(
    `UPDATE tasks SET planned_date=$5, planned_time=$6, version=version+1, updated_at=$7, planning_flexible=COALESCE($8,planning_flexible)
     WHERE owner_id=$1 AND scope=$2 AND id=$3 AND version=$4 AND deleted_at IS NULL RETURNING version`,
    [owner, scope, taskId, expectedVersion, plannedDate, plannedTime, now, planningFlexible ?? null],
  );
  if (!updated.rows[0])
    throw new DomainError(
      'VERSION_CONFLICT',
      'Uma tarefa mudou depois da prévia. Revise o replanejamento.',
    );
  return updated.rows[0].version;
}
async function assertSchedules(tx: Queryable, owner: string, scope: Scope, ids: string[]) {
  const calendar = await ownerRestCalendar(tx, owner);
  const tasks = (await readState(tx, owner, scope)).tasks;
  for (const id of ids) {
    const task = tasks.find((t) => t.id === id);
    if (task) assertTaskSchedule(task, tasks, calendar);
  }
}

/** Executor extension: returns the event/audit material; receipts and events stay central. */
export async function executeDayPlan(
  tx: Queryable,
  owner: string,
  command: DayPlanCommand,
  now: string,
  _revision: number,
  source: OperationSource,
  operationId: string,
): Promise<{
  entityId: string;
  projectId: string | null;
  eventType: DomainEvent['type'];
  before: unknown;
  after: unknown;
}> {
  if (command.type === 'schedulingPolicy.save') {
    const current = await loadPolicy(tx, owner);
    if (current.version !== command.expectedVersion)
      throw new DomainError('VERSION_CONFLICT', 'As preferências mudaram. Confira a versão atual.');
    if (current.version === 0)
      await tx.query(
        'INSERT INTO scheduling_policies(owner_id,policy,version,source,created_at,updated_at) VALUES($1,$2,1,$3,$4,$4)',
        [owner, JSON.stringify(command.policy), source, now],
      );
    else
      await tx.query(
        'UPDATE scheduling_policies SET policy=$2, version=version+1, source=$3, updated_at=$4 WHERE owner_id=$1',
        [owner, JSON.stringify(command.policy), source, now],
      );
    return {
      entityId: owner,
      projectId: null,
      eventType: 'schedulingPolicy.saved',
      before: current.policy ? { policy: current.policy, version: current.version } : null,
      after: { policy: command.policy, version: current.version + 1 },
    };
  }
  if (command.type === 'dayPlan.schedule') {
    const proposal = await readPlanProposal(tx, owner, command.scope, { from: command.from, to: command.to, taskIds: command.taskIds }, new Date(now));
    const matches = (move: (typeof command.moves)[number]) => {
      const planned = proposal.items.find((item) => item.taskId === move.taskId);
      return Boolean(planned && planned.date === move.plannedDate && planned.time === move.plannedTime && planned.expectedVersion === move.expectedVersion);
    };
    // CEN-07: no aceite parcial um item que mudou é recusado sozinho; os independentes seguem.
    if (command.partial ? !command.moves.some(matches) : proposal.fingerprint !== command.fingerprint)
      throw new DomainError('VERSION_CONFLICT', 'O dia mudou depois da proposta. Peça uma nova proposta antes de aceitar.');
    const items: DayPlanBatch['items'] = [];
    for (const move of command.partial ? command.moves.filter(matches) : command.moves) {
      if (!matches(move)) throw new DomainError('VALIDATION_ERROR', 'Um dos itens não faz parte da proposta atual.');
      const before = (await readState(tx, owner, command.scope)).tasks.find((t) => t.id === move.taskId);
      const version = await setPlanning(tx, owner, command.scope, move.taskId, move.expectedVersion, move.plannedDate, move.plannedTime, now, true);
      items.push({
        taskId: move.taskId,
        before: { plannedDate: before?.plannedDate ?? null, plannedTime: before?.plannedTime ?? null, version: move.expectedVersion, planningFlexible: before?.planningFlexible ?? false },
        after: { plannedDate: move.plannedDate, plannedTime: move.plannedTime, version, planningFlexible: true },
      });
    }
    await assertSchedules(tx, owner, command.scope, items.map((i) => i.taskId));
    const id = randomUUID();
    await tx.query(
      `INSERT INTO day_plan_batches(id,owner_id,scope,day,status,items,operation_id,version,source,created_at)
       VALUES($1,$2,$3,$4,'applied',$5,$6,1,$7,$8)`,
      [id, owner, command.scope, command.from, JSON.stringify(items), operationId, source, now],
    );
    return {
      entityId: id,
      projectId: null,
      eventType: 'dayPlan.scheduled',
      before: { tasks: items.map((i) => ({ taskId: i.taskId, ...i.before })) },
      after: { batchId: id, tasks: items.map((i) => ({ taskId: i.taskId, ...i.after })) },
    };
  }
  if (command.type === 'dayPlan.replan') {
    const preview = await readReplanPreview(
      tx,
      owner,
      command.scope,
      { day: command.day, taskIds: command.moves.map((m) => m.taskId) },
      new Date(now),
    );
    const same =
      preview.moves.length === command.moves.length &&
      preview.moves.every((m, i) => {
        const sent = command.moves[i];
        return (
          sent.taskId === m.taskId &&
          sent.expectedVersion === m.expectedVersion &&
          sent.plannedDate === m.after.plannedDate &&
          sent.plannedTime === m.after.plannedTime
        );
      });
    const stillValid = (sent: (typeof command.moves)[number]) =>
      preview.moves.some(
        (m) =>
          m.taskId === sent.taskId &&
          m.expectedVersion === sent.expectedVersion &&
          m.after.plannedDate === sent.plannedDate &&
          m.after.plannedTime === sent.plannedTime,
      );
    // CEN-07: no aceite parcial, o que mudou é recusado sozinho e os movimentos independentes são aplicados.
    if (command.partial ? !command.moves.some(stillValid) : !same || preview.fingerprint !== command.fingerprint || preview.skipped.length)
      throw new DomainError(
        'VERSION_CONFLICT',
        'O dia mudou depois da prévia. Gere uma nova prévia antes de aplicar.',
      );
    const items: DayPlanBatch['items'] = [];
    for (const move of command.partial ? preview.moves.filter((m) => command.moves.some((sent) => sent.taskId === m.taskId && stillValid(sent))) : preview.moves) {
      const version = await setPlanning(
        tx,
        owner,
        command.scope,
        move.taskId,
        move.expectedVersion,
        move.after.plannedDate,
        move.after.plannedTime,
        now,
      );
      items.push({
        taskId: move.taskId,
        before: { ...move.before, version: move.expectedVersion },
        after: { ...move.after, version },
      });
    }
    await assertSchedules(tx, owner, command.scope, items.map((i) => i.taskId));
    const id = randomUUID();
    await tx.query(
      `INSERT INTO day_plan_batches(id,owner_id,scope,day,status,items,operation_id,version,source,created_at)
       VALUES($1,$2,$3,$4,'applied',$5,$6,1,$7,$8)`,
      [id, owner, command.scope, command.day, JSON.stringify(items), operationId, source, now],
    );
    return {
      entityId: id,
      projectId: null,
      eventType: 'dayPlan.replanned',
      before: { tasks: items.map((i) => ({ taskId: i.taskId, ...i.before })) },
      after: { batchId: id, tasks: items.map((i) => ({ taskId: i.taskId, ...i.after })) },
    };
  }
  const batch = await readDayPlanBatch(tx, owner, command.scope, command.id);
  if (batch.version !== command.expectedVersion)
    throw new DomainError('VERSION_CONFLICT', 'O replanejamento mudou. Confira a versão atual.');
  if (batch.status !== 'applied')
    throw new DomainError('INVALID_STATE', 'Este replanejamento já foi desfeito.');
  // Protected undo: any later change to a moved task blocks it instead of overwriting.
  for (const item of batch.items)
    await setPlanning(
      tx,
      owner,
      command.scope,
      item.taskId,
      item.after.version,
      item.before.plannedDate,
      item.before.plannedTime,
      now,
      item.before.planningFlexible,
    ).catch(() => {
      throw new DomainError(
        'VERSION_CONFLICT',
        'Uma tarefa foi alterada depois do replanejamento. Desfazer foi recusado para não sobrescrever.',
      );
    });
  await assertSchedules(tx, owner, command.scope, batch.items.map((i) => i.taskId));
  await tx.query(
    "UPDATE day_plan_batches SET status='undone', version=version+1, undone_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3",
    [owner, command.scope, batch.id, now],
  );
  return {
    entityId: batch.id,
    projectId: null,
    eventType: 'dayPlan.undone',
    before: { batchId: batch.id, status: 'applied' },
    after: { batchId: batch.id, status: 'undone' },
  };
}
