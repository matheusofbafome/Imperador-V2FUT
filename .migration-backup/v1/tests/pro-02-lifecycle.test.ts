// PRO-02: estados com efeito operacional na recomendação diária (dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from './pro-fixture';

test('projeto pausado ou só planejado não compete com o ativo na próxima ação', async (t) => {
  const { run, state, store, owner } = await fixture(t, 'pro02');
  const mk = async (name: string, lifecycle: 'active' | 'planned' | 'paused' | 'abandoned') => {
    const id = (await run({ type: 'project.create', scope: 'pessoal', name, outcome: 'x', details: { criteria: '', description: '', lifecycle: lifecycle === 'paused' || lifecycle === 'abandoned' ? 'planned' : lifecycle, targetPrecision: 'none', targetValue: null } })).receipt.entityId;
    if (lifecycle === 'paused' || lifecycle === 'abandoned') {
      const p = (await state()).projects.find((x) => x.id === id)!;
      await run({ type: 'project.configure', scope: 'pessoal', projectId: id, expectedVersion: p.version, criteria: '', description: '', lifecycle, targetPrecision: 'none', targetValue: null });
    }
    return id;
  };
  const active = await mk('[Fictício] Ativo', 'active');
  const planned = await mk('[Fictício] Planejado', 'planned');
  const paused = await mk('[Fictício] Pausado', 'paused');
  const abandoned = await mk('[Fictício] Abandonado', 'abandoned');
  const task = async (title: string, projectId: string, extra: object = {}) =>
    (await run({ type: 'task.create', scope: 'pessoal', title, projectId, ...extra })).receipt.entityId;
  await task('[Fictício] Do pausado', paused, { priority: 'high' });
  await task('[Fictício] Do abandonado', abandoned, { priority: 'high' });
  await task('[Fictício] Do planejado', planned, { priority: 'high' });
  const own = await task('[Fictício] Do ativo', active, { priority: 'low' });
  const day = await store.getDayOverview(owner, 'pessoal');
  assert.deepEqual(day.priorities.map((p) => p.taskId), [own]);
  assert.equal(day.nextAction?.taskId, own);
});
