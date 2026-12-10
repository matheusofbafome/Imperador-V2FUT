// L2 (Rodada 3) — calendário único de descanso, atrasos visíveis, foco na Central e criação em 1 passo.
// Dados fictícios.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { SchedulingPolicy, Task } from '@imperador/contracts';
import {
  dayOverview,
  isRestDay,
  nextWorkingDay,
  parseCommandRequest,
  policyToday,
  previewReplan,
} from '@imperador/domain';

const MONDAY = '2030-02-04'; // 2030-02-09/10 = sábado/domingo
let seq = 0;
const id = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const policy = (over: Partial<SchedulingPolicy> = {}): SchedulingPolicy => ({
  timezone: 'America/Sao_Paulo',
  restDays: [0, 6],
  planningStart: '08:00',
  planningEnd: '22:00',
  workWindowStart: '09:00',
  workWindowEnd: '18:00',
  workMinutes: 60,
  breakMinutes: 30,
  restDayExceptions: [],
  ...over,
});
function task(over: Partial<Task> = {}): Task {
  return {
    id: id(), projectId: null, stageId: null, followupId: null, scope: 'pessoal',
    title: '[Fictício] Tarefa', status: 'open', version: 1,
    createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z',
    priority: 'normal', dueDate: '2030-03-01', estimateMinutes: null, parentTaskId: null,
    dependencyIds: [], waitingReason: '', dueKind: 'unspecified', dueSource: '', dueTime: null,
    plannedDate: null, plannedTime: null, planningFlexible: false, restDayException: '',
    archivedAt: null, studySubjectId: null, studyProgramId: null, studyOccurrenceDate: null,
    ...over,
  } as Task;
}
const overview = (tasks: Task[], extra: { focusTaskId?: string | null; p?: SchedulingPolicy | null } = {}) =>
  dayOverview({
    day: MONDAY,
    now: new Date('2030-02-04T15:00:00Z'),
    scope: 'pessoal',
    policy: extra.p === undefined ? policy() : extra.p,
    tasks,
    blocks: [],
    programs: [],
    focusTaskId: extra.focusTaskId,
  });

test('rest-calendar: só a política define descanso; exceção manual vale só com manual', () => {
  assert.equal(isRestDay(null, '2030-02-09'), false);
  assert.equal(isRestDay(policy(), '2030-02-09'), true);
  assert.equal(isRestDay(policy({ restDays: [1] }), MONDAY), true);
  assert.equal(isRestDay(policy({ restDays: [1] }), '2030-02-09'), false);
  const p = policy({ restDayExceptions: [{ date: '2030-02-09', reason: '[Fictício]' }] });
  assert.equal(isRestDay(p, '2030-02-09'), true);
  assert.equal(isRestDay(p, '2030-02-09', { manual: true }), false);
  assert.equal(nextWorkingDay(policy(), '2030-02-08'), '2030-02-11');
  assert.equal(nextWorkingDay(policy({ restDays: [] }), '2030-02-08'), '2030-02-09');
  assert.equal(nextWorkingDay(p, '2030-02-08', { manual: true }), '2030-02-09');
  assert.equal(policyToday(policy(), new Date('2030-02-05T01:00:00Z')), MONDAY);
  assert.equal(policyToday(policy({ timezone: 'Asia/Tokyo' }), new Date('2030-02-04T16:00:00Z')), '2030-02-05');
});

test('Pede atenção inclui prazo vencido de qualquer natureza e não corta em 6', () => {
  const tasks = Array.from({ length: 9 }, (_, i) =>
    task({ dueDate: '2030-02-01', dueKind: (['unspecified', 'target', 'external'] as const)[i % 3] }),
  );
  const day = overview(tasks);
  assert.equal(day.attention.length, 9);
  assert.equal(day.attention.filter((a) => a.kind === 'overdue').length, 6);
  assert.equal(day.attention.filter((a) => a.kind === 'overdue_external').length, 3);
});

test('Foco na Central: a tarefa em foco sobe ao topo como próxima ação', () => {
  const other = task({ priority: 'urgent', plannedDate: MONDAY });
  const focused = task({ priority: 'low' });
  const day = overview([other, focused], { focusTaskId: focused.id });
  assert.equal(day.nextAction?.taskId, focused.id);
  assert.equal(day.nextAction?.reason, 'focus');
});

test('Replanejar: itens pulados não impedem a prévia dos válidos', () => {
  const ok = task({ plannedDate: '2030-02-01' });
  const waiting = task({ plannedDate: '2030-02-01', status: 'waiting' });
  const preview = previewReplan({
    request: { day: '2030-02-05', taskIds: [ok.id, waiting.id] },
    today: MONDAY,
    scope: 'pessoal',
    policy: policy(),
    tasks: [ok, waiting],
    blocks: [],
    programs: [],
  });
  assert.deepEqual(preview.moves.map((m) => m.taskId), [ok.id]);
  assert.deepEqual(preview.skipped.map((s) => s.reason), ['WAITING']);
  assert.throws(() =>
    previewReplan({
      request: { day: '2030-02-09', taskIds: [ok.id] },
      today: MONDAY, scope: 'pessoal', policy: policy(), tasks: [ok], blocks: [], programs: [],
    }),
  );
});

test('task.create aceita dia planejado e estimativa opcionais; prazo continua obrigatório', () => {
  const parsed = parseCommandRequest({
    operationId: id(),
    command: {
      type: 'task.create', scope: 'pessoal', title: '[Fictício] Ligar', dueDate: '2030-02-08',
      plannedDate: '2030-02-08', estimateMinutes: 30,
    },
  });
  assert.equal((parsed.command as { plannedDate?: string }).plannedDate, '2030-02-08');
  assert.equal((parsed.command as { estimateMinutes?: number }).estimateMinutes, 30);
  const without = parseCommandRequest({
    operationId: id(),
    command: { type: 'task.create', scope: 'pessoal', title: '[Fictício] Sem dia', dueDate: '2030-02-08' },
  });
  assert.equal('plannedDate' in without.command, false);
});
