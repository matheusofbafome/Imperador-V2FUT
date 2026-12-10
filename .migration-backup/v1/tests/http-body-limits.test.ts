import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import type { Command, ProjectPreparationDraft, ProjectPreparationPreview } from '@imperador/contracts';
import { parseProjectPreparationDraft, emptyTaskDetails, referenceSchedulingPolicy } from '@imperador/domain';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';

const MAX = 524_288;
test('HTTP tem teto uniforme de512KiB: Unicode, confirmação extensa, Content-Length e envio chunked', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-body-limits-'));
  const store = await createStore({
    dataDir: directory,
    clock: () => new Date('2026-12-03T10:00:00Z'),
  });
  // Descanso configurado para preservar os avisos de ajuste de checagem no fim de semana.
  await store.execute(store.owner.id, {
    operationId: randomUUID(),
    command: { type: 'schedulingPolicy.save', scope: 'pessoal', expectedVersion: 0, policy: referenceSchedulingPolicy() } as Command,
  });
  const server = createApp({ store });
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await store.registerDotCredential(token);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function call(
      path: string,
      body: unknown,
      options: { method?: string; version?: number; raw?: string; operationId?: string } = {},
    ) {
      const method = options.method ?? 'POST';
      const response = await fetch(`${base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': options.operationId ?? randomUUID(),
          ...(options.version === undefined ? {} : { 'If-Match': `"${options.version}"` }),
        },
        ...(method === 'GET' ? {} : { body: options.raw ?? JSON.stringify(body) }),
      });
      return { status: response.status, body: (await response.json()) as any };
    }
    const glyph = '🧪';
    const reference = {
      title: glyph.repeat(200),
      kind: 'text',
      locator: glyph.repeat(2000),
      excerpt: glyph.repeat(12000),
      provenance: glyph.repeat(2000),
      atenaAllowed: false,
    };
    assert.ok(Buffer.byteLength(JSON.stringify(reference), 'utf8') > 16_384);
    const semantic = await call('/api/v1/references?scope=pessoal', reference);
    assert.equal(semantic.status, 201, JSON.stringify(semantic.body));
    const raw = await call('/api/commands', {
      operationId: randomUUID(),
      command: { type: 'reference.create', scope: 'pessoal', ...reference },
    });
    assert.equal(raw.status, 201);
    const stored = await call(
      `/api/v1/references/${semantic.body.receipt.entityId}?scope=pessoal`,
      undefined,
      { method: 'GET' },
    );
    assert.equal(stored.body.excerpt, reference.excerpt);
    assert.equal(stored.body.provenance, reference.provenance);
    const details = {
      criteria: glyph.repeat(2000),
      description: glyph.repeat(2000),
      lifecycle: 'active',
      targetPrecision: 'none',
      targetValue: null,
    };
    const projectInput = { name: glyph.repeat(120), outcome: glyph.repeat(2000), details };
    assert.ok(Buffer.byteLength(JSON.stringify(projectInput), 'utf8') > 16_384);
    const project = await call('/api/v1/projects?scope=pessoal', projectInput);
    assert.equal(project.status, 201);
    const patch = await call(
      `/api/v1/projects/${project.body.receipt.entityId}/details?scope=pessoal`,
      details,
      { method: 'PATCH', version: 1 },
    );
    assert.equal(patch.status, 200);
    const read = await call(
      `/api/v1/projects/${project.body.receipt.entityId}?scope=pessoal`,
      undefined,
      { method: 'GET' },
    );
    assert.equal(read.body.criteria, details.criteria);
    assert.equal(read.body.description, details.description);

    // A real, valid preview can require a command larger than 256 KiB once its warnings join it.
    const ref = (kind: string, n: number) => `${kind}_${n}_`.padEnd(64, 'x');
    const { waitingReason: _waiting, archivedAt: _archive, ...planning } = emptyTaskDetails();
    const draft: ProjectPreparationDraft = {
      project: {
        name: 'Confirmação extensa sintética',
        outcome: 'Salvar um conjunto revisado integralmente',
        details: {
          criteria: 'Revisar entregas',
          description: '',
          lifecycle: 'active',
          targetPrecision: 'day',
          targetValue: '2026-12-01',
        },
      },
      stages: [],
      template: null,
      subjects: [],
      studyPrograms: [],
      references: [],
      relations: [],
      tasks: Array.from({ length: 100 }, (_, i) => ({
        clientRef: ref('task', i),
        title: `Entrega${i}`,
        stageRef: null,
        dueDate: '2030-01-02',
        priority: 'none' as const,
        estimateMinutes: null,
        parentRef: null,
        dependencies: [],
        checklist: [],
        planning,
        subjectRef: null,
      })),
      milestones: Array.from({ length: 100 }, (_, i) => ({
        clientRef: ref('milestone', i),
        title: `Marco${i}`,
        criteria: '',
        dueDate: '2030-01-02',
      })),
      followups: Array.from({ length: 100 }, (_, i) => ({
        clientRef: ref('followup', i),
        title: `Resposta${i}`,
        intervalDays: 3 as const,
        nextCheckDate: '2026-12-05',
        externalDueDate: '2026-12-06',
      })),
    };
    let remaining = 240_000 - Buffer.byteLength(JSON.stringify(draft), 'utf8');
    for (const milestone of draft.milestones) {
      const size = Math.min(remaining, 2000);
      milestone.criteria = 'x'.repeat(size);
      remaining -= size;
    }
    assert.equal(remaining, 0);
    assert.equal(Buffer.byteLength(JSON.stringify(draft), 'utf8'), 240_000);
    parseProjectPreparationDraft(draft, 'pessoal');
    const previewResponse = await call('/api/v1/projects/preview?scope=pessoal', { draft });
    assert.equal(previewResponse.status, 200);
    const preview = previewResponse.body as ProjectPreparationPreview;
    assert.deepEqual(preview.conflicts, []);
    assert.equal(preview.warnings.length, 500);
    const reviewed = {
      draft,
      review: {
        revision: preview.revision,
        draftHash: preview.draftHash,
        reviewDay: preview.reviewDay,
        acknowledgedWarningIds: preview.warnings.map((x) => x.id),
      },
    };
    const actualBytes = Buffer.byteLength(JSON.stringify(reviewed), 'utf8');
    assert.ok(actualBytes > 262_144, `Expected real confirmation above256KiB, got${actualBytes}`);
    assert.ok(actualBytes < MAX);
    const committed = await call('/api/v1/projects/create/prepared?scope=pessoal', reviewed);
    assert.equal(committed.status, 201, JSON.stringify(committed.body));
    assert.equal(Object.keys(committed.body.receipt.preparation.tasks).length, 100);
    assert.equal(Object.keys(committed.body.receipt.preparation.followupTasks).length, 100);

    // JSON whitespace exercises the transport boundary without violating domain field lengths.
    const small = JSON.stringify({
      title: 'No limite de transporte',
      kind: 'text',
      locator: 'Origem sintética',
    });
    const exact = ' '.repeat(MAX - Buffer.byteLength(small, 'utf8')) + small;
    assert.equal(Buffer.byteLength(exact, 'utf8'), MAX);
    assert.equal(
      (await call('/api/v1/references?scope=pessoal', undefined, { raw: exact })).status,
      201,
    );
    const before = await store.getState(store.owner.id, 'pessoal');
    const excessive = exact + ' ';
    for (const path of ['/api/v1/references?scope=pessoal', '/api/commands']) {
      const denied = await call(path, undefined, { raw: excessive });
      assert.equal(denied.status, 413);
      assert.equal(denied.body.code, 'BODY_TOO_LARGE');
    }
    const streamed = await new Promise<{ status: number; body: any }>((resolveResponse, reject) => {
      const req = httpRequest(
        `${base}/api/v1/references?scope=pessoal`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': randomUUID(),
            'Transfer-Encoding': 'chunked',
          },
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () =>
            resolveResponse({
              status: response.statusCode!,
              body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
            }),
          );
          response.on('error', reject);
        },
      );
      req.on('error', reject);
      const bytes = Buffer.from(excessive, 'utf8');
      for (let offset = 0; offset < bytes.length; offset += 32_768)
        req.write(bytes.subarray(offset, offset + 32_768));
      req.end();
    });
    assert.equal(streamed.status, 413);
    assert.equal(streamed.body.code, 'BODY_TOO_LARGE');
    assert.deepEqual(await store.getState(store.owner.id, 'pessoal'), before);
  } finally {
    if (server.listening)
      await new Promise<void>((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-body-limits-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
