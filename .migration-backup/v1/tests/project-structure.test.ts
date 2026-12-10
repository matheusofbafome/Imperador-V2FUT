import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { createStore } from '../apps/api/src/store';
const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;
async function fixture() {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-v1-structure-'));
  const store = await createStore({ dataDir: directory });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(owner, { operationId, command });
  const project = async (scope: 'pessoal' | 'profissional' = 'pessoal') =>
    (
      await run({
        type: 'project.create',
        scope,
        name: 'Pesquisa fictícia',
        outcome: 'Resultado verificável',
      })
    ).receipt.entityId;
  const stage = async (projectId: string, name = 'Preparação') =>
    (await run({ type: 'stage.create', scope: 'pessoal', projectId, name })).receipt.entityId;
  const task = async (projectId: string | null) =>
    (
      await run({
        type: 'task.create',
        scope: 'pessoal',
        projectId,
        title: 'Revisar uma fonte',
        dueDate: '2026-12-18',
      })
    ).receipt.entityId;
  const state = () => store.getState(owner, 'pessoal');
  return {
    store,
    owner,
    run,
    project,
    stage,
    task,
    state,
    async close() {
      await store.close();
      assert.equal(dirname(resolve(directory)), root);
      await rm(directory, { recursive: true, force: true });
    },
  };
}
test('etapas: ordenação e exclusão com destino preservam tarefa e histórico', async () => {
  const f = await fixture();
  try {
    const p = await f.project(),
      a = await f.stage(p),
      b = await f.stage(p, 'Entrega'),
      t = await f.task(p);
    await f.run({
      type: 'task.stage',
      scope: 'pessoal',
      taskId: t,
      expectedVersion: 1,
      stageId: a,
    });
    const progress = await f.run({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: t,
      expectedVersion: 2,
      kind: 'progress',
      note: 'Fonte consultada.',
    });
    await f.run({
      type: 'stage.reorder',
      scope: 'pessoal',
      stageId: b,
      expectedVersion: 1,
      position: 0,
    });
    let s = await f.state();
    assert.deepEqual(
      s.stages.map((x) => x.id),
      [b, a],
    );
    const current = s.stages.find((x) => x.id === a)!;
    await f.run({
      type: 'stage.delete',
      scope: 'pessoal',
      stageId: a,
      expectedVersion: current.version,
      destinationStageId: b,
    });
    s = await f.state();
    assert.equal(s.tasks[0].stageId, b);
    assert.equal(s.tasks[0].version, 4);
    assert.equal(s.activities[0].id, progress.receipt.activityId);
    assert.equal(s.activities[0].note, 'Fonte consultada.');
    await f.run({
      type: 'stage.delete',
      scope: 'pessoal',
      stageId: b,
      expectedVersion: s.stages[0].version,
      destinationStageId: null,
    });
    assert.equal((await f.state()).tasks[0].stageId, null);
    assert.equal((await f.state()).stages.length, 0);
  } finally {
    await f.close();
  }
});
test('etapas: isolamento, conflito e idempotência impedem referência cruzada', async () => {
  const f = await fixture();
  try {
    const p = await f.project(),
      q = await f.project(),
      a = await f.stage(p),
      b = await f.stage(q),
      t = await f.task(p);
    await assert.rejects(
      f.run({ type: 'task.stage', scope: 'pessoal', taskId: t, expectedVersion: 1, stageId: b }),
      code('DEPENDENCY_CONFLICT'),
    );
    await assert.rejects(
      f.run({
        type: 'stage.delete',
        scope: 'pessoal',
        stageId: a,
        expectedVersion: 1,
        destinationStageId: b,
      }),
      code('DEPENDENCY_CONFLICT'),
    );
    const work = await f.project('profissional');
    await assert.rejects(
      f.run({ type: 'stage.create', scope: 'pessoal', projectId: work, name: 'Inválida' }),
      code('NOT_FOUND'),
    );
    const op = randomUUID(),
      command: Command = {
        type: 'stage.update',
        scope: 'pessoal',
        stageId: a,
        expectedVersion: 1,
        name: 'Preparar',
      };
    assert.equal((await f.run(command, op)).receipt.replayed, false);
    assert.equal((await f.run(command, op)).receipt.replayed, true);
    await assert.rejects(f.run(command), code('VERSION_CONFLICT'));
    const race = await Promise.allSettled([
      f.run({ ...command, expectedVersion: 2, name: 'A' }),
      f.run({ ...command, expectedVersion: 2, name: 'B' }),
    ]);
    assert.equal(race.filter((x) => x.status === 'fulfilled').length, 1);
    const preview = (await f.state()).stages.find((stage) => stage.id === a)!;
    await f.run({
      type: 'task.stage',
      scope: 'pessoal',
      taskId: t,
      expectedVersion: 1,
      stageId: a,
    });
    await assert.rejects(
      f.run({
        type: 'stage.delete',
        scope: 'pessoal',
        stageId: a,
        expectedVersion: preview.version,
        destinationStageId: null,
      }),
      code('VERSION_CONFLICT'),
    );
    assert.equal((await f.state()).tasks[0].stageId, a);
    await f.run({
      type: 'task.move',
      scope: 'pessoal',
      taskId: t,
      expectedVersion: 2,
      projectId: null,
      position: 0,
    });
    assert.equal((await f.state()).tasks[0].stageId, null);
    assert.equal(
      (await f.state()).stages.find((stage) => stage.id === a)!.version,
      preview.version + 2,
    );
    await assert.rejects(
      f.run({ type: 'task.stage', scope: 'pessoal', taskId: t, expectedVersion: 3, stageId: a }),
      code('DEPENDENCY_CONFLICT'),
    );
  } finally {
    await f.close();
  }
});
test('marcos: critério e evidência comprovam resultado, sem concluir projeto ou tarefa', async () => {
  const f = await fixture();
  try {
    const p = await f.project(),
      t = await f.task(p);
    const m = (
      await f.run({
        type: 'milestone.create',
        scope: 'pessoal',
        projectId: p,
        title: 'Revisão aprovada',
        criteria: '',
        dueDate: null,
      })
    ).receipt.entityId;
    const change: Command = {
      type: 'milestone.update',
      scope: 'pessoal',
      milestoneId: m,
      expectedVersion: 1,
      title: 'Revisão aprovada',
      criteria: '',
      dueDate: '2026-12-18',
      evidence: '',
      status: 'achieved',
    };
    await assert.rejects(f.run(change), code('VALIDATION_ERROR'));
    await assert.rejects(
      f.run({ ...change, criteria: 'Duas fontes revisadas' }),
      code('VALIDATION_ERROR'),
    );
    const result = await f.run({
      ...change,
      criteria: 'Duas fontes revisadas',
      evidence: 'Revisão registrada.',
    });
    let s = await f.state();
    assert.equal(s.milestones[0].status, 'achieved');
    assert.equal(s.tasks.find((x) => x.id === t)!.status, 'open');
    assert.equal(s.projects[0].version, 1);
    assert.equal(s.activities.length, 0);
    assert.equal(
      (await f.store.getReceipt(f.owner, 'pessoal', result.receipt.operationId))!.receipt.source,
      'user',
    );
    await f.run({
      ...change,
      expectedVersion: 2,
      status: 'pending',
      criteria: 'Duas fontes revisadas',
      evidence: 'Revisão em correção.',
    });
    s = await f.state();
    assert.equal(s.milestones[0].version, 3);
    assert.equal(s.milestones[0].evidence, 'Revisão em correção.');
    await f.run({ type: 'milestone.delete', scope: 'pessoal', milestoneId: m, expectedVersion: 3 });
    assert.equal((await f.state()).milestones.length, 0);
  } finally {
    await f.close();
  }
});
test('projeto com etapas ou marcos exige resolver vínculos antes da exclusão', async () => {
  const f = await fixture();
  try {
    const p = await f.project(),
      a = await f.stage(p);
    await assert.rejects(
      f.run({ type: 'project.delete', scope: 'pessoal', projectId: p, expectedVersion: 1 }),
      code('DEPENDENCY_CONFLICT'),
    );
    await f.run({
      type: 'stage.delete',
      scope: 'pessoal',
      stageId: a,
      expectedVersion: 1,
      destinationStageId: null,
    });
    const m = (
      await f.run({
        type: 'milestone.create',
        scope: 'pessoal',
        projectId: p,
        title: 'Resultado',
        criteria: 'Critério',
        dueDate: null,
      })
    ).receipt.entityId;
    await assert.rejects(
      f.run({ type: 'project.delete', scope: 'pessoal', projectId: p, expectedVersion: 1 }),
      code('DEPENDENCY_CONFLICT'),
    );
    await f.run({ type: 'milestone.delete', scope: 'pessoal', milestoneId: m, expectedVersion: 1 });
    await f.run({ type: 'project.delete', scope: 'pessoal', projectId: p, expectedVersion: 1 });
    assert.equal((await f.state()).projects.length, 0);
  } finally {
    await f.close();
  }
});
test('evolução V1 5→6 preserva prazos e força a integridade de etapa no PostgreSQL', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-v1-structure-upgrade-'));
  const pg = await PGlite.create(join(directory, 'postgres'));
  let closed = false;
  const owner = randomUUID(),
    p = randomUUID(),
    q = randomUUID(),
    t = randomUUID(),
    a = randomUUID();
  try {
    for (const name of [
      '001_initial',
      '002_dot_onboarding',
      '003_standalone_tasks',
      '004_task_planning',
      '005_deadlines_followups',
    ])
      await pg.exec(await readFile(new URL(`../database/${name}.sql`, import.meta.url), 'utf8'));
    await pg.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, 'Fixture']);
    await pg.query('INSERT INTO local_identity(owner_id) VALUES($1)', [owner]);
    await pg.query(
      "INSERT INTO workspace_revisions(owner_id,scope,revision) VALUES($1,'pessoal',0),($1,'profissional',0)",
      [owner],
    );
    await pg.query(
      "INSERT INTO projects(id,owner_id,scope,name,outcome,created_at,updated_at) VALUES($1,$3,'pessoal','P','Resultado',now(),now()),($2,$3,'pessoal','Q','Resultado',now(),now())",
      [p, q, owner],
    );
    await pg.query(
      "INSERT INTO tasks(id,owner_id,scope,project_id,title,due_date,created_at,updated_at) VALUES($1,$2,'pessoal',$3,'Tarefa','2026-12-18',now(),now())",
      [t, owner, p],
    );
    await pg.close();
    closed = true;
    const store = await createStore({ dataDir: directory });
    try {
      const s = await store.getState(owner, 'pessoal');
      assert.equal(s.tasks[0].dueDate, '2026-12-18');
      assert.equal(s.tasks[0].stageId, null);
      assert.deepEqual(s.stages, []);
      assert.deepEqual(s.milestones, []);
    } finally {
      await store.close();
    }
    const inspect = await PGlite.create(join(directory, 'postgres'));
    try {
      await inspect.query(
        "INSERT INTO project_stages(id,owner_id,scope,project_id,name,position,created_at,updated_at) VALUES($1,$2,'pessoal',$3,'Etapa',0,now(),now())",
        [a, owner, q],
      );
      await assert.rejects(
        inspect.query('UPDATE tasks SET stage_id=$1 WHERE id=$2', [a, t]),
        (e: unknown) => (e as { code: string }).code === '23503',
      );
      await assert.rejects(
        inspect.query('UPDATE tasks SET project_id=NULL,stage_id=$1 WHERE id=$2', [a, t]),
        (e: unknown) => (e as { code: string }).code === '23514',
      );
    } finally {
      await inspect.close();
    }
  } finally {
    if (!closed) await pg.close();
    assert.equal(dirname(resolve(directory)), root);
    await rm(directory, { recursive: true, force: true });
  }
});
