// TAR-01: tarefa sem prazo (dados fictícios, banco temporário). Nunca se inventa data.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Command } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-tar01-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2030-03-04T12:00:00Z') });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-tar01-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: unknown) => store.execute(owner, { operationId: randomUUID(), command: command as Command });
  const task = async (scope: 'pessoal' | 'profissional', id: string) =>
    (await store.getState(owner, scope)).tasks.find((item) => item.id === id)!;
  return { run, task };
}

test('tarefa criada só com título: sem prazo fictício, executa, conclui e reabre', async (t) => {
  const { run, task } = await fixture(t);
  const id = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Ligar para o encanador' })).receipt.entityId;
  let current = await task('pessoal', id);
  assert.equal(current.dueDate, null, 'não atribui a data de hoje');
  assert.equal(current.status, 'open');
  await run({ type: 'task.progress', scope: 'pessoal', taskId: id, expectedVersion: current.version, kind: 'complete', note: '' });
  current = await task('pessoal', id);
  assert.equal(current.status, 'completed');
  await run({ type: 'task.reopen', scope: 'pessoal', taskId: id, expectedVersion: current.version });
  current = await task('pessoal', id);
  assert.equal(current.status, 'open');
  assert.equal(current.dueDate, null);
});

test('prazo pode ser definido depois e removido de novo; âmbito profissional igual', async (t) => {
  const { run, task } = await fixture(t);
  const id = (await run({ type: 'task.create', scope: 'profissional', title: '[Fictício] Revisar contrato', dueDate: null })).receipt.entityId;
  let current = await task('profissional', id);
  assert.equal(current.dueDate, null);
  await run({ type: 'task.configure', scope: 'profissional', taskId: id, expectedVersion: current.version, priority: 'normal', dueDate: '2030-03-20', estimateMinutes: null, parentTaskId: null, dependencyIds: [] });
  current = await task('profissional', id);
  assert.equal(current.dueDate, '2030-03-20');
  await run({ type: 'task.configure', scope: 'profissional', taskId: id, expectedVersion: current.version, priority: 'normal', dueDate: null, estimateMinutes: null, parentTaskId: null, dependencyIds: [] });
  assert.equal((await task('profissional', id)).dueDate, null);
});

// TAR-05: iniciar, pausar, cancelar e retomar sem nota obrigatória, em tarefa sem prazo.
test('TAR-05: iniciar, pausar, cancelar e retomar sem nota', async (t) => {
  const { run, task } = await fixture(t);
  const id = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Separar documentos' })).receipt.entityId;
  const move = async (status: string) => {
    const current = await task('pessoal', id);
    await run({ type: 'task.state', scope: 'pessoal', taskId: id, expectedVersion: current.version, status, waitingReason: '' });
    return (await task('pessoal', id)).status;
  };
  assert.equal(await move('in_progress'), 'in_progress');
  assert.equal(await move('open'), 'open');
  assert.equal(await move('cancelled'), 'cancelled');
  assert.equal(await move('open'), 'open');
});

// TAR-02: captura na Entrada; planejar a tarefa a processa.
test('TAR-02: nasce na Entrada só com título e sai dela ao ser planejada', async (t) => {
  const { run, task } = await fixture(t);
  const id = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Ideia solta', inbox: true })).receipt.entityId;
  let current = await task('pessoal', id);
  assert.equal(current.status, 'inbox');
  assert.equal(current.dueDate, null);
  await run({ type: 'task.configure', scope: 'pessoal', taskId: id, expectedVersion: current.version, priority: 'normal', dueDate: '2030-03-20', estimateMinutes: 30, parentTaskId: null, dependencyIds: [] });
  current = await task('pessoal', id);
  assert.equal(current.status, 'open');
  assert.equal(current.estimateMinutes, 30);
});

// TAR-06: só o item necessário bloqueia a conclusão; pendentes podem ser resolvidos em lote.
test('TAR-06: item opcional não bloqueia; necessário bloqueia até resolver em lote', async (t) => {
  const { run, task } = await fixture(t);
  const id = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Viagem' })).receipt.entityId;
  let current = await task('pessoal', id);
  await run({ type: 'checklist.create', scope: 'pessoal', taskId: id, expectedVersion: current.version, text: '[Fictício] Levar guarda-chuva' });
  current = await task('pessoal', id);
  await run({ type: 'task.progress', scope: 'pessoal', taskId: id, expectedVersion: current.version, kind: 'complete', note: '' });
  assert.equal((await task('pessoal', id)).status, 'completed', 'item opcional não impede concluir');
  await run({ type: 'task.reopen', scope: 'pessoal', taskId: id, expectedVersion: (await task('pessoal', id)).version });
  current = await task('pessoal', id);
  await run({ type: 'checklist.create', scope: 'pessoal', taskId: id, expectedVersion: current.version, text: '[Fictício] Passaporte', required: true });
  current = await task('pessoal', id);
  await assert.rejects(run({ type: 'task.progress', scope: 'pessoal', taskId: id, expectedVersion: current.version, kind: 'complete', note: '' }), /checklist/i);
  await run({ type: 'task.progress', scope: 'pessoal', taskId: id, expectedVersion: current.version, kind: 'complete', note: '', resolveChecklist: true });
  assert.equal((await task('pessoal', id)).status, 'completed');
});
