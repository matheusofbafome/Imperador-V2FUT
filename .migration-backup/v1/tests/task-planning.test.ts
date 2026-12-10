import { emptyTaskDetails } from '../packages/domain/src/task-depth';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import type { Command, Task, TaskPlan } from '@imperador/contracts';
import {
  assertTaskGraph,
  DomainError,
  emptyTaskPlan,
  parseCommandRequest,
  taskCalendar,
} from '@imperador/domain';
import { createStore } from '../apps/api/src/store';
import { projectExecution, selectTasks } from '@imperador/domain';
const code = (name: string) => (error: unknown) =>
  error instanceof DomainError && error.code === name;

test('projeto escolhe ação elegível e distingue raízes de subtarefas sem inflar conclusão', () => {
  const projectId = randomUUID();
  const base = {
    ...emptyTaskPlan(),
    ...emptyTaskDetails(),
    studySubjectId: null,
    studyProgramId: null,
    studyOccurrenceDate: null,
    followupId: null,
    stageId: null,
    dueDate: '2026-12-18',
    scope: 'pessoal' as const,
    projectId,
    title: 'Revisão',
    status: 'open' as const,
    version: 1,
    createdAt: '2026-12-03T10:00:00Z',
    updatedAt: '2026-12-03T10:00:00Z',
  };
  const parent: Task = { ...base, id: randomUUID(), priority: 'urgent' };
  const child: Task = { ...base, id: randomUUID(), parentTaskId: parent.id, priority: 'high' };
  const low: Task = { ...base, id: randomUUID(), priority: 'low', dueDate: '2026-01-01' };
  const external: Task = { ...base, id: randomUUID(), projectId: null };
  const blocked: Task = {
    ...base,
    id: randomUUID(),
    priority: 'urgent',
    dependencyIds: [external.id],
  };
  const tasks = [parent, child, low, external, blocked];
  const result = projectExecution(projectId, tasks);
  assert.equal(result.roots.length, 3);
  assert.equal(result.subtaskCount, 1);
  assert.equal(result.completedRoots, 0);
  assert.equal(result.next, child);
  assert.deepEqual(selectTasks(tasks, { projectId, priority: 'high', query: 'revisao' }), [child]);
  child.status = 'completed';
  assert.equal(projectExecution(projectId, tasks).next, parent);
  for (const month of ['0001-01', '9999-12'])
    assert.equal(taskCalendar(tasks, month).days.length, 42);
});
async function fixture() {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-v1-planning-'));
  const store = await createStore({ dataDir: directory });
  const owner = store.owner.id;
  const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
  const state = () => store.getState(owner, 'pessoal');
  const task = async (id: string) => (await state()).tasks.find((item) => item.id === id)!;
  const create = async (
    title: string,
    plan: Partial<TaskPlan> = {},
    projectId: string | null = null,
  ) =>
    (
      await run({
        dueDate: '2026-12-18',
        type: 'task.create',
        scope: 'pessoal',
        title,
        projectId,
        ...plan,
      })
    ).receipt.entityId;
  const configure = async (id: string, patch: Partial<TaskPlan>) => {
    const current = await task(id);
    return run({
      type: 'task.configure',
      scope: 'pessoal',
      taskId: id,
      expectedVersion: current.version,
      priority: current.priority,
      dueDate: current.dueDate,
      estimateMinutes: current.estimateMinutes,
      parentTaskId: current.parentTaskId,
      dependencyIds: current.dependencyIds,
      ...patch,
    });
  };
  const complete = async (id: string) =>
    run({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: id,
      expectedVersion: (await task(id)).version,
      kind: 'complete',
      note: '',
    });
  return {
    store,
    owner,
    run,
    state,
    task,
    create,
    configure,
    complete,
    async close() {
      await store.close();
      assert.equal(dirname(resolve(directory)), root);
      await rm(directory, { recursive: true, force: true });
    },
  };
}
test('planejamento valida datas civis, inteiros, listas e mantém o hash do comando antigo', () => {
  const operationId = randomUUID();
  const command: Command = {
    dueDate: '2026-12-18',
    type: 'task.create',
    scope: 'pessoal',
    projectId: null,
    title: 'Captura simples',
  };
  assert.deepEqual(parseCommandRequest({ operationId, command }).command, command);
  for (const patch of [
    { dueDate: '2026-02-29' },
    { dueDate: '2026-13-01' },
    { dueDate: '0000-01-01' },
    { estimateMinutes: 0 },
    { estimateMinutes: 1.5 },
    { estimateMinutes: 10081 },
    { priority: 'asap' },
    { dependencyIds: [randomUUID(), 'invalid'] },
  ])
    assert.throws(
      () => parseCommandRequest({ operationId, command: { ...command, ...patch } }),
      code('VALIDATION_ERROR'),
    );
  assert.equal(
    (
      parseCommandRequest({ operationId, command: { ...command, dueDate: '2028-02-29' } })
        .command as Extract<Command, { type: 'task.create' }>
    ).dueDate,
    '2028-02-29',
  );
});
test('subtarefas e dependências preservam execução humana, bloqueios, relações e histórico', async () => {
  const f = await fixture();
  try {
    const parent = await f.create('Preparar relatório');
    const blocker = await f.create('Obter dados');
    const child = await f.create('Conferir dados', {
      parentTaskId: parent,
      dependencyIds: [blocker],
      priority: 'high',
      dueDate: '2026-12-18',
      estimateMinutes: 60,
    });
    const original = await f.state();
    await assert.rejects(f.complete(child), code('DEPENDENCY_CONFLICT'));
    await assert.rejects(f.complete(parent), code('DEPENDENCY_CONFLICT'));
    await assert.rejects(
      f.run({
        type: 'task.progress',
        scope: 'pessoal',
        taskId: child,
        expectedVersion: 1,
        kind: 'progress',
        note: 'Não deve ser registrado',
      }),
      code('DEPENDENCY_CONFLICT'),
    );
    await assert.rejects(
      f.configure(blocker, { dependencyIds: [parent] }),
      code('DEPENDENCY_CONFLICT'),
    );
    await assert.rejects(
      f.create('Nível extra', { parentTaskId: child }),
      code('DEPENDENCY_CONFLICT'),
    );
    assert.deepEqual(await f.state(), original);
    await f.complete(blocker);
    await f.complete(child);
    assert.equal((await f.task(parent)).status, 'open');
    await f.complete(parent);
    await f.run({
      type: 'task.reopen',
      scope: 'pessoal',
      taskId: blocker,
      expectedVersion: (await f.task(blocker)).version,
    });
    assert.equal((await f.task(child)).status, 'completed');
    const current = await f.state();
    await assert.rejects(
      f.create('Novo filho', { parentTaskId: parent }),
      code('DEPENDENCY_CONFLICT'),
    );
    assert.deepEqual(await f.state(), current);
    await assert.rejects(
      f.run({
        type: 'task.delete',
        scope: 'pessoal',
        taskId: blocker,
        expectedVersion: (await f.task(blocker)).version,
      }),
      code('DEPENDENCY_CONFLICT'),
    );
    await f.configure(child, { dependencyIds: [] });
    await f.run({
      type: 'task.delete',
      scope: 'pessoal',
      taskId: blocker,
      expectedVersion: (await f.task(blocker)).version,
    });
    assert.equal((await f.task(child)).estimateMinutes, 60);
    assert.equal((await f.state()).activities.filter((item) => item.taskId === child).length, 1);
  } finally {
    await f.close();
  }
});
test('relações recusam escopo, ciclos concorrentes e movimentos com hierarquia sem cascata', async () => {
  const f = await fixture();
  try {
    const first = await f.create('Primeira'),
      second = await f.create('Segunda');
    const professional = (
      await f.run({
        dueDate: '2026-12-18',
        type: 'task.create',
        scope: 'profissional',
        projectId: null,
        title: 'Outro âmbito',
      })
    ).receipt.entityId;
    await assert.rejects(f.configure(first, { parentTaskId: professional }), code('NOT_FOUND'));
    await assert.rejects(f.configure(first, { dependencyIds: [professional] }), code('NOT_FOUND'));
    const results = await Promise.allSettled([
      f.configure(first, { dependencyIds: [second] }),
      f.configure(second, { dependencyIds: [first] }),
    ]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    const failed = results.find((result) => result.status === 'rejected');
    assert.ok(failed && code('DEPENDENCY_CONFLICT')(failed.reason));
    await f.configure(first, { dependencyIds: [] });
    await f.configure(second, { dependencyIds: [] });
    await f.configure(second, { parentTaskId: first });
    const project = (
      await f.run({
        type: 'project.create',
        scope: 'pessoal',
        name: 'Novo destino',
        outcome: 'Entrega',
      })
    ).receipt.entityId;
    await assert.rejects(
      f.run({
        type: 'task.move',
        scope: 'pessoal',
        taskId: first,
        expectedVersion: (await f.task(first)).version,
        projectId: project,
        position: 0,
      }),
      code('DEPENDENCY_CONFLICT'),
    );
    assert.equal((await f.task(first)).projectId, null);
    await f.configure(second, { parentTaskId: null });
    await f.run({
      type: 'task.move',
      scope: 'pessoal',
      taskId: first,
      expectedVersion: (await f.task(first)).version,
      projectId: project,
      position: 0,
    });
    const task = await f.task(first);
    const req = {
      operationId: randomUUID(),
      command: {
        type: 'task.configure',
        scope: 'pessoal',
        taskId: first,
        expectedVersion: task.version,
        ...emptyTaskPlan(),
        dueDate: task.dueDate,
        priority: 'urgent',
      } as Command,
    };
    await f.store.execute(f.owner, req);
    assert.equal((await f.store.execute(f.owner, req)).receipt.replayed, true);
    await assert.rejects(
      f.store.execute(f.owner, { ...req, operationId: randomUUID() }),
      code('VERSION_CONFLICT'),
    );
  } finally {
    await f.close();
  }
});
test('corrigir progresso para conclusão não contorna dependência e não apaga rascunho gravado', async () => {
  const f = await fixture();
  try {
    const blocker = await f.create('Fonte externa'),
      target = await f.create('Conferência');
    const progress = await f.run({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: target,
      expectedVersion: 1,
      kind: 'progress',
      note: 'Leitura parcial',
    });
    await f.configure(target, { dependencyIds: [blocker] });
    const before = await f.state();
    await assert.rejects(
      f.run({
        type: 'activity.update',
        scope: 'pessoal',
        activityId: progress.receipt.activityId!,
        expectedVersion: 1,
        kind: 'complete',
      }),
      code('DEPENDENCY_CONFLICT'),
    );
    assert.deepEqual(await f.state(), before);
    await f.complete(blocker);
    await f.run({
      type: 'activity.update',
      scope: 'pessoal',
      activityId: progress.receipt.activityId!,
      expectedVersion: 1,
      kind: 'complete',
    });
    assert.equal((await f.task(target)).status, 'completed');
  } finally {
    await f.close();
  }
});
test('calendário preserva identidade, ano bissexto e ausência de prazo; grafo longo não recursa', () => {
  const base = {
    ...emptyTaskPlan(),
    ...emptyTaskDetails(),
    studySubjectId: null,
    studyProgramId: null,
    studyOccurrenceDate: null,
    followupId: null,
    stageId: null,
    scope: 'pessoal' as const,
    projectId: null,
    title: 'Entrega',
    status: 'open' as const,
    version: 1,
    createdAt: '2026-12-03T10:00:00Z',
    updatedAt: '2026-12-03T10:00:00Z',
  };
  const task: Task = { ...base, id: randomUUID(), dueDate: '2028-02-29' };
  const noDate = { ...base, id: randomUUID() };
  const items = taskCalendar([task, noDate], '2028-02');
  assert.equal(items.days.length, 42);
  assert.equal(items.days.find((day) => day.date === '2028-02-29')!.tasks[0], task);
  assert.equal(items.undated[0], noDate);
  assert.equal(items.days.flatMap((day) => day.tasks).length, 1);
  const chain: Task[] = Array.from({ length: 3000 }, () => ({ ...base, id: randomUUID() }));
  chain.forEach((item, index) => {
    item.dependencyIds = index ? [chain[index - 1].id] : [];
  });
  assert.doesNotThrow(() => assertTaskGraph(chain));
  chain[0].dependencyIds = [chain[chain.length - 1].id];
  assert.throws(() => assertTaskGraph(chain), code('DEPENDENCY_CONFLICT'));
});
