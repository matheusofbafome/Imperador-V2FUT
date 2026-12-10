// ARQ-03: pulsos de execução (estudo e foco) não são eventos de negócio. Dados fictícios, banco temporário.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Command } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-arq03-'));
  let now = Date.parse('2030-03-04T09:00:00Z');
  const store = await createStore({ dataDir: directory, clock: () => new Date(now) });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-arq03-'));
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID()) => store.execute(owner, { operationId, command });
  const advance = (minutes: number) => {
    now += minutes * 60_000;
  };
  const state = async () => store.getState(owner, 'pessoal');
  return { store, owner, run, advance, state };
}

test('pulso de foco: não incrementa a revisão, não grava recibo, evento nem auditoria; fecha o tempo', async (t) => {
  const { store, owner, run, advance, state } = await fixture(t);
  const started = await run({ type: 'focus.start', scope: 'pessoal', activity: 'free', taskId: null, label: '[Fictício] Leitura', focusMinutes: 25, breakMinutes: 5 } as Command);
  const id = started.receipt.entityId;
  const before = await state();
  advance(5);
  const operationId = randomUUID();
  const pulse = await run({ type: 'focus.heartbeat', scope: 'pessoal', executionId: id, expectedVersion: 1 } as Command, operationId);
  assert.equal(pulse.receipt.replayed, false);
  assert.equal(pulse.receipt.revision, before.revision, 'o pulso não cria revisão nova');
  assert.equal((await state()).revision, before.revision);
  // Sem recibo durável: consultar o recibo do pulso não encontra nada.
  assert.equal(await store.getReceipt(owner, 'pessoal', operationId), null);
  // O pulso não muda a versão: uma ação real posterior usa a mesma versão (1) e incrementa a revisão normalmente.
  const finished = await run({ type: 'focus.finish', scope: 'pessoal', executionId: id, expectedVersion: 1 } as Command);
  assert.equal(finished.receipt.revision, before.revision + 1);
});

test('pulso de estudo dentro da tolerância não muda a revisão; lacuna longa segue o caminho auditado', async (t) => {
  const { run, advance, state } = await fixture(t);
  const started = await run({ type: 'studySession.start', scope: 'pessoal', subjectId: null, topic: '[Fictício] Ligações químicas' } as Command);
  const id = started.receipt.entityId;
  const base = (await state()).revision;
  advance(3);
  const pulse = await run({ type: 'studySession.heartbeat', scope: 'pessoal', id, expectedVersion: 1 } as Command);
  assert.equal(pulse.receipt.revision, base, 'pulso curto: revisão intacta');
  assert.equal((await state()).revision, base);
  // Lacuna além da tolerância (20 min): mudança de estado relevante, auditada e com revisão nova.
  advance(30);
  const gap = await run({ type: 'studySession.heartbeat', scope: 'pessoal', id, expectedVersion: 2 } as Command);
  assert.equal(gap.receipt.revision, base + 1);
  assert.equal((await state()).revision, base + 1);
});
