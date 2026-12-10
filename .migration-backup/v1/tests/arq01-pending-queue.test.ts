// ARQ-01: operações pendentes independentes (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Command } from '@imperador/contracts';
import {
  blockingOperation,
  commandTarget,
  legacyPendingKey,
  queuePendingKey,
  readQueue,
  writeQueue,
  type PendingOperation,
} from '../apps/web/src/pending-queue';

const owner = randomUUID();
const op = (command: Record<string, unknown>, extra: Partial<PendingOperation> = {}): PendingOperation => ({
  ownerId: owner,
  request: { operationId: randomUUID(), command: command as unknown as Command },
  ...extra,
});
const memory = () => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
};
const taskId = randomUUID();
const otherTask = randomUUID();

test('falha ao salvar uma tarefa não bloqueia gasto, estudo nem outra tarefa', () => {
  const stuck = op({ type: 'task.rename', scope: 'pessoal', taskId, expectedVersion: 1, title: '[Fictício] Ligar' });
  const queue = [stuck];
  assert.ok(blockingOperation(queue, { type: 'task.rename', scope: 'pessoal', taskId, expectedVersion: 1, title: 'x' } as unknown as Command), 'mesma entidade espera');
  assert.equal(blockingOperation(queue, { type: 'task.rename', scope: 'pessoal', taskId: otherTask, expectedVersion: 1, title: 'x' } as unknown as Command), undefined);
  assert.equal(blockingOperation(queue, { type: 'financeMovement.create', scope: 'pessoal' } as unknown as Command), undefined);
  assert.equal(blockingOperation(queue, { type: 'studySession.finish', scope: 'pessoal', id: randomUUID() } as unknown as Command), undefined);
  assert.equal(blockingOperation(queue, { type: 'task.rename', scope: 'profissional', taskId, expectedVersion: 1, title: 'x' } as unknown as Command), undefined, 'âmbitos separados');
});

test('criações do mesmo tipo sem id esperam entre si; tipos diferentes não', () => {
  const create = op({ type: 'task.create', scope: 'pessoal', title: '[Fictício] A' });
  assert.equal(commandTarget(create.request.command), 'pessoal:task.create');
  assert.ok(blockingOperation([create], { type: 'task.create', scope: 'pessoal', title: 'B' } as unknown as Command));
  assert.equal(blockingOperation([create], { type: 'followup.create', scope: 'pessoal' } as unknown as Command), undefined);
});

test('fila persiste vários pedidos, mantém o formato antigo e descarta pulsos silenciosos', () => {
  const a = op({ type: 'task.create', scope: 'pessoal', title: '[Fictício] A' });
  const b = op({ type: 'financeMovement.create', scope: 'pessoal' });
  const pulse = op({ type: 'focus.heartbeat', scope: 'pessoal', executionId: randomUUID() }, { quiet: true });
  const storage = memory();
  writeQueue(storage, [a, pulse, b]);
  assert.equal(JSON.parse(storage.map.get(legacyPendingKey)!).request.operationId, a.request.operationId);
  const restored = readQueue(storage);
  assert.deepEqual(restored.map((item) => item.request.operationId), [a.request.operationId, b.request.operationId]);
  writeQueue(storage, []);
  assert.equal(storage.map.has(queuePendingKey) || storage.map.has(legacyPendingKey), false);
  // Compatibilidade: sessão antiga só com o formato de um pedido.
  storage.map.set(legacyPendingKey, JSON.stringify(a));
  assert.equal(readQueue(storage)[0].request.operationId, a.request.operationId);
  storage.map.set(queuePendingKey, '{quebrado');
  assert.deepEqual(readQueue(storage), []);
});

// ARQ-01 (web): os controles convertidos usam `blocked(comando)` com a chave abaixo; ações independentes não se travam.
test('hábito marcado enquanto o cronômetro grava: rotina, foco, aviso e agenda não se bloqueiam', () => {
  const inflight = [op({ type: 'focus.transition', scope: 'pessoal', executionId: 'exec-1' })];
  assert.ok(blockingOperation(inflight, { type: 'focus.transition', scope: 'pessoal', executionId: 'exec-1' } as never));
  assert.equal(blockingOperation(inflight, { type: 'routineOccurrence.record', scope: 'pessoal', routineId: 'rot-1' } as never), undefined);
  assert.equal(blockingOperation(inflight, { type: 'notice.snooze', scope: 'pessoal', id: 'aviso-1' } as never), undefined);
  assert.equal(blockingOperation(inflight, { type: 'schedulingPolicy.save', scope: 'pessoal' } as never), undefined);
});

test('rotina: mesma regra espera (marcar, adiar, desfazer); outra regra segue livre', () => {
  const inflight = [op({ type: 'routineOccurrence.record', scope: 'pessoal', routineId: 'rot-1', originalDate: '2026-12-08' })];
  for (const type of ['routineOccurrence.record', 'routineOccurrence.postpone', 'routineOccurrence.reset', 'routine.pause']) {
    assert.ok(blockingOperation(inflight, { type, scope: 'pessoal', routineId: 'rot-1' } as never), type);
  }
  assert.equal(blockingOperation(inflight, { type: 'routineOccurrence.record', scope: 'pessoal', routineId: 'rot-2' } as never), undefined);
});

test('avisos, plano do dia, política e cenários: chave por entidade, criações do mesmo tipo esperam', () => {
  const inflight = [
    op({ type: 'notice.dismiss', scope: 'pessoal', id: 'aviso-1' }),
    op({ type: 'dayPlan.undo', scope: 'pessoal', id: 'lote-1' }),
    op({ type: 'schedulingPolicy.save', scope: 'pessoal' }),
    op({ type: 'focus.start', scope: 'pessoal' }),
  ];
  assert.ok(blockingOperation(inflight, { type: 'notice.snooze', scope: 'pessoal', id: 'aviso-1' } as never));
  assert.equal(blockingOperation(inflight, { type: 'notice.snooze', scope: 'pessoal', id: 'aviso-2' } as never), undefined);
  assert.ok(blockingOperation(inflight, { type: 'dayPlan.undo', scope: 'pessoal', id: 'lote-1' } as never));
  assert.equal(blockingOperation(inflight, { type: 'dayPlan.undo', scope: 'pessoal', id: 'lote-2' } as never), undefined);
  assert.ok(blockingOperation(inflight, { type: 'schedulingPolicy.save', scope: 'pessoal' } as never));
  assert.ok(blockingOperation(inflight, { type: 'focus.start', scope: 'pessoal' } as never));
  assert.equal(blockingOperation(inflight, { type: 'focus.record', scope: 'pessoal' } as never), undefined);
  // o escopo separa tudo: o mesmo alvo no outro escopo não espera.
  assert.equal(blockingOperation(inflight, { type: 'schedulingPolicy.save', scope: 'profissional' } as never), undefined);
});

test('cenários distintos têm alvos distintos na fila (scenarioId)', () => {
  const a = randomUUID();
  const b = randomUUID();
  const first = op({ type: 'scenario.update', scope: 'pessoal', scenarioId: a });
  assert.equal(commandTarget(first.request.command), `pessoal:${a}`);
  assert.ok(blockingOperation([first], { type: 'scenario.update', scope: 'pessoal', scenarioId: a } as unknown as Command));
  assert.equal(blockingOperation([first], { type: 'scenario.update', scope: 'pessoal', scenarioId: b } as unknown as Command), undefined);
});
