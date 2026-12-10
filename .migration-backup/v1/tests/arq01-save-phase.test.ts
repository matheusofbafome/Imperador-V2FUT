// ARQ-01: estados visíveis de salvamento e fila por entidade (dados fictícios).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Command } from '@imperador/contracts';
import {
  blockingOperation,
  commandTarget,
  SAVE_PHASE_LABEL,
  savePhaseForFailure,
  type PendingOperation,
} from '../apps/web/src/pending-queue';

const owner = randomUUID();
const op = (command: Record<string, unknown>): PendingOperation => ({
  ownerId: owner,
  request: { operationId: randomUUID(), command: command as unknown as Command },
});

test('estados visíveis cobrem Salvando, Salvo, Aguardando conexão, Conflito e Necessita revisão', () => {
  assert.equal(SAVE_PHASE_LABEL.saving, 'Salvando…');
  assert.equal(SAVE_PHASE_LABEL.saved, 'Salvo');
  assert.equal(SAVE_PHASE_LABEL.awaiting, 'Aguardando conexão');
  assert.equal(SAVE_PHASE_LABEL.conflict, 'Conflito');
  assert.equal(SAVE_PHASE_LABEL.review, 'Necessita revisão');
  assert.equal(SAVE_PHASE_LABEL.idle, '');
});

test('savePhaseForFailure distingue conflito, falta de conexão e necessidade de revisão', () => {
  assert.equal(savePhaseForFailure(409), 'conflict');
  assert.equal(savePhaseForFailure(422, 'VERSION_CONFLICT'), 'conflict');
  assert.equal(savePhaseForFailure(409, 'DEPENDENCY_CONFLICT'), 'conflict');
  assert.equal(savePhaseForFailure(undefined), 'awaiting');
  assert.equal(savePhaseForFailure(400), 'review');
  assert.equal(savePhaseForFailure(422, 'INVALID_STATE'), 'review');
  assert.equal(savePhaseForFailure(404), 'review');
});

test('a fila por entidade distingue fatores de saúde e referências distintas', () => {
  const a = randomUUID();
  const b = randomUUID();
  const factorA = op({ type: 'healthFactorDay.set', scope: 'pessoal', factorId: a });
  assert.equal(commandTarget(factorA.request.command), `pessoal:${a}`);
  assert.equal(
    blockingOperation([factorA], { type: 'healthFactorDay.set', scope: 'pessoal', factorId: b } as unknown as Command),
    undefined,
  );
  assert.ok(
    blockingOperation([factorA], { type: 'healthFactorDay.set', scope: 'pessoal', factorId: a } as unknown as Command),
    'mesmo fator espera',
  );
  // Entidades diferentes no mesmo comando-tipo não se bloqueiam entre si.
  const refX = op({ type: 'reference.update', scope: 'pessoal', referenceId: randomUUID() });
  assert.equal(
    blockingOperation([refX], { type: 'subject.update', scope: 'pessoal', subjectId: randomUUID() } as unknown as Command),
    undefined,
  );
});
