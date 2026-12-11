import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { ApiIdentity } from "@imperador/contracts";
import {
  ACTIVE_OPERATION_DEFINITIONS,
  buildApiIdentity,
} from "../src/v1/discovery";
import { WORKSPACE_READ_REQUIREMENTS } from "../src/v1/agent-authz";
import {
  issueDotCredentialScoped,
  revokeDotCredentialScoped,
} from "../src/v1/agent-credentials";
import { createRequestHandler } from "../src/v1/app";
import { handleMcpRequest } from "../src/v1/mcp";
import { createStore } from "../src/v1/store";

it("V2 descoberta distingue operações humanas, grants compostos, âmbito e ausência de credencial", () => {
  const actor = {
    source: "dot",
    actorId: "agent:dot",
    credentialId: randomUUID(),
  } as const;
  const identity = (grants: string[] | null) =>
    buildApiIdentity({
      ownerId: randomUUID(),
      actor,
      mode: "local",
      timeZone: {
        effective: "Europe/Paris",
        source: "owner_settings",
        defaultTimeZone: "America/Sao_Paulo",
        ownerSettingsTimeZone: "Europe/Paris",
        schedulingPolicyTimeZone: null,
      },
      grants:
        grants === null
          ? null
          : {
              credentialId: actor.credentialId,
              scopes: ["pessoal"],
              grants,
              expiresAt: null,
              revokedAt: null,
            },
    });
  const wide = identity(["*:*"]);
  assert.equal(
    new Set(wide.operations.map((op) => op.id)).size,
    wide.operations.length,
  );
  const operation = (result: ApiIdentity, id: string) => {
    const found = result.operations.find((op) => op.id === id);
    assert.ok(found, id);
    return found;
  };
  for (const definition of ACTIVE_OPERATION_DEFINITIONS.filter(
    (op) => op.humanOnly,
  )) {
    assert.equal(
      operation(wide, definition.id).allowedByScope.pessoal,
      false,
      definition.id,
    );
  }
  assert.equal(
    wide.modules.find((m) => m.id === "export")!.availableToCaller.pessoal,
    true,
  );
  assert.equal(
    operation(wide, "export.read").allowedByScope.pessoal,
    false,
  );
  assert.equal(
    operation(wide, "export.import.apply").allowedByScope.pessoal,
    false,
  );
  assert.equal(
    operation(wide, "export.restore.apply").allowedByScope.pessoal,
    false,
  );
  assert.equal(
    operation(wide, "studies.advanced.read").allowedByScope.pessoal,
    true,
  );
  assert.equal(
    operation(wide, "studies.advanced.read").allowedByScope.profissional,
    false,
  );
  assert.equal(
    operation(identity(["tasks:read", "tasks:update"]), "calendar.task.preview")
      .allowedByScope.pessoal,
    false,
  );
  assert.equal(
    operation(
      identity(["tasks:read", "tasks:update", "calendar:read"]),
      "calendar.task.preview",
    ).allowedByScope.pessoal,
    true,
  );
  assert.equal(
    operation(identity(["calendar:read"]), "calendar.event.create.preview")
      .allowedByScope.pessoal,
    false,
  );
  assert.equal(
    operation(
      identity(["calendar:read", "calendar:create"]),
      "calendar.event.create.preview",
    ).allowedByScope.pessoal,
    true,
  );
  assert.equal(
    operation(identity(["tasks:read"]), "workspace.read").allowedByScope
      .pessoal,
    false,
  );
  const missing = identity(null);
  assert.equal(missing.permissions.fullAccess, false);
  assert.deepEqual(missing.permissions.grants, []);
  assert.equal(
    operation(missing, "tasks.create").allowedByScope.pessoal,
    false,
  );
});

it("V2 estado agregado exige todos os grants em REST e MCP; descoberta e sessão humana refletem as rotas reais", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-discovery-"));
  const store = await createStore({ dataDir: dir }),
    server = createServer();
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
  const read = (path: string, token?: string) =>
    fetch(base + path, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  const rpc = (token: string, name: string) =>
    fetch(base + "/api/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: { scope: "pessoal" } },
      }),
    }).then((r) => r.json()) as Promise<{
      result?: { isError?: boolean; content: Array<{ text: string }> };
    }>;
  try {
    const taskReader = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["tasks:read"],
    });
    const aggregate = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: WORKSPACE_READ_REQUIREMENTS.map((r) => `${r.module}:${r.action}`),
    });
    const wide = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["*:*"],
    });
    const listed = (await (
      await fetch(base + "/api/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${wide.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      })
    ).json()) as { result: { tools: Array<{ name: string }> } };
    const implementedTools = new Set(
      listed.result.tools.map((tool) => tool.name),
    );
    const discoveredTools = new Set(
      ACTIVE_OPERATION_DEFINITIONS.flatMap((op) =>
        op.mcpTool ? [op.mcpTool] : [],
      ),
    );
    for (const name of discoveredTools)
      assert.ok(
        implementedTools.has(name),
        `Catálogo não pode inventar ferramenta: ${name}`,
      );
    // O executor genérico escolhe sua autorização pelo comando; as capacidades anunciam operações concretas.
    for (const name of implementedTools)
      if (name !== "imperador_execute_command")
        assert.ok(
          discoveredTools.has(name),
          `Ferramenta sem descoberta: ${name}`,
        );
    const path = "/api/state?scope=pessoal";
    assert.equal((await read(path)).status, 401);
    assert.equal((await read(path, taskReader.token)).status, 403);
    assert.equal(
      (await rpc(taskReader.token, "imperador_get_workspace")).result?.isError,
      true,
    );
    assert.equal((await read(path, aggregate.token)).status, 200);
    assert.notEqual(
      (await rpc(aggregate.token, "imperador_get_workspace")).result?.isError,
      true,
    );
    assert.equal(
      (await read("/api/state?scope=profissional", aggregate.token)).status,
      403,
    );
    const rest = (await (
      await read("/api/v1/identity", aggregate.token)
    ).json()) as ApiIdentity;
    const mcp = JSON.parse(
      (await rpc(aggregate.token, "imperador_get_identity")).result!.content[0]
        .text,
    ) as ApiIdentity;
    assert.deepEqual(mcp.operations, rest.operations);
    const session = await read("/api/session");
    const cookie = session.headers.get("set-cookie")!.split(";")[0];
    const minimalReader = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["projects:read"],
    });
    for (const route of [
      "/goals",
      "/weekly-review",
      "/automations",
      "/treatments",
      "/portability/trash",
    ]) {
      assert.equal(
        (await read(`/api/v1${route}?scope=pessoal`, minimalReader.token)).status,
        403,
        route,
      );
      assert.equal(
        (await read(`/api/v1${route}?scope=pessoal`, wide.token)).status,
        200,
        route,
      );
      assert.equal(
        (await read(`/api/v1${route}?scope=profissional`, wide.token)).status,
        403,
        route,
      );
      assert.equal(
        (
          await fetch(`${base}/api/v1${route}?scope=pessoal`, {
            headers: { cookie },
          })
        ).status,
        200,
        route,
      );
    }
    assert.equal(
      (await read("/api/v1/export?scope=pessoal", wide.token)).status,
      403,
    );
    const human = (await (
      await fetch(base + "/api/v1/identity", { headers: { cookie } })
    ).json()) as ApiIdentity;
    for (const definition of ACTIVE_OPERATION_DEFINITIONS.filter(
      (op) => op.humanOnly,
    ))
      assert.equal(
        human.operations.find((op) => op.id === definition.id)!.allowedByScope
          .pessoal,
        true,
        definition.id,
      );
    await revokeDotCredentialScoped(
      store,
      aggregate.credential.id,
      "Teste sintético",
    );
    assert.equal((await read(path, aggregate.token)).status, 401);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
