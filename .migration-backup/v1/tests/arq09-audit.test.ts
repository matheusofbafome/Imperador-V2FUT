// ARQ-09: a trilha de mutações (mutation_audit) é legível — campos alterados, anterior/posterior,
// id da operação, autor/origem/agente — com sensibilidade por módulo (financeiro/saúde vêm ocultos).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Command } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

test('getMutationAudit expõe campos alterados e redige módulos sensíveis', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-arq09-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2030-04-01T10:00:00Z') });
  try {
    const owner = store.owner.id;
    const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
    const project = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Projeto', outcome: '' })).receipt.entityId;
    const version = (await store.getState(owner, 'pessoal')).projects.find((p) => p.id === project)!.version;
    await run({ type: 'project.update', scope: 'pessoal', projectId: project, expectedVersion: version, name: '[Fictício] Renomeado', outcome: '' });
    await run({
      type: 'healthCheckin.create', scope: 'pessoal', date: '2030-04-01', mood: null, energy: 3,
      sleepMinutes: 420, trainingMinutes: null, note: '[Fictício] Bem',
    } as Command);

    const page = await store.getMutationAudit(owner, 'pessoal');
    assert.ok(page.items.length >= 3, 'pelo menos as três operações registradas');

    const byId = new Map(page.items.map((e) => [e.operationId, e]));
    for (const entry of page.items) {
      assert.match(entry.operationId, /[0-9a-f-]{36}/);
      assert.ok(Number.isInteger(entry.revision));
      assert.ok(['user', 'atena', 'dot'].includes(entry.source));
      assert.ok(entry.actorId);
    }

    // Operação de saúde é sensível: valores vêm redigidos.
    const health = page.items.find((e) => e.targetType === 'health');
    assert.ok(health, 'há auditoria de saúde');
    assert.equal(health.sensitive, true);
    assert.ok(health.changedFields.length > 0);
    for (const field of health.changedFields) {
      assert.equal(field.before, '[oculto]');
      assert.equal(field.after, '[oculto]');
    }

    // Atualização de projeto não é sensível e registra a mudança de versão (anterior 1 → posterior 2).
    const update = page.items.find((e) => e.commandType === 'project.update');
    assert.ok(update, 'há auditoria de atualização de projeto');
    assert.equal(update.sensitive, false);
    const versionChange = update.changedFields.find((f) => f.field === 'version');
    assert.ok(versionChange, 'campo "version" alterado');
    assert.equal(versionChange.before, 1);
    assert.equal(versionChange.after, 2);

    // Paginação descendente por revisão.
    const limited = await store.getMutationAudit(owner, 'pessoal', 0, 2);
    assert.equal(limited.items.length, 2);
    assert.ok(limited.nextCursor !== null || page.items.length <= 2);
    assert.ok(byId.has(limited.items[0].operationId));
  } finally {
    await store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
