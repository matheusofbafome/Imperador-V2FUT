// EST-12: planejador adaptativo determinístico (dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import { planStudy, type PlannerDay, type PlannerItem } from '../packages/domain/src/study-planner';

const day = (date: string, capacity: number, committed = 0, restDay = false): PlannerDay => ({ date, restDay, capacityMinutes: capacity, committedMinutes: committed });
const item = (id: string, order: number, estimate: number | null, patch: Partial<PlannerItem> = {}): PlannerItem => ({
  activityId: id, curriculumId: 'c', subjectId: 's1', title: id, order, estimateMinutes: estimate, pendingDependencies: [], ...patch,
});

test('cabe no tempo livre, divide a atividade longa e respeita o que já está comprometido', () => {
  const plan = planStudy({
    days: [day('2030-02-04', 60, 20), day('2030-02-05', 60)],
    items: [item('a', 1, 30), item('b', 2, 90)],
    exams: [], examAvailability: () => 0,
  });
  assert.equal(plan.days[0].freeMinutes, 40);
  assert.deepEqual(plan.days[0].suggestions.map((s) => [s.activityId, s.minutes, s.partial]), [['a', 30, false]]);
  // b só entra onde cabe pelo menos 15 min: 10 min restantes no dia 1 são pulados.
  assert.deepEqual(plan.days[1].suggestions.map((s) => [s.activityId, s.minutes]), [['b', 60]]);
  assert.equal(plan.unplaced[0].reason, 'no_capacity');
  assert.equal(plan.unplaced[0].minutes, 30);
  assert.equal(plan.shortageMinutes, 30, 'a insuficiência é declarada, não escondida');
});
test('sem estimativa não inventa duração; dia de descanso não recebe sugestão; sem capacidade não planeja', () => {
  const plan = planStudy({ days: [day('2030-02-04', 60, 0, true), day('2030-02-05', 0)], items: [item('x', 1, null), item('y', 2, 30)], exams: [], examAvailability: () => 0 });
  assert.equal(plan.unplaced.find((u) => u.activityId === 'x')?.reason, 'no_estimate');
  assert.equal(plan.days[0].suggestions.length, 0);
  assert.equal(plan.unplaced.find((u) => u.activityId === 'y')?.reason, 'no_capacity');
});
test('dependências: a dependente vem depois; dependência fora do plano bloqueia; fora de ordem é permitido sem dependência', () => {
  const plan = planStudy({
    days: [day('2030-02-04', 120)],
    items: [item('b', 1, 30, { pendingDependencies: ['a'] }), item('a', 2, 30), item('c', 3, 30, { pendingDependencies: ['fora'] })],
    exams: [], examAvailability: () => 0,
  });
  assert.deepEqual(plan.days[0].suggestions.map((s) => s.activityId), ['a', 'b']);
  assert.equal(plan.unplaced.find((u) => u.activityId === 'c')?.reason, 'blocked_dependency');
});
test('prova próxima prioriza a matéria e informa insuficiência sem prometer preparação', () => {
  const plan = planStudy({
    days: [day('2030-02-04', 30)],
    items: [item('longe', 1, 30, { subjectId: 's2' }), item('perto', 2, 30, { subjectId: 's1' })],
    exams: [{ evaluationId: 'e', subjectId: 's1', title: 'Prova', date: '2030-02-06' }],
    examAvailability: () => 20,
  });
  assert.equal(plan.days[0].suggestions[0].activityId, 'perto');
  assert.equal(plan.exams[0].enough, false);
  assert.equal(plan.exams[0].shortageMinutes, 10);
});

test('EST-11: categoria do bloco é opcional e só aceita fixo ou flexível', async () => {
  const { parseStudyReplanRequest } = await import('../packages/domain/src/studies');
  const id = '00000000-0000-4000-8000-000000000001';
  const base = { activityIds: [id], date: '2030-02-04', time: null, minutes: 30 };
  const parse = (move: object) => parseStudyReplanRequest({ curriculumId: id, expectedVersion: 1, moves: [move] });
  assert.equal(parse(base).moves[0].category, undefined);
  assert.equal(parse({ ...base, category: 'fixed' }).moves[0].category, 'fixed');
  assert.throws(() => parse({ ...base, category: 'livre' }), /Categoria/);
});
