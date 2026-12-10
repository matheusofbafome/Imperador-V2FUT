// FOC-04 + EST-15 — finalização independente (dependência não bloqueia o tempo) e motor de sessão
// compartilhado (uma execução cronometrada por pessoa, com transição entre modalidades). Dados fictícios.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import type { Command, FocusActive, FocusExecution } from '@imperador/contracts';
import { DomainError, focusModality } from '@imperador/domain';
import { rotFocStore } from './rot-foc-fixture';

const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;

test('focusModality mapeia a atividade de Foco para a modalidade compartilhada', () => {
  assert.equal(focusModality('task'), 'task');
  assert.equal(focusModality('free'), 'free');
  assert.equal(focusModality('leisure'), 'leisure');
});

async function fixture(t: TestContext) {
  let now = Date.parse('2030-02-15T09:00:00Z');
  const { store, owner } = await rotFocStore(t, 'foc-motor', () => new Date(now));
  const run = (command: unknown, operationId = randomUUID()) =>
    store.execute(owner, { operationId, command: command as Command });
  const query = <T>(input: Record<string, unknown>, scope: 'pessoal' | 'profissional' = 'pessoal') =>
    store.queryFocus(owner, scope, input) as Promise<T>;
  const task = async (scope: 'pessoal' | 'profissional', id: string) =>
    (await store.getState(owner, scope)).tasks.find((item) => item.id === id)!;
  const advance = (minutes: number) => {
    now += minutes * 60_000;
  };
  return { run, query, task, advance };
}

test('FOC-04: dependência pendente não bloqueia o registro do tempo; conclusão só quando elegível', async (t) => {
  const { run, query, task, advance } = await fixture(t);

  // Concluir (completeTask) quando elegível: tarefa sem bloqueio → completed.
  const b = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Tarefa B' })).receipt.entityId;
  const eb = (await run({ type: 'focus.start', scope: 'pessoal', activity: 'task', taskId: b, label: '', focusMinutes: 25, breakMinutes: 5 })).receipt.entityId;
  advance(5);
  await run({ type: 'focus.finish', scope: 'pessoal', executionId: eb, expectedVersion: 1, completeTask: { expectedVersion: 1, note: 'Concluída' } });
  assert.equal((await task('pessoal', b)).status, 'completed');

  // Dependência aberta: a conclusão complementar falha, mas o tempo trabalhado fica preservado.
  const dep = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Pré-requisito' })).receipt.entityId;
  const blocked = (await run({ type: 'task.create', scope: 'pessoal', title: '[Fictício] Bloqueada' })).receipt.entityId;
  await run({ type: 'task.configure', scope: 'pessoal', taskId: blocked, expectedVersion: 1, priority: 'normal', dueDate: null, estimateMinutes: null, parentTaskId: null, dependencyIds: [dep] });
  const eb2 = (await run({ type: 'focus.start', scope: 'pessoal', activity: 'task', taskId: blocked, label: '', focusMinutes: 25, breakMinutes: 5 })).receipt.entityId;
  advance(10);
  await run({ type: 'focus.finish', scope: 'pessoal', executionId: eb2, expectedVersion: 1, completeTask: { expectedVersion: 2, note: 'Tentar concluir' } });
  assert.equal((await task('pessoal', blocked)).status, 'open', 'a dependência impede a conclusão, não o tempo');
  const done = await query<FocusExecution>({ view: 'execution', id: eb2 });
  assert.equal(done.status, 'finished');
  assert.equal(done.totals.focusSeconds, 10 * 60, 'o tempo medido foi preservado');
});

test('EST-15: uma execução cronometrada por pessoa; modalidade resolve de estudo para foco', async (t) => {
  const { run, query } = await fixture(t);
  const active = () => query<FocusActive>({ view: 'active' });

  // Estudo livre ativo → modalidade 'study'; foco não pode começar em paralelo.
  const study = (await run({ type: 'studySession.start', scope: 'pessoal', subjectId: null, taskId: null, blockId: null, referenceId: null, topic: '[Fictício] Estudo livre' })).receipt.entityId;
  let current = await active();
  assert.equal(current.studySession, true);
  assert.equal(current.execution, null);
  assert.equal(current.modality, 'study');
  await assert.rejects(
    run({ type: 'focus.start', scope: 'pessoal', activity: 'free', taskId: null, label: '[Fictício] Foco', focusMinutes: 25, breakMinutes: 5 }),
    code('INVALID_STATE'),
    'uma execução cronometrada por pessoa',
  );

  // Transição simples: encerrar o estudo e iniciar foco sem perder o registro anterior.
  await run({ type: 'studySession.discard', scope: 'pessoal', id: study, expectedVersion: 1 });
  const focus = (await run({ type: 'focus.start', scope: 'pessoal', activity: 'free', taskId: null, label: '[Fictício] Foco livre', focusMinutes: 25, breakMinutes: 5 })).receipt.entityId;
  current = await active();
  assert.equal(current.studySession, false);
  assert.equal(current.modality, 'free');
  assert.equal(current.execution!.id, focus);

  // Outra modalidade em outro âmbito ainda é recusada: o motor é único por pessoa, entre âmbitos.
  await assert.rejects(
    run({ type: 'focus.start', scope: 'profissional', activity: 'leisure', taskId: null, label: '[Fictício] Música', focusMinutes: 25, breakMinutes: 5 }),
    (e: unknown) => code('INVALID_STATE')(e) && /outro âmbito/.test((e as Error).message),
  );
});
