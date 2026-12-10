import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command, Followup, Task } from '@imperador/contracts';
import { DomainError, emptyTaskPlan, nextCheckDay, profileDay, isRestDay, referenceSchedulingPolicy } from '@imperador/domain';
import { createStore } from '../apps/api/src/store';
const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;
async function fixture() {
  const root = await realpath(tmpdir());
  const dir = await mkdtemp(join(root, 'imperador-v1-followups-'));
  let now = new Date('2026-12-03T10:00:00Z');
  const store = await createStore({ dataDir: dir, clock: () => now });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(owner, { operationId, command });
  const state = () => store.getState(owner, 'pessoal');
  const create = async () =>
    (
      await run({
        type: 'followup.create',
        scope: 'pessoal',
        title: 'Retorno fictício',
        projectId: null,
        intervalDays: 3,
        nextCheckDate: '2026-12-04',
        externalDueDate: '2026-12-05',
      })
    ).receipt.entityId;
  const rule = async (id: string) => (await state()).followups.find((item) => item.id === id)!;
  const update = (row: Followup, patch: Partial<Followup>) =>
    run({
      type: 'followup.update',
      scope: 'pessoal',
      followupId: row.id,
      expectedVersion: row.version,
      title: row.title,
      projectId: row.projectId,
      intervalDays: row.intervalDays,
      nextCheckDate: row.nextCheckDate,
      externalDueDate: row.externalDueDate,
      status: row.status,
      ...patch,
    } as Command);
  const complete = (task: Task) =>
    run({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: task.id,
      expectedVersion: task.version,
      kind: 'complete',
      note: 'Consulta realizada na fixture.',
    });
  return {
    store,
    owner,
    run,
    state,
    create,
    rule,
    update,
    complete,
    setDay: (day: string) => {
      now = new Date(`${day}T12:00:00Z`);
    },
    async close() {
      await store.close();
      assert.equal(dirname(resolve(dir)), root);
      await rm(dir, { recursive: true, force: true });
    },
  };
}
test('datas: intervalo civil, fuso Madrid, descanso e limite do calendário', () => {
  assert.equal(profileDay(new Date('2026-12-03T23:30:00Z')), '2026-12-04');
  assert.equal(nextCheckDay('2026-03-27', 3), '2026-03-30');
  assert.equal(nextCheckDay('2028-02-27', 3), '2028-03-01');
  assert.equal(isRestDay(referenceSchedulingPolicy(), '2026-12-05'), true);
  assert.equal(isRestDay(referenceSchedulingPolicy(), '2026-12-07'), false);
  assert.equal(isRestDay(null, '2026-12-05'), false);
  assert.throws(() => nextCheckDay('9999-12-31', 3), code('VALIDATION_ERROR'));
});
test('prazo é opcional (TAR-01); data inexistente continua recusada sem registros parciais', async () => {
  const f = await fixture();
  try {
    for (const dueDate of ['2026-02-31'])
      await assert.rejects(
        f.run({
          type: 'task.create',
          scope: 'pessoal',
          projectId: null,
          title: 'Prazo obrigatório',
          ...(dueDate === undefined ? {} : { dueDate }),
        }),
        code('VALIDATION_ERROR'),
      );
    assert.equal((await f.state()).revision, 0);
    const result = await f.run({
      type: 'task.create',
      scope: 'pessoal',
      projectId: null,
      title: 'Com prazo',
      dueDate: '2026-12-05',
    });
    const task = (await f.state()).tasks[0];
    await f.run({
      type: 'task.configure',
      scope: 'pessoal',
      taskId: task.id,
      expectedVersion: task.version,
      ...emptyTaskPlan(),
    });
    assert.equal((await f.state()).tasks[0].dueDate, null, 'o prazo pode ser removido');
    for (const dueDate of [undefined, null])
      await f.run({
        type: 'task.create',
        scope: 'pessoal',
        projectId: null,
        title: 'Sem prazo',
        ...(dueDate === undefined ? {} : { dueDate }),
      });
    assert.equal(
      (await f.store.getReceipt(f.owner, 'pessoal', result.receipt.operationId))!.receipt.entityId,
      task.id,
    );
  } finally {
    await f.close();
  }
});
test('checagem automática: descanso, recuperação tardia, concorrência, origem e próximo intervalo', async () => {
  const f = await fixture();
  try {
    const id = await f.create();
    assert.equal((await f.state()).tasks.length, 0);
    // Descanso configurado (sábado e domingo): o domingo não gera checagem.
    await f.run({
      type: 'schedulingPolicy.save',
      scope: 'pessoal',
      expectedVersion: 0,
      policy: referenceSchedulingPolicy(),
    } as Command);
    f.setDay('2026-12-06');
    await f.store.reconcile();
    assert.equal((await f.state()).tasks.length, 0);
    f.setDay('2026-12-07');
    await f.store.reconcile();
    const reads = await Promise.all([f.state(), f.state(), f.state()]);
    assert.equal(new Set(reads.map((s) => s.tasks[0].id)).size, 1);
    let s = await f.state();
    assert.equal(s.tasks.length, 1);
    assert.equal(s.activities.length, 0);
    assert.equal(s.tasks[0].dueDate, '2026-12-07');
    assert.equal(s.tasks[0].estimateMinutes, null);
    assert.equal(s.followups[0].externalDueDate, '2026-12-05');
    const events = await f.store.getEvents(f.owner, 'pessoal');
    assert.equal(events.items.at(-1)!.actorId, 'automation:followup');
    let done = await f.complete(s.tasks[0]);
    s = await f.state();
    assert.equal(s.followups[0].nextCheckDate, '2026-12-10');
    assert.equal(s.followups[0].status, 'active');
    await f.run({
      type: 'task.reopen',
      scope: 'pessoal',
      taskId: s.tasks[0].id,
      expectedVersion: s.tasks[0].version,
    });
    assert.equal((await f.rule(id)).lastCheckedDate, null);
    done = await f.complete((await f.state()).tasks[0]);
    assert.equal(
      (await f.store.getReceipt(f.owner, 'pessoal', done.receipt.operationId))!.receipt.activityId,
      done.receipt.activityId,
    );
    f.setDay('2027-01-11');
    await f.store.reconcile();
    s = await f.state();
    assert.equal(s.tasks.length, 2);
    assert.equal(s.tasks.filter((t) => t.status !== 'completed').length, 1);
    assert.equal(s.tasks[1].dueDate, '2027-01-11');
    const prior = s.tasks.find((t) => t.id === done.receipt.entityId)!;
    await assert.rejects(
      f.run({
        type: 'task.reopen',
        scope: 'pessoal',
        taskId: prior.id,
        expectedVersion: prior.version,
      }),
      code('DEPENDENCY_CONFLICT'),
    );
    await assert.rejects(
      f.run({
        type: 'activity.delete',
        scope: 'pessoal',
        activityId: done.receipt.activityId!,
        expectedVersion: 1,
      }),
      code('DEPENDENCY_CONFLICT'),
    );
    await assert.rejects(
      f.update(await f.rule(id), { status: 'resolved' }),
      code('DEPENDENCY_CONFLICT'),
    );
    await f.complete(s.tasks.find((t) => t.status !== 'completed')!);
    await f.update(await f.rule(id), { status: 'resolved' });
    f.setDay('2027-03-01');
    assert.equal((await f.state()).tasks.length, 2);
  } finally {
    await f.close();
  }
});
test('pausa, exclusão e retomada não recriam uma checagem por surpresa nem atravessam âmbito', async () => {
  const f = await fixture();
  try {
    const id = await f.create();
    const before = await f.rule(id);
    const attempts = await Promise.allSettled([
      f.update(before, { status: 'paused' }),
      f.update(before, { intervalDays: 7 }),
    ]);
    assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
    f.setDay('2026-12-07');
    assert.equal((await f.state()).tasks.length, 0);
    await f.update(await f.rule(id), { status: 'active' });
    await f.store.reconcile();
    let s = await f.state();
    const task = s.tasks[0];
    await assert.rejects(
      f.run({
        type: 'followup.delete',
        scope: 'profissional',
        followupId: id,
        expectedVersion: s.followups[0].version,
      }),
      code('NOT_FOUND'),
    );
    await f.run({
      type: 'task.delete',
      scope: 'pessoal',
      taskId: task.id,
      expectedVersion: task.version,
    });
    s = await f.state();
    assert.equal(s.followups[0].status, 'paused');
    assert.equal(s.tasks.length, 0);
    await f.update(s.followups[0], { status: 'active' });
    await f.store.reconcile();
    s = await f.state();
    assert.equal(s.tasks.length, 1);
    assert.notEqual(s.tasks[0].id, task.id);
    await f.complete(s.tasks[0]);
    s = await f.state();
    assert.equal(s.followups[0].lastCheckedDate, '2026-12-07');
    await f.run({
      type: 'task.delete',
      scope: 'pessoal',
      taskId: s.tasks[0].id,
      expectedVersion: s.tasks[0].version,
    });
    s = await f.state();
    assert.equal(s.followups[0].lastCheckedDate, null);
    assert.equal(s.followups[0].status, 'paused');
    f.setDay('2026-12-10');
    await f.update(s.followups[0], { status: 'active' });
    await f.store.reconcile();
    s = await f.state();
    await f.complete(s.tasks[0]);
    await f.update(await f.rule(id), { status: 'resolved' });
    const final = await f.rule(id);
    await f.run({
      type: 'followup.delete',
      scope: 'pessoal',
      followupId: id,
      expectedVersion: final.version,
    });
    s = await f.state();
    assert.equal(s.followups.length, 0);
    assert.equal(s.tasks.length, 1);
    assert.equal(s.activities.length, 1);
  } finally {
    await f.close();
  }
});
test('banco V1 4→5 preserva tarefa sem prazo e recibo antigo, exige regularização e protege SQL direto', async () => {
  const root = await realpath(tmpdir()),
    dir = await mkdtemp(join(root, 'imperador-v1-deadline-upgrade-'));
  const pg = await PGlite.create(join(dir, 'postgres'));
  let closed = false;
  const owner = randomUUID(),
    id = randomUUID(),
    op = randomUUID(),
    event = randomUUID();
  const old = {
    type: 'task.create',
    scope: 'pessoal',
    projectId: null,
    title: 'Anterior sem prazo',
  };
  try {
    for (const name of [
      '001_initial',
      '002_dot_onboarding',
      '003_standalone_tasks',
      '004_task_planning',
    ])
      await pg.exec(await readFile(new URL(`../database/${name}.sql`, import.meta.url), 'utf8'));
    await pg.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, 'Fixture']);
    await pg.query('INSERT INTO local_identity(owner_id) VALUES($1)', [owner]);
    await pg.query(
      "INSERT INTO workspace_revisions(owner_id,scope,revision) VALUES($1,'pessoal',1),($1,'profissional',0)",
      [owner],
    );
    await pg.query(
      "INSERT INTO tasks(id,owner_id,scope,title,created_at,updated_at) VALUES($1,$2,'pessoal',$3,now(),now())",
      [id, owner, old.title],
    );
    await pg.query(
      "INSERT INTO command_receipts(owner_id,scope,operation_id,request_hash,command_type,entity_id,revision,created_at) VALUES($1,'pessoal',$2,$3,'task.create',$4,1,now())",
      [owner, op, createHash('sha256').update(JSON.stringify(old)).digest('hex'), id],
    );
    await pg.query(
      "INSERT INTO domain_events(id,owner_id,scope,operation_id,event_type,entity_id,revision,occurred_at) VALUES($1,$2,'pessoal',$3,'task.created',$4,1,now())",
      [event, owner, op, id],
    );
    await pg.close();
    closed = true;
    const store = await createStore({ dataDir: dir });
    try {
      assert.equal((await store.getState(owner, 'pessoal')).tasks[0].dueDate, null);
      assert.equal(
        (await store.execute(owner, { operationId: op, command: old })).receipt.replayed,
        true,
      );
      // TAR-01: a tarefa antiga sem prazo já pode ser executada, sem regularização obrigatória.
      await store.execute(owner, {
        operationId: randomUUID(),
        command: {
          type: 'task.configure',
          scope: 'pessoal',
          taskId: id,
          expectedVersion: 1,
          ...emptyTaskPlan(),
          dueDate: '2026-12-18',
        },
      });
      assert.equal((await store.getState(owner, 'pessoal')).tasks[0].id, id);
    } finally {
      await store.close();
    }
    const inspect = await PGlite.create(join(dir, 'postgres'));
    try {
      // TAR-01: o gatilho 005 foi removido pela migração 034; SQL direto também aceita tarefa sem prazo.
      await inspect.query(
        "INSERT INTO tasks(id,owner_id,scope,title,created_at,updated_at) VALUES($1,$2,'pessoal','Sem prazo',now(),now())",
        [randomUUID(), owner],
      );
      await inspect.query('UPDATE tasks SET due_date=NULL WHERE id=$1', [id]);
      const followupId = randomUUID();
      await inspect.query(
        "INSERT INTO followups(id,owner_id,scope,title,interval_days,next_check_date,source,created_at,updated_at) VALUES($1,$2,'pessoal','Regra sintética',3,'2026-12-18','user',now(),now())",
        [followupId, owner],
      );
      const insert =
        "INSERT INTO tasks(id,owner_id,scope,title,due_date,followup_id,followup_occurrence,followup_original_date,status,created_at,updated_at) VALUES($1,$2,'pessoal','Checagem sintética','2026-12-18',$3,$4,'2026-12-18',$5,now(),now())";
      await assert.rejects(
        inspect.query(insert, [randomUUID(), owner, followupId, null, 'open']),
        (e: unknown) => (e as { code: string }).code === '23514',
      );
      await inspect.query(insert, [randomUUID(), owner, followupId, 1, 'open']);
      await assert.rejects(
        inspect.query(insert, [randomUUID(), owner, followupId, 2, 'open']),
        (e: unknown) => (e as { code: string }).code === '23505',
      );
      await assert.rejects(
        inspect.query(insert, [randomUUID(), owner, followupId, 1, 'completed']),
        (e: unknown) => (e as { code: string }).code === '23505',
      );
    } finally {
      await inspect.close();
    }
  } finally {
    if (!closed) await pg.close();
    assert.equal(dirname(resolve(dir)), root);
    await rm(dir, { recursive: true, force: true });
  }
});
