import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command, Task, TaskPlan } from '@imperador/contracts';
import type { TaskDepthCommand, TaskViewFilters } from '../packages/contracts/src/task-depth';
import { DomainError, referenceSchedulingPolicy } from '@imperador/domain';
import { emptyTaskDetails, parseTaskDepth } from '../packages/domain/src/task-depth';
import { createStore } from '../apps/api/src/store';
const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;
const filters: TaskViewFilters = {
  collection: 'all',
  status: 'all',
  projectId: null,
  priority: 'all',
  query: '',
  records: 'active',
};
const scope = 'pessoal' as const;
async function fixture() {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-v1-depth-'));
  let now = new Date('2026-12-03T10:00:00Z');
  const store = await createStore({ dataDir: directory, clock: () => now });
  const owner = store.owner.id;
  const run = (command: Command | TaskDepthCommand, operationId: string = randomUUID()) =>
    store.execute(owner, { operationId, command });
  const state = () => store.getState(owner, scope);
  const task = async (id: string) => (await state()).tasks.find((item) => item.id === id)!;
  const create = async (title: string, projectId: string | null = null) =>
    (await run({ type: 'task.create', scope, title, projectId, dueDate: '2026-12-18' })).receipt
      .entityId;
  const configure = async (id: string, patch: Partial<TaskPlan>) => {
    const row = await task(id);
    return run({
      type: 'task.configure',
      scope,
      taskId: id,
      expectedVersion: row.version,
      priority: row.priority,
      dueDate: row.dueDate,
      estimateMinutes: row.estimateMinutes,
      parentTaskId: row.parentTaskId,
      dependencyIds: row.dependencyIds,
      ...patch,
    });
  };
  const details = async (
    id: string,
    patch: Partial<Extract<TaskDepthCommand, { type: 'task.details' }>>,
  ) => {
    const row = await task(id);
    return run({
      type: 'task.details',
      scope,
      taskId: id,
      expectedVersion: row.version,
      dueKind: row.dueKind,
      dueSource: row.dueSource,
      dueTime: row.dueTime,
      plannedDate: row.plannedDate,
      plannedTime: row.plannedTime,
      planningFlexible: row.planningFlexible,
      restDayException: row.restDayException,
      ...patch,
    });
  };
  const change = async (
    id: string,
    status: 'inbox' | 'open' | 'waiting' | 'cancelled',
    waitingReason = '',
  ) =>
    run({
      type: 'task.state',
      scope,
      taskId: id,
      expectedVersion: (await task(id)).version,
      status,
      waitingReason,
    });
  const progress = async (id: string, kind: 'progress' | 'complete' = 'progress') =>
    run({
      type: 'task.progress',
      scope,
      taskId: id,
      expectedVersion: (await task(id)).version,
      kind,
      note: 'Registro sintético confirmado.',
    });
  const close = async () => {
    await store.close();
    const absolute = await realpath(directory);
    assert.equal(dirname(absolute), root);
    assert.equal(resolve(directory), absolute);
    await rm(absolute, { recursive: true, force: true });
  };
  return {
    store,
    owner,
    directory,
    run,
    state,
    task,
    create,
    configure,
    details,
    change,
    progress,
    close,
    date: (value: string) => {
      now = new Date(value);
    },
  };
}

test('parser fecha estados, filtros, datas, lote e identidade de origem', () => {
  const taskId = randomUUID();
  assert.equal(parseTaskDepth({ type: 'unknown', scope }), null);
  assert.throws(
    () =>
      parseTaskDepth({
        type: 'task.state',
        scope,
        taskId,
        expectedVersion: 1,
        status: 'waiting',
        waitingReason: ' ',
      }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseTaskDepth({
        type: 'task.state',
        scope,
        taskId,
        expectedVersion: 1,
        status: 'completed',
        waitingReason: '',
      }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseTaskDepth({ type: 'task.archive', scope, taskId, expectedVersion: 1, source: 'dot' }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseTaskDepth({
        type: 'checklist.convert',
        scope,
        taskId,
        expectedVersion: 1,
        itemId: randomUUID(),
        dueDate: '2027-02-29',
      }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseTaskDepth({
        type: 'view.create',
        scope,
        name: 'Foco',
        view: 'list',
        filters: { ...filters, unsafe: true },
      }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseTaskDepth({
        type: 'task.batch',
        scope,
        items: [
          { taskId, expectedVersion: 1 },
          { taskId, expectedVersion: 1 },
        ],
        patch: { priority: 'high' },
      }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseTaskDepth({
        type: 'task.batch',
        scope,
        items: [{ taskId, expectedVersion: 1 }],
        patch: {},
      }),
    code('VALIDATION_ERROR'),
  );
  assert.equal(emptyTaskDetails().dueKind, 'unspecified');
});

test('estados preservam realização e correções antigas respeitam o marco humano', async () => {
  const f = await fixture();
  try {
    const id = await f.create('Fluxo sintético');
    await f.change(id, 'inbox');
    assert.equal((await f.task(id)).status, 'inbox');
    await f.change(id, 'open');
    await f.progress(id);
    const activity = (await f.state()).activities[0];
    await f.change(id, 'waiting', 'Resposta de uma fonte sintética.');
    assert.equal((await f.task(id)).waitingReason, 'Resposta de uma fonte sintética.');
    await f.run({
      type: 'activity.update',
      scope,
      activityId: activity.id,
      expectedVersion: activity.version!,
      note: 'Texto corrigido.',
    });
    assert.equal((await f.task(id)).status, 'waiting');
    await f.change(id, 'open');
    await f.progress(id);
    const current = await f.task(id);
    const batch = await f.run({
      type: 'task.batch',
      scope,
      items: [{ taskId: id, expectedVersion: current.version }],
      patch: { status: 'waiting', waitingReason: 'Nova resposta.' },
    });
    await f.run({
      type: 'task.batch.undo',
      scope,
      batchId: batch.receipt.entityId,
      expectedVersion: 1,
    });
    assert.equal((await f.task(id)).status, 'in_progress');
    const old = (await f.state()).activities.find((item) => item.id === activity.id)!;
    await f.run({
      type: 'activity.update',
      scope,
      activityId: old.id,
      expectedVersion: old.version!,
      note: 'Outra correção histórica.',
    });
    assert.equal((await f.task(id)).status, 'in_progress');
    await f.change(id, 'cancelled');
    assert.equal((await f.state()).activities.length, 2);
    assert.equal((await f.task(id)).status, 'cancelled');
  } finally {
    await f.close();
  }
});

test('horários separam prazo externo, fonte, descanso, duração e colisões', async () => {
  const f = await fixture();
  try {
    // Descanso configurado (sábado e domingo) para validar a rejeição por descanso.
    await f.run({
      type: 'schedulingPolicy.save',
      scope,
      expectedVersion: 0,
      policy: referenceSchedulingPolicy(),
    } as Command);
    const first = await f.create('Primeira reserva'),
      second = await f.create('Segunda reserva');
    await f.configure(first, { estimateMinutes: 60 });
    await f.configure(second, { estimateMinutes: 60 });
    await assert.rejects(() => f.details(first, { dueKind: 'external' }), code('VALIDATION_ERROR'));
    await f.details(first, {
      dueKind: 'external',
      dueSource: 'Comunicado sintético',
      plannedDate: '2026-12-17',
      plannedTime: '10:00',
    });
    const previous = await f.task(second);
    await assert.rejects(
      () => f.details(second, { plannedDate: '2026-12-17', plannedTime: '10:30' }),
      code('DEPENDENCY_CONFLICT'),
    );
    assert.deepEqual(await f.task(second), previous);
    await assert.rejects(
      () => f.configure(first, { dueDate: '2026-12-16' }),
      code('VALIDATION_ERROR'),
    );
    await assert.rejects(
      () => f.details(second, { plannedDate: '2026-12-05', plannedTime: '09:00' }),
      code('VALIDATION_ERROR'),
    );
    await f.details(second, {
      plannedDate: '2026-12-05',
      plannedTime: '09:00',
      restDayException: 'Exceção manual fictícia.',
    });
    await assert.rejects(
      () => f.details(first, { plannedTime: '23:30' }),
      code('VALIDATION_ERROR'),
    );
    await assert.rejects(
      () => f.details(first, { plannedDate: '2026-12-18', dueTime: '10:30' }),
      code('VALIDATION_ERROR'),
    );
    assert.equal((await f.task(first)).dueDate, '2026-12-18');
    assert.equal((await f.state()).activities.length, 0);
  } finally {
    await f.close();
  }
});

test('checklist bloqueia conclusão e converte uma vez em subtarefa com prazo próprio', async () => {
  const f = await fixture();
  try {
    const id = await f.create('Tarefa principal');
    const operationId = randomUUID();
    const create: TaskDepthCommand = {
      type: 'checklist.create',
      scope,
      taskId: id,
      expectedVersion: 1,
      text: 'Item convertido',
      required: true,
    };
    await f.run(create, operationId);
    assert.equal((await f.run(create, operationId)).receipt.replayed, true);
    const item = (await f.state()).checklist[0];
    await assert.rejects(() => f.progress(id, 'complete'), code('DEPENDENCY_CONFLICT'));
    await f.run({
      type: 'checklist.update',
      scope,
      taskId: id,
      expectedVersion: (await f.task(id)).version,
      itemId: item.id,
      text: item.text,
      done: true,
    });
    await assert.rejects(
      () =>
        f.run({
          type: 'checklist.convert',
          scope,
          taskId: id,
          expectedVersion: 3,
          itemId: item.id,
          dueDate: '2026-12-15',
        }),
      code('DEPENDENCY_CONFLICT'),
    );
    await f.run({
      type: 'checklist.update',
      scope,
      taskId: id,
      expectedVersion: (await f.task(id)).version,
      itemId: item.id,
      text: item.text,
      done: false,
    });
    const convert: TaskDepthCommand = {
      type: 'checklist.convert',
      scope,
      taskId: id,
      expectedVersion: (await f.task(id)).version,
      itemId: item.id,
      dueDate: '2026-12-15',
    };
    const conversionId = randomUUID();
    await f.run(convert, conversionId);
    await f.run(convert, conversionId);
    const state = await f.state(),
      childId = state.checklist[0].subtaskId!;
    assert.equal(state.tasks.length, 2);
    assert.equal(state.activities.length, 0);
    assert.equal((await f.task(childId)).parentTaskId, id);
    assert.equal((await f.task(childId)).dueDate, '2026-12-15');
    await assert.rejects(
      () => f.configure(childId, { parentTaskId: null }),
      code('DEPENDENCY_CONFLICT'),
    );
    await assert.rejects(
      () =>
        f.run({
          type: 'checklist.delete',
          scope,
          taskId: id,
          expectedVersion: state.tasks.find((row) => row.id === id)!.version,
          itemId: item.id,
        }),
      code('DEPENDENCY_CONFLICT'),
    );
    await assert.rejects(() => f.progress(id, 'complete'), code('DEPENDENCY_CONFLICT'));
    await f.progress(childId, 'complete');
    assert.equal((await f.state()).checklist[0].done, true);
    await f.progress(id, 'complete');
    assert.equal((await f.task(id)).status, 'completed');
  } finally {
    await f.close();
  }
});

test('checklist concorrente usa a versão do agregado e mantém uma única gravação', async () => {
  const f = await fixture();
  try {
    const id = await f.create('Edição concorrente');
    const results = await Promise.allSettled(
      ['Primeiro', 'Segundo'].map((text) =>
        f.run({ type: 'checklist.create', scope, taskId: id, expectedVersion: 1, text }),
      ),
    );
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(
      results.filter(
        (result) => result.status === 'rejected' && code('VERSION_CONFLICT')(result.reason),
      ).length,
      1,
    );
    assert.equal((await f.state()).checklist.length, 1);
    assert.equal((await f.task(id)).version, 2);
  } finally {
    await f.close();
  }
});

test('vistas salvas têm escopo, filtros fechados, versão e recuperação sem duplicar', async () => {
  const f = await fixture();
  try {
    const operationId = randomUUID();
    const request: TaskDepthCommand = {
      type: 'view.create',
      scope,
      name: 'Prioridades',
      view: 'kanban',
      filters: { ...filters, priority: 'high' },
    };
    const receipt = (await f.run(request, operationId)).receipt;
    assert.equal((await f.run(request, operationId)).receipt.replayed, true);
    const view = (await f.state()).savedViews[0];
    assert.equal(view.id, receipt.entityId);
    assert.equal(typeof view.createdAt, 'string');
    assert.equal(new Date(view.createdAt).toISOString(), view.createdAt);
    assert.deepEqual(view.filters, request.filters);
    assert.equal((await f.store.getState(f.owner, 'profissional')).savedViews.length, 0);
    await f.run({
      type: 'view.update',
      scope,
      viewId: view.id,
      expectedVersion: view.version,
      name: 'Próximas',
      view: 'list',
      filters,
    });
    assert.equal(typeof (await f.state()).savedViews[0].updatedAt, 'string');
    await assert.rejects(
      () => f.run({ type: 'view.delete', scope, viewId: view.id, expectedVersion: view.version }),
      code('VERSION_CONFLICT'),
    );
    await f.run({ type: 'view.delete', scope, viewId: view.id, expectedVersion: 2 });
    assert.equal((await f.state()).savedViews.length, 0);
  } finally {
    await f.close();
  }
});

test('lote é atômico, desfaz sem apagar fatos e protege alterações posteriores', async () => {
  const f = await fixture();
  try {
    const first = await f.create('Primeira'),
      second = await f.create('Segunda');
    const before = await f.state();
    await assert.rejects(
      () =>
        f.run({
          type: 'task.batch',
          scope,
          items: [
            { taskId: first, expectedVersion: 1 },
            { taskId: second, expectedVersion: 99 },
          ],
          patch: { priority: 'high' },
        }),
      code('VERSION_CONFLICT'),
    );
    assert.deepEqual(await f.state(), before);
    const batch = await f.run({
      type: 'task.batch',
      scope,
      items: [
        { taskId: first, expectedVersion: 1 },
        { taskId: second, expectedVersion: 1 },
      ],
      patch: { priority: 'high' },
    });
    await f.run({
      type: 'task.batch.undo',
      scope,
      batchId: batch.receipt.entityId,
      expectedVersion: 1,
    });
    const savedBatch = (await f.state()).batches.find(
      (item) => item.id === batch.receipt.entityId,
    )!;
    assert.equal(typeof savedBatch.createdAt, 'string');
    assert.equal(typeof savedBatch.undoneAt, 'string');
    assert.equal((await f.task(first)).priority, 'none');
    assert.equal((await f.task(first)).version, 3);
    const secondBatch = await f.run({
      type: 'task.batch',
      scope,
      items: [{ taskId: first, expectedVersion: 3 }],
      patch: { priority: 'low' },
    });
    await f.configure(second, { dependencyIds: [first] });
    // TAR-09: um vínculo criado depois não é campo do lote; o desfazer reverte só a prioridade.
    await f.run({
      type: 'task.batch.undo',
      scope,
      batchId: secondBatch.receipt.entityId,
      expectedVersion: 1,
    });
    assert.equal((await f.task(first)).priority, 'none');
    assert.deepEqual((await f.task(second)).dependencyIds, [first]);
  } finally {
    await f.close();
  }
});

test('desfazer revalida o horário contra reservas posteriores', async () => {
  const f = await fixture();
  try {
    const first = await f.create('Reserva original');
    await f.configure(first, { estimateMinutes: 30 });
    await f.details(first, { plannedDate: '2026-12-04', plannedTime: '10:00' });
    const batch = await f.run({
      type: 'task.batch',
      scope,
      items: [{ taskId: first, expectedVersion: (await f.task(first)).version }],
      patch: { plannedDate: '2026-12-07' },
    });
    const second = await f.create('Reserva posterior');
    await f.configure(second, { estimateMinutes: 30 });
    await f.details(second, { plannedDate: '2026-12-04', plannedTime: '10:00' });
    await assert.rejects(
      () =>
        f.run({
          type: 'task.batch.undo',
          scope,
          batchId: batch.receipt.entityId,
          expectedVersion: 1,
        }),
      code('DEPENDENCY_CONFLICT'),
    );
    assert.equal((await f.task(first)).plannedDate, '2026-12-07');
    await f.details(second, { plannedDate: null, plannedTime: null });
    await f.run({
      type: 'task.batch.undo',
      scope,
      batchId: batch.receipt.entityId,
      expectedVersion: 1,
    });
    assert.equal((await f.task(first)).plannedDate, '2026-12-04');
  } finally {
    await f.close();
  }
});

test('cancelar checagem pausa regra; arquivar histórico concluído não pausa a próxima', async () => {
  const f = await fixture();
  try {
    const followup = await f.run({
      type: 'followup.create',
      scope,
      title: 'Consulta sintética',
      projectId: null,
      intervalDays: 3,
      nextCheckDate: '2026-12-03',
      externalDueDate: null,
    });
    await f.store.reconcile();
    const first = (await f.state()).tasks[0];
    await f.change(first.id, 'cancelled');
    assert.equal((await f.state()).followups[0].status, 'paused');
    await f.change(first.id, 'open');
    await f.progress(first.id, 'complete');
    const rule = (await f.state()).followups[0];
    await f.run({
      type: 'followup.update',
      scope,
      followupId: followup.receipt.entityId,
      expectedVersion: rule.version,
      title: rule.title,
      projectId: rule.projectId,
      intervalDays: rule.intervalDays,
      nextCheckDate: rule.nextCheckDate,
      externalDueDate: rule.externalDueDate,
      status: 'active',
    });
    f.date('2026-12-07T10:00:00Z');
    await f.store.reconcile();
    const next = (await f.state()).tasks.find((row) => row.id !== first.id)!;
    assert.ok(next);
    await f.run({
      type: 'task.archive',
      scope,
      taskId: first.id,
      expectedVersion: (await f.task(first.id)).version,
    });
    assert.equal((await f.state()).followups[0].status, 'active');
    await f.run({ type: 'task.archive', scope, taskId: next.id, expectedVersion: next.version });
    assert.equal((await f.state()).followups[0].status, 'paused');
    await f.run({
      type: 'task.restore',
      scope,
      taskId: next.id,
      expectedVersion: (await f.task(next.id)).version,
    });
    assert.equal((await f.task(next.id)).archivedAt, null);
    assert.equal((await f.state()).followups[0].status, 'paused');
  } finally {
    await f.close();
  }
});

test('origem de servidor e recibo único também cobrem operações novas do Dot', async () => {
  const f = await fixture();
  try {
    const id = await f.create('Registro do agente');
    const token = `iv1_dot_${'d'.repeat(64)}`;
    await f.store.registerDotCredential(token);
    const actor = (await f.store.authenticateAgent(token))!;
    const operationId = randomUUID();
    const request = {
      operationId,
      command: {
        type: 'task.state',
        scope,
        taskId: id,
        expectedVersion: 1,
        status: 'waiting',
        waitingReason: 'Fonte externa sintética.',
      },
    };
    const first = await f.store.execute(f.owner, request, actor);
    assert.equal(first.receipt.source, 'dot');
    assert.equal(first.event.actorId, 'agent:dot');
    assert.equal((await f.store.execute(f.owner, request, actor)).receipt.replayed, true);
    assert.equal((await f.store.getEvents(f.owner, scope, 0, 50, 'dot')).items.length, 1);
  } finally {
    await f.close();
  }
});

test('auditoria privada conserva campos, conversão e filtros sem expor conteúdo no feed', async () => {
  const f = await fixture();
  let db: PGlite | undefined;
  try {
    const id = await f.create('Tarefa de auditoria sintética');
    await f.configure(id, { estimateMinutes: 30 });
    const marker = 'fonte-sintetica-privada-para-auditoria';
    const detail = await f.details(id, {
      dueKind: 'external',
      dueSource: marker,
      dueTime: '17:00',
      plannedDate: '2026-12-17',
      plannedTime: '15:00',
      planningFlexible: true,
    });
    const checked = await f.run({
      type: 'checklist.create',
      scope,
      taskId: id,
      expectedVersion: (await f.task(id)).version,
      text: 'Subtarefa auditada',
    });
    const item = (await f.state()).checklist[0];
    const converted = await f.run({
      type: 'checklist.convert',
      scope,
      taskId: id,
      expectedVersion: (await f.task(id)).version,
      itemId: item.id,
      dueDate: '2026-12-16',
    });
    const childId = (await f.state()).checklist.find((row) => row.id === item.id)!.subtaskId!;
    await f.run({
      type: 'checklist.create',
      scope,
      taskId: id,
      expectedVersion: (await f.task(id)).version,
      text: 'x'.repeat(181),
    });
    const long = (await f.state()).checklist.find((row) => row.id !== item.id)!;
    await assert.rejects(
      () =>
        f.run({
          type: 'checklist.convert',
          scope,
          taskId: id,
          expectedVersion: 6,
          itemId: long.id,
          dueDate: '2026-12-16',
        }),
      code('VALIDATION_ERROR'),
    );
    const view = await f.run({
      type: 'view.create',
      scope,
      name: 'Vista auditada',
      view: 'list',
      filters: { ...filters, query: marker },
    });
    const batch = await f.run({
      type: 'task.batch',
      scope,
      items: [{ taskId: id, expectedVersion: (await f.task(id)).version }],
      patch: { priority: 'high' },
    });
    const events = await f.store.getEvents(f.owner, scope);
    assert.equal(JSON.stringify(events).includes(marker), false);
    await f.store.close();
    db = await PGlite.create(join(f.directory, 'postgres'), { relaxedDurability: false });
    const audit = async (operationId: string) =>
      (
        await db!.query<{ before_state: any; after_state: any }>(
          'SELECT before_state,after_state FROM mutation_audit WHERE owner_id=$1 AND operation_id=$2',
          [f.owner, operationId],
        )
      ).rows[0];
    const detailsAudit = await audit(detail.receipt.operationId);
    assert.equal(detailsAudit.before_state.due_kind, 'unspecified');
    assert.equal(detailsAudit.after_state.due_source, marker);
    assert.equal(detailsAudit.after_state.due_time, '17:00');
    assert.equal(detailsAudit.after_state.estimate_minutes, 30);
    assert.equal(detailsAudit.after_state.planning_flexible, true);
    const checklistAudit = await audit(checked.receipt.operationId);
    assert.deepEqual(checklistAudit.before_state.checklist, []);
    assert.equal(checklistAudit.after_state.checklist[0].text, item.text);
    const conversionAudit = await audit(converted.receipt.operationId);
    assert.equal(conversionAudit.before_state.checklist[0].subtask_id, null);
    assert.equal(conversionAudit.after_state.convertedTask.id, childId);
    assert.equal(conversionAudit.after_state.convertedTask.title, item.text);
    assert.equal(conversionAudit.after_state.convertedTask.due_date, '2026-12-16');
    const viewAudit = await audit(view.receipt.operationId);
    assert.equal(viewAudit.after_state.filters.query, marker);
    const batchAudit = await audit(batch.receipt.operationId);
    assert.equal(batchAudit.before_state.tasks[0].priority, 'none');
    assert.equal(batchAudit.after_state.patch.priority, 'high');
    assert.equal(batchAudit.after_state.tasks[0].priority, 'high');
  } finally {
    await db?.close();
    await f.close();
  }
});

test('lote conclui tarefas com recibo/evento por item, sem nota individual, e desfaz preservando o histórico', async () => {
  const f = await fixture();
  try {
    const first = await f.create('Concluir em lote A');
    const second = await f.create('Concluir em lote B');
    await f.progress(first); // deixa a primeira em andamento (com registro de progresso)
    const operationId = randomUUID();
    const batchCommand: TaskDepthCommand = {
      type: 'task.batch',
      scope,
      items: [
        { taskId: first, expectedVersion: (await f.task(first)).version },
        { taskId: second, expectedVersion: (await f.task(second)).version },
      ],
      patch: { status: 'completed' },
    };
    const batch = await f.run(batchCommand, operationId);
    assert.equal(batch.event.type, 'task.batch_applied');
    assert.equal((await f.task(first)).status, 'completed');
    assert.equal((await f.task(second)).status, 'completed');
    // Cada tarefa recebe o próprio registro de conclusão (mesmo sem nota individual).
    const state = await f.state();
    const firstActivities = state.activities.filter((item) => item.taskId === first);
    const secondActivities = state.activities.filter((item) => item.taskId === second);
    assert.ok(firstActivities.some((item) => item.kind === 'complete'));
    assert.ok(secondActivities.some((item) => item.kind === 'complete'));
    // Recibo e eventos por item derivam da operação principal; a repetição devolve o recibo original.
    const replay = await f.run(batchCommand, operationId);
    assert.equal(replay.receipt.replayed, true);
    assert.equal((await f.state()).activities.length, state.activities.length, 'replay não duplica');
    // Desfazer reverte a situação e neutraliza a conclusão, mantendo o histórico.
    await f.run({
      type: 'task.batch.undo',
      scope,
      batchId: batch.receipt.entityId,
      expectedVersion: 1,
    });
    assert.equal((await f.task(first)).status, 'in_progress', 'volta ao estado anterior');
    assert.equal((await f.task(second)).status, 'open');
    const afterUndo = await f.state();
    assert.equal(
      afterUndo.activities.filter((item) => item.taskId === second && item.kind === 'complete').length,
      1,
      'o registro de conclusão permanece como histórico',
    );
  } finally {
    await f.close();
  }
});

test('lote de conclusão reusa as garantias de task.progress: bloqueia checklist pendente', async () => {
  const f = await fixture();
  try {
    const id = await f.create('Com checklist aberto');
    await f.run({
      type: 'checklist.create',
      scope,
      taskId: id,
      expectedVersion: (await f.task(id)).version,
      text: 'Item ainda não concluído',
      required: true,
    });
    const versionAfterChecklist = (await f.task(id)).version;
    await assert.rejects(
      () =>
        f.run({
          type: 'task.batch',
          scope,
          items: [{ taskId: id, expectedVersion: versionAfterChecklist }],
          patch: { status: 'completed' },
        }),
      code('DEPENDENCY_CONFLICT'),
      'conclusão em lote respeita o checklist',
    );
    assert.equal((await f.task(id)).status, 'open');
  } finally {
    await f.close();
  }
});
