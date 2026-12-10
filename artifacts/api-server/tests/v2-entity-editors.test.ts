import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { IncomingMessage } from "node:http";
import type { Command, Task, Project } from "@imperador/contracts";
import { createStore } from "../src/v1/store";
import { localUser } from "../src/v1/executor";
import { entityEditorRoute } from "../src/v1/entity-editor";

it("V2 #27 editor atômico conserva tarefa/projeto quando campo posterior falha, recusa conflito e repete sem efeitos", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-entity-editors-"));
  const store = await createStore({ dataDir: dir });
  const owner = store.owner.id;
  const run = (command: Command) =>
    store.execute(owner, { operationId: randomUUID(), command });
  const edit = (resource: string, id: string, body: unknown) =>
    entityEditorRoute(
      {
        store,
        actor: localUser,
        request: { method: "POST" } as IncomingMessage,
        url: new URL(
          `http://localhost/api/v1/${resource}/${id}/editor?scope=pessoal`,
        ),
        readJson: async () => body,
      },
      "pessoal",
    );
  try {
    const taskId = (
      await run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Título original",
        dueDate: null,
      })
    ).receipt.entityId;
    const draft = {
      title: "Título alterado",
      status: "open",
      waitingReason: "",
      priority: "high",
      estimateMinutes: 30,
      dueDate: null,
      dueTime: null,
      dueKind: "unspecified",
      dueSource: "",
      plannedDate: null,
      plannedTime: null,
      planningFlexible: true,
      projectId: null,
      stageId: null,
      parentTaskId: null,
      dependencyIds: [],
    };
    await assert.rejects(
      edit("tasks", taskId, {
        operationId: randomUUID(),
        expectedVersion: 1,
        draft: { ...draft, dueTime: "25:00" },
      }),
    );
    let task = (await store.getState(owner, "pessoal")).tasks.find(
      (t) => t.id === taskId,
    )!;
    assert.equal(task.title, "Título original");
    assert.equal(task.version, 1);
    const request = { operationId: randomUUID(), expectedVersion: 1, draft };
    const saved = (await edit("tasks", taskId, request))!.body as {
      item: Task;
    };
    assert.equal(saved.item.title, draft.title);
    assert.equal(saved.item.priority, "high");
    const revision = (await store.getState(owner, "pessoal")).revision;
    await edit("tasks", taskId, request);
    assert.equal((await store.getState(owner, "pessoal")).revision, revision);
    await assert.rejects(
      edit("tasks", taskId, {
        ...request,
        operationId: randomUUID(),
        draft: { ...draft, title: "Rascunho antigo" },
      }),
      { code: "VERSION_CONFLICT" },
    );
    const p = (
      await run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto original",
        outcome: "",
      })
    ).receipt.entityId;
    const projectDraft = {
      name: "Projeto alterado",
      outcome: "Resultado",
      description: "Contexto",
      criteria: "Evidência",
      lifecycle: "active",
      targetPrecision: "day",
      targetValue: "2026-02-31",
    };
    await assert.rejects(
      edit("projects", p, {
        operationId: randomUUID(),
        expectedVersion: 1,
        draft: projectDraft,
      }),
    );
    assert.equal(
      (await store.getState(owner, "pessoal")).projects.find(
        (project) => project.id === p,
      )?.name,
      "Projeto original",
    );
    const valid = {
      operationId: randomUUID(),
      expectedVersion: 1,
      draft: { ...projectDraft, targetValue: "2026-12-20" },
    };
    const project = (await edit("projects", p, valid))!.body as {
      item: Project;
    };
    assert.equal(project.item.criteria, "Evidência");
    const after = await store.getState(owner, "pessoal");
    await edit("projects", p, valid);
    assert.deepEqual(await store.getState(owner, "pessoal"), after);
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("V2 #31 criação completa é indivisível, notas não executam tarefa e retry cobre todo o formulário", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-task-create-"));
  const store = await createStore({ dataDir: dir });
  const owner = store.owner.id;
  const create = (
    body: unknown,
    scope: "pessoal" | "profissional" = "pessoal",
  ) =>
    entityEditorRoute(
      {
        store,
        actor: localUser,
        request: { method: "POST" } as IncomingMessage,
        url: new URL("http://localhost/api/v1/tasks/editor/create"),
        readJson: async () => body,
      },
      scope,
    );
  const draft = {
    title: "Tarefa completa",
    projectId: null,
    stageId: null,
    priority: "high",
    inbox: true,
    dueDate: null,
    dueTime: null,
    dueKind: "unspecified",
    dueSource: "",
    plannedDate: null,
    plannedTime: null,
    planningFlexible: false,
    estimateMinutes: 45,
    parentTaskId: null,
    dependencyIds: [],
    notes: "Contexto sem execução",
    checklist: [{ text: "Conferir evidência", required: true }],
  };
  try {
    const before = await store.getState(owner, "pessoal");
    await assert.rejects(
      create({
        operationId: randomUUID(),
        draft: { ...draft, checklist: [{ text: "", required: true }] },
      }),
    );
    assert.deepEqual(await store.getState(owner, "pessoal"), before);
    const request = { operationId: randomUUID(), draft };
    const first = (await create(request))!.body as { item: Task };
    assert.equal(first.item.status, "inbox");
    assert.equal(first.item.notes, draft.notes);
    const after = await store.getState(owner, "pessoal");
    assert.equal(after.tasks.length, 1);
    assert.equal(after.checklist.length, 1);
    assert.equal(after.activities.length, 0);
    assert.deepEqual((await create(request))!.body, first);
    assert.deepEqual(await store.getState(owner, "pessoal"), after);
    for (const changed of [
      { ...draft, checklist: [] },
      {
        ...draft,
        checklist: [...draft.checklist, { text: "Outro", required: false }],
      },
      { ...draft, notes: "Outro contexto" },
      { ...draft, title: "Outro título" },
    ]) {
      await assert.rejects(create({ ...request, draft: changed }), {
        code: "IDEMPOTENCY_CONFLICT",
      });
    }
    await assert.rejects(create(request, "profissional"), {
      code: "IDEMPOTENCY_CONFLICT",
    });
    await assert.rejects(
      store.execute(owner, {
        operationId: request.operationId,
        command: {
          type: "task.create",
          scope: "pessoal",
          projectId: null,
          title: "Colisão",
        },
      }),
      { code: "IDEMPOTENCY_CONFLICT" },
    );
    assert.deepEqual(await store.getState(owner, "pessoal"), after);
    assert.equal((await store.getState(owner, "profissional")).tasks.length, 0);
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
