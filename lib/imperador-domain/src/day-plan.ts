// Item 3 — pure rules. Contract: design/v1/Calendario e capacidade.md
import type {
  CalendarItem,
  DayBlockedTask,
  DayPlanCommand,
  ReplanPreview,
  ReplanPreviewItem,
  ReplanRequest,
  ReplanSkipReason,
  CapacityReason,
  DayAttention,
  DayCapacity,
  DayOverview,
  DayPriority,
  PriorityReason,
  SchedulingPolicy,
  Scope,
  StudyBlock,
  StudyProgram,
  Task,
} from '@imperador/contracts';
import { DomainError } from './index';
import {
  addCivilDays,
  civilDateInTimeZone,
  civilTimeInTimeZone,
  isValidTimeZone,
  parseCivilDate,
} from './time';
import { parseTaskTime, type RestCalendar } from './task-depth';
import { civilWeekday, hasRestException, isRestDay, policyTimezone } from './rest-calendar';

const invalid = (message: string, field?: string): never => {
  throw new DomainError('VALIDATION_ERROR', message, field ? { field, retryable: false } : { retryable: false });
};
const minutesOf = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const MAX_RANGE_DAYS = 62;

/** Reference shown for one-step confirmation. It is never applied without the owner's save. */
export function referenceSchedulingPolicy(): SchedulingPolicy {
  return {
    timezone: policyTimezone(null),
    restDays: [0, 6],
    planningStart: '10:00',
    planningEnd: '23:00',
    workWindowStart: '12:00',
    workWindowEnd: '22:00',
    workMinutes: 120,
    breakMinutes: null,
    restDayExceptions: [],
  };
}
export function isValidTimezone(value: string): boolean {
  return isValidTimeZone(value);
}
function requiredTime(value: unknown, label: string, field?: string): string {
  const time = parseTaskTime(value ?? null);
  return time ?? invalid(`Informe ${label}.`, field);
}
function boundedMinutes(value: unknown, label: string, field?: string): number {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 1440)
    invalid(`${label} deve ser um número inteiro de 0 a 1440 minutos.`, field);
  return value as number;
}
export function parseSchedulingPolicy(value: unknown): SchedulingPolicy {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid('Envie a política de descanso e capacidade.', 'policy');
  const r = value as Record<string, unknown>;
  const allowed = [
    'timezone',
    'restDays',
    'planningStart',
    'planningEnd',
    'workWindowStart',
    'workWindowEnd',
    'workMinutes',
    'breakMinutes',
    'restDayExceptions',
  ];
  const extra = Object.keys(r).filter((key) => !allowed.includes(key));
  if (extra.length) invalid(`Campo não reconhecido: ${extra[0]}.`, extra[0]);
  if (typeof r.timezone !== 'string' || !isValidTimezone(r.timezone))
    invalid('Escolha um fuso horário válido, como Europe/Madrid.', 'timezone');
  if (
    !Array.isArray(r.restDays) ||
    !r.restDays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ||
    new Set(r.restDays).size !== r.restDays.length
  )
    invalid('Dias de descanso devem ser dias da semana distintos (0 = domingo, 6 = sábado).', 'restDays');
  const restDays = [...(r.restDays as number[])].sort((a, b) => a - b);
  if (restDays.length >= 7) invalid('Mantenha ao menos um dia útil na semana.', 'restDays');
  const planningStart = requiredTime(r.planningStart, 'o início da programação', 'planningStart');
  const planningEnd = requiredTime(r.planningEnd, 'o fim da programação', 'planningEnd');
  const workWindowStart = requiredTime(r.workWindowStart, 'o início da janela de trabalho', 'workWindowStart');
  const workWindowEnd = requiredTime(r.workWindowEnd, 'o fim da janela de trabalho', 'workWindowEnd');
  if (minutesOf(planningStart) >= minutesOf(planningEnd))
    invalid('A janela de programação não pode atravessar a meia-noite.', 'planningEnd');
  if (minutesOf(workWindowStart) >= minutesOf(workWindowEnd))
    invalid('A janela de trabalho não pode atravessar a meia-noite.', 'workWindowEnd');
  if (
    minutesOf(workWindowStart) < minutesOf(planningStart) ||
    minutesOf(workWindowEnd) > minutesOf(planningEnd)
  )
    invalid('A janela de trabalho precisa ficar dentro da janela de programação.', 'workWindowStart');
  const workMinutes = boundedMinutes(r.workMinutes, 'O trabalho do dia', 'workMinutes');
  if (workMinutes > minutesOf(workWindowEnd) - minutesOf(workWindowStart))
    invalid('O trabalho do dia não cabe na janela de trabalho.', 'workMinutes');
  const breakMinutes =
    r.breakMinutes === null ? null : boundedMinutes(r.breakMinutes, 'As pausas do dia', 'breakMinutes');
  if (!Array.isArray(r.restDayExceptions) || r.restDayExceptions.length > 60)
    invalid('Registre no máximo 60 exceções de descanso.', 'restDayExceptions');
  const seen = new Set<string>();
  const restDayExceptions = (r.restDayExceptions as unknown[]).map((item) => {
    if (!item || typeof item !== 'object') invalid('Exceção de descanso inválida.', 'restDayExceptions');
    const e = item as Record<string, unknown>;
    if (Object.keys(e).some((key) => key !== 'date' && key !== 'reason'))
      invalid('Exceção de descanso aceita apenas data e motivo.', 'restDayExceptions');
    const date = parseCivilDate(e.date ?? null, 'restDayExceptions.date') ?? invalid('Informe a data da exceção.', 'restDayExceptions.date');
    if (seen.has(date)) invalid('Cada data aceita uma única exceção.', 'restDayExceptions.date');
    seen.add(date);
    const reason = typeof e.reason === 'string' ? e.reason.trim() : '';
    if (!reason || reason.length > 300) invalid('Explique a exceção em até 300 caracteres.', 'restDayExceptions.reason');
    return { date, reason };
  });
  restDayExceptions.sort((a, b) => a.date.localeCompare(b.date));
  return {
    timezone: r.timezone as string,
    restDays,
    planningStart,
    planningEnd,
    workWindowStart,
    workWindowEnd,
    workMinutes,
    breakMinutes,
    restDayExceptions,
  };
}
/** Civil date in the owner's timezone; the machine timezone never decides the day. */
export function civilDay(now: Date, timezone: string): string {
  return civilDateInTimeZone(now, timezone);
}
const weekday = civilWeekday;
export function addDays(day: string, amount: number): string {
  return addCivilDays(day, amount);
}
/** Rest by weekday from the saved policy only (calendário único: rest-calendar.ts). */
export function isPolicyRestDay(policy: SchedulingPolicy | null, day: string): boolean {
  return isRestDay(policy, day);
}
/** Manual-only: generators, automatic commands and Atena must never call this as permission. */
export function hasManualRestException(policy: SchedulingPolicy | null, day: string): boolean {
  return hasRestException(policy, day);
}

interface Interval {
  start: number;
  end: number;
}
function unionLength(intervals: Interval[], from: number, to: number): number {
  const clipped = intervals
    .map((i) => ({ start: Math.max(i.start, from), end: Math.min(i.end, to) }))
    .filter((i) => i.end > i.start)
    .sort((a, b) => a.start - b.start);
  let total = 0,
    cursor = from;
  for (const i of clipped) {
    const start = Math.max(i.start, cursor);
    if (i.end > start) {
      total += i.end - start;
      cursor = i.end;
    }
  }
  return total;
}
/** CAL-04: ocupação de tempo de qualquer fonte, sem conteúdo (compromissos e outro âmbito). */
export interface BusyInput {
  date?: string;
  time: string | null;
  minutes: number | null;
  /** Só `fixed` e `flexible` ocupam capacidade; reserva opcional e informação não. */
  class?: 'fixed' | 'flexible' | 'optional' | 'informational';
}
export interface DayOccupations {
  timed: Interval[];
  unscheduledMinutes: number;
  unknownDurations: number;
  /** CEN-03: outro âmbito (só tempo). */
  foreignTimed: Interval[];
  foreignUnscheduledMinutes: number;
  foreignUnknownDurations: number;
}
const openTask = (task: Task) =>
  !task.archivedAt && ['inbox', 'open', 'in_progress', 'waiting'].includes(task.status);
const activeProgram = (program: StudyProgram) => !program.archivedAt && program.status === 'active';
function programOccursOn(program: StudyProgram, day: string): boolean {
  return (
    activeProgram(program) &&
    day >= program.startDate &&
    (!program.endDate || day <= program.endDate) &&
    program.weekdays.includes(weekday(day) === 0 ? 7 : weekday(day))
  );
}
const blockMinutes = (block: StudyBlock) =>
  block.remainingMinutes ?? block.reservedMinutes ?? block.plannedMinutes;

/**
 * Union of everything planned for one civil day and scope. A task linked to a study block
 * counts once (the larger known duration). Unknown durations stay unknown.
 */
export function dayOccupations(input: {
  day: string;
  scope: Scope;
  today: string;
  policy: SchedulingPolicy | null;
  tasks: readonly Task[];
  blocks: readonly StudyBlock[];
  programs: readonly StudyProgram[];
  /** Personal routine occurrences still planned (Item 4), by effective date. */
  routines?: readonly { date: string; time: string | null; minutes: number }[];
  /** CAL-02: compromissos independentes do próprio âmbito. */
  events?: readonly BusyInput[];
  /** CEN-03: ocupação do outro âmbito (tempo, nunca conteúdo). */
  foreign?: readonly BusyInput[];
}): DayOccupations {
  const { day, scope } = input;
  const timed: Interval[] = [];
  let unscheduledMinutes = 0,
    unknownDurations = 0;
  const foreignTimed: Interval[] = [];
  let foreignUnscheduledMinutes = 0,
    foreignUnknownDurations = 0;
  const add = (time: string | null, minutes: number | null) => {
    if (minutes === null) unknownDurations += 1;
    else if (time) timed.push({ start: minutesOf(time), end: minutesOf(time) + minutes });
    else unscheduledMinutes += minutes;
  };
  const tasks = input.tasks.filter((t) => t.scope === scope && openTask(t));
  const blocks =
    scope === 'pessoal'
      ? input.blocks.filter((b) => b.status === 'planned' && !b.archivedAt && b.date === day)
      : [];
  const linked = new Map(blocks.filter((b) => b.taskId).map((b) => [b.taskId!, b]));
  for (const task of tasks) {
    if (task.plannedDate !== day || linked.has(task.id)) continue;
    add(task.plannedTime, task.estimateMinutes);
  }
  for (const block of blocks) {
    const task = block.taskId ? tasks.find((t) => t.id === block.taskId) : undefined;
    const own = blockMinutes(block);
    const minutes =
      own === null && !task?.estimateMinutes
        ? null
        : Math.max(own ?? 0, task?.plannedDate === day ? (task.estimateMinutes ?? 0) : 0);
    add(block.time, minutes);
  }
  if (scope === 'pessoal' && day >= input.today && !isPolicyRestDay(input.policy, day)) {
    for (const program of input.programs) {
      if (!programOccursOn(program, day)) continue;
      const materialized = input.tasks.some(
        (t) => t.studyProgramId === program.id && t.studyOccurrenceDate === day,
      );
      if (!materialized) add(program.time, program.minutes);
    }
  }
  if (scope === 'pessoal' && day >= input.today)
    for (const slot of input.routines ?? []) if (slot.date === day) add(slot.time, slot.minutes);
  const counts = (b: BusyInput) =>
    (b.date === undefined || b.date === day) && (b.class === undefined || b.class === 'fixed' || b.class === 'flexible');
  for (const event of input.events ?? []) if (counts(event)) add(event.time, event.minutes);
  for (const busy of input.foreign ?? []) {
    if (!counts(busy)) continue;
    if (busy.minutes === null) foreignUnknownDurations += 1;
    else if (busy.time) foreignTimed.push({ start: minutesOf(busy.time), end: minutesOf(busy.time) + busy.minutes });
    else foreignUnscheduledMinutes += busy.minutes;
  }
  return { timed, unscheduledMinutes, unknownDurations, foreignTimed, foreignUnscheduledMinutes, foreignUnknownDurations };
}

export function capacityForDay(input: {
  day: string;
  scope: Scope;
  policy: SchedulingPolicy | null;
  occupations: DayOccupations;
  /** CEN-02: hora atual em minutos quando o dia é hoje; só a janela restante conta. */
  nowMinutes?: number | null;
}): DayCapacity {
  const { day, scope, policy, occupations } = input;
  const nowMinutes = input.nowMinutes ?? null;
  const foreignBusy = (from: number, to: number) => unionLength(occupations.foreignTimed, from, to);
  const base = {
    day,
    scope,
    unscheduledMinutes: occupations.unscheduledMinutes,
    unknownDurations: occupations.unknownDurations,
    manualException: hasManualRestException(policy, day),
    nowMinutes,
    foreignUnscheduledMinutes: occupations.foreignUnscheduledMinutes,
    foreignUnknownDurations: occupations.foreignUnknownDurations,
    estimateCertain: occupations.unknownDurations + occupations.foreignUnknownDurations === 0,
  };
  const allTimed = [...occupations.timed, ...occupations.foreignTimed];
  if (!policy)
    return {
      ...base,
      state: 'unconfigured',
      freeMinutes: null,
      windowMinutes: null,
      occupiedMinutes: unionLength(allTimed, 0, 1440),
      reservedMinutes: unionLength(allTimed, 0, 1440) + occupations.unscheduledMinutes,
      workReserveBalance: 0,
      unallocatedMinutes: null,
      overloadMinutes: 0,
      foreignBusyMinutes: foreignBusy(0, 1440),
      workMinutes: 0,
      breakMinutes: null,
      remainingMinutes: null,
      reasons: occupations.unknownDurations ? ['UNKNOWN_DURATION'] : [],
    };
  const windowStart = minutesOf(policy.planningStart),
    end = minutesOf(policy.planningEnd);
  const start = nowMinutes === null ? windowStart : Math.min(end, Math.max(windowStart, nowMinutes));
  const occupiedMinutes = unionLength(allTimed, start, end);
  if (isPolicyRestDay(policy, day))
    return {
      ...base,
      state: 'rest',
      freeMinutes: 0,
      windowMinutes: 0,
      occupiedMinutes,
      reservedMinutes: occupiedMinutes,
      workReserveBalance: 0,
      unallocatedMinutes: null,
      overloadMinutes: 0,
      foreignBusyMinutes: foreignBusy(start, end),
      workMinutes: 0,
      breakMinutes: null,
      remainingMinutes: null,
      reasons: [],
    };
  const workMinutes = scope === 'pessoal' ? policy.workMinutes : 0;
  const breakMinutes = policy.breakMinutes;
  if (nowMinutes !== null && nowMinutes >= end)
    return {
      ...base,
      state: 'closed',
      freeMinutes: 0,
      windowMinutes: 0,
      occupiedMinutes: 0,
      reservedMinutes: 0,
      workReserveBalance: 0,
      unallocatedMinutes: null,
      overloadMinutes: 0,
      foreignBusyMinutes: 0,
      workMinutes,
      breakMinutes,
      remainingMinutes: null,
      reasons: ['DAY_CLOSED'],
    };
  const windowMinutes = end - start;
  const freeMinutes = windowMinutes - occupiedMinutes;
  const fullWorkStart = minutesOf(policy.workWindowStart),
    workEnd = minutesOf(policy.workWindowEnd);
  const workStart = Math.min(workEnd, Math.max(fullWorkStart, start));
  const workFree = workEnd - workStart - unionLength(allTimed, workStart, workEnd);
  // CEN-01: compromissos do outro âmbito que já cumprem a reserva de trabalho abatem o saldo dela;
  // a reserva nunca é descontada junto com esses mesmos compromissos.
  const foreignInWork = unionLength(occupations.foreignTimed, fullWorkStart, workEnd);
  const satisfied = Math.min(workMinutes, foreignInWork + occupations.foreignUnscheduledMinutes);
  const workReserveBalance = workMinutes - satisfied;
  const foreignExcess = Math.max(
    0,
    occupations.foreignUnscheduledMinutes - Math.max(0, workMinutes - foreignInWork),
  );
  const unallocatedMinutes =
    freeMinutes -
    occupations.unscheduledMinutes -
    foreignExcess -
    workReserveBalance -
    (breakMinutes ?? 0);
  const reasons: CapacityReason[] = [];
  if (workFree < workReserveBalance) reasons.push('WORK_WINDOW_CAPACITY');
  if (unallocatedMinutes < 0) reasons.push('TOTAL_CAPACITY');
  if (!base.estimateCertain) reasons.push('UNKNOWN_DURATION');
  if (breakMinutes === null) reasons.push('UNKNOWN_BREAK');
  return {
    ...base,
    state:
      reasons.includes('WORK_WINDOW_CAPACITY') || reasons.includes('TOTAL_CAPACITY')
        ? 'overloaded'
        : 'ok',
    freeMinutes,
    windowMinutes,
    occupiedMinutes,
    reservedMinutes:
      occupiedMinutes + occupations.unscheduledMinutes + foreignExcess + workReserveBalance,
    workReserveBalance,
    unallocatedMinutes,
    overloadMinutes: Math.max(0, -unallocatedMinutes),
    foreignBusyMinutes: foreignBusy(start, end),
    workMinutes,
    breakMinutes,
    remainingMinutes: unallocatedMinutes,
    reasons,
  };
}

const priorityWeight: Record<Task['priority'], number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
  none: 4,
};
const reasonRank: Record<PriorityReason, number> = {
  focus: 0,
  overdue_external: 1,
  due_today_external: 2,
  followup_check: 3,
  planned_today: 4,
  needs_replan: 5,
  priority: 6,
};
/** Deadline passed (any nature): earlier day, or today after its time limit. */
function deadlinePassed(task: Task, today: string, nowMinutes: number) {
  if (!task.dueDate) return false;
  return (
    task.dueDate < today ||
    (task.dueDate === today && task.dueTime !== null && minutesOf(task.dueTime) <= nowMinutes)
  );
}
/** External deadline passed: earlier day, or today after its time limit. */
function externalOverdue(task: Task, today: string, nowMinutes: number) {
  if (task.dueKind !== 'external' || !task.dueDate) return false;
  return (
    task.dueDate < today ||
    (task.dueDate === today && task.dueTime !== null && minutesOf(task.dueTime) <= nowMinutes)
  );
}
/** CEN-04: cabe no tempo que resta hoje? null quando não há estimativa (nunca assume que cabe). */
function fitsToday(task: Task, capacity: DayCapacity): boolean | null {
  if (task.estimateMinutes === null || capacity.windowMinutes === null) return null;
  return task.estimateMinutes <= capacity.windowMinutes;
}
const fitRank = (task: Task, capacity: DayCapacity) => {
  const fits = fitsToday(task, capacity);
  return fits === true ? 0 : fits === null ? 1 : 2;
};
export function blockedTask(task: Task, tasks: readonly Task[]): boolean {
  return task.dependencyIds.some((id) => {
    const dependency = tasks.find((t) => t.id === id);
    return !dependency || dependency.status !== 'completed';
  });
}
function classify(task: Task, today: string, nowMinutes: number, focusTaskId: string | null) {
  if (task.id === focusTaskId) return 'focus' as const;
  if (externalOverdue(task, today, nowMinutes)) return 'overdue_external' as const;
  if (task.dueKind === 'external' && task.dueDate === today) return 'due_today_external' as const;
  // CEN-04: checagem de acompanhamento vencida ou de hoje é ação própria, com a sua capacidade.
  if (task.followupId && task.dueDate !== null && task.dueDate <= today) return 'followup_check' as const;
  if (task.plannedDate === today) return 'planned_today' as const;
  if (task.plannedDate !== null && task.plannedDate < today) return 'needs_replan' as const;
  return 'priority' as const;
}
/**
 * Deterministic Central (no generative inference): focus → external overdue/today → planned
 * today → needs replanning → priority → due date → id. Blocked and waiting tasks are excluded;
 * on a rest day no next action is proposed while deadlines stay visible as attention.
 */
export function dayOverview(input: {
  day: string;
  now: Date;
  scope: Scope;
  policy: SchedulingPolicy | null;
  tasks: readonly Task[];
  blocks: readonly StudyBlock[];
  programs: readonly StudyProgram[];
  routines?: readonly { date: string; time: string | null; minutes: number }[];
  events?: readonly BusyInput[];
  foreign?: readonly BusyInput[];
  focusTaskId?: string | null;
  /** PRO-02: tarefas de projetos pausados/arquivados não são recomendadas (salvo foco ou dia escolhido). */
  pausedProjectIds?: readonly string[];
  /** PRO-02: tarefas sem data de projetos apenas planejados não competem com projetos ativos. */
  plannedProjectIds?: readonly string[];
  /** V2: fuso efetivo do proprietário (política → configurações → padrão). */
  timeZone?: string;
}): DayOverview {
  const { day, scope, policy } = input;
  const timezone = input.timeZone ?? policyTimezone(policy);
  const clock = civilTimeInTimeZone(input.now, timezone);
  const nowMinutes = minutesOf(clock);
  const occupations = dayOccupations({ ...input, today: day });
  // CEN-02: hoje só conta a janela que ainda está à frente.
  const capacity = capacityForDay({ day, scope, policy, occupations, nowMinutes });
  const rest = isPolicyRestDay(policy, day);
  const tasks = input.tasks.filter((t) => t.scope === scope && openTask(t));
  const focusTaskId = input.focusTaskId ?? null;
  const ranked = tasks
    .filter((t) => t.status !== 'waiting' && !blockedTask(t, input.tasks))
    .filter((t) => {
      if (!t.projectId || t.id === focusTaskId || t.plannedDate === day) return true;
      if (input.pausedProjectIds?.includes(t.projectId)) return false;
      return !(input.plannedProjectIds?.includes(t.projectId) && !t.dueDate && !t.plannedDate);
    })
    .map((task) => ({ task, reason: classify(task, day, nowMinutes, focusTaskId) }))
    .sort(
      (a, b) =>
        reasonRank[a.reason] - reasonRank[b.reason] ||
        priorityWeight[a.task.priority] - priorityWeight[b.task.priority] ||
        fitRank(a.task, capacity) - fitRank(b.task, capacity) ||
        (a.task.dueDate ?? '9999-12-31').localeCompare(b.task.dueDate ?? '9999-12-31') ||
        a.task.id.localeCompare(b.task.id),
    );
  const toPriority = ({ task, reason }: (typeof ranked)[number]): DayPriority => ({
    taskId: task.id,
    title: task.title,
    reason,
    minutes: task.estimateMinutes,
    fits: fitsToday(task, capacity),
  });
  const priorities = rest ? [] : ranked.slice(0, 3).map(toPriority);
  const attention: DayAttention[] = [];
  for (const task of tasks) {
    const item = (kind: DayAttention['kind']) =>
      attention.push({ kind, taskId: task.id, title: task.title });
    // Nenhum atraso invisível: prazo vencido de qualquer natureza pede atenção.
    if (externalOverdue(task, day, nowMinutes)) item('overdue_external');
    else if (deadlinePassed(task, day, nowMinutes)) item('overdue');
    else if (task.dueKind === 'external' && task.dueDate === day) item('due_today_external');
    if (task.plannedDate !== null && task.plannedDate < day) item('needs_replan');
    if (task.plannedDate === day && task.estimateMinutes === null) item('unknown_duration');
    // CEN-02: o horário de hoje já passou e a tarefa segue aberta: candidata a replanejamento.
    if (
      task.plannedDate === day &&
      task.plannedTime !== null &&
      minutesOf(task.plannedTime) + (task.estimateMinutes ?? 0) <= nowMinutes
    )
      item('past_time');
  }
  const attentionRank = [
    'overdue_external',
    'overdue',
    'due_today_external',
    'needs_replan',
    'past_time',
    'unknown_duration',
  ];
  attention.sort(
    (a, b) =>
      attentionRank.indexOf(a.kind) - attentionRank.indexOf(b.kind) ||
      a.taskId.localeCompare(b.taskId),
  );
  const blocked: DayBlockedTask[] = tasks
    .filter((t) => blockedTask(t, input.tasks))
    .sort(
      (a, b) =>
        priorityWeight[a.priority] - priorityWeight[b.priority] ||
        (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') ||
        a.id.localeCompare(b.id),
    )
    .map((task) => {
      const pendingDeps = task.dependencyIds.filter((id) => {
        const dep = input.tasks.find((t) => t.id === id);
        return !dep || dep.status !== 'completed';
      });
      return {
        taskId: task.id,
        title: task.title,
        blockedByIds: pendingDeps,
        blockedByTitles: pendingDeps.map(
          (id) => input.tasks.find((t) => t.id === id)?.title ?? 'Tarefa removida',
        ),
      };
    });
  return {
    day,
    scope,
    rest,
    capacity,
    priorities,
    nextAction: priorities[0] ?? null,
    attention,
    blocked,
    pendingTotal: ranked.length,
    policyConfigured: policy !== null,
  };
}

/**
 * Read-only temporal projection. Each item keeps its source identity; editing delegates to the
 * source command. Program reservations are projected only from today on, on non-rest days, and
 * disappear once the occurrence is materialized as a task.
 */
export function projectCalendar(input: {
  from: string;
  to: string;
  today: string;
  scope: Scope;
  policy: SchedulingPolicy | null;
  tasks: readonly Task[];
  blocks: readonly StudyBlock[];
  programs: readonly StudyProgram[];
}): CalendarItem[] {
  const from = parseCivilDate(input.from) ?? invalid('Informe o início do período.');
  const to = parseCivilDate(input.to) ?? invalid('Informe o fim do período.');
  if (to < from) invalid('O fim do período vem antes do início.');
  if (addDays(from, MAX_RANGE_DAYS - 1) < to)
    invalid(`Consulte no máximo ${MAX_RANGE_DAYS} dias por vez.`);
  const inRange = (day: string | null): day is string => day !== null && day >= from && day <= to;
  const items: CalendarItem[] = [];
  const tasks = input.tasks.filter((t) => t.scope === input.scope && !t.archivedAt);
  const blocks =
    input.scope === 'pessoal'
      ? input.blocks.filter((b) => b.status === 'planned' && !b.archivedAt)
      : [];
  for (const task of tasks) {
    const done = task.status === 'completed' || task.status === 'cancelled';
    const common = {
      sourceType: 'task' as const,
      sourceId: task.id,
      title: task.title,
      dueKind: task.dueKind,
      done,
      projected: false,
      linkedTaskId: null,
    };
    if (inRange(task.dueDate))
      items.push({
        ...common,
        occurrenceKey: 'due',
        kind: 'deadline',
        date: task.dueDate,
        time: task.dueTime,
        minutes: null,
      });
    if (inRange(task.plannedDate)) {
      // V2: tarefa e bloco de estudo vinculado no mesmo dia representam um único compromisso (nunca dois).
      const linkedOnSameDay = blocks.some(
        (b) => b.taskId === task.id && b.date === task.plannedDate,
      );
      if (!linkedOnSameDay)
        items.push({
          ...common,
          occurrenceKey: 'plan',
          kind: 'execution',
          date: task.plannedDate,
          time: task.plannedTime,
          minutes: task.estimateMinutes,
        });
    }
  }
  for (const block of blocks) {
    if (!inRange(block.date)) continue;
    const linkedTask = block.taskId ? tasks.find((t) => t.id === block.taskId) : undefined;
    const own = blockMinutes(block);
    const sameDayTask = linkedTask && linkedTask.plannedDate === block.date ? linkedTask : undefined;
    const effectiveMinutes =
      own === null && !sameDayTask?.estimateMinutes
        ? null
        : Math.max(own ?? 0, sameDayTask?.estimateMinutes ?? 0);
    items.push({
      sourceType: 'study_block',
      sourceId: block.id,
      occurrenceKey: block.date,
      kind: 'study_block',
      date: block.date,
      time: block.time ?? sameDayTask?.plannedTime ?? null,
      minutes: effectiveMinutes,
      title: linkedTask?.title ?? null,
      dueKind: null,
      done: false,
      projected: false,
      linkedTaskId: block.taskId,
    });
  }
  if (input.scope === 'pessoal') {
    const start = from > input.today ? from : input.today;
    for (let day = start; day <= to; day = addDays(day, 1)) {
      if (isPolicyRestDay(input.policy, day)) continue;
      for (const program of input.programs) {
        if (!programOccursOn(program, day)) continue;
        if (input.tasks.some((t) => t.studyProgramId === program.id && t.studyOccurrenceDate === day))
          continue;
        items.push({
          sourceType: 'study_program',
          sourceId: program.id,
          occurrenceKey: day,
          kind: 'study_reservation',
          date: day,
          time: program.time,
          minutes: program.minutes,
          title: program.title,
          dueKind: null,
          done: false,
          projected: true,
          linkedTaskId: null,
        });
      }
    }
  }
  return items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.time ?? '99:99').localeCompare(b.time ?? '99:99') ||
      (a.title ?? '').localeCompare(b.title ?? '') ||
      `${a.sourceType}:${a.sourceId}:${a.occurrenceKey}`.localeCompare(
        `${b.sourceType}:${b.sourceId}:${b.occurrenceKey}`,
      ),
  );
}

// ---------------------------------------------------------------------------------------------
// Commands, rest calendar and replanning preview (slices 1 and 5).

export const dayPlanCommandTypes = ['schedulingPolicy.save', 'dayPlan.replan', 'dayPlan.undo', 'dayPlan.schedule'] as const;
export function isDayPlan(value: { type: string }): value is DayPlanCommand {
  return (dayPlanCommandTypes as readonly string[]).includes(value.type);
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function checkedId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !uuid.test(value)) invalid(`${label} inválido.`);
  return (value as string).toLowerCase();
}
function checkedVersion(value: unknown, min = 1): number {
  if (!Number.isInteger(value) || (value as number) < min) invalid('Versão esperada inválida.');
  return value as number;
}
function exactKeys(raw: Record<string, unknown>, keys: string[]) {
  const extra = Object.keys(raw).filter((key) => !keys.includes(key));
  if (extra.length) invalid(`Campo não reconhecido: ${extra[0]}.`);
  const missing = keys.filter((key) => !(key in raw));
  if (missing.length) invalid(`Campo obrigatório ausente: ${missing[0]}.`);
}
function checkedScope(value: unknown): Scope {
  if (value !== 'pessoal' && value !== 'profissional')
    invalid('Escolha o âmbito pessoal ou profissional.');
  return value as Scope;
}
export function parseReplanRequest(value: unknown): ReplanRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Pedido inválido.');
  const raw = value as Record<string, unknown>;
  exactKeys(raw, ['day', 'taskIds']);
  const day = parseCivilDate(raw.day ?? null) ?? invalid('Informe o dia de destino.');
  if (!Array.isArray(raw.taskIds) || raw.taskIds.length < 1 || raw.taskIds.length > 50)
    invalid('Escolha de 1 a 50 tarefas para replanejar.');
  const taskIds = (raw.taskIds as unknown[]).map((id) => checkedId(id, 'Tarefa'));
  if (new Set(taskIds).size !== taskIds.length) invalid('Cada tarefa aparece uma única vez.');
  return { day, taskIds };
}
export function parseDayPlanCommand(value: unknown): DayPlanCommand | null {
  if (!value || typeof value !== 'object' || !isDayPlan(value as { type: string })) return null;
  const raw = value as Record<string, unknown>;
  const scope = checkedScope(raw.scope);
  switch (raw.type) {
    case 'schedulingPolicy.save':
      exactKeys(raw, ['type', 'scope', 'expectedVersion', 'policy']);
      if (scope !== 'pessoal')
        invalid('As preferências de descanso e capacidade são salvas no âmbito pessoal.');
      return {
        type: 'schedulingPolicy.save',
        scope: 'pessoal',
        expectedVersion: checkedVersion(raw.expectedVersion, 0),
        policy: parseSchedulingPolicy(raw.policy),
      };
    case 'dayPlan.replan': {
      const { partial, ...replanRest } = raw;
      exactKeys(replanRest, ['type', 'scope', 'day', 'fingerprint', 'moves']);
      if (partial !== undefined && typeof partial !== 'boolean') invalid('O aceite parcial deve ser verdadeiro ou falso.');
      const day = parseCivilDate(raw.day ?? null) ?? invalid('Informe o dia de destino.');
      if (typeof raw.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(raw.fingerprint))
        invalid('Revise a prévia antes de aplicar o replanejamento.');
      if (!Array.isArray(raw.moves) || raw.moves.length < 1 || raw.moves.length > 50)
        invalid('Envie de 1 a 50 movimentos.');
      const moves = (raw.moves as unknown[]).map((item) => {
        if (!item || typeof item !== 'object') invalid('Movimento inválido.');
        const m = item as Record<string, unknown>;
        exactKeys(m, ['taskId', 'expectedVersion', 'plannedDate', 'plannedTime']);
        const plannedDate = parseCivilDate(m.plannedDate ?? null) ?? invalid('Informe o dia.');
        if (plannedDate !== day) invalid('Todos os movimentos vão para o dia da prévia.');
        return {
          taskId: checkedId(m.taskId, 'Tarefa'),
          expectedVersion: checkedVersion(m.expectedVersion),
          plannedDate,
          plannedTime: parseTaskTime(m.plannedTime ?? null),
        };
      });
      if (new Set(moves.map((m) => m.taskId)).size !== moves.length)
        invalid('Cada tarefa aparece uma única vez.');
      return { type: 'dayPlan.replan', scope, day, fingerprint: raw.fingerprint as string, moves, ...(partial ? { partial: true } : {}) };
    }
    case 'dayPlan.schedule': {
      const { partial, ...scheduleRest } = raw;
      exactKeys(scheduleRest, ['type', 'scope', 'from', 'to', 'taskIds', 'fingerprint', 'moves']);
      if (partial !== undefined && typeof partial !== 'boolean') invalid('O aceite parcial deve ser verdadeiro ou falso.');
      const from = parseCivilDate(raw.from ?? null) ?? invalid('Informe o início do período.');
      const to = parseCivilDate(raw.to ?? null) ?? invalid('Informe o fim do período.');
      if (typeof raw.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(raw.fingerprint))
        invalid('Revise a proposta antes de aceitar.');
      let taskIds: string[] | null = null;
      if (raw.taskIds !== null) {
        if (!Array.isArray(raw.taskIds) || raw.taskIds.length > 50) invalid('Escolha até 50 tarefas.');
        taskIds = (raw.taskIds as unknown[]).map((id) => checkedId(id, 'Tarefa'));
      }
      if (!Array.isArray(raw.moves) || raw.moves.length < 1 || raw.moves.length > 50)
        invalid('Aceite de 1 a 50 itens da proposta.');
      const moves = (raw.moves as unknown[]).map((item) => {
        if (!item || typeof item !== 'object') invalid('Item inválido.');
        const m = item as Record<string, unknown>;
        exactKeys(m, ['taskId', 'expectedVersion', 'plannedDate', 'plannedTime']);
        return {
          taskId: checkedId(m.taskId, 'Tarefa'),
          expectedVersion: checkedVersion(m.expectedVersion),
          plannedDate: parseCivilDate(m.plannedDate ?? null) ?? invalid('Informe o dia.'),
          plannedTime: parseTaskTime(m.plannedTime ?? null),
        };
      });
      if (new Set(moves.map((m) => m.taskId)).size !== moves.length) invalid('Cada tarefa aparece uma única vez.');
      return { type: 'dayPlan.schedule', scope, from, to, taskIds, fingerprint: raw.fingerprint as string, moves, ...(partial ? { partial: true } : {}) };
    }
    default:
      exactKeys(raw, ['type', 'scope', 'id', 'expectedVersion']);
      return {
        type: 'dayPlan.undo',
        scope,
        id: checkedId(raw.id, 'Replanejamento'),
        expectedVersion: checkedVersion(raw.expectedVersion),
      };
  }
}
export function restCalendar(policy: SchedulingPolicy | null): RestCalendar {
  return {
    isRest: (day) => isPolicyRestDay(policy, day),
    hasException: (day) => hasManualRestException(policy, day),
  };
}

/**
 * Pure replanning preview. Moves selected pending tasks to one target day, preserving identity,
 * done work and sources. The original time is kept only when it still fits (window, no conflict,
 * external limit); otherwise the move is by date only — no time is invented. Study-linked tasks
 * are replanned from their own source. Returns the canonical material the server fingerprints.
 */
export function previewReplan(input: {
  request: ReplanRequest;
  today: string;
  scope: Scope;
  policy: SchedulingPolicy | null;
  tasks: readonly Task[];
  blocks: readonly StudyBlock[];
  programs: readonly StudyProgram[];
  routines?: readonly { date: string; time: string | null; minutes: number }[];
  events?: readonly BusyInput[];
  foreign?: readonly BusyInput[];
  nowMinutes?: number;
}): Omit<ReplanPreview, 'fingerprint'> & { material: string } {
  const { request, scope, policy } = input;
  const day = request.day;
  if (day < input.today) invalid('Escolha hoje ou um dia futuro para replanejar.');
  const rest = isPolicyRestDay(policy, day);
  if (rest && !hasManualRestException(policy, day))
    invalid('É um dia de descanso. Registre uma exceção para essa data ou escolha um dia útil.');
  const occ = (tasks: readonly Task[]) =>
    capacityForDay({
      day,
      scope,
      policy,
      nowMinutes: day === input.today ? input.nowMinutes ?? null : null,
      occupations: dayOccupations({ ...input, day, today: input.today, tasks }),
    });
  const capacityBefore = occ(input.tasks);
  const linkedTasks = new Set(
    input.blocks.filter((b) => b.status === 'planned' && !b.archivedAt && b.taskId).map((b) => b.taskId!),
  );
  const moves: ReplanPreviewItem[] = [];
  const skipped: ReplanPreview['skipped'] = [];
  const window = policy
    ? { start: minutesOf(policy.planningStart), end: minutesOf(policy.planningEnd) }
    : { start: 0, end: 1440 };
  const working = input.tasks.map((t) => ({ ...t }));
  for (const id of request.taskIds) {
    const task = working.find((t) => t.id === id && t.scope === scope);
    const skip = (reason: ReplanSkipReason) =>
      skipped.push({ taskId: id, title: task?.title ?? null, reason });
    if (!task) skip('NOT_FOUND');
    else if (task.archivedAt || task.status === 'completed' || task.status === 'cancelled') skip('CLOSED');
    else if (task.status === 'waiting') skip('WAITING');
    else if (blockedTask(task, input.tasks)) skip('BLOCKED');
    else if (task.studyProgramId || linkedTasks.has(task.id)) skip('STUDY_LINKED');
    else if (task.plannedDate && !task.planningFlexible) skip('FIXED_PLANNING');
    else if (task.dueKind === 'external' && task.dueDate !== null && day > task.dueDate)
      skip('BEYOND_EXTERNAL_DEADLINE');
    else if (task.plannedDate === day) skip('UNCHANGED');
    else {
      let time: string | null = null;
      if (task.plannedTime && task.estimateMinutes !== null) {
        const start = minutesOf(task.plannedTime),
          end = start + task.estimateMinutes;
        const occupations = dayOccupations({
          ...input,
          day,
          today: input.today,
          tasks: working.filter((t) => t.id !== task.id),
        });
        const others = [...occupations.timed, ...occupations.foreignTimed];
        const fitsWindow = start >= Math.max(window.start, day === input.today ? input.nowMinutes ?? 0 : 0) && end <= window.end;
        const free = !others.some((o) => start < o.end && o.start < end);
        const withinLimit =
          !(task.dueKind === 'external' && task.dueDate === day && task.dueTime) ||
          end <= minutesOf(task.dueTime!);
        if (fitsWindow && free && withinLimit) time = task.plannedTime;
      }
      moves.push({
        taskId: task.id,
        title: task.title,
        before: { plannedDate: task.plannedDate, plannedTime: task.plannedTime },
        after: { plannedDate: day, plannedTime: time },
        timeKept: time !== null,
        expectedVersion: task.version,
      });
      task.plannedDate = day;
      task.plannedTime = time;
    }
  }
  const capacityAfter = occ(working);
  const material = JSON.stringify({
    day,
    scope,
    policy,
    capacityAfter,
    // Covers exactly what will be applied; skipped items are informative and not re-sent.
    moves: moves.map((m) => [m.taskId, m.expectedVersion, m.after.plannedDate, m.after.plannedTime]),
  });
  return { day, scope, moves, skipped, capacityBefore, capacityAfter, rest, material };
}
