// ARQ-04: separação de leitura e mutação — getState/getDayOverview são leituras puras; a reconciliação
// (acompanhamentos e programas de estudo) só acontece no job periódico (store.reconcile), idempotente.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Command } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

test('getState e getDayOverview não geram ocorrências; reconcile() gera uma vez e é idempotente', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-arq04-'));
  const clock = () => new Date('2030-03-01T12:00:00Z');
  const store = await createStore({ dataDir: directory, clock });
  try {
    const owner = store.owner.id;
    const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
    await run({
      type: 'followup.create', scope: 'pessoal', title: '[Fictício] Checagem', projectId: null,
      intervalDays: 3, nextCheckDate: '2030-03-01', externalDueDate: null,
    } as Command);

    // Leituras puras: nenhuma tarefa de checagem é gerada.
    assert.equal((await store.getState(owner, 'pessoal')).tasks.length, 0);
    await store.getDayOverview(owner, 'pessoal');
    assert.equal((await store.getState(owner, 'pessoal')).tasks.length, 0, 'getDayOverview não gera ocorrência');
    const revisionAfterReads = (await store.getState(owner, 'pessoal')).revision;

    // Job periódico: gera a ocorrência pendente e é idempotente.
    await store.reconcile();
    assert.equal((await store.getState(owner, 'pessoal')).tasks.length, 1);
    const revisionAfterReconcile = (await store.getState(owner, 'pessoal')).revision;
    assert.ok(revisionAfterReconcile > revisionAfterReads, 'a reconciliação é uma mutação real');

    await store.reconcile();
    assert.equal((await store.getState(owner, 'pessoal')).tasks.length, 1, 'segunda passada não duplica');
  } finally {
    await store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
