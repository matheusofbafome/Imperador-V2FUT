// CEN-01..04 — capacidade pela hora atual, saldo da reserva de trabalho e tempo do outro âmbito (dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import type { SchedulingPolicy, Task } from '@imperador/contracts';
import { capacityForDay, dayOccupations, dayOverview } from '@imperador/domain';

const DAY = '2030-02-05';
const policy: SchedulingPolicy = {
  timezone: 'Europe/Madrid',
  restDays: [],
  planningStart: '08:00',
  planningEnd: '22:00',
  workWindowStart: '12:00',
  workWindowEnd: '20:00',
  workMinutes: 120,
  breakMinutes: 0,
  restDayExceptions: [],
};
// Europe/Madrid em fevereiro = UTC+1.
const at = (hhmm: string) => new Date(`${DAY}T${String(Number(hhmm.slice(0, 2)) - 1).padStart(2, '0')}:${hhmm.slice(3)}:00Z`);
let seq = 0;
const task = (over: Partial<Task> = {}): Task => ({
  id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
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
});
const overview = (now: string, extra: Partial<Parameters<typeof dayOverview>[0]> = {}) =>
  dayOverview({ day: DAY, now: at(now), scope: 'pessoal', policy, tasks: [], blocks: [], programs: [], ...extra });

test('CEN-02: às 21h só resta a janela que ainda está à frente; manhã e tarde não contam como livres', () => {
  const morning = overview('08:00').capacity;
  const night = overview('21:00').capacity;
  assert.equal(morning.freeMinutes, 840);
  assert.equal(night.freeMinutes, 60, 'só 21:00–22:00');
  assert.equal(night.windowMinutes, 60);
  assert.equal(night.nowMinutes, 21 * 60);
  // A reserva de trabalho (120 min) não cabe em 60 min restantes: sobrecarga explícita, não "840 livres".
  assert.equal(night.workReserveBalance, 120);
  assert.equal(night.state, 'overloaded');
  assert.equal(night.overloadMinutes, 60);
  assert.equal(overview('22:30').capacity.state, 'closed');
  assert.deepEqual(overview('22:30').capacity.reasons, ['DAY_CLOSED']);
});

test('CEN-02: compromisso que já passou não conta como ocupação futura; item passado vira candidato a replanejar', () => {
  const past = task({ plannedDate: DAY, plannedTime: '09:00', estimateMinutes: 60 });
  const o = overview('15:00', { tasks: [past] });
  assert.equal(o.capacity.occupiedMinutes, 0, '09:00–10:00 ficou para trás');
  assert.ok(o.attention.some((a) => a.kind === 'past_time' && a.taskId === past.id));
  const future = overview('08:00', { tasks: [past] });
  assert.equal(future.capacity.occupiedMinutes, 60);
  assert.ok(!future.attention.some((a) => a.kind === 'past_time'));
});

test('CEN-01: união de intervalos, sem contar sobreposição duas vezes; bruto, reservado e não alocado separados', () => {
  const a = task({ plannedDate: DAY, plannedTime: '10:00', estimateMinutes: 90 });
  const b = task({ plannedDate: DAY, plannedTime: '10:30', estimateMinutes: 90 });
  const loose = task({ plannedDate: DAY, estimateMinutes: 30 });
  const unknown = task({ plannedDate: DAY });
  const c = overview('08:00', { tasks: [a, b, loose, unknown] }).capacity;
  assert.equal(c.occupiedMinutes, 120, '10:00–12:00 pela união');
  assert.equal(c.unscheduledMinutes, 30);
  assert.equal(c.freeMinutes, 840 - 120, 'horas livres brutas');
  assert.equal(c.reservedMinutes, 120 + 30 + 120, 'horários + sem horário + reserva de trabalho');
  assert.equal(c.unallocatedMinutes, 840 - 120 - 30 - 120);
  assert.equal(c.unknownDurations, 1);
  assert.equal(c.estimateCertain, false, 'carga sem estimativa: não é certeza');
  assert.ok(c.reasons.includes('UNKNOWN_DURATION'));
});

test('CEN-01/03: compromisso profissional abate o saldo da reserva (sem descontar duas vezes) e só o tempo atravessa', () => {
  const foreign = [{ date: DAY, time: '13:00', minutes: 90, class: 'fixed' as const }];
  const withForeign = overview('08:00', { foreign }).capacity;
  const without = overview('08:00').capacity;
  assert.equal(withForeign.foreignBusyMinutes, 90);
  assert.equal(withForeign.workReserveBalance, 30, '120 de reserva − 90 já cumpridos');
  // Naive seria 840 − 90 − 120 = 630; o certo é 840 − 90 − 30.
  assert.equal(withForeign.unallocatedMinutes, 840 - 90 - 30);
  assert.equal(without.unallocatedMinutes, 840 - 120);
  // Compromisso maior que a reserva zera o saldo, e o excedente continua ocupando o tempo.
  const big = overview('08:00', { foreign: [{ date: DAY, time: '12:00', minutes: 240, class: 'fixed' }] }).capacity;
  assert.equal(big.workReserveBalance, 0);
  assert.equal(big.unallocatedMinutes, 840 - 240);
  // No Profissional não há reserva, mas o tempo pessoal marcado disputa a mesma hora.
  const pro = dayOverview({ day: DAY, now: at('08:00'), scope: 'profissional', policy, tasks: [], blocks: [], programs: [], foreign: [{ date: DAY, time: '09:00', minutes: 60, class: 'fixed' }] });
  assert.equal(pro.capacity.workMinutes, 0);
  assert.equal(pro.capacity.foreignBusyMinutes, 60);
  assert.equal(pro.capacity.unallocatedMinutes, 840 - 60);
  // O resultado não carrega título nem identificador do outro âmbito.
  assert.ok(!JSON.stringify(withForeign).includes('Reunião'));
});

test('CEN-01: reserva opcional e informação sem impacto temporal não ocupam capacidade', () => {
  const o = dayOccupations({ day: DAY, scope: 'pessoal', today: DAY, policy, tasks: [], blocks: [], programs: [], events: [
    { date: DAY, time: '10:00', minutes: 60, class: 'optional' },
    { date: DAY, time: null, minutes: null, class: 'informational' },
    { date: DAY, time: '11:00', minutes: 60, class: 'fixed' },
  ] });
  assert.equal(o.timed.length, 1);
  assert.equal(o.unknownDurations, 0);
  assert.equal(capacityForDay({ day: DAY, scope: 'pessoal', policy, occupations: o }).occupiedMinutes, 60);
});

test('CEN-04: acompanhamento vencido é ação própria; bloqueada e em espera não entram; lista resumida informa o total', () => {
  const check = task({ followupId: '00000000-0000-4000-8000-0000000000aa', dueDate: DAY, title: 'Verificar: retorno' });
  const waiting = task({ status: 'waiting', waitingReason: 'Aguardando resposta' });
  const dependency = task({ status: 'open' });
  const blocked = task({ dependencyIds: [dependency.id] });
  const many = Array.from({ length: 5 }, (_, i) => task({ title: `Tarefa ${i}`, dueDate: '2030-04-01' }));
  const o = overview('09:00', { tasks: [waiting, blocked, check, dependency, ...many] });
  assert.equal(o.priorities[0].reason, 'followup_check');
  assert.ok(!o.priorities.some((p) => p.taskId === waiting.id || p.taskId === blocked.id));
  assert.equal(o.priorities.length, 3);
  assert.equal(o.pendingTotal, 1 + 1 + 5, 'check + dependência + 5 tarefas; a lista curta não esconde o resto');
});

test('CEN-04: tarefa que não cabe no tempo restante perde para a que cabe (mesma prioridade)', () => {
  const big = task({ title: 'Grande', estimateMinutes: 300, dueDate: '2030-04-01' });
  const small = task({ title: 'Pequena', estimateMinutes: 20, dueDate: '2030-04-01' });
  const o = overview('21:00', { tasks: [big, small] });
  assert.equal(o.priorities[0].taskId, small.id);
  assert.equal(o.priorities[0].fits, true);
  assert.equal(o.priorities.find((p) => p.taskId === big.id)!.fits, false);
});
