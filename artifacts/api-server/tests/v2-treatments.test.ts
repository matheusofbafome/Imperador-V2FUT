import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { Command, TreatmentQueue } from "@imperador/contracts";
import { createStore } from "../src/v1/store";
import { issueDotCredentialScoped } from "../src/v1/agent-credentials";

it("V2 #35 fila inclui todas as ativas, retoma rascunho e revisão idempotente não executa/conclui/altera prazo", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-treatment-"));
  const now = new Date("2026-12-10T12:00:00Z");
  let store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(store.owner.id, { command, operationId });
  const queue = () =>
    store.queryOwnerData(store.owner.id, "pessoal", {
      view: "treatmentQueue",
    }) as Promise<TreatmentQueue>;
  const create = async (
    title: string,
    dueDate: string | null = null,
    scope: "pessoal" | "profissional" = "pessoal",
  ) =>
    (await run({ type: "task.create", scope, projectId: null, title, dueDate }))
      .receipt.entityId;
  const notes = {
    observation: "Conferida",
    blockers: "",
    decision: "Manter prazo",
    evidence: "Documento sintético",
    nextStep: "Retomar amanhã",
    result: "Revisão sem execução",
  };
  try {
    const past = await create("Vencida", "2026-12-09"),
      future = await create("Futura", "2027-01-10"),
      undated = await create("Sem prazo"),
      waiting = await create("Aguardar"),
      doing = await create("Em andamento"),
      inbox = await create("Caixa de entrada"),
      archived = await create("Arquivada"),
      cancelled = await create("Cancelada"),
      complete = await create("Concluída");
    await create("Profissional", null, "profissional");
    await run({
      type: "task.state",
      scope: "pessoal",
      taskId: waiting,
      expectedVersion: 1,
      status: "waiting",
      waitingReason: "Terceiro",
    });
    await run({
      type: "task.state",
      scope: "pessoal",
      taskId: doing,
      expectedVersion: 1,
      status: "in_progress",
      waitingReason: "",
    });
    await run({
      type: "task.state",
      scope: "pessoal",
      taskId: inbox,
      expectedVersion: 1,
      status: "inbox",
      waitingReason: "",
    });
    await run({
      type: "task.archive",
      scope: "pessoal",
      taskId: archived,
      expectedVersion: 1,
    });
    await run({
      type: "task.state",
      scope: "pessoal",
      taskId: cancelled,
      expectedVersion: 1,
      status: "cancelled",
      waitingReason: "",
    });
    await run({
      type: "task.progress",
      scope: "pessoal",
      taskId: complete,
      expectedVersion: 1,
      kind: "complete",
      note: "Feita",
    });
    const q = await queue();
    assert.equal(q.total, 6);
    assert.equal(q.totalOpen, 6);
    assert.equal(q.pending, 4);
    assert.equal(q.context, 2);
    assert.equal(q.items[0].task.id, past);
    assert.equal(q.items[0].need.code, "overdue");
    assert.equal(q.coverage, 0);
    const need = (id: string) => q.items.find((i) => i.task.id === id)!;
    assert.equal(need(future).need.decide, false);
    assert.equal(need(doing).need.decide, false);
    assert.equal(need(undated).need.code, "no_due");
    assert.equal(need(inbox).need.code, "inbox");
    assert.equal(need(waiting).need.code, "wait_undefined");
    assert.deepEqual(
      new Set(q.items.map((i) => i.task.id)),
      new Set([past, future, undated, waiting, doing, inbox]),
    );
    const command = {
      type: "treatment.save",
      scope: "pessoal",
      taskId: future,
      date: q.date,
      expectedVersion: 0,
      taskVersion: 1,
      status: "draft",
      notes,
      confirmed: false,
    } as const;
    await run(command);
    await store.close();
    store = await createStore({ dataDir: dir, clock: () => new Date(now) });
    const reopened = await queue();
    assert.equal(reopened.resumeTaskId, future);
    assert.equal(
      reopened.items.find((i) => i.task.id === future)?.treatment?.nextStep,
      notes.nextStep,
    );
    await assert.rejects(
      run({ ...command, status: "treated", expectedVersion: 1 }),
      /Confirme/,
    );
    const op = randomUUID();
    const confirm = {
      ...command,
      status: "treated",
      expectedVersion: 1,
      confirmed: true,
    } as const;
    await run(confirm, op);
    assert.equal((await run(confirm, op)).receipt.replayed, true);
    const treated = await queue();
    assert.equal(treated.treated, 1);
    assert.equal(treated.remaining, 4);
    assert.equal(treated.context, 1);
    const task = treated.items.find((i) => i.task.id === future)!.task;
    assert.equal(task.version, 1);
    assert.equal(task.dueDate, "2027-01-10");
    assert.notEqual(task.status, "completed");
    await run({
      type: "task.update",
      scope: "pessoal",
      taskId: future,
      expectedVersion: 1,
      title: "Futura alterada",
    });
    // Correção cosmética de título não cobra nova decisão.
    assert.equal((await queue()).treated, 1);
    assert.equal((await queue()).items.find((i) => i.task.id === future)?.changedSinceReview, false);
    await run({
      type: "task.configure",
      scope: "pessoal",
      taskId: future,
      expectedVersion: 2,
      priority: "normal",
      dueDate: "2027-01-12",
      estimateMinutes: null,
      parentTaskId: null,
      dependencyIds: [],
    });
    assert.equal((await queue()).treated, 0);
    assert.equal(
      (await queue()).items.find((i) => i.task.id === future)
        ?.changedSinceReview,
      true,
    );
    assert.match((await queue()).items.find((i) => i.task.id === future)!.need.reason, /prazo/);
    await assert.rejects(
      run({ ...confirm, expectedVersion: 2 }),
      /tarefa mudou/,
    );
    await run({ ...command, taskId: undated, status: "skipped" });
    assert.equal((await queue()).skipped, 1);
    assert.equal((await queue()).treated, 0);
    const other = (await store.queryOwnerData(store.owner.id, "profissional", {
      view: "treatmentQueue",
    })) as TreatmentQueue;
    assert.equal(other.total, 1);
    const readOnly = await issueDotCredentialScoped(store, {
      scopes: ["pessoal"],
      grants: ["tasks:read"],
    });
    const readOnlyActor = (await store.authenticateAgent(readOnly.token))!;
    await assert.rejects(
      store.execute(
        store.owner.id,
        { operationId: randomUUID(), command: { ...command, taskId: past } },
        readOnlyActor,
      ),
      { code: "FORBIDDEN_ACTION" },
    );
    now.setTime(Date.parse("2026-12-11T12:00:00Z"));
    assert.equal((await queue()).treated, 0);
    assert.equal(
      (await queue()).items.every((i) => i.treatment === null),
      true,
    );
    await assert.rejects(run({ ...command, taskId: past }), /dia mudou/);
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
