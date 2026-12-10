// Frente 1 — o Dot opera por HTTP real a conclusão formal com decisões, a restauração conferida, os moldes,
// os conflitos Rotina × Tarefas e o Foco que conclui a tarefa (dados [Fictício], banco temporário).
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createApp } from '../apps/api/src/app';
import { createStore } from '../apps/api/src/store';
import { assertHttpCoverage, type SuccessfulHttpCall } from './http-coverage';

const now = Date.parse('2030-02-15T09:00:00Z');

test('Dot: conclusão com decisões, restauração, moldes, conflitos e Foco por HTTP', async () => {
  const root = await realpath(tmpdir()),
    directory = await mkdtemp(join(root, 'imperador-f1-http-'));
  const store = await createStore({ dataDir: directory, clock: () => new Date(now) });
  const server = createApp({ store });
  const calls: SuccessfulHttpCall[] = [];
  try {
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await store.registerDotCredential(token);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function call(
      method: string,
      path: string,
      options: { body?: unknown; ifMatch?: string; key?: string; query?: string } = {},
    ) {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (method !== 'GET') headers['Idempotency-Key'] = options.key ?? randomUUID();
      if (options.ifMatch !== undefined) headers['If-Match'] = options.ifMatch;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(`${base}${path}?scope=pessoal${options.query ?? ''}`, {
        method,
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });
      const body = (await response.json()) as any;
      if (response.ok) calls.push({ method, path });
      return { status: response.status, body, etag: response.headers.get('etag') };
    }
    const ok = async (
      r: Promise<{ status: number; body: any; etag: string | null }>,
      status = 200,
    ) => {
      const value = await r;
      assert.equal(value.status, status, JSON.stringify(value.body));
      return value;
    };
    const owner = store.owner.id;
    const run = (command: unknown) => store.execute(owner, { operationId: randomUUID(), command });
    const project = (
      await run({
        type: 'project.create',
        scope: 'pessoal',
        name: '[Fictício] Horta',
        outcome: '[Fictício] Horta produzindo',
        details: {
          criteria: 'Primeira colheita',
          description: '',
          lifecycle: 'active',
          targetPrecision: 'none',
          targetValue: null,
        },
      })
    ).receipt.entityId;
    const taskA = (
      await run({
        type: 'task.create',
        scope: 'pessoal',
        projectId: project,
        title: '[Fictício] Preparar canteiro',
        dueDate: '2030-02-20',
      })
    ).receipt.entityId;
    const taskB = (
      await run({
        type: 'task.create',
        scope: 'pessoal',
        projectId: project,
        title: '[Fictício] Comprar mudas',
        dueDate: '2030-02-22',
      })
    ).receipt.entityId;

    // Moldes: guardar (If-Match = versão do projeto), listar, ler, rascunho puro e excluir.
    const state = await store.getState(owner, 'pessoal');
    const projectVersion = state.projects.find((row) => row.id === project)!.version;
    assert.equal(
      (await call('POST', '/api/v1/project-templates', {
        body: { projectId: project, name: '[Fictício] Horta padrão', description: '' },
      })).status,
      428,
      'If-Match obrigatório',
    );
    const saved = await ok(
      call('POST', '/api/v1/project-templates', {
        body: { projectId: project, name: '[Fictício] Horta padrão', description: '' },
        ifMatch: `"${projectVersion}"`,
      }),
      201,
    );
    assert.equal(saved.body.receipt.source, 'dot');
    assert.equal(saved.body.receipt.commandType, 'projectTemplate.save');
    const templateId = saved.body.receipt.entityId;
    const list = await ok(call('GET', '/api/v1/project-templates'));
    assert.equal(list.body.items.length, 1);
    const detail = await ok(call('GET', `/api/v1/project-templates/${templateId}`));
    assert.equal(detail.etag, '"1"');
    const draft = await ok(
      call('POST', `/api/v1/project-templates/${templateId}/draft`, {
        body: { name: '[Fictício] Horta 2', outcome: 'Outra horta', startDate: '2030-03-04' },
      }),
    );
    assert.deepEqual(
      draft.body.draft.tasks.map((row: { dueDate: string }) => row.dueDate),
      ['2030-03-04', '2030-03-06'],
    );
    await ok(call('DELETE', `/api/v1/project-templates/${templateId}`, { ifMatch: '"1"' }));

    // Conclusão formal com decisões explícitas.
    const review = await ok(call('GET', `/api/v1/projects/${project}/review`));
    const completeBody = {
      reviewRevision: review.body.revision,
      criteriaChecked: true,
      evidence: '[Fictício] Foto da colheita',
      acknowledgePending: false,
      decisions: [
        { kind: 'task', id: taskA, action: 'complete', targetProjectId: null, note: '' },
        { kind: 'task', id: taskB, action: 'keep', targetProjectId: null, note: 'Fornecedor atrasou' },
      ],
    };
    const key = randomUUID();
    const done = await ok(
      call('POST', `/api/v1/projects/${project}/complete`, {
        body: completeBody,
        ifMatch: `"${review.body.projectVersion}"`,
        key,
      }),
    );
    assert.equal(done.body.receipt.source, 'dot');
    const replay = await ok(
      call('POST', `/api/v1/projects/${project}/complete`, {
        body: completeBody,
        ifMatch: `"${review.body.projectVersion}"`,
        key,
      }),
    );
    assert.equal(replay.body.receipt.replayed, true);

    // Arquivar e restaurar com conferência da revisão.
    let current = await ok(call('GET', `/api/v1/projects/${project}/review`));
    await ok(
      call('POST', `/api/v1/projects/${project}/archive`, {
        body: { reviewRevision: current.body.revision },
        ifMatch: `"${current.body.projectVersion}"`,
      }),
    );
    current = await ok(call('GET', `/api/v1/projects/${project}/review`));
    await ok(
      call('POST', `/api/v1/projects/${project}/restore`, {
        body: { reviewRevision: current.body.revision },
        ifMatch: `"${current.body.projectVersion}"`,
      }),
    );

    // Conflitos Rotina × Tarefas (leitura).
    const conflicts = await ok(
      call('GET', '/api/v1/routines/conflicts', { query: '&from=2030-02-15&to=2030-02-20' }),
    );
    assert.deepEqual(conflicts.body.items, []);
    assert.equal(
      (await call('GET', '/api/v1/routines/conflicts', { query: '&from=2030-02-20&to=2030-02-15' }))
        .status,
      400,
    );

    // Foco em tarefa avulsa, finalizado concluindo a tarefa.
    const focusTask = (
      await run({
        type: 'task.create',
        scope: 'pessoal',
        projectId: null,
        title: '[Fictício] Regar mudas',
        dueDate: '2030-02-20',
      })
    ).receipt.entityId;
    const started = await ok(
      call('POST', '/api/v1/focus/executions', {
        body: { activity: 'task', taskId: focusTask, label: '', focusMinutes: 25, breakMinutes: 5 },
      }),
      201,
    );
    const executionId = started.body.receipt.entityId;
    const taskVersion = (await store.getState(owner, 'pessoal')).tasks.find(
      (row) => row.id === focusTask,
    )!.version;
    const finished = await ok(
      call('POST', `/api/v1/focus/executions/${executionId}/finish`, {
        body: { completeTask: { expectedVersion: taskVersion, note: '[Fictício] Regado' } },
        ifMatch: '"1"',
      }),
      201,
    );
    assert.equal(finished.body.receipt.source, 'dot');
    assert.equal(
      (await store.getState(owner, 'pessoal')).tasks.find((row) => row.id === focusTask)!.status,
      'completed',
    );
    // L3 — descarte em cascata pelo Dot: só projeto sem progresso; exige If-Match e o nome exato.
    const discardable = (
      await run({
        type: 'project.create',
        scope: 'pessoal',
        name: '[Fictício] Ideia descartada',
        outcome: '[Fictício] Nada a entregar',
        details: { criteria: '', description: '', lifecycle: 'active', targetPrecision: 'none', targetValue: null },
      })
    ).receipt.entityId;
    await run({ type: 'task.create', scope: 'pessoal', projectId: discardable, title: '[Fictício] Rascunho', dueDate: '2030-03-01' });
    const discardVersion = (await store.getState(owner, 'pessoal')).projects.find((row) => row.id === discardable)!.version;
    assert.equal(
      (await call('POST', `/api/v1/projects/${discardable}/discard`, { body: { confirmName: 'outro nome' }, ifMatch: `"${discardVersion}"` })).status,
      400,
      'nome divergente é recusado',
    );
    const discarded = await ok(
      call('POST', `/api/v1/projects/${discardable}/discard`, { body: { confirmName: '[Fictício] Ideia descartada' }, ifMatch: `"${discardVersion}"` }),
      200,
    );
    assert.equal(discarded.body.receipt.source, 'dot');
    const after = await store.getState(owner, 'pessoal');
    assert.equal(after.projects.some((row) => row.id === discardable), false);
    assert.equal(after.tasks.some((row) => row.projectId === discardable), false);
    assert.equal(
      (await call('POST', `/api/v1/projects/${project}/discard`, { body: { confirmName: '[Fictício] Horta' }, ifMatch: `"${(await store.getState(owner, 'pessoal')).projects.find((row) => row.id === project)!.version}"` })).status,
      409,
      'projeto com progresso não é descartado',
    );
    const contract = JSON.parse(await readFile(new URL('../packages/contracts/openapi.local.json', import.meta.url), 'utf8'));
    assertHttpCoverage('projectsF1', calls, contract);
    assertHttpCoverage('l3', calls, contract);
    assert.ok(calls.length >= 12);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
    await store.close();
    assert.equal(dirname(resolve(directory)), root);
    assert.ok(basename(directory).startsWith('imperador-f1-http-'));
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
