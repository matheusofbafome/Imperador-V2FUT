// PRO-05: dependência obrigatória x recomendada (dados fictícios, banco temporário).
import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from './pro-fixture';

test('força da dependência: recomendada gravada, dispensar exclui só a relação, padrão obrigatório', async (t) => {
  const { run, state } = await fixture(t, 'pro05');
  const a = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Base' })).receipt.entityId;
  const b = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Obra' })).receipt.entityId;
  const version = async (id: string) => (await state()).projects.find((p) => p.id === id)!.version;
  const rel = (await run({ type: 'project.relation.create', scope: 'pessoal', projectId: b, expectedVersion: await version(b), toProjectId: a, relationType: 'depends_on', strength: 'recommended' })).receipt.entityId;
  assert.equal((await state()).relations.find((r) => r.id === rel)!.strength, 'recommended');
  // dispensar = excluir a relação, sem apagar os projetos
  const current = (await state()).relations.find((r) => r.id === rel)!;
  await run({ type: 'project.relation.delete', scope: 'pessoal', relationId: rel, expectedVersion: current.version });
  assert.equal((await state()).relations.length, 0);
  await assert.rejects(run({ type: 'project.relation.create', scope: 'pessoal', projectId: b, expectedVersion: await version(b), toProjectId: a, relationType: 'depends_on', strength: 'forte' }));
  const again = (await run({ type: 'project.relation.create', scope: 'pessoal', projectId: b, expectedVersion: await version(b), toProjectId: a, relationType: 'depends_on' })).receipt.entityId;
  assert.equal((await state()).relations.find((r) => r.id === again)!.strength, 'required');
});

test('regra de bloqueio: obrigatória impede agir na tarefa; recomendada e dispensada não', async (t) => {
  const { run, state } = await fixture(t, 'pro05b');
  const a = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Base' })).receipt.entityId;
  const b = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Obra' })).receipt.entityId;
  const task = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Passo', projectId: b })).receipt.entityId;
  const projectVersion = async (id: string) => (await state()).projects.find((p) => p.id === id)!.version;
  const taskVersion = async () => (await state()).tasks.find((x) => x.id === task)!.version;
  const create = async (strength?: 'recommended') =>
    run({ type: 'project.relation.create', scope: 'pessoal', projectId: b, expectedVersion: await projectVersion(b), toProjectId: a, relationType: 'depends_on', ...(strength ? { strength } : {}) });
  const complete = async () =>
    run({ type: 'task.progress', scope: 'pessoal', taskId: task, expectedVersion: await taskVersion(), kind: 'progress', note: 'Avanço fictício' });
  const required = (await create()).receipt.entityId;
  await assert.rejects(complete(), /pré-requisito/);
  const version = (await state()).relations.find((r) => r.id === required)!.version;
  await run({ type: 'project.relation.delete', scope: 'pessoal', relationId: required, expectedVersion: version });
  await create('recommended');
  await complete();
});
