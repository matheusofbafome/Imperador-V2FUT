// Item 4 — Dot opera o Financeiro inteiro por HTTP real (dados fictícios), com CAS, idempotência e origem.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

const NOW = new Date('2030-02-15T10:00:00Z');

test('Dot: contas, categorias, títulos, baixa, estorno, transferência, séries e orçamento por HTTP', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-finance-http-'));
  const store = await createStore({ dataDir: directory, clock: () => NOW });
  const server = createApp({ store });
  const calls: SuccessfulHttpCall[] = [];
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await store.registerDotCredential(token);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function call(method: string, path: string, options: { body?: unknown; ifMatch?: string; key?: string; scope?: string } = {}) {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (method !== 'GET') headers['Idempotency-Key'] = options.key ?? randomUUID();
      if (options.ifMatch !== undefined) headers['If-Match'] = options.ifMatch;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const url = `${base}/api/v1/finance${path}${path.includes('?') ? '&' : '?'}scope=${options.scope ?? 'pessoal'}`;
      const response = await fetch(url, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
      const body = (await response.json()) as any;
      if (response.ok) calls.push({ method, path: `/api/v1/finance${path.split('?')[0]}` });
      return { status: response.status, body, etag: response.headers.get('etag') };
    }
    const ok = async (r: Promise<{ status: number; body: any; etag: string | null }>, status = 201) => {
      const value = await r;
      assert.equal(value.status, status, JSON.stringify(value.body));
      return value;
    };

    // Categorias e contas.
    const cat = (await ok(call('POST', '/categories', { body: { name: 'Moradia fictícia', nature: 'expense' } }))).body;
    assert.equal(cat.receipt.source, 'dot');
    const catId = cat.receipt.entityId;
    await ok(call('PATCH', `/categories/${catId}`, { body: { name: 'Casa fictícia' }, ifMatch: '"1"' }));
    const extra = (await ok(call('POST', '/categories', { body: { name: 'Temporária', nature: 'income' } }))).body.receipt.entityId;
    await ok(call('POST', `/categories/${extra}/archive`, { body: {}, ifMatch: '"1"' }));
    await ok(call('POST', `/categories/${extra}/restore`, { body: {}, ifMatch: '"2"' }));
    const account = { name: 'Conta A', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'EUR', openingCents: 100000, openingDate: '2030-01-01' };
    const a = (await ok(call('POST', '/accounts', { body: account }))).body.receipt.entityId;
    const b = (await ok(call('POST', '/accounts', { body: { ...account, name: 'Conta B', openingCents: 0 } }))).body.receipt.entityId;
    await ok(call('PATCH', `/accounts/${b}`, { body: { ...account, name: 'Conta B', nickname: 'Reserva', openingCents: 0 }, ifMatch: '"1"' }));
    await ok(call('POST', `/accounts/${b}/archive`, { body: {}, ifMatch: '"2"' }));
    await ok(call('POST', `/accounts/${b}/restore`, { body: {}, ifMatch: '"3"' }));
    assert.equal((await call('POST', '/accounts', { body: { ...account, type: 'x' } })).status, 400);
    assert.equal((await call('POST', '/accounts', { body: account })).status, 409, 'conta equivalente');
    const book = await ok(call('GET', '/book'), 200);
    assert.deepEqual(book.body.accounts.map((x: any) => x.name).sort(), ['Conta A', 'Conta B']);

    // Título, baixa idempotente, CAS, estorno.
    const obligation = { direction: 'pay', currency: 'EUR', description: 'Aluguel fictício', amountCents: 10000, dueDate: '2030-02-20', competence: '2030-02', categoryId: catId, projectIds: [] };
    const oId = (await ok(call('POST', '/obligations', { body: obligation }))).body.receipt.entityId;
    let detail = await ok(call('GET', `/obligations/${oId}`), 200);
    assert.equal(detail.etag, '"1"');
    const { direction: _d, currency: _c, ...editable } = obligation;
    await ok(call('PATCH', `/obligations/${oId}`, { body: { ...editable, description: 'Aluguel de fevereiro (fictício)' }, ifMatch: '"1"' }));
    assert.equal((await call('PATCH', `/obligations/${oId}`, { body: editable, ifMatch: '"1"' })).status, 409);
    const key = randomUUID();
    const settle = { accountId: a, date: '2030-02-15', amountCents: 3000 };
    await ok(call('POST', `/obligations/${oId}/settlements`, { body: settle, ifMatch: '"2"', key }));
    assert.equal((await call('POST', `/obligations/${oId}/settlements`, { body: settle, ifMatch: '"2"', key })).status, 200);
    assert.equal((await call('POST', `/obligations/${oId}/settlements`, { body: { ...settle, amountCents: 1 }, ifMatch: '"2"', key })).status, 409, 'mesma chave, outro pedido');
    assert.equal((await call('POST', `/obligations/${oId}/settlements`, { body: { ...settle, amountCents: 7001 }, ifMatch: '"3"' })).status, 409);
    detail = await ok(call('GET', `/obligations/${oId}`), 200);
    assert.equal(detail.body.obligation.remainingCents, 7000);
    const movementId = detail.body.movements[0].id;
    await ok(call('POST', `/movements/${movementId}/reverse`, { body: { date: '2030-02-15', reason: 'Duplicidade fictícia' } }));
    assert.equal((await ok(call('GET', `/obligations/${oId}`), 200)).body.obligation.remainingCents, 10000);
    await ok(call('POST', `/obligations/${oId}/cancel`, { body: { reason: 'Contrato fictício encerrado' }, ifMatch: '"4"' }));
    const list = await ok(call('GET', '/obligations?month=2030-02&status=cancelled'), 200);
    assert.deepEqual(list.body.map((x: any) => x.id), [oId]);

    // Transferência e extrato.
    await ok(call('POST', '/transfers', { body: { fromAccountId: a, toAccountId: b, date: '2030-02-10', amountCents: 2500, description: 'Reserva' } }));
    const statement = await ok(call('GET', `/accounts/${b}`), 200);
    assert.equal(statement.body.account.balanceCents, 2500);
    assert.equal(statement.etag, `"${statement.body.account.version}"`);

    // Séries: prévia pura, criação, cancelamento futuro.
    const series = { mode: 'installments', monthlyCents: null, totalCents: 10000, count: 3, firstDueDate: '2030-01-31' };
    const preview = await ok(call('POST', '/series/preview', { body: series }), 200);
    assert.deepEqual(preview.body.map((x: any) => x.amountCents), [3333, 3333, 3334]);
    const sId = (await ok(call('POST', '/series', { body: { ...series, direction: 'pay', description: 'Curso fictício', currency: 'EUR', categoryId: catId, projectIds: [] } }))).body.receipt.entityId;
    assert.equal((await ok(call('GET', '/series'), 200)).body.length, 1);
    const sDetail = await ok(call('GET', `/series/${sId}`), 200);
    assert.deepEqual(sDetail.body.obligations.map((x: any) => x.dueDate), ['2030-01-31', '2030-02-28', '2030-03-31']);
    await ok(call('POST', `/series/${sId}/cancel-future`, { body: { from: '2030-03-01' }, ifMatch: sDetail.etag! }));

    // Orçamento: "0" cria, versão atualiza, exclusão volta a não definido.
    const budget = { categoryId: catId, month: '2030-02', currency: 'EUR', amountCents: 5000 };
    const created = await ok(call('PUT', '/budgets', { body: budget, ifMatch: '"0"' }));
    await ok(call('PUT', '/budgets', { body: { ...budget, amountCents: 4000 }, ifMatch: '"1"' }));
    const lines = await ok(call('GET', '/budgets?month=2030-02&currency=EUR'), 200);
    const line = lines.body.find((x: any) => x.categoryId === catId);
    assert.equal(line.budget.amountCents, 4000);
    assert.equal(line.committedCents, 3333);
    await ok(call('DELETE', `/budgets/${created.body.receipt.entityId}`, { body: {}, ifMatch: '"2"' }));
    const overview = await ok(call('GET', '/overview?month=2030-02'), 200);
    assert.ok(overview.body.review.some((r: any) => r.kind === 'overdue'));

    const pending = await ok(call('GET', '/unclassified'), 200);
    assert.deepEqual(Object.keys(pending.body).sort(), ['movements', 'obligationMatches', 'openObligations', 'rules', 'suggestions']);
    const recon = await ok(call('GET', '/reconciliation'), 200);
    assert.deepEqual(Object.keys(recon.body).sort(), ['items', 'openObligations']);

    // Isolamento: o profissional não vê nem opera o livro pessoal.
    assert.equal((await call('GET', `/obligations/${oId}`, { scope: 'profissional' })).status, 404);
    assert.deepEqual((await ok(call('GET', '/book', { scope: 'profissional' }), 200)).body.accounts, []);

    const document = JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'));
    assertHttpCoverage('finance', calls, document);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-finance-http-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
