import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { Command } from '@imperador/contracts';
import { DomainError, parseCommandRequest } from '@imperador/domain';
import { createStore } from '../apps/api/src/store';

const code = (name: string) => (e: unknown) => e instanceof DomainError && e.code === name;
async function fixture() {
  const root = await realpath(tmpdir()),
    dir = await mkdtemp(join(root, 'imperador-depth-integration-'));
  let date = new Date('2026-12-03T10:00:00Z');
  const store = await createStore({ dataDir: dir, clock: () => date }),
    owner = store.owner.id;
  const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
  const state = () => store.getState(owner, 'pessoal');
  const task = async (id: string) => (await state()).tasks.find((t) => t.id === id)!;
  const create = async (
    title: string,
    extra: Partial<Extract<Command, { type: 'task.create' }>> = {},
  ) =>
    (
      await run({
        type: 'task.create',
        scope: 'pessoal',
        title,
        projectId: null,
        dueDate: '2026-12-18',
        ...extra,
      })
    ).receipt.entityId;
  const progress = async (id: string, kind: 'progress' | 'complete') =>
    run({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: id,
      expectedVersion: (await task(id)).version,
      kind,
      note: kind === 'complete' ? 'Conferido' : 'Avanço real',
    });
  return {
    store,
    owner,
    run,
    state,
    task,
    create,
    progress,
    setDate: (v: string) => {
      date = new Date(v);
    },
    close: async () => {
      await store.close();
      assert.equal(dirname(resolve(dir)), root);
      await rm(dir, { recursive: true, force: true });
    },
  };
}
test('correção histórica não desfaz espera humana nem reabre filho de tarefa concluída', async () => {
  const f = await fixture();
  try {
    const t = await f.create('Aguardar retorno');
    const entry = await f.progress(t, 'progress');
    await f.run({
      type: 'task.state',
      scope: 'pessoal',
      taskId: t,
      expectedVersion: (await f.task(t)).version,
      status: 'waiting',
      waitingReason: 'Resposta externa',
    });
    await f.run({
      type: 'activity.update',
      scope: 'pessoal',
      activityId: entry.receipt.activityId!,
      expectedVersion: 1,
      note: 'Correção do relato anterior',
    });
    assert.equal((await f.task(t)).status, 'waiting');
    await f.run({
      type: 'activity.delete',
      scope: 'pessoal',
      activityId: entry.receipt.activityId!,
      expectedVersion: 2,
    });
    assert.equal((await f.task(t)).status, 'waiting');
    const parent = await f.create('Entrega principal');
    const child = await f.create('Conferência', { parentTaskId: parent });
    await f.progress(child, 'complete');
    await f.progress(parent, 'complete');
    const before = await f.state();
    await assert.rejects(
      f.run({
        type: 'task.reopen',
        scope: 'pessoal',
        taskId: child,
        expectedVersion: (await f.task(child)).version,
      }),
      code('DEPENDENCY_CONFLICT'),
    );
    assert.deepEqual(await f.state(), before);
  } finally {
    await f.close();
  }
});
test('arquivo de projeto suspende gerador e restauração conserva uma única checagem', async () => {
  const f = await fixture();
  try {
    const p = (
      await f.run({
        type: 'project.create',
        scope: 'pessoal',
        name: 'Inscrição fictícia',
        outcome: 'Resposta registrada',
      })
    ).receipt.entityId;
    await f.run({
      type: 'followup.create',
      scope: 'pessoal',
      projectId: p,
      title: 'Consultar retorno',
      intervalDays: 3,
      nextCheckDate: '2026-12-04',
      externalDueDate: null,
    });
    const review = await f.store.getProjectReview(f.owner, 'pessoal', p);
    await f.run({
      type: 'project.archive',
      scope: 'pessoal',
      projectId: p,
      expectedVersion: review.projectVersion,
      reviewRevision: review.revision,
    });
    f.setDate('2026-12-07T10:00:00Z');
    assert.equal((await f.state()).tasks.length, 0);
    const row = (await f.state()).projects[0];
    await f.run({
      type: 'project.restore',
      scope: 'pessoal',
      projectId: p,
      expectedVersion: row.version,
    });
    await f.store.reconcile();
    const restored = await f.state();
    assert.equal(restored.tasks.length, 1);
    assert.equal(restored.tasks[0].dueDate, '2026-12-07');
    assert.equal((await f.state()).tasks.length, 1);
    assert.equal(restored.activities.length, 0);
    const t = restored.tasks[0];
    await f.run({
      type: 'task.state',
      scope: 'pessoal',
      taskId: t.id,
      expectedVersion: t.version,
      status: 'cancelled',
      waitingReason: '',
    });
    const follow = (await f.state()).followups[0];
    assert.equal(follow.status, 'paused');
    assert.equal(follow.activeTaskId, null);
    await f.run({
      type: 'followup.update',
      scope: 'pessoal',
      followupId: follow.id,
      expectedVersion: follow.version,
      status: 'resolved',
      title: follow.title,
      projectId: p,
      intervalDays: follow.intervalDays,
      nextCheckDate: follow.nextCheckDate,
      externalDueDate: null,
    });
    assert.equal((await f.state()).followups[0].status, 'resolved');
  } finally {
    await f.close();
  }
});
test('planejamento antigo e reabertura também validam horário, fonte e colisões', async () => {
  const f = await fixture();
  try {
    const t = await f.create('Conferir relatório', { estimateMinutes: 30 });
    await f.run({
      type: 'task.details',
      scope: 'pessoal',
      taskId: t,
      expectedVersion: 1,
      dueKind: 'external',
      dueSource: 'Edital de teste',
      dueTime: '11:00',
      plannedDate: '2026-12-18',
      plannedTime: '10:00',
      planningFlexible: false,
      restDayException: '',
    });
    const row = await f.task(t);
    const before = await f.state();
    await assert.rejects(
      f.run({
        type: 'task.configure',
        scope: 'pessoal',
        taskId: t,
        expectedVersion: row.version,
        priority: 'none',
        dueDate: '2026-12-17',
        estimateMinutes: 30,
        parentTaskId: null,
        dependencyIds: [],
      }),
      code('VALIDATION_ERROR'),
    );
    assert.deepEqual(await f.state(), before);
    await f.progress(t, 'complete');
    const other = await f.create('Outra execução', { estimateMinutes: 30 });
    await f.run({
      type: 'task.details',
      scope: 'pessoal',
      taskId: other,
      expectedVersion: 1,
      dueKind: 'target',
      dueSource: '',
      dueTime: null,
      plannedDate: '2026-12-18',
      plannedTime: '10:00',
      planningFlexible: false,
      restDayException: '',
    });
    await assert.rejects(
      f.run({
        type: 'task.reopen',
        scope: 'pessoal',
        taskId: t,
        expectedVersion: (await f.task(t)).version,
      }),
      code('DEPENDENCY_CONFLICT'),
    );
    assert.equal((await f.task(t)).status, 'completed');
  } finally {
    await f.close();
  }
});
test('estados de marco e acompanhamento rejeitam coerção por array', () => {
  for (const command of [
    {
      type: 'milestone.update',
      scope: 'pessoal',
      milestoneId: randomUUID(),
      expectedVersion: 1,
      title: 'Marco',
      criteria: 'Critério',
      evidence: 'Evidência',
      dueDate: null,
      status: ['achieved'],
    },
    {
      type: 'followup.update',
      scope: 'pessoal',
      followupId: randomUUID(),
      expectedVersion: 1,
      title: 'Retorno',
      projectId: null,
      intervalDays: 3,
      nextCheckDate: '2026-12-04',
      externalDueDate: null,
      status: ['active'],
    },
  ])
    assert.throws(
      () => parseCommandRequest({ operationId: randomUUID(), command }),
      code('VALIDATION_ERROR'),
    );
});
