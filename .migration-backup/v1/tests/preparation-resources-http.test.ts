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

test('Dot operates real resource routes with attribution, CAS, replay and lifecycle safeguards', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-resource-http-'));
  const store = await createStore({
    dataDir: directory,
    clock: () => new Date('2030-02-04T12:00:00Z'),
  });
  const server = createApp({ store });
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await store.registerDotCredential(token);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const successfulCalls: SuccessfulHttpCall[] = [];
    async function call(
      method: string,
      path: string,
      body?: unknown,
      version?: number,
      operationId = randomUUID(),
      authenticated = true,
    ) {
      const headers: Record<string, string> = {
        ...(authenticated ? { Authorization: `Bearer ${token}` } : {}),
      };
      if (method !== 'GET') headers['Idempotency-Key'] = operationId;
      if (version !== undefined) headers['If-Match'] = `"${version}"`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(
        `${base}/api/v1${path}${path.includes('?') ? '&' : '?'}scope=pessoal`,
        { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
      );
      if (response.ok)
        successfulCalls.push({ method, path: new URL(`/api/v1${path}`, base).pathname });
      return { status: response.status, body: (await response.json()) as any };
    }
    const ok = async (method: string, path: string, body?: unknown, version?: number) => {
      const response = await call(method, path, body, version);
      assert.ok(
        response.status >= 200 && response.status < 300,
        `${method} ${path}: ${response.status} ${JSON.stringify(response.body)}`,
      );
      return response.body;
    };
    assert.equal(
      (await call('GET', '/references', undefined, undefined, randomUUID(), false)).status,
      401,
    );
    const p = (
      await ok('POST', '/projects', { name: 'Projeto sintético', outcome: 'Resultado verificável' })
    ).receipt.entityId;
    const input = {
      title: 'Fonte sintética',
      kind: 'url',
      locator: 'https://example.com/material',
    };
    const op = randomUUID(),
      created = await call('POST', '/references', input, undefined, op);
    assert.equal(created.status, 201);
    assert.equal(created.body.receipt.source, 'dot');
    const reference = created.body.receipt.entityId;
    const replay = (await call('POST', '/references', input, undefined, op)).body;
    assert.deepEqual(replay.event, created.body.event);
    assert.deepEqual(replay.receipt, { ...created.body.receipt, replayed: true });
    let ref = await ok('GET', `/references/${reference}`);
    assert.equal(ref.atenaAllowed, false);
    const stale = ref.version;
    await ok(
      'PATCH',
      `/references/${reference}`,
      {
        ...input,
        excerpt: 'Trecho autorizado',
        provenance: 'Referência declarada',
        atenaAllowed: true,
      },
      ref.version,
    );
    assert.equal((await call('PATCH', `/references/${reference}`, input, stale)).status, 409);
    ref = await ok('GET', `/references/${reference}`);
    await ok(
      'POST',
      `/references/${reference}/links`,
      { targetType: 'project', targetId: p },
      ref.version,
    );
    assert.equal((await ok('GET', `/references/${reference}/links`)).items.length, 1);
    ref = await ok('GET', `/references/${reference}`);
    await ok('POST', `/references/${reference}/archive`, {}, ref.version);
    ref = await ok('GET', `/references/${reference}`);
    await ok('POST', `/references/${reference}/restore`, {}, ref.version);
    ref = await ok('GET', `/references/${reference}`);
    await ok(
      'DELETE',
      `/references/${reference}/links`,
      { targetType: 'project', targetId: p },
      ref.version,
    );
    ref = await ok('GET', `/references/${reference}`);
    await ok('DELETE', `/references/${reference}`, {}, ref.version);
    assert.equal((await call('GET', `/references/${reference}`)).status, 404);
    const sid = (
      await ok('POST', '/study-subjects', {
        name: 'Matéria sintética',
        objective: 'Objetivo preservado',
      })
    ).receipt.entityId;
    let subject = await ok('GET', `/study-subjects/${sid}`);
    await ok(
      'PATCH',
      `/study-subjects/${sid}`,
      { name: subject.name, objective: 'Objetivo revisado explicitamente' },
      subject.version,
    );
    subject = await ok('GET', `/study-subjects/${sid}`);
    await ok('POST', `/study-subjects/${sid}/projects`, { projectId: p }, subject.version);
    assert.equal((await ok('GET', `/study-subjects/${sid}/projects`)).items.length, 1);
    subject = await ok('GET', `/study-subjects/${sid}`);
    await ok('DELETE', `/study-subjects/${sid}/projects`, { projectId: p }, subject.version);
    subject = await ok('GET', `/study-subjects/${sid}`);
    await ok('POST', `/study-subjects/${sid}/archive`, {}, subject.version);
    subject = await ok('GET', `/study-subjects/${sid}`);
    await ok('POST', `/study-subjects/${sid}/restore`, {}, subject.version);
    const programInput = {
      title: 'Prática sintética',
      subjectId: sid,
      projectId: p,
      stageId: null,
      goal: 'Resultado próprio',
      startDate: '2030-02-04',
      endDate: '2030-03-01',
      weekdays: [1, 3, 5],
      minutes: 25,
      time: '10:00',
    };
    const pid = (await ok('POST', '/study-programs', programInput)).receipt.entityId;
    let program = await ok('GET', `/study-programs/${pid}`);
    assert.ok(program.activeTaskId);
    assert.equal(
      (
        await call(
          'PATCH',
          `/study-programs/${pid}/state`,
          { status: 'completed' },
          program.version,
        )
      ).status,
      409,
    );
    await ok(
      'PATCH',
      `/study-programs/${pid}`,
      { ...programInput, goal: 'Resultado do programa revisado' },
      program.version,
    );
    program = await ok('GET', `/study-programs/${pid}`);
    await ok('POST', `/study-programs/${pid}/archive`, {}, program.version);
    program = await ok('GET', `/study-programs/${pid}`);
    await ok('POST', `/study-programs/${pid}/restore`, {}, program.version);
    program = await ok('GET', `/study-programs/${pid}`);
    assert.equal(program.status, 'paused');
    await ok('PATCH', `/study-programs/${pid}/state`, { status: 'active' }, program.version);
    let task = await ok('GET', `/tasks/${program.activeTaskId}`);
    await ok(
      'PATCH',
      `/tasks/${task.id}/state`,
      { status: 'cancelled', waitingReason: '' },
      task.version,
    );
    program = await ok('GET', `/study-programs/${pid}`);
    assert.equal(program.status, 'paused');
    await ok('PATCH', `/study-programs/${pid}/state`, { status: 'completed' }, program.version);
    program = await ok('GET', `/study-programs/${pid}`);
    await ok('DELETE', `/study-programs/${pid}`, {}, program.version);
    const ordinary = (
      await ok('POST', '/tasks', { projectId: p, title: 'Prática única', dueDate: '2030-02-08' })
    ).receipt.entityId;
    task = await ok('GET', `/tasks/${ordinary}`);
    await ok('PATCH', `/tasks/${ordinary}/study`, { subjectId: sid }, task.version);
    task = await ok('GET', `/tasks/${ordinary}`);
    assert.equal(task.studySubjectId, sid);
    await ok('PATCH', `/tasks/${ordinary}/study`, { subjectId: null }, task.version);
    const disposable = (await ok('POST', '/study-subjects', { name: 'Matéria sem vínculos' }))
      .receipt.entityId;
    subject = await ok('GET', `/study-subjects/${disposable}`);
    await ok('DELETE', `/study-subjects/${disposable}`, {}, subject.version);
    for (const path of ['/references', '/study-subjects', '/study-programs']) await ok('GET', path);
    assert.equal((await store.getState(store.owner.id, 'pessoal')).activities.length, 0);
    assertHttpCoverage(
      'resources',
      successfulCalls,
      JSON.parse(
        await readFile(
          new URL('../packages/contracts/openapi.local.json', import.meta.url),
          'utf8',
        ),
      ),
    );
  } finally {
    if (server.listening)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-resource-http-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
