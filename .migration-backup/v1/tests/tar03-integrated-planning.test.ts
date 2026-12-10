// TAR-03: planejamento integrado (dados fictícios, banco temporário).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Command, Scope } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';
import { draftDirty, integratedDraft, integratedSteps, mergeIntegrated } from '../apps/web/src/task-planning-model';

const scope: Scope = 'pessoal';
async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-tar03-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2030-03-04T12:00:00Z') });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-tar03-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: unknown) => store.execute(owner, { operationId: randomUUID(), command: command as Command });
  const state = () => store.getState(owner, scope);
  const get = async (id: string) => (await state()).tasks.find((item) => item.id === id)!;
  return { run, state, get };
}

test('Entrada processada numa só tela: todos os passos encadeiam por version+índice', async (t) => {
  const { run, state, get } = await fixture(t);
  const project = (await run({ type: 'project.create', scope, name: '[F] Projeto', outcome: 'Resultado fictício' })).receipt.entityId;
  const stage = (await run({ type: 'stage.create', scope, projectId: project, name: '[F] Etapa 1' })).receipt.entityId;
  const dep = (await run({ type: 'task.create', scope, projectId: null, title: '[F] Dependência' })).receipt.entityId;
  const id = (await run({ type: 'task.create', scope, projectId: null, title: '[F] Entrada', inbox: true })).receipt.entityId;
  const task = await get(id);
  assert.equal(task.status, 'inbox');
  const draft = {
    ...integratedDraft(task),
    title: '[F] Entrada processada',
    projectId: project,
    stageId: stage,
    priority: 'high' as const,
    due: '20/03/2030',
    estimate: '60',
    dependencies: [dep],
    plannedDate: '10/03/2030',
    plannedTime: '09:30',
    dueTime: '18:00',
  };
  assert.equal(draft.status, 'open', 'Entrada propõe A fazer');
  const siblings = (await state()).tasks.filter((item) => item.projectId === project && item.id !== id).length;
  const steps = integratedSteps(task, draft, scope, siblings);
  assert.deepEqual(steps.map((step) => step.label), ['Título', 'Projeto', 'Etapa', 'Planejamento', 'Dia e horário', 'Situação']);
  for (const [index, step] of steps.entries()) {
    assert.equal((await get(id)).version, task.version + index, `versão prevista antes de ${step.label}`);
    await run(step.build(task.version + index));
  }
  const done = await get(id);
  assert.equal(done.title, '[F] Entrada processada');
  assert.equal(done.projectId, project);
  assert.equal(done.stageId, stage);
  assert.equal(done.priority, 'high');
  assert.equal(done.dueDate, '2030-03-20');
  assert.equal(done.estimateMinutes, 60);
  assert.deepEqual(done.dependencyIds, [dep]);
  assert.equal(done.plannedDate, '2030-03-10');
  assert.equal(done.plannedTime, '09:30');
  assert.equal(done.dueTime, '18:00');
  assert.equal(done.status, 'open');
  assert.equal(integratedSteps(done, integratedDraft(done), scope, 0).length, 0, 'sem mudança, sem passos');
});

test('aguardando exige motivo; mover de projeto limpa etapa; limpar dia remove horário', async (t) => {
  const { run, get } = await fixture(t);
  const project = (await run({ type: 'project.create', scope, name: '[F] P', outcome: 'Resultado fictício' })).receipt.entityId;
  const stage = (await run({ type: 'stage.create', scope, projectId: project, name: '[F] E' })).receipt.entityId;
  const id = (await run({ type: 'task.create', scope, projectId: project, title: '[F] T', estimateMinutes: 30 })).receipt.entityId;
  let task = await get(id);
  assert.throws(() => integratedSteps(task, { ...integratedDraft(task), status: 'waiting' }, scope, 0), /aguarda/);
  assert.throws(() => integratedSteps(task, { ...integratedDraft(task), estimate: '1x' }, scope, 0), /minutos inteiros/);
  assert.throws(() => integratedSteps(task, { ...integratedDraft(task), title: '  ' }, scope, 0), /título/i);
  let steps = integratedSteps(task, { ...integratedDraft(task), stageId: stage, plannedDate: '05/03/2030', plannedTime: '08:00' }, scope, 0);
  for (const [index, step] of steps.entries()) await run(step.build(task.version + index));
  task = await get(id);
  assert.equal(task.stageId, stage);
  steps = integratedSteps(task, { ...integratedDraft(task), status: 'waiting', waitingReason: 'Retorno fictício', plannedDate: '', plannedTime: '08:00' }, scope, 0);
  assert.deepEqual(steps.map((step) => step.label), ['Dia e horário', 'Situação']);
  for (const [index, step] of steps.entries()) await run(step.build(task.version + index));
  task = await get(id);
  assert.equal(task.plannedDate, null);
  assert.equal(task.plannedTime, null);
  assert.equal(task.status, 'waiting');
  assert.equal(task.waitingReason, 'Retorno fictício');
  steps = integratedSteps(task, { ...integratedDraft(task), projectId: null, stageId: null }, scope, 0);
  assert.deepEqual(steps.map((step) => step.label), ['Projeto']);
  await run(steps[0].build(task.version));
  assert.equal((await get(id)).stageId, null);
});

test('mescla campo a campo: preserva edição própria, atualiza o resto, aponta conflito', async (t) => {
  const { run, get } = await fixture(t);
  const id = (await run({ type: 'task.create', scope, projectId: null, title: '[F] Mescla', priority: 'low' })).receipt.entityId;
  const task = await get(id);
  const base = integratedDraft(task);
  const draft = { ...base, title: 'Meu título', priority: 'urgent' as const };
  assert.equal(draftDirty(base, draft), true);
  assert.equal(draftDirty(base, base), false);
  const outside = { ...base, title: 'Título de fora', estimate: '15' };
  const merged = mergeIntegrated(base, draft, outside);
  assert.deepEqual(merged.conflicts, ['title']);
  assert.equal(merged.draft.title, 'Meu título');
  assert.equal(merged.draft.priority, 'urgent');
  assert.equal(merged.draft.estimate, '15');
  assert.deepEqual(merged.base, outside);
});
