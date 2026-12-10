import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { applyCurrentSchema } from './schema';
import test, { after, before } from 'node:test';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import type { Scope } from '@imperador/contracts';
import type { ProjectDepthCommand } from '../packages/contracts/src/project-depth';
import { DomainError, parseCommandRequest } from '@imperador/domain';
import { parseProjectDepth, projectTargetBoundary } from '../packages/domain/src/project-depth';
import {
  executeProjectDepth,
  previewStructure,
  readProjectReview,
} from '../apps/api/src/project-depth';
import { executeCommand, localUser } from '../apps/api/src/executor';

const now = '2030-02-04T12:00:00.000Z';
const migrations = [
  '001_initial',
  '002_dot_onboarding',
  '003_standalone_tasks',
  '004_task_planning',
  '005_deadlines_followups',
  '006_project_structure',
  '007_project_depth',
];
let db: PGlite;
before(async () => {
  db = await PGlite.create();
  await applyCurrentSchema(db);
});
after(async () => {
  await db?.close();
});
const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;
async function fixture() {
  const owner = randomUUID();
  await db.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, 'Projeto sintético']);
  await db.query(
    "INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')",
    [owner],
  );
  const project = async (scope: Scope = 'pessoal') => {
    const id = randomUUID();
    await db.query(
      'INSERT INTO projects(id,owner_id,scope,name,outcome,criteria,created_at,updated_at,position) VALUES($1,$2,$3,$4,$5,$6,$7,$7,0)',
      [id, owner, scope, 'Projeto de teste', 'Resultado demonstrável', 'Critério verificável', now],
    );
    return id;
  };
  const version = async (id: string) =>
    (
      await db.query<{ version: number }>(
        'SELECT version FROM projects WHERE owner_id=$1 AND id=$2',
        [owner, id],
      )
    ).rows[0].version;
  const revision = async () =>
    (
      await db.query<{ revision: number }>(
        "SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope='pessoal'",
        [owner],
      )
    ).rows[0].revision;
  const run = async (command: ProjectDepthCommand) => {
    const parsed = parseProjectDepth(command)!;
    return db.transaction(async (tx) => {
      const current = (
        await tx.query<{ revision: number }>(
          'UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope=$2 RETURNING revision',
          [owner, command.scope],
        )
      ).rows[0].revision;
      return executeProjectDepth(tx, owner, parsed, now, current);
    });
  };
  const review = (id: string) => readProjectReview(db, owner, 'pessoal', id);
  const core = (command: unknown, operationId = randomUUID()) =>
    db.transaction((tx) =>
      executeCommand(
        tx,
        owner,
        parseCommandRequest({ operationId, command }),
        localUser,
        new Date(now),
      ),
    );
  const stage = async (projectId: string, name = 'Preparação', position = 0) => {
    const id = randomUUID();
    await db.query(
      "INSERT INTO project_stages(id,owner_id,scope,project_id,name,position,created_at,updated_at) VALUES($1,$2,'pessoal',$3,$4,$5,$6,$6)",
      [id, owner, projectId, name, position, now],
    );
    return id;
  };
  const milestone = async (projectId: string) => {
    const id = randomUUID();
    await db.query(
      "INSERT INTO project_milestones(id,owner_id,scope,project_id,title,criteria,evidence,status,due_date,created_at,updated_at) VALUES($1,$2,'pessoal',$3,'Entrega','Resultado revisado','Evidência anterior','achieved','2030-04-01',$4,$4)",
      [id, owner, projectId, now],
    );
    return id;
  };
  return { owner, project, version, revision, run, core, review, stage, milestone };
}

test('metas: precisão real, datas inválidas e contrato fechado de operação', () => {
  assert.equal(projectTargetBoundary('month', '2032-02'), '2032-02-29');
  assert.equal(projectTargetBoundary('month', '2100-02'), '2100-02-28');
  assert.equal(projectTargetBoundary('year', '2030'), '2030-12-31');
  assert.equal(projectTargetBoundary('none', null), null);
  for (const [precision, value] of [
    ['day', '2030-02-30'],
    ['month', '2030-13'],
    ['year', '0000'],
    ['none', '2030'],
    ['day', null],
  ] as const)
    assert.throws(() => projectTargetBoundary(precision, value), code('VALIDATION_ERROR'));
  const configure = {
    type: 'project.configure',
    scope: 'pessoal',
    projectId: randomUUID(),
    expectedVersion: 1,
    criteria: 'Critério',
    description: '',
    lifecycle: 'planned',
    targetPrecision: 'month',
    targetValue: '2030-02',
  };
  assert.deepEqual(parseProjectDepth(configure), configure);
  assert.throws(() => parseProjectDepth({ ...configure, source: 'dot' }), code('VALIDATION_ERROR'));
  assert.throws(
    () => parseProjectDepth({ ...configure, lifecycle: 'completed' }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () => parseProjectDepth({ ...configure, lifecycle: ['planned'] }),
    code('VALIDATION_ERROR'),
  );
  assert.throws(
    () => parseProjectDepth({ ...configure, targetPrecision: ['month'] }),
    code('VALIDATION_ERROR'),
  );
  assert.equal(parseProjectDepth({ ...configure, type: ['project.configure'] }), null);
  assert.throws(
    () => parseProjectDepth({ ...configure, targetValue: null }),
    code('VALIDATION_ERROR'),
  );
  assert.equal(parseProjectDepth({ type: 'project.create' }), null);
});

test('conclusão revisada: mudança concorrente, pendências e meta; reabertura conserva evidência', async () => {
  const f = await fixture(),
    p = await f.project(),
    taskId = randomUUID();
  await f.run({
    type: 'project.configure',
    scope: 'pessoal',
    projectId: p,
    expectedVersion: 1,
    criteria: 'Resultado confirmado',
    description: 'Contexto discreto',
    lifecycle: 'active',
    targetPrecision: 'month',
    targetValue: '2030-02',
  });
  await db.query(
    "INSERT INTO tasks(id,owner_id,scope,project_id,title,status,due_date,created_at,updated_at,position) VALUES($1,$2,'pessoal',$3,'Ação sintética','open','2030-03-01',$4,$4,0)",
    [taskId, f.owner, p, now],
  );
  let review = await f.review(p);
  const complete = () =>
    ({
      type: 'project.complete',
      scope: 'pessoal',
      projectId: p,
      expectedVersion: review.projectVersion,
      reviewRevision: review.revision,
      criteriaChecked: true,
      evidence: 'Resultado verificado na amostra',
      acknowledgePending: false,
    }) as const;
  assert.deepEqual(review.pending, { tasks: 1, milestones: 0, dependencies: 0 });
  assert.equal(review.targetBoundary, '2030-02-28');
  assert.equal(review.outsideTarget.length, 1);
  await assert.rejects(f.run(complete()), code('DEPENDENCY_CONFLICT'));
  assert.equal(await f.revision(), review.revision);
  await db.transaction(async (tx) => {
    await tx.query("UPDATE tasks SET status='completed',version=version+1 WHERE id=$1", [taskId]);
    await tx.query(
      "UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal'",
      [f.owner],
    );
  });
  await assert.rejects(
    f.run({ ...complete(), acknowledgePending: true }),
    code('VERSION_CONFLICT'),
  );
  review = await f.review(p);
  assert.equal(review.pending.tasks, 0);
  await assert.rejects(f.run(complete()), code('DEPENDENCY_CONFLICT'));
  await assert.rejects(
    f.run({ ...complete(), criteriaChecked: false, acknowledgePending: true }),
    code('VALIDATION_ERROR'),
  );
  const done = await f.run({ ...complete(), acknowledgePending: true });
  assert.equal(done.eventType, 'project.completed');
  assert.equal((done.after.outsideTarget as unknown[]).length, 1);
  const completed = await f.review(p);
  assert.equal(completed.lifecycle, 'completed');
  assert.equal(completed.completion!.criteria, 'Resultado confirmado');
  assert.equal(completed.completion!.evidence, 'Resultado verificado na amostra');
  await assert.rejects(
    f.run({
      type: 'project.configure',
      scope: 'pessoal',
      projectId: p,
      expectedVersion: completed.projectVersion,
      criteria: 'Mudança',
      description: '',
      lifecycle: 'active',
      targetPrecision: 'none',
      targetValue: null,
    }),
    code('INVALID_STATE'),
  );
  await f.run({
    type: 'project.reopen',
    scope: 'pessoal',
    projectId: p,
    expectedVersion: completed.projectVersion,
  });
  const reopened = await f.review(p);
  assert.equal(reopened.lifecycle, 'active');
  assert.deepEqual(reopened.completion, completed.completion);
  assert.equal(
    (await db.query<{ status: string }>('SELECT status FROM tasks WHERE id=$1', [taskId])).rows[0]
      .status,
    'completed',
  );
});

test('relações: ciclos por tipo, duplicata inversa, isolamento e arquivo sem cascata', async () => {
  const f = await fixture(),
    a = await f.project(),
    b = await f.project(),
    c = await f.project(),
    foreign = await f.project('profissional');
  const relate = async (
    from: string,
    to: string,
    type: 'depends_on' | 'parent_of' | 'related_to',
  ) =>
    f.run({
      type: 'project.relation.create',
      scope: 'pessoal',
      projectId: from,
      toProjectId: to,
      expectedVersion: await f.version(from),
      relationType: type,
    });
  await relate(a, b, 'depends_on');
  await relate(b, c, 'depends_on');
  await assert.rejects(relate(c, a, 'depends_on'), code('DEPENDENCY_CONFLICT'));
  await relate(a, b, 'parent_of');
  await relate(b, c, 'parent_of');
  await assert.rejects(relate(c, a, 'parent_of'), code('DEPENDENCY_CONFLICT'));
  const parentOnly = await f.project(),
    child = await f.project();
  await relate(parentOnly, child, 'parent_of');
  await relate(child, parentOnly, 'depends_on');
  assert.equal((await f.review(parentOnly)).pending.dependencies, 0);
  assert.equal((await f.review(child)).pending.dependencies, 1);
  const related = await relate(a, b, 'related_to');
  await assert.rejects(relate(b, a, 'related_to'), code('DEPENDENCY_CONFLICT'));
  await assert.rejects(relate(a, a, 'related_to'), code('DEPENDENCY_CONFLICT'));
  await assert.rejects(relate(a, foreign, 'related_to'), code('NOT_FOUND'));
  const other = await fixture(),
    otherProject = await other.project();
  await assert.rejects(relate(a, otherProject, 'related_to'), code('NOT_FOUND'));
  await assert.rejects(
    f.run({
      type: 'project.relation.delete',
      scope: 'pessoal',
      relationId: related.entityId,
      expectedVersion: 2,
    }),
    code('VERSION_CONFLICT'),
  );
  await f.run({
    type: 'project.relation.delete',
    scope: 'pessoal',
    relationId: related.entityId,
    expectedVersion: 1,
  });
  const cReview = await f.review(c);
  await f.run({
    type: 'project.complete',
    scope: 'pessoal',
    projectId: c,
    expectedVersion: cReview.projectVersion,
    reviewRevision: cReview.revision,
    criteriaChecked: true,
    evidence: 'Pré-requisito verificado',
    acknowledgePending: false,
  });
  assert.equal((await f.review(b)).pending.dependencies, 0);
  const stage = await f.stage(c),
    milestone = await f.milestone(c);
  const previous = await db.query(
    'SELECT id,status,evidence,due_date FROM project_milestones WHERE id=$1',
    [milestone],
  );
  let r = await f.review(c);
  assert.equal(r.dependents[0].projectId, b);
  await f.run({
    type: 'project.archive',
    scope: 'pessoal',
    projectId: c,
    expectedVersion: r.projectVersion,
    reviewRevision: r.revision,
  });
  r = await f.review(c);
  assert.equal(r.lifecycle, 'completed');
  assert.equal(r.archivedAt, now);
  assert.equal((await f.review(b)).pending.dependencies, 1);
  assert.deepEqual(
    (
      await db.query('SELECT id,status,evidence,due_date FROM project_milestones WHERE id=$1', [
        milestone,
      ])
    ).rows,
    previous.rows,
  );
  assert.equal(
    (await db.query('SELECT id FROM project_stages WHERE id=$1 AND deleted_at IS NULL', [stage]))
      .rows.length,
    1,
  );
  await assert.rejects(
    f.run({
      type: 'project.reopen',
      scope: 'pessoal',
      projectId: c,
      expectedVersion: r.projectVersion,
    }),
    code('INVALID_STATE'),
  );
  await f.run({
    type: 'project.restore',
    scope: 'pessoal',
    projectId: c,
    expectedVersion: r.projectVersion,
  });
  assert.equal((await f.review(c)).lifecycle, 'completed');
  assert.equal((await f.review(b)).pending.dependencies, 0);
});

test('reutilização revisada: IDs novos, somente etapas/marcos; falha não deixa cópia parcial', async () => {
  const f = await fixture(),
    source = await f.project(),
    target = await f.project(),
    first = await f.stage(source, 'Primeiro', 0),
    second = await f.stage(source, 'Segundo', 1),
    milestone = await f.milestone(source);
  await f.stage(target, 'Já existente', 0);
  const sourceRows = await db.query('SELECT * FROM project_milestones WHERE project_id=$1', [
    source,
  ]);
  const preview = await previewStructure(db, f.owner, 'pessoal', source);
  const command: ProjectDepthCommand = {
    type: 'project.structure.apply',
    scope: 'pessoal',
    projectId: target,
    expectedVersion: 1,
    sourceProjectId: source,
    reviewRevision: preview.revision,
    stageIds: [second, first],
    milestoneIds: [milestone],
  };
  await assert.rejects(
    db.transaction(async (tx) => {
      const revision = (
        await tx.query<{ revision: number }>(
          "UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal' RETURNING revision",
          [f.owner],
        )
      ).rows[0].revision;
      const failing = {
        query: async (sql: string, params?: unknown[]) => {
          if (sql.startsWith('INSERT INTO project_milestones'))
            throw new Error('Falha sintética de persistência');
          return tx.query(sql, params);
        },
      } as unknown as Transaction;
      return executeProjectDepth(failing, f.owner, command, now, revision);
    }),
    /Falha sintética/,
  );
  assert.equal(await f.revision(), preview.revision);
  assert.equal(
    (await db.query('SELECT id FROM project_stages WHERE project_id=$1', [target])).rows.length,
    1,
  );
  const applied = await f.run(command);
  assert.equal(applied.eventType, 'project.structure_applied');
  const copiedStages = (
    await db.query<{ id: string; name: string }>(
      'SELECT id,name FROM project_stages WHERE project_id=$1 ORDER BY position',
      [target],
    )
  ).rows;
  assert.deepEqual(
    copiedStages.map((row) => row.name),
    ['Já existente', 'Primeiro', 'Segundo'],
  );
  const sourceStageIds = new Set<string>([first, second]);
  assert.ok(copiedStages.every((row) => !sourceStageIds.has(row.id)));
  const copied = (
    await db.query<{
      id: string;
      status: string;
      due_date: null;
      evidence: string;
      criteria: string;
    }>('SELECT id,status,due_date,evidence,criteria FROM project_milestones WHERE project_id=$1', [
      target,
    ])
  ).rows[0];
  assert.notEqual(copied.id, milestone);
  assert.deepEqual(
    {
      status: copied.status,
      due: copied.due_date,
      evidence: copied.evidence,
      criteria: copied.criteria,
    },
    { status: 'pending', due: null, evidence: '', criteria: 'Resultado revisado' },
  );
  assert.deepEqual(
    (await db.query('SELECT * FROM project_milestones WHERE project_id=$1', [source])).rows,
    sourceRows.rows,
  );
  assert.equal(
    (await db.query('SELECT id FROM tasks WHERE project_id=$1', [target])).rows.length,
    0,
  );
  await assert.rejects(
    f.run({ ...command, expectedVersion: await f.version(target) }),
    code('VERSION_CONFLICT'),
  );
  await assert.rejects(
    f.run({
      ...command,
      expectedVersion: await f.version(target),
      reviewRevision: await f.revision(),
      stageIds: [copiedStages[0].id],
    }),
    code('NOT_FOUND'),
  );
  assert.throws(
    () => parseProjectDepth({ ...command, stageIds: [], milestoneIds: [] }),
    code('VALIDATION_ERROR'),
  );
});

test('executor comum: replay de estrutura ordena seleções e nunca duplica IDs após arquivo', async () => {
  const f = await fixture(),
    source = await f.project(),
    target = await f.project();
  const first = await f.stage(source, 'Primeira'),
    second = await f.stage(source, 'Segunda', 1),
    milestone = await f.milestone(source);
  const preview = await previewStructure(db, f.owner, 'pessoal', source);
  const operation = randomUUID();
  const command: ProjectDepthCommand = {
    type: 'project.structure.apply',
    scope: 'pessoal',
    projectId: target,
    expectedVersion: 1,
    sourceProjectId: source,
    reviewRevision: preview.revision,
    stageIds: [second, first],
    milestoneIds: [milestone],
  };
  const [initial, replay] = await Promise.all([
    f.core(command, operation),
    f.core({ ...command, stageIds: [first, second] }, operation),
  ]);
  assert.equal(initial.receipt.replayed, false);
  assert.equal(replay.receipt.replayed, true);
  assert.equal(replay.receipt.revision, initial.receipt.revision);
  assert.equal(
    (await db.query('SELECT id FROM project_stages WHERE project_id=$1', [target])).rows.length,
    2,
  );
  assert.equal(
    (await db.query('SELECT id FROM project_milestones WHERE project_id=$1', [target])).rows.length,
    1,
  );
  const review = await f.review(target);
  await f.core({
    type: 'project.archive',
    scope: 'pessoal',
    projectId: target,
    expectedVersion: review.projectVersion,
    reviewRevision: review.revision,
  });
  const repeated = await f.core(command, operation);
  assert.equal(repeated.receipt.replayed, true);
  assert.equal(repeated.receipt.revision, initial.receipt.revision);
  await assert.rejects(
    f.core({ ...command, stageIds: [first] }, operation),
    code('IDEMPOTENCY_CONFLICT'),
  );
  const audit = (
    await db.query<{ after_state: { createdStageIds: string[]; createdMilestoneIds: string[] } }>(
      'SELECT after_state FROM mutation_audit WHERE owner_id=$1 AND operation_id=$2',
      [f.owner, operation],
    )
  ).rows[0];
  assert.equal(audit.after_state.createdStageIds.length, 2);
  assert.equal(audit.after_state.createdMilestoneIds.length, 1);
});

test('executor comum: dependência de projeto bloqueia progresso e vínculo pode sair do alvo arquivado', async () => {
  const f = await fixture(),
    from = await f.project(),
    to = await f.project();
  const relation = await f.core({
    type: 'project.relation.create',
    scope: 'pessoal',
    projectId: from,
    toProjectId: to,
    expectedVersion: 1,
    relationType: 'depends_on',
  });
  const task = await f.core({
    type: 'task.create',
    scope: 'pessoal',
    projectId: from,
    title: 'Ação dependente',
    dueDate: '2030-02-20',
  });
  const progress = {
    type: 'task.progress',
    scope: 'pessoal',
    taskId: task.receipt.entityId,
    expectedVersion: 1,
    kind: 'progress',
    note: 'Registro sintético',
  };
  await assert.rejects(f.core(progress), code('DEPENDENCY_CONFLICT'));
  const review = await f.review(to);
  await f.core({
    type: 'project.archive',
    scope: 'pessoal',
    projectId: to,
    expectedVersion: review.projectVersion,
    reviewRevision: review.revision,
  });
  await assert.rejects(f.core(progress), code('DEPENDENCY_CONFLICT'));
  await f.core({
    type: 'project.relation.delete',
    scope: 'pessoal',
    relationId: relation.receipt.entityId,
    expectedVersion: 1,
  });
  const accepted = await f.core(progress);
  assert.equal(accepted.event.type, 'task.progress_recorded');
  assert.equal((await f.review(from)).pending.dependencies, 0);
});

test('prévia usa revisão anterior às leituras; alteração concorrente não troca o conteúdo aprovado', async () => {
  const f = await fixture(),
    source = await f.project(),
    target = await f.project(),
    stage = await f.stage(source, 'Nome revisado');
  let changed = false;
  const concurrent = {
    query: async (sql: string, params?: unknown[]) => {
      const result = await db.query(sql, params);
      if (!changed && sql.includes('FROM project_stages')) {
        changed = true;
        await db.transaction(async (tx) => {
          await tx.query('UPDATE project_stages SET name=$2,version=version+1 WHERE id=$1', [
            stage,
            'Nome novo',
          ]);
          await tx.query(
            "UPDATE workspace_revisions SET revision=revision+1 WHERE owner_id=$1 AND scope='pessoal'",
            [f.owner],
          );
        });
      }
      return result;
    },
  } as unknown as Pick<Transaction, 'query'>;
  const preview = await previewStructure(concurrent, f.owner, 'pessoal', source);
  assert.equal(preview.stages[0].name, 'Nome revisado');
  assert.equal(preview.revision, 0);
  assert.equal(await f.revision(), 1);
  await assert.rejects(
    f.run({
      type: 'project.structure.apply',
      scope: 'pessoal',
      projectId: target,
      expectedVersion: 1,
      sourceProjectId: source,
      reviewRevision: preview.revision,
      stageIds: [stage],
      milestoneIds: [],
    }),
    code('VERSION_CONFLICT'),
  );
  assert.equal(
    (await db.query('SELECT id FROM project_stages WHERE project_id=$1', [target])).rows.length,
    0,
  );
});

test('schema 7 preserva projeto/tarefa/recibo do schema 6 e rejeita metas inválidas', async () => {
  const old = await PGlite.create();
  try {
    for (const migration of migrations.slice(0, -1))
      await old.exec(
        await readFile(new URL(`../database/${migration}.sql`, import.meta.url), 'utf8'),
      );
    const owner = randomUUID(),
      project = randomUUID(),
      task = randomUUID(),
      operation = randomUUID();
    await old.query('INSERT INTO owners(id,name) VALUES($1,$2)', [owner, 'Evolução sintética']);
    await old.query(
      "INSERT INTO workspace_revisions(owner_id,scope,revision) VALUES($1,'pessoal',1)",
      [owner],
    );
    await old.query(
      "INSERT INTO projects(id,owner_id,scope,name,outcome,created_at,updated_at,position) VALUES($1,$2,'pessoal','Projeto preservado','Resultado',$3,$3,0)",
      [project, owner, now],
    );
    await old.query(
      "INSERT INTO tasks(id,owner_id,scope,project_id,title,due_date,created_at,updated_at,position) VALUES($1,$2,'pessoal',$3,'Tarefa preservada','2030-02-20',$4,$4,0)",
      [task, owner, project, now],
    );
    await old.query(
      "INSERT INTO command_receipts(owner_id,scope,operation_id,request_hash,command_type,entity_id,revision,created_at,source,actor_id) VALUES($1,'pessoal',$2,$3,'project.create',$4,1,$5,'user','user:local')",
      [owner, operation, 'a'.repeat(64), project, now],
    );
    const originalTasks = (await old.query('SELECT * FROM tasks')).rows,
      originalReceipts = (await old.query('SELECT * FROM command_receipts')).rows;
    await old.transaction((tx) => tx.exec('' + requireMigration));
    assert.deepEqual((await old.query('SELECT * FROM tasks')).rows, originalTasks);
    assert.deepEqual((await old.query('SELECT * FROM command_receipts')).rows, originalReceipts);
    const evolved = (
      await old.query<{
        id: string;
        name: string;
        lifecycle: string;
        target_value: null;
        archived_at: null;
      }>('SELECT id,name,lifecycle,target_value,archived_at FROM projects')
    ).rows[0];
    assert.deepEqual(evolved, {
      id: project,
      name: 'Projeto preservado',
      lifecycle: 'planned',
      target_value: null,
      archived_at: null,
    });
    await assert.rejects(
      old.query(
        "UPDATE projects SET target_precision='day',target_value='2030-02-30' WHERE id=$1",
        [project],
      ),
    );
    await assert.rejects(
      old.query("UPDATE projects SET target_precision='month',target_value=NULL WHERE id=$1", [
        project,
      ]),
      (e: unknown) => (e as { code: string }).code === '23514',
    );
    await old.query("UPDATE projects SET target_precision='year',target_value='2030' WHERE id=$1", [
      project,
    ]);
    assert.equal(
      (await old.query<{ version: number }>('SELECT version FROM schema_version')).rows[0].version,
      7,
    );
  } finally {
    await old.close();
  }
});
const requireMigration = await readFile(
  new URL('../database/007_project_depth.sql', import.meta.url),
  'utf8',
);
