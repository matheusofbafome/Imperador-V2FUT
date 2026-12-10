// TAR-04: gestos do Kanban viram comandos de domínio existentes (dados fictícios, banco temporário).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Command, Scope, Task } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';
import {
  addCivilDays,
  adjacentStatus,
  nextPriority,
  priorityPlan,
  reorderPlan,
  reschedulePlan,
  statusDropPlan,
  stepPlan,
  titlePlan,
  type DropPlan,
} from '../apps/web/src/kanban-moves';

const scope: Scope = 'pessoal';
async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-tar04-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2030-03-04T12:00:00Z') });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-tar04-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: unknown) => store.execute(owner, { operationId: randomUUID(), command: command as Command });
  const tasks = async () => (await store.getState(owner, scope)).tasks;
  const get = async (id: string) => (await tasks()).find((item) => item.id === id)!;
  const create = async (title: string, extra: object = {}) =>
    (await run({ type: 'task.create', scope, projectId: null, title, ...extra })).receipt.entityId;
  const apply = async (plan: DropPlan) => {
    assert.equal(plan.kind, 'command', JSON.stringify(plan));
    if (plan.kind === 'command') await run(plan.command);
  };
  return { run, tasks, get, create, apply };
}

test('soltar em coluna: percorre as situações permitidas pelos comandos existentes', async (t) => {
  const { create, get, apply } = await fixture(t);
  const id = await create('[Fictício] Cartão A');
  for (const target of ['in_progress', 'waiting', 'open', 'inbox', 'cancelled', 'open', 'completed'] as const) {
    const task = await get(id);
    const plan = statusDropPlan(task, target, scope, { waitingReason: 'Aguardando retorno fictício' });
    await apply(plan);
    assert.equal((await get(id)).status, target);
  }
  const done = await get(id);
  await apply(statusDropPlan(done, 'open', scope));
  assert.equal((await get(id)).status, 'open');
});

test('regras de recusa e de espera sem motivo', async (t) => {
  const { create, get, apply } = await fixture(t);
  const id = await create('[Fictício] Cartão B');
  const task = await get(id);
  assert.deepEqual(statusDropPlan(task, 'open', scope), { kind: 'noop' });
  assert.deepEqual(statusDropPlan(task, 'waiting', scope), { kind: 'needs-reason', target: 'waiting' });
  assert.equal(statusDropPlan(task, 'in_progress', scope, { readOnly: true }).kind, 'refused');
  await apply(statusDropPlan(task, 'cancelled', scope));
  const cancelled = await get(id);
  assert.equal(statusDropPlan(cancelled, 'completed', scope).kind, 'refused');
  assert.equal(statusDropPlan(cancelled, 'in_progress', scope).kind, 'refused');
  await apply(statusDropPlan(cancelled, 'open', scope));
  await apply(statusDropPlan(await get(id), 'completed', scope));
  assert.equal(statusDropPlan(await get(id), 'in_progress', scope).kind, 'refused');
});

test('reordenar: antes/depois e passo por teclado batem com a posição do servidor', async (t) => {
  const { create, tasks, apply } = await fixture(t);
  const [a, b, c, d] = [await create('[F] A'), await create('[F] B'), await create('[F] C'), await create('[F] D')];
  const order = async () => (await tasks()).map((item) => item.id);
  assert.deepEqual(await order(), [a, b, c, d]);
  const find = async (id: string) => (await tasks()).find((item) => item.id === id)!;
  await apply(reorderPlan(await tasks(), d, a, 'before', scope));
  assert.deepEqual(await order(), [d, a, b, c]);
  await apply(reorderPlan(await tasks(), d, c, 'after', scope));
  assert.deepEqual(await order(), [a, b, c, d]);
  await apply(reorderPlan(await tasks(), a, c, 'after', scope));
  assert.deepEqual(await order(), [b, c, a, d]);
  assert.deepEqual(reorderPlan(await tasks(), b, c, 'before', scope), { kind: 'noop' });
  const column = await tasks();
  await apply(stepPlan(column, column, a, -1, scope));
  assert.deepEqual(await order(), [b, a, c, d]);
  const edge = await tasks();
  assert.deepEqual(stepPlan(edge, edge, b, -1, scope), { kind: 'noop' });
  assert.equal((await find(d)).id, d);
});

test('reordenar entre projetos diferentes é recusado', async (t) => {
  const { run, create, tasks } = await fixture(t);
  const project = (await run({ type: 'project.create', scope, name: '[F] Projeto', outcome: 'Resultado fictício' })).receipt.entityId;
  const a = await create('[F] Avulsa');
  const b = (await run({ type: 'task.create', scope, projectId: project, title: '[F] Do projeto' })).receipt.entityId;
  assert.equal(reorderPlan(await tasks(), a, b, 'before', scope).kind, 'refused');
});

test('prioridade preserva prazo, estimativa e dependências', async (t) => {
  const { create, get, apply } = await fixture(t);
  const dep = await create('[F] Dep');
  const id = await create('[F] Prioridade', { priority: 'normal', dueDate: '2030-04-01', estimateMinutes: 30, dependencyIds: [dep] });
  const task = await get(id);
  assert.equal(nextPriority(task.priority, 1), 'high');
  assert.equal(nextPriority('urgent', 1), 'urgent');
  assert.equal(nextPriority('none', -1), 'none');
  await apply(priorityPlan(task, 'urgent', scope));
  const after = await get(id);
  assert.equal(after.priority, 'urgent');
  assert.equal(after.dueDate, '2030-04-01');
  assert.equal(after.estimateMinutes, 30);
  assert.deepEqual(after.dependencyIds, [dep]);
  assert.deepEqual(priorityPlan(after, 'urgent', scope), { kind: 'noop' });
});

test('reagendar muda só o dia planejado; limpar remove horário; título inline', async (t) => {
  const { run, create, get, apply } = await fixture(t);
  const id = await create('[F] Reagendar', { estimateMinutes: 45 });
  let task = await get(id);
  await run({
    type: 'task.details', scope, taskId: id, expectedVersion: task.version, dueKind: 'target', dueSource: '',
    dueTime: null, plannedDate: '2030-03-05', plannedTime: '09:00', planningFlexible: true, restDayException: '',
  });
  task = await get(id);
  await apply(reschedulePlan(task, addCivilDays('2030-03-05', 7), scope));
  task = await get(id);
  assert.equal(task.plannedDate, '2030-03-12');
  assert.equal(task.plannedTime, '09:00');
  assert.equal(task.dueKind, 'target');
  assert.equal(task.planningFlexible, true);
  await apply(reschedulePlan(task, null, scope));
  task = await get(id);
  assert.equal(task.plannedDate, null);
  assert.equal(task.plannedTime, null);
  assert.deepEqual(reschedulePlan(task, null, scope), { kind: 'noop' });
  await apply(titlePlan(task, '  [F] Novo título  ', scope));
  assert.equal((await get(id)).title, '[F] Novo título');
  assert.equal(titlePlan(await get(id), '   ', scope).kind, 'refused');
});

test('utilitários de calendário e colunas', () => {
  assert.equal(addCivilDays('2030-02-28', 1), '2030-03-01');
  assert.equal(addCivilDays('2030-12-31', 1), '2031-01-01');
  assert.equal(adjacentStatus('open', 1), 'in_progress');
  assert.equal(adjacentStatus('inbox', -1), null);
  assert.equal(adjacentStatus('cancelled', 1), null);
  assert.equal(adjacentStatus('open', 1, ['open', 'waiting']), 'waiting');
});
