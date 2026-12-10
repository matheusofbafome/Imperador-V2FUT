// Item 3 — unit tests of the pure day-plan rules (fictitious data only).
import assert from 'node:assert/strict';
import test from 'node:test';
import type { SchedulingPolicy, StudyBlock, StudyProgram, Task } from '@imperador/contracts';
import {
  DomainError,
  capacityForDay,
  civilDay,
  dayOccupations,
  dayOverview,
  hasManualRestException,
  isPolicyRestDay,
  parseSchedulingPolicy,
  projectCalendar,
  referenceSchedulingPolicy,
} from '@imperador/domain';

// 2030-02-04 is a Monday; 2030-02-09/10 are Saturday/Sunday.
const MONDAY = '2030-02-04';
let seq = 0;
const id = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
function task(over: Partial<Task> = {}): Task {
  return {
    id: id(),
    projectId: null,
    stageId: null,
    followupId: null,
    scope: 'pessoal',
    title: 'Tarefa fictícia',
    status: 'open',
    version: 1,
    createdAt: '2030-01-01T00:00:00Z',
    updatedAt: '2030-01-01T00:00:00Z',
    priority: 'normal',
    dueDate: '2030-03-01',
    estimateMinutes: null,
    parentTaskId: null,
    dependencyIds: [],
    waitingReason: '',
    dueKind: 'target',
    dueSource: '',
    dueTime: null,
    plannedDate: null,
    plannedTime: null,
    planningFlexible: false,
    restDayException: '',
    archivedAt: null,
    studySubjectId: null,
    studyProgramId: null,
    studyOccurrenceDate: null,
    ...over,
  };
}
function block(over: Partial<StudyBlock> = {}): StudyBlock {
  return {
    id: id(),
    scope: 'pessoal',
    version: 1,
    createdAt: '2030-01-01T00:00:00Z',
    updatedAt: '2030-01-01T00:00:00Z',
    archivedAt: null,
    curriculumId: id(),
    activityIds: [id()],
    subjectId: id(),
    date: MONDAY,
    time: '10:00',
    plannedMinutes: 60,
    taskId: null,
    status: 'planned',
    remainingMinutes: null,
    reservedMinutes: null,
    ...over,
  };
}
function program(over: Partial<StudyProgram> = {}): StudyProgram {
  return {
    id: id(),
    scope: 'pessoal',
    title: 'Prática fictícia',
    subjectId: id(),
    projectId: id(),
    stageId: null,
    goal: 'Praticar',
    startDate: '2030-01-01',
    endDate: null,
    weekdays: [1, 2, 3, 4, 5],
    minutes: 30,
    time: '18:00',
    status: 'active',
    archivedAt: null,
    version: 1,
    activeTaskId: null,
    nextDate: null,
    generation: 0,
    generationIssue: null,
    source: 'user',
    createdAt: '2030-01-01T00:00:00Z',
    updatedAt: '2030-01-01T00:00:00Z',
    ...over,
  } as StudyProgram;
}
const policy = (over: Partial<SchedulingPolicy> = {}): SchedulingPolicy => ({
  ...referenceSchedulingPolicy(),
  breakMinutes: 30,
  ...over,
});
const validation = (error: unknown) =>
  error instanceof DomainError && error.code === 'VALIDATION_ERROR';
const occ = (over: Partial<Parameters<typeof dayOccupations>[0]> = {}) =>
  dayOccupations({
    day: MONDAY,
    scope: 'pessoal',
    today: MONDAY,
    policy: policy(),
    tasks: [],
    blocks: [],
    programs: [],
    ...over,
  });

test('política: referência válida, campos fechados e limites estritos', () => {
  const reference = referenceSchedulingPolicy();
  assert.deepEqual(parseSchedulingPolicy(reference), reference);
  const bad = (patch: Record<string, unknown>) =>
    assert.throws(() => parseSchedulingPolicy({ ...reference, ...patch }), validation);
  bad({ timezone: 'Marte/Base' });
  bad({ restDays: [0, 1, 2, 3, 4, 5, 6] });
  bad({ restDays: [0, 0] });
  bad({ planningStart: '23:00', planningEnd: '10:00' });
  bad({ workWindowStart: '09:00' });
  bad({ workMinutes: 700 });
  bad({ breakMinutes: -1 });
  bad({ extra: true });
  bad({ restDayExceptions: [{ date: '2030-02-09', reason: '' }] });
  bad({
    restDayExceptions: [
      { date: '2030-02-09', reason: 'Entrega' },
      { date: '2030-02-09', reason: 'Outra' },
    ],
  });
  const zero = parseSchedulingPolicy({ ...reference, workMinutes: 0, breakMinutes: 0 });
  assert.equal(zero.workMinutes, 0);
  assert.equal(zero.breakMinutes, 0);
});

test('dia civil segue o fuso da conta; sem política nenhum dia é descanso', () => {
  const instant = new Date('2030-02-03T23:30:00Z');
  assert.equal(civilDay(instant, 'Europe/Madrid'), MONDAY);
  assert.equal(civilDay(instant, 'America/Sao_Paulo'), '2030-02-03');
  assert.equal(isPolicyRestDay(null, '2030-02-09'), false);
  assert.equal(isPolicyRestDay(null, MONDAY), false);
  assert.equal(isPolicyRestDay(policy({ restDays: [1] }), MONDAY), true);
  const withException = policy({
    restDayExceptions: [{ date: '2030-02-09', reason: 'Entrega fictícia' }],
  });
  assert.equal(hasManualRestException(withException, '2030-02-09'), true);
  // The exception never turns the day into a working day for automatic logic.
  assert.equal(isPolicyRestDay(withException, '2030-02-09'), true);
});

test('capacidade sem política fica não configurada e não inventa tempo livre', () => {
  const capacity = capacityForDay({
    day: MONDAY,
    scope: 'pessoal',
    policy: null,
    occupations: occ({ policy: null, tasks: [task({ plannedDate: MONDAY, plannedTime: '11:00', estimateMinutes: 60 })] }),
  });
  assert.equal(capacity.state, 'unconfigured');
  assert.equal(capacity.freeMinutes, null);
  assert.equal(capacity.remainingMinutes, null);
  assert.equal(capacity.occupiedMinutes, 60);
});

test('sobreposição conta uma vez; tarefa vinculada a bloco não ocupa duas vezes', () => {
  const linked = task({ plannedDate: MONDAY, plannedTime: '10:00', estimateMinutes: 45 });
  const o = occ({
    tasks: [linked, task({ plannedDate: MONDAY, plannedTime: '10:30', estimateMinutes: 60 })],
    blocks: [block({ taskId: linked.id, time: '10:00', plannedMinutes: 60 })],
  });
  const capacity = capacityForDay({ day: MONDAY, scope: 'pessoal', policy: policy(), occupations: o });
  // 10:00–11:00 (block, max of 45/60) ∪ 10:30–11:30 = 90 minutes.
  assert.equal(capacity.occupiedMinutes, 90);
  assert.equal(capacity.freeMinutes, 13 * 60 - 90);
  assert.equal(capacity.remainingMinutes, 13 * 60 - 90 - 120 - 30);
  assert.equal(capacity.state, 'ok');
});

test('duração desconhecida permanece desconhecida e pausa nula é sinalizada', () => {
  const o = occ({ tasks: [task({ plannedDate: MONDAY, estimateMinutes: null })] });
  assert.equal(o.unknownDurations, 1);
  assert.equal(o.unscheduledMinutes, 0);
  const capacity = capacityForDay({
    day: MONDAY,
    scope: 'pessoal',
    policy: policy({ breakMinutes: null }),
    occupations: o,
  });
  assert.deepEqual(capacity.reasons, ['UNKNOWN_DURATION', 'UNKNOWN_BREAK']);
  assert.equal(capacity.state, 'ok');
});

test('trabalho flutua na janela própria e só pertence ao âmbito pessoal', () => {
  // Fill the 12–22 work window except 60 minutes: 120 min of work no longer fits.
  const busy = task({ plannedDate: MONDAY, plannedTime: '12:00', estimateMinutes: 540 });
  const personal = capacityForDay({
    day: MONDAY,
    scope: 'pessoal',
    policy: policy(),
    occupations: occ({ tasks: [busy] }),
  });
  assert.equal(personal.state, 'overloaded');
  assert.ok(personal.reasons.includes('WORK_WINDOW_CAPACITY'));
  const professional = capacityForDay({
    day: MONDAY,
    scope: 'profissional',
    policy: policy(),
    occupations: occ({ scope: 'profissional', tasks: [{ ...busy, scope: 'profissional' }] }),
  });
  assert.equal(professional.workMinutes, 0);
  assert.ok(!professional.reasons.includes('WORK_WINDOW_CAPACITY'));
});

test('descanso não gera demanda nem capacidade; reserva de programa só de hoje em diante', () => {
  const p = program();
  const saturday = capacityForDay({
    day: '2030-02-09',
    scope: 'pessoal',
    policy: policy(),
    occupations: occ({ day: '2030-02-09', programs: [p] }),
  });
  assert.equal(saturday.state, 'rest');
  assert.equal(occ({ day: '2030-02-09', programs: [p] }).timed.length, 0);
  assert.equal(occ({ day: MONDAY, today: '2030-02-05', programs: [p] }).timed.length, 0);
  assert.equal(occ({ programs: [p] }).timed.length, 1);
  const materialized = task({ studyProgramId: p.id, studyOccurrenceDate: MONDAY });
  assert.equal(occ({ programs: [p], tasks: [materialized] }).timed.length, 0);
  assert.equal(occ({ scope: 'profissional', programs: [p] }).timed.length, 0);
});

test('Central: ordem determinística com motivo, exclusões e descanso sem próxima ação', () => {
  const now = new Date('2030-02-04T15:00:00Z'); // 16:00 in Madrid
  const dependency = task({ title: 'Dependência aberta' });
  const tasks = [
    task({ title: 'Baixa sem data', priority: 'low' }),
    task({ title: 'Urgente sem data', priority: 'urgent' }),
    task({ title: 'Planejada hoje', plannedDate: MONDAY }),
    task({ title: 'Replanejar', plannedDate: '2030-02-01' }),
    task({ title: 'Prazo externo hoje', dueKind: 'external', dueDate: MONDAY, dueTime: '18:00' }),
    task({ title: 'Prazo externo vencido', dueKind: 'external', dueDate: MONDAY, dueTime: '09:00' }),
    task({ title: 'Meta vencida', dueKind: 'target', dueDate: '2030-01-01' }),
    task({ title: 'Aguardando', status: 'waiting', priority: 'urgent' }),
    task({ title: 'Bloqueada', priority: 'urgent', dependencyIds: [dependency.id] }),
    task({ title: 'Profissional', scope: 'profissional', priority: 'urgent' }),
    dependency,
  ];
  const overview = dayOverview({
    day: MONDAY,
    now,
    scope: 'pessoal',
    policy: policy(),
    tasks,
    blocks: [],
    programs: [],
  });
  assert.deepEqual(
    overview.priorities.map((p) => [p.title, p.reason]),
    [
      ['Prazo externo vencido', 'overdue_external'],
      ['Prazo externo hoje', 'due_today_external'],
      ['Planejada hoje', 'planned_today'],
    ],
  );
  assert.equal(overview.nextAction?.title, 'Prazo externo vencido');
  assert.deepEqual(
    overview.attention.map((a) => a.kind),
    // "Planejada hoje" has no estimate: its unknown duration is surfaced, never filled in.
    ['overdue_external', 'overdue', 'due_today_external', 'needs_replan', 'unknown_duration'],
  );
  const focused = dayOverview({
    day: MONDAY,
    now,
    scope: 'pessoal',
    policy: policy(),
    tasks,
    blocks: [],
    programs: [],
    focusTaskId: tasks[0].id,
  });
  assert.deepEqual([focused.priorities[0].title, focused.priorities[0].reason], ['Baixa sem data', 'focus']);
  const saturday = dayOverview({
    day: '2030-02-09',
    now: new Date('2030-02-09T10:00:00Z'),
    scope: 'pessoal',
    policy: policy(),
    tasks: [task({ title: 'Prazo no sábado', dueKind: 'external', dueDate: '2030-02-09' })],
    blocks: [],
    programs: [],
  });
  assert.equal(saturday.rest, true);
  assert.equal(saturday.nextAction, null);
  assert.deepEqual(saturday.priorities, []);
  assert.equal(saturday.attention[0].kind, 'due_today_external');
});

test('calendário: identidade estável, prazo × execução, sem duplicar bloco vinculado', () => {
  const linked = task({ title: 'Estudar', plannedDate: MONDAY, plannedTime: '10:00', estimateMinutes: 60, dueDate: MONDAY });
  const loose = task({ title: 'Ligar', plannedDate: MONDAY, plannedTime: '09:00', estimateMinutes: 15, dueDate: '2030-02-06', dueKind: 'external' });
  const p = program();
  const items = projectCalendar({
    from: MONDAY,
    to: '2030-02-10',
    today: '2030-02-05',
    scope: 'pessoal',
    policy: policy(),
    tasks: [linked, loose, task({ status: 'completed', dueDate: MONDAY, title: 'Feita' })],
    blocks: [block({ taskId: linked.id })],
    programs: [p],
  });
  const keys = items.map((i) => `${i.sourceType}:${i.occurrenceKey}:${i.kind}`);
  assert.equal(new Set(items.map((i) => `${i.sourceType}:${i.sourceId}:${i.occurrenceKey}`)).size, items.length);
  assert.ok(!items.some((i) => i.sourceId === linked.id && i.kind === 'execution'));
  assert.ok(items.some((i) => i.sourceId === linked.id && i.kind === 'deadline'));
  assert.ok(items.some((i) => i.sourceId === loose.id && i.kind === 'execution'));
  assert.equal(items.find((i) => i.title === 'Feita')?.done, true);
  // Reservations: Tue–Fri only (today is Tuesday, weekend is rest) and marked projected.
  const reservations = items.filter((i) => i.kind === 'study_reservation');
  assert.deepEqual(reservations.map((i) => i.date), ['2030-02-05', '2030-02-06', '2030-02-07', '2030-02-08']);
  assert.ok(reservations.every((i) => i.projected));
  assert.ok(keys.length > 0);
  assert.throws(
    () => projectCalendar({ from: MONDAY, to: '2030-06-01', today: MONDAY, scope: 'pessoal', policy: null, tasks: [], blocks: [], programs: [] }),
    validation,
  );
  assert.deepEqual(
    projectCalendar({ from: MONDAY, to: MONDAY, today: MONDAY, scope: 'profissional', policy: null, tasks: [linked], blocks: [block()], programs: [p] }),
    [],
  );
});
