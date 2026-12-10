// PRO-06: moldes com subtarefas, dependências e resultado opcional (dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProjectPreparationDraft } from '@imperador/contracts';
import { fixture } from './pro-fixture';

test('molde preserva subtarefa e dependência entre tarefas e não copia execução', async (t) => {
  const { run, store, owner } = await fixture(t, 'pro06');
  const id = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Lançamento' })).receipt.entityId;
  const a = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Redigir', projectId: id, dueDate: '2030-04-10', estimateMinutes: 60 })).receipt.entityId;
  await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Revisar', projectId: id, dueDate: '2030-04-12', parentTaskId: a });
  await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Publicar', projectId: id, dueDate: '2030-04-15', dependencyIds: [a] });
  await run({ type: 'followup.create', scope: 'pessoal', projectId: id, title: '[Fictício] Checar fornecedor', intervalDays: 7, nextCheckDate: '2030-04-11', externalDueDate: null });
  const version = (await store.getState(owner, 'pessoal')).projects.find((p) => p.id === id)!.version;
  const saved = await run({ type: 'projectTemplate.save', scope: 'pessoal', projectId: id, expectedVersion: version, name: '[Fictício] Molde', description: '' });
  const templateId = saved.receipt.entityId;
  const { draft } = (await store.queryProjectTemplates(owner, 'pessoal', {
    view: 'templateDraft', id: templateId, draft: { name: '[Fictício] Novo lançamento', startDate: '2031-01-05' },
  })) as { draft: ProjectPreparationDraft };
  assert.equal(draft.project.outcome, '');
  assert.equal(draft.tasks.length, 3);
  const by = (title: string) => draft.tasks.find((x) => x.title === title)!;
  assert.equal(by('[Fictício] Revisar').parentRef, by('[Fictício] Redigir').clientRef);
  assert.deepEqual(by('[Fictício] Publicar').dependencies, [{ clientRef: by('[Fictício] Redigir').clientRef }]);
  assert.equal(by('[Fictício] Redigir').dueDate, '2031-01-05');
  assert.equal(by('[Fictício] Redigir').estimateMinutes, 60);
  // A prévia da preparação aceita a estrutura (subtarefa e dependência) sem conflitos.
  const preview = await store.previewProjectPreparation(owner, 'pessoal', draft);
  assert.equal(draft.followups.length, 1);
  assert.equal(draft.followups[0].intervalDays, 7);
  assert.equal(draft.followups[0].nextCheckDate, '2031-01-06');
  assert.equal(preview.conflicts.length, 0, JSON.stringify(preview.conflicts));
  assert.ok(preview.counts.tasks >= 3); // a regra de acompanhamento gera a primeira checagem
});
