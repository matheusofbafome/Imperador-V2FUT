import { readFile as readContract } from 'node:fs/promises';
// G2 — configurações, busca por âmbito e exportação verificável. Dados fictícios, banco temporário (mkdtemp).
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import {
  canonicalJson,
  DomainError,
  isValidTimeZone,
  likePattern,
  parseHealthExportRequest,
  parseSettingsCommand,
} from '@imperador/domain';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import { verifyExport } from '../apps/api/src/export';
import { resolveDataState } from '../apps/web/src/states/data-state';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

const NOW = new Date('2030-02-15T10:00:00Z');
const code = (expected: string) => (error: unknown) => error instanceof DomainError && error.code === expected;

test('domínio: fuso IANA, comando de configurações, LIKE literal, JSON canônico e pedido seletivo da Saúde', () => {
  assert.ok(isValidTimeZone('Europe/Madrid') && isValidTimeZone('America/Sao_Paulo') && isValidTimeZone('UTC'));
  assert.ok(!isValidTimeZone('Marte/Base') && !isValidTimeZone('') && !isValidTimeZone('../etc'));
  const base = { type: 'settings.update', scope: 'pessoal', expectedVersion: 0, displayName: ' [Fictício] Ana ', timeZone: 'Europe/Lisbon', hideFinanceValues: true };
  assert.equal(parseSettingsCommand(base)?.displayName, '[Fictício] Ana');
  assert.throws(() => parseSettingsCommand({ ...base, timeZone: 'Lua/Crater' }), code('VALIDATION_ERROR'));
  assert.throws(() => parseSettingsCommand({ ...base, extra: 1 }), code('VALIDATION_ERROR'));
  assert.equal(likePattern('50%_a\\b'), '%50\\%\\_a\\\\b%');
  assert.equal(canonicalJson({ b: [1, { d: 2, c: null }], a: 'x' }), '{"a":"x","b":[1,{"c":null,"d":2}]}');
  assert.deepEqual(parseHealthExportRequest({ from: '2030-01-01', to: '2030-02-15', fields: 'note,mood' }).fields, ['mood', 'note']);
  assert.throws(() => parseHealthExportRequest({ from: '2030-02-16', to: '2030-02-15', fields: 'mood' }), code('VALIDATION_ERROR'));
  assert.throws(() => parseHealthExportRequest({ from: '2030-01-01', to: '2030-02-15', fields: 'senha' }), code('VALIDATION_ERROR'));
  // Estados de dados: vazio inicial × filtro sem resultado × erro × carregando × falta de configuração.
  assert.equal(resolveDataState({ loading: true }), 'loading');
  assert.equal(resolveDataState({ error: 'x', loading: true }), 'error');
  assert.equal(resolveDataState({ configured: false, total: 0 }), 'not-configured');
  assert.equal(resolveDataState({ total: 0 }), 'initial-empty');
  assert.equal(resolveDataState({ total: 3, visible: 0 }), 'filtered-empty');
  assert.equal(resolveDataState({ total: 3, visible: 3 }), 'ready');
});

test('HTTP (Dot): configurações idempotentes, busca sem vazar âmbito e exportação verificável sem segredos', async () => {
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'imperador-g2-'));
  const store = await createStore({ dataDir: directory, clock: () => NOW });
  const server = createApp({ store });
  const calls: SuccessfulHttpCall[] = [];
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await store.registerDotCredential(token);
    const user = { source: 'user', actorId: 'user:local' } as const;
    await store.execute(store.owner.id, { operationId: randomUUID(), command: { type: 'project.create', scope: 'pessoal', name: '[Fictício] Farol pessoal', outcome: 'Concluir o farol' } }, user);
    await store.execute(store.owner.id, { operationId: randomUUID(), command: { type: 'project.create', scope: 'profissional', name: '[Fictício] Farol do cliente', outcome: 'Entregar' } }, user);
    await store.execute(store.owner.id, { operationId: randomUUID(), command: { type: 'healthCheckin.create', scope: 'pessoal', date: '2030-02-14', mood: 'good', energy: 4, sleepMinutes: 420, trainingMinutes: null, note: 'Caminhada até o farol' } }, user);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function call(method: string, path: string, options: { body?: unknown; ifMatch?: string; key?: string } = {}) {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (method !== 'GET') headers['Idempotency-Key'] = options.key ?? randomUUID();
      if (options.ifMatch !== undefined) headers['If-Match'] = options.ifMatch;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(`${base}${path}`, { method, headers, ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
      const text = await response.text();
      if (response.ok) calls.push({ method, path: path.split('?')[0] });
      return { status: response.status, body: JSON.parse(text) as any, text, headers: response.headers };
    }
    // Configurações
    const initial = await call('GET', '/api/v1/settings?scope=pessoal');
    assert.equal(initial.body.version, 0);
    assert.equal(initial.body.timeZone, 'Europe/Madrid');
    assert.equal(initial.body.channels.email, 'future');
    const input = { displayName: '[Fictício] Ana', timeZone: 'America/Sao_Paulo', hideFinanceValues: true };
    assert.equal((await call('PUT', '/api/v1/settings?scope=pessoal', { body: input })).status, 428);
    const key = randomUUID();
    const saved = await call('PUT', '/api/v1/settings?scope=pessoal', { body: input, ifMatch: '"0"', key });
    assert.equal(saved.status, 201, saved.text);
    assert.equal(saved.body.receipt.source, 'dot');
    assert.equal(saved.body.receipt.commandType, 'settings.update');
    assert.equal((await call('PUT', '/api/v1/settings?scope=pessoal', { body: input, ifMatch: '"0"', key })).body.receipt.replayed, true);
    assert.equal((await call('PUT', '/api/v1/settings?scope=pessoal', { body: input, ifMatch: '"0"' })).status, 409);
    const read = await call('GET', '/api/v1/settings?scope=profissional');
    assert.equal(read.headers.get('etag'), '"1"');
    assert.equal(read.body.timeZone, 'America/Sao_Paulo');
    // Busca por âmbito
    const personal = await call('GET', '/api/v1/search?scope=pessoal&q=farol');
    assert.deepEqual(personal.body.results.map((r: any) => r.kind).sort(), ['healthCheckin', 'project']);
    assert.ok(personal.body.results.every((r: any) => r.path.startsWith('/')));
    const professional = await call('GET', '/api/v1/search?scope=profissional&q=farol');
    assert.deepEqual(professional.body.results.map((r: any) => r.title), ['[Fictício] Farol do cliente']);
    assert.ok(!professional.body.searched.includes('healthCheckin') && !professional.body.searched.includes('financeObligation'));
    assert.equal((await call('GET', '/api/v1/search?scope=pessoal&q=%25')).status, 400);
    assert.equal((await call('GET', '/api/v1/search?scope=pessoal&q=100%25')).body.results.length, 0);
    // Exportação por âmbito
    const exported = await call('GET', '/api/v1/export?scope=pessoal');
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get('content-disposition') ?? '', /^attachment; filename="imperador-pessoal-/);
    assert.deepEqual(verifyExport(exported.body), { ok: true, problems: [] });
    assert.equal(exported.body.manifest.schemaVersion >= 27, true);
    assert.equal(exported.body.manifest.counts.projects, 1);
    assert.ok(!('health_checkins' in exported.body.manifest.counts), 'módulos descontinuados ficam fora da exportação');
    assert.ok(!('agent_credentials' in exported.body.data));
    const content = JSON.stringify(exported.body.data);
    assert.ok(!exported.text.includes(token) && !/token_hash|request_hash/.test(content));
    assert.ok(exported.body.manifest.excluded.columns.command_receipts.includes('request_hash'));
    const tampered = structuredClone(exported.body);
    tampered.data.projects[0].name = 'alterado';
    assert.equal(verifyExport(tampered).ok, false);
    const removed = structuredClone(exported.body);
    removed.data.projects = [];
    assert.ok(verifyExport(removed).problems.some((p) => p.includes('Contagem divergente')));
    const work = await call('GET', '/api/v1/export?scope=profissional');
    assert.ok(verifyExport(work.body).ok);
    assert.ok(Object.keys(work.body.data).every((table) => !/^(health_|finance_)/.test(table)));
    assert.equal(work.body.manifest.counts.projects, 1);
    // Exportação seletiva da Saúde
    const health = await call('GET', '/api/v1/export/health?scope=pessoal&from=2030-02-01&to=2030-02-15&fields=mood,sleepMinutes');
    assert.ok(verifyExport(health.body).ok);
    assert.deepEqual(Object.keys(health.body.data), ['checkins']);
    assert.equal(health.body.data.checkins[0].mood, 'good');
    assert.equal(health.body.data.checkins[0].sleepMinutes, 420);
    assert.ok(!('note' in health.body.data.checkins[0]) && !('energy' in health.body.data.checkins[0]));
    assert.equal((await call('GET', '/api/v1/export/health?scope=profissional&from=2030-02-01&to=2030-02-15&fields=mood')).status, 400);
    assertHttpCoverage('g2', calls, JSON.parse(await readContract(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8')));
    assert.ok(calls.length >= 8);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-g2-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
