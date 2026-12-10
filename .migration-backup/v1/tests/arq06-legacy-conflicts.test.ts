// ARQ-06: um conflito de horário antigo não impede salvar algo sem relação; introduzir ou agravar, sim.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '@electric-sql/pglite';
import type { Command } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { assertLearningSchedule, snapshotLearningSchedule } from '../apps/api/src/learning-guard';

type Row = { kind: string; date: string };
function fakeTx(rows: () => Row[]) {
  return {
    query: async (sql: string) => ({ rows: sql.includes('WITH blocks') ? rows() : [] }),
  } as unknown as Transaction;
}
const command = { type: 'task.create', scope: 'pessoal', title: '[Fictício] Ligar para o encanador' } as unknown as Command;
const now = '2030-02-04T12:00:00.000Z';
const legacy: Row = { kind: 'study', date: '2030-02-05' };

async function attempt(before: Row[], after: Row[]) {
  let current = before;
  const tx = fakeTx(() => current);
  const snapshot = await snapshotLearningSchedule(tx, 'owner', command, now);
  current = after;
  return assertLearningSchedule(tx, 'owner', command, now, snapshot);
}

test('conflito legado em outro registro não bloqueia a gravação', async () => {
  await attempt([legacy], [legacy]);
  await attempt([legacy, { kind: 'task', date: '2030-02-06' }], [legacy]);
  await attempt([], []);
});

test('introduzir ou agravar colisão continua recusado', async () => {
  const conflict = (error: unknown) => error instanceof DomainError && error.code === 'DEPENDENCY_CONFLICT';
  await assert.rejects(attempt([], [legacy]), conflict, 'nova colisão');
  await assert.rejects(attempt([legacy], [legacy, legacy]), conflict, 'agrava a mesma colisão');
  await assert.rejects(attempt([legacy], [legacy, { kind: 'task', date: '2030-02-05' }]), conflict, 'outro tipo no mesmo dia');
});

test('comandos fora do âmbito de estudo não pagam a consulta', async () => {
  let calls = 0;
  const tx = { query: async () => (calls += 1, { rows: [] }) } as unknown as Transaction;
  assert.equal(await snapshotLearningSchedule(tx, 'owner', { type: 'financeMovement.create', scope: 'pessoal' } as unknown as Command, now), null);
  assert.equal(await snapshotLearningSchedule(tx, 'owner', { ...command, scope: 'profissional' } as Command, now), null);
  assert.equal(calls, 0);
});
