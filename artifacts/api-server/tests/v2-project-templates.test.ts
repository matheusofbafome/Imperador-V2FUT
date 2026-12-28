import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type {
  Command,
  ProjectTemplate,
  ProjectTemplateContent,
  ProjectPreparationDraft,
} from "@imperador/contracts";
import { DomainError } from "@imperador/domain";
import {
  parseProjectTemplateContent,
  projectTemplateCriticalPath,
  projectTemplateDraft,
} from "@imperador/domain/src/project-templates";
import { createStore } from "../src/v1/store";
import { createRequestHandler } from "../src/v1/app";
import { issueDotCredentialScoped } from "../src/v1/agent-credentials";

const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;
const basic = (): ProjectTemplateContent => ({
  outcome: "Entrega verificável",
  criteria: "Evidência humana",
  description: "Estrutura sem execução",
  stages: [{ key: "etapa", name: "Preparação" }],
  milestones: [{ title: "Entrega", criteria: "Validada", dueOffsetDays: 5 }],
  tasks: [
    {
      title: "Principal",
      stageKey: "etapa",
      dueOffsetDays: null,
      priority: "normal",
      estimateMinutes: 45,
      parentIndex: null,
      dependsOn: [],
      checklist: [
        { text: "Subtarefa obrigatória", required: true, subtaskIndex: 1 },
        { text: "Opcional", required: false, subtaskIndex: null },
      ],
    },
    {
      title: "Subtarefa",
      stageKey: "etapa",
      dueOffsetDays: null,
      priority: "none",
      estimateMinutes: 30,
      parentIndex: 0,
      dependsOn: [],
      checklist: [],
    },
    {
      title: "Dependente",
      stageKey: null,
      dueOffsetDays: 3,
      priority: "high",
      estimateMinutes: 20,
      parentIndex: null,
      dependsOn: [0],
      checklist: ["Verificar"],
    },
  ],
  followups: [],
});

it("V2 #26 valida relações e só calcula caminho crítico sem duração inventada ou sobreposta", () => {
  const content = parseProjectTemplateContent(basic());
  assert.equal(projectTemplateCriticalPath(content).status, "unavailable");
  const flat = {
    ...content,
    tasks: [30, 20, 60, 10].map((estimateMinutes, i) => ({
      title: `Tarefa ${i}`,
      stageKey: null,
      dueOffsetDays: null,
      priority: "none" as const,
      estimateMinutes,
      parentIndex: null,
      dependsOn: i === 1 ? [0] : i === 3 ? [1, 2] : [],
      checklist: [],
    })),
  };
  const critical = projectTemplateCriticalPath(flat);
  assert.equal(critical.status, "available");
  if (critical.status === "available") {
    assert.equal(critical.durationMinutes, 70);
    assert.deepEqual(critical.taskIndexes, [2, 3]);
  }
  const unknown = structuredClone(flat) as ProjectTemplateContent;
  unknown.tasks[2].estimateMinutes = null;
  assert.deepEqual(projectTemplateCriticalPath(unknown), {
    status: "unavailable",
    reason: "missing_estimates",
    missingTaskIndexes: [2],
    explanation:
      "Informe a duração das tarefas antes de calcular o caminho crítico.",
  });
  const cycle = basic();
  cycle.tasks[1].dependsOn = [0];
  assert.throws(
    () => parseProjectTemplateContent(cycle),
    code("DEPENDENCY_CONFLICT"),
  );
  const missing = basic();
  missing.tasks[2].dependsOn = [99];
  assert.throws(() => parseProjectTemplateContent(missing), code("NOT_FOUND"));
  const repeated = basic();
  repeated.tasks[2].dependsOn = [0, 0];
  assert.throws(
    () => parseProjectTemplateContent(repeated),
    code("VALIDATION_ERROR"),
  );
  const invalidChecklist = basic();
  invalidChecklist.tasks[2].checklist = [
    { text: "Vínculo indevido", required: true, subtaskIndex: 1 },
  ];
  assert.throws(
    () => parseProjectTemplateContent(invalidChecklist),
    code("VALIDATION_ERROR"),
  );
  assert.throws(
    () => parseProjectTemplateContent({ ...basic(), completed: true }),
    code("VALIDATION_ERROR"),
  );
});

it("V2 #26 snapshot, aplicações e manutenção preservam independência, prazo nulo e checklist", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-template-integrity-"));
  const store = await createStore({
    dataDir: dir,
    clock: () => new Date("2026-12-10T10:00:00Z"),
  });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(owner, { operationId, command });
  const state = () => store.getState(owner, "pessoal");
  const apply = async (
    draft: ProjectPreparationDraft,
    operationId = randomUUID(),
  ) => {
    const preview = await store.previewProjectPreparation(
      owner,
      "pessoal",
      draft,
    );
    assert.deepEqual(preview.conflicts, []);
    const command: Command = {
      type: "project.prepare",
      scope: "pessoal",
      draft,
      review: {
        revision: preview.revision,
        draftHash: preview.draftHash,
        reviewDay: preview.reviewDay,
        acknowledgedWarningIds: preview.warnings.map((w) => w.id),
      },
    };
    return { result: await run(command, operationId), command };
  };
  const read = (id: string) =>
    store.queryProjectTemplates(owner, "pessoal", {
      view: "template",
      id,
    }) as Promise<ProjectTemplate>;
  try {
    const source = (
      await apply(
        projectTemplateDraft(basic(), {
          name: "Fonte",
          startDate: "2026-12-14",
        }),
      )
    ).result.receipt.entityId;
    let sourceTasks = (await state()).tasks.filter(
      (task) => task.projectId === source,
    );
    for (const title of ["Subtarefa", "Principal"]) {
      const task = sourceTasks.find((t) => t.title === title)!;
      await run({
        type: "task.progress",
        scope: "pessoal",
        taskId: task.id,
        expectedVersion: task.version,
        kind: "complete",
        note: "Evidência da fonte",
        resolveChecklist: true,
      });
      sourceTasks = (await state()).tasks.filter((t) => t.projectId === source);
    }
    const sourceProject = (await state()).projects.find(
      (project) => project.id === source,
    )!;
    const saved = await run({
      type: "projectTemplate.save",
      scope: "pessoal",
      projectId: source,
      expectedVersion: sourceProject.version,
      name: "Modelo recorrente",
      description: "Estrutura original",
    });
    const id = saved.receipt.entityId;
    let template = await read(id);
    assert.equal(
      template.content.tasks.find((t) => t.title === "Principal")!
        .dueOffsetDays,
      null,
    );
    assert.equal(
      template.content.tasks.find((t) => t.title === "Subtarefa")!
        .dueOffsetDays,
      null,
    );
    assert.equal(template.content.outcome, "Entrega verificável");
    assert.equal(template.archivedAt, null);
    const draftA = (await store.queryProjectTemplates(owner, "pessoal", {
      view: "templateDraft",
      id,
      draft: { name: "Instância A", startDate: "2027-01-04" },
    })) as { draft: ProjectPreparationDraft };
    const operationId = randomUUID();
    const a = await apply(draftA.draft, operationId);
    const replay = await run(a.command, operationId);
    assert.equal(replay.receipt.replayed, true);
    assert.equal(replay.receipt.entityId, a.result.receipt.entityId);
    const b = (
      await apply(
        projectTemplateDraft(template.content, {
          name: "Instância B",
          startDate: "2027-02-01",
        }),
      )
    ).result;
    const current = await state();
    const tasksA = current.tasks.filter(
      (t) => t.projectId === a.result.receipt.entityId,
    );
    const tasksB = current.tasks.filter(
      (t) => t.projectId === b.receipt.entityId,
    );
    assert.equal(tasksA.length, 3);
    assert.equal(tasksB.length, 3);
    assert.equal(
      new Set([...sourceTasks, ...tasksA, ...tasksB].map((t) => t.id)).size,
      9,
    );
    assert.ok([...tasksA, ...tasksB].every((t) => t.status === "open"));
    const parentA = tasksA.find((t) => t.title === "Principal")!;
    const childA = tasksA.find((t) => t.title === "Subtarefa")!;
    assert.equal(parentA.dueDate, null);
    assert.equal(childA.dueDate, null);
    assert.equal(childA.parentTaskId, parentA.id);
    assert.deepEqual(
      tasksA.find((t) => t.title === "Dependente")!.dependencyIds,
      [parentA.id],
    );
    const checklistA = current.checklist.filter(
      (item) => item.taskId === parentA.id,
    );
    assert.ok(
      checklistA.some(
        (item) => item.required && item.subtaskId === childA.id && !item.done,
      ),
    );
    assert.ok(
      checklistA.some(
        (item) => item.text === "Opcional" && !item.required && !item.done,
      ),
    );
    assert.equal(
      current.activities.filter((item) =>
        tasksA.some((task) => task.id === item.taskId),
      ).length,
      0,
    );
    await run({
      type: "task.update",
      scope: "pessoal",
      taskId: parentA.id,
      expectedVersion: parentA.version,
      title: "Edição independente",
    });
    const changed = structuredClone(template.content);
    changed.tasks[0].title = "Modelo revisado";
    const edit: Command = {
      type: "projectTemplate.update",
      scope: "pessoal",
      templateId: id,
      expectedVersion: template.version,
      name: "Modelo atualizado",
      description: "Nova versão",
      content: changed,
    };
    const updateId = randomUUID();
    await run(edit, updateId);
    assert.equal((await run(edit, updateId)).receipt.replayed, true);
    await assert.rejects(() => run(edit), code("VERSION_CONFLICT"));
    const independent = await state();
    assert.equal(
      independent.tasks.find((t) => t.id === parentA.id)!.title,
      "Edição independente",
    );
    assert.equal(
      independent.tasks.find(
        (t) => t.id === tasksB.find((task) => task.title === "Principal")!.id,
      )!.title,
      "Principal",
    );
    template = await read(id);
    await run({
      type: "projectTemplate.archive",
      scope: "pessoal",
      templateId: id,
      expectedVersion: template.version,
    });
    assert.equal(
      (
        (await store.queryProjectTemplates(owner, "pessoal", {
          view: "templates",
        })) as { items: ProjectTemplate[] }
      ).items.length,
      0,
    );
    assert.equal(
      (
        (await store.queryProjectTemplates(owner, "pessoal", {
          view: "templates",
          status: "archived",
        })) as { items: ProjectTemplate[] }
      ).items.length,
      1,
    );
    await assert.rejects(
      () =>
        store.queryProjectTemplates(owner, "pessoal", {
          view: "templateDraft",
          id,
          draft: { name: "Bloqueada", startDate: "2027-01-04" },
        }),
      code("INVALID_STATE"),
    );
    template = await read(id);
    await run({
      type: "projectTemplate.restore",
      scope: "pessoal",
      templateId: id,
      expectedVersion: template.version,
    });
    assert.equal((await read(id)).archivedAt, null);
    await run({
      type: "projectTemplate.save",
      scope: "pessoal",
      projectId: source,
      expectedVersion: sourceProject.version,
      name: "Outro modelo",
      description: "",
    });
    const first = (await store.queryProjectTemplates(owner, "pessoal", {
      view: "templates",
      pageSize: 1,
    })) as { items: ProjectTemplate[]; nextCursor: string | null };
    assert.equal(first.items.length, 1);
    assert.ok(first.nextCursor);
    const second = (await store.queryProjectTemplates(owner, "pessoal", {
      view: "templates",
      pageSize: 1,
      cursor: first.nextCursor,
    })) as typeof first;
    assert.equal(second.items.length, 1);
    assert.equal(second.nextCursor, null);
    assert.notEqual(first.items[0].id, second.items[0].id);
    await assert.rejects(
      () =>
        store.queryProjectTemplates(owner, "pessoal", {
          view: "templates",
          cursor: "-1",
        }),
      code("VALIDATION_ERROR"),
    );
    await assert.rejects(
      () =>
        store.queryProjectTemplates(owner, "profissional", {
          view: "template",
          id,
        }),
      code("NOT_FOUND"),
    );
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("mantém catálogos de modelos separados entre âmbitos após recarregar o armazenamento", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-template-scopes-"));
  let store = await createStore({
    dataDir: dir,
    clock: () => new Date("2026-12-10T10:00:00Z"),
  });
  const owner = store.owner.id;
  const run = (command: Command) =>
    store.execute(owner, { operationId: randomUUID(), command });
  const savedByScope = new Map<string, string>();

  try {
    for (const [scope, taskTitle] of [
      ["pessoal", "Tarefa pessoal exclusiva"],
      ["profissional", "Tarefa profissional exclusiva"],
    ] as const) {
      const projectId = (
        await run({
          type: "project.create",
          scope,
          name: "Projeto compartilhando o mesmo nome",
          outcome: `Resultado ${scope}`,
        })
      ).receipt.entityId;
      await run({
        type: "task.create",
        scope,
        projectId,
        title: taskTitle,
        dueDate: null,
      });
      const project = (await store.getState(owner, scope)).projects.find(
        (item) => item.id === projectId,
      )!;
      const result = await run({
        type: "projectTemplate.save",
        scope,
        projectId,
        expectedVersion: project.version,
        name: "Modelo de projeto",
        description: `Modelo ${scope}`,
      });
      savedByScope.set(scope, result.receipt.entityId);
    }

    await store.close();
    store = await createStore({
      dataDir: dir,
      clock: () => new Date("2026-12-10T10:00:00Z"),
    });
    assert.equal(store.owner.id, owner);

    for (const [scope, expectedTask, expectedDescription] of [
      ["pessoal", "Tarefa pessoal exclusiva", "Modelo pessoal"],
      ["profissional", "Tarefa profissional exclusiva", "Modelo profissional"],
    ] as const) {
      const id = savedByScope.get(scope)!;
      const catalog = (await store.queryProjectTemplates(owner, scope, {
        view: "templates",
      })) as { items: ProjectTemplate[]; nextCursor: string | null };
      assert.equal(catalog.nextCursor, null);
      assert.equal(catalog.items.length, 1);
      assert.equal(catalog.items[0].id, id);
      assert.equal(catalog.items[0].name, "Modelo de projeto");
      assert.equal(catalog.items[0].description, expectedDescription);

      const reopened = (await store.queryProjectTemplates(owner, scope, {
        view: "template",
        id,
      })) as ProjectTemplate;
      assert.equal(reopened.scope, scope);
      assert.equal(reopened.content.outcome, `Resultado ${scope}`);
      assert.deepEqual(
        reopened.content.tasks.map((task) => task.title),
        [expectedTask],
      );
    }

    await assert.rejects(
      () =>
        store.queryProjectTemplates(owner, "profissional", {
          view: "template",
          id: savedByScope.get("pessoal"),
        }),
      code("NOT_FOUND"),
    );
    await assert.rejects(
      () =>
        store.queryProjectTemplates(owner, "pessoal", {
          view: "template",
          id: savedByScope.get("profissional"),
        }),
      code("NOT_FOUND"),
    );
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("V2 #26 REST aplica versão, idempotência e grants sem permitir escrita com leitura", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-template-http-"));
  const store = await createStore({
    dataDir: dir,
    clock: () => new Date("2026-12-10T10:00:00Z"),
  });
  const server = createServer();
  const handler = createRequestHandler(
    { store },
    { localPort: () => (server.address() as AddressInfo).port },
  );
  server.on("request", handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const run = (command: Command) =>
      store.execute(store.owner.id, { operationId: randomUUID(), command });
    const projectId = (
      await run({
        type: "project.create",
        scope: "pessoal",
        name: "Fonte REST",
      })
    ).receipt.entityId;
    await run({
      type: "task.create",
      scope: "pessoal",
      projectId,
      title: "Sem prazo",
      dueDate: null,
    });
    const project = (
      await store.getState(store.owner.id, "pessoal")
    ).projects.find((p) => p.id === projectId)!;
    const id = (
      await run({
        type: "projectTemplate.save",
        scope: "pessoal",
        projectId,
        expectedVersion: project.version,
        name: "Modelo REST",
        description: "",
      })
    ).receipt.entityId;
    const template = (await store.queryProjectTemplates(
      store.owner.id,
      "pessoal",
      { view: "template", id },
    )) as ProjectTemplate;
    const reader = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["projects:read"],
    });
    const editor = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["projects:read", "projects:update"],
    });
    const request = (
      token: string,
      method: string,
      suffix = "",
      body: unknown = {},
      version = template.version,
      key = randomUUID(),
    ) =>
      fetch(`${base}/api/v1/project-templates/${id}${suffix}?scope=pessoal`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "if-match": `"${version}"`,
          "idempotency-key": key,
        },
        ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
      });
    assert.equal((await request(reader.token, "GET")).status, 200);
    const body = {
      name: "Revisado REST",
      description: "",
      content: template.content,
    };
    assert.equal((await request(reader.token, "PATCH", "", body)).status, 403);
    const key = randomUUID();
    assert.equal(
      (await request(editor.token, "PATCH", "", body, template.version, key))
        .status,
      201,
    );
    assert.equal(
      (await request(editor.token, "PATCH", "", body, template.version, key))
        .status,
      200,
    );
    assert.equal((await request(editor.token, "PATCH", "", body)).status, 409);
    assert.equal(
      (
        await request(
          editor.token,
          "POST",
          "/archive",
          {},
          template.version + 1,
        )
      ).status,
      403,
    );
  } finally {
    handler.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
