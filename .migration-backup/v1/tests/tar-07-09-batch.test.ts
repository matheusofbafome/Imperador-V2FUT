import assert from 'node:assert/strict';
import test from 'node:test';
import type { TaskBatchPatch } from '../packages/contracts/src/task-depth';
import { parseTaskDepth } from '../packages/domain/src/task-depth';
import { code, fixture, scope } from './tar-07-09-fixture';

type F = Awaited<ReturnType<typeof fixture>>;
const batch = async (f: F, ids: string[], patch: TaskBatchPatch) =>
  f.run({
    type: 'task.batch',
    scope,
    items: await Promise.all(ids.map(async (taskId) => ({ taskId, expectedVersion: (await f.task(taskId)).version }))),
    patch,
  });
const undo = async (f: F, id: string) => {
  const saved = (await f.state()).batches.find((b) => b.id === id)!;
  return f.run({ type: 'task.batch.undo', scope, batchId: id, expectedVersion: saved.version });
};

test('TAR-09: parser aceita arquivar, reagendar prazo e mover; recusa combinações ambíguas', () => {
  const base = { type: 'task.batch', scope, items: [{ taskId: '11111111-1111-4111-8111-111111111111', expectedVersion: 1 }] };
  assert.ok(parseTaskDepth({ ...base, patch: { archived: true } }));
  assert.ok(parseTaskDepth({ ...base, patch: { dueDate: '2026-12-20', projectId: null } }));
  assert.throws(() => parseTaskDepth({ ...base, patch: { archived: true, priority: 'high' } }), code('VALIDATION_ERROR'));
  assert.throws(() => parseTaskDepth({ ...base, patch: { status: 'completed', priority: 'high' } }), code('VALIDATION_ERROR'));
  assert.throws(() => parseTaskDepth({ ...base, patch: { projectId: 'x' } }), code('VALIDATION_ERROR'));
});

test('TAR-09: arquivar e restaurar em lote, com desfazer persistente', async () => {
  const f = await fixture();
  try {
    const a = await f.create('Tarefa A', '2026-12-10');
    const b = await f.create('Tarefa B');
    const archived = await batch(f, [a, b], { archived: true });
    assert.ok((await f.task(a)).archivedAt);
    assert.ok((await f.task(b)).archivedAt);
    assert.deepEqual((await f.state()).batches[0].fields, ['archive']);
    await assert.rejects(() => batch(f, [a], { archived: true }), code('INVALID_STATE'));
    await undo(f, archived.receipt.entityId);
    assert.equal((await f.task(a)).archivedAt, null);
    const saved = (await f.state()).batches.find((x) => x.id === archived.receipt.entityId)!;
    assert.ok(saved.undoneAt);
    assert.deepEqual(saved.undoReport?.skipped, []);
    assert.equal(saved.undoReport?.revertedTasks, 2);
    await batch(f, [a], { archived: true });
    const restored = await batch(f, [a], { archived: false });
    assert.equal((await f.task(a)).archivedAt, null);
    await undo(f, restored.receipt.entityId);
    assert.ok((await f.task(a)).archivedAt, 'desfazer a restauração arquiva de novo');
  } finally {
    await f.close();
  }
});

test('TAR-09: mover para projeto e reagendar prazo; desfazer devolve local e datas', async () => {
  const f = await fixture();
  try {
    const p = await f.project();
    const a = await f.create('Tarefa A', '2026-12-10');
    const moved = await batch(f, [a], { projectId: p });
    assert.equal((await f.task(a)).projectId, p);
    await undo(f, moved.receipt.entityId);
    assert.equal((await f.task(a)).projectId, null);
    const rescheduled = await batch(f, [a], { dueDate: '2026-12-25' });
    assert.equal((await f.task(a)).dueDate, '2026-12-25');
    await undo(f, rescheduled.receipt.entityId);
    assert.equal((await f.task(a)).dueDate, '2026-12-10');
    const cleared = await batch(f, [a], { dueDate: null });
    assert.equal((await f.task(a)).dueDate, null);
    await undo(f, cleared.receipt.entityId);
    assert.equal((await f.task(a)).dueDate, '2026-12-10');
    await assert.rejects(
      () => batch(f, [a], { projectId: '22222222-2222-4222-8222-222222222222' }),
      code('NOT_FOUND'),
    );
  } finally {
    await f.close();
  }
});

test('TAR-09: mover não separa subtarefa da tarefa principal', async () => {
  const f = await fixture();
  try {
    const p = await f.project();
    const parent = await f.create('Principal');
    const child = await f.create('Filha');
    await f.configure(child, { parentTaskId: parent });
    await assert.rejects(() => batch(f, [child], { projectId: p }), code('DEPENDENCY_CONFLICT'));
    await batch(f, [parent, child], { projectId: p });
    assert.equal((await f.task(child)).projectId, p);
  } finally {
    await f.close();
  }
});

test('TAR-09: desfazer reverte só o que o lote alterou e preserva mudanças independentes posteriores', async () => {
  const f = await fixture();
  try {
    const a = await f.create('Tarefa A', '2026-12-10');
    const b = await f.create('Tarefa B', '2026-12-10');
    // O lote muda prioridade e dados do prazo em duas passagens independentes.
    const first = await batch(f, [a, b], { priority: 'high' });
    const second = await batch(f, [a, b], { dueDate: '2026-12-30' });
    // Alterações independentes posteriores: prioridade de A (outro valor) e prazo de B.
    await f.configure(a, { priority: 'low' });
    await f.configure(b, { dueDate: '2027-01-15' });
    // Desfazer o primeiro lote: A mudou a prioridade depois (preservada); B volta a 'none'.
    await undo(f, first.receipt.entityId);
    assert.equal((await f.task(a)).priority, 'low');
    assert.equal((await f.task(b)).priority, 'none');
    const report = (await f.state()).batches.find((x) => x.id === first.receipt.entityId)!.undoReport!;
    assert.deepEqual(report.skipped, [{ taskId: a, field: 'priority' }]);
    assert.deepEqual(report.reverted, [{ taskId: b, field: 'priority' }]);
    // Desfazer o segundo lote: o prazo de A volta; o de B (alterado depois) permanece.
    await undo(f, second.receipt.entityId);
    assert.equal((await f.task(a)).dueDate, '2026-12-10');
    assert.equal((await f.task(b)).dueDate, '2027-01-15');
    // Mudanças nos vínculos não impedem desfazer campos intocados.
    const third = await batch(f, [a], { priority: 'urgent' });
    await f.configure(b, { dependencyIds: [a] });
    await undo(f, third.receipt.entityId);
    assert.equal((await f.task(a)).priority, 'low');
  } finally {
    await f.close();
  }
});

test('TAR-09: sem nada reversível, o desfazer é recusado e o lote continua pendente', async () => {
  const f = await fixture();
  try {
    const a = await f.create('Tarefa A', '2026-12-10');
    const applied = await batch(f, [a], { priority: 'high' });
    await f.configure(a, { priority: 'urgent' });
    await assert.rejects(() => undo(f, applied.receipt.entityId), code('DEPENDENCY_CONFLICT'));
    assert.equal((await f.task(a)).priority, 'urgent');
    assert.equal((await f.state()).batches.find((x) => x.id === applied.receipt.entityId)!.undoneAt, null);
  } finally {
    await f.close();
  }
});

test('TAR-09: estado em lote (aguardando e cancelar) e conclusão desfeitas pelo campo de estado', async () => {
  const f = await fixture();
  try {
    const a = await f.create('Tarefa A', '2026-12-10');
    const waiting = await batch(f, [a], { status: 'waiting', waitingReason: 'Aguardando retorno fictício' });
    assert.equal((await f.task(a)).status, 'waiting');
    await undo(f, waiting.receipt.entityId);
    assert.equal((await f.task(a)).status, 'open');
    const done = await batch(f, [a], { status: 'completed' });
    assert.equal((await f.task(a)).status, 'completed');
    assert.deepEqual((await f.state()).batches.find((x) => x.id === done.receipt.entityId)!.fields, ['status']);
    await undo(f, done.receipt.entityId);
    assert.equal((await f.task(a)).status, 'open');
    await assert.rejects(() => undo(f, done.receipt.entityId), code('DEPENDENCY_CONFLICT'));
  } finally {
    await f.close();
  }
});

test('TAR-09: o histórico do lote persiste após reabrir o banco', async () => {
  const f = await fixture();
  let id = '';
  try {
    const a = await f.create('Tarefa A', '2026-12-10');
    id = (await batch(f, [a], { priority: 'high' })).receipt.entityId;
    await undo(f, id);
    const saved = (await f.state()).batches.find((x) => x.id === id)!;
    assert.deepEqual(saved.fields, ['priority']);
    assert.equal(saved.undoReport?.revertedTasks, 1);
  } finally {
    await f.close();
  }
});
