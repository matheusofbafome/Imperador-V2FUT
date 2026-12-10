import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import {
  assertHttpCoverage,
  type SuccessfulHttpCall,
  type HttpCoveragePartition,
} from './http-coverage';

test('Dot operates every documented Studies endpoint with real receipts and independent evidence', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-studies-http-'));
  let clock = new Date('2030-02-04T12:00:00Z');
  const store = await createStore({ dataDir: directory, clock: () => clock }),
    server = createApp({ store });
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await store.registerDotCredential(token);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      calls: SuccessfulHttpCall[] = [];
    async function call(
      method: string,
      path: string,
      body?: unknown,
      version?: number,
      operationId = randomUUID(),
      scope = 'pessoal',
      authenticated = true,
    ) {
      const headers: Record<string, string> = {
        ...(authenticated ? { Authorization: `Bearer ${token}` } : {}),
      };
      if (method !== 'GET') headers['Idempotency-Key'] = operationId;
      if (version !== undefined) headers['If-Match'] = `"${version}"`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(
        `${base}/api/v1${path}${path.includes('?') ? '&' : '?'}scope=${scope}`,
        { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
      );
      const data = (await response.json()) as any;
      if (response.ok && path.startsWith('/study/'))
        calls.push({ method, path: '/api/v1' + path.split('?')[0] });
      return { status: response.status, body: data };
    }
    async function ok(method: string, path: string, body?: unknown, version?: number) {
      const result = await call(method, path, body, version);
      assert.ok(
        result.status >= 200 && result.status < 300,
        `${method} ${path}: ${JSON.stringify(result)}`,
      );
      return result.body;
    }
    const read = (collection: string, id: string) => ok('GET', `/study/${collection}/${id}`);
    const subjectId = (await ok('POST', '/study-subjects', { name: 'Matéria HTTP' })).receipt
        .entityId,
      referenceId = (
        await ok('POST', '/references', {
          title: 'Fonte HTTP',
          kind: 'text',
          locator: 'Origem sintética',
        })
      ).receipt.entityId;
    assert.equal(
      (await call('GET', '/study/overview', undefined, undefined, randomUUID(), 'pessoal', false))
        .status,
      401,
    );
    assert.equal(
      (await call('GET', '/study/overview', undefined, undefined, randomUUID(), 'profissional'))
        .status,
      400,
    );
    assert.equal((await call('GET', '/study/materials?pageSize=101')).status, 400);
    assert.equal((await call('GET', '/study/materials?search=a&search=b')).status, 400);
    const materialInput = {
        subjectId,
        referenceId,
        course: 'Curso',
        module: 'Módulo',
        pages: [1, 2],
      },
      operationId = randomUUID();
    const material = await call('POST', '/study/materials', materialInput, undefined, operationId);
    assert.equal(material.status, 201);
    assert.equal(material.body.receipt.source, 'dot');
    const replay = await call('POST', '/study/materials', materialInput, undefined, operationId);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.receipt.replayed, true);
    assert.deepEqual(replay.body.event, material.body.event);
    const materialId = material.body.receipt.entityId;
    let current = await read('materials', materialId);
    const race = await Promise.all([
      call(
        'PATCH',
        `/study/materials/${materialId}`,
        { ...materialInput, module: 'Módulo A' },
        current.version,
      ),
      call(
        'PATCH',
        `/study/materials/${materialId}`,
        { ...materialInput, module: 'Módulo B' },
        current.version,
      ),
    ]);
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
    current = await read('materials', materialId);
    await ok('POST', `/study/materials/${materialId}/archive`, {}, current.version);
    current = await read('materials', materialId);
    assert.ok(current.archivedAt);
    await ok('POST', `/study/materials/${materialId}/restore`, {}, current.version);
    const curriculumId = (
      await ok('POST', '/study/curricula', {
        subjectId,
        title: 'Currículo HTTP',
        referenceId,
        activities: [0, 1, 2].map((n) => ({
          title: 'Conteúdo ' + n,
          kind: 'lesson',
          referenceIds: [referenceId],
          pages: [n + 1],
        })),
      })
    ).receipt.entityId;
    current = await read('curricula', curriculumId);
    await ok(
      'PATCH',
      `/study/curricula/${curriculumId}`,
      { title: 'Currículo revisado', projectId: null },
      current.version,
    );
    current = await read('curricula', curriculumId);
    let activities = (await ok('GET', `/study/curricula/${curriculumId}/activities`)).items;
    await read('activities', activities[0].id);
    const content = {
      expectedVersion: current.version,
      sourceHash: null,
      activities: [
        {
          id: activities[0].id,
          title: 'Conteúdo inicial revisado',
          kind: 'lesson',
          pages: [1],
          referenceIds: [referenceId],
        },
      ],
      removeIds: [],
    };
    const beforePreview = await ok('GET', '/study/overview'),
      contentPreview = await ok(
        'POST',
        `/study/curricula/${curriculumId}/content-preview`,
        content,
      );
    assert.equal((await ok('GET', '/study/overview')).revision, beforePreview.revision);
    await ok(
      'POST',
      `/study/curricula/${curriculumId}/content`,
      {
        ...content,
        fingerprint: contentPreview.fingerprint,
        expectedRevision: contentPreview.revision,
      },
      current.version,
    );
    async function replan() {
      current = await read('curricula', curriculumId);
      activities = (await ok('GET', `/study/curricula/${curriculumId}/activities`)).items;
      const request = {
          expectedVersion: current.version,
          moves: [
            {
              activityIds: activities.map((a: any) => a.id),
              date: '2030-02-05',
              time: '14:00',
              minutes: 60,
            },
          ],
        },
        preview = await ok('POST', `/study/curricula/${curriculumId}/replan-preview`, request);
      return ok(
        'POST',
        `/study/curricula/${curriculumId}/replan`,
        { ...request, fingerprint: preview.fingerprint, expectedRevision: preview.revision },
        current.version,
      );
    }
    const firstReplan = await replan(),
      batch = await read('replans', firstReplan.receipt.entityId);
    await ok('POST', `/study/replans/${batch.id}/undo`, {}, batch.version);
    await replan();
    await ok('GET', `/study/curricula/${curriculumId}/replans`);
    let block = (await ok('GET', `/study/curricula/${curriculumId}/blocks`)).items.find(
      (x: any) => x.status === 'planned',
    );
    await read('blocks', block.id);
    current = await read('curricula', curriculumId);
    const report = await ok(
      'POST',
      `/study/curricula/${curriculumId}/reports`,
      { activityIds: [activities[0].id], status: 'done', performedOn: '2030-02-04' },
      current.version,
    );
    await read('reports', report.receipt.entityId);
    await ok('GET', `/study/curricula/${curriculumId}/reports`);
    block = (await ok('GET', `/study/curricula/${curriculumId}/blocks?status=planned`)).items[0];
    const sessionId = (
      await ok('POST', '/study/sessions/start', {
        subjectId,
        blockId: block.id,
        referenceId,
        topic: 'Estudo medido',
      })
    ).receipt.entityId;
    async function transition(action: string, seconds: number, body: unknown = {}) {
      clock = new Date(clock.valueOf() + seconds * 1000);
      const session = await read('sessions', sessionId);
      return ok('POST', `/study/sessions/${sessionId}/${action}`, body, session.version);
    }
    await transition('heartbeat', 10);
    await transition('pause', 10);
    await transition('resume', 10);
    await transition('recover', 20);
    await transition('confirm-recovery', 1, {
      seconds: 10,
      note: 'Tempo informado durante a lacuna',
    });
    await transition('resume', 10);
    await transition('finish', 10, { note: 'Encerrado sem concluir tarefa' });
    let session = await read('sessions', sessionId);
    assert.equal(session.status, 'completed');
    assert.equal(session.effectiveSeconds, 40);
    await ok(
      'POST',
      `/study/sessions/${sessionId}/correct`,
      { seconds: 35, reason: 'Correção declarada', previousCorrectionId: null },
      session.version,
    );
    const corrections = await ok('GET', `/study/sessions/${sessionId}/corrections`);
    await read('session-corrections', corrections.items[0].id);
    await ok('POST', '/study/sessions/record', {
      subjectId,
      referenceId,
      topic: 'Leitura anterior',
      date: '2030-02-01',
      seconds: 120,
    });
    const discarded = (
      await ok('POST', '/study/sessions/start', { subjectId, topic: 'Sessão independente' })
    ).receipt.entityId;
    current = await read('curricula', curriculumId);
    const pending = (await ok('GET', `/study/curricula/${curriculumId}/activities`)).items.filter(
      (a: any) => a.status !== 'done',
    );
    const pulseRequest = {
      expectedVersion: current.version,
      moves: [
        {
          activityIds: pending.map((a: any) => a.id),
          date: '2030-02-06',
          time: '14:00',
          minutes: 40,
        },
      ],
    };
    const pulsePreview = await ok(
      'POST',
      `/study/curricula/${curriculumId}/replan-preview`,
      pulseRequest,
    );
    clock = new Date(clock.valueOf() + 10000);
    await ok('POST', `/study/sessions/${discarded}/heartbeat`, {}, 1);
    await ok(
      'POST',
      `/study/curricula/${curriculumId}/replan`,
      {
        ...pulseRequest,
        fingerprint: pulsePreview.fingerprint,
        expectedRevision: pulsePreview.revision,
      },
      current.version,
    );
    current = await read('curricula', curriculumId);
    const staleRequest = { ...pulseRequest, expectedVersion: current.version },
      stalePreview = await ok(
        'POST',
        `/study/curricula/${curriculumId}/replan-preview`,
        staleRequest,
      );
    await ok('POST', `/study/sessions/${discarded}/pause`, {}, 2);
    assert.equal(
      (
        await call(
          'POST',
          `/study/curricula/${curriculumId}/replan`,
          {
            ...staleRequest,
            fingerprint: stalePreview.fingerprint,
            expectedRevision: stalePreview.revision,
          },
          current.version,
        )
      ).status,
      409,
    );
    await ok('POST', `/study/sessions/${discarded}/discard`, {}, 3);
    const evaluationInput = {
        subjectId,
        referenceId,
        curriculumId,
        title: 'Teste observado',
        performedOn: '2030-02-04',
        result: 'Resultado real informado',
        score: 0,
        maxScore: 10,
        evidence: 'Registro sintético',
      },
      evaluationId = (await ok('POST', '/study/evaluations', evaluationInput)).receipt.entityId;
    current = await read('evaluations', evaluationId);
    assert.equal(current.score, 0);
    await ok(
      'PATCH',
      `/study/evaluations/${evaluationId}`,
      { ...evaluationInput, result: 'Resultado retificado' },
      current.version,
    );
    current = await read('evaluations', evaluationId);
    await ok('POST', `/study/evaluations/${evaluationId}/archive`, {}, current.version);
    current = await read('evaluations', evaluationId);
    await ok('POST', `/study/evaluations/${evaluationId}/restore`, {}, current.version);
    const reviewId = (
      await ok('POST', '/study/reviews', {
        subjectId,
        referenceId,
        evaluationId,
        mode: 'manual',
        title: 'Retomar avaliação',
        plannedDate: '2030-02-05',
      })
    ).receipt.entityId;
    current = await read('reviews', reviewId);
    await ok(
      'PATCH',
      `/study/reviews/${reviewId}`,
      {
        title: 'Revisão ajustada',
        prompt: 'O que precisa melhorar?',
        answer: 'Resposta de referência',
        plannedDate: '2030-02-06',
      },
      current.version,
    );
    current = await read('reviews', reviewId);
    await ok('PATCH', `/study/reviews/${reviewId}/state`, { status: 'suspended' }, current.version);
    current = await read('reviews', reviewId);
    await ok('PATCH', `/study/reviews/${reviewId}/state`, { status: 'active' }, current.version);
    current = await read('reviews', reviewId);
    await ok(
      'POST',
      `/study/reviews/${reviewId}/record`,
      {
        rating: null,
        response: 'Revisão realizada',
        reviewedAt: clock.toISOString(),
        nextDate: null,
      },
      current.version,
    );
    const logs = await ok('GET', `/study/reviews/${reviewId}/logs`);
    await read('review-logs', logs.items[0].id);
    current = await read('reviews', reviewId);
    await ok('POST', `/study/reviews/${reviewId}/archive`, {}, current.version);
    current = await read('reviews', reviewId);
    await ok('POST', `/study/reviews/${reviewId}/restore`, {}, current.version);
    const fsrsId = (
      await ok('POST', '/study/reviews', {
        subjectId,
        mode: 'fsrs',
        title: 'Cartão',
        prompt: '2+2',
        answer: '4',
        plannedDate: '2030-02-04',
      })
    ).receipt.entityId;
    clock = new Date(clock.valueOf() + 1000);
    await ok(
      'POST',
      `/study/reviews/${fsrsId}/record`,
      { rating: 3, response: '4', reviewedAt: clock.toISOString(), nextDate: null },
      1,
    );
    assert.equal((await read('reviews', fsrsId)).fsrs.algorithm, 'FSRS-7');
    current = await read('curricula', curriculumId);
    await ok('POST', `/study/curricula/${curriculumId}/archive`, {}, current.version);
    current = await read('curricula', curriculumId);
    await ok('POST', `/study/curricula/${curriculumId}/restore`, {}, current.version);
    const empty = (await ok('POST', '/study/curricula', { subjectId, title: 'Currículo vazio' }))
      .receipt.entityId;
    await ok('DELETE', `/study/curricula/${empty}`, {}, 1);
    current = await read('materials', materialId);
    await ok('DELETE', `/study/materials/${materialId}`, {}, current.version);
    for (const collection of [
      'materials',
      'curricula',
      'activities',
      'blocks',
      'reports',
      'sessions',
      'session-corrections',
      'evaluations',
      'reviews',
      'review-logs',
      'replans',
    ])
      await ok('GET', '/study/' + collection);
    assert.equal(
      (
        await call('POST', '/study/sessions/record', {
          subjectId,
          topic: 'Falso source',
          date: '2030-02-04',
          seconds: 60,
          source: 'user',
        })
      ).status,
      400,
    );
    const document = JSON.parse(
      await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'),
    );
    assertHttpCoverage('studies' as HttpCoveragePartition, calls, document);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await store.close();
    const target = resolve(directory);
    assert.equal(dirname(target), root);
    assert.ok(basename(target).startsWith('imperador-studies-http-'));
    await rm(target, { recursive: true, force: true });
  }
});
