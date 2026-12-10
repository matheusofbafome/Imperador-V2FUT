// V1.1 — O endpoint genérico (/api/commands) não contorna a descontinuação: comandos de
// Conhecimento/Rotina/Saúde são recusados para o operador Dot, preservando o domínio interno.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Command } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-authz-disc-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2026-12-09T12:00:00Z') });
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith('imperador-authz-disc-'));
    await rm(directory, { recursive: true, force: true });
  });
  return store;
}

test('operador Dot não invoca comandos de módulos descontinuados pelo endpoint genérico', async (t) => {
  const store = await fixture(t);
  const { token } = await store.issueDotCredential();
  const actor = await store.authenticateAgent(token);
  assert.ok(actor, 'credencial Dot autenticada');
  const discontinued: Command[] = [
    { type: 'healthCheckin.create', scope: 'pessoal', date: '2026-12-09', mood: null, energy: 5, sleepMinutes: null, trainingMinutes: null, note: '' },
    { type: 'healthFactor.create', scope: 'pessoal', name: 'Sono', description: 'Fator de sono' },
  ] as Command[];
  for (const command of discontinued) {
    await assert.rejects(
      store.execute(store.owner.id, { operationId: randomUUID(), command }, actor!),
      /descontinuado/,
      `${command.type} deveria ser recusado para o Dot`,
    );
  }
});
