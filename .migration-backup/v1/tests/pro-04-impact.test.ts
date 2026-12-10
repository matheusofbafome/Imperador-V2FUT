// PRO-04: prévia do impacto de exclusão estrutural (dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from './pro-fixture';

test('revisão do projeto lista o impacto da exclusão e marca progresso', async (t) => {
  const { run, store, owner } = await fixture(t, 'pro04');
  const id = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Reforma' })).receipt.entityId;
  await run({ type: 'milestone.create', scope: 'pessoal', projectId: id, title: '[Fictício] Marco', criteria: 'Feito', dueDate: null });
  const task = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Pintar', projectId: id })).receipt.entityId;
  let review = await store.getProjectReview(owner, 'pessoal', id);
  assert.equal(review.impact?.tasks, 1);
  assert.equal(review.impact?.milestones, 1);
  assert.equal(review.impact?.hasProgress, false);
  const version = (await store.getState(owner, 'pessoal')).tasks.find((x) => x.id === task)!.version;
  await run({ type: 'task.progress', scope: 'pessoal', taskId: task, expectedVersion: version, kind: 'progress', note: 'Primeira demão' });
  review = await store.getProjectReview(owner, 'pessoal', id);
  assert.equal(review.impact?.hasProgress, true);
  assert.ok((review.impact?.history ?? 0) >= 1);
});
