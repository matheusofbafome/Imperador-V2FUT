// F3 — Dot opera importação de extrato e cenários por HTTP real (dados [Fictício], banco temporário).
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

const NOW = new Date('2030-02-15T10:00:00Z');

test('Dot: prévia e confirmação de extrato CSV, cenários simulados/salvos/excluídos por HTTP', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-f3-http-'));
  // A migração 048 (FIN) pode ainda não estar registrada no store: aplica-a (idempotente, sem mexer na versão) antes do uso.
  await (await createStore({ dataDir: directory, clock: () => NOW })).close();
  const raw = await PGlite.create(join(directory, 'postgres'));
  await raw.exec((await readFile(new URL('../database/048_fin_importacao_cambio.sql', import.meta.url), 'utf8')).replace(/UPDATE schema_version[^\n]*\n?/, ''));
  await raw.close();
  const store = await createStore({ dataDir: directory, clock: () => NOW });
  const server = createApp({ store });
  const calls: SuccessfulHttpCall[] = [];
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await store.registerDotCredential(token);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function call(method: string, path: string, options: { body?: unknown; ifMatch?: string; key?: string } = {}) {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (method !== 'GET') headers['Idempotency-Key'] = options.key ?? randomUUID();
      if (options.ifMatch !== undefined) headers['If-Match'] = options.ifMatch;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(`${base}/api/v1/finance${path}${path.includes("?") ? "&" : "?"}scope=pessoal`, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
      const body = (await response.json()) as any;
      if (response.ok && /^\/(imports|scenarios)/.test(path.split('?')[0])) calls.push({ method, path: `/api/v1/finance${path.split('?')[0].replace(/[0-9a-f-]{36}/, '{id}')}` });
      return { status: response.status, body, etag: response.headers.get('etag') };
    }
    const ok = async (r: Promise<{ status: number; body: any; etag: string | null }>, status = 201) => {
      const value = await r;
      assert.equal(value.status, status, JSON.stringify(value.body));
      return value;
    };
    const account = (
      await ok(call('POST', '/accounts', { body: { name: 'Conta [Fictício]', institution: 'Banco Fictício', nickname: '', kind: 'checking', currency: 'BRL', openingCents: 50000, openingDate: '2030-01-01' } }))
    ).body.receipt.entityId;
    const category = (await ok(call('POST', '/categories', { body: { name: 'Lazer [Fictício]', nature: 'expense' } }))).body.receipt.entityId;

    // Importação: prévia não grava; confirmação idempotente com origem dot.
    const mapping = { delimiter: ';', hasHeader: true, dateColumn: 0, descriptionColumn: 1, amountColumn: 2, externalIdColumn: null, invertSign: false };
    const input = { accountId: account, fileName: 'extrato-ficticio.csv', csv: 'Data;Descrição;Valor\n01/02/2030;Cinema [Fictício];-45,90\n02/02/2030;Pix recebido [Fictício];1.200,00', mapping };
    const preview = (await ok(call('POST', '/imports/preview', { body: input }), 200)).body;
    assert.deepEqual(preview.counts, { new: 2, duplicate: 0, conflict: 0, invalid: 0 });
    assert.equal((await ok(call('GET', '/imports'), 200)).body.length, 0, 'prévia não cria lote');
    const key = randomUUID();
    const confirm = { ...input, previewToken: preview.previewToken, decisions: [] };
    const saved = (await ok(call('POST', '/imports', { body: confirm, key }))).body;
    assert.equal(saved.receipt.source, 'dot');
    assert.equal((await call('POST', '/imports', { body: confirm, key })).status, 200, 'repetição idempotente');
    assert.equal((await call('POST', '/imports', { body: { ...confirm, fileName: 'outro.csv' }, key })).status, 409, 'mesma chave, outro pedido');
    assert.equal((await call('POST', '/imports', { body: confirm })).status, 409, 'prévia obsoleta');
    const batches = (await ok(call('GET', '/imports'), 200)).body;
    assert.deepEqual([batches.length, batches[0].importedCount, batches[0].source], [1, 2, 'dot']);
    const detail = (await ok(call('GET', `/accounts/${account}`), 200)).body;
    assert.equal(detail.account.balanceCents, 50000 - 4590 + 120000);
    assert.equal((await call('POST', '/imports/preview', { body: { ...input, extra: 1 } })).status, 400);
    // FIN-06: o mapeamento guardado na conta volta por GET (nulo antes de existir).
    assert.equal((await ok(call('GET', `/imports/mapping?accountId=${account}`), 200)).body, null);
    const tooMany = `Data;Descrição;Valor\n${'01/02/2030;X;-1,00\n'.repeat(2001)}`;
    assert.equal((await call('POST', '/imports/preview', { body: { ...input, csv: tooMany } })).status, 400, 'limite de linhas');
    assert.equal((await call('POST', '/imports/preview', { body: { ...input, csv: 'x'.repeat(200_001) } })).status, 400, 'limite de caracteres');

    // Cenários: simular é puro; salvar, ler com ETag, excluir com If-Match.
    const definition = { currency: 'BRL', months: 6, adjustments: [{ kind: 'categoryCut', categoryId: category, percent: 20 }, { kind: 'expense', description: 'Curso [Fictício]', amountCents: 15000, recurring: true, startMonth: '2030-03' }] };
    const simulated = (await ok(call('POST', '/scenarios/simulate', { body: definition }), 200)).body;
    assert.equal(simulated.months.length, 6);
    assert.equal(simulated.startBalanceCents, 50000 - 4590 + 120000);
    assert.deepEqual((await ok(call('GET', '/scenarios'), 200)).body, []);
    const created = (await ok(call('POST', '/scenarios', { body: { name: 'Curso novo [Fictício]', ...definition } }))).body;
    assert.equal(created.receipt.source, 'dot');
    const id = created.receipt.entityId;
    const read = await ok(call('GET', `/scenarios/${id}`), 200);
    assert.equal(read.etag, '"1"');
    assert.deepEqual(read.body.projection, simulated);
    assert.equal((await call('DELETE', `/scenarios/${id}`, { body: {} })).status, 428);
    assert.equal((await call('DELETE', `/scenarios/${id}`, { body: {}, ifMatch: '"2"' })).status, 409);
    await ok(call('DELETE', `/scenarios/${id}`, { body: {}, ifMatch: '"1"' }));
    assert.equal((await call('GET', `/scenarios/${id}`)).status, 404);
    assert.equal((await call('PATCH', `/scenarios/${id}`, { body: {} })).status, 405);

    // G4 — desfazer o lote inteiro pelo Dot: estorna os movimentos e recusa repetir com outra chave.
    const undoBody = { date: '2030-02-10', reason: 'Extrato importado em duplicidade [Fictício]' };
    const undone = (await ok(call('POST', `/imports/${batches[0].id}/undo`, { body: undoBody }))).body;
    assert.equal(undone.receipt.source, 'dot');
    assert.equal((await ok(call('GET', `/accounts/${account}`), 200)).body.account.balanceCents, 50000);
    assert.equal((await call('POST', `/imports/${batches[0].id}/undo`, { body: undoBody })).status, 409, 'lote já desfeito');

    assert.deepEqual([...new Set(calls.map((c) => `${c.method} ${c.path}`))].sort(), [
      'DELETE /api/v1/finance/scenarios/{id}',
      'GET /api/v1/finance/imports',
      'GET /api/v1/finance/imports/mapping',
      'GET /api/v1/finance/scenarios',
      'GET /api/v1/finance/scenarios/{id}',
      'POST /api/v1/finance/imports',
      'POST /api/v1/finance/imports/preview',
      'POST /api/v1/finance/imports/{id}/undo',
      'POST /api/v1/finance/scenarios',
      'POST /api/v1/finance/scenarios/simulate',
    ]);
    const contract = JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'));
    assertHttpCoverage('financeF3', calls, contract);
    assertHttpCoverage('g4', calls, contract);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-f3-http-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
