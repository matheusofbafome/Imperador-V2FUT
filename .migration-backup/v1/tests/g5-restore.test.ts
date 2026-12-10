// G5 — Ensaio de restauração: dados [Fictício] → backup → restauração em diretório NOVO → abrir e comparar
// contagens por tabela, hashes dos arquivos e um hash do conteúdo lido pela aplicação. Só mkdtemp.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Command } from '@imperador/contracts';
import { createStore, type Store } from '../apps/api/src/store';
import { backupPglite, hashTree, inspectPglite, restorePglite } from '../scripts/backup-lib.mjs';

const clock = () => new Date('2030-07-01T10:00:00Z');

async function contentHash(store: Store) {
  const parts = [];
  for (const scope of ['pessoal', 'profissional'] as const) {
    const state = await store.getState(store.owner.id, scope);
    const events = await store.getEvents(store.owner.id, scope);
    parts.push({ scope, projects: state.projects, tasks: state.tasks, revision: state.revision, events: events.items });
  }
  return createHash('sha256').update(JSON.stringify({ owner: store.owner, parts })).digest('hex');
}

test('restauração ensaiada: backup → restore em diretório novo → mesmas contagens, hashes e conteúdo', async () => {
  const base = await mkdtemp(join(await realpath(tmpdir()), 'imperador-g5-restore-'));
  const source = join(base, 'origem');
  try {
    const store = await createStore({ dataDir: source, clock });
    const run = (command: Command) => store.execute(store.owner.id, { operationId: randomUUID(), command });
    const project = await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Ensaio', outcome: 'Restaurar sem perda.' } as Command);
    for (const title of ['[Fictício] Tarefa A', '[Fictício] Tarefa B'])
      await run({ type: 'task.create', scope: 'pessoal', projectId: project.receipt.entityId, title, dueDate: '2030-07-10' } as Command);
    await run({ type: 'project.create', scope: 'profissional', name: '[Fictício] Outro âmbito', outcome: 'Isolamento.' } as Command);
    const before = await contentHash(store);
    await store.close();

    const sourceInspection = await inspectPglite(source);
    const backup = join(base, 'backup');
    const manifest = await backupPglite({ source, dest: backup, now: clock() });
    assert.equal(manifest.schemaVersion ?? sourceInspection.schemaVersion, 60);
    const restored = join(base, 'restaurado');
    await restorePglite({ backup, dest: restored, now: clock() });

    assert.deepEqual(await hashTree(join(restored, 'postgres')), await hashTree(join(source, 'postgres')), 'arquivos idênticos');
    const restoredInspection = await inspectPglite(restored);
    assert.deepEqual(restoredInspection, sourceInspection, 'schema_version e contagens por tabela iguais');
    assert.ok(restoredInspection.tables.projects >= 2 && restoredInspection.tables.tasks >= 2);

    const reopened = await createStore({ dataDir: restored, clock });
    try {
      assert.equal(await contentHash(reopened), before, 'conteúdo lido pela aplicação idêntico');
    } finally {
      await reopened.close();
    }
  } finally {
    await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
