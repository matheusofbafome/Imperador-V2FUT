// PRO-01: projeto criado só com o nome (dados fictícios, banco temporário).
import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture as base } from './pro-fixture';

async function fixture(t: Parameters<typeof base>[0]) {
  const { run, state, owner } = await base(t, 'pro01');
  const project = async (id: string) => (await state()).projects.find((p) => p.id === id)!;
  void owner;
  return { run, project };
}

test('projeto só com nome: resultado vazio, editável depois', async (t) => {
  const { run, project } = await fixture(t);
  const id = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Reorganizar a garagem' })).receipt.entityId;
  let current = await project(id);
  assert.equal(current.outcome, '');
  await run({ type: 'project.update', scope: 'pessoal', projectId: id, expectedVersion: current.version, outcome: 'Garagem com prateleiras montadas.' });
  current = await project(id);
  assert.equal(current.outcome, 'Garagem com prateleiras montadas.');
  await run({ type: 'project.update', scope: 'pessoal', projectId: id, expectedVersion: current.version, outcome: '' });
  assert.equal((await project(id)).outcome, '');
});

test('nome continua obrigatório e resultado explícito continua aceito', async (t) => {
  const { run, project } = await fixture(t);
  await assert.rejects(run({ type: 'project.create', scope: 'pessoal', name: '   ' }));
  const id = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Viagem', outcome: 'Roteiro fechado.' })).receipt.entityId;
  assert.equal((await project(id)).outcome, 'Roteiro fechado.');
  await assert.rejects(run({ type: 'project.create', scope: 'pessoal', name: 'X', outcome: 'a'.repeat(2001) }));
});
