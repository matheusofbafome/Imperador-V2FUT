// Item 4 — Rotina: recorrência, ocorrências pelo dia original, estados e capacidade (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import type { Command, Routine, RoutineDay, RoutineOccurrence, RoutineRecurrence, RoutineReview } from '@imperador/contracts';
import {
  DomainError,
  parseRoutineCommand,
  referenceSchedulingPolicy,
  routineDates,
  routineOccurrences,
  routineOccursOn,
  routineReview,
  routineSlots,
} from '@imperador/domain';
import { rotFocStore } from './rot-foc-fixture';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const rec = (patch: Partial<RoutineRecurrence> = {}): RoutineRecurrence => ({
  startDate: '2030-02-04',
  untilDate: null,
  excludedDates: [],
  weekly: { interval: 1, weekdays: [1, 2, 3, 4, 5] },
  monthly: null,
  ...patch,
});

test('recorrência semanal/mensal com intervalo, datas excluídas e descanso protegido', () => {
  // 2030-02-04 é segunda-feira.
  const biweekly = rec({ weekly: { interval: 2, weekdays: [1, 3] } });
  assert.ok(routineOccursOn(biweekly, '2030-02-04'));
  assert.ok(routineOccursOn(biweekly, '2030-02-06'));
  assert.ok(!routineOccursOn(biweekly, '2030-02-11'));
  assert.ok(routineOccursOn(biweekly, '2030-02-18'));
  assert.ok(!routineOccursOn(biweekly, '2030-02-03'), 'antes do início');
  const excluded = rec({ excludedDates: ['2030-02-05'], untilDate: '2030-02-07' });
  assert.deepEqual(routineDates(excluded, '2030-02-01', '2030-02-28', null), ['2030-02-04', '2030-02-06', '2030-02-07']);
  // Mensal no dia 31: fevereiro e abril ficam sem ocorrência (nunca deslocada).
  const monthly = rec({ startDate: '2030-01-31', weekly: null, monthly: { interval: 1, monthDay: 31 } });
  assert.deepEqual(routineDates(monthly, '2030-01-01', '2030-05-31', { restDays: [], restDayExceptions: [] } as never), ['2030-01-31', '2030-03-31', '2030-05-31']);
  // Sem política salva, nenhum dia é descanso (calendário único): todos os dias são projetados.
  const everyday = rec({ weekly: { interval: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] } });
  assert.deepEqual(routineDates(everyday, '2030-02-08', '2030-02-11', null), ['2030-02-08', '2030-02-09', '2030-02-10', '2030-02-11']);
  // Com a política salva, o descanso configurado é respeitado.
  assert.deepEqual(
    routineDates(everyday, '2030-02-08', '2030-02-11', referenceSchedulingPolicy()),
    ['2030-02-08', '2030-02-11'],
  );
});

test('ocorrência identificada pelo dia original: adiada, feita e pulada; revisão sem streak', () => {
  const routine: Routine = {
    id: randomUUID(),
    scope: 'pessoal',
    title: '[Fictício] Alongar',
    kind: 'habit',
    steps: [],
    minutes: 20,
    time: '07:30',
    recurrence: rec(),
    quantityUnit: null,
    quantityTarget: null,
    restMode: 'respect',
    reserveCapacity: true,
    revisions: [],
    status: 'active',
    archivedAt: null,
    version: 1,
  };
  const record = (originalDate: string, date: string, status: 'pending' | 'done' | 'skipped') => ({
    routineId: routine.id,
    originalDate,
    date,
    time: '07:30',
    status,
    completedSteps: [],
    quantity: null,
    note: '',
    minutes: 20,
    version: 1,
  });
  const records = [record('2030-02-04', '2030-02-04', 'done'), record('2030-02-05', '2030-02-07', 'pending'), record('2030-02-06', '2030-02-06', 'skipped')];
  const list = routineOccurrences({ routines: [routine], records, from: '2030-02-04', to: '2030-02-08', policy: null });
  const byOriginal = Object.fromEntries(list.map((o) => [o.originalDate, o.state]));
  assert.deepEqual(byOriginal, { '2030-02-04': 'done', '2030-02-05': 'postponed', '2030-02-06': 'skipped', '2030-02-07': 'planned', '2030-02-08': 'planned' });
  // Capacidade: no dia 07 entram a prevista e a adiada (2 × 20 min); feitas e puladas não ocupam.
  const slots = routineSlots(list, '2030-02-06').filter((s) => s.date === '2030-02-07');
  assert.equal(slots.reduce((sum, s) => sum + s.minutes, 0), 40);
  const [line] = routineReview(list, [routine], '2030-02-04', '2030-02-08');
  assert.deepEqual(line, { routineId: routine.id, title: routine.title, planned: 5, done: 1, partial: 0, skipped: 1, postponed: 1, unrecorded: 2 });
  assert.ok(!('streak' in line));
  // Pausada não projeta; o histórico materializado permanece.
  const paused = routineOccurrences({ routines: [{ ...routine, status: 'paused' }], records, from: '2030-02-04', to: '2030-02-08', policy: null });
  assert.equal(paused.length, 3);
});

test('parser: só âmbito pessoal, uma repetição, sequência com passos, pulada sem quantidade', () => {
  const base = {
    type: 'routine.create',
    scope: 'pessoal',
    title: '[Fictício] Revisão semanal',
    kind: 'habit',
    steps: [],
    minutes: 30,
    time: null,
    recurrence: rec(),
    quantityUnit: null,
    quantityTarget: null,
  };
  assert.ok(parseRoutineCommand(base));
  assert.throws(() => parseRoutineCommand({ ...base, scope: 'profissional' }), code('VALIDATION_ERROR'));
  assert.throws(() => parseRoutineCommand({ ...base, recurrence: rec({ monthly: { interval: 1, monthDay: 3 } }) }), code('VALIDATION_ERROR'));
  assert.throws(() => parseRoutineCommand({ ...base, kind: 'sequence', steps: ['Só um'] }), code('VALIDATION_ERROR'));
  assert.throws(() => parseRoutineCommand({ ...base, minutes: 241 }), code('VALIDATION_ERROR'));
  assert.equal((parseRoutineCommand({ ...base, minutes: 0 }) as { minutes: number }).minutes, 0, 'ROT-02: duração zero');
  assert.throws(() => parseRoutineCommand({ ...base, quantityUnit: 'copos', quantityTarget: null }), code('VALIDATION_ERROR'));
  assert.throws(() => parseRoutineCommand({ ...base, streak: 3 }), code('VALIDATION_ERROR'));
  assert.throws(
    () =>
      parseRoutineCommand({ type: 'routineOccurrence.record', scope: 'pessoal', routineId: randomUUID(), originalDate: '2030-02-04', expectedVersion: 0, state: 'skipped', completedSteps: [], quantity: 2, note: '' }),
    code('VALIDATION_ERROR'),
  );
  assert.equal(parseRoutineCommand({ type: 'task.create' }), null);
});

async function fixture(t: TestContext) {
  // 2030-02-15 é sexta-feira (10:00 UTC = 11:00 em Madri).
  const { store, owner } = await rotFocStore(t, 'routine', '2030-02-15T10:00:00Z');
  const run = (command: Command, operationId = randomUUID()) => store.execute(owner, { operationId, command });
  const query = <T>(input: Record<string, unknown>, scope: 'pessoal' | 'profissional' = 'pessoal') =>
    store.queryRoutine(owner, scope, input) as Promise<T>;
  return { store, owner, run, query };
}

test('fluxo no store: capacidade da Central, calendário, registro, adiamento, desfazer e pausa', async (t) => {
  const { store, owner, run, query } = await fixture(t);
  const created = await run({
    type: 'routine.create',
    scope: 'pessoal',
    title: '[Fictício] Caminhada',
    kind: 'habit',
    steps: [],
    minutes: 30,
    time: '07:30',
    recurrence: rec({ startDate: '2030-02-11' }),
    quantityUnit: 'passos',
    quantityTarget: 5000,
  });
  const id = created.receipt.entityId;
  // Entra direto na capacidade da Central (hoje, sexta, com horário).
  const overview = await store.getDayOverview(owner, 'pessoal');
  assert.equal(overview.capacity.occupiedMinutes, 30);
  // O tempo pessoal pode reduzir a capacidade do Profissional (calendário único), mas o conteúdo nunca cruza.
  const professionalCalendar = await store.getCalendar(owner, 'profissional', '2030-02-11', '2030-02-17');
  assert.equal(professionalCalendar.items.filter((i) => i.kind === 'routine').length, 0, 'nunca cruza para o Profissional');
  const calendar = await store.getCalendar(owner, 'pessoal', '2030-02-11', '2030-02-17');
  const routineItems = calendar.items.filter((i) => i.kind === 'routine');
  assert.equal(routineItems.length, 5, 'segunda a sexta; descanso fica livre');
  assert.ok(routineItems.every((i) => i.sourceId === id && i.occurrenceKey === i.date));

  const record = (originalDate: string, expectedVersion: number, patch: Record<string, unknown> = {}) =>
    ({ type: 'routineOccurrence.record', scope: 'pessoal', routineId: id, originalDate, expectedVersion, state: 'done', completedSteps: [], quantity: 4200, note: '', ...patch }) as Command;
  const op = randomUUID();
  const first = await run(record('2030-02-15', 0), op);
  assert.equal((await run(record('2030-02-15', 0), op)).receipt.replayed, true);
  assert.equal(first.receipt.replayed, false);
  await assert.rejects(run(record('2030-02-15', 0)), code('VERSION_CONFLICT'));
  await assert.rejects(run(record('2030-02-18', 0, { state: 'skipped', quantity: null })), code('INVALID_STATE'), 'futuro não se pula');
  await assert.rejects(run(record('2030-02-16', 0)), code('VALIDATION_ERROR'), 'sábado não é ocorrência');
  assert.equal((await store.getDayOverview(owner, 'pessoal')).capacity.occupiedMinutes, 0, 'feita sai da capacidade');

  // Adia a de quinta (14) para segunda (18). Sem política, nenhum dia é descanso; a validação
  // de descanso no adiamento é coberta por day-plan.test.ts (com política).
  await run({ type: 'routineOccurrence.postpone', scope: 'pessoal', routineId: id, originalDate: '2030-02-14', expectedVersion: 0, date: '2030-02-18', time: '18:00' });
  const monday = await query<RoutineDay>({ view: 'day', date: '2030-02-18' });
  assert.equal(monday.plannedMinutes, 60);
  assert.deepEqual(monday.items.map((o) => [o.originalDate, o.state]), [['2030-02-18', 'planned'], ['2030-02-14', 'postponed']]);
  const thursday = await query<RoutineDay>({ view: 'day', date: '2030-02-14' });
  assert.equal(thursday.items[0].state, 'postponed');
  assert.equal(thursday.plannedMinutes, 0);

  // Pula a de quarta; desfaz e volta a ser prevista.
  await run(record('2030-02-13', 0, { state: 'skipped', quantity: null }));
  const review = await query<RoutineReview>({ view: 'review' });
  assert.deepEqual(
    { ...review.lines[0], routineId: undefined },
    { routineId: undefined, title: '[Fictício] Caminhada', planned: 5, done: 1, partial: 0, skipped: 1, postponed: 1, unrecorded: 2 },
  );
  const wednesday = (await query<RoutineDay>({ view: 'day', date: '2030-02-13' })).items[0] as RoutineOccurrence;
  await run({ type: 'routineOccurrence.reset', scope: 'pessoal', routineId: id, originalDate: '2030-02-13', expectedVersion: wednesday.version });
  assert.equal((await query<RoutineDay>({ view: 'day', date: '2030-02-13' })).items[0].state, 'planned');

  // Editar a regra não reescreve o registro feito (duração congelada).
  const detail = await query<{ routine: Routine }>({ view: 'rule', id });
  const { title, kind, steps, time, recurrence, quantityUnit, quantityTarget } = detail.routine;
  await run({ type: 'routine.update', scope: 'pessoal', routineId: id, expectedVersion: detail.routine.version, title, kind, steps, minutes: 45, time, recurrence, quantityUnit, quantityTarget });
  const friday = (await query<RoutineDay>({ view: 'day', date: '2030-02-15' })).items[0];
  assert.equal(friday.minutes, 30);
  assert.equal(friday.quantity, 4200);

  // Pausa: some a projeção e a capacidade; o adiado materializado continua visível.
  await run({ type: 'routine.pause', scope: 'pessoal', routineId: id, expectedVersion: detail.routine.version + 1 });
  const pausedMonday = await query<RoutineDay>({ view: 'day', date: '2030-02-18' });
  assert.deepEqual(pausedMonday.items.map((o) => o.originalDate), ['2030-02-14']);
  await assert.rejects(run(record('2030-02-12', 0)), code('INVALID_STATE'));
  await assert.rejects(query({ view: 'rules' }, 'profissional'), code('VALIDATION_ERROR'));
});

test('sequência: feita só com todos os passos', async (t) => {
  const { run } = await fixture(t);
  const id = (
    await run({
      type: 'routine.create',
      scope: 'pessoal',
      title: '[Fictício] Fechamento do dia',
      kind: 'sequence',
      steps: ['Revisar agenda', 'Arrumar mesa', 'Planejar amanhã'],
      minutes: 15,
      time: null,
      recurrence: rec({ startDate: '2030-02-11' }),
      quantityUnit: null,
      quantityTarget: null,
    })
  ).receipt.entityId;
  const done = (completedSteps: number[]) =>
    run({ type: 'routineOccurrence.record', scope: 'pessoal', routineId: id, originalDate: '2030-02-15', expectedVersion: 0, state: 'done', completedSteps, quantity: null, note: '' });
  await assert.rejects(done([0, 2]), code('VALIDATION_ERROR'));
  await assert.rejects(done([0, 1, 2]).then(() => done([0, 1, 2])), code('VERSION_CONFLICT'));
});
