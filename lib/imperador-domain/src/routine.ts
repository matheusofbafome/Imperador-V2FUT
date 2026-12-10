// Item 4 — regras puras da Rotina. Contrato: design/v1/Demais ambientes.md
// A regra projeta ocorrências; só a ação da pessoa materializa um registro (regra, dia original).
import type {
  Routine,
  RoutineCommand,
  RoutineInput,
  RoutineOccurrence,
  RoutineRecurrence,
  RoutineFlexibleLine,
  RoutineKind,
  RoutineReviewLine,
  RoutineSpec,
  RoutineTaskConflict,
  SchedulingPolicy,
} from '@imperador/contracts';
import { DomainError } from './index';
import { addDays, isPolicyRestDay } from './day-plan';
import { parseCivilDate } from './task-planning';

export const ROUTINE_MAX_STEPS = 12;
export const ROUTINE_MAX_EXCLUDED = 60;
export const ROUTINE_MAX_PAUSES = 12;
/** ROT-05: validity periods kept per rule; older ones are dropped (their records keep their own snapshot). */
export const ROUTINE_MAX_REVISIONS = 40;
/** How far a single occurrence may be moved from its original day. */
export const ROUTINE_POSTPONE_DAYS = 60;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** ROT-05: what the rule said when the record was materialized; later edits never rewrite it. */
export interface RoutineSnapshot {
  title: string;
  kind: RoutineKind;
  steps: string[];
  quantityUnit: string | null;
  quantityTarget: number | null;
  reserve: boolean;
}
/** Stored record of one occurrence. Postponed = pending with date ≠ originalDate. */
export interface RoutineRecord {
  routineId: string;
  originalDate: string;
  date: string;
  time: string | null;
  status: 'pending' | 'done' | 'partial' | 'skipped';
  doneOn?: string | null;
  snapshot?: RoutineSnapshot | null;
  completedSteps: number[];
  quantity: number | null;
  note: string;
  minutes: number;
  version: number;
}
export interface RoutineSlot {
  date: string;
  time: string | null;
  minutes: number;
}

function invalid(message: string): never {
  throw new DomainError('VALIDATION_ERROR', message);
}
const isoWeekday = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
};
const dayIndex = (day: string) => Math.round(Date.parse(`${day}T12:00:00Z`) / 86_400_000);
const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;

const lastDayOfMonth = (day: string) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
/** ROT-03: inside a pause period (inclusive). */
export const routinePausedOn = (rec: RoutineRecurrence, day: string) =>
  (rec.pausedRanges ?? []).some((p) => day >= p.from && day <= p.until);
/** ROT-03: weekly goal without fixed days; never projected, only recorded when it happens. */
export const routineIsFlexible = (rec: RoutineRecurrence) => Boolean(rec.perWeek);
export const weekStartOf = (day: string) => addDays(day, -(isoWeekday(day) - 1));
/** Pure recurrence test: no state, no rest policy. Flexible goals never project (false). */
export function routineOccursOn(rec: RoutineRecurrence, day: string): boolean {
  if (day < rec.startDate || (rec.untilDate && day > rec.untilDate)) return false;
  if (rec.excludedDates.includes(day) || routinePausedOn(rec, day)) return false;
  if (rec.perWeek) return false;
  if (rec.everyDays) return (dayIndex(day) - dayIndex(rec.startDate)) % rec.everyDays.interval === 0;
  if (rec.weekly) {
    if (!rec.weekly.weekdays.includes(isoWeekday(day))) return false;
    // Weeks counted from the Monday of the start week.
    const startMonday = dayIndex(rec.startDate) - (isoWeekday(rec.startDate) - 1);
    const week = Math.floor((dayIndex(day) - startMonday) / 7);
    return week % rec.weekly.interval === 0;
  }
  if (rec.monthly) {
    const monthDay = rec.monthly.monthDay === -1 ? lastDayOfMonth(day) : rec.monthly.monthDay;
    if (Number(day.slice(8, 10)) !== monthDay) return false;
    return (monthIndex(day) - monthIndex(rec.startDate)) % rec.monthly.interval === 0;
  }
  return false;
}
/** Original dates of a rule in [from, to], skipping rest days (rest stays protected). */
export function routineDates(
  rec: RoutineRecurrence,
  from: string,
  to: string,
  policy: SchedulingPolicy | null,
  restMode: 'respect' | 'also' = 'respect',
): string[] {
  const out: string[] = [];
  const start = from > rec.startDate ? from : rec.startDate;
  const end = rec.untilDate && rec.untilDate < to ? rec.untilDate : to;
  for (let day = start, guard = 0; day <= end && guard < 800; day = addDays(day, 1), guard += 1)
    if (routineOccursOn(rec, day) && (restMode === 'also' || !isPolicyRestDay(policy, day))) out.push(day);
  return out;
}
/** ROT-05: the rule as it stood on `day` (revisions are oldest first; ties keep the older spec). */
export function routineSpecAt(routine: Routine, day: string): RoutineSpec {
  const old = routine.revisions.find((r) => day < r.until);
  if (old) return old.spec;
  return {
    time: routine.time,
    minutes: routine.minutes,
    recurrence: routine.recurrence,
    restMode: routine.restMode,
    reserveCapacity: routine.reserveCapacity,
  };
}
/** Projection that honors the validity periods of the rule (ROT-05) and the rest mode (ROT-01). */
export function routineProjectedDates(
  routine: Routine,
  from: string,
  to: string,
  policy: SchedulingPolicy | null,
): { date: string; spec: RoutineSpec }[] {
  const out: { date: string; spec: RoutineSpec }[] = [];
  for (let day = from, guard = 0; day <= to && guard < 800; day = addDays(day, 1), guard += 1) {
    const spec = routineSpecAt(routine, day);
    if (routineOccursOn(spec.recurrence, day) && (spec.restMode === 'also' || !isPolicyRestDay(policy, day)))
      out.push({ date: day, spec });
  }
  return out;
}
/** Does a record of this original date make sense for the rule (as it stood then)? Flexible goals accept any open day. */
export function routineAcceptsDate(routine: Routine, day: string, policy: SchedulingPolicy | null): boolean {
  const spec = routineSpecAt(routine, day);
  const rec = spec.recurrence;
  if (rec.perWeek)
    return day >= rec.startDate && (!rec.untilDate || day <= rec.untilDate) && !routinePausedOn(rec, day) && !rec.excludedDates.includes(day);
  return routineOccursOn(rec, day) && (spec.restMode === 'also' || !isPolicyRestDay(policy, day));
}
/** ROT-03: weekly goals that apply to the week of `date`, counted from records done in that week (up to `date`). */
export function routineFlexibleLines(
  routines: readonly Routine[],
  records: readonly RoutineRecord[],
  date: string,
): RoutineFlexibleLine[] {
  const weekStart = weekStartOf(date),
    weekEnd = addDays(weekStart, 6);
  const out: RoutineFlexibleLine[] = [];
  for (const routine of routines) {
    if (routine.archivedAt || routine.status !== 'active') continue;
    const rec = routineSpecAt(routine, date).recurrence;
    if (!rec.perWeek || weekEnd < rec.startDate || (rec.untilDate && weekStart > rec.untilDate)) continue;
    if (routinePausedOn(rec, date)) continue;
    const doneDates = records
      .filter((r) => r.routineId === routine.id && r.status === 'done' && r.originalDate >= weekStart && r.originalDate <= weekEnd)
      .map((r) => r.originalDate)
      .sort();
    out.push({
      routineId: routine.id,
      title: routine.title,
      weekStart,
      weekEnd,
      target: rec.perWeek.count,
      done: doneDates.length,
      doneDates,
      quantityUnit: routine.quantityUnit,
      quantityTarget: routine.quantityTarget,
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR') || a.routineId.localeCompare(b.routineId));
}
const stateOf = (record: RoutineRecord): RoutineOccurrence['state'] =>
  record.status === 'done'
    ? 'done'
    : record.status === 'partial'
      ? 'partial'
      : record.status === 'skipped'
      ? 'skipped'
      : record.date !== record.originalDate
        ? 'postponed'
        : 'planned';

/**
 * Occurrences touching [from, to] by original OR effective date. Paused and archived rules do
 * not project; their materialized records stay visible as history.
 */
export function routineOccurrences(input: {
  routines: readonly Routine[];
  records: readonly RoutineRecord[];
  from: string;
  to: string;
  policy: SchedulingPolicy | null;
}): RoutineOccurrence[] {
  const out: RoutineOccurrence[] = [];
  const byKey = new Map(input.records.map((r) => [`${r.routineId}:${r.originalDate}`, r]));
  for (const routine of input.routines) {
    const current = {
      routineId: routine.id,
      title: routine.title,
      kind: routine.kind,
      steps: routine.steps,
      quantityUnit: routine.quantityUnit,
      quantityTarget: routine.quantityTarget,
    };
    const seen = new Set<string>();
    for (const record of input.records) {
      if (record.routineId !== routine.id) continue;
      const touches =
        (record.originalDate >= input.from && record.originalDate <= input.to) ||
        (record.date >= input.from && record.date <= input.to);
      if (!touches) continue;
      seen.add(record.originalDate);
      // ROT-05: a materialized record shows what the rule said back then (snapshot), not today's text.
      const snap = record.snapshot;
      out.push({
        ...current,
        ...(snap
          ? { title: snap.title, kind: snap.kind, steps: snap.steps, quantityUnit: snap.quantityUnit, quantityTarget: snap.quantityTarget }
          : {}),
        reserve: snap ? snap.reserve : routine.reserveCapacity,
        doneOn: record.doneOn ?? null,
        originalDate: record.originalDate,
        date: record.date,
        time: record.time,
        minutes: record.minutes,
        state: stateOf(record),
        completedSteps: record.completedSteps,
        quantity: record.quantity,
        note: record.note,
        materialized: true,
        version: record.version,
      });
    }
    if (routine.archivedAt || routine.status !== 'active') continue;
    for (const { date: day, spec } of routineProjectedDates(routine, input.from, input.to, input.policy)) {
      if (seen.has(day) || byKey.has(`${routine.id}:${day}`)) continue;
      out.push({
        ...current,
        reserve: spec.reserveCapacity,
        doneOn: null,
        originalDate: day,
        date: day,
        time: spec.time,
        minutes: spec.minutes,
        state: 'planned',
        completedSteps: [],
        quantity: null,
        note: '',
        materialized: false,
        version: 0,
      });
    }
  }
  return out.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.time ?? '99:99').localeCompare(b.time ?? '99:99') ||
      a.title.localeCompare(b.title, 'pt-BR') ||
      a.routineId.localeCompare(b.routineId),
  );
}
/** Capacity input for the Central: what is still planned from today on, by effective date. */
export function routineSlots(occurrences: readonly RoutineOccurrence[], today: string): RoutineSlot[] {
  return occurrences
    .filter((o) => (o.state === 'planned' || o.state === 'postponed') && o.date >= today && o.reserve !== false && o.minutes > 0)
    .map((o) => ({ date: o.date, time: o.time, minutes: o.minutes }));
}
const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export interface PlannedTaskSlot {
  id: string;
  title: string;
  plannedDate: string;
  plannedTime: string;
  estimateMinutes: number | null;
}
/**
 * Timed tasks that collide with still-planned timed routine blocks on the same effective day.
 * Without an estimate a task conflicts only when it starts inside the block (overlap 0).
 * Blocks that cross midnight are clipped to the day: the Rotina has no overnight blocks.
 */
export function routineTaskConflicts(
  occurrences: readonly RoutineOccurrence[],
  tasks: readonly PlannedTaskSlot[],
): RoutineTaskConflict[] {
  const out: RoutineTaskConflict[] = [];
  for (const o of occurrences) {
    if (!o.time || o.reserve === false || o.minutes <= 0 || (o.state !== 'planned' && o.state !== 'postponed')) continue;
    const start = minuteOf(o.time),
      end = Math.min(start + o.minutes, 24 * 60);
    for (const t of tasks) {
      if (t.plannedDate !== o.date) continue;
      const taskStart = minuteOf(t.plannedTime);
      const taskEnd = t.estimateMinutes ? taskStart + t.estimateMinutes : taskStart;
      const collides = t.estimateMinutes
        ? taskStart < end && start < taskEnd
        : taskStart >= start && taskStart < end;
      if (!collides) continue;
      out.push({
        date: o.date,
        taskId: t.id,
        taskTitle: t.title,
        taskTime: t.plannedTime,
        taskMinutes: t.estimateMinutes,
        routineId: o.routineId,
        routineTitle: o.title,
        originalDate: o.originalDate,
        routineTime: o.time,
        routineMinutes: o.minutes,
        overlapMinutes: t.estimateMinutes ? Math.min(end, taskEnd) - Math.max(start, taskStart) : 0,
      });
    }
  }
  return out.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.taskTime.localeCompare(b.taskTime) ||
      a.routineTime.localeCompare(b.routineTime) ||
      a.taskId.localeCompare(b.taskId) ||
      a.routineId.localeCompare(b.routineId),
  );
}
/** Counts by original date. Deliberately no streak, score or percentage. */
export function routineReview(
  occurrences: readonly RoutineOccurrence[],
  routines: readonly Routine[],
  from: string,
  to: string,
): RoutineReviewLine[] {
  return routines
    .filter((r) => !r.archivedAt)
    .map((routine) => {
      const own = occurrences.filter(
        (o) => o.routineId === routine.id && o.originalDate >= from && o.originalDate <= to,
      );
      const done = own.filter((o) => o.state === 'done').length;
      const skipped = own.filter((o) => o.state === 'skipped').length;
      const partial = own.filter((o) => o.state === 'partial').length;
      const flexible = routineIsFlexible(routineSpecAt(routine, to).recurrence);
      // Weekly goal: planned = target per (partial) week touched by the period, never fewer than what was done.
      const weeks = Math.ceil((dayIndex(to) - dayIndex(from) + 1) / 7);
      const target = flexible ? Math.max(done + partial + skipped, (routineSpecAt(routine, to).recurrence.perWeek?.count ?? 0) * weeks) : own.length;
      const postponed = own.filter((o) => o.state === 'postponed').length;
      return {
        routineId: routine.id,
        title: routine.title,
        planned: target,
        done,
        partial,
        skipped,
        postponed,
        unrecorded: flexible
          ? Math.max(0, target - done - partial - skipped)
          : own.filter((o) => o.state === 'planned').length,
      };
    });
}

// ---------- Parsing ----------
const routineTypes = new Set([
  'routine.create',
  'routine.update',
  'routine.pause',
  'routine.resume',
  'routine.archive',
  'routine.restore',
  'routineOccurrence.record',
  'routineOccurrence.postpone',
  'routineOccurrence.reset',
]);
export const isRoutine = (command: { type: string }): command is RoutineCommand =>
  routineTypes.has(command.type);

function exact(raw: Record<string, unknown>, keys: string[], optional: string[] = []) {
  const extra = Object.keys(raw).find((k) => !keys.includes(k) && !optional.includes(k));
  if (extra) invalid(`Campo não permitido: ${extra}.`);
  const missing = keys.find((k) => !(k in raw));
  if (missing) invalid(`Campo obrigatório ausente: ${missing}.`);
}
const id = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !uuid.test(value)) invalid(`${label} inválido.`);
  return (value as string).toLowerCase();
};
const version = (value: unknown, min = 1) => {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > 2_147_483_646)
    invalid('Versão esperada inválida.');
  return value as number;
};
const int = (value: unknown, label: string, min: number, max: number) => {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max)
    invalid(`${label}: use um número inteiro de ${min} a ${max}.`);
  return value as number;
};
function str(value: unknown, label: string, max: number, required = true): string {
  if (typeof value !== 'string') invalid(`${label} deve ser um texto.`);
  const v = (value as string).trim();
  if (/[\u0000-\u001f\u007f]/.test(v) || (required && !v) || Array.from(v).length > max)
    invalid(`${label}: ${required ? 'preencha até' : 'use até'} ${max} caracteres.`);
  return v;
}
function date(value: unknown, label: string): string {
  if (typeof value !== 'string') invalid(`Informe ${label}.`);
  try {
    return parseCivilDate(value)!;
  } catch {
    return invalid(`Informe ${label} válida (AAAA-MM-DD).`);
  }
}
export function parseRoutineTime(value: unknown): string | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
    invalid('Horário: use HH:MM entre 00:00 e 23:59.');
  return value as string;
}
function recurrence(value: unknown): RoutineRecurrence {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Informe a repetição.');
  const raw = value as Record<string, unknown>;
  exact(raw, ['startDate', 'untilDate', 'excludedDates', 'weekly', 'monthly'], ['perWeek', 'everyDays', 'pausedRanges']);
  const startDate = date(raw.startDate, 'a data de início');
  const untilDate = raw.untilDate === null ? null : date(raw.untilDate, 'a data final');
  if (untilDate && untilDate < startDate) invalid('A data final precisa ser igual ou posterior ao início.');
  if (!Array.isArray(raw.excludedDates) || raw.excludedDates.length > ROUTINE_MAX_EXCLUDED)
    invalid(`Exclua até ${ROUTINE_MAX_EXCLUDED} datas.`);
  const excludedDates = [...new Set((raw.excludedDates as unknown[]).map((d) => date(d, 'a data excluída')))].sort();
  const perWeekRaw = raw.perWeek ?? null,
    everyRaw = raw.everyDays ?? null;
  if ([raw.weekly, raw.monthly, perWeekRaw, everyRaw].filter((m) => m !== null).length !== 1)
    invalid('Escolha uma só forma de repetição: semanal, mensal, intervalo em dias ou meta por semana.');
  const pausesRaw = raw.pausedRanges ?? [];
  if (!Array.isArray(pausesRaw) || pausesRaw.length > ROUTINE_MAX_PAUSES) invalid(`Use até ${ROUTINE_MAX_PAUSES} pausas.`);
  const pausedRanges = (pausesRaw as unknown[])
    .map((p) => {
      if (!p || typeof p !== 'object' || Array.isArray(p)) invalid('Pausa inválida.');
      exact(p as Record<string, unknown>, ['from', 'until']);
      const from = date((p as Record<string, unknown>).from, 'o início da pausa');
      const until = date((p as Record<string, unknown>).until, 'o fim da pausa');
      if (until < from) invalid('O fim da pausa precisa ser igual ou posterior ao início.');
      return { from, until };
    })
    .sort((a, b) => a.from.localeCompare(b.from));
  const pauseFields: Pick<RoutineRecurrence, 'perWeek' | 'everyDays' | 'pausedRanges'> = { perWeek: null, everyDays: null, pausedRanges };
  if (perWeekRaw !== null) {
    if (typeof perWeekRaw !== 'object' || Array.isArray(perWeekRaw)) invalid('Meta semanal inválida.');
    exact(perWeekRaw as Record<string, unknown>, ['count']);
    pauseFields.perWeek = { count: int((perWeekRaw as Record<string, unknown>).count, 'Vezes por semana', 1, 7) };
  }
  if (everyRaw !== null) {
    if (typeof everyRaw !== 'object' || Array.isArray(everyRaw)) invalid('Intervalo em dias inválido.');
    exact(everyRaw as Record<string, unknown>, ['interval']);
    pauseFields.everyDays = { interval: int((everyRaw as Record<string, unknown>).interval, 'Intervalo em dias', 2, 365) };
  }
  let weekly: RoutineRecurrence['weekly'] = null,
    monthly: RoutineRecurrence['monthly'] = null;
  if (raw.weekly !== null) {
    const w = raw.weekly as Record<string, unknown>;
    if (!w || typeof w !== 'object') invalid('Repetição semanal inválida.');
    exact(w, ['interval', 'weekdays']);
    if (!Array.isArray(w.weekdays) || !w.weekdays.length) invalid('Escolha pelo menos um dia da semana.');
    const weekdays = [...new Set((w.weekdays as unknown[]).map((d) => int(d, 'Dia da semana', 1, 7)))].sort();
    weekly = { interval: int(w.interval, 'Intervalo em semanas', 1, 12), weekdays };
  } else if (raw.monthly !== null) {
    const m = raw.monthly as Record<string, unknown>;
    if (!m || typeof m !== 'object') invalid('Repetição mensal inválida.');
    exact(m, ['interval', 'monthDay']);
    monthly = {
      interval: int(m.interval, 'Intervalo em meses', 1, 12),
      monthDay: m.monthDay === -1 ? -1 : int(m.monthDay, 'Dia do mês (use -1 para o último dia)', 1, 31),
    };
  }
  return { startDate, untilDate, excludedDates, weekly, monthly, ...pauseFields };
}
const inputKeys = ['title', 'kind', 'steps', 'minutes', 'time', 'recurrence', 'quantityUnit', 'quantityTarget'];
const inputOptional = ['restMode', 'reserveCapacity'];
function routineInput(raw: Record<string, unknown>): RoutineInput {
  const kind = raw.kind === 'habit' || raw.kind === 'sequence' ? raw.kind : invalid('Escolha hábito ou sequência.');
  if (!Array.isArray(raw.steps) || raw.steps.length > ROUTINE_MAX_STEPS)
    invalid(`Use até ${ROUTINE_MAX_STEPS} passos.`);
  const steps = (raw.steps as unknown[]).map((s, i) => str(s, `Passo ${i + 1}`, 80));
  if (kind === 'sequence' && steps.length < 2) invalid('Uma sequência precisa de pelo menos 2 passos.');
  if (kind === 'habit' && steps.length) invalid('Hábito não tem passos; use sequência.');
  const unit = raw.quantityUnit === null || raw.quantityUnit === '' ? null : str(raw.quantityUnit, 'Unidade', 20);
  const target = raw.quantityTarget === null ? null : int(raw.quantityTarget, 'Meta', 1, 100_000);
  if ((unit === null) !== (target === null)) invalid('Informe unidade e meta juntas, ou nenhuma.');
  if (kind === 'sequence' && unit) invalid('Quantidade é só para hábitos.');
  return {
    title: str(raw.title, 'Nome', 80),
    kind,
    steps,
    // ROT-02: duração zero = micro-hábito sem estimativa; nunca reserva capacidade.
    minutes: int(raw.minutes, 'Duração (min)', 0, 240),
    time: parseRoutineTime(raw.time),
    recurrence: recurrence(raw.recurrence),
    quantityUnit: unit,
    quantityTarget: target,
    restMode: raw.restMode === undefined || raw.restMode === 'respect' ? 'respect' : raw.restMode === 'also' ? 'also' : invalid('Descanso: escolha respeitar ou ocorrer também no descanso.'),
    reserveCapacity: raw.reserveCapacity === undefined ? true : typeof raw.reserveCapacity === 'boolean' ? raw.reserveCapacity : invalid('Reserva de capacidade: use sim ou não.'),
  };
}
const pessoal = (value: unknown): 'pessoal' =>
  value === 'pessoal'
    ? 'pessoal'
    : value === 'profissional'
      ? invalid('A Rotina pertence ao âmbito pessoal.')
      : invalid('Escolha o âmbito pessoal ou profissional.');

export function parseRoutineCommand(value: unknown): RoutineCommand | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.type !== 'string' || !routineTypes.has(raw.type)) return null;
  const scope = pessoal(raw.scope);
  const t = raw.type;
  switch (t) {
    case 'routine.create':
      exact(raw, ['type', 'scope', ...inputKeys], inputOptional);
      return { type: t, scope, ...routineInput(raw) };
    case 'routine.update':
      exact(raw, ['type', 'scope', 'routineId', 'expectedVersion', ...inputKeys], inputOptional);
      return { type: t, scope, routineId: id(raw.routineId, 'Rotina'), expectedVersion: version(raw.expectedVersion), ...routineInput(raw) };
    case 'routine.pause':
    case 'routine.resume':
    case 'routine.archive':
    case 'routine.restore':
      exact(raw, ['type', 'scope', 'routineId', 'expectedVersion']);
      return { type: t, scope, routineId: id(raw.routineId, 'Rotina'), expectedVersion: version(raw.expectedVersion) };
    case 'routineOccurrence.record': {
      exact(raw, ['type', 'scope', 'routineId', 'originalDate', 'expectedVersion', 'state', 'completedSteps', 'quantity', 'note'], ['doneOn']);
      const state = raw.state === 'done' || raw.state === 'skipped' || raw.state === 'partial' ? raw.state : invalid('Escolha feito, parcial ou pulado.');
      if (!Array.isArray(raw.completedSteps) || raw.completedSteps.length > ROUTINE_MAX_STEPS) invalid('Passos inválidos.');
      const completedSteps = [...new Set((raw.completedSteps as unknown[]).map((s) => int(s, 'Passo', 0, ROUTINE_MAX_STEPS - 1)))].sort((a, b) => a - b);
      if (state === 'skipped' && (completedSteps.length || raw.quantity !== null))
        invalid('Ocorrência pulada não registra passos nem quantidade.');
      return {
        type: t,
        scope,
        routineId: id(raw.routineId, 'Rotina'),
        originalDate: date(raw.originalDate, 'o dia original'),
        expectedVersion: version(raw.expectedVersion, 0),
        state,
        completedSteps,
        quantity: raw.quantity === null ? null : int(raw.quantity, 'Quantidade', 0, 1_000_000),
        note: str(raw.note, 'Nota', 300, false),
        ...(raw.doneOn === undefined ? {} : { doneOn: raw.doneOn === null ? null : date(raw.doneOn, 'o dia da execução') }),
      };
    }
    case 'routineOccurrence.postpone':
      exact(raw, ['type', 'scope', 'routineId', 'originalDate', 'expectedVersion', 'date', 'time']);
      return {
        type: t,
        scope,
        routineId: id(raw.routineId, 'Rotina'),
        originalDate: date(raw.originalDate, 'o dia original'),
        expectedVersion: version(raw.expectedVersion, 0),
        date: date(raw.date, 'a nova data'),
        time: parseRoutineTime(raw.time),
      };
    default:
      exact(raw, ['type', 'scope', 'routineId', 'originalDate', 'expectedVersion']);
      return {
        type: 'routineOccurrence.reset',
        scope,
        routineId: id(raw.routineId, 'Rotina'),
        originalDate: date(raw.originalDate, 'o dia original'),
        expectedVersion: version(raw.expectedVersion),
      };
  }
}
