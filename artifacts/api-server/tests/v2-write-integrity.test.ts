import assert from 'node:assert/strict';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import type { Command, ExportFile } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import { createRequestHandler } from '../src/v1/app';
import { commandRequirement } from '../src/v1/agent-authz';
import { issueDotCredentialScoped } from '../src/v1/agent-credentials';
import { executeCommand, localUser } from '../src/v1/executor';
import { verifyExport } from '../src/v1/export';
import { handleMcpRequest } from '../src/v1/mcp';
import { restoreScopeExport, verifyRestoredScope } from '../src/v1/recovery';
import { createStore, type Store } from '../src/v1/store';

interface TestHarness {
  dir: string;
  store: Store;
  base: string;
  cookie: string;
  csrfToken: string;
  rest(path: string, init?: RequestInit & { auth?: string; idempotencyKey?: string; ifMatch?: string; requestId?: string }): Promise<Response>;
  mcp(token: string, method: string, params?: Record<string, unknown>, requestId?: string): Promise<{ status: number; requestId: string | null; body: any }>;
  close(): Promise<void>;
}

async function createHarness(fixedNow = new Date('2026-12-10T15:00:00.000Z')): Promise<TestHarness> {
  const dir = await mkdtemp(join(tmpdir(), 'imperador-v2-integrity-'));
  const store = await createStore({ dataDir: dir, clock: () => fixedNow });
  const server = createServer();
  const v1Handler = createRequestHandler(
    { store },
    { localPort: () => (server.address() as AddressInfo).port },
  );
  server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    if (req.url && (req.url === '/api/mcp' || req.url.startsWith('/api/mcp?'))) {
      void handleMcpRequest(req, res, store);
      return;
    }
    v1Handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  const sessionRes = await fetch(`${base}/api/session`);
  assert.equal(sessionRes.status, 200);
  const cookie = sessionRes.headers.get('set-cookie')?.split(';')[0] ?? '';
  const { csrfToken } = (await sessionRes.json()) as { csrfToken: string };

  const rest: TestHarness['rest'] = (path, init = {}) => {
    const { auth, idempotencyKey, ifMatch, requestId, headers: extra, ...restInit } = init;
    const headers: Record<string, string> = {
      ...(extra as Record<string, string> | undefined),
    };
    if (auth) {
      headers.Authorization = `Bearer ${auth}`;
    } else {
      headers.Cookie = cookie;
      if (restInit.method && restInit.method !== 'GET') {
        headers.Origin = 'http://127.0.0.1:8761';
        headers['X-CSRF-Token'] = csrfToken;
      }
    }
    if (restInit.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    if (ifMatch) headers['If-Match'] = ifMatch;
    if (requestId) headers['X-Request-Id'] = requestId;
    return fetch(`${base}${path}`, { ...restInit, headers });
  };

  const mcp: TestHarness['mcp'] = async (token, method, params = {}, requestId) => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    if (requestId) headers['X-Request-Id'] = requestId;
    const res = await fetch(`${base}/api/mcp`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    return {
      status: res.status,
      requestId: res.headers.get('x-request-id'),
      body: await res.json(),
    };
  };

  return {
    dir,
    store,
    base,
    cookie,
    csrfToken,
    rest,
    mcp,
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

describe('V2 Write Integrity — Atomicity & Partial Failure Rollback', () => {
  it('rolls back composite MCP operations completely when a later step fails', async () => {
    const h = await createHarness();
    try {
      const { token } = await issueDotCredentialScoped(h.store, {
        scopes: ['pessoal'],
        grants: ['*:*'],
      });

      // Create a project first.
      const projRes = await h.store.execute(h.store.owner.id, {
        operationId: randomUUID(),
        command: { type: 'project.create', scope: 'pessoal', name: 'Projeto Base', outcome: 'Resultado' },
      });
      const projectId = projRes.receipt.entityId;
      const beforeState = await h.store.getState(h.store.owner.id, 'pessoal');

      // 1. imperador_create_task with non-existent stageId -> task.stage fails -> task.create MUST roll back!
      const badCreateOp = randomUUID();
      const createFail = await h.mcp(token, 'tools/call', {
        name: 'imperador_create_task',
        arguments: {
          scope: 'pessoal',
          operationId: badCreateOp,
          title: 'Tarefa que não pode ficar órfã',
          projectId,
          stageId: '99999999-9999-4999-8999-999999999999',
        },
      });
      assert.equal(createFail.body.result.isError, true);

      const afterCreateFail = await h.store.getState(h.store.owner.id, 'pessoal');
      assert.equal(afterCreateFail.tasks.length, beforeState.tasks.length);
      assert.equal(afterCreateFail.revision, beforeState.revision);
      assert.equal(await h.store.getReceipt(h.store.owner.id, 'pessoal', badCreateOp), null);

      // 2. Retrying the SAME operationId after rollback with valid args succeeds cleanly!
      const createRetry = await h.mcp(token, 'tools/call', {
        name: 'imperador_create_task',
        arguments: {
          scope: 'pessoal',
          operationId: badCreateOp,
          title: 'Tarefa criada após correção',
          projectId,
        },
      });
      assert.equal(createRetry.body.result.isError, false);
      const createdTask = JSON.parse(createRetry.body.result.content[0].text);
      const taskId = createdTask.receipt.entityId;

      // 3. imperador_update_task: step 1 (title) succeeds, step 2 (invalid stageId) fails -> title MUST roll back!
      const updateFail = await h.mcp(token, 'tools/call', {
        name: 'imperador_update_task',
        arguments: {
          scope: 'pessoal',
          taskId,
          expectedVersion: 1,
          title: 'Título parcial que deve ser revertido',
          stageId: '99999999-9999-4999-8999-999999999999',
        },
      });
      assert.equal(updateFail.body.result.isError, true);

      const afterUpdateFail = await h.store.getState(h.store.owner.id, 'pessoal');
      const intactTask = afterUpdateFail.tasks.find((t) => t.id === taskId)!;
      assert.equal(intactTask.title, 'Tarefa criada após correção');
      assert.equal(intactTask.version, 1);

      // 4. imperador_update_project: step 1 (name) succeeds, step 2 (configure invalid targetValue) fails -> name MUST roll back!
      const projUpdateFail = await h.mcp(token, 'tools/call', {
        name: 'imperador_update_project',
        arguments: {
          scope: 'pessoal',
          projectId,
          expectedVersion: 1,
          name: 'Nome parcial que deve ser revertido',
          targetPrecision: 'day',
          targetValue: '2026-02-31',
        },
      });
      assert.equal(projUpdateFail.body.result.isError, true);

      const afterProjFail = await h.store.getState(h.store.owner.id, 'pessoal');
      const intactProj = afterProjFail.projects.find((p) => p.id === projectId)!;
      assert.equal(intactProj.name, 'Projeto Base');
      assert.equal(intactProj.version, 1);

      // 5. task.batch with one valid task and one stale version rolls back the whole batch atomically!
      const task2Res = await h.store.execute(h.store.owner.id, {
        operationId: randomUUID(),
        command: { type: 'task.create', scope: 'pessoal', projectId, title: 'Segunda tarefa' },
      });
      const task2Id = task2Res.receipt.entityId;
      await assert.rejects(
        () =>
          h.store.execute(h.store.owner.id, {
            operationId: randomUUID(),
            command: {
              type: 'task.batch',
              scope: 'pessoal',
              items: [
                { taskId, expectedVersion: 1 },
                { taskId: task2Id, expectedVersion: 99 },
              ],
              patch: { priority: 'urgent' },
            },
          }),
        (err: unknown) => err instanceof DomainError && err.code === 'VERSION_CONFLICT',
      );
      const afterBatchFail = await h.store.getState(h.store.owner.id, 'pessoal');
      assert.equal(afterBatchFail.tasks.find((t) => t.id === taskId)!.priority, 'normal');
      assert.equal(afterBatchFail.tasks.find((t) => t.id === taskId)!.version, 1);
    } finally {
      await h.close();
    }
  });
});

describe('V2 Write Integrity — Task stage project ownership', () => {
  it('rejects assigning a same-scope stage from another project without persisting changes', async () => {
    const h = await createHarness();
    try {
      const projectIds: string[] = [];
      const stageIds: string[] = [];

      for (const name of ['Projeto da tarefa', 'Outro projeto']) {
        const project = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: { type: 'project.create', scope: 'pessoal', name, outcome: 'Entrega' },
        });
        const projectId = project.receipt.entityId;
        projectIds.push(projectId);

        const stage = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'stage.create',
            scope: 'pessoal',
            projectId,
            name: `Etapa de ${name}`,
          },
        });
        stageIds.push(stage.receipt.entityId);
      }

      const task = await h.store.execute(h.store.owner.id, {
        operationId: randomUUID(),
        command: {
          type: 'task.create',
          scope: 'pessoal',
          projectId: projectIds[0],
          title: 'Tarefa do primeiro projeto',
        },
      });
      const taskId = task.receipt.entityId;
      const operationId = randomUUID();
      const before = await h.store.getState(h.store.owner.id, 'pessoal');

      await assert.rejects(
        () =>
          h.store.execute(h.store.owner.id, {
            operationId,
            command: {
              type: 'task.stage',
              scope: 'pessoal',
              taskId,
              expectedVersion: 1,
              stageId: stageIds[1],
            },
          }),
        (err: unknown) => err instanceof DomainError && err.code === 'DEPENDENCY_CONFLICT',
      );

      const after = await h.store.getState(h.store.owner.id, 'pessoal');
      assert.deepEqual(after.tasks, before.tasks);
      assert.deepEqual(after.stages, before.stages);
      assert.equal(after.revision, before.revision);
      assert.equal(await h.store.getReceipt(h.store.owner.id, 'pessoal', operationId), null);
    } finally {
      await h.close();
    }
  });
});

describe('V2 Write Integrity — Scope isolation for task and milestone updates', () => {
  it('moves assigned tasks to the selected destination and compacts stage order on valid deletion', async () => {
    const h = await createHarness();
    try {
      for (const scope of ['pessoal', 'profissional'] as const) {
        const project = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: { type: 'project.create', scope, name: `Projeto ${scope}`, outcome: 'Entrega' },
        });
        const projectId = project.receipt.entityId;
        const stageIds: string[] = [];

        for (const name of ['Antes', 'Etapa removida', 'Destino']) {
          const stage = await h.store.execute(h.store.owner.id, {
            operationId: randomUUID(),
            command: {
              type: 'stage.create',
              scope,
              projectId,
              name: `${name} ${scope}`,
            },
          });
          stageIds.push(stage.receipt.entityId);
        }

        const taskIds: string[] = [];
        for (const [index, stageId] of stageIds.entries()) {
          const task = await h.store.execute(h.store.owner.id, {
            operationId: randomUUID(),
            command: {
              type: 'task.create',
              scope,
              projectId,
              title: `Tarefa ${index} ${scope}`,
            },
          });
          const assignment = await h.store.execute(h.store.owner.id, {
            operationId: randomUUID(),
            command: {
              type: 'task.stage',
              scope,
              taskId: task.receipt.entityId,
              expectedVersion: 1,
              stageId,
            },
          });
          taskIds.push(assignment.receipt.entityId);
        }

        const beforeDeletion = await h.store.getState(h.store.owner.id, scope);
        const deletion = await h.rest('/api/commands', {
          method: 'POST',
          body: JSON.stringify({
            operationId: randomUUID(),
            command: {
              type: 'stage.delete',
              scope,
              stageId: stageIds[1],
              expectedVersion: beforeDeletion.stages.find((stage) => stage.id === stageIds[1])!.version,
              destinationStageId: stageIds[2],
            },
          }),
        });
        assert.equal(deletion.status, 201);

        const after = await h.store.getState(h.store.owner.id, scope);
        const projectStages = after.stages
          .filter((stage) => stage.projectId === projectId)
          .sort((a, b) => a.position - b.position);
        assert.deepEqual(projectStages.map((stage) => stage.id), [stageIds[0], stageIds[2]]);
        assert.deepEqual(projectStages.map((stage) => stage.position), [0, 1]);

        for (const [index, taskId] of taskIds.entries()) {
          const task = after.tasks.find((item) => item.id === taskId);
          assert.equal(
            task?.stageId,
            index === 1 ? stageIds[2] : stageIds[index],
            `task ${index} should retain or receive its expected stage in ${scope}`,
          );
        }
      }
    } finally {
      await h.close();
    }
  });

  it('rejects stale stage deletion without moving tasks, reordering stages, advancing revision, or creating a receipt', async () => {
    const h = await createHarness();
    try {
      const project = await h.store.execute(h.store.owner.id, {
        operationId: randomUUID(),
        command: {
          type: 'project.create',
          scope: 'pessoal',
          name: 'Projeto com etapas ordenadas',
          outcome: 'Entrega',
        },
      });
      const projectId = project.receipt.entityId;
      const stageIds: string[] = [];

      for (const name of ['Antes', 'Etapa removida', 'Depois']) {
        const stage = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: { type: 'stage.create', scope: 'pessoal', projectId, name },
        });
        stageIds.push(stage.receipt.entityId);
      }

      const assignedTaskIds: string[] = [];
      for (const [index, stageId] of stageIds.entries()) {
        const task = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'task.create',
            scope: 'pessoal',
            projectId,
            title: `Tarefa ${index}`,
          },
        });
        const assignment = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'task.stage',
            scope: 'pessoal',
            taskId: task.receipt.entityId,
            expectedVersion: 1,
            stageId,
          },
        });
        assignedTaskIds.push(assignment.receipt.entityId);
      }

      const staleStageVersion = (
        await h.store.getState(h.store.owner.id, 'pessoal')
      ).stages.find((stage) => stage.id === stageIds[1])!.version;
      const stageUpdate = await h.store.execute(h.store.owner.id, {
        operationId: randomUUID(),
        command: {
          type: 'stage.update',
          scope: 'pessoal',
          stageId: stageIds[1],
          expectedVersion: staleStageVersion,
          name: 'Etapa atualizada',
        },
      });
      assert.equal(stageUpdate.receipt.entityId, stageIds[1]);

      const beforeDeletion = await h.store.getState(h.store.owner.id, 'pessoal');
      assert.ok(beforeDeletion.stages.find((stage) => stage.id === stageIds[1])!.version > staleStageVersion);
      const operationId = randomUUID();
      const deletion = await h.rest('/api/commands', {
        method: 'POST',
        body: JSON.stringify({
          operationId,
          command: {
            type: 'stage.delete',
            scope: 'pessoal',
            stageId: stageIds[1],
            expectedVersion: staleStageVersion,
            destinationStageId: stageIds[2],
          },
        }),
      });

      assert.equal(deletion.status, 409);
      const body = (await deletion.json()) as { code: string; receipt?: unknown };
      assert.equal(body.code, 'VERSION_CONFLICT');
      assert.equal('receipt' in body, false);

      const afterDeletion = await h.store.getState(h.store.owner.id, 'pessoal');
      assert.deepEqual(afterDeletion.stages, beforeDeletion.stages);
      assert.deepEqual(afterDeletion.tasks, beforeDeletion.tasks);
      assert.equal(afterDeletion.revision, beforeDeletion.revision);
      const projectStages = afterDeletion.stages
        .filter((stage) => stage.projectId === projectId)
        .sort((a, b) => a.position - b.position);
      assert.deepEqual(projectStages.map((stage) => stage.id), stageIds);
      assert.deepEqual(projectStages.map((stage) => stage.position), [0, 1, 2]);
      for (const [index, taskId] of assignedTaskIds.entries()) {
        assert.equal(afterDeletion.tasks.find((task) => task.id === taskId)?.stageId, stageIds[index]);
      }
      assert.equal(await h.store.getReceipt(h.store.owner.id, 'pessoal', operationId), null);
    } finally {
      await h.close();
    }
  });

  it('rejects opposite-scope stage deletions without changing assignments, order, or revisions', async () => {
    const h = await createHarness();
    try {
      const stages = new Map<'pessoal' | 'profissional', string[]>();
      const tasks = new Map<'pessoal' | 'profissional', string[]>();

      for (const scope of ['pessoal', 'profissional'] as const) {
        const project = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: { type: 'project.create', scope, name: `Projeto ${scope}`, outcome: 'Entrega' },
        });
        const stageIds: string[] = [];

        for (const name of ['Antes', 'Etapa removida', 'Depois']) {
          const stage = await h.store.execute(h.store.owner.id, {
            operationId: randomUUID(),
            command: {
              type: 'stage.create',
              scope,
              projectId: project.receipt.entityId,
              name: `${name} ${scope}`,
            },
          });
          stageIds.push(stage.receipt.entityId);
        }
        stages.set(scope, stageIds);

        const taskIds: string[] = [];
        for (const [index, stageId] of stageIds.entries()) {
          const task = await h.store.execute(h.store.owner.id, {
            operationId: randomUUID(),
            command: {
              type: 'task.create',
              scope,
              projectId: project.receipt.entityId,
              title: `Tarefa ${index} ${scope}`,
            },
          });
          const assignment = await h.store.execute(h.store.owner.id, {
            operationId: randomUUID(),
            command: {
              type: 'task.stage',
              scope,
              taskId: task.receipt.entityId,
              expectedVersion: 1,
              stageId,
            },
          });
          taskIds.push(assignment.receipt.entityId);
        }
        tasks.set(scope, taskIds);
      }

      const before = {
        pessoal: await h.store.getState(h.store.owner.id, 'pessoal'),
        profissional: await h.store.getState(h.store.owner.id, 'profissional'),
      };
      const oppositeScope = { pessoal: 'profissional', profissional: 'pessoal' } as const;
      const operationIds: string[] = [];

      for (const scope of ['pessoal', 'profissional'] as const) {
        const operationId = randomUUID();
        operationIds.push(operationId);
        const response = await h.rest('/api/commands', {
          method: 'POST',
          body: JSON.stringify({
            operationId,
            command: {
              type: 'stage.delete',
              scope: oppositeScope[scope],
              stageId: stages.get(scope)![1],
              expectedVersion: 1,
              destinationStageId: stages.get(scope)![0],
            },
          }),
        });
        assert.equal(response.status, 404);
        const body = (await response.json()) as { code: string; receipt?: unknown };
        assert.equal(body.code, 'NOT_FOUND');
        assert.equal('receipt' in body, false);
      }

      for (const scope of ['pessoal', 'profissional'] as const) {
        const after = await h.store.getState(h.store.owner.id, scope);
        assert.deepEqual(after.stages, before[scope].stages);
        assert.deepEqual(after.tasks, before[scope].tasks);
        assert.equal(after.revision, before[scope].revision);

        const projectStages = after.stages
          .filter((stage) => stage.projectId === before[scope].projects[0].id)
          .sort((a, b) => a.position - b.position);
        assert.deepEqual(
          projectStages.map((stage) => stage.id),
          stages.get(scope),
        );
        for (let index = 0; index < tasks.get(scope)!.length; index++) {
          const task = after.tasks.find((item) => item.id === tasks.get(scope)![index]);
          assert.equal(task?.stageId, stages.get(scope)![index]);
        }
      }

      for (const operationId of operationIds) {
        for (const scope of ['pessoal', 'profissional'] as const)
          assert.equal(await h.store.getReceipt(h.store.owner.id, scope, operationId), null);
      }
    } finally {
      await h.close();
    }
  });

  it('rejects updates through the opposite scope without changing either record', async () => {
    const h = await createHarness();
    try {
      const tasks = new Map<'pessoal' | 'profissional', string>();
      const milestones = new Map<'pessoal' | 'profissional', string>();

      for (const scope of ['pessoal', 'profissional'] as const) {
        const project = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: { type: 'project.create', scope, name: `Projeto ${scope}`, outcome: 'Entrega' },
        });
        const task = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: { type: 'task.create', scope, projectId: project.receipt.entityId, title: `Tarefa ${scope}` },
        });
        tasks.set(scope, task.receipt.entityId);

        const milestone = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'milestone.create',
            scope,
            projectId: project.receipt.entityId,
            title: `Marco ${scope}`,
            criteria: `Critério ${scope}`,
            dueDate: null,
          },
        });
        milestones.set(scope, milestone.receipt.entityId);
      }

      const before = {
        pessoal: await h.store.getState(h.store.owner.id, 'pessoal'),
        profissional: await h.store.getState(h.store.owner.id, 'profissional'),
      };
      const oppositeScope = { pessoal: 'profissional', profissional: 'pessoal' } as const;

      for (const scope of ['pessoal', 'profissional'] as const) {
        const taskUpdate = await h.rest('/api/commands', {
          method: 'POST',
          body: JSON.stringify({
            operationId: randomUUID(),
            command: {
              type: 'task.update',
              scope: oppositeScope[scope],
              taskId: tasks.get(scope),
              expectedVersion: 1,
              title: `Título indevido ${scope}`,
            },
          }),
        });
        assert.equal(taskUpdate.status, 404);
        assert.equal(((await taskUpdate.json()) as { code: string }).code, 'NOT_FOUND');

        const milestoneUpdate = await h.rest('/api/commands', {
          method: 'POST',
          body: JSON.stringify({
            operationId: randomUUID(),
            command: {
              type: 'milestone.update',
              scope: oppositeScope[scope],
              milestoneId: milestones.get(scope),
              expectedVersion: 1,
              title: `Título indevido ${scope}`,
              criteria: `Critério indevido ${scope}`,
              dueDate: null,
              evidence: 'Evidência indevida',
              status: 'achieved',
            },
          }),
        });
        assert.equal(milestoneUpdate.status, 404);
        assert.equal(((await milestoneUpdate.json()) as { code: string }).code, 'NOT_FOUND');
      }

      for (const scope of ['pessoal', 'profissional'] as const) {
        const after = await h.store.getState(h.store.owner.id, scope);
        const beforeTask = before[scope].tasks.find((task) => task.id === tasks.get(scope))!;
        const afterTask = after.tasks.find((task) => task.id === tasks.get(scope))!;
        assert.deepEqual(
          { title: afterTask.title, status: afterTask.status, version: afterTask.version },
          { title: beforeTask.title, status: beforeTask.status, version: beforeTask.version },
        );

        const beforeMilestone = before[scope].milestones.find((item) => item.id === milestones.get(scope))!;
        const afterMilestone = after.milestones.find((item) => item.id === milestones.get(scope))!;
        assert.deepEqual(
          {
            title: afterMilestone.title,
            criteria: afterMilestone.criteria,
            status: afterMilestone.status,
            version: afterMilestone.version,
          },
          {
            title: beforeMilestone.title,
            criteria: beforeMilestone.criteria,
            status: beforeMilestone.status,
            version: beforeMilestone.version,
          },
        );
        assert.equal(after.revision, before[scope].revision);
      }
    } finally {
      await h.close();
    }
  });

  it('rejects task and milestone deletions through the opposite scope without receipts or side effects', async () => {
    const h = await createHarness();
    try {
      const tasks = new Map<'pessoal' | 'profissional', string>();
      const milestones = new Map<'pessoal' | 'profissional', string>();

      for (const scope of ['pessoal', 'profissional'] as const) {
        const project = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: { type: 'project.create', scope, name: `Projeto ${scope}`, outcome: 'Entrega' },
        });
        const stage = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'stage.create',
            scope,
            projectId: project.receipt.entityId,
            name: `Etapa ${scope}`,
          },
        });
        const task = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'task.create',
            scope,
            projectId: project.receipt.entityId,
            title: `Tarefa ${scope}`,
          },
        });
        const assignedTask = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'task.stage',
            scope,
            taskId: task.receipt.entityId,
            expectedVersion: 1,
            stageId: stage.receipt.entityId,
          },
        });
        tasks.set(scope, assignedTask.receipt.entityId);

        const milestone = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'milestone.create',
            scope,
            projectId: project.receipt.entityId,
            title: `Marco ${scope}`,
            criteria: `Critério ${scope}`,
            dueDate: null,
          },
        });
        milestones.set(scope, milestone.receipt.entityId);
      }

      const before = {
        pessoal: await h.store.getState(h.store.owner.id, 'pessoal'),
        profissional: await h.store.getState(h.store.owner.id, 'profissional'),
      };
      const oppositeScope = { pessoal: 'profissional', profissional: 'pessoal' } as const;
      const operationIds: string[] = [];

      for (const scope of ['pessoal', 'profissional'] as const) {
        const taskOperationId = randomUUID();
        operationIds.push(taskOperationId);
        const taskDelete = await h.rest('/api/commands', {
          method: 'POST',
          body: JSON.stringify({
            operationId: taskOperationId,
            command: {
              type: 'task.delete',
              scope: oppositeScope[scope],
              taskId: tasks.get(scope),
              expectedVersion: 2,
            },
          }),
        });
        assert.equal(taskDelete.status, 404);
        const taskDeleteBody = (await taskDelete.json()) as { code: string; receipt?: unknown };
        assert.equal(taskDeleteBody.code, 'NOT_FOUND');
        assert.equal('receipt' in taskDeleteBody, false);

        const milestoneOperationId = randomUUID();
        operationIds.push(milestoneOperationId);
        const milestoneDelete = await h.rest('/api/commands', {
          method: 'POST',
          body: JSON.stringify({
            operationId: milestoneOperationId,
            command: {
              type: 'milestone.delete',
              scope: oppositeScope[scope],
              milestoneId: milestones.get(scope),
              expectedVersion: 1,
            },
          }),
        });
        assert.equal(milestoneDelete.status, 404);
        const milestoneDeleteBody = (await milestoneDelete.json()) as { code: string; receipt?: unknown };
        assert.equal(milestoneDeleteBody.code, 'NOT_FOUND');
        assert.equal('receipt' in milestoneDeleteBody, false);
      }

      for (const scope of ['pessoal', 'profissional'] as const) {
        const after = await h.store.getState(h.store.owner.id, scope);
        assert.deepEqual(after.projects, before[scope].projects);
        assert.deepEqual(after.stages, before[scope].stages);
        assert.deepEqual(after.tasks, before[scope].tasks);
        assert.deepEqual(after.milestones, before[scope].milestones);
        assert.deepEqual(after.relations, before[scope].relations);
        assert.equal(after.revision, before[scope].revision);
      }

      for (const operationId of operationIds) {
        for (const scope of ['pessoal', 'profissional'] as const)
          assert.equal(await h.store.getReceipt(h.store.owner.id, scope, operationId), null);
      }
    } finally {
      await h.close();
    }
  });

  it('rejects opposite-scope cascade deletes without changing task trees or dependencies', async () => {
    const h = await createHarness();
    try {
      const parentIds = new Map<'pessoal' | 'profissional', string>();

      for (const scope of ['pessoal', 'profissional'] as const) {
        const parent = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'task.create',
            scope,
            projectId: null,
            title: `Tarefa principal ${scope}`,
          },
        });
        const parentId = parent.receipt.entityId;
        parentIds.set(scope, parentId);

        const child = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'task.create',
            scope,
            projectId: null,
            title: `Subtarefa ${scope}`,
            parentTaskId: parentId,
          },
        });
        await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'task.create',
            scope,
            projectId: null,
            title: `Tarefa dependente ${scope}`,
            dependencyIds: [child.receipt.entityId],
          },
        });
      }

      const before = {
        pessoal: await h.store.getState(h.store.owner.id, 'pessoal'),
        profissional: await h.store.getState(h.store.owner.id, 'profissional'),
      };
      const oppositeScope = { pessoal: 'profissional', profissional: 'pessoal' } as const;
      const operationIds: string[] = [];

      for (const scope of ['pessoal', 'profissional'] as const) {
        const operationId = randomUUID();
        operationIds.push(operationId);
        const response = await h.rest('/api/commands', {
          method: 'POST',
          body: JSON.stringify({
            operationId,
            command: {
              type: 'task.delete',
              scope: oppositeScope[scope],
              taskId: parentIds.get(scope),
              expectedVersion: 1,
              cascade: true,
            },
          }),
        });
        assert.equal(response.status, 404);
        const body = (await response.json()) as { code: string; receipt?: unknown };
        assert.equal(body.code, 'NOT_FOUND');
        assert.equal('receipt' in body, false);
      }

      for (const scope of ['pessoal', 'profissional'] as const) {
        const after = await h.store.getState(h.store.owner.id, scope);
        assert.deepEqual(after.tasks, before[scope].tasks);
        assert.equal(after.revision, before[scope].revision);
      }

      for (const operationId of operationIds) {
        for (const scope of ['pessoal', 'profissional'] as const)
          assert.equal(await h.store.getReceipt(h.store.owner.id, scope, operationId), null);
      }
    } finally {
      await h.close();
    }
  });

  it('rejects cross-owner cascade deletes before changing the original task graph', async () => {
    const h = await createHarness();
    try {
      const ownerId = h.store.owner.id;
      const otherOwnerId = randomUUID();
      const parent = await h.store.execute(ownerId, {
        operationId: randomUUID(),
        command: {
          type: 'task.create',
          scope: 'pessoal',
          projectId: null,
          title: 'Tarefa principal',
        },
      });
      const parentId = parent.receipt.entityId;
      const child = await h.store.execute(ownerId, {
        operationId: randomUUID(),
        command: {
          type: 'task.create',
          scope: 'pessoal',
          projectId: null,
          title: 'Subtarefa',
          parentTaskId: parentId,
        },
      });
      const dependent = await h.store.execute(ownerId, {
        operationId: randomUUID(),
        command: {
          type: 'task.create',
          scope: 'pessoal',
          projectId: null,
          title: 'Tarefa dependente',
          dependencyIds: [child.receipt.entityId],
        },
      });
      const operationId = randomUUID();
      const before = await h.store.getState(ownerId, 'pessoal');
      const dependenciesBefore = await h.store.runHostedAuth(async (tx) => {
        const result = await tx.query(
          'SELECT task_id,depends_on_id FROM task_dependencies WHERE owner_id=$1 AND scope=$2 ORDER BY task_id,depends_on_id',
          [ownerId, 'pessoal'],
        );
        return result.rows;
      });

      await h.store.runHostedAuth(async (tx) => {
        await tx.query('INSERT INTO owners(id,name) VALUES($1,$2)', [otherOwnerId, 'Outro proprietário']);
        await tx.query(
          "INSERT INTO workspace_revisions(owner_id,scope) VALUES($1,'pessoal'),($1,'profissional')",
          [otherOwnerId],
        );
      });

      await assert.rejects(
        h.store.runHostedAuth((tx) =>
          executeCommand(
            tx,
            otherOwnerId,
            {
              operationId,
              command: {
                type: 'task.delete',
                scope: 'pessoal',
                taskId: parentId,
                expectedVersion: 1,
                cascade: true,
              },
            },
            localUser,
            new Date('2026-12-10T15:00:00.000Z'),
          ),
        ),
        (error: unknown) => error instanceof DomainError && error.code === 'NOT_FOUND',
      );

      const after = await h.store.getState(ownerId, 'pessoal');
      assert.deepEqual(after.tasks, before.tasks);
      assert.equal(after.revision, before.revision);
      const dependenciesAfter = await h.store.runHostedAuth(async (tx) => {
        const result = await tx.query(
          'SELECT task_id,depends_on_id FROM task_dependencies WHERE owner_id=$1 AND scope=$2 ORDER BY task_id,depends_on_id',
          [ownerId, 'pessoal'],
        );
        const receipts = await tx.query(
          'SELECT owner_id FROM command_receipts WHERE operation_id=$1',
          [operationId],
        );
        return { rows: result.rows, receipts: receipts.rows };
      });
      assert.deepEqual(dependenciesAfter.rows, dependenciesBefore);
      assert.deepEqual(dependenciesAfter.receipts, []);
      assert.ok(before.tasks.some((task) => task.id === parentId));
      assert.ok(before.tasks.some((task) => task.id === child.receipt.entityId));
      assert.ok(before.tasks.some((task) => task.id === dependent.receipt.entityId));
    } finally {
      await h.close();
    }
  });

  it('rejects moving a task to a same-named project in the opposite scope', async () => {
    const h = await createHarness();
    try {
      const projectIds = new Map<'pessoal' | 'profissional', string>();
      const taskIds = new Map<'pessoal' | 'profissional', string>();

      for (const scope of ['pessoal', 'profissional'] as const) {
        const project = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: { type: 'project.create', scope, name: 'Projeto homônimo', outcome: 'Entrega' },
        });
        const projectId = project.receipt.entityId;
        projectIds.set(scope, projectId);

        const task = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: {
            type: 'task.create',
            scope,
            projectId,
            title: `Tarefa vinculada ${scope}`,
          },
        });
        taskIds.set(scope, task.receipt.entityId);
      }

      const before = {
        pessoal: await h.store.getState(h.store.owner.id, 'pessoal'),
        profissional: await h.store.getState(h.store.owner.id, 'profissional'),
      };
      const oppositeScope = { pessoal: 'profissional', profissional: 'pessoal' } as const;

      for (const scope of ['pessoal', 'profissional'] as const) {
        await assert.rejects(
          () =>
            h.store.execute(h.store.owner.id, {
              operationId: randomUUID(),
              command: {
                type: 'task.batch',
                scope,
                items: [{ taskId: taskIds.get(scope)!, expectedVersion: 1 }],
                patch: { projectId: projectIds.get(oppositeScope[scope])! },
              },
            }),
          (err: unknown) => err instanceof DomainError && err.code === 'NOT_FOUND',
        );
      }

      for (const scope of ['pessoal', 'profissional'] as const) {
        const after = await h.store.getState(h.store.owner.id, scope);
        const beforeTask = before[scope].tasks.find((task) => task.id === taskIds.get(scope))!;
        const afterTask = after.tasks.find((task) => task.id === taskIds.get(scope))!;
        assert.deepEqual(
          {
            projectId: afterTask.projectId,
            title: afterTask.title,
            version: afterTask.version,
          },
          {
            projectId: projectIds.get(scope),
            title: beforeTask.title,
            version: beforeTask.version,
          },
        );
        assert.equal(after.revision, before[scope].revision);
      }
    } finally {
      await h.close();
    }
  });
});

describe('V2 Write Integrity — Scope isolation for project stage updates', () => {
  it('rejects renaming and reordering a stage through the opposite scope', async () => {
    const h = await createHarness();
    try {
      const projectIds = new Map<'pessoal' | 'profissional', string>();
      const stagesByScope = new Map<'pessoal' | 'profissional', string[]>();

      for (const scope of ['pessoal', 'profissional'] as const) {
        const project = await h.store.execute(h.store.owner.id, {
          operationId: randomUUID(),
          command: { type: 'project.create', scope, name: `Projeto ${scope}`, outcome: 'Entrega' },
        });
        projectIds.set(scope, project.receipt.entityId);

        const stageIds: string[] = [];
        for (const name of ['Preparação', 'Execução']) {
          const stage = await h.store.execute(h.store.owner.id, {
            operationId: randomUUID(),
            command: {
              type: 'stage.create',
              scope,
              projectId: project.receipt.entityId,
              name: `${name} ${scope}`,
            },
          });
          stageIds.push(stage.receipt.entityId);
        }
        stagesByScope.set(scope, stageIds);
      }

      const scopes = ['pessoal', 'profissional'] as const;
      const oppositeScope = { pessoal: 'profissional', profissional: 'pessoal' } as const;
      const before = {
        pessoal: await h.store.getState(h.store.owner.id, 'pessoal'),
        profissional: await h.store.getState(h.store.owner.id, 'profissional'),
      };

      for (const scope of scopes) {
        const stageId = stagesByScope.get(scope)![0];
        const rename = await h.rest('/api/commands', {
          method: 'POST',
          body: JSON.stringify({
            operationId: randomUUID(),
            command: {
              type: 'stage.update',
              scope: oppositeScope[scope],
              stageId,
              expectedVersion: 1,
              name: `Nome indevido ${scope}`,
            },
          }),
        });
        assert.equal(rename.status, 404);
        assert.equal(((await rename.json()) as { code: string }).code, 'NOT_FOUND');

        const reorder = await h.rest('/api/commands', {
          method: 'POST',
          body: JSON.stringify({
            operationId: randomUUID(),
            command: {
              type: 'stage.reorder',
              scope: oppositeScope[scope],
              stageId,
              expectedVersion: 1,
              position: 1,
            },
          }),
        });
        assert.equal(reorder.status, 404);
        assert.equal(((await reorder.json()) as { code: string }).code, 'NOT_FOUND');
      }

      for (const scope of scopes) {
        const after = await h.store.getState(h.store.owner.id, scope);
        const projectId = projectIds.get(scope);
        const stageIds = stagesByScope.get(scope)!;
        const snapshotStages = (stages: typeof before.pessoal.stages) =>
          stages
            .filter((stage) => stage.projectId === projectId)
            .map(({ id, name, position, version }) => ({ id, name, position, version }));

        assert.deepEqual(snapshotStages(after.stages), snapshotStages(before[scope].stages));
        assert.deepEqual(
          after.stages
            .filter((stage) => stageIds.includes(stage.id) && stage.projectId === projectId)
            .map((stage) => stage.id),
          stageIds,
          `stage order in ${scope} should remain intact`,
        );
        assert.equal(after.revision, before[scope].revision);
      }
    } finally {
      await h.close();
    }
  });
});

describe('V2 Write Integrity — Idempotency & Optimistic Concurrency', () => {
  it('prevents duplicate writes on replay, detects idempotency conflicts, and enforces version conflicts across REST and MCP', async () => {
    const h = await createHarness();
    try {
      const { token } = await issueDotCredentialScoped(h.store, {
        scopes: ['pessoal'],
        grants: ['*:*'],
      });

      // 1. REST idempotency replay + conflict.
      const op1 = randomUUID();
      const first = await h.rest('/api/v1/projects?scope=pessoal', {
        method: 'POST',
        idempotencyKey: op1,
        body: JSON.stringify({ name: 'Projeto Idempotente', outcome: 'Sem duplicatas' }),
      });
      assert.equal(first.status, 201);
      const firstBody = (await first.json()) as { receipt: { entityId: string; revision: number; replayed: boolean } };
      assert.equal(firstBody.receipt.replayed, false);

      const replay = await h.rest('/api/v1/projects?scope=pessoal', {
        method: 'POST',
        idempotencyKey: op1,
        body: JSON.stringify({ name: 'Projeto Idempotente', outcome: 'Sem duplicatas' }),
      });
      assert.equal(replay.status, 200);
      const replayBody = (await replay.json()) as { receipt: { entityId: string; revision: number; replayed: boolean } };
      assert.equal(replayBody.receipt.replayed, true);
      assert.equal(replayBody.receipt.entityId, firstBody.receipt.entityId);
      assert.equal(replayBody.receipt.revision, firstBody.receipt.revision);

      const conflict = await h.rest('/api/v1/projects?scope=pessoal', {
        method: 'POST',
        idempotencyKey: op1,
        body: JSON.stringify({ name: 'Outro Nome', outcome: 'Payload diferente' }),
      });
      assert.equal(conflict.status, 409);
      const conflictErr = (await conflict.json()) as { code: string };
      assert.equal(conflictErr.code, 'IDEMPOTENCY_CONFLICT');

      // 2. Specialized route replay returns 200 (semantic-resources).
      const subOp = randomUUID();
      const sub1 = await h.rest('/api/v1/study-subjects?scope=pessoal', {
        method: 'POST',
        idempotencyKey: subOp,
        body: JSON.stringify({ name: 'Direito Constitucional' }),
      });
      assert.equal(sub1.status, 201);
      const sub2 = await h.rest('/api/v1/study-subjects?scope=pessoal', {
        method: 'POST',
        idempotencyKey: subOp,
        body: JSON.stringify({ name: 'Direito Constitucional' }),
      });
      assert.equal(sub2.status, 200);

      // 3. MCP composite idempotency replay + conflict.
      const mcpOp = randomUUID();
      const mcpFirst = await h.mcp(token, 'tools/call', {
        name: 'imperador_create_task',
        arguments: {
          scope: 'pessoal',
          operationId: mcpOp,
          projectId: firstBody.receipt.entityId,
          title: 'Tarefa MCP Idempotente',
          dueDate: '2026-12-16',
          dueKind: 'target',
        },
      });
      assert.equal(mcpFirst.body.result.isError, false, mcpFirst.body.result.content?.[0]?.text);
      const mcpFirstData = JSON.parse(mcpFirst.body.result.content[0].text);
      assert.equal(mcpFirstData.receipt.replayed, false);

      const mcpReplay = await h.mcp(token, 'tools/call', {
        name: 'imperador_create_task',
        arguments: {
          scope: 'pessoal',
          operationId: mcpOp,
          projectId: firstBody.receipt.entityId,
          title: 'Tarefa MCP Idempotente',
          dueDate: '2026-12-16',
          dueKind: 'target',
        },
      });
      assert.equal(mcpReplay.body.result.isError, false, mcpReplay.body.result.content?.[0]?.text);
      const mcpReplayData = JSON.parse(mcpReplay.body.result.content[0].text);
      assert.equal(mcpReplayData.receipt.replayed, true);
      assert.equal(mcpReplayData.receipt.entityId, mcpFirstData.receipt.entityId);

      const mcpConflict = await h.mcp(token, 'tools/call', {
        name: 'imperador_create_task',
        arguments: {
          scope: 'pessoal',
          operationId: mcpOp,
          projectId: firstBody.receipt.entityId,
          title: 'Título diferente',
          dueDate: '2026-12-16',
          dueKind: 'target',
        },
      });
      assert.equal(mcpConflict.body.result.isError, true);
      assert.equal(JSON.parse(mcpConflict.body.result.content[0].text).code, 'IDEMPOTENCY_CONFLICT');

      const state = await h.store.getState(h.store.owner.id, 'pessoal');
      assert.equal(state.tasks.filter((t) => t.title === 'Tarefa MCP Idempotente').length, 1);

      // 4. Concurrent updates with same expectedVersion: exactly one succeeds, the other gets VERSION_CONFLICT.
      const taskId = mcpFirstData.receipt.entityId;
      const currentVersion = state.tasks.find((t) => t.id === taskId)!.version;
      const [resA, resB] = await Promise.all([
        h.rest(`/api/v1/tasks/${taskId}?scope=pessoal`, {
          method: 'PATCH',
          idempotencyKey: randomUUID(),
          ifMatch: `"${currentVersion}"`,
          body: JSON.stringify({ title: 'Edição A' }),
        }),
        h.rest(`/api/v1/tasks/${taskId}?scope=pessoal`, {
          method: 'PATCH',
          idempotencyKey: randomUUID(),
          ifMatch: `"${currentVersion}"`,
          body: JSON.stringify({ title: 'Edição B' }),
        }),
      ]);
      const statuses = [resA.status, resB.status].sort();
      assert.deepEqual(statuses, [200, 409]);
      const loser = resA.status === 409 ? resA : resB;
      const loserErr = (await loser.json()) as { code: string; retryable: boolean };
      assert.equal(loserErr.code, 'VERSION_CONFLICT');
      assert.equal(loserErr.retryable, true);

      // 5. MCP stale expectedVersion is strictly rejected instead of silently overwriting.
      const mcpStale = await h.mcp(token, 'tools/call', {
        name: 'imperador_update_task',
        arguments: {
          scope: 'pessoal',
          taskId,
          expectedVersion: currentVersion,
          title: 'Sobrescrita indevida',
        },
      });
      assert.equal(mcpStale.body.result.isError, true);
      assert.equal(JSON.parse(mcpStale.body.result.content[0].text).code, 'VERSION_CONFLICT');
    } finally {
      await h.close();
    }
  });
});

describe('V2 Write Integrity — Uniform Authorization Across Specialized, Generic, Universal & MCP', () => {
  it('maps every command family in commandRequirement and rejects unknown commands', () => {
    const expectedMapped: Array<[string, string, string]> = [
      ['task.create', 'tasks', 'create'],
      ['task.update', 'tasks', 'update'],
      ['task.delete', 'tasks', 'delete'],
      ['task.archive', 'tasks', 'archive'],
      ['task.restore', 'tasks', 'restore'],
      ['task.batch', 'tasks', 'update'],
      ['checklist.create', 'tasks', 'create'],
      ['project.create', 'projects', 'create'],
      ['project.prepare', 'projects', 'create'],
      ['project.discard', 'projects', 'delete'],
      ['project.archive', 'projects', 'archive'],
      ['projectTemplate.save', 'projects', 'create'],
      ['projectTemplate.delete', 'projects', 'delete'],
      ['stage.create', 'projects', 'create'],
      ['milestone.delete', 'projects', 'delete'],
      ['followup.create', 'followups', 'create'],
      ['subject.create', 'studies', 'create'],
      ['studyCurriculum.create', 'studies', 'create'],
      ['studyActivity.schedule', 'studies', 'create'],
      ['studyActivity.report', 'studies', 'update'],
      ['financeAccount.create', 'finance', 'sensitive'],
      ['financeCategory.create', 'finance', 'sensitive'],
      ['financeObligation.create', 'finance', 'sensitive'],
      ['financeSettlement.record', 'finance', 'sensitive'],
      ['financeBudget.save', 'finance', 'sensitive'],
      ['focus.start', 'focus', 'update'],
      ['notice.snooze', 'notices', 'update'],
      ['noticeSettings.save', 'notices', 'update'],
      ['dayPlan.replan', 'planning', 'update'],
      ['schedulingPolicy.save', 'planning', 'update'],
      ['calendarEvent.create', 'calendar', 'create'],
      ['calendarEvent.delete', 'calendar', 'delete'],
      ['settings.update', 'settings', 'sensitive'],
    ];
    for (const [cmd, mod, act] of expectedMapped) {
      // O requisito pode incluir operationId canônico (agent-authz) e archive/restore têm ação própria (delete implica archive; update implica restore). Módulo e ação continuam exigidos.
      const req = commandRequirement(cmd);
      assert.ok(req, `Missing requirement for ${cmd}`);
      assert.deepEqual({ module: req.module, action: req.action }, { module: mod, action: act }, `Failed for ${cmd}`);
      assert.ok(req.operationId === undefined || typeof req.operationId === 'string', `Invalid operationId for ${cmd}`);
    }
    assert.equal(commandRequirement('unknown.operation'), null);
  });

  it('rejects unknown/unauthorized/discontinued operations consistently across REST, generic routes, /api/commands, and MCP', async () => {
    const h = await createHarness();
    try {
      const fullAgent = await issueDotCredentialScoped(h.store, { scopes: ['pessoal', 'profissional'], grants: ['*:*'] });
      const financeOnly = await issueDotCredentialScoped(h.store, { scopes: ['pessoal'], grants: ['finance:sensitive'] });
      const tasksReadOnly = await issueDotCredentialScoped(h.store, { scopes: ['pessoal'], grants: ['tasks:read'] });
      const projectsCreateOnly = await issueDotCredentialScoped(h.store, { scopes: ['pessoal'], grants: ['projects:create', 'projects:read'] });
      const planningUpdateOnly = await issueDotCredentialScoped(h.store, { scopes: ['pessoal'], grants: ['planning:update', 'planning:read'] });
      const studiesCreateOnly = await issueDotCredentialScoped(h.store, { scopes: ['pessoal'], grants: ['studies:create', 'studies:read'] });

      // 1. Unknown commands rejected on /api/commands, generic routes, and MCP.
      const unknownCmd = await h.rest('/api/commands', {
        method: 'POST',
        body: JSON.stringify({ operationId: randomUUID(), command: { type: 'ghost.hack', scope: 'pessoal' } }),
      });
      assert.equal(unknownCmd.status, 400);

      const unknownGeneric = await h.rest('/api/v1/projects/not-a-uuid?scope=pessoal', { method: 'GET' });
      assert.equal(unknownGeneric.status, 404);

      const badMethodGeneric = await h.rest('/api/v1/projects?scope=pessoal', { method: 'DELETE' });
      assert.equal(badMethodGeneric.status, 405);

      const unknownMcpTool = await h.mcp(fullAgent.token, 'tools/call', { name: 'imperador_ghost_tool', arguments: {} });
      assert.equal(unknownMcpTool.body.result.isError, true);
      assert.equal(JSON.parse(unknownMcpTool.body.result.content[0].text).code, 'FORBIDDEN_ACTION');

      const unknownMcpCmd = await h.mcp(fullAgent.token, 'tools/call', {
        name: 'imperador_execute_command',
        arguments: { command: { type: 'ghost.hack', scope: 'pessoal' } },
      });
      assert.equal(unknownMcpCmd.body.result.isError, true);

      // 2. Finance-only agent CAN execute financeAccount.create (both /api/commands and MCP) and preview, CANNOT touch tasks or profissional.
      const finCreate = await h.rest('/api/commands', {
        method: 'POST',
        auth: financeOnly.token,
        body: JSON.stringify({
          operationId: randomUUID(),
          command: {
            type: 'financeAccount.create',
            scope: 'pessoal',
            name: 'Conta Corrente',
            institution: 'Banco X',
            nickname: '',
            kind: 'checking',
            currency: 'BRL',
            openingCents: 10000,
            openingDate: '2026-12-01',
          },
        }),
      });
      assert.equal(finCreate.status, 201);

      const finDeniedTask = await h.rest('/api/v1/tasks?scope=pessoal', {
        method: 'POST',
        auth: financeOnly.token,
        idempotencyKey: randomUUID(),
        body: JSON.stringify({ title: 'Sem permissão' }),
      });
      assert.equal(finDeniedTask.status, 403);

      const finDeniedProf = await h.rest('/api/v1/finance/series/preview?scope=profissional', {
        method: 'POST',
        auth: financeOnly.token,
        body: JSON.stringify({}),
      });
      assert.equal(finDeniedProf.status, 403);

      // 3. Non-GET preview routes are protected against unauthorized agents!
      const previewFinanceDenied = await h.rest('/api/v1/finance/series/preview?scope=pessoal', {
        method: 'POST',
        auth: tasksReadOnly.token,
        body: JSON.stringify({}),
      });
      assert.equal(previewFinanceDenied.status, 403);

      const previewProjectDenied = await h.rest('/api/v1/projects/preview?scope=pessoal', {
        method: 'POST',
        auth: tasksReadOnly.token,
        body: JSON.stringify({ draft: {} }),
      });
      assert.equal(previewProjectDenied.status, 403);

      const previewDayPlanDenied = await h.rest('/api/v1/day-plan/preview?scope=pessoal', {
        method: 'POST',
        auth: tasksReadOnly.token,
        body: JSON.stringify({}),
      });
      assert.equal(previewDayPlanDenied.status, 403);

      // 4. Granular grants work cleanly on specialized commands and multi-action MCP tools.
      const subjectCreate = await h.rest('/api/v1/study-subjects?scope=pessoal', {
        method: 'POST',
        auth: studiesCreateOnly.token,
        idempotencyKey: randomUUID(),
        body: JSON.stringify({ name: 'Matemática Discreta' }),
      });
      assert.equal(subjectCreate.status, 201);

      const projRes = await h.rest('/api/v1/projects?scope=pessoal', {
        method: 'POST',
        auth: projectsCreateOnly.token,
        idempotencyKey: randomUUID(),
        body: JSON.stringify({ name: 'Projeto Restrito', outcome: 'OK' }),
      });
      assert.equal(projRes.status, 201);
      const projId = ((await projRes.json()) as { receipt: { entityId: string } }).receipt.entityId;

      const stageCreateMcp = await h.mcp(projectsCreateOnly.token, 'tools/call', {
        name: 'imperador_manage_stage',
        arguments: { scope: 'pessoal', action: 'create', projectId: projId, name: 'Etapa 1' },
      });
      assert.equal(stageCreateMcp.body.result.isError, false);
      const stageId = JSON.parse(stageCreateMcp.body.result.content[0].text).receipt.entityId;

      // Same agent lacks projects:delete -> denied on action: 'delete'!
      const stageDeleteMcp = await h.mcp(projectsCreateOnly.token, 'tools/call', {
        name: 'imperador_manage_stage',
        arguments: { scope: 'pessoal', action: 'delete', stageId },
      });
      assert.equal(stageDeleteMcp.body.result.isError, true);
      assert.equal(JSON.parse(stageDeleteMcp.body.result.content[0].text).code, 'FORBIDDEN_ACTION');

      // Planning agent can call imperador_save_scheduling_policy without passing scope!
      const policyMcp = await h.mcp(planningUpdateOnly.token, 'tools/call', {
        name: 'imperador_save_scheduling_policy',
        arguments: {
          expectedVersion: 0,
          timezone: 'America/Sao_Paulo',
          restDays: [0],
          planningStart: '08:00',
          planningEnd: '21:00',
          workWindowStart: '09:00',
          workWindowEnd: '18:00',
          workMinutes: 360,
          breakMinutes: 60,
          restDayExceptions: [],
        },
      });
      assert.equal(policyMcp.body.result.isError, false);

      // 5. Discontinued modules are ALWAYS rejected for Dot, even with *:*!
      for (const cmd of [
        { type: 'routine.create', scope: 'pessoal', title: 'X' },
        { type: 'routineOccurrence.record', scope: 'pessoal', routineId: randomUUID(), expectedVersion: 1, originalDate: '2026-12-10', status: 'done', note: '' },
        { type: 'healthCheckin.create', scope: 'pessoal', date: '2026-12-10', mood: 3 },
        { type: 'knowledge.create', scope: 'pessoal' },
      ]) {
        const res = await h.rest('/api/commands', {
          method: 'POST',
          auth: fullAgent.token,
          body: JSON.stringify({ operationId: randomUUID(), command: cmd }),
        });
        assert.ok(res.status === 400 || res.status === 403, `Expected 400/403 for ${cmd.type}, got ${res.status}`);
      }
    } finally {
      await h.close();
    }
  });
});

describe('V2 Write Integrity — Structured Audit Without Leaking Sensitive Content', () => {
  it('records actor/source, operation, entity, timestamp, versions, correlationId, and outcome while redacting sensitive values', async () => {
    const h = await createHarness();
    try {
      const fullAgent = await issueDotCredentialScoped(h.store, { scopes: ['pessoal'], grants: ['*:*'] });
      const tasksOnly = await issueDotCredentialScoped(h.store, { scopes: ['pessoal'], grants: ['tasks:read'] });

      // 1. Human REST mutation with explicit X-Request-Id.
      const reqId1 = 'req-corr-project-0001';
      const pRes = await h.rest('/api/v1/projects?scope=pessoal', {
        method: 'POST',
        idempotencyKey: randomUUID(),
        requestId: reqId1,
        body: JSON.stringify({ name: 'Projeto Auditado', outcome: 'Rastreável' }),
      });
      assert.equal(pRes.status, 201);
      assert.equal(pRes.headers.get('x-request-id'), reqId1);
      const pData = (await pRes.json()) as { receipt: { operationId: string; entityId: string } };

      const reqId2 = 'req-corr-project-0002';
      const pUpd = await h.rest(`/api/v1/projects/${pData.receipt.entityId}?scope=pessoal`, {
        method: 'PATCH',
        idempotencyKey: randomUUID(),
        ifMatch: '"1"',
        requestId: reqId2,
        body: JSON.stringify({ name: 'Projeto Auditado v2' }),
      });
      assert.equal(pUpd.status, 200);

      // 2. Sensitive mutations: finance account + owner settings.
      const finReqId = 'req-corr-finance-0003';
      const finRes = await h.rest('/api/commands', {
        method: 'POST',
        requestId: finReqId,
        body: JSON.stringify({
          operationId: randomUUID(),
          command: {
            type: 'financeAccount.create',
            scope: 'pessoal',
            name: 'Conta Secreta 999',
            institution: 'Banco Privado',
            nickname: 'VIP',
            kind: 'checking',
            currency: 'BRL',
            openingCents: 987654,
            openingDate: '2026-12-01',
          },
        }),
      });
      assert.equal(finRes.status, 201);

      const setReqId = 'req-corr-settings-0004';
      const setRes = await h.rest('/api/v1/settings?scope=pessoal', {
        method: 'PUT',
        idempotencyKey: randomUUID(),
        ifMatch: '"0"',
        requestId: setReqId,
        body: JSON.stringify({
          displayName: 'Nome Privado',
          timeZone: 'America/Sao_Paulo',
          hideFinanceValues: true,
        }),
      });
      assert.equal(setRes.status, 201);

      // 3. Composite MCP mutation shares correlationId across sub-operations.
      const stageRes = await h.store.execute(h.store.owner.id, {
        operationId: randomUUID(),
        command: { type: 'stage.create', scope: 'pessoal', projectId: pData.receipt.entityId, name: 'Execução' },
      });
      const mcpCorrId = 'mcp-corr-composite-0005';
      const mcpTask = await h.mcp(
        fullAgent.token,
        'tools/call',
        {
          name: 'imperador_create_task',
          arguments: {
            scope: 'pessoal',
            projectId: pData.receipt.entityId,
            stageId: stageRes.receipt.entityId,
            title: 'Tarefa Composta MCP',
          },
        },
        mcpCorrId,
      );
      assert.equal(mcpTask.body.result.isError, false);
      assert.equal(mcpTask.requestId, mcpCorrId);

      // Verify full audit log.
      const auditPage = await h.store.getMutationAudit(h.store.owner.id, 'pessoal', 0, 50);

      const createProjEntry = auditPage.items.find((e) => e.operationId === pData.receipt.operationId)!;
      assert.equal(createProjEntry.source, 'user');
      assert.equal(createProjEntry.actorId, 'user:local');
      assert.equal(createProjEntry.correlationId, reqId1);
      assert.equal(createProjEntry.beforeVersion, null);
      assert.equal(createProjEntry.afterVersion, 1);
      assert.equal(createProjEntry.outcome, 'succeeded');
      assert.equal(createProjEntry.sensitive, false);

      const updateProjEntry = auditPage.items.find((e) => e.correlationId === reqId2)!;
      assert.equal(updateProjEntry.beforeVersion, 1);
      assert.equal(updateProjEntry.afterVersion, 2);
      assert.equal(updateProjEntry.outcome, 'succeeded');

      const finEntry = auditPage.items.find((e) => e.correlationId === finReqId)!;
      assert.equal(finEntry.sensitive, true);
      assert.equal(finEntry.outcome, 'succeeded');
      assert.equal(finEntry.afterVersion, 1);
      assert.ok(finEntry.changedFields.length > 0);
      for (const f of finEntry.changedFields) {
        assert.equal(f.before, '[oculto]');
        assert.equal(f.after, '[oculto]');
      }
      assert.equal(JSON.stringify(finEntry).includes('987654'), false);
      assert.equal(JSON.stringify(finEntry).includes('Conta Secreta 999'), false);

      const settingsEntry = auditPage.items.find((e) => e.correlationId === setReqId)!;
      assert.equal(settingsEntry.sensitive, true);
      assert.equal(settingsEntry.outcome, 'succeeded');
      for (const f of settingsEntry.changedFields) {
        assert.equal(f.before, '[oculto]');
        assert.equal(f.after, '[oculto]');
      }
      assert.equal(JSON.stringify(settingsEntry).includes('Nome Privado'), false);

      // Composite MCP entries share the same correlationId and record dot actor.
      const mcpEntries = auditPage.items.filter((e) => e.correlationId === mcpCorrId);
      assert.equal(mcpEntries.length, 2);
      for (const e of mcpEntries) {
        assert.equal(e.source, 'dot');
        assert.equal(e.actorId, 'agent:dot');
        assert.equal(e.outcome, 'succeeded');
      }

      // Restricted agent (tasks:read only) querying MCP mutation audit cannot see finance, settings, or projects!
      const restrictedAudit = await h.mcp(tasksOnly.token, 'tools/call', {
        name: 'imperador_get_mutation_audit',
        arguments: { scope: 'pessoal', limit: 50 },
      });
      assert.equal(restrictedAudit.body.result.isError, false);
      const restrictedItems = JSON.parse(restrictedAudit.body.result.content[0].text).items as Array<{ targetType: string }>;
      assert.ok(restrictedItems.length > 0);
      assert.ok(restrictedItems.every((item) => item.targetType === 'task' || item.targetType === 'activity' || item.targetType === 'batch'));
    } finally {
      await h.close();
    }
  });
});

describe('V2 Write Integrity — Verifiable Backup & Recovery in Disposable Environment', () => {
  it('restores related records across modules into a disposable store, detects tampering, and verifies deep relational integrity + receipts', async () => {
    const sourceDir = await mkdtemp(join(tmpdir(), 'imperador-v2-rec-src-'));
    const logicalDir = await mkdtemp(join(tmpdir(), 'imperador-v2-rec-log-'));
    const physicalDir = await mkdtemp(join(tmpdir(), 'imperador-v2-rec-phy-'));
    const fixedNow = new Date('2026-12-10T15:00:00.000Z');

    let sourceStore = await createStore({ dataDir: sourceDir, clock: () => fixedNow });
    const owner = sourceStore.owner.id;
    const projectOpId = randomUUID();

    try {
      // Build a rich relational graph across modules.
      const proj = await sourceStore.execute(owner, {
        operationId: projectOpId,
        command: { type: 'project.create', scope: 'pessoal', name: 'Projeto Recuperável', outcome: 'Integridade total' },
      });
      const projectId = proj.receipt.entityId;

      const stage = await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: { type: 'stage.create', scope: 'pessoal', projectId, name: 'Fase 1' },
      });
      const stageId = stage.receipt.entityId;

      const milestone = await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: { type: 'milestone.create', scope: 'pessoal', projectId, title: 'Marco Alpha', criteria: 'Tudo verde', dueDate: '2026-12-20' },
      });
      assert.ok(milestone.receipt.entityId);

      const parentTask = await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: { type: 'task.create', scope: 'pessoal', projectId, title: 'Tarefa Pai', dueDate: '2026-12-18' },
      });
      const parentTaskId = parentTask.receipt.entityId;

      await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: { type: 'task.stage', scope: 'pessoal', taskId: parentTaskId, expectedVersion: 1, stageId },
      });

      const depTask = await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: { type: 'task.create', scope: 'pessoal', projectId, title: 'Tarefa Pré-requisito', dueDate: '2026-12-17' },
      });
      const depTaskId = depTask.receipt.entityId;

      const childTask = await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: {
          type: 'task.create',
          scope: 'pessoal',
          projectId,
          title: 'Subtarefa Dependente',
          parentTaskId,
          dependencyIds: [depTaskId],
          dueDate: '2026-12-19',
        },
      });
      const childTaskId = childTask.receipt.entityId;

      await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: { type: 'checklist.create', scope: 'pessoal', taskId: parentTaskId, expectedVersion: 2, text: 'Verificar backup' },
      });

      await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: { type: 'task.progress', scope: 'pessoal', taskId: parentTaskId, expectedVersion: 3, kind: 'progress', note: 'Andamento registrado' },
      });

      await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: {
          type: 'followup.create',
          scope: 'pessoal',
          title: 'Acompanhar fornecedor',
          projectId,
          intervalDays: 7,
          nextCheckDate: '2026-12-15',
          externalDueDate: '2026-12-30',
        },
      });

      const subj = await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: { type: 'subject.create', scope: 'pessoal', name: 'Algoritmos' },
      });
      await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: {
          type: 'studyCurriculum.create',
          scope: 'pessoal',
          subjectId: subj.receipt.entityId,
          projectId: null,
          referenceId: null,
          title: 'Plano de Grafos',
          sourceHash: null,
          activities: [{ title: 'BFS e DFS', kind: 'lesson', pages: [], referenceIds: [], originalDate: '2026-12-15', estimateMinutes: 60 }],
        },
      });

      const finCat = await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: { type: 'financeCategory.create', scope: 'pessoal', name: 'Infraestrutura', nature: 'expense' },
      });
      await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: {
          type: 'financeObligation.create',
          scope: 'pessoal',
          direction: 'pay',
          currency: 'BRL',
          description: 'Servidor mensal',
          amountCents: 12500,
          dueDate: '2026-12-25',
          competence: null,
          categoryId: finCat.receipt.entityId,
          projectIds: [],
        },
      });

      await sourceStore.execute(owner, {
        operationId: randomUUID(),
        command: {
          type: 'settings.update',
          scope: 'pessoal',
          expectedVersion: 0,
          displayName: 'Proprietário Teste',
          timeZone: 'America/Sao_Paulo',
          hideFinanceValues: true,
        },
      });

      // 1. Build verifiable export and prove tamper detection.
      const exported = (await sourceStore.queryOwnerData(owner, 'pessoal', { view: 'export' })) as ExportFile;
      assert.equal(verifyExport(exported).ok, true);

      const tampered: ExportFile = JSON.parse(JSON.stringify(exported));
      (tampered.data.projects[0] as Record<string, unknown>).name = 'Projeto Adulterado';
      assert.equal(verifyExport(tampered).ok, false);

      // 2. Restore logical export into a brand-new disposable store and verify deep content + relations.
      let logicalStore = await createStore({ dataDir: logicalDir, clock: () => fixedNow });
      try {
        await assert.rejects(
          () => logicalStore.runHostedAuth((tx) => restoreScopeExport(tx, logicalStore.owner.id, tampered)),
          (err: unknown) => err instanceof DomainError && err.code === 'VALIDATION_ERROR',
        );

        const restoreRes = await logicalStore.runHostedAuth((tx) =>
          restoreScopeExport(tx, logicalStore.owner.id, exported),
        );
        assert.ok(restoreRes.restoredRows > 10);

        // Close and reopen disposable store to prove durability on disk.
        await logicalStore.close();
        logicalStore = await createStore({ dataDir: logicalDir, clock: () => fixedNow });

        const verification = await logicalStore.runHostedAuth((tx) =>
          verifyRestoredScope(tx, logicalStore.owner.id, exported, restoreRes.skippedTables),
        );
        assert.deepEqual(verification.mismatches, []);
        assert.equal(verification.ok, true);
        assert.equal(verification.verifiedRelations, 9);
        assert.ok(verification.verifiedRecords >= 10);

        // Verify relational graph via read models.
        const restoredState = await logicalStore.getState(logicalStore.owner.id, 'pessoal');
        const restoredParent = restoredState.tasks.find((t) => t.id === parentTaskId)!;
        const restoredChild = restoredState.tasks.find((t) => t.id === childTaskId)!;
        assert.equal(restoredParent.projectId, projectId);
        assert.equal(restoredParent.stageId, stageId);
        assert.equal(restoredParent.version, 4);
        assert.equal(restoredChild.parentTaskId, parentTaskId);
        assert.deepEqual(restoredChild.dependencyIds, [depTaskId]);
        assert.equal(restoredState.checklist.filter((c) => c.taskId === parentTaskId).length, 1);
        assert.equal(restoredState.activities.filter((a) => a.taskId === parentTaskId).length, 1);

        // Verify optimistic concurrency still works on restored records.
        await assert.rejects(
          () =>
            logicalStore.execute(logicalStore.owner.id, {
              operationId: randomUUID(),
              command: { type: 'task.update', scope: 'pessoal', taskId: parentTaskId, expectedVersion: 1, title: 'Stale' },
            }),
          (err: unknown) => err instanceof DomainError && err.code === 'VERSION_CONFLICT',
        );
      } finally {
        await logicalStore.close();
      }

      // 3. Physical snapshot restore: close source, copy postgres data dir to disposable dir, verify receipts + audit survive!
      await sourceStore.close();
      await cp(join(sourceDir, 'postgres'), join(physicalDir, 'postgres'), { recursive: true });
      const physicalStore = await createStore({ dataDir: physicalDir, clock: () => fixedNow });
      try {
        // Replaying an already-committed operationId after physical restore returns replayed: true (no duplicate!).
        const replayAfterRestore = await physicalStore.execute(
          physicalStore.owner.id,
          {
            operationId: projectOpId,
            command: { type: 'project.create', scope: 'pessoal', name: 'Projeto Recuperável', outcome: 'Integridade total' },
          },
          localUser,
        );
        assert.equal(replayAfterRestore.receipt.replayed, true);
        assert.equal(replayAfterRestore.receipt.entityId, projectId);

        // Audit trail survives physical restore with sensitive redaction intact.
        const restoredAudit = await physicalStore.getMutationAudit(physicalStore.owner.id, 'pessoal', 0, 50);
        const settingsAudit = restoredAudit.items.find((i) => i.commandType === 'settings.update')!;
        assert.equal(settingsAudit.sensitive, true);
        assert.equal(settingsAudit.outcome, 'succeeded');
        assert.equal(JSON.stringify(settingsAudit).includes('Proprietário Teste'), false);
      } finally {
        await physicalStore.close();
      }
    } finally {
      await sourceStore.close().catch(() => undefined);
      await rm(sourceDir, { recursive: true, force: true });
      await rm(logicalDir, { recursive: true, force: true });
      await rm(physicalDir, { recursive: true, force: true });
    }
  });
});
