// BIB-07: avisos documentais (vencimento, pendência, revisão) sem afirmar envio/aceite sem evidência.
import assert from 'node:assert/strict';
import test from 'node:test';
import { documentNoticeCandidates, noticeKinds } from '@imperador/domain';
import { fixture } from './pro-fixture';

test('domínio: janela de 30 dias, pendente, revisão e silenciamento', () => {
  const rows = [
    { id: 'a', title: 'Contrato', validUntil: '2030-03-20', documentState: 'accepted' as const, reviewState: 'current' as const },
    { id: 'b', title: 'Alvará', validUntil: '2031-01-01', documentState: 'prepared' as const, reviewState: 'needs-review' as const },
  ];
  const out = documentNoticeCandidates({ today: '2030-03-04', muted: [], rows });
  assert.deepEqual(out.map((c) => c.triggerKey), ['document_due:a:2030-03-20:expiry', 'document_due:b:pending:prepared', 'document_due:b:review']);
  assert.ok(out.every((c) => c.kind === 'document_due' && !/aceit|valid/i.test(c.body.replace('Validade registrada', ''))));
  assert.deepEqual(documentNoticeCandidates({ today: '2030-03-04', muted: ['document_due'], rows }), []);
  assert.ok(noticeKinds.includes('document_due'));
});

test('servidor gera os avisos uma única vez por gatilho', async (t) => {
  const { run, store, owner } = await fixture(t, 'bib07');
  const details = { body: '', course: '', module: '', tags: [], reviewState: 'needs-review' };
  const created = await run({
    type: 'knowledge.create', scope: 'pessoal', document: true,
    reference: { title: '[Fictício] Seguro', kind: 'text', locator: 'Pasta', excerpt: '', provenance: '', atenaAllowed: false },
    details,
  });
  await store.generateNotices(new Date('2030-03-04T12:00:00Z'));
  await store.generateNotices(new Date('2030-03-04T12:30:00Z'));
  const list = (await store.queryNotices(owner, 'pessoal', { status: 'all' })) as { items: Array<{ kind: string; triggerKey: string; body: string }> };
  const docs = list.items.filter((n) => n.kind === 'document_due');
  assert.ok(docs.length >= 1 && docs.some((n) => n.triggerKey.endsWith(':review')), JSON.stringify(list).slice(0, 400));
  assert.equal(new Set(docs.map((n) => n.triggerKey)).size, docs.length);
});
