// BIB-02/04/08: anotações, conexões estáveis, backlinks e compartilhamento explícito (dados fictícios).
import assert from 'node:assert/strict';
import test from 'node:test';
import type { KnowledgeEntry } from '@imperador/contracts';
import { assertHttpCoverage } from './http-coverage';
import { fixture } from './pro-fixture';

const details = { body: 'Texto fictício para leitura.', course: '', module: '', tags: [], reviewState: 'current' };
const input = (title: string) => ({ title, kind: 'text', locator: 'Livro', excerpt: '', provenance: '', atenaAllowed: false });

async function setup(t: Parameters<typeof fixture>[0]) {
  const f = await fixture(t, 'bib04');
  const create = async (title: string, scope = 'pessoal') =>
    (await f.run({ type: 'knowledge.create', scope, reference: input(title), details, document: false })).receipt.entityId as string;
  const entry = async (id: string, scope = 'pessoal') =>
    (await f.store.queryKnowledge(f.owner, scope as 'pessoal', { view: 'entry', referenceId: id })) as KnowledgeEntry;
  return { ...f, create, entry };
}

test('anotação: cria, atualiza com controle de versão e remove', async (t) => {
  const { run, create, entry } = await setup(t);
  const id = await create('[Fictício] Livro A');
  const base = { type: 'knowledge.annotation.save', scope: 'pessoal', referenceId: id, fileId: null, page: null };
  const note = (await run({ ...base, annotationId: null, expectedVersion: 0, kind: 'highlight', start: 0, end: 5, quote: 'Texto', note: 'Importante' })).receipt.entityId as string;
  let annotations = (await entry(id)).annotations!;
  assert.equal(annotations.length, 1);
  assert.equal(annotations[0].quote, 'Texto');
  await assert.rejects(run({ ...base, annotationId: note, expectedVersion: 9, kind: 'highlight', start: 0, end: 5, quote: 'Texto', note: '' }));
  await run({ ...base, annotationId: note, expectedVersion: 1, kind: 'highlight', start: 0, end: 5, quote: 'Texto', note: 'Revisado' });
  annotations = (await entry(id)).annotations!;
  assert.equal(annotations[0].note, 'Revisado');
  await assert.rejects(run({ ...base, annotationId: null, expectedVersion: 0, kind: 'highlight', start: 0, end: 5, quote: '', note: '' }));
  await run({ type: 'knowledge.annotation.delete', scope: 'pessoal', referenceId: id, annotationId: note, expectedVersion: 2 });
  assert.equal((await entry(id)).annotations!.length, 0);
});

test('conexões por ID sobrevivem a renomear; backlinks derivados; âmbitos não se misturam', async (t) => {
  const { run, create, entry } = await setup(t);
  const a = await create('[Fictício] Nota A');
  const b = await create('[Fictício] Nota B');
  const other = await create('[Fictício] Profissional', 'profissional');
  const project = (await run({ type: 'project.create', scope: 'pessoal', name: '[Fictício] Projeto' })).receipt.entityId as string;
  const ann = (await run({ type: 'knowledge.annotation.save', scope: 'pessoal', referenceId: a, annotationId: null, expectedVersion: 0, fileId: null, kind: 'note', page: null, start: null, end: null, quote: '', note: 'Bloco' })).receipt.entityId as string;
  const link = (kind: string, id: string, anchorId: string | null = null) =>
    run({ type: 'knowledge.connect', scope: 'pessoal', referenceId: a, targetKind: kind, targetId: id, anchorId, label: 'relacionada' });
  await link('reference', b, ann);
  await link('project', project);
  await assert.rejects(link('reference', b, ann), /já existe/);
  await assert.rejects(link('reference', other));
  await assert.rejects(link('reference', a));
  // renomear o alvo não quebra a conexão
  const current = (await entry(b)).reference;
  await run({ type: 'knowledge.configure', scope: 'pessoal', referenceId: b, expectedVersion: current.version, reference: { ...input('[Fictício] Nota B renomeada') }, details });
  const connections = (await entry(a)).connections!;
  assert.equal(connections.length, 2);
  assert.equal(connections.find((c) => c.targetKind === 'reference')!.targetTitle, '[Fictício] Nota B renomeada');
  const backlinks = (await entry(b)).backlinks!;
  assert.deepEqual(backlinks.map((x) => [x.fromReferenceId, x.anchorId]), [[a, ann]]);
  // remover a âncora preserva a conexão
  await run({ type: 'knowledge.annotation.delete', scope: 'pessoal', referenceId: a, annotationId: ann, expectedVersion: 1 });
  assert.equal((await entry(b)).backlinks![0].anchorId, null);
  const conn = (await entry(a)).connections!.find((c) => c.targetKind === 'project')!;
  await run({ type: 'knowledge.disconnect', scope: 'pessoal', referenceId: a, connectionId: conn.id, expectedVersion: conn.version });
  assert.equal((await entry(a)).connections!.length, 1);
});

test('compartilhamento entre âmbitos exige confirmação e cria cópia independente', async (t) => {
  const { run, create, entry } = await setup(t);
  const id = await create('[Fictício] Norma interna', 'profissional');
  const base = { type: 'knowledge.share', scope: 'profissional', referenceId: id, destinationScope: 'pessoal', includeBody: false };
  await assert.rejects(run({ ...base, confirm: false }));
  await assert.rejects(run({ ...base, destinationScope: 'profissional', confirm: true }));
  const copy = (await run({ ...base, confirm: true })).receipt.entityId as string;
  const shared = await entry(copy, 'pessoal');
  assert.equal(shared.reference.title, '[Fictício] Norma interna');
  assert.equal(shared.details.body, '');
  assert.equal(shared.reference.atenaAllowed, false);
  assert.match(shared.reference.provenance, /Compartilhado/);
  await assert.rejects(run({ ...base, confirm: true }), /já foi compartilhada/);
});

test('rotas REST: anotação, conexão e compartilhamento usam o mesmo executor', async (t) => {
  const { createApp } = await import('../apps/api/src/app');
  const { randomUUID } = await import('node:crypto');
  const { create, store } = await setup(t);
  const server = createApp({ store });
  t.after(() => void server.close());
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const session = await fetch(`${base}/api/session`);
  const cookie = session.headers.get('set-cookie')!.split(';')[0];
  const { csrfToken } = (await session.json()) as { csrfToken: string };
  const calls: Array<{ method: string; path: string }> = [];
  const post = async (path: string, body: unknown) => {
    const response = await fetch(`${base}/api/v1/knowledge/${path}?scope=pessoal`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: base, 'X-CSRF-Token': csrfToken, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
      body: JSON.stringify(body),
    });
    if (response.ok) calls.push({ method: 'POST', path: `/api/v1/knowledge/${path}` });
    return { status: response.status, body: (await response.json()) as any };
  };
  const a = await create('[Fictício] REST A');
  const b = await create('[Fictício] REST B');
  const note = await post(`${a}/annotations`, { kind: 'note', quote: '', note: 'Via REST' });
  assert.equal(note.status, 200, JSON.stringify(note.body));
  const conn = await post(`${a}/connections`, { targetKind: 'reference', targetId: b });
  assert.equal(conn.status, 200, JSON.stringify(conn.body));
  const bad = await post(`${a}/share`, { destinationScope: 'profissional', includeBody: false, confirm: false });
  assert.equal(bad.status, 400);
  const shared = await post(`${a}/share`, { destinationScope: 'profissional', includeBody: false, confirm: true });
  assert.equal(shared.status, 200, JSON.stringify(shared.body));
  const annotationId = note.body.receipt.entityId as string;
  const del = await post(`${a}/annotations/delete`, { annotationId, expectedVersion: 1 });
  assert.equal(del.status, 200, JSON.stringify(del.body));
  const cut = await post(`${a}/connections/delete`, { connectionId: conn.body.receipt.entityId, expectedVersion: 1 });
  assert.equal(cut.status, 200, JSON.stringify(cut.body));
  const capture = await post('capture', { url: 'https://exemplo.org/guia', lookup: false });
  assert.equal(capture.status, 200, JSON.stringify(capture.body));
  const { readFile } = await import('node:fs/promises');
  const document = JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'));
  assertHttpCoverage('bib', calls, document);
});
