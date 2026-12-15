import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  Command,
  ExportFile,
  PortabilityPreview,
  Scope,
  TrashPage,
  TrashRestorePreview,
} from "@imperador/contracts";
import { canonicalJson, DomainError } from "@imperador/domain";
import { createStore } from "../src/v1/store";
import {
  exportColumnAllowed,
  exportModule,
  exportTableAllowed,
  sha256,
  verifyExport,
} from "../src/v1/export";
import { settingsRoute } from "../src/v1/settings-route";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createRequestHandler } from "../src/v1/app";
import { issueDotCredentialScoped } from "../src/v1/agent-credentials";

const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "imperador-portability-"));
  const now = new Date("2026-12-10T10:00:00Z");
  let store = await createStore({ dataDir: dir, clock: () => now });
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(store.owner.id, { command, operationId });
  const read = <T>(input: Record<string, unknown>, scope: Scope = "pessoal") =>
    store.queryOwnerData(store.owner.id, scope, input) as Promise<T>;
  return {
    get store() {
      return store;
    },
    run,
    read,
    async reopen() {
      await store.close();
      store = await createStore({ dataDir: dir, clock: () => now });
    },
    async close() {
      await store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
function rewrite(file: ExportFile, change: (f: ExportFile) => void) {
  const result = structuredClone(file);
  change(result);
  result.manifest.counts = Object.fromEntries(
    Object.entries(result.data).map(([k, v]) => [k, v.length]),
  );
  result.manifest.total = Object.values(result.manifest.counts).reduce(
    (a, b) => a + b,
    0,
  );
  result.manifest.sha256 = sha256(canonicalJson(result.data));
  return result;
}
async function graph(h: Awaited<ReturnType<typeof fixture>>) {
  const project = (
    await h.run({
      type: "project.create",
      scope: "pessoal",
      name: "Projeto recuperável",
      outcome: "Preservar evidência",
    })
  ).receipt.entityId;
  const task = (
    await h.run({
      type: "task.create",
      scope: "pessoal",
      projectId: project,
      title: "Tarefa de estudo",
      dueDate: "2026-12-15",
    })
  ).receipt.entityId;
  await h.run({
    type: "task.progress",
    scope: "pessoal",
    taskId: task,
    expectedVersion: 1,
    kind: "progress",
    note: "Histórico original",
  });
  const subject = (
    await h.run({
      type: "subject.create",
      scope: "pessoal",
      name: "Matéria original",
    })
  ).receipt.entityId;
  const session = (
    await h.run({
      type: "studySession.record",
      scope: "pessoal",
      subjectId: subject,
      taskId: task,
      blockId: null,
      referenceId: null,
      topic: "Estudo documentado",
      date: "2026-12-10",
      seconds: 120,
      note: "Tempo único",
    })
  ).receipt.entityId;
  const unrelated = (
    await h.run({
      type: "project.create",
      scope: "pessoal",
      name: "Projeto sem vínculos",
      outcome: "Fora da seleção",
    })
  ).receipt.entityId;
  return { project, task, subject, session, unrelated };
}

describe("V2 portabilidade e recuperação", () => {
  it("exports operational sessions, professional finance, audit and checksums; selective closure keeps connected records without unrelated projects", async () => {
    const h = await fixture();
    try {
      const ids = await graph(h);
      await h.run({
        type: "financeAccount.create",
        scope: "profissional",
        name: "Caixa profissional",
        institution: "Fictício",
        nickname: "",
        kind: "checking",
        currency: "EUR",
        openingCents: 10000,
        openingDate: "2026-01-01",
      });
      const all = await h.read<ExportFile>({ view: "export" });
      assert.equal(verifyExport(all).ok, true);
      assert.equal(
        (all.data.study_sessions[0] as Record<string, unknown>).id,
        ids.session,
      );
      assert.ok(all.data.mutation_audit.length > 0);
      assert.equal(
        typeof (all.data.command_receipts[0] as Record<string, unknown>)
          .request_hash,
        "string",
      );
      assert.equal(all.data.agent_credentials, undefined);
      assert.equal(all.data.hosted_sessions, undefined);
      const selected = await h.read<ExportFile>({
        view: "export",
        modules: ["studies"],
      });
      assert.equal(selected.manifest.kind, "modules");
      assert.equal(verifyExport(selected).ok, true);
      assert.deepEqual(
        selected.data.projects.map((r) => (r as Record<string, unknown>).id),
        [ids.project],
      );
      assert.equal(selected.data.tasks.length, 1);
      assert.equal(selected.data.task_activity.length, 1);
      assert.equal(selected.manifest.dependencies?.projects, 1);
      const prof = await h.read<ExportFile>({ view: "export" }, "profissional");
      assert.equal(prof.data.finance_accounts.length, 1);
      assert.equal(prof.data.study_sessions, undefined);
    } finally {
      await h.close();
    }
  });
  it("previews without persistence, restores exact records and relations, advances revision, survives reopening and repeats without duplication", async () => {
    const source = await fixture();
    const target = await fixture();
    try {
      const ids = await graph(source);
      const file = await source.read<ExportFile>({
        view: "export",
        modules: ["studies"],
      });
      const preview = await target.read<PortabilityPreview>({
        view: "portabilityPreview",
        file,
      });
      assert.deepEqual(preview.errors, []);
      assert.deepEqual(preview.conflicts, []);
      assert.equal(preview.canImport, true);
      assert.equal(
        (await target.store.getState(target.store.owner.id, "pessoal")).tasks
          .length,
        0,
      );
      const command: Command = {
        type: "portability.import",
        scope: "pessoal",
        file,
        previewToken: preview.previewToken,
      };
      const operation = randomUUID();
      const first = await target.run(command, operation);
      assert.ok(
        first.receipt.revision >
          Math.max(
            ...file.data.command_receipts.map((r) =>
              Number((r as Record<string, unknown>).revision),
            ),
          ),
      );
      const again = await target.run(command, operation);
      assert.equal(again.receipt.replayed, true);
      await target.reopen();
      const state = await target.store.getState(
        target.store.owner.id,
        "pessoal",
      );
      assert.equal(state.tasks[0].id, ids.task);
      assert.equal(state.tasks[0].projectId, ids.project);
      assert.equal(state.tasks[0].version, 2);
      assert.equal(state.activities[0].note, "Histórico original");
      const reread = await target.read<ExportFile>({ view: "export" });
      for (const [table, rows] of Object.entries(file.data)) {
        if (table === "workspace_revisions") continue;
        for (const raw of rows) {
          const row = raw as Record<string, unknown>;
          const actual = reread.data[table].find((r) => {
            const candidate = r as Record<string, unknown>;
            return row.id
              ? candidate.id === row.id
              : row.operation_id
                ? candidate.operation_id === row.operation_id
                : true;
          }) as Record<string, unknown>;
          assert.ok(actual, table);
          for (const key of Object.keys(row))
            if (key !== "owner_id")
              assert.deepEqual(actual[key], row[key], `${table}.${key}`);
        }
      }
      const repeat = await target.read<PortabilityPreview>({
        view: "portabilityPreview",
        file,
      });
      assert.equal(repeat.canImport, true);
      assert.equal(repeat.newRecords, 0);
      assert.ok(repeat.identicalRecords > 0);
      await target.run({ ...command, previewToken: repeat.previewToken });
      assert.equal(
        (await target.store.getState(target.store.owner.id, "pessoal")).tasks
          .length,
        1,
      );
    } finally {
      await source.close();
      await target.close();
    }
  });
  it("rejects tampering, foreign scope, missing links, secret columns, revision collisions and stale confirmation atomically", async () => {
    const source = await fixture();
    const target = await fixture();
    try {
      await graph(source);
      const file = await source.read<ExportFile>({ view: "export" });
      const tampered = structuredClone(file);
      (tampered.data.projects[0] as Record<string, unknown>).name = "Alterado";
      assert.equal(
        (
          await target.read<PortabilityPreview>({
            view: "portabilityPreview",
            file: tampered,
          })
        ).canImport,
        false,
      );
      const foreign = await target.read<PortabilityPreview>(
        { view: "portabilityPreview", file },
        "profissional",
      );
      assert.equal(foreign.canImport, false);
      const broken = rewrite(file, (f) => {
        f.data.projects = [];
      });
      const brokenPreview = await target.read<PortabilityPreview>({
        view: "portabilityPreview",
        file: broken,
      });
      assert.equal(brokenPreview.canImport, false);
      assert.ok(brokenPreview.errors.length);
      const secret = rewrite(file, (f) => {
        (f.data.tasks[0] as Record<string, unknown>).access_token =
          "not-a-real-secret";
      });
      assert.equal(
        (
          await target.read<PortabilityPreview>({
            view: "portabilityPreview",
            file: secret,
          })
        ).canImport,
        false,
      );
      const p = await target.read<PortabilityPreview>({
        view: "portabilityPreview",
        file,
      });
      assert.equal(p.canImport, true);
      await target.run({
        type: "project.create",
        scope: "pessoal",
        name: "Edição posterior",
        outcome: "Tornar prévia obsoleta",
      });
      const before = await target.read<ExportFile>({ view: "export" });
      await assert.rejects(
        () =>
          target.run({
            type: "portability.import",
            scope: "pessoal",
            file,
            previewToken: p.previewToken,
          }),
        code("VERSION_CONFLICT"),
      );
      const after = await target.read<ExportFile>({ view: "export" });
      assert.deepEqual(after.data, before.data);
      const collision = await target.read<PortabilityPreview>({
        view: "portabilityPreview",
        file,
      });
      assert.equal(collision.canImport, false);
      assert.ok(collision.errors.some((e) => /integridade/.test(e.message)));
    } finally {
      await source.close();
      await target.close();
    }
  });
  it("trash preview checks dependencies and stale versions, restores original identity without activating deleted parents", async () => {
    const h = await fixture();
    try {
      const project = (
        await h.run({
          type: "project.create",
          scope: "pessoal",
          name: "Projeto lixeira",
          outcome: "Recuperar",
        })
      ).receipt.entityId;
      const task = (
        await h.run({
          type: "task.create",
          scope: "pessoal",
          projectId: project,
          title: "Recuperar tarefa",
          dueDate: "2026-12-15",
        })
      ).receipt.entityId;
      await h.run({
        type: "task.delete",
        scope: "pessoal",
        taskId: task,
        expectedVersion: 1,
      });
      await h.run({
        type: "project.delete",
        scope: "pessoal",
        projectId: project,
        expectedVersion: 1,
      });
      const trash = await h.read<TrashPage>({
        view: "portabilityTrash",
        limit: 1,
      });
      assert.equal(trash.total, 2);
      assert.equal(trash.items.length, 1);
      assert.equal(trash.nextOffset, 1);
      const blocked = await h.read<TrashRestorePreview>({
        view: "portabilityRestorePreview",
        table: "tasks",
        id: task,
      });
      assert.equal(blocked.canRestore, false);
      assert.match(blocked.problems.join(" "), /projects/);
      const parent = await h.read<TrashRestorePreview>({
        view: "portabilityRestorePreview",
        table: "projects",
        id: project,
      });
      assert.equal(parent.canRestore, true);
      await h.run({
        type: "portability.restore",
        scope: "pessoal",
        table: "projects",
        id: project,
        expectedVersion: 2,
        previewToken: parent.previewToken,
      });
      await assert.rejects(
        () =>
          h.run({
            type: "portability.restore",
            scope: "pessoal",
            table: "tasks",
            id: task,
            expectedVersion: 2,
            previewToken: blocked.previewToken,
          }),
        code("VERSION_CONFLICT"),
      );
      const child = await h.read<TrashRestorePreview>({
        view: "portabilityRestorePreview",
        table: "tasks",
        id: task,
      });
      assert.equal(child.canRestore, true);
      const operation = randomUUID();
      const command: Command = {
        type: "portability.restore",
        scope: "pessoal",
        table: "tasks",
        id: task,
        expectedVersion: 2,
        previewToken: child.previewToken,
      };
      await h.run(command, operation);
      assert.equal((await h.run(command, operation)).receipt.replayed, true);
      const state = await h.store.getState(h.store.owner.id, "pessoal");
      assert.equal(state.tasks[0].id, task);
      assert.equal(state.tasks[0].version, 3);
      assert.equal(state.tasks[0].projectId, project);
      assert.equal(
        (await h.read<TrashPage>({ view: "portabilityTrash" })).total,
        0,
      );
    } finally {
      await h.close();
    }
  });
  it("restores a cascaded task tree with its hierarchy and dependencies intact", async () => {
    const h = await fixture();
    try {
      const project = (
        await h.run({
          type: "project.create",
          scope: "pessoal",
          name: "Projeto com árvore recuperável",
          outcome: "Preservar vínculos",
        })
      ).receipt.entityId;
      const parent = (
        await h.run({
          type: "task.create",
          scope: "pessoal",
          projectId: project,
          title: "Tarefa principal",
        })
      ).receipt.entityId;
      const child = (
        await h.run({
          type: "task.create",
          scope: "pessoal",
          projectId: project,
          parentTaskId: parent,
          title: "Subtarefa A",
        })
      ).receipt.entityId;
      const dependentChild = (
        await h.run({
          type: "task.create",
          scope: "pessoal",
          projectId: project,
          parentTaskId: parent,
          dependencyIds: [child],
          title: "Subtarefa dependente",
        })
      ).receipt.entityId;

      await h.run({
        type: "task.delete",
        scope: "pessoal",
        taskId: parent,
        expectedVersion: 1,
        cascade: true,
      });

      const rowsBefore = await h.store.executeAtomic(
        h.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => ({
          tasks: (
            await tx.query<{ id: string; parent_task_id: string | null; deleted_at: string | null }>(
              "SELECT id,parent_task_id,deleted_at FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[]) ORDER BY id",
              [h.store.owner.id, "pessoal", [parent, child, dependentChild]],
            )
          ).rows,
          dependencies: (
            await tx.query<{ task_id: string; depends_on_id: string }>(
              "SELECT task_id,depends_on_id FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) ORDER BY task_id,depends_on_id",
              [h.store.owner.id, "pessoal", [parent, child, dependentChild]],
            )
          ).rows,
        }),
      );
      assert.deepEqual(
        rowsBefore.tasks.map((task) => [task.id, task.parent_task_id]),
        [
          [parent, null],
          [child, parent],
          [dependentChild, parent],
        ].sort(([a], [b]) => String(a).localeCompare(String(b))),
      );
      assert.deepEqual(rowsBefore.dependencies, [
        { task_id: dependentChild, depends_on_id: child },
      ]);
      assert.ok(rowsBefore.tasks.every((task) => task.deleted_at));

      const trash = await h.read<TrashPage>({ view: "portabilityTrash" });
      const trashedTasks = [parent, child, dependentChild].map((id) => {
        const item = trash.items.find((entry) => entry.table === "tasks" && entry.id === id);
        assert.ok(item, `Tarefa ${id} deve estar na lixeira`);
        return item;
      });
      const blockedChild = await h.read<TrashRestorePreview>({
        view: "portabilityRestorePreview",
        table: "tasks",
        id: child,
      });
      assert.equal(blockedChild.canRestore, false);
      const beforeFailedRestore = await h.read<ExportFile>({ view: "export" });
      await assert.rejects(
        () =>
          h.run({
            type: "portability.restore",
            scope: "pessoal",
            table: "tasks",
            id: child,
            expectedVersion: trashedTasks.find((item) => item.id === child)!.version,
            previewToken: blockedChild.previewToken,
          }),
        code("DEPENDENCY_CONFLICT"),
      );
      assert.deepEqual(
        (await h.read<ExportFile>({ view: "export" })).data,
        beforeFailedRestore.data,
      );
      const rowsAfterFailedRestore = await h.store.executeAtomic(
        h.store.owner.id,
        { source: "user", actorId: "test" },
        async (_run, tx) => ({
          tasks: (
            await tx.query<{ id: string; parent_task_id: string | null; deleted_at: string | null }>(
              "SELECT id,parent_task_id,deleted_at FROM tasks WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[]) ORDER BY id",
              [h.store.owner.id, "pessoal", [parent, child, dependentChild]],
            )
          ).rows,
          dependencies: (
            await tx.query<{ task_id: string; depends_on_id: string }>(
              "SELECT task_id,depends_on_id FROM task_dependencies WHERE owner_id=$1 AND scope=$2 AND task_id=ANY($3::uuid[]) ORDER BY task_id,depends_on_id",
              [h.store.owner.id, "pessoal", [parent, child, dependentChild]],
            )
          ).rows,
        }),
      );
      assert.deepEqual(rowsAfterFailedRestore, rowsBefore);

      for (const id of [parent, child, dependentChild]) {
        const preview = await h.read<TrashRestorePreview>({
          view: "portabilityRestorePreview",
          table: "tasks",
          id,
        });
        assert.equal(preview.canRestore, true, preview.problems.join(" "));
        const version = trashedTasks.find((item) => item.id === id)!.version;
        await h.run({
          type: "portability.restore",
          scope: "pessoal",
          table: "tasks",
          id,
          expectedVersion: version,
          previewToken: preview.previewToken,
        });
      }

      await h.reopen();
      const restored = await h.store.getState(h.store.owner.id, "pessoal");
      const restoredParent = restored.tasks.find((task) => task.id === parent);
      const restoredChild = restored.tasks.find((task) => task.id === child);
      const restoredDependent = restored.tasks.find((task) => task.id === dependentChild);
      assert.ok(restoredParent);
      assert.equal(restoredChild?.parentTaskId, parent);
      assert.equal(restoredDependent?.parentTaskId, parent);
      assert.deepEqual(restoredDependent?.dependencyIds, [child]);
      assert.equal((await h.read<TrashPage>({ view: "portabilityTrash" })).total, 0);
    } finally {
      await h.close();
    }
  });
  it("does not expose import or trash reads to an agent without explicit export grants", async () => {
    const h = await fixture();
    try {
      for (const path of [
        "/api/v1/portability/trash",
        "/api/v1/portability/import/preview",
      ]) {
        await assert.rejects(
          () =>
            settingsRoute(
              {
                url: new URL(`http://localhost${path}`),
                request: {
                  method: path.endsWith("/trash") ? "GET" : "POST",
                  headers: {},
                } as never,
                store: h.store,
                actor: { source: "dot", actorId: "agent:dot" },
                readJson: async () => ({ file: {} }),
              },
              "pessoal",
            ),
          code("FORBIDDEN_ACTION"),
        );
      }
    } finally {
      await h.close();
    }
  });
  it("restores a deleted completion through the canonical task state engine, previews impact and blocks incomplete checklists", async () => {
    const h = await fixture();
    try {
      const task = (
        await h.run({
          type: "task.create",
          scope: "pessoal",
          projectId: null,
          title: "Conclusão histórica",
          dueDate: "2026-12-15",
        })
      ).receipt.entityId;
      const complete = await h.run({
        type: "task.progress",
        scope: "pessoal",
        taskId: task,
        expectedVersion: 1,
        kind: "complete",
        note: "Concluí com evidência",
      });
      const activity = complete.receipt.activityId!;
      await h.run({
        type: "activity.delete",
        scope: "pessoal",
        activityId: activity,
        expectedVersion: 1,
      });
      let state = await h.store.getState(h.store.owner.id, "pessoal");
      assert.notEqual(state.tasks[0].status, "completed");
      const version = state.tasks[0].version;
      await h.run({
        type: "checklist.create",
        scope: "pessoal",
        taskId: task,
        expectedVersion: version,
        text: "Passo novo pendente",
        required: true,
      });
      const blocked = await h.read<TrashRestorePreview>({
        view: "portabilityRestorePreview",
        table: "task_activity",
        id: activity,
      });
      assert.equal(blocked.canRestore, false);
      state = await h.store.getState(h.store.owner.id, "pessoal");
      const item = state.checklist[0];
      await h.run({
        type: "checklist.update",
        scope: "pessoal",
        taskId: task,
        itemId: item.id,
        expectedVersion: state.tasks[0].version,
        text: item.text,
        done: true,
      });
      const preview = await h.read<TrashRestorePreview>({
        view: "portabilityRestorePreview",
        table: "task_activity",
        id: activity,
      });
      assert.equal(preview.canRestore, true);
      assert.equal(preview.taskEffect?.status, "completed");
      assert.notEqual(
        (await h.store.getState(h.store.owner.id, "pessoal")).tasks[0].status,
        "completed",
      );
      await h.run({
        type: "portability.restore",
        scope: "pessoal",
        table: "task_activity",
        id: activity,
        expectedVersion: 2,
        previewToken: preview.previewToken,
      });
      state = await h.store.getState(h.store.owner.id, "pessoal");
      assert.equal(state.tasks[0].status, "completed");
      assert.equal(state.activities.length, 1);
      assert.equal(state.activities[0].id, activity);
      assert.equal(state.activities[0].note, "Concluí com evidência");
    } finally {
      await h.close();
    }
  });
  it("validates logical study references in addition to foreign keys", async () => {
    const source = await fixture();
    const target = await fixture();
    try {
      await graph(source);
      const file = await source.read<ExportFile>({ view: "export" });
      const broken = rewrite(file, (f) => {
        const row = f.data.study_sessions[0] as Record<string, unknown>;
        row.data = { ...(row.data as object), activityIds: [randomUUID()] };
      });
      const preview = await target.read<PortabilityPreview>({
        view: "portabilityPreview",
        file: broken,
      });
      assert.equal(preview.canImport, false);
      assert.match(
        preview.errors.map((e) => e.message).join(" "),
        /study_activities/,
      );
      assert.equal(
        (await target.store.getState(target.store.owner.id, "pessoal")).tasks
          .length,
        0,
      );
    } finally {
      await source.close();
      await target.close();
    }
  });
  it("preserves new module definitions and editor idempotency metadata without credentials", () => {
    assert.equal(exportModule("goals"), "goals");
    assert.equal(exportModule("automation_rules"), "automations");
    assert.equal(exportTableAllowed("entity_editor_receipts", "pessoal"), true);
    assert.equal(exportColumnAllowed("request_hash", "text"), true);
    assert.equal(exportColumnAllowed("result", "jsonb"), true);
    assert.equal(exportTableAllowed("agent_credentials", "pessoal"), false);
  });
  it("rejects restoring a project relation when later edits would create a cycle", async () => {
    const h = await fixture();
    try {
      const create = async (name: string) =>
        (
          await h.run({
            type: "project.create",
            scope: "pessoal",
            name,
            outcome: "Recuperação consistente",
          })
        ).receipt.entityId;
      const a = await create("Projeto A"),
        b = await create("Projeto B");
      const relation = (
        await h.run({
          type: "project.relation.create",
          scope: "pessoal",
          projectId: a,
          expectedVersion: 1,
          toProjectId: b,
          relationType: "depends_on",
        })
      ).receipt.entityId;
      await h.run({
        type: "project.relation.delete",
        scope: "pessoal",
        relationId: relation,
        expectedVersion: 1,
      });
      const state = await h.store.getState(h.store.owner.id, "pessoal");
      await h.run({
        type: "project.relation.create",
        scope: "pessoal",
        projectId: b,
        expectedVersion: state.projects.find((p) => p.id === b)!.version,
        toProjectId: a,
        relationType: "depends_on",
      });
      const preview = await h.read<TrashRestorePreview>({
        view: "portabilityRestorePreview",
        table: "project_relations",
        id: relation,
      });
      assert.equal(preview.canRestore, false);
      assert.match(preview.problems.join(" "), /ciclo/i);
    } finally {
      await h.close();
    }
  });
  it("serves authenticated preview/import/restore with CSRF, exact envelopes, idempotency and the dedicated larger import body limit", async () => {
    const source = await fixture();
    const target = await fixture();
    const server = createServer();
    try {
      await source.run({
        type: "project.create",
        scope: "pessoal",
        name: "Via REST",
        outcome: "Confirmar contrato",
      });
      const file = await source.read<ExportFile>({ view: "export" });
      file.manifest.canonicalization += " ".repeat(550_000);
      server.on(
        "request",
        createRequestHandler(
          { store: target.store },
          { localPort: () => (server.address() as AddressInfo).port },
        ),
      );
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const session = await fetch(`${base}/api/session`);
      const cookie = session.headers.get("set-cookie")!.split(";")[0];
      const { csrfToken } = (await session.json()) as { csrfToken: string };
      const headers = {
        "content-type": "application/json",
        cookie,
        origin: "http://127.0.0.1:8761",
        "x-csrf-token": csrfToken,
      };
      const previewResponse = await fetch(
        `${base}/api/v1/portability/import/preview?scope=pessoal`,
        { method: "POST", headers, body: JSON.stringify({ file }) },
      );
      assert.equal(previewResponse.status, 200);
      const preview = (await previewResponse.json()) as PortabilityPreview;
      assert.equal(preview.canImport, true);
      assert.equal(typeof preview.previewToken, "string");
      const operation = randomUUID();
      const init = {
        method: "POST",
        headers: { ...headers, "idempotency-key": operation },
        body: JSON.stringify({ file, previewToken: preview.previewToken }),
      };
      const imported = await fetch(
        `${base}/api/v1/portability/import?scope=pessoal`,
        init,
      );
      assert.equal(imported.status, 201);
      const repeated = await fetch(
        `${base}/api/v1/portability/import?scope=pessoal`,
        init,
      );
      assert.equal(repeated.status, 200);
      assert.equal(
        ((await repeated.json()) as { receipt: { replayed: boolean } }).receipt
          .replayed,
        true,
      );
      const noExport = await issueDotCredentialScoped(target.store, {
        scopes: ["pessoal", "profissional"],
        grants: ["tasks:read"],
      });
      const denied = await fetch(
        `${base}/api/v1/portability/trash?scope=pessoal`,
        { headers: { authorization: `Bearer ${noExport.token}` } },
      );
      assert.equal(denied.status, 403);
      const deniedImport = await fetch(
        `${base}/api/v1/portability/import/preview?scope=pessoal`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${noExport.token}`,
          },
          body: JSON.stringify({ file }),
        },
      );
      assert.equal(deniedImport.status, 403);
      const all = await issueDotCredentialScoped(target.store, {
        scopes: ["pessoal", "profissional"],
        grants: ["*:*"],
      });
      const deniedApply = await fetch(
        `${base}/api/v1/portability/import?scope=pessoal`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${all.token}`,
            "idempotency-key": randomUUID(),
          },
          body: JSON.stringify({ file, previewToken: "fake" }),
        },
      );
      assert.equal(deniedApply.status, 403);
      const csrf = await fetch(
        `${base}/api/v1/portability/import/preview?scope=pessoal`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie,
            origin: "http://127.0.0.1:8761",
          },
          body: JSON.stringify({ file }),
        },
      );
      assert.equal(csrf.status, 403);
      const project = (
        await target.store.getState(target.store.owner.id, "pessoal")
      ).projects[0];
      await target.run({
        type: "project.delete",
        scope: "pessoal",
        projectId: project.id,
        expectedVersion: project.version,
      });
      const restoreResponse = await fetch(
        `${base}/api/v1/portability/restore/preview?scope=pessoal`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ table: "projects", id: project.id }),
        },
      );
      assert.equal(restoreResponse.status, 200);
      const restore = (await restoreResponse.json()) as TrashRestorePreview;
      assert.equal(restore.canRestore, true);
      const restored = await fetch(
        `${base}/api/v1/portability/restore?scope=pessoal`,
        {
          method: "POST",
          headers: {
            ...headers,
            "idempotency-key": randomUUID(),
            "if-match": `"${restore.item.version}"`,
          },
          body: JSON.stringify({
            table: "projects",
            id: project.id,
            previewToken: restore.previewToken,
          }),
        },
      );
      assert.equal(restored.status, 201);
    } finally {
      if (server.listening)
        await new Promise<void>((resolve) => server.close(() => resolve()));
      await source.close();
      await target.close();
    }
  });
});
