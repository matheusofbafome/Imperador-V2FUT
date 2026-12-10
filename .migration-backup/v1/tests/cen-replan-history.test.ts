// CEN-07 — histórico recuperável de replanejamentos (aplicados e desfeitos), com isolamento de âmbito.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { DayPlanBatch } from '@imperador/contracts';
import { acoFixture } from './aco-fixture';

async function setup(t: import('node:test').TestContext) {
  const f = await acoFixture(t, '2026-12-03T10:00:00Z', 'imperador-replan-hist-');
  const task = (over: Record<string, unknown> = {}) =>
    f.run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Tarefa', ...over });
  const replans = (scope: 'pessoal' | 'profissional' = 'pessoal') =>
    f.store.queryPlanning(f.owner, scope, { kind: 'replans' }) as Promise<DayPlanBatch[]>;
  const apply = async (taskId: string, day: string) => {
    const preview = await f.store.previewReplan(f.owner, 'pessoal', { day, taskIds: [taskId] });
    assert.equal(preview.moves.length, 1, 'a tarefa sem dia entra na prévia');
    const result = await f.run({
      type: 'dayPlan.replan',
      scope: 'pessoal',
      day: preview.day,
      fingerprint: preview.fingerprint,
      moves: preview.moves.map((m) => ({
        taskId: m.taskId,
        expectedVersion: m.expectedVersion,
        plannedDate: m.after.plannedDate,
        plannedTime: m.after.plannedTime,
      })),
    });
    return result.receipt.entityId;
  };
  return { ...f, task, replans, apply };
}

test('CEN-07: histórico começa vazio e registra cada replanejamento aplicado, do mais recente para o mais antigo', async (t) => {
  const s = await setup(t);
  assert.deepEqual(await s.replans(), [], 'sem replanejamentos no início');
  const a = (await s.task({ title: '[Fictício] A', dueDate: '2026-12-20', estimateMinutes: 60 })).receipt.entityId;
  const first = await s.apply(a, '2026-12-04');
  const b = (await s.task({ title: '[Fictício] B', dueDate: '2026-12-20', estimateMinutes: 30 })).receipt.entityId;
  const second = await s.apply(b, '2026-12-05');
  const list = await s.replans();
  assert.equal(list.length, 2);
  assert.equal(list[0].id, second, 'o mais recente vem primeiro');
  assert.equal(list[0].day, '2026-12-05');
  assert.equal(list[0].status, 'applied');
  assert.equal(list[0].items.length, 1);
  assert.equal(list[0].items[0].taskId, b);
  assert.equal(list[1].id, first);
  assert.equal(list[1].items[0].taskId, a);
  // Itens preservam antes/depois e versões para o Desfazer protegido.
  assert.ok('before' in list[0].items[0] && 'after' in list[0].items[0]);
  assert.equal(list[0].items[0].after.version, list[0].items[0].before.version + 1);
});

test('CEN-07: desfazer preserva o registro com estado desfeito; o histórico não apaga nada', async (t) => {
  const s = await setup(t);
  const id = (await s.task({ title: '[Fictício] Única', dueDate: '2026-12-20', estimateMinutes: 45 })).receipt.entityId;
  const batchId = await s.apply(id, '2026-12-06');
  const batch = await s.store.getDayPlanBatch(s.owner, 'pessoal', batchId);
  await s.run({ type: 'dayPlan.undo', scope: 'pessoal', id: batchId, expectedVersion: batch.version });
  const list = await s.replans();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, batchId);
  assert.equal(list[0].status, 'undone');
  assert.ok(list[0].undoneAt, 'registra quando foi desfeito');
  assert.equal(list[0].items[0].taskId, id);
  // A tarefa voltou ao estado anterior.
  assert.equal((await s.state()).tasks.find((x) => x.id === id)!.plannedDate, null);
});

test('CEN-07: o histórico é por âmbito; profissional não enxerga os replanejamentos pessoais', async (t) => {
  const s = await setup(t);
  const id = (await s.task({ title: '[Fictício] Pessoal', dueDate: '2026-12-20', estimateMinutes: 45 })).receipt.entityId;
  await s.apply(id, '2026-12-06');
  assert.equal((await s.replans('pessoal')).length, 1);
  assert.deepEqual(await s.replans('profissional'), [], 'isolamento entre âmbitos');
});
