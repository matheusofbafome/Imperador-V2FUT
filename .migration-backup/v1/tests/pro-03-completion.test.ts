// PRO-03: conclusão simples e decisão em lote (dados fictícios, banco temporário).
import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture } from './pro-fixture';

test('conclusão simples sem critério nem evidência, pendências tratadas em lote com uma justificativa', async (t) => {
  const { run, state } = await fixture(t, 'pro03');
  const id = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Mudança de casa' })).receipt.entityId;
  for (const n of [1, 2, 3])
    await run({ type: 'task.create', scope: 'pessoal', title: `[Fictício] Caixa ${n}`, projectId: id });
  const project = async () => (await state()).projects.find((p) => p.id === id)!;
  const revision = async () => (await state()).revision;
  const base = async () => ({ type: 'project.complete', scope: 'pessoal', projectId: id, expectedVersion: (await project()).version, reviewRevision: await revision() });
  // formal continua exigindo critério e evidência
  await assert.rejects(run({ ...(await base()), criteriaChecked: false, evidence: '', acknowledgePending: true }));
  // lote 'keep' exige uma única justificativa
  await assert.rejects(run({ ...(await base()), simple: true, criteriaChecked: false, evidence: '', acknowledgePending: false, bulkDecision: { action: 'keep', note: '' } }));
  await run({ ...(await base()), simple: true, criteriaChecked: false, evidence: 'Tudo certo.', acknowledgePending: false, bulkDecision: { action: 'complete', note: 'Concluída junto.' } });
  const after = await state();
  assert.equal((await project()).lifecycle, 'completed');
  assert.equal(after.completions.at(-1)!.mode, 'simple');
  assert.ok(after.tasks.filter((x) => x.projectId === id).every((x) => x.status === 'completed'));
});

test('conclusão simples com pendências sem decisão exige reconhecimento', async (t) => {
  const { run, state } = await fixture(t, 'pro03b');
  const id = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Horta' })).receipt.entityId;
  await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Regar', projectId: id });
  const s = await state();
  const cmd = { type: 'project.complete', scope: 'pessoal', projectId: id, expectedVersion: s.projects.find((p) => p.id === id)!.version, reviewRevision: s.revision, simple: true, criteriaChecked: false, evidence: '' };
  await assert.rejects(run({ ...cmd, acknowledgePending: false }));
  await run({ ...cmd, acknowledgePending: true });
  assert.equal((await state()).projects.find((p) => p.id === id)!.lifecycle, 'completed');
});

test('PRO-04: arquivar com tarefas pendentes avulsas ou arquivadas', async (t) => {
  const { run, state } = await fixture(t, 'pro04b');
  const make = async (name: string) => {
    const id = (await run({ type: 'project.create', scope: 'pessoal', name })).receipt.entityId;
    const task = (await run({ type: 'task.create', scope: 'pessoal', title: `${name} tarefa`, projectId: id })).receipt.entityId;
    return { id, task };
  };
  const archive = async (id: string, taskHandling: string) => {
    const s = await state();
    return run({ type: 'project.archive', scope: 'pessoal', projectId: id, expectedVersion: s.projects.find((p) => p.id === id)!.version, reviewRevision: s.revision, taskHandling });
  };
  const a = await make('[Fictício] Alfa');
  await archive(a.id, 'detach');
  let s = await state();
  assert.ok(s.projects.find((p) => p.id === a.id)!.archivedAt);
  assert.equal(s.tasks.find((x) => x.id === a.task)!.projectId, null);
  const b = await make('[Fictício] Beta');
  await archive(b.id, 'archive');
  s = await state();
  assert.ok(s.tasks.find((x) => x.id === b.task)!.archivedAt);
  const c = await make('[Fictício] Gama');
  await archive(c.id, 'keep');
  s = await state();
  assert.equal(s.tasks.find((x) => x.id === c.task)!.projectId, c.id);
  await assert.rejects(archive((await make('[Fictício] Delta')).id, 'apagar'));
});
