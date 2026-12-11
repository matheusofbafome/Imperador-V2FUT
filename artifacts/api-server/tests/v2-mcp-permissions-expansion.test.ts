import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { ApiIdentity } from "@imperador/contracts";
import { grantAuthorized } from "../src/v1/agent-authz";
import {
  AGENT_PERMISSION_PROFILES,
  issueDotCredentialScoped,
  revokeDotCredentialScoped,
} from "../src/v1/agent-credentials";
import { createRequestHandler } from "../src/v1/app";
import { handleMcpRequest } from "../src/v1/mcp";
import { createStore } from "../src/v1/store";

it("V2.5 autorização granular suporta preview/archive/restore/execute, op:<id> e !op:<id>", () => {
  // read allows preview, not update
  assert.equal(grantAuthorized(["tasks:read"], ["pessoal"], "pessoal", "tasks", "preview"), true);
  assert.equal(grantAuthorized(["tasks:read"], ["pessoal"], "pessoal", "tasks", "update"), false);
  // scope isolation
  assert.equal(grantAuthorized(["*:*"], ["pessoal"], "profissional", "tasks", "read"), false);
  // explicit per-operation allow
  assert.equal(
    grantAuthorized(["op:tasks.treatment.queue"], ["pessoal"], "pessoal", "tasks", "read", "tasks.treatment.queue"),
    true,
  );
  assert.equal(
    grantAuthorized(["op:tasks.treatment.queue"], ["pessoal"], "pessoal", "tasks", "read", "tasks.treatment.history"),
    false,
  );
  // explicit deny overrides wildcard (including wildcard deny !*:delete / !*:*)
  assert.equal(
    grantAuthorized(["*:*", "!op:tasks.delete"], ["pessoal"], "pessoal", "tasks", "delete", "tasks.delete"),
    false,
  );
  assert.equal(
    grantAuthorized(["*:*", "!*:delete"], ["pessoal"], "pessoal", "projects", "delete"),
    false,
  );
  assert.equal(
    grantAuthorized(["*:*", "!*:*"], ["pessoal"], "pessoal", "tasks", "read"),
    false,
  );
  assert.equal(
    grantAuthorized(["*:*", "!op:tasks.delete"], ["pessoal"], "pessoal", "tasks", "create", "tasks.create"),
    true,
  );
  // sensitive & export hierarchies
  assert.equal(grantAuthorized(["settings:sensitive"], ["pessoal"], "pessoal", "settings", "read"), true);
  assert.equal(grantAuthorized(["settings:sensitive"], ["pessoal"], "pessoal", "settings", "preview"), true);
  assert.equal(grantAuthorized(["settings:read"], ["pessoal"], "pessoal", "settings", "update"), false);
  assert.equal(grantAuthorized(["export:read"], ["pessoal"], "pessoal", "export", "preview"), true);
  assert.equal(grantAuthorized(["export:read"], ["pessoal"], "pessoal", "export", "export"), false);
});

it("V2.5 MCP expandido: jornadas autorizadas, bloqueio sem grant, governança sanitizada, edição pelo proprietário e zero autoelevação", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-mcp-v25-"));
  const now = new Date("2026-12-11T10:00:00Z");
  const store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const server = createServer();
  const handler = createRequestHandler(
    { store },
    { localPort: () => (server.address() as AddressInfo).port },
  );
  server.on("request", (req, res) => {
    if (req.url === "/api/mcp") void handleMcpRequest(req, res, store);
    else void handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const mcpCall = async (token: string, name: string, args: Record<string, unknown> = {}) => {
    const res = await fetch(`${base}/api/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const json = (await res.json()) as {
      result?: { isError?: boolean; content: Array<{ text: string }> };
      error?: { code: number; message: string };
    };
    return {
      status: res.status,
      isError: Boolean(json.result?.isError || json.error),
      body: json.result?.content?.[0]?.text ? JSON.parse(json.result.content[0].text) : json.error,
    };
  };

  try {
    // Seed synthetic data in both scopes as owner (including scheduling policy for day-plan proposal)
    await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: {
        type: "schedulingPolicy.save",
        scope: "pessoal",
        expectedVersion: 0,
        policy: {
          timezone: "Europe/Paris",
          restDays: [0],
          planningStart: "08:00",
          planningEnd: "20:00",
          workWindowStart: "09:00",
          workWindowEnd: "18:00",
          workMinutes: 360,
          breakMinutes: 60,
          restDayExceptions: [],
        },
      },
    });
    const personalProject = await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: { type: "project.create", scope: "pessoal", name: "Projeto Pessoal V25" },
    });
    const profProject = await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: { type: "project.create", scope: "profissional", name: "Projeto Profissional Sigiloso" },
    });
    const personalTask = await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: {
        type: "task.create",
        scope: "pessoal",
        projectId: personalProject.receipt.entityId,
        title: "Tarefa para tratamento diário",
        dueDate: "2026-12-10",
      },
    });
    const deletedTask = await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: {
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Tarefa para lixeira",
      },
    });
    await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: {
        type: "task.delete",
        scope: "pessoal",
        taskId: deletedTask.receipt.entityId,
        expectedVersion: 1,
      },
    });

    // 1. Reader profile (pessoal only)
    const readerProfile = AGENT_PERMISSION_PROFILES.find((p) => p.id === "leitor_operacional")!;
    const reader = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: readerProfile.grants,
    });

    // Identity & deniedReasonByScope
    const idRes = await mcpCall(reader.token, "imperador_get_identity");
    assert.equal(idRes.isError, false);
    const identity = idRes.body as ApiIdentity;
    const treatQueueOp = identity.operations.find((o) => o.id === "tasks.treatment.queue")!;
    assert.equal(treatQueueOp.allowedByScope.pessoal, true);
    assert.equal(treatQueueOp.allowedByScope.profissional, false);
    assert.equal(treatQueueOp.deniedReasonByScope?.profissional, "scope_not_granted");
    const exportReadOp = identity.operations.find((o) => o.id === "export.read")!;
    assert.equal(exportReadOp.allowedByScope.pessoal, false);
    assert.equal(exportReadOp.deniedReasonByScope?.pessoal, "owner_only");

    // Typed command catalog
    const cmdCatalog = await mcpCall(reader.token, "imperador_list_commands", { module: "tasks" });
    assert.equal(cmdCatalog.isError, false);
    assert.ok(Array.isArray(cmdCatalog.body.commands));
    assert.ok(cmdCatalog.body.commands.some((c: { type: string }) => c.type === "treatment.save"));

    // Read-only operational calls succeed in pessoal and fail in profissional
    for (const [tool, args] of [
      ["imperador_get_treatment_queue", { scope: "pessoal" }],
      ["imperador_get_goals", { scope: "pessoal" }],
      ["imperador_get_weekly_review", { scope: "pessoal" }],
      ["imperador_get_automations", { scope: "pessoal" }],
      ["imperador_get_day_plan_proposal", { scope: "pessoal" }],
      ["imperador_get_day_replan_history", { scope: "pessoal" }],
      ["imperador_get_project_templates", { scope: "pessoal" }],
      ["imperador_get_advanced_studies", {}],
    ] as const) {
      const r = await mcpCall(reader.token, tool, args);
      assert.equal(r.isError, false, `${tool}: ${JSON.stringify(r.body)}`);
    }
    assert.equal((await mcpCall(reader.token, "imperador_get_treatment_queue", { scope: "profissional" })).isError, true);

    // Reader cannot write treatment, goals, automations, or read trash (no export:read)
    assert.equal(
      (
        await mcpCall(reader.token, "imperador_save_treatment", {
          scope: "pessoal",
          taskId: personalTask.receipt.entityId,
          date: "2026-12-11",
          expectedVersion: 0,
          taskVersion: 1,
          status: "treated",
          notes: { context: "revisado", nextStep: "seguir", obstacle: "", decision: "manter" },
          confirmed: true,
        })
      ).isError,
      true,
    );
    assert.equal((await mcpCall(reader.token, "imperador_get_trash", { scope: "pessoal" })).isError, true);

    // Sanitized governance: never exposes token, never leaks profissional project to pessoal-only reader
    const govRes = await mcpCall(reader.token, "imperador_get_agent_governance");
    assert.equal(govRes.isError, false);
    const govText = JSON.stringify(govRes.body);
    assert.equal(govText.includes(reader.token), false);
    assert.equal(govText.includes("Projeto Pessoal V25"), true);
    assert.equal(govText.includes("Projeto Profissional Sigiloso"), false);
    assert.ok(profProject.receipt.entityId);

    // 2. Full operator profile
    const operatorProfile = AGENT_PERMISSION_PROFILES.find((p) => p.id === "operador_completo")!;
    const operator = await issueDotCredentialScoped(store, {
      scopes: ["pessoal", "profissional"],
      grants: operatorProfile.grants,
    });

    // Save treatment with idempotency replay
    const treatOpId = randomUUID();
    const validNotes = {
      observation: "Tarefa revisada no tratamento diário",
      blockers: "",
      decision: "Manter no foco de hoje",
      evidence: "",
      nextStep: "Executar bloco inicial",
      result: "",
    };
    const treatSave1 = await mcpCall(operator.token, "imperador_save_treatment", {
      scope: "pessoal",
      taskId: personalTask.receipt.entityId,
      date: "2026-12-11",
      expectedVersion: 0,
      taskVersion: 1,
      status: "treated",
      notes: validNotes,
      confirmed: true,
      operationId: treatOpId,
    });
    assert.equal(treatSave1.isError, false, JSON.stringify(treatSave1.body));
    assert.equal(treatSave1.body.receipt.replayed, false);
    const treatSave2 = await mcpCall(operator.token, "imperador_save_treatment", {
      scope: "pessoal",
      taskId: personalTask.receipt.entityId,
      date: "2026-12-11",
      expectedVersion: 0,
      taskVersion: 1,
      status: "treated",
      notes: validNotes,
      confirmed: true,
      operationId: treatOpId,
    });
    assert.equal(treatSave2.isError, false, JSON.stringify(treatSave2.body));
    assert.equal(treatSave2.body.receipt.replayed, true);

    // Trash & restore preview work for operator, but restore apply is ALWAYS owner-only
    const trashRes = await mcpCall(operator.token, "imperador_get_trash", { scope: "pessoal" });
    assert.equal(trashRes.isError, false);
    assert.ok(Array.isArray(trashRes.body.items) && trashRes.body.items.length >= 1);
    const restorePreview = await mcpCall(operator.token, "imperador_preview_restore", {
      scope: "pessoal",
      table: "tasks",
      id: deletedTask.receipt.entityId,
    });
    assert.equal(restorePreview.isError, false);
    const restoreApplyDenied = await mcpCall(operator.token, "imperador_execute_command", {
      command: {
        type: "portability.restore",
        scope: "pessoal",
        table: "tasks",
        id: deletedTask.receipt.entityId,
        expectedVersion: 2,
        previewToken: restorePreview.body.previewToken ?? "token",
      },
    });
    assert.equal(restoreApplyDenied.isError, true);

    // Zero self-elevation: agent cannot grant itself project consent or edit credentials
    const selfConsent = await mcpCall(operator.token, "imperador_execute_command", {
      command: {
        type: "projectDevelopment.access",
        scope: "pessoal",
        projectId: personalProject.receipt.entityId,
        expectedVersion: 0,
        read: true,
        write: true,
        confirmed: true,
      },
    });
    assert.equal(selfConsent.isError, true);
    const selfPatch = await fetch(
      `${base}/api/agents/dot/credentials/${operator.credential.id}/grants`,
      {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${operator.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ scopes: ["pessoal", "profissional"], grants: ["*:*"] }),
      },
    );
    assert.equal(selfPatch.status, 403);

    // 3. Owner updates reader credential grants via PATCH and change takes effect immediately
    const sessRes = await fetch(`${base}/api/session`);
    const cookie = sessRes.headers.get("set-cookie")!.split(";")[0];
    const sessBody = (await sessRes.json()) as { csrfToken: string };
    const ownerPatch = await fetch(
      `${base}/api/agents/dot/credentials/${reader.credential.id}/grants`,
      {
        method: "PATCH",
        headers: {
          cookie,
          origin: "http://127.0.0.1:8761",
          "x-csrf-token": sessBody.csrfToken,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          scopes: ["pessoal"],
          grants: [...readerProfile.grants, "export:read", "!op:tasks.treatment.queue"],
          note: "Liberado lixeira e bloqueado tratamento",
        }),
      },
    );
    assert.equal(ownerPatch.status, 200);
    // Reader now CAN read trash, and CANNOT read treatment queue due to !op:tasks.treatment.queue
    assert.equal((await mcpCall(reader.token, "imperador_get_trash", { scope: "pessoal" })).isError, false);
    assert.equal((await mcpCall(reader.token, "imperador_get_treatment_queue", { scope: "pessoal" })).isError, true);

    // 4. Per-operation allow (op:<id>) and explicit deny (!op:<id>) enforced identically across REST, MCP, and imperador_execute_command
    const opOnly = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["op:tasks.treatment.queue", "op:tasks.treatment.save"],
    });
    assert.equal(
      (await fetch(`${base}/api/v1/treatments?scope=pessoal`, { headers: { authorization: `Bearer ${opOnly.token}` } })).status,
      200,
    );
    assert.equal((await mcpCall(opOnly.token, "imperador_get_treatment_queue", { scope: "pessoal" })).isError, false);
    const taskForOpOnly = await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: { type: "task.create", scope: "pessoal", projectId: null, title: "Tarefa op-only" },
    });
    const opOnlySave = await mcpCall(opOnly.token, "imperador_execute_command", {
      command: {
        type: "treatment.save",
        scope: "pessoal",
        taskId: taskForOpOnly.receipt.entityId,
        date: "2026-12-11",
        expectedVersion: 0,
        taskVersion: 1,
        status: "treated",
        notes: validNotes,
        confirmed: true,
      },
    });
    assert.equal(opOnlySave.isError, false, JSON.stringify(opOnlySave.body));
    // opOnly must NOT be allowed to create tasks
    assert.equal((await mcpCall(opOnly.token, "imperador_create_task", { scope: "pessoal", title: "Proibida" })).isError, true);

    // !op:tasks.delete blocks BOTH dedicated MCP tool AND imperador_execute_command AND POST /api/commands
    const noDelete = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["*:*", "!op:tasks.delete"],
    });
    assert.equal(
      (await mcpCall(noDelete.token, "imperador_delete_or_archive_task", {
        scope: "pessoal",
        taskId: taskForOpOnly.receipt.entityId,
        action: "delete",
      })).isError,
      true,
    );
    assert.equal(
      (await mcpCall(noDelete.token, "imperador_execute_command", {
        command: {
          type: "task.delete",
          scope: "pessoal",
          taskId: taskForOpOnly.receipt.entityId,
          expectedVersion: 1,
        },
      })).isError,
      true,
    );
    const restDeleteDenied = await fetch(`${base}/api/commands`, {
      method: "POST",
      headers: { authorization: `Bearer ${noDelete.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        operationId: randomUUID(),
        command: {
          type: "task.delete",
          scope: "pessoal",
          taskId: taskForOpOnly.receipt.entityId,
          expectedVersion: 1,
        },
      }),
    });
    assert.equal(restDeleteDenied.status, 403);

    // assistente_tatico (has studies:update, NOT studies:archive) cannot archive a study path via imperador_execute_command
    const taticoProfile = AGENT_PERMISSION_PROFILES.find((p) => p.id === "assistente_tatico")!;
    const tatico = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: taticoProfile.grants,
    });
    const studyPathRes = await mcpCall(tatico.token, "imperador_execute_command", {
      command: {
        type: "studyPath.archive",
        scope: "pessoal",
        id: randomUUID(),
        expectedVersion: 1,
      },
    });
    assert.equal(studyPathRes.isError, true);
    assert.equal(studyPathRes.body.code, "FORBIDDEN_ACTION");

    // settings:read (without settings:execute) cannot execute automation.run via imperador_execute_command
    const autoReader = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["settings:read", "settings:preview"],
    });
    const autoRunRes = await mcpCall(autoReader.token, "imperador_execute_command", {
      command: {
        type: "automation.run",
        scope: "pessoal",
        id: randomUUID(),
        expectedVersion: 1,
        fingerprint: "a".repeat(64),
        confirmed: true,
      },
    });
    assert.equal(autoRunRes.isError, true);
    assert.equal(autoRunRes.body.code, "FORBIDDEN_ACTION");

    // 5. Revocation immediately blocks MCP
    await revokeDotCredentialScoped(store, reader.credential.id, "Teste de revogação");
    const afterRevoke = await mcpCall(reader.token, "imperador_get_identity");
    assert.equal(afterRevoke.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
