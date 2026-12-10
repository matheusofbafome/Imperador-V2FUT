import { emptyTaskDetails } from '../packages/domain/src/task-depth';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command, Task } from '@imperador/contracts';
import {
  DomainError,
  emptyTaskPlan,
  parseCommandRequest,
  selectTasks,
  groupTasksByStatus,
} from '@imperador/domain';
import { createStore } from '../apps/api/src/store';
import { createApp } from '../apps/api/src/app';
import { readState } from '../apps/api/src/read-model';

const request = (command: Command) => ({ operationId: randomUUID(), command });
const rejects = (code: string) => (error: unknown) =>
  error instanceof DomainError && error.code === code;
async function fixture() {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-v1-standalone-'));
  const store = await createStore({ dataDir: directory });
  return {
    store,
    directory,
    async dispose() {
      await store.close();
      assert.equal(dirname(resolve(directory)), root);
      await rm(directory, { recursive: true, force: true });
    },
  };
}

test('avulsas: normalização explícita e projeções preservam identidade e situação', () => {
  const operationId = randomUUID();
  const omitted = {
    operationId,
    command: {
      dueDate: '2026-12-18',
      type: 'task.create',
      scope: 'pessoal',
      title: 'Revisar uma fonte',
    },
  };
  assert.deepEqual(
    parseCommandRequest(omitted),
    parseCommandRequest({ ...omitted, command: { ...omitted.command, projectId: null } }),
  );
  for (const projectId of ['', 0, false, 'none'])
    assert.throws(
      () => parseCommandRequest({ ...omitted, command: { ...omitted.command, projectId } }),
      rejects('VALIDATION_ERROR'),
    );
  assert.throws(
    () =>
      parseCommandRequest(
        request({
          type: 'project.delete',
          scope: 'pessoal',
          projectId: null as never,
          expectedVersion: 1,
        }),
      ),
    rejects('VALIDATION_ERROR'),
  );
  assert.throws(
    () =>
      parseCommandRequest({
        operationId,
        command: {
          type: 'task.move',
          scope: 'pessoal',
          taskId: randomUUID(),
          expectedVersion: 1,
          position: 0,
        },
      }),
    rejects('VALIDATION_ERROR'),
  );
  const tasks: Task[] = ['open', 'in_progress', 'completed'].map((status, i) => ({
    ...emptyTaskPlan(),
    ...emptyTaskDetails(),
    studySubjectId: null,
    studyProgramId: null,
    studyOccurrenceDate: null,
    followupId: null,
    stageId: null,
    id: randomUUID(),
    projectId: i === 1 ? randomUUID() : null,
    scope: 'pessoal',
    title: `Ação ${i}`,
    status: status as Task['status'],
    version: 1,
    createdAt: '2026-12-03T10:00:00Z',
    updatedAt: '2026-12-03T10:00:00Z',
  }));
  const before = structuredClone(tasks);
  const selected = selectTasks(tasks, { collection: 'standalone' });
  const grouped = groupTasksByStatus(selected);
  assert.deepEqual(selected, [tasks[0], tasks[2]]);
  assert.equal(grouped.open[0], tasks[0]);
  assert.deepEqual(grouped.in_progress, []);
  assert.equal(grouped.completed[0], tasks[2]);
  assert.deepEqual(selectTasks(tasks, { collection: 'project', status: 'open' }), []);
  assert.deepEqual(tasks, before);
});

test('avulsas: ciclo, vínculo/desvínculo, ordem isolada, concorrência e prova humana do guia', async () => {
  const f = await fixture();
  const owner = f.store.owner.id;
  const run = (command: Command) => f.store.execute(owner, request(command));
  const state = () => f.store.getState(owner, 'pessoal');
  try {
    const create = request({
      dueDate: '2026-12-18',
      type: 'task.create',
      scope: 'pessoal',
      projectId: null,
      title: 'Avulsa antes de qualquer projeto',
    });
    const t = (await f.store.execute(owner, create)).receipt.entityId;
    assert.equal((await state()).projects.length, 0);
    const replay = await f.store.execute(owner, {
      ...create,
      command: {
        dueDate: '2026-12-18',
        type: 'task.create',
        scope: 'pessoal',
        title: create.command.type === 'task.create' ? create.command.title : '',
      },
    });
    assert.equal(replay.receipt.replayed, true);
    const progress = await run({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: t,
      expectedVersion: 1,
      kind: 'progress',
      note: 'Avanço real da fixture.',
    });
    const original = (await state()).activities[0];
    assert.equal(original.projectId, null);
    const p = (
      await run({
        type: 'project.create',
        scope: 'pessoal',
        name: 'Projeto da fixture',
        outcome: 'Resultado observável',
      })
    ).receipt.entityId;
    await run({
      type: 'task.move',
      scope: 'pessoal',
      taskId: t,
      expectedVersion: 2,
      projectId: p,
      position: 0,
    });
    assert.equal((await state()).activities[0].projectId, p);
    const linked = (
      await run({
        dueDate: '2026-12-18',
        type: 'task.create',
        scope: 'pessoal',
        projectId: p,
        title: 'Permanece vinculada',
      })
    ).receipt.entityId;
    const unrelatedBefore = (await state()).tasks.find((item) => item.id === linked)!;
    await run({
      type: 'task.move',
      scope: 'pessoal',
      taskId: t,
      expectedVersion: 3,
      projectId: null,
      position: 0,
    });
    const extra = (
      await run({
        dueDate: '2026-12-18',
        type: 'task.create',
        scope: 'pessoal',
        projectId: null,
        title: 'Outra avulsa',
      })
    ).receipt.entityId;
    const linkedBeforeOrder = (await state()).tasks.find((item) => item.id === linked)!;
    await run({
      type: 'task.reorder',
      scope: 'pessoal',
      taskId: extra,
      expectedVersion: 1,
      position: 0,
    });
    let current = await state();
    assert.deepEqual(
      current.tasks.find((item) => item.id === linked),
      linkedBeforeOrder,
    );
    assert.equal(linkedBeforeOrder.position, 0);
    assert.equal(unrelatedBefore.projectId, p);
    assert.deepEqual(
      current.tasks.filter((item) => item.projectId === null).map((item) => item.id),
      [extra, t],
    );
    const activity = current.activities[0];
    assert.deepEqual(
      {
        id: activity.id,
        taskId: activity.taskId,
        projectId: activity.projectId,
        note: activity.note,
        createdAt: activity.createdAt,
        source: activity.source,
      },
      {
        id: original.id,
        taskId: t,
        projectId: null,
        note: original.note,
        createdAt: original.createdAt,
        source: 'user',
      },
    );
    assert.equal(
      (await f.store.getReceipt(owner, 'pessoal', progress.receipt.operationId))!.event.projectId,
      null,
    );
    const version = current.tasks.find((item) => item.id === t)!.version;
    const races = await Promise.allSettled([
      run({
        type: 'task.move',
        scope: 'pessoal',
        taskId: t,
        expectedVersion: version,
        projectId: p,
        position: 0,
      }),
      run({
        type: 'task.update',
        scope: 'pessoal',
        taskId: t,
        expectedVersion: version,
        title: 'Atualização concorrente',
      }),
    ]);
    assert.equal(races.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(
      races.filter(
        (result) => result.status === 'rejected' && rejects('VERSION_CONFLICT')(result.reason),
      ).length,
      1,
    );
    await assert.rejects(
      run({
        type: 'task.move',
        scope: 'profissional',
        taskId: t,
        expectedVersion: version,
        projectId: null,
        position: 0,
      }),
      rejects('NOT_FOUND'),
    );
    const work = (
      await run({
        type: 'project.create',
        scope: 'profissional',
        name: 'Trabalho fictício',
        outcome: 'Separado',
      })
    ).receipt.entityId;
    current = await state();
    await assert.rejects(
      run({
        type: 'task.move',
        scope: 'pessoal',
        taskId: t,
        expectedVersion: current.tasks.find((item) => item.id === t)!.version,
        projectId: work,
        position: 0,
      }),
      rejects('NOT_FOUND'),
    );
    const guide = await f.store.actOnboarding(owner, {
      operationId: randomUUID(),
      scope: 'pessoal',
      expectedRevision: 0,
      action: 'start',
    });
    const guideRunId = guide.state.id!;
    await f.store.execute(owner, {
      ...request({
        type: 'project.create',
        scope: 'pessoal',
        name: 'Projeto do guia',
        outcome: 'Percurso humano',
      }),
      guideRunId,
    });
    const avulsa = await f.store.execute(owner, {
      ...request({
        dueDate: '2026-12-18',
        type: 'task.create',
        scope: 'pessoal',
        projectId: null,
        title: 'Avulsa durante guia',
      }),
      guideRunId,
    });
    await f.store.execute(owner, {
      ...request({
        type: 'task.progress',
        scope: 'pessoal',
        taskId: avulsa.receipt.entityId,
        expectedVersion: 1,
        kind: 'complete',
        note: '',
      }),
      guideRunId,
    });
    const incomplete = await f.store.getOnboarding(owner, 'pessoal');
    assert.equal(incomplete.taskId, null);
    assert.equal(incomplete.progressOperationId, null);
    assert.equal((await state()).tasks.filter((item) => item.id === t).length, 1);
  } finally {
    await f.dispose();
  }
});

test('Dot opera avulsas pela API, com origem de servidor e filtros sobre os mesmos IDs', async () => {
  const f = await fixture();
  const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
  await f.store.registerDotCredential(token);
  const server = createApp({ store: f.store, webOrigin: 'http://127.0.0.1:8871' });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  try {
    const operationId = randomUUID();
    const create = await fetch(`${base}/tasks?scope=pessoal`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': operationId },
      body: JSON.stringify({ title: 'Tarefa avulsa do operador', dueDate: '2026-12-18' }),
    });
    assert.equal(create.status, 201);
    const result = await create.json();
    assert.equal(result.receipt.source, 'dot');
    assert.equal(result.event.projectId, null);
    const replay = await fetch(`${base}/tasks?scope=pessoal`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': operationId },
      body: JSON.stringify({
        title: 'Tarefa avulsa do operador',
        projectId: null,
        dueDate: '2026-12-18',
      }),
    });
    assert.equal((await replay.json()).receipt.replayed, true);
    for (const collection of ['all', 'standalone', 'project']) {
      const read = await fetch(`${base}/tasks?scope=pessoal&collection=${collection}`, { headers });
      assert.equal(read.status, 200);
      const items = (await read.json()).items;
      assert.deepEqual(
        items.map((item: Task) => item.id),
        collection === 'project' ? [] : [result.receipt.entityId],
      );
    }
    assert.equal(
      (await fetch(`${base}/tasks?scope=pessoal&collection=unknown`, { headers })).status,
      400,
    );
    const forged = await fetch(`${base}/tasks?scope=pessoal`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': randomUUID() },
      body: JSON.stringify({ title: 'Forjada', projectId: null, source: 'user' }),
    });
    assert.equal(forged.status, 400);
    assert.equal((await f.store.getState(f.store.owner.id, 'pessoal')).tasks.length, 1);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await f.dispose();
  }
});

test('evolução V1 2→5 conserva tarefa, progresso e recibo e fecha FKs mesmo com projeto nulo', async () => {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-v1-evolution-'));
  const owner = randomUUID(),
    projectId = randomUUID(),
    taskId = randomUUID(),
    activityId = randomUUID();
  const command: Command = {
    type: 'task.progress',
    scope: 'pessoal',
    taskId,
    expectedVersion: 1,
    kind: 'progress',
    note: 'Histórico anterior preservado',
  };
  const operationId = randomUUID();
  const pg = await PGlite.create(join(directory, 'postgres'));
  let originalClosed = false;
  try {
    await pg.exec(await readFile(new URL('../database/001_initial.sql', import.meta.url), 'utf8'));
    await pg.exec(
      await readFile(new URL('../database/002_dot_onboarding.sql', import.meta.url), 'utf8'),
    );
    await pg.transaction(async (tx) => {
      await tx.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, 'Pessoa fictícia']);
      await tx.query('INSERT INTO local_identity(owner_id) VALUES($1)', [owner]);
      await tx.query(
        "INSERT INTO workspace_revisions(owner_id,scope,revision) VALUES($1,'pessoal',1),($1,'profissional',0)",
        [owner],
      );
      await tx.query(
        "INSERT INTO projects(id,owner_id,scope,name,outcome,created_at,updated_at) VALUES($1,$2,'pessoal','Projeto preservado','Resultado existente','2026-12-01T10:00:00Z','2026-12-01T10:00:00Z')",
        [projectId, owner],
      );
      await tx.query(
        "INSERT INTO tasks(id,owner_id,scope,project_id,title,status,version,created_at,updated_at) VALUES($1,$2,'pessoal',$3,'Tarefa preservada','in_progress',2,'2026-12-01T10:00:00Z','2026-12-01T11:00:00Z')",
        [taskId, owner, projectId],
      );
      await tx.query(
        "INSERT INTO command_receipts(owner_id,scope,operation_id,request_hash,command_type,entity_id,revision,created_at,activity_id) VALUES($1,'pessoal',$2,$3,'task.progress',$4,1,'2026-12-01T11:00:00Z',$5)",
        [
          owner,
          operationId,
          createHash('sha256').update(JSON.stringify(command)).digest('hex'),
          taskId,
          activityId,
        ],
      );
      await tx.query(
        "INSERT INTO task_activity(id,owner_id,scope,project_id,task_id,operation_id,kind,note,created_at,updated_at,recorded_revision) VALUES($1,$2,'pessoal',$3,$4,$5,'progress',$6,'2026-12-01T11:00:00Z','2026-12-01T11:00:00Z',1)",
        [activityId, owner, projectId, taskId, operationId, command.note],
      );
      await tx.query(
        "INSERT INTO domain_events(id,owner_id,scope,operation_id,event_type,entity_id,project_id,revision,occurred_at) VALUES($1,$2,'pessoal',$3,'task.progress_recorded',$4,$5,1,'2026-12-01T11:00:00Z')",
        [randomUUID(), owner, operationId, taskId, projectId],
      );
    });
    const before = {
      references: [], referenceLinks: [], subjects: [], subjectProjects: [], studyPrograms: [],
      relations: [],
      completions: [],
      checklist: [],
      savedViews: [],
      recurrences: [],
      batches: [],
      stages: [],
      milestones: [],
      followups: [],
      revision: 1,
      projects: [
        {
          id: projectId,
          scope: 'pessoal',
          name: 'Projeto preservado',
          outcome: 'Resultado existente',
          criteria: '',
          description: '',
          lifecycle: 'planned',
          targetPrecision: 'none',
          targetValue: null,
          archivedAt: null,
          version: 1,
          position: 0,
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      tasks: [
        {
          ...emptyTaskPlan(),
          ...emptyTaskDetails(),
          studySubjectId: null,
          studyProgramId: null,
          studyOccurrenceDate: null,
          followupId: null,
          stageId: null,
          id: taskId,
          scope: 'pessoal',
          projectId,
          title: 'Tarefa preservada',
          status: 'in_progress',
          version: 2,
          position: 0,
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T11:00:00.000Z',
        },
      ],
      activities: [
        {
          id: activityId,
          taskId,
          projectId,
          scope: 'pessoal',
          kind: 'progress',
          note: command.note,
          version: 1,
          createdAt: '2026-12-01T11:00:00.000Z',
          updatedAt: '2026-12-01T11:00:00.000Z',
          source: 'user',
          actorId: 'user:local',
        },
      ],
    };
    await pg.close();
    originalClosed = true;
    const store = await createStore({ dataDir: directory });
    try {
      assert.deepEqual(await store.getState(owner, 'pessoal'), before);
      assert.equal((await store.execute(owner, { operationId, command })).receipt.replayed, true);
      await store.execute(
        owner,
        request({
          type: 'task.move',
          scope: 'pessoal',
          taskId,
          expectedVersion: 2,
          projectId: null,
          position: 0,
        }),
      );
      const after = await store.getState(owner, 'pessoal');
      assert.equal(after.activities[0].id, activityId);
      assert.equal(after.activities[0].projectId, null);
      assert.equal(after.activities[0].note, command.note);
      assert.equal(
        (await store.getReceipt(owner, 'pessoal', operationId))!.event.projectId,
        projectId,
      );
    } finally {
      await store.close();
    }
    const inspect = await PGlite.create(join(directory, 'postgres'));
    try {
      assert.equal(
        (await inspect.query<{ version: number }>('SELECT version FROM schema_version')).rows[0]
          .version,
        60,
      );
      await assert.rejects(
        inspect.query(
          "INSERT INTO tasks(id,owner_id,scope,project_id,title,created_at,updated_at,due_date) VALUES($1,$2,'pessoal',null,'Inválida',now(),now(),'2026-12-18')",
          [randomUUID(), randomUUID()],
        ),
        (error: unknown) => (error as { code: string }).code === '23503',
      );
      await assert.rejects(
        inspect.query("UPDATE task_activity SET scope='profissional' WHERE id=$1", [activityId]),
        (error: unknown) => (error as { code: string }).code === '23503',
      );
    } finally {
      await inspect.close();
    }
  } finally {
    if (!originalClosed) await pg.close();
    assert.equal(dirname(resolve(directory)), root);
    await rm(directory, { recursive: true, force: true });
  }
});
