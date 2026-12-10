// CAL-06 + CEN-07 — planejador determinístico, aceite parcial e Desfazer protegido (dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlanProposal } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { acoFixture } from './aco-fixture';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;

async function setup(t: import('node:test').TestContext) {
  const f = await acoFixture(t, '2026-12-03T10:00:00Z', 'imperador-plan-'); // 11:00 em Madrid
  const task = async (over: Record<string, unknown>) =>
    (await f.run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Tarefa', ...over })).receipt.entityId;
  const propose = async (from = '2026-12-03', to = '2026-12-05', taskIds: string[] | null = null) =>
    (await f.store.queryPlanning(f.owner, 'pessoal', { kind: 'proposal', from, to, ...(taskIds ? { taskIds } : {}) })) as PlanProposal;
  const find = async (id: string) => (await f.state()).tasks.find((x) => x.id === id)!;
  return { ...f, task, propose, find };
}
const configure = (s: Awaited<ReturnType<typeof setup>>, id: string, version: number, estimate: number | null, extra: Record<string, unknown> = {}) =>
  s.run({ type: 'task.configure', scope: 'pessoal', taskId: id, expectedVersion: version, estimateMinutes: estimate, ...extra });

test('CAL-06: propõe na primeira janela livre, respeita compromisso fixo e hora atual, e explica cada escolha', async (t) => {
  const s = await setup(t);
  const a = await s.task({ title: '[Fictício] A', dueDate: '2026-12-04', estimateMinutes: 60 });
  const b = await s.task({ title: '[Fictício] B', dueDate: '2026-12-10', estimateMinutes: 90 });
  await s.run({ type: 'calendarEvent.create', scope: 'pessoal', title: '[Fictício] Consulta', description: '', location: '', allDay: false, startDate: '2026-12-03', endDate: '2026-12-03', startTime: '11:00', endTime: '12:00', nature: 'fixed', recurrence: 'none', recurrenceUntil: null, alertMinutes: null });
  const first = await s.propose();
  const again = await s.propose();
  assert.equal(first.fingerprint, again.fingerprint, 'determinístico');
  assert.equal(first.items.length, 2);
  const pa = first.items.find((i) => i.taskId === a)!;
  const pb = first.items.find((i) => i.taskId === b)!;
  assert.equal(pa.date, '2026-12-03');
  assert.equal(pa.time, '12:00', 'a consulta fixa ocupa 11:00–12:00; nada antes da hora atual');
  assert.equal(pb.time, '13:00');
  assert.match(pa.why, /Prazo em 2026-12-04/);
  assert.equal(first.unplaced.length, 0);
});

test('CAL-06: informa o que não cabe e por quê; não mexe no que o dono já planejou nem no que não tem estimativa', async (t) => {
  const s = await setup(t);
  const huge = await s.task({ title: '[Fictício] Enorme', dueDate: '2026-12-05', estimateMinutes: 800 });
  const noEstimate = await s.task({ title: '[Fictício] Sem estimativa' });
  const external = await s.task({ title: '[Fictício] Externa', estimateMinutes: 60, dueDate: '2026-12-03' });
  const ext = await s.find(external);
  await s.run({ type: 'task.details', scope: 'pessoal', taskId: external, expectedVersion: ext.version, dueKind: 'external', dueSource: 'Terceiro fictício', dueTime: '11:30', plannedDate: null, plannedTime: null, planningFlexible: false, restDayException: '' });
  const planned = await s.task({ title: '[Fictício] Já planejada', estimateMinutes: 30, plannedDate: '2026-12-04' });
  const p = await s.propose();
  const reasons = Object.fromEntries(p.unplaced.map((u) => [u.taskId, u.reason]));
  assert.equal(reasons[huge], 'NO_WINDOW');
  assert.equal(reasons[noEstimate], 'NO_ESTIMATE');
  assert.equal(reasons[external], 'BEYOND_DEADLINE', '60 min às 11:00 passa do limite 11:30 e o prazo é hoje');
  assert.ok(!p.items.some((i) => i.taskId === planned), 'o planejado pelo dono não é movido');
  assert.equal(p.unplaced.find((u) => u.taskId === huge)!.missingMinutes, 800);
});

test('CEN-07/CAL-06: aceitar só parte da proposta; plano velho é recusado; Desfazer protegido restaura', async (t) => {
  const s = await setup(t);
  const a = await s.task({ title: '[Fictício] A', estimateMinutes: 60 });
  const b = await s.task({ title: '[Fictício] B', estimateMinutes: 45 });
  const proposal = await s.propose();
  assert.equal(proposal.items.length, 2);
  const only = proposal.items.find((i) => i.taskId === a)!;
  const command = (fingerprint: string, items: typeof proposal.items) => ({
    type: 'dayPlan.schedule',
    scope: 'pessoal',
    from: proposal.from,
    to: proposal.to,
    taskIds: null,
    fingerprint,
    moves: items.map((i) => ({ taskId: i.taskId, expectedVersion: i.expectedVersion, plannedDate: i.date, plannedTime: i.time })),
  });
  await assert.rejects(s.run(command('0'.repeat(64), [only])), code('VERSION_CONFLICT'));
  await assert.rejects(s.run(command(proposal.fingerprint, [{ ...only, time: '23:00' }])), code('VALIDATION_ERROR'));
  const receipt = await s.run(command(proposal.fingerprint, [only]));
  assert.equal((await s.find(a)).plannedDate, only.date);
  assert.equal((await s.find(a)).plannedTime, only.time);
  assert.equal((await s.find(b)).plannedDate, null, 'a parte não aceita ficou como estava');
  // Desfazer: o lote guarda antes/depois e é recusado se algo mudou depois.
  const batchId = receipt.receipt.entityId;
  const batch = await s.store.getDayPlanBatch(s.owner, 'pessoal', batchId);
  assert.equal(batch.items.length, 1);
  await s.run({ type: 'dayPlan.undo', scope: 'pessoal', id: batchId, expectedVersion: batch.version });
  assert.equal((await s.find(a)).plannedDate, null);
});

test('CAL-06: nunca propõe em dia de descanso nem sem política confirmada', async (t) => {
  const s = await setup(t);
  await s.task({ title: '[Fictício] Única', estimateMinutes: 60 });
  const policy = (await s.store.getSchedulingPolicy(s.owner)).policy!;
  await s.run({ type: 'schedulingPolicy.save', scope: 'pessoal', expectedVersion: 1, policy: { ...policy, restDays: [4] } }); // 2026-12-03 é quinta (4)
  const p = await s.propose('2026-12-03', '2026-12-04');
  assert.equal(p.items[0].date, '2026-12-04', 'quinta é descanso');
});

test('CEN-07: aceite parcial aplica os itens ainda válidos e recusa só o que mudou (schedule e replan)', async (t) => {
  const s = await setup(t);
  const a = await s.task({ title: '[Fictício] A', estimateMinutes: 60 });
  const b = await s.task({ title: '[Fictício] B', estimateMinutes: 45 });
  const proposal = await s.propose();
  const moves = proposal.items.map((i) => ({ taskId: i.taskId, expectedVersion: i.expectedVersion, plannedDate: i.date, plannedTime: i.time }));
  const base = { type: 'dayPlan.schedule', scope: 'pessoal', from: proposal.from, to: proposal.to, taskIds: null, fingerprint: proposal.fingerprint, moves };
  // A tarefa B muda depois da proposta (outra versão): sem partial o lote inteiro é recusado.
  const bTask = await s.find(b);
  await s.run({ type: 'task.update', scope: 'pessoal', taskId: b, expectedVersion: bTask.version, title: '[Fictício] B renomeada' });
  await assert.rejects(s.run(base), code('VERSION_CONFLICT'));
  assert.equal((await s.find(a)).plannedDate, null, 'tudo ou nada por padrão');
  // Com partial, A (independente) é aplicada; B é recusada sozinha.
  const result = await s.run({ ...base, partial: true });
  assert.equal((await s.find(a)).plannedDate, proposal.items.find((i) => i.taskId === a)!.date);
  assert.equal((await s.find(b)).plannedDate, null);
  const batch = await s.store.getDayPlanBatch(s.owner, 'pessoal', result.receipt.entityId);
  assert.deepEqual(batch.items.map((i) => i.taskId), [a]);
  // Nada válido: continua recusando, sem lote vazio.
  await assert.rejects(s.run({ ...base, partial: true }), code('VERSION_CONFLICT'));
  // Replanejamento: uma tarefa muda depois da prévia; a outra, independente, é aplicada.
  const c = await s.task({ title: '[Fictício] C', estimateMinutes: 30 });
  const d = await s.task({ title: '[Fictício] D', estimateMinutes: 30 });
  const preview = await s.store.previewReplan(s.owner, 'pessoal', { day: '2026-12-04', taskIds: [c, d] });
  assert.equal(preview.moves.length, 2);
  const replan = { type: 'dayPlan.replan', scope: 'pessoal', day: preview.day, fingerprint: preview.fingerprint, moves: preview.moves.map((m) => ({ taskId: m.taskId, expectedVersion: m.expectedVersion, plannedDate: m.after.plannedDate, plannedTime: m.after.plannedTime })) };
  const cTask = await s.find(c);
  await s.run({ type: 'task.update', scope: 'pessoal', taskId: c, expectedVersion: cTask.version, title: '[Fictício] C renomeada' });
  await assert.rejects(s.run(replan), code('VERSION_CONFLICT'));
  await s.run({ ...replan, partial: true });
  assert.equal((await s.find(d)).plannedDate, '2026-12-04');
  assert.equal((await s.find(c)).plannedDate, null, 'a que mudou ficou de fora');
});
