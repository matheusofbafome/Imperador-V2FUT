// CAL-06 — planejamento adaptativo, explicável e determinístico (sem inferência generativa).
// Só propõe: nada é gravado sem o aceite do dono (total ou parcial), e sempre com Desfazer protegido.
import type {
  PlanProposal,
  PlanProposalItem,
  DayCapacity,
  ProposalReason,
  SchedulingPolicy,
  Scope,
  StudyBlock,
  StudyProgram,
  Task,
} from '@imperador/contracts';
import {
  addDays,
  blockedTask,
  capacityForDay,
  dayOccupations,
  isPolicyRestDay,
  type BusyInput,
} from './day-plan';
import { DomainError } from './index';

const MAX_DAYS = 31;
const STEP = 5;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const priorityWeight: Record<Task['priority'], number> = { urgent: 0, high: 1, normal: 2, low: 3, none: 4 };

interface Gap {
  start: number;
  end: number;
}
/** Free gaps in [from, to] after removing the union of busy intervals. */
function freeGaps(busy: ReadonlyArray<{ start: number; end: number }>, from: number, to: number): Gap[] {
  const sorted = busy
    .map((b) => ({ start: Math.max(b.start, from), end: Math.min(b.end, to) }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start);
  const gaps: Gap[] = [];
  let cursor = from;
  for (const b of sorted) {
    if (b.start > cursor) gaps.push({ start: cursor, end: b.start });
    cursor = Math.max(cursor, b.end);
  }
  if (cursor < to) gaps.push({ start: cursor, end: to });
  return gaps;
}
const ceilStep = (value: number) => Math.ceil(value / STEP) * STEP;

export function proposePlan(input: {
  scope: Scope;
  from: string;
  to: string;
  today: string;
  /** Hora atual (minutos) no fuso do dono; hoje só aceita janelas à frente. */
  nowMinutes: number;
  policy: SchedulingPolicy | null;
  tasks: readonly Task[];
  blocks: readonly StudyBlock[];
  programs: readonly StudyProgram[];
  routines?: readonly { date: string; time: string | null; minutes: number }[];
  events?: readonly BusyInput[];
  foreign?: readonly BusyInput[];
  taskIds?: readonly string[] | null;
}): Omit<PlanProposal, 'fingerprint'> & { material: string; versions: Record<string, number> } {
  const { scope, policy } = input;
  if (!policy)
    throw new DomainError('VALIDATION_ERROR', 'Confirme sua rotina de descanso e capacidade antes de pedir uma proposta.');
  if (input.to < input.from) throw new DomainError('VALIDATION_ERROR', 'O fim do período vem antes do início.');
  if (addDays(input.from, MAX_DAYS - 1) < input.to)
    throw new DomainError('VALIDATION_ERROR', `Planeje no máximo ${MAX_DAYS} dias por vez.`);
  const start = input.from < input.today ? input.today : input.from;
  const linked = new Set(input.blocks.filter((b) => b.status === 'planned' && !b.archivedAt && b.taskId).map((b) => b.taskId!));
  const wanted = input.taskIds ? new Set(input.taskIds) : null;
  const unplaced: PlanProposal['unplaced'] = [];
  const candidates: Task[] = [];
  for (const task of input.tasks) {
    if (task.scope !== scope || task.archivedAt || !['inbox', 'open', 'in_progress', 'waiting'].includes(task.status)) continue;
    if (wanted && !wanted.has(task.id)) continue;
    // Previsível: só toca no que não tem dia (ou ficou para trás). O que o dono já planejou não é movido.
    if (task.plannedDate !== null && task.plannedDate >= start) continue;
    if (task.studyProgramId || linked.has(task.id)) continue;
    const skip = (reason: ProposalReason, missingMinutes: number | null = null) =>
      unplaced.push({ taskId: task.id, title: task.title, reason, missingMinutes });
    if (blockedTask(task, input.tasks) || task.status === 'waiting') skip('BLOCKED');
    else if (task.plannedDate && !task.planningFlexible) skip('FIXED_PLANNING');
    else if (!task.estimateMinutes) skip('NO_ESTIMATE');
    else candidates.push(task);
  }
  candidates.sort((a, b) => {
    const ae = a.dueKind === 'external' ? 0 : 1,
      be = b.dueKind === 'external' ? 0 : 1;
    return (
      ae - be ||
      (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') ||
      priorityWeight[a.priority] - priorityWeight[b.priority] ||
      a.id.localeCompare(b.id)
    );
  });
  const items: PlanProposalItem[] = [];
  const versions: Record<string, number> = {};
  const budgetUsed = new Map<string, number>();
  const dayInfo = new Map<string, { gaps: Gap[]; budget: number; closed: boolean; uncertain: boolean; capacity: DayCapacity }>();
  const infoFor = (day: string) => {
    const cached = dayInfo.get(day);
    if (cached) return cached;
    // Gerador automático: a exceção manual de descanso nunca autoriza propor trabalho.
    const rest = isPolicyRestDay(policy, day);
    const occupations = dayOccupations({ ...input, day, today: input.today });
    const nowMinutes = day === input.today ? input.nowMinutes : null;
    const capacity = capacityForDay({ day, scope, policy, occupations, nowMinutes });
    const windowStart = Math.max(minutesOf(policy.planningStart), nowMinutes ?? 0);
    const uncertain = !capacity.estimateCertain || capacity.breakMinutes === null;
    const gaps = rest || capacity.state === 'closed' || uncertain
      ? []
      : freeGaps([...occupations.timed, ...occupations.foreignTimed], ceilStep(windowStart), minutesOf(policy.planningEnd));
    const info = { gaps, budget: capacity.unallocatedMinutes ?? 0, closed: rest || capacity.state === 'closed', uncertain, capacity };
    dayInfo.set(day, info);
    return info;
  };
  for (const task of candidates) {
    const need = task.estimateMinutes!;
    const external = task.dueKind === 'external' && task.dueDate !== null;
    let done = false;
    let sawWindow = false;
    let sawUncertain = false;
    for (let day = start; day <= input.to && !done; day = addDays(day, 1)) {
      if (external && day > task.dueDate!) break;
      const info = infoFor(day);
      if (info.closed) continue;
      if (info.uncertain) { sawUncertain = true; continue; }
      sawWindow = true;
      if (info.budget - (budgetUsed.get(day) ?? 0) < need) continue;
      const limit = external && task.dueDate === day && task.dueTime ? minutesOf(task.dueTime) : 1440;
      const slot = info.gaps.find((g) => g.end - g.start >= need && g.start + need <= limit);
      if (!slot) continue;
      const begin = slot.start;
      slot.start += need;
      budgetUsed.set(day, (budgetUsed.get(day) ?? 0) + need);
      versions[task.id] = task.version;
      items.push({
        taskId: task.id,
        title: task.title,
        date: day,
        time: clock(begin),
        minutes: need,
        part: null,
        expectedVersion: task.version,
        why: external
          ? `Prazo externo em ${task.dueDate}; primeira janela livre que comporta ${need} min.`
          : `${task.dueDate ? `Prazo em ${task.dueDate}; ` : ''}primeira janela livre que comporta ${need} min.`,
      });
      done = true;
    }
    if (!done)
      unplaced.push({
        taskId: task.id,
        title: task.title,
        reason: external && (sawWindow || task.dueDate! < start) ? 'BEYOND_DEADLINE' : sawUncertain ? 'UNKNOWN_CAPACITY' : 'NO_WINDOW',
        missingMinutes: need,
      });
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.taskId.localeCompare(b.taskId));
  const material = JSON.stringify({
    scope,
    from: input.from,
    to: input.to,
    policy,
    items: items.map((i) => [i.taskId, i.expectedVersion, i.date, i.time]),
  });
  const days: PlanProposal['days'] = [];
  for (let day = start; day <= input.to; day = addDays(day, 1))
    days.push({ capacity: infoFor(day).capacity, proposedMinutes: budgetUsed.get(day) ?? 0 });
  return { scope, from: input.from, to: input.to, items, unplaced, days, material, versions };
}
