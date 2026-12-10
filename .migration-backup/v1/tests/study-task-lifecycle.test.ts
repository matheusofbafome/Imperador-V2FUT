import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { Command } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { createStore } from '../apps/api/src/store';
import { PGlite } from '@electric-sql/pglite';

const conflict = (error: unknown) =>
  error instanceof DomainError &&
  ['DEPENDENCY_CONFLICT', 'INVALID_STATE', 'VERSION_CONFLICT'].includes(error.code);
async function fixture() {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-study-cycle-'));
  let date = new Date('2026-12-03T10:00:00Z');
  const store = await createStore({ dataDir: directory, clock: () => date });
  const owner = store.owner.id;
  const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
  const state = () => store.getState(owner, 'pessoal');
  const task = async (id: string) => (await state()).tasks.find((item) => item.id === id)!;
  const program = async (id: string) =>
    (await state()).studyPrograms.find((item) => item.id === id)!;
  async function seed(withStage = false) {
    const projectId = (
      await run({
        type: 'project.create',
        scope: 'pessoal',
        name: 'Preparação fictícia',
        outcome: 'Resultado a verificar',
      })
    ).receipt.entityId;
    const stageId = withStage
      ? (await run({ type: 'stage.create', scope: 'pessoal', projectId, name: 'Etapa original' }))
          .receipt.entityId
      : null;
    const subjectId = (
      await run({
        type: 'subject.create',
        scope: 'pessoal',
        name: `Matéria ${randomUUID()}`,
        objective: 'Objetivo compartilhado original',
      })
    ).receipt.entityId;
    await run({
      type: 'subject.project.link',
      scope: 'pessoal',
      subjectId,
      expectedVersion: 1,
      projectId,
    });
    const programId = (
      await run({
        type: 'studyProgram.create',
        scope: 'pessoal',
        subjectId,
        projectId,
        stageId,
        title: 'Prática fictícia',
        goal: 'Uma entrega pequena',
        startDate: '2026-12-03',
        endDate: '2026-12-31',
        weekdays: [1, 2, 3, 4, 5],
        minutes: 25,
        time: null,
      })
    ).receipt.entityId;
    const created = await program(programId);
    assert.ok(created.activeTaskId);
    return { projectId, subjectId, programId, taskId: created.activeTaskId, stageId };
  }
  async function progress(id: string, kind: 'progress' | 'complete') {
    return run({
      type: 'task.progress',
      scope: 'pessoal',
      taskId: id,
      expectedVersion: (await task(id)).version,
      kind,
      note: kind === 'complete' ? 'Conclusão humana fictícia' : 'Relato parcial fictício',
    });
  }
  return {
    store,
    owner,
    directory,
    run,
    state,
    task,
    program,
    seed,
    progress,
    setDate: (value: string) => {
      date = new Date(value);
    },
    async close() {
      await store.close();
      assert.equal(dirname(resolve(directory)), root);
      assert.ok(basename(directory).startsWith('imperador-study-cycle-'));
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

test('prática mantém uma tarefa aberta; progresso não cria minutos e ocorrência posterior protege o histórico', async () => {
  const f = await fixture();
  try {
    const { taskId, programId, subjectId } = await f.seed();
    assert.equal((await f.task(taskId)).studySubjectId, subjectId);
    await f.progress(taskId, 'progress');
    assert.equal((await f.program(programId)).activeTaskId, taskId);
    assert.equal((await f.state()).tasks.length, 1);
    const completion = await f.progress(taskId, 'complete');
    f.setDate('2026-12-04T10:00:00Z');
    await f.store.reconcile();
    const next = await f.state();
    const current = next.studyPrograms.find((item) => item.id === programId)!;
    assert.ok(current.activeTaskId);
    assert.notEqual(current.activeTaskId, taskId);
    assert.equal(
      next.tasks.filter(
        (item) =>
          item.studyProgramId === programId &&
          !['completed', 'cancelled'].includes(item.status) &&
          !item.archivedAt,
      ).length,
      1,
    );
    assert.equal(next.activities.length, 2);
    assert.equal((await f.state()).tasks.length, next.tasks.length);
    await assert.rejects(
      f.run({
        type: 'task.reopen',
        scope: 'pessoal',
        taskId,
        expectedVersion: (await f.task(taskId)).version,
      }),
      conflict,
    );
    await assert.rejects(
      f.run({
        type: 'activity.delete',
        scope: 'pessoal',
        activityId: completion.receipt.activityId!,
        expectedVersion: 1,
      }),
      conflict,
    );
    assert.deepEqual(await f.state(), next);
  } finally {
    await f.close();
  }
});

test('cancelar ou arquivar a prática pausa a regra; restauração não retoma o gerador por inferência', async () => {
  const f = await fixture();
  try {
    const { taskId, programId } = await f.seed();
    await f.run({
      type: 'task.state',
      scope: 'pessoal',
      taskId,
      expectedVersion: (await f.task(taskId)).version,
      status: 'cancelled',
      waitingReason: '',
    });
    assert.equal((await f.program(programId)).status, 'paused');
    f.setDate('2026-12-21T10:00:00Z');
    assert.equal((await f.state()).tasks.length, 1);
    await f.run({
      type: 'task.state',
      scope: 'pessoal',
      taskId,
      expectedVersion: (await f.task(taskId)).version,
      status: 'open',
      waitingReason: '',
    });
    assert.equal((await f.program(programId)).status, 'paused');
    await f.run({
      type: 'task.archive',
      scope: 'pessoal',
      taskId,
      expectedVersion: (await f.task(taskId)).version,
    });
    await f.run({
      type: 'task.restore',
      scope: 'pessoal',
      taskId,
      expectedVersion: (await f.task(taskId)).version,
    });
    assert.equal((await f.program(programId)).status, 'paused');
    assert.equal((await f.state()).tasks.length, 1);
    assert.equal((await f.state()).activities.length, 0);
  } finally {
    await f.close();
  }
});

test('lote e Desfazer incluem a situação do programa e recusam sobrescrever edição posterior da regra', async () => {
  const f = await fixture();
  try {
    const { taskId, programId } = await f.seed();
    const batch = await f.run({
      type: 'task.batch',
      scope: 'pessoal',
      items: [{ taskId, expectedVersion: (await f.task(taskId)).version }],
      patch: { status: 'cancelled' },
    });
    assert.equal((await f.program(programId)).status, 'paused');
    await f.run({
      type: 'task.batch.undo',
      scope: 'pessoal',
      batchId: batch.receipt.entityId,
      expectedVersion: 1,
    });
    assert.equal((await f.task(taskId)).status, 'open');
    assert.equal((await f.program(programId)).status, 'active');
    assert.equal((await f.program(programId)).activeTaskId, taskId);
    const second = await f.run({
      type: 'task.batch',
      scope: 'pessoal',
      items: [{ taskId, expectedVersion: (await f.task(taskId)).version }],
      patch: { status: 'cancelled' },
    });
    const current = await f.program(programId);
    await f.run({
      type: 'studyProgram.update',
      scope: 'pessoal',
      programId,
      expectedVersion: current.version,
      title: 'Prática revisada depois do lote',
      subjectId: current.subjectId,
      projectId: current.projectId,
      stageId: current.stageId,
      goal: current.goal,
      startDate: current.startDate,
      endDate: current.endDate,
      weekdays: current.weekdays,
      minutes: current.minutes,
      time: current.time,
    });
    const before = await f.state();
    await assert.rejects(
      f.run({
        type: 'task.batch.undo',
        scope: 'pessoal',
        batchId: second.receipt.entityId,
        expectedVersion: 1,
      }),
      conflict,
    );
    assert.deepEqual(await f.state(), before);
  } finally {
    await f.close();
  }
});

test('matéria compartilhada não muda de objetivo; movimento exige vínculo compatível e programa conserva sua origem', async () => {
  const f = await fixture();
  try {
    const { taskId, programId, subjectId } = await f.seed();
    const projectId = (
      await f.run({
        type: 'project.create',
        scope: 'pessoal',
        name: 'Segundo objetivo fictício',
        outcome: 'Outro resultado',
      })
    ).receipt.entityId;
    const standalone = (
      await f.run({
        type: 'task.create',
        scope: 'pessoal',
        projectId: null,
        title: 'Leitura avulsa',
        dueDate: '2026-12-18',
      })
    ).receipt.entityId;
    await f.run({
      type: 'task.study',
      scope: 'pessoal',
      taskId: standalone,
      expectedVersion: 1,
      subjectId,
    });
    await assert.rejects(
      f.run({
        type: 'task.move',
        scope: 'pessoal',
        taskId: standalone,
        expectedVersion: (await f.task(standalone)).version,
        projectId,
        position: 0,
      }),
      conflict,
    );
    const subject = (await f.state()).subjects.find((item) => item.id === subjectId)!;
    await f.run({
      type: 'subject.project.link',
      scope: 'pessoal',
      subjectId,
      expectedVersion: subject.version,
      projectId,
    });
    await f.run({
      type: 'task.move',
      scope: 'pessoal',
      taskId: standalone,
      expectedVersion: (await f.task(standalone)).version,
      projectId,
      position: 0,
    });
    assert.equal((await f.task(standalone)).studySubjectId, subjectId);
    assert.equal(
      (await f.state()).subjects.find((item) => item.id === subjectId)!.objective,
      'Objetivo compartilhado original',
    );
    await assert.rejects(
      f.run({
        type: 'task.move',
        scope: 'pessoal',
        taskId,
        expectedVersion: (await f.task(taskId)).version,
        projectId,
        position: 1,
      }),
      conflict,
    );
    assert.equal((await f.task(taskId)).studyProgramId, programId);
  } finally {
    await f.close();
  }
});

test('auditoria da tarefa inclui pausa real do programa sem expor conteúdo privado no feed', async () => {
  const f = await fixture();
  let db: PGlite | undefined;
  try {
    const { taskId, programId } = await f.seed();
    const before = await f.program(programId);
    const result = await f.run({
      type: 'task.state',
      scope: 'pessoal',
      taskId,
      expectedVersion: (await f.task(taskId)).version,
      status: 'cancelled',
      waitingReason: '',
    });
    const after = await f.program(programId);
    const feed = await f.store.getEvents(f.owner, 'pessoal');
    assert.equal(JSON.stringify(feed).includes('Uma entrega pequena'), false);
    await f.store.close();
    db = await PGlite.create(join(f.directory, 'postgres'), { relaxedDurability: false });
    const audit = (
      await db.query<{
        before_state: { studyPrograms: Array<{ id: string; version: number; status: string }> };
        after_state: { studyPrograms: Array<{ id: string; version: number; status: string }> };
      }>(
        'SELECT before_state,after_state FROM mutation_audit WHERE owner_id=$1 AND operation_id=$2',
        [f.owner, result.receipt.operationId],
      )
    ).rows[0];
    assert.equal(audit.before_state.studyPrograms[0].id, programId);
    assert.equal(audit.before_state.studyPrograms[0].status, 'active');
    assert.equal(audit.before_state.studyPrograms[0].version, before.version);
    assert.equal(audit.after_state.studyPrograms[0].status, 'paused');
    assert.equal(audit.after_state.studyPrograms[0].version, after.version);
  } finally {
    await db?.close();
    await f.close();
  }
});

test('remoção de etapa transfere programa e tarefas históricas em uma operação, inclusive regra excluída', async () => {
  const f = await fixture();
  try {
    const { projectId, stageId, taskId, programId } = await f.seed(true);
    const destination = (
      await f.run({ type: 'stage.create', scope: 'pessoal', projectId, name: 'Etapa de destino' })
    ).receipt.entityId;
    await f.run({
      type: 'task.state',
      scope: 'pessoal',
      taskId,
      expectedVersion: (await f.task(taskId)).version,
      status: 'cancelled',
      waitingReason: '',
    });
    const first = (await f.state()).stages.find((s) => s.id === stageId)!;
    await f.run({
      type: 'stage.delete',
      scope: 'pessoal',
      stageId: stageId!,
      expectedVersion: first.version,
      destinationStageId: destination,
    });
    assert.equal((await f.task(taskId)).stageId, destination);
    assert.equal((await f.program(programId)).stageId, destination);
    await f.run({
      type: 'studyProgram.delete',
      scope: 'pessoal',
      programId,
      expectedVersion: (await f.program(programId)).version,
    });
    const second = (await f.state()).stages.find((s) => s.id === destination)!;
    await f.run({
      type: 'stage.delete',
      scope: 'pessoal',
      stageId: destination,
      expectedVersion: second.version,
      destinationStageId: null,
    });
    assert.equal((await f.task(taskId)).stageId, null);
    // Historical task edits still validate against the conserved, deleted program.
    await f.run({
      type: 'task.update',
      scope: 'pessoal',
      taskId,
      expectedVersion: (await f.task(taskId)).version,
      title: 'Histórico revisado',
    });
    assert.equal((await f.task(taskId)).title, 'Histórico revisado');
    assert.equal((await f.state()).studyPrograms.length, 0);
  } finally {
    await f.close();
  }
});

test('projeto arquivado preserva também programas e vínculos de referência até restauração explícita', async () => {
  const f = await fixture();
  try {
    const { projectId, programId } = await f.seed();
    const ref = (await f.run({ type: 'reference.create', scope: 'pessoal', title: 'Fonte fictícia', kind: 'text', locator: 'Capítulo 1', excerpt: '', provenance: '', atenaAllowed: false })).receipt.entityId;
    await f.run({ type: 'reference.link', scope: 'pessoal', referenceId: ref, expectedVersion: 1, targetType: 'project', targetId: projectId });
    const review = await f.store.getProjectReview(f.owner, 'pessoal', projectId);
    await f.run({ type: 'project.archive', scope: 'pessoal', projectId, expectedVersion: review.projectVersion, reviewRevision: review.revision });
    const before = await f.state();
    const version = before.studyPrograms.find((p) => p.id === programId)!.version;
    await assert.rejects(f.run({ type: 'studyProgram.state', scope: 'pessoal', programId, expectedVersion: version, status: 'paused' }), conflict);
    await assert.rejects(f.run({ type: 'reference.unlink', scope: 'pessoal', referenceId: ref, expectedVersion: before.references.find((r) => r.id === ref)!.version, targetType: 'project', targetId: projectId }), conflict);
    assert.deepEqual(await f.state(), before);
    await f.run({ type: 'project.restore', scope: 'pessoal', projectId, expectedVersion: before.projects.find((p) => p.id === projectId)!.version });
    await f.run({ type: 'studyProgram.state', scope: 'pessoal', programId, expectedVersion: version, status: 'paused' });
    const restored = await f.state();
    await f.run({ type: 'reference.unlink', scope: 'pessoal', referenceId: ref, expectedVersion: restored.references.find((r) => r.id === ref)!.version, targetType: 'project', targetId: projectId });
    assert.equal((await f.state()).referenceLinks.length, 0);
    assert.equal((await f.state()).references.length, 1);
  } finally { await f.close(); }
});
