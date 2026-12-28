import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { Command, ProjectDevelopment } from "@imperador/contracts";
import {
  parseProjectNoteDefinition,
  parseCommandRequest,
} from "@imperador/domain";
import { createStore } from "../src/v1/store";
import { localUser } from "../src/v1/executor";
import { createRequestHandler } from "../src/v1/app";
import { handleMcpRequest } from "../src/v1/mcp";
import {
  issueDotCredentialScoped,
  revokeDotCredentialScoped,
} from "../src/v1/agent-credentials";

it("V2 metas de projeto aceitam meses reais e recusam meses ou formatos impossíveis", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-project-month-target-"));
  const store = await createStore({ dataDir: dir });
  const run = (command: Command) =>
    store.execute(store.owner.id, { operationId: randomUUID(), command });
  const details = (targetValue: string) => ({
    criteria: "Resultado verificável",
    description: "Contexto do projeto",
    lifecycle: "active" as const,
    targetPrecision: "month" as const,
    targetValue,
  });

  try {
    for (const targetValue of ["2026-00", "2026-13", "2026-2", "2026-1x", "26-06"]) {
      await assert.rejects(
        run({
          type: "project.create",
          scope: "pessoal",
          name: `Meta inválida ${targetValue}`,
          details: details(targetValue),
        }),
        /meta|precisão/i,
      );
    }

    const projectId = (
      await run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto com meta mensal",
        details: details("2026-06"),
      })
    ).receipt.entityId;

    for (const targetValue of ["2026-00", "2026-13", "2026-2", "2026-1x", "26-06"]) {
      await assert.rejects(
        run({
          type: "project.configure",
          scope: "pessoal",
          projectId,
          expectedVersion: 1,
          ...details(targetValue),
        }),
        /meta|precisão/i,
      );
    }

    await run({
      type: "project.configure",
      scope: "pessoal",
      projectId,
      expectedVersion: 1,
      ...details("2027-02"),
    });
    const project = (await store.getState(store.owner.id, "pessoal")).projects.find(
      (item) => item.id === projectId,
    );
    assert.equal(project?.targetPrecision, "month");
    assert.equal(project?.targetValue, "2027-02");
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("V2 #34 notas são contexto validado; credenciais e conversões ambíguas não passam pelo contrato", () => {
  const definition = {
    kind: "mcp",
    title: "Arquitetura",
    body: "Consultar o projeto; nenhuma ação é autorizada por esta nota.",
  };
  assert.deepEqual(parseProjectNoteDefinition(definition), definition);
  for (const body of [
    "password=synthetic-secret",
    "Bearer synthetic-token-example-12345",
    "-----BEGIN PRIVATE KEY-----",
    "https://synthetic:password@example.test",
  ])
    assert.throws(
      () => parseProjectNoteDefinition({ ...definition, body }),
      /credenciais/,
    );
  assert.throws(
    () => parseProjectNoteDefinition({ ...definition, extra: true }),
    /Campo não reconhecido/,
  );
  const command = {
    type: "projectDevelopment.access",
    scope: "pessoal",
    projectId: randomUUID(),
    expectedVersion: 0,
    read: false,
    write: true,
    confirmed: true,
  };
  assert.throws(
    () => parseCommandRequest({ operationId: randomUUID(), command }),
    /também poder ler/,
  );
});

it("V2 #34 notas persistem e convertem uma única vez pelas operações originais, sem execução implícita", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-project-development-"));
  let store = await createStore({ dataDir: dir });
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(store.owner.id, { command, operationId });
  try {
    const projectId = (
      await run({
        type: "project.create",
        scope: "pessoal",
        name: "Desenvolvimento",
        outcome: "Resultado verificável",
      })
    ).receipt.entityId;
    const read = () =>
      store.queryProjectDevelopment(
        store.owner.id,
        "pessoal",
        projectId,
        localUser,
      );
    const id = (
      await run({
        type: "projectNote.save",
        scope: "pessoal",
        projectId,
        id: null,
        expectedVersion: 0,
        definition: {
          kind: "idea",
          title: "Planejar implementação",
          body: "Criar uma tarefa depois de confirmar.",
        },
      })
    ).receipt.entityId;
    const before = await read();
    assert.equal(before.notes.length, 1);
    assert.equal(before.overview!.tasks.length, 0);
    const convert = {
      type: "projectNote.convert",
      scope: "pessoal",
      projectId,
      id,
      expectedVersion: 1,
      projectVersion: before.overview!.project.version,
      confirmed: true,
      target: "task",
      title: "Implementar etapa",
      criteria: "",
    } as const;
    await assert.rejects(run({ ...convert, confirmed: false }), /Confirme/);
    assert.equal((await read()).overview!.tasks.length, 0);
    const op = randomUUID();
    await run(convert, op);
    assert.equal((await run(convert, op)).receipt.replayed, true);
    const converted = await read();
    assert.equal(converted.overview!.tasks.length, 1);
    const task = converted.overview!.tasks[0]!;
    assert.equal(task.dueDate, null);
    assert.equal(task.plannedDate, null);
    assert.equal(task.status, "open");
    assert.deepEqual(converted.notes[0]!.converted, {
      type: "task",
      id: task.id,
    });
    await assert.rejects(
      run({
        ...convert,
        expectedVersion: 2,
        projectVersion: converted.overview!.project.version,
      }),
      /já foi convertida/,
    );
    await run({
      type: "projectNote.save",
      scope: "pessoal",
      projectId,
      id,
      expectedVersion: 2,
      definition: {
        kind: "decision",
        title: "Decisão documentada",
        body: "A tarefa original continua com seu próprio estado.",
      },
    });
    assert.equal((await read()).overview!.tasks[0]!.title, "Implementar etapa");
    await assert.rejects(
      run({
        type: "projectNote.save",
        scope: "profissional",
        projectId,
        id,
        expectedVersion: 3,
        definition: {
          kind: "idea",
          title: "Outro âmbito",
          body: "Não permitido",
        },
      }),
      /não encontrado neste âmbito/,
    );
    for (const target of ["stage", "milestone"] as const) {
      const noteId = (
        await run({
          type: "projectNote.save",
          scope: "pessoal",
          projectId,
          id: null,
          expectedVersion: 0,
          definition: {
            kind: "research",
            title: `Origem ${target}`,
            body: "Pesquisa confirmada",
          },
        })
      ).receipt.entityId;
      const state = await read();
      await run({
        ...convert,
        id: noteId,
        expectedVersion: 1,
        projectVersion: state.overview!.project.version,
        target,
        title: `Resultado ${target}`,
        criteria: target === "milestone" ? "Documento verificado" : "",
      });
    }
    const final = await read();
    assert.equal(final.overview!.stages.length, 1);
    assert.equal(final.overview!.milestones.length, 1);
    assert.equal(final.overview!.milestones[0]!.status, "pending");
    await run({
      type: "projectNote.archive",
      scope: "pessoal",
      projectId,
      id,
      expectedVersion: 3,
      archived: true,
    });
    await store.close();
    store = await createStore({ dataDir: dir });
    assert.ok((await read()).notes.find((n) => n.id === id)!.archivedAt);
    await run({
      type: "projectNote.archive",
      scope: "pessoal",
      projectId,
      id,
      expectedVersion: 4,
      archived: false,
    });
    assert.equal(
      (await read()).notes.find((n) => n.id === id)!.converted?.id,
      task.id,
    );
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("V2 #34 REST/MCP exigem grant e consentimento por projeto, isolam ideias e respeitam revogação imediata", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-project-context-http-"));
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
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    run = (command: Command) =>
      store.execute(store.owner.id, { operationId: randomUUID(), command });
  try {
    const projectId = (
      await run({
        type: "project.create",
        scope: "pessoal",
        name: "Autorizado",
      })
    ).receipt.entityId;
    const otherId = (
      await run({
        type: "project.create",
        scope: "pessoal",
        name: "Não autorizado",
      })
    ).receipt.entityId;
    const privateId = (
      await run({
        type: "projectNote.save",
        scope: "pessoal",
        projectId,
        id: null,
        expectedVersion: 0,
        definition: {
          kind: "hypothesis",
          title: "HIPOTESE_PRIVADA",
          body: "Não expor no contexto técnico.",
        },
      })
    ).receipt.entityId;
    const noteId = (
      await run({
        type: "projectNote.save",
        scope: "pessoal",
        projectId,
        id: null,
        expectedVersion: 0,
        definition: {
          kind: "mcp",
          title: "Contexto",
          body: "Somente documentação, sem execução.",
        },
      })
    ).receipt.entityId;
    const reader = await issueDotCredentialScoped(store, {
        scopes: ["pessoal"],
        grants: ["projects:read"],
      }),
      writer = await issueDotCredentialScoped(store, {
        scopes: ["pessoal"],
        grants: ["projects:read", "projects:update"],
      }),
      wide = await issueDotCredentialScoped(store, {
        scopes: ["pessoal"],
        grants: ["*:*"],
      });
    const http = (
      token: string,
      path: string,
      method = "GET",
      body?: unknown,
      version = 1,
    ) =>
      fetch(base + path, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "if-match": `"${version}"`,
          "idempotency-key": randomUUID(),
        },
        ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
      });
    const path = `/api/v1/projects/${projectId}/development?scope=pessoal`;
    assert.equal((await http(wide.token, path)).status, 403);
    assert.equal(
      (await http(wide.token, "/api/v1/export?scope=pessoal")).status,
      403,
    );
    await run({
      type: "projectDevelopment.access",
      scope: "pessoal",
      projectId,
      expectedVersion: 0,
      read: true,
      write: false,
      confirmed: true,
    });
    const visible = (await (
      await http(reader.token, path)
    ).json()) as ProjectDevelopment;
    assert.equal(visible.overview, null);
    assert.equal(visible.notes.length, 1);
    assert.equal(visible.notes[0]!.id, noteId);
    assert.ok(!JSON.stringify(visible).includes("HIPOTESE_PRIVADA"));
    const notePath = `/api/v1/projects/${projectId}/development/notes/${noteId}?scope=pessoal`,
      body = {
        definition: {
          kind: "mcp",
          title: "Atualização",
          body: "Referência técnica revisada",
        },
      };
    assert.equal((await http(writer.token, notePath, "PUT", body)).status, 403);
    await run({
      type: "projectDevelopment.access",
      scope: "pessoal",
      projectId,
      expectedVersion: 1,
      read: true,
      write: true,
      confirmed: true,
    });
    assert.equal((await http(reader.token, notePath, "PUT", body)).status, 403);
    assert.equal((await http(writer.token, notePath, "PUT", body)).status, 201);
    assert.equal((await http(writer.token, notePath, "PUT", body)).status, 409);
    assert.equal(
      (
        await http(
          writer.token,
          `/api/v1/projects/${projectId}/development/notes/${privateId}?scope=pessoal`,
          "PUT",
          body,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await http(
          wide.token,
          `/api/v1/projects/${otherId}/development?scope=pessoal`,
        )
      ).status,
      403,
    );
    const call = async (token: string, name: string, args: unknown) => {
      const response = await http(token, "/api/mcp", "POST", {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      });
      return {
        status: response.status,
        ...((await response.json()) as {
          result?: { content: { text: string }[]; isError?: boolean };
        }),
      };
    };
    const read = await call(writer.token, "imperador_get_project_context", {
      scope: "pessoal",
      projectId,
    });
    assert.notEqual(read.result?.isError, true);
    assert.ok(!read.result!.content[0]!.text.includes("HIPOTESE_PRIVADA"));
    const args = {
      scope: "pessoal",
      projectId,
      id: noteId,
      expectedVersion: 2,
      title: "Atualizado por MCP",
      body: "Nenhuma tarefa executada.",
      operationId: randomUUID(),
    };
    const saved = await call(
      writer.token,
      "imperador_save_project_context",
      args,
    );
    assert.notEqual(saved.result?.isError, true);
    const replay = await call(
      writer.token,
      "imperador_save_project_context",
      args,
    );
    assert.equal(
      JSON.parse(replay.result!.content[0]!.text).receipt.replayed,
      true,
    );
    const forbidden = await call(wide.token, "imperador_execute_command", {
      scope: "pessoal",
      operationId: randomUUID(),
      command: {
        type: "projectDevelopment.access",
        scope: "pessoal",
        projectId,
        expectedVersion: 2,
        read: true,
        write: true,
        confirmed: true,
      },
    });
    assert.equal(forbidden.result?.isError, true);
    const state = await store.getState(store.owner.id, "pessoal");
    assert.equal(state.tasks.length, 0);
    await run({
      type: "projectDevelopment.access",
      scope: "pessoal",
      projectId,
      expectedVersion: 2,
      read: false,
      write: false,
      confirmed: false,
    });
    assert.equal((await http(wide.token, path)).status, 403);
    assert.equal(
      (
        await call(writer.token, "imperador_get_project_context", {
          scope: "pessoal",
          projectId,
        })
      ).result?.isError,
      true,
    );
    await revokeDotCredentialScoped(
      store,
      writer.credential.id,
      "Fim do teste",
    );
    assert.equal(
      (
        await call(writer.token, "imperador_get_project_context", {
          scope: "pessoal",
          projectId,
        })
      ).status,
      401,
    );
  } finally {
    handler.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
