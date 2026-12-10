// ROT-01..05 — descanso por regra, micro-hábitos, frequência flexível, parcial e preservação histórica (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import type { Command, Routine, RoutineDay, RoutineOccurrence, RoutineRecurrence, RoutineReview } from '@imperador/contracts';
import { DomainError, parseRoutineCommand, referenceSchedulingPolicy, routineOccursOn } from '@imperador/domain';
import { rotFocStore } from './rot-foc-fixture';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;
const rec = (patch: Partial<RoutineRecurrence> = {}): RoutineRecurrence => ({
  startDate: '2030-02-04',
  untilDate: null,
  excludedDates: [],
  weekly: { interval: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] },
  monthly: null,
  ...patch,
});
const base = { scope: 'pessoal', kind: 'habit', steps: [], minutes: 20, time: null, quantityUnit: null, quantityTarget: null };

// 2030-02-15 é sexta-feira; a política de referência trata sábado e domingo como descanso.
async function fixture(t: TestContext) {
  const { store, owner } = await rotFocStore(t, 'rot', '2030-02-15T10:00:00Z');
  const run = (command: Record<string, unknown>) => store.execute(owner, { operationId: randomUUID(), command: command as Command });
  const query = <T>(input: Record<string, unknown>) => store.queryRoutine(owner, 'pessoal', input) as Promise<T>;
  await run({ type: 'schedulingPolicy.save', scope: 'pessoal', expectedVersion: 0, policy: referenceSchedulingPolicy() });
  const create = async (patch: Record<string, unknown>) =>
    (await run({ ...base, title: '[Fictício] Hábito', recurrence: rec(), ...patch, type: 'routine.create' })).receipt.entityId as string;
  const day = (date: string) => query<RoutineDay>({ view: 'day', date });
  const record = (routineId: string, originalDate: string, patch: Record<string, unknown> = {}, expectedVersion = 0) =>
    run({ type: 'routineOccurrence.record', scope: 'pessoal', routineId, originalDate, expectedVersion, state: 'done', completedSteps: [], quantity: null, note: '', ...patch });
  return { store, owner, run, query, create, day, record };
}

test('ROT-01: o hábito de autocuidado pode ocorrer também no descanso; o padrão continua respeitando', async (t) => {
  const { create, day, record } = await fixture(t);
  const respect = await create({ title: '[Fictício] Planejar semana' });
  const also = await create({ title: '[Fictício] Beber água', restMode: 'also' });
  const saturday = await day('2030-02-16');
  assert.equal(saturday.rest, true);
  assert.deepEqual(saturday.items.map((i) => i.routineId), [also]);
  assert.equal((await day('2030-02-15')).items.length, 2);
  await assert.rejects(record(respect, '2030-02-16'), code('VALIDATION_ERROR'));
  await record(also, '2030-02-14'); // quinta, passado
  assert.throws(() => parseRoutineCommand({ ...base, type: 'routine.create', title: 'x', recurrence: rec(), restMode: 'nunca' } as never), code('VALIDATION_ERROR'));
});

test('ROT-02: micro-hábito com duração zero ou sem reserva não consome capacidade da agenda', async (t) => {
  const { store, owner, create, query } = await fixture(t);
  const reserved = await create({ title: '[Fictício] Alongar', minutes: 30, time: '12:00' });
  assert.equal((await store.getDayOverview(owner, 'pessoal')).capacity.occupiedMinutes, 30);
  for (let i = 0; i < 10; i += 1) await create({ title: `[Fictício] Micro ${i}`, minutes: i % 2 ? 0 : 15, reserveCapacity: i % 2 === 1 ? true : false });
  const overview = await store.getDayOverview(owner, 'pessoal');
  assert.equal(overview.capacity.occupiedMinutes, 30, 'dez micro-hábitos não ocupam a agenda');
  const today = await query<RoutineDay>({ view: 'day', date: '2030-02-15' });
  assert.equal(today.plannedMinutes, 30);
  assert.equal(today.items.length, 11, 'continuam visíveis e marcáveis');
  assert.ok(today.items.filter((i) => i.routineId !== reserved).every((i) => i.reserve === false || i.minutes === 0));
});

test('ROT-03: intervalo em dias, último dia do mês, pausa por período e meta por semana sem dia fixo', async (t) => {
  const { create, day, query, record, run } = await fixture(t);
  assert.ok(routineOccursOn(rec({ weekly: null, everyDays: { interval: 3 } }), '2030-02-07'));
  assert.ok(!routineOccursOn(rec({ weekly: null, everyDays: { interval: 3 } }), '2030-02-08'));
  const lastDay = rec({ startDate: '2030-01-01', weekly: null, monthly: { interval: 1, monthDay: -1 } });
  assert.deepEqual(['2030-01-31', '2030-02-28', '2030-03-31', '2030-02-27'].map((d) => routineOccursOn(lastDay, d)), [true, true, true, false]);
  const paused = rec({ pausedRanges: [{ from: '2030-02-13', until: '2030-02-14' }] });
  assert.ok(!routineOccursOn(paused, '2030-02-13') && routineOccursOn(paused, '2030-02-15'));
  assert.throws(() => parseRoutineCommand({ ...base, type: 'routine.create', title: 'x', recurrence: rec({ perWeek: { count: 3 } }) } as never), code('VALIDATION_ERROR'), 'uma só forma de repetição');
  assert.throws(() => parseRoutineCommand({ ...base, type: 'routine.create', title: 'x', recurrence: rec({ weekly: null, perWeek: { count: 8 } }) } as never), code('VALIDATION_ERROR'));

  // Meta de 3 vezes por semana: nada é projetado; o usuário registra quando fizer.
  const goal = await create({ title: '[Fictício] Correr', recurrence: rec({ weekly: null, perWeek: { count: 3 } }) });
  const monday = await day('2030-02-11');
  assert.equal(monday.items.length, 0);
  assert.deepEqual(monday.flexible.map((l) => [l.routineId, l.target, l.done, l.weekStart, l.weekEnd]), [[goal, 3, 0, '2030-02-11', '2030-02-17']]);
  await record(goal, '2030-02-12');
  await record(goal, '2030-02-14');
  const friday = await day('2030-02-15');
  assert.equal(friday.flexible[0].done, 2);
  assert.deepEqual(friday.flexible[0].doneDates, ['2030-02-12', '2030-02-14']);
  await assert.rejects(record(goal, '2030-02-16'), code('INVALID_STATE'), 'futuro não conta');
  await assert.rejects(run({ type: 'routineOccurrence.postpone', scope: 'pessoal', routineId: goal, originalDate: '2030-02-15', expectedVersion: 0, date: '2030-02-17', time: null }), code('VALIDATION_ERROR'));
  const review = await query<RoutineReview>({ view: 'review' });
  assert.deepEqual({ ...review.lines[0], routineId: undefined }, { routineId: undefined, title: '[Fictício] Correr', planned: 3, done: 2, partial: 0, skipped: 0, postponed: 0, unrecorded: 1 });

  // Pausa por período: nada é projetado dentro dela e novos registros são recusados.
  const pausedRule = await create({ title: '[Fictício] Ler', recurrence: rec({ pausedRanges: [{ from: '2030-02-13', until: '2030-02-14' }] }) });
  assert.equal((await day('2030-02-13')).items.some((i) => i.routineId === pausedRule), false);
  assert.equal((await day('2030-02-15')).items.some((i) => i.routineId === pausedRule), true);
  await assert.rejects(record(pausedRule, '2030-02-13'), code('VALIDATION_ERROR'));
});

test('ROT-04: execução parcial de sequência e de hábito com quantidade; retomar e concluir', async (t) => {
  const { create, day, record } = await fixture(t);
  const sequence = await create({ title: '[Fictício] Fechamento', kind: 'sequence', steps: ['Revisar', 'Arrumar', 'Planejar'], minutes: 15 });
  await assert.rejects(record(sequence, '2030-02-15', { state: 'partial' }), code('VALIDATION_ERROR'), 'parcial sem passos');
  await assert.rejects(record(sequence, '2030-02-15', { state: 'partial', completedSteps: [0, 1, 2] }), code('VALIDATION_ERROR'), 'todos os passos = feita');
  await assert.rejects(record(sequence, '2030-02-15', { state: 'partial', completedSteps: [5] }), code('VALIDATION_ERROR'));
  await record(sequence, '2030-02-15', { state: 'partial', completedSteps: [0] });
  const partial = (await day('2030-02-15')).items.find((i) => i.routineId === sequence) as RoutineOccurrence;
  assert.equal(partial.state, 'partial');
  assert.deepEqual(partial.completedSteps, [0]);
  // Retomar depois: continua do ponto em que parou e conclui.
  await record(sequence, '2030-02-15', { state: 'done', completedSteps: [0, 1, 2] }, partial.version);
  assert.equal(((await day('2030-02-15')).items.find((i) => i.routineId === sequence) as RoutineOccurrence).state, 'done');

  const water = await create({ title: '[Fictício] Água', quantityUnit: 'copos', quantityTarget: 8 });
  await assert.rejects(record(water, '2030-02-15', { state: 'partial' }), code('VALIDATION_ERROR'), 'parcial pede quantidade');
  await record(water, '2030-02-15', { state: 'partial', quantity: 3 });
  assert.equal(((await day('2030-02-15')).items.find((i) => i.routineId === water) as RoutineOccurrence).quantity, 3);
});

test('ROT-05: editar a regra não reescreve o passado; execução antecipada guarda o dia real; desfazer é rastreável', async (t) => {
  const { store, owner, run, create, day, record, query } = await fixture(t);
  const id = await create({
    title: '[Fictício] Rotina da manhã',
    kind: 'sequence',
    steps: ['Água', 'Alongar'],
    minutes: 20,
    time: '07:00',
    recurrence: rec({ weekly: { interval: 1, weekdays: [1, 2, 3, 4, 5] } }),
  });
  await record(id, '2030-02-13', { completedSteps: [0, 1] });
  const detail = await query<{ routine: Routine }>({ view: 'rule', id });
  // Edita hoje (sexta 15/02): outro título, passos reordenados/ampliados, 45 min e só às segundas.
  await run({
    type: 'routine.update',
    routineId: id,
    expectedVersion: detail.routine.version,
    ...base,
    title: '[Fictício] Manhã nova',
    kind: 'sequence',
    steps: ['Alongar', 'Café', 'Água'],
    minutes: 45,
    time: '06:30',
    recurrence: rec({ weekly: { interval: 1, weekdays: [1] } }),
  });
  const after = await query<{ routine: Routine }>({ view: 'rule', id });
  assert.equal(after.routine.revisions.length, 1);
  assert.equal(after.routine.revisions[0].until, '2030-02-15');

  // O fato registrado mostra a regra de então (título, passos, duração, horário).
  const wednesday = (await day('2030-02-13')).items[0];
  assert.equal(wednesday.title, '[Fictício] Rotina da manhã');
  assert.deepEqual(wednesday.steps, ['Água', 'Alongar']);
  assert.equal(wednesday.minutes, 20);
  assert.equal(wednesday.time, '07:00');
  // O passado sem registro continua sendo o que a regra antiga previa (terça 12/02 era dia útil), e hoje já segue a nova.
  const tuesday = (await day('2030-02-12')).items[0];
  assert.equal(tuesday.state, 'planned');
  assert.equal(tuesday.minutes, 20);
  assert.equal((await day('2030-02-14')).items.length, 1, 'quinta ainda era dia da regra antiga');
  assert.equal((await day('2030-02-15')).items.length, 0, 'sexta 15/02 já é regra nova (só segundas)');
  assert.equal((await day('2030-02-18')).items[0].minutes, 45);

  // Execução antecipada: previsto 18/02, feito hoje; as duas datas ficam separadas.
  await record(id, '2030-02-18', { completedSteps: [0, 1, 2] });
  const early = (await day('2030-02-18')).items[0];
  assert.equal(early.state, 'done');
  assert.equal(early.originalDate, '2030-02-18');
  assert.equal(early.doneOn, '2030-02-15');
  await assert.rejects(record(id, '2030-02-18', { completedSteps: [0, 1, 2], doneOn: '2030-02-20' }, early.version), code('VALIDATION_ERROR'), 'nunca fato futuro');
  await assert.rejects(record(id, '2030-02-25', { state: 'skipped' }), code('INVALID_STATE'), 'futuro não se pula');

  // Desfazer apaga só o registro e deixa rastro auditável (evento com o estado anterior).
  const resetOp = randomUUID();
  await store.execute(owner, { operationId: resetOp, command: { type: 'routineOccurrence.reset', scope: 'pessoal', routineId: id, originalDate: '2030-02-18', expectedVersion: early.version } as Command });
  assert.equal((await day('2030-02-18')).items[0].state, 'planned');
  const receipt = await store.getReceipt(owner, 'pessoal', resetOp);
  assert.equal(receipt?.receipt.entityId, id, 'o desfazer tem recibo próprio (e evento/auditoria com o estado anterior)');
});

test('compatibilidade: regra gravada antes da 049 (sem campos novos) segue válida', async (t) => {
  const { create, day, record } = await fixture(t);
  const id = await create({ title: '[Fictício] Antiga', minutes: 10 });
  assert.equal((await day('2030-02-15')).items[0].reserve, true);
  await record(id, '2030-02-15');
  assert.equal((await day('2030-02-15')).items[0].doneOn, '2030-02-15');
});
