// CAL-03 — regras puras de mover/redimensionar no calendário. Cada gesto (arrastar, botões do teclado)
// vira um comando de domínio já existente; quando não é possível, devolve o motivo e alternativas.
// Nada aqui grava estado: o servidor continua validando (concorrência, descanso, prazo externo).
import type { CalendarEvent, CalendarItem, Command, Scope, Task } from '@imperador/contracts';
import { addCivilDays } from '@imperador/domain';

export type MovePlan =
  | { kind: 'noop' }
  | { kind: 'refused'; reason: string; alternatives: string[] }
  | { kind: 'command'; command: Command };

export interface MoveContext {
  scope: Scope;
  today: string;
  tasks: readonly Task[];
  events: readonly CalendarEvent[];
  items: readonly CalendarItem[];
  isRest(day: string): boolean;
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const label = (day: string) => day.split('-').reverse().join('/');
const refuse = (reason: string, ...alternatives: string[]): MovePlan => ({ kind: 'refused', reason, alternatives });
const closed = (task: Task) => task.status === 'completed' || task.status === 'cancelled' || Boolean(task.archivedAt);

/** Compromissos fixos (do próprio âmbito) que ocupam o dia; só eles impedem arrastar uma tarefa. */
function fixedOn(ctx: MoveContext, day: string, ignore: string) {
  return ctx.items.filter(
    (item) =>
      item.sourceType === 'calendar_event' &&
      item.kind === 'event' &&
      item.nature !== 'flexible' &&
      item.sourceId !== ignore &&
      item.date === day &&
      item.time &&
      item.minutes,
  );
}
/** Primeiro horário livre (de hora em hora) do dia, depois de `from`, que comporta `minutes`. */
function firstFree(ctx: MoveContext, day: string, from: number, minutes: number, ignore: string) {
  const busy = fixedOn(ctx, day, ignore).map((item) => [toMinutes(item.time!), toMinutes(item.time!) + item.minutes!] as const);
  for (let start = Math.ceil(from / 60) * 60; start + minutes <= 24 * 60; start += 60)
    if (!busy.some(([s, e]) => start < e && s < start + minutes)) return clock(start);
  return null;
}
function nextWorking(ctx: MoveContext, from: string) {
  for (let step = 1; step <= 14; step += 1) {
    const day = addCivilDays(from, step);
    if (!ctx.isRest(day)) return day;
  }
  return null;
}

export function movableItem(item: CalendarItem, ctx: Pick<MoveContext, 'tasks' | 'events'>): boolean {
  if (item.done || item.projected) return false;
  if (item.sourceType === 'task' && item.kind === 'execution') return ctx.tasks.some((t) => t.id === item.sourceId && !closed(t));
  if (item.sourceType === 'calendar_event') {
    const event = ctx.events.find((e) => e.id === item.sourceId);
    return Boolean(event && !event.externalSource && event.recurrence === 'none');
  }
  return false;
}

export function moveItem(item: CalendarItem, toDate: string, toTime: string | null, ctx: MoveContext): MovePlan {
  if (item.done || item.projected) return refuse('Este item é projeção ou já foi concluído; não se move aqui.');
  if (toDate < ctx.today) return refuse('Não é possível mover para o passado.', `Escolha hoje (${label(ctx.today)}) ou um dia seguinte.`);
  if (item.sourceType === 'task' && item.kind === 'execution') return moveTask(item, toDate, toTime, ctx);
  if (item.sourceType === 'calendar_event') return moveEvent(item, toDate, toTime, ctx);
  return refuse('Este item pertence a outra origem; abra-o para alterar.');
}

function moveTask(item: CalendarItem, toDate: string, toTime: string | null, ctx: MoveContext): MovePlan {
  const task = ctx.tasks.find((t) => t.id === item.sourceId);
  if (!task || closed(task)) return refuse('A tarefa já está encerrada ou não existe mais.');
  if ((task.plannedDate ?? null) === toDate && (task.plannedTime ?? null) === toTime) return { kind: 'noop' };
  if (ctx.isRest(toDate) && !task.restDayException) {
    const next = nextWorking(ctx, toDate);
    return refuse('O dia de destino é de descanso.', ...(next ? [`Use o próximo dia útil: ${label(next)}.`] : []));
  }
  if (task.dueKind === 'external' && task.dueDate && toDate > task.dueDate)
    return refuse(`Passaria do prazo externo (${label(task.dueDate)}).`, `Escolha um dia até ${label(task.dueDate)}.`);
  for (const dependencyId of task.dependencyIds ?? []) {
    const dependency = ctx.tasks.find((t) => t.id === dependencyId);
    const planned = dependency?.plannedDate ?? dependency?.dueDate ?? null;
    if (dependency && !closed(dependency) && planned && planned > toDate)
      return refuse(`Depende de “${dependency.title}”, prevista para ${label(planned)}.`, `Escolha ${label(planned)} ou depois, ou replaneje a dependência primeiro.`);
  }
  const minutes = task.estimateMinutes ?? item.minutes ?? 0;
  if (toTime && minutes) {
    const start = toMinutes(toTime);
    const hit = fixedOn(ctx, toDate, task.id).find((e) => start < toMinutes(e.time!) + e.minutes! && toMinutes(e.time!) < start + minutes);
    if (hit) {
      const free = firstFree(ctx, toDate, start, minutes, task.id);
      return refuse(`Conflita com o compromisso fixo “${hit.title ?? 'Compromisso'}” (${hit.time}–${clock(toMinutes(hit.time!) + hit.minutes!)}).`, ...(free ? [`Primeiro horário livre neste dia: ${free}.`] : ['Não há horário livre neste dia; escolha outro dia.']));
    }
  }
  return {
    kind: 'command',
    command: {
      type: 'task.details',
      scope: ctx.scope,
      taskId: task.id,
      expectedVersion: task.version,
      dueKind: task.dueKind ?? 'unspecified',
      dueSource: task.dueSource ?? '',
      dueTime: task.dueTime ?? null,
      plannedDate: toDate,
      plannedTime: toTime,
      planningFlexible: task.planningFlexible ?? false,
      restDayException: task.restDayException ?? '',
    },
  };
}

function moveEvent(item: CalendarItem, toDate: string, toTime: string | null, ctx: MoveContext): MovePlan {
  const event = ctx.events.find((e) => e.id === item.sourceId);
  if (!event) return refuse('O compromisso não existe mais.');
  if (event.externalSource) return refuse('Compromisso importado é somente leitura.', 'Altere-o na origem e importe de novo, ou crie um compromisso local.');
  if (event.recurrence !== 'none') return refuse('Compromisso recorrente: mover uma ocorrência mudaria a série.', 'Abra o compromisso para editar a série.');
  const shift = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
  const days = shift(event.startDate, toDate);
  if (event.allDay) {
    if (days === 0) return { kind: 'noop' };
    return { kind: 'command', command: { type: 'calendarEvent.update', scope: ctx.scope, eventId: event.id, expectedVersion: event.version, ...inputOf(event), startDate: toDate, endDate: addCivilDays(event.endDate, days) } };
  }
  const newStart = toTime ?? event.startTime;
  if (!newStart || !event.startTime || !event.endTime) return { kind: 'noop' };
  const duration = toMinutes(event.endTime) - toMinutes(event.startTime) + shift(event.startDate, event.endDate) * 1440;
  const end = toMinutes(newStart) + duration;
  if (days === 0 && newStart === event.startTime) return { kind: 'noop' };
  const endDate = addCivilDays(toDate, Math.floor(end / 1440));
  return { kind: 'command', command: { type: 'calendarEvent.update', scope: ctx.scope, eventId: event.id, expectedVersion: event.version, ...inputOf(event), startDate: toDate, endDate, startTime: newStart, endTime: clock(end % 1440) } };
}
const inputOf = (e: CalendarEvent) => ({
  title: e.title, description: e.description, location: e.location, allDay: e.allDay, startDate: e.startDate, endDate: e.endDate,
  startTime: e.startTime, endTime: e.endTime, nature: e.nature, recurrence: e.recurrence, recurrenceUntil: e.recurrenceUntil, alertMinutes: e.alertMinutes,
});

/** Redimensiona só blocos flexíveis: tarefa (estimativa) ou compromisso flexível (hora final). Passos de 15 min. */
export function resizeItem(item: CalendarItem, delta: number, ctx: MoveContext): MovePlan {
  if (item.done || item.projected || !item.minutes) return refuse('Este item não tem duração editável.');
  if (item.sourceType === 'task' && item.kind === 'execution') {
    const task = ctx.tasks.find((t) => t.id === item.sourceId);
    if (!task || closed(task)) return refuse('A tarefa já está encerrada ou não existe mais.');
    const minutes = (task.estimateMinutes ?? item.minutes) + delta;
    if (minutes < 15) return refuse('A duração mínima é de 15 minutos.');
    if (minutes > 720) return refuse('A duração máxima é de 12 horas.');
    if (task.plannedDate && task.plannedTime) {
      const start = toMinutes(task.plannedTime);
      const hit = fixedOn(ctx, task.plannedDate, task.id).find((e) => start < toMinutes(e.time!) + e.minutes! && toMinutes(e.time!) < start + minutes);
      if (hit) return refuse(`Passaria sobre o compromisso fixo “${hit.title ?? 'Compromisso'}” (${hit.time}).`, `Duração máxima aqui: ${Math.max(0, toMinutes(hit.time!) - start)} min.`);
    }
    return {
      kind: 'command',
      command: { type: 'task.configure', scope: ctx.scope, taskId: task.id, expectedVersion: task.version, priority: task.priority, dueDate: task.dueDate, estimateMinutes: minutes, parentTaskId: task.parentTaskId, dependencyIds: task.dependencyIds ?? [] },
    };
  }
  if (item.sourceType === 'calendar_event') {
    const event = ctx.events.find((e) => e.id === item.sourceId);
    if (!event) return refuse('O compromisso não existe mais.');
    if (event.nature !== 'flexible') return refuse('Compromisso fixo: o horário é combinado com terceiros.', 'Edite o horário pelo próprio compromisso.');
    if (event.externalSource) return refuse('Compromisso importado é somente leitura.');
    if (event.recurrence !== 'none' || event.allDay || !event.endTime || !event.startTime || event.startDate !== event.endDate) return refuse('Só compromissos flexíveis de um único dia, sem recorrência, mudam de duração aqui.');
    const end = toMinutes(event.endTime) + delta;
    if (end - toMinutes(event.startTime) < 15) return refuse('A duração mínima é de 15 minutos.');
    if (end >= 1440) return refuse('Passaria da meia-noite.');
    return { kind: 'command', command: { type: 'calendarEvent.update', scope: ctx.scope, eventId: event.id, expectedVersion: event.version, ...inputOf(event), endTime: clock(end) } };
  }
  return refuse('Este item pertence a outra origem; abra-o para alterar.');
}
