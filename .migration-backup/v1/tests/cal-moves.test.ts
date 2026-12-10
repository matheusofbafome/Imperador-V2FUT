// CAL-03 — regras de mover/redimensionar no calendário (dados fictícios; puro, sem banco).
import assert from 'node:assert/strict';
import test from 'node:test';
import type { CalendarEvent, CalendarItem, Task } from '@imperador/contracts';
import { moveItem, movableItem, resizeItem, type MoveContext } from '../apps/web/src/planning/calendar-moves';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const task = (over: Partial<Task> = {}) =>
  ({ id: id(1), scope: 'pessoal', title: '[Fictício] Tarefa', status: 'open', version: 3, plannedDate: '2026-12-03', plannedTime: '09:00', planningFlexible: false, dueKind: 'unspecified', dueSource: '', dueTime: null, dueDate: null, restDayException: '', estimateMinutes: 60, dependencyIds: [], priority: 'normal', parentTaskId: null, archivedAt: null, ...over }) as unknown as Task;
const event = (over: Partial<CalendarEvent> = {}) =>
  ({ id: id(2), scope: 'pessoal', title: '[Fictício] Consulta', description: '', location: '', allDay: false, startDate: '2026-12-04', endDate: '2026-12-04', startTime: '14:00', endTime: '15:00', nature: 'fixed', recurrence: 'none', recurrenceUntil: null, alertMinutes: null, externalSource: null, version: 1, ...over }) as unknown as CalendarEvent;
const taskItem = (t: Task): CalendarItem => ({ sourceType: 'task', sourceId: t.id, occurrenceKey: 'x', kind: 'execution', date: t.plannedDate!, time: t.plannedTime, minutes: t.estimateMinutes, title: t.title, dueKind: null, done: false, projected: false, linkedTaskId: t.id });
const eventItem = (e: CalendarEvent): CalendarItem => ({ sourceType: 'calendar_event', sourceId: e.id, occurrenceKey: 'x', kind: 'event', date: e.startDate, time: e.startTime, minutes: 60, title: e.title, dueKind: null, done: false, projected: false, linkedTaskId: null, nature: e.nature });
const ctx = (tasks: Task[], events: CalendarEvent[] = [], rest: string[] = []): MoveContext => ({ scope: 'pessoal', today: '2026-12-03', tasks, events, items: events.map(eventItem), isRest: (d) => rest.includes(d) });

test('mover tarefa: gera task.details com a versão atual; passado, descanso e prazo externo são recusados com alternativa', () => {
  const t = task();
  const ok = moveItem(taskItem(t), '2026-12-04', '10:00', ctx([t]));
  assert.equal(ok.kind, 'command');
  assert.deepEqual(ok.kind === 'command' && { type: ok.command.type, v: (ok.command as { expectedVersion: number }).expectedVersion, d: (ok.command as { plannedDate: string }).plannedDate }, { type: 'task.details', v: 3, d: '2026-12-04' });
  assert.equal(moveItem(taskItem(t), '2026-12-02', '10:00', ctx([t])).kind, 'refused');
  const rest = moveItem(taskItem(t), '2026-12-05', '10:00', ctx([t], [], ['2026-12-05']));
  assert.ok(rest.kind === 'refused' && /descanso/.test(rest.reason) && rest.alternatives[0].includes('06/12'));
  const ext = task({ dueKind: 'external', dueDate: '2026-12-04' });
  const late = moveItem(taskItem(ext), '2026-12-08', '10:00', ctx([ext]));
  assert.ok(late.kind === 'refused' && /prazo externo/.test(late.reason));
  assert.equal(moveItem(taskItem(t), '2026-12-03', '09:00', ctx([t])).kind, 'noop');
});

test('mover tarefa sobre compromisso fixo é recusado e oferece o primeiro horário livre; dependência atrasada também', () => {
  const t = task();
  const fixed = event({ startDate: '2026-12-04', startTime: '14:00', endTime: '15:00' });
  const hit = moveItem(taskItem(t), '2026-12-04', '14:00', ctx([t], [fixed]));
  assert.ok(hit.kind === 'refused' && /compromisso fixo/.test(hit.reason) && hit.alternatives[0].includes('15:00'));
  const dep = task({ id: id(9), title: '[Fictício] Base', plannedDate: '2026-12-10' });
  const blocked = task({ dependencyIds: [dep.id] });
  const refused = moveItem(taskItem(blocked), '2026-12-04', '10:00', ctx([blocked, dep]));
  assert.ok(refused.kind === 'refused' && /Depende/.test(refused.reason));
});

test('mover compromisso: mantém a duração; importado e recorrente são recusados; redimensionar só o flexível', () => {
  const e = event();
  const moved = moveItem(eventItem(e), '2026-12-05', '16:00', ctx([], [e]));
  assert.ok(moved.kind === 'command' && moved.command.type === 'calendarEvent.update');
  const c = moved.kind === 'command' ? (moved.command as unknown as { startTime: string; endTime: string; startDate: string }) : null;
  assert.deepEqual([c?.startDate, c?.startTime, c?.endTime], ['2026-12-05', '16:00', '17:00']);
  assert.equal(moveItem(eventItem(event({ externalSource: 'ics' })), '2026-12-05', '16:00', ctx([], [event({ externalSource: 'ics' })])).kind, 'refused');
  assert.equal(moveItem(eventItem(event({ recurrence: 'weekly' })), '2026-12-05', '16:00', ctx([], [event({ recurrence: 'weekly' })])).kind, 'refused');
  assert.equal(resizeItem(eventItem(e), 15, ctx([], [e])).kind, 'refused', 'fixo não redimensiona');
  const flex = event({ nature: 'flexible' });
  const grown = resizeItem(eventItem(flex), 30, ctx([], [flex]));
  assert.ok(grown.kind === 'command' && (grown.command as unknown as { endTime: string }).endTime === '15:30');
  const t = task();
  const shrink = resizeItem(taskItem(t), -15, ctx([t]));
  assert.ok(shrink.kind === 'command' && (shrink.command as unknown as { estimateMinutes: number }).estimateMinutes === 45);
  assert.equal(resizeItem(taskItem(task({ estimateMinutes: 15 })), -15, ctx([task({ estimateMinutes: 15 })])).kind, 'refused');
  assert.equal(movableItem(eventItem(event({ externalSource: 'ics' })), ctx([], [event({ externalSource: 'ics' })])), false);
});
