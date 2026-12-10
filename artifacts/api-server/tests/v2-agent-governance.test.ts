import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createRequestHandler } from "../src/v1/app";
import { handleMcpRequest } from "../src/v1/mcp";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { createStore } from "../src/v1/store";
import { localUser } from "../src/v1/executor";
import {
  applyTaskBatchPreview,
  previewTaskBatch,
} from "../src/v1/task-batch-preview";
import {
  issueDotCredentialScoped,
  revokeDotCredentialScoped,
} from "../src/v1/agent-credentials";
import { readAgentGovernance } from "../src/v1/agent-governance";
import type { Command } from "@imperador/contracts";

it("V2 #24 simula sem persistência, recusa prévia obsoleta e aplica/relê/desfaz sem duplicar lote", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-batch-preview-"));
  const store = await createStore({ dataDir: dir });
  const owner = store.owner.id;
  const run = (command: Command) =>
    store.execute(owner, { operationId: randomUUID(), command });
  try {
    const task = await run({
      type: "task.create",
      scope: "pessoal",
      projectId: null,
      title: "Tarefa do lote",
      dueDate: null,
    });
    const id = task.receipt.entityId;
    const command = {
      type: "task.batch",
      scope: "pessoal",
      items: [{ taskId: id, expectedVersion: 1 }],
      patch: { priority: "high" },
    } as const;
    const before = await store.getState(owner, "pessoal");
    const preview = await previewTaskBatch(store, localUser, command);
    assert.deepEqual(await store.getState(owner, "pessoal"), before);
    assert.equal(preview.changes[0].after?.priority, "high");
    await run({
      type: "task.create",
      scope: "pessoal",
      projectId: null,
      title: "Outra tarefa",
      dueDate: null,
    });
    await assert.rejects(
      applyTaskBatchPreview(store, localUser, {
        ...preview,
        operationId: randomUUID(),
        confirmed: true,
        changes: undefined,
      }),
      { code: "VALIDATION_ERROR" },
    );
    const request = {
      operationId: randomUUID(),
      command,
      revision: preview.revision,
      fingerprint: preview.fingerprint,
      confirmed: true,
    };
    await assert.rejects(
      applyTaskBatchPreview(store, localUser, request),
      /nova prévia/i,
    );
    const fresh = await previewTaskBatch(store, localUser, command);
    const accepted = {
      ...request,
      revision: fresh.revision,
      fingerprint: fresh.fingerprint,
    };
    await assert.rejects(
      applyTaskBatchPreview(store, localUser, {
        ...accepted,
        confirmed: false,
      }),
      /Confirme/,
    );
    const applied = await applyTaskBatchPreview(store, localUser, accepted);
    assert.equal(
      (await applyTaskBatchPreview(store, localUser, accepted)).receipt
        .replayed,
      true,
    );
    const saved = await store.getState(owner, "pessoal");
    assert.equal(saved.tasks.find((t) => t.id === id)?.priority, "high");
    assert.equal(saved.batches.length, 1);
    await run({
      type: "task.batch.undo",
      scope: "pessoal",
      batchId: applied.receipt.entityId,
      expectedVersion: 1,
    });
    const restored = await store.getState(owner, "pessoal");
    assert.equal(
      restored.tasks.find((t) => t.id === id)?.priority,
      before.tasks.find((t) => t.id === id)?.priority,
    );
    assert.equal(restored.tasks.find((t) => t.id === id)?.dueDate, null);
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("V2 #24 exige grants explícitos, registra falhas seguras e revoga agentes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-agent-governance-"));
  const store = await createStore({ dataDir: dir });
  const owner = store.owner.id;
  try {
    await assert.rejects(issueDotCredentialScoped(store, {}), /Escopos/);
    await assert.rejects(
      issueDotCredentialScoped(store, { scopes: ["pessoal"] }),
      /Permissões/,
    );
    const reader = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["tasks:read"],
    });
    const writer = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["tasks:read", "tasks:create", "tasks:update"],
    });
    const actor = (await store.authenticateAgent(reader.token))!;
    const writerActor = (await store.authenticateAgent(writer.token))!;
    const result = await store.execute(
      owner,
      {
        operationId: randomUUID(),
        command: {
          type: "task.create",
          scope: "pessoal",
          projectId: null,
          title: "Título confidencial não deve entrar em falha",
          dueDate: null,
        },
      },
      writerActor,
    );
    const command = {
      type: "task.batch",
      scope: "pessoal",
      items: [{ taskId: result.receipt.entityId, expectedVersion: 1 }],
      patch: { priority: "urgent" },
    };
    await assert.rejects(previewTaskBatch(store, actor, command), /permissão/);
    const state = await store.getState(owner, "pessoal");
    assert.equal(state.batches.length, 0);
    await assert.rejects(
      store.execute(
        owner,
        {
          operationId: randomUUID(),
          command: {
            type: "task.create",
            scope: "profissional",
            projectId: null,
            title: "Não autorizado",
            dueDate: null,
          },
        },
        writerActor,
      ),
      /permissão/,
    );
    const governance = await readAgentGovernance(store);
    assert.equal(governance.failures.length, 2);
    assert.ok(
      governance.operations.some((o) => o.commandType === "task.created"),
    );
    const text = JSON.stringify(governance);
    assert.equal(text.includes(reader.token), false);
    assert.equal(text.includes(writer.token), false);
    assert.equal(text.includes("Título confidencial"), false);
    await revokeDotCredentialScoped(
      store,
      writer.credential.id,
      "Fim do teste",
    );
    await assert.rejects(
      previewTaskBatch(store, writerActor, command),
      /revogada|válida/,
    );
    assert.equal(await store.authenticateAgent(writer.token), null);
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("V2 #24 REST/MCP usam a mesma prévia, recusam confirmação ausente e token revogado", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-agent-http-"));
  const store = await createStore({ dataDir: dir });
  const server = createServer();
  try {
    const taskId = (
      await store.execute(store.owner.id, {
        operationId: randomUUID(),
        command: {
          type: "task.create",
          scope: "pessoal",
          projectId: null,
          title: "Lote autenticado",
          dueDate: null,
        },
      })
    ).receipt.entityId;
    const writer = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["tasks:read", "tasks:update"],
    });
    const reader = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["tasks:read"],
    });
    const handler = createRequestHandler(
      { store },
      { localPort: () => (server.address() as AddressInfo).port },
    );
    server.on("request", (req, res) => {
      if (req.url === "/api/mcp") void handleMcpRequest(req, res, store);
      else void handler(req, res);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const command = {
      type: "task.batch",
      scope: "pessoal",
      items: [{ taskId, expectedVersion: 1 }],
      patch: { priority: "high" },
    };
    const http = (token: string, path: string, body: unknown) =>
      fetch(base + path, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    const call = async (token: string, name: string, args: unknown) => {
      const r = await http(token, "/api/mcp", {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      });
      return {
        status: r.status,
        ...((await r.json()) as {
          result?: { content: { text: string }[]; isError?: boolean };
          error?: unknown;
        }),
      };
    };
    const denied = await http(
      reader.token,
      "/api/v1/task-batches/preview?scope=pessoal",
      { command },
    );
    assert.equal(denied.status, 403);
    const rest = await http(
      writer.token,
      "/api/v1/task-batches/preview?scope=pessoal",
      { command },
    );
    assert.equal(rest.status, 200);
    const preview = (await rest.json()) as {
      revision: number;
      fingerprint: string;
    };
    assert.equal(
      (await store.getState(store.owner.id, "pessoal")).batches.length,
      0,
    );
    const mcp = await call(writer.token, "imperador_preview_task_batch", {
      scope: "pessoal",
      command,
    });
    assert.equal(mcp.status, 200);
    assert.equal(mcp.error, undefined);
    assert.notEqual(mcp.result?.isError, true);
    const mcpPreview = JSON.parse(mcp.result!.content[0].text);
    assert.equal(mcpPreview.fingerprint, preview.fingerprint);
    const args = {
      scope: "pessoal",
      command,
      revision: preview.revision,
      fingerprint: preview.fingerprint,
      operationId: randomUUID(),
      confirmed: false,
    };
    const unconfirmed = await call(
      writer.token,
      "imperador_apply_task_batch",
      args,
    );
    assert.equal(unconfirmed.result?.isError, true);
    args.confirmed = true;
    const applied = await call(
      writer.token,
      "imperador_apply_task_batch",
      args,
    );
    assert.notEqual(applied.result?.isError, true);
    assert.equal(applied.error, undefined);
    const replay = await call(writer.token, "imperador_apply_task_batch", args);
    assert.equal(
      JSON.parse(replay.result!.content[0].text).receipt.replayed,
      true,
    );
    assert.equal(
      (await store.getState(store.owner.id, "pessoal")).batches.length,
      1,
    );
    await revokeDotCredentialScoped(store, writer.credential.id, "Fim");
    assert.equal(
      (
        await call(writer.token, "imperador_preview_task_batch", {
          scope: "pessoal",
          command,
        })
      ).status,
      401,
    );
  } finally {
    if (server.listening)
      await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
