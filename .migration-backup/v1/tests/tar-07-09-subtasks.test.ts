import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTaskDepth } from '../packages/domain/src/task-depth';
import { code, fixture, scope } from './tar-07-09-fixture';

test('TAR-07: converter item de checklist em subtarefa não exige data', () => {
  const base = {
    type: 'checklist.convert',
    scope,
    taskId: '11111111-1111-4111-8111-111111111111',
    expectedVersion: 1,
    itemId: '22222222-2222-4222-8222-222222222222',
  };
  assert.deepEqual((parseTaskDepth({ ...base, dueDate: null }) as { dueDate: unknown }).dueDate, null);
  assert.equal((parseTaskDepth(base) as { dueDate: unknown }).dueDate, null);
  assert.equal((parseTaskDepth({ ...base, dueDate: '2026-12-20' }) as { dueDate: unknown }).dueDate, '2026-12-20');
  assert.throws(() => parseTaskDepth({ ...base, dueDate: '2026-02-31' }), code('VALIDATION_ERROR'));
});

test('TAR-07: subtarefa sem data, integridade de vínculos, ciclos e histórico', async () => {
  const f = await fixture();
  try {
    const parent = await f.create('[Fictício] Principal', '2026-12-20');
    const created = await f.run({
      type: 'checklist.create',
      scope,
      taskId: parent,
      expectedVersion: (await f.task(parent)).version,
      text: 'Passo sem data',
      required: true,
    });
    const itemId = (await f.state()).checklist.find((item) => item.taskId === parent)!.id;
    const converted = await f.run({
      type: 'checklist.convert',
      scope,
      taskId: parent,
      expectedVersion: (await f.task(parent)).version,
      itemId,
      dueDate: null,
    });
    assert.equal(converted.event.type, 'checklist.converted');
    assert.equal(created.event.type, 'checklist.created');
    const child = (await f.state()).tasks.find((t) => t.parentTaskId === parent)!;
    assert.equal(child.dueDate, null, 'a subtarefa nasce sem prazo inventado');
    // Um único nível: a filha não pode ter filhas, nem a principal virar filha.
    const grand = await f.create('Neta');
    await assert.rejects(() => f.configure(grand, { parentTaskId: child.id }), code('DEPENDENCY_CONFLICT'));
    await assert.rejects(() => f.configure(parent, { parentTaskId: grand }), code('DEPENDENCY_CONFLICT'));
    // Ciclo: a subtarefa não pode depender da própria tarefa principal (que já exige a subtarefa).
    await assert.rejects(() => f.configure(child.id, { dependencyIds: [parent] }), code('DEPENDENCY_CONFLICT'));
    // A subtarefa pode ganhar e perder prazo depois, com histórico de alterações.
    const dated = await f.configure(child.id, { dueDate: '2026-12-18' });
    assert.equal(dated.event.type, 'task.updated');
    assert.equal((await f.task(child.id)).dueDate, '2026-12-18');
    await f.configure(child.id, { dueDate: null });
    assert.equal((await f.task(child.id)).dueDate, null);
    // Mover a principal para outro projeto exige desvincular a subtarefa antes.
    const project = await f.project();
    await assert.rejects(
      async () =>
        f.run({ type: 'task.move', scope, taskId: parent, expectedVersion: (await f.task(parent)).version, projectId: project, position: 0 }),
      code('DEPENDENCY_CONFLICT'),
    );
    // A principal só conclui depois da subtarefa.
    await assert.rejects(() => f.complete(parent), code('DEPENDENCY_CONFLICT'));
    await f.complete(child.id);
    await f.complete(parent);
    assert.equal((await f.task(parent)).status, 'completed');
  } finally {
    await f.close();
  }
});
