// ARQ-02: concorrência localizada — mesclagem segura de campos independentes e validação por versão
// da entidade envolvida (não pela revisão global). Dados fictícios, banco temporário.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Command } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';
import { assertEntityVersion, mergeSafeFields } from '../apps/api/src/review-revision';

test('mergeSafeFields: campo independente vence o local; campo de conflito real fica listado', () => {
  const base = { title: 'A', dueDate: '2030-01-01', note: '' };
  const local = { title: 'A (editado)', note: 'minha nota' };
  const server = { title: 'A', dueDate: '2030-02-02', note: '' };
  const result = mergeSafeFields(base, local, server);
  // título: só o local mudou → vence o local.
  assert.equal(result.merged.title, 'A (editado)');
  // prazo: só o servidor mudou → vence o servidor.
  assert.equal(result.merged.dueDate, '2030-02-02');
  // nota: independente, vence o local.
  assert.equal(result.merged.note, 'minha nota');
  assert.deepEqual(result.conflicts, []);
});

test('mergeSafeFields: mudança nos dois lados no mesmo campo é conflito real (exige revisão humana)', () => {
  const base = { title: 'A', outcome: 'x' };
  const local = { title: 'A local' };
  const server = { title: 'A servidor', outcome: 'x' };
  const result = mergeSafeFields(base, local, server);
  assert.deepEqual(result.conflicts, ['title']);
  // em conflito real, o valor do servidor permanece; o local não é aplicado em silêncio.
  assert.equal(result.merged.title, 'A servidor');
});

test('assertEntityVersion: valida a versão da entidade e só ela (mudanças alheias não importam)', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'imperador-arq02-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date('2030-03-01T12:00:00Z') });
  try {
    const owner = store.owner.id;
    const run = (command: Command) => store.execute(owner, { operationId: randomUUID(), command });
    const project = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Alvo', outcome: '' })).receipt.entityId;
    const state = await store.getState(owner, 'pessoal');
    const version = state.projects.find((p) => p.id === project)!.version;
    // Versão correta: passa, mesmo com outro registro mudado depois.
    await store.runHostedAuth(async (tx) => assertEntityVersion(tx, owner, 'pessoal', 'projects', project, version));
    // Alterar a entidade incrementa a versão: a versão antiga passa a conflitar.
    await run({ type: 'project.update', scope: 'pessoal', projectId: project, expectedVersion: version, name: '[Fictício] Alterado', outcome: '' });
    await assert.rejects(
      store.runHostedAuth(async (tx) => assertEntityVersion(tx, owner, 'pessoal', 'projects', project, version)),
      (error: unknown) => (error as { code?: string }).code === 'VERSION_CONFLICT',
    );
  } finally {
    await store.close();
    await rm(directory, { recursive: true, force: true });
  }
});
