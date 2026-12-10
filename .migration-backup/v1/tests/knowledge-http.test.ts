import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';

export const knowledgeHttpRoutes = [
  'GET /api/v1/knowledge',
  'POST /api/v1/knowledge',
  'GET /api/v1/knowledge/{id}',
  'PATCH /api/v1/knowledge/{id}',
  'POST /api/v1/knowledge/{id}/document',
  'POST /api/v1/knowledge/{id}/review',
  'PATCH /api/v1/knowledge/{id}/reading',
  'GET /api/v1/knowledge/{id}/study-links',
  'POST /api/v1/knowledge/sync/preview',
  'POST /api/v1/knowledge/sync/apply',
] as const;
test('Dot operates all knowledge routes with real receipts, concurrent CAS, pure preview and isolated reads', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-knowledge-http-'));
  const store = await createStore({
    dataDir: directory,
    clock: () => new Date('2030-02-04T12:00:00Z'),
  });
  const server = createApp({ store });
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      visited = new Set<string>();
    const session = await fetch(`${base}/api/session`);
    const cookie = session.headers.get('set-cookie')!.split(';')[0];
    const { csrfToken } = (await session.json()) as { csrfToken: string };
    async function call(
      method: string,
      path: string,
      body?: unknown,
      version?: number,
      operationId = randomUUID(),
      scope = 'pessoal',
      authenticated = true,
    ) {
      const headers: Record<string, string> = authenticated
        ? { Cookie: cookie, Origin: base, ...(method !== 'GET' ? { 'X-CSRF-Token': csrfToken } : {}) }
        : {};
      if (method !== 'GET') headers['Idempotency-Key'] = operationId;
      if (version !== undefined) headers['If-Match'] = `"${version}"`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(
        `${base}/api/v1${path}${path.includes('?') ? '&' : '?'}scope=${scope}`,
        { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
      );
      if (response.ok)
        visited.add(
          `${method} /api/v1${path.split('?')[0].replace(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/g, '{id}')}`,
        );
      return { status: response.status, body: (await response.json()) as any };
    }
    async function ok(method: string, path: string, body?: unknown, version?: number) {
      const result = await call(method, path, body, version);
      assert.ok(result.status >= 200 && result.status < 300, JSON.stringify(result));
      return result.body;
    }
    assert.equal(
      (await call('GET', '/knowledge', undefined, undefined, randomUUID(), 'pessoal', false))
        .status,
      401,
    );
    const input = {
      reference: {
        title: 'Referência HTTP',
        kind: 'text',
        locator: 'Livro, capítulo1',
        excerpt: 'Trecho',
        provenance: 'Cadastro sintético',
        atenaAllowed: false,
      },
      details: {
        body: 'Conteúdo para leitura.',
        course: 'Curso',
        module: 'Módulo',
        tags: ['Leitura'],
        reviewState: 'current',
      },
      document: true,
    };
    const operationId = randomUUID(),
      created = await call('POST', '/knowledge', input, undefined, operationId);
    assert.equal(created.status, 201);
    assert.equal(created.body.receipt.source, 'user');
    const id = created.body.receipt.entityId;
    const replay = await call('POST', '/knowledge', input, undefined, operationId);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.receipt.replayed, true);
    assert.deepEqual(replay.body.event, created.body.event);
    let current = await ok('GET', `/knowledge/${id}`);
    assert.equal(current.reference.atenaAllowed, false);
    assert.equal(
      (await call('GET', `/knowledge/${id}`, undefined, undefined, randomUUID(), 'profissional'))
        .status,
      404,
    );
    assert.equal((await call('GET', '/knowledge?pageSize=100')).status, 400);
    assert.equal((await call('GET', '/knowledge?q=x&q=y')).status, 400);
    assert.equal((await ok('GET', '/knowledge?q=conteudo')).items.length, 1);
    assert.equal((await ok('GET', `/knowledge/${id}/study-links`)).total, 0);
    const update = {
      reference: { ...input.reference, title: 'Fonte revisada' },
      details: { ...input.details, body: 'Corpo revisado.' },
    };
    const raced = await Promise.all([
      call('PATCH', `/knowledge/${id}`, update, current.reference.version),
      call(
        'PATCH',
        `/knowledge/${id}`,
        { ...update, reference: { ...update.reference, title: 'Edição concorrente' } },
        current.reference.version,
      ),
    ]);
    assert.deepEqual(raced.map((result) => result.status).sort(), [200, 409]);
    current = await ok('GET', `/knowledge/${id}`);
    assert.equal(
      (
        await call(
          'POST',
          `/knowledge/${id}/document`,
          { state: 'accepted', evidence: '', validUntil: null },
          current.reference.version,
        )
      ).status,
      400,
    );
    await ok(
      'POST',
      `/knowledge/${id}/document`,
      {
        state: 'received',
        evidence: 'Recebimento declarado, exemplo sintético.',
        validUntil: '2030-02-03',
      },
      current.reference.version,
    );
    current = await ok('GET', `/knowledge/${id}`);
    await ok('POST', `/knowledge/${id}/review`, {}, current.reference.version);
    current = await ok('GET', `/knowledge/${id}`);
    await ok('PATCH', `/knowledge/${id}/reading`, {
      expectedReadingVersion: 0,
      contentHash: current.contentHash,
      offset: 5,
    });
    assert.equal(
      (await ok('GET', `/knowledge/${id}`)).reference.version,
      current.reference.version,
    );
    const value = {
      version: 1,
      sources: [
        {
          referenceId: id,
          origin: {
            key: `synthetic:${id}`,
            path: `notes/${id}.md`,
            hash: createHash('sha256').update('synthetic file hash').digest('hex'),
          },
          fields: {
            title: 'Título atualizado pela fonte',
            excerpt: current.reference.excerpt,
            locator: current.reference.locator,
            provenance: current.reference.provenance,
            body: 'Atualização textual',
          },
        },
      ],
    };
    const beforePreview = await ok('GET', '/knowledge');
    const preview = await ok('POST', '/knowledge/sync/preview', { package: value });
    assert.equal((await ok('GET', '/knowledge')).revision, beforePreview.revision);
    const sync = {
      package: value,
      previewHash: preview.previewHash,
      reviewRevision: preview.revision,
      decisions: preview.records.flatMap((row: any) =>
        row.fields
          .filter((field: any) => field.changed)
          .map((field: any) => ({
            referenceId: row.referenceId,
            field: field.field,
            choice: 'source',
          })),
      ),
    };
    const syncOp = randomUUID(),
      synced = await call('POST', '/knowledge/sync/apply', sync, undefined, syncOp);
    assert.equal(synced.status, 200);
    const syncedReplay = await call('POST', '/knowledge/sync/apply', sync, undefined, syncOp);
    assert.equal(syncedReplay.body.receipt.replayed, true);
    assert.deepEqual(syncedReplay.body.event, synced.body.event);
    current = await ok('GET', `/knowledge/${id}`);
    assert.equal(current.reference.atenaAllowed, false);
    assert.equal(current.details.document.state, 'received');
    assert.equal(current.readingCurrent, false);
    const clean = await ok('POST', '/knowledge/sync/preview', { package: value });
    assert.equal(clean.canApply, false);
    const noOp = await call('POST', '/knowledge/sync/apply', {
      ...sync,
      previewHash: clean.previewHash,
      reviewRevision: clean.revision,
      decisions: [],
    });
    assert.equal(noOp.status, 409);
    assert.equal((await ok('GET', '/knowledge')).revision, clean.revision);
    assert.equal((await call('POST', '/knowledge', { ...input, source: 'user' })).status, 400);
    assert.deepEqual([...visited].sort(), [...knowledgeHttpRoutes].sort());
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await store.close();
    const target = resolve(directory);
    assert.equal(dirname(target), root);
    assert.ok(basename(target).startsWith('imperador-knowledge-http-'));
    await rm(target, { recursive: true, force: true });
  }
});
