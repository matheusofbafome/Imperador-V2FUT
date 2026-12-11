import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { Command, TreatmentQueue } from "@imperador/contracts";
import { createStore } from "../src/v1/store";

const notes = { observation: "", blockers: "", decision: "Manter plano atual", evidence: "", nextStep: "", result: "" };

it("motor de necessidade de tratamento: sinais, continuidade, estudos e proteções", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-need-"));
  const now = new Date("2026-12-10T12:00:00Z");
  const store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(store.owner.id, { command, operationId });
  const queue = (scope: "pessoal" | "profissional" = "pessoal") =>
    store.queryOwnerData(store.owner.id, scope, { view: "treatmentQueue" }) as Promise<TreatmentQueue>;
  const item = async (id: string) => (await queue()).items.find((i) => i.task.id === id)!;
  const create = async (title: string, extra: Record<string, unknown> = {}) =>
    (await run({ type: "task.create", scope: "pessoal", projectId: null, title, ...extra } as Command)).receipt.entityId;
  const configure = async (id: string, patch: Record<string, unknown>) => {
    const t = (await item(id)).task;
    return run({
      type: "task.configure", scope: "pessoal", taskId: id, expectedVersion: t.version,
      priority: t.priority, dueDate: t.dueDate, estimateMinutes: t.estimateMinutes,
      parentTaskId: t.parentTaskId, dependencyIds: t.dependencyIds, ...patch,
    } as Command);
  };
  const decide = async (id: string, extra: Record<string, unknown> = {}) => {
    const q = await queue();
    const i = q.items.find((x) => x.task.id === id)!;
    return run({
      type: "treatment.save", scope: "pessoal", taskId: id, date: q.date,
      expectedVersion: i.treatment?.version ?? 0, taskVersion: i.task.version,
      status: "treated", notes: { ...notes, ...extra }, confirmed: true,
    } as Command);
  };
  try {
    // Sinais simples: vencida, sem prazo, futura organizada, prioridade alta isolada.
    const overdue = await create("Vencida", { dueDate: "2026-12-08" });
    const undated = await create("Sem prazo");
    const future = await create("Futura", { dueDate: "2027-02-01" });
    const high = await create("Alta", { dueDate: "2027-02-01", priority: "urgent" });
    const near = await create("Perto", { dueDate: "2026-12-12" });
    assert.equal((await item(overdue)).need.code, "overdue");
    assert.equal((await item(undated)).need.code, "no_due");
    assert.equal((await item(future)).pending, false);
    assert.equal((await item(high)).pending, false, "prioridade alta sozinha não cobra revisão");
    assert.equal((await item(near)).need.code, "near_due");
    const q0 = await queue();
    assert.equal(q0.totalOpen, 5);
    assert.equal(q0.pending, 3);
    assert.equal(q0.context, 2);
    assert.equal(q0.nearDueDays, 3);

    // Decisão preserva-se entre dias; título cosmético não cobra; mudança de prazo cobra; periódica em 7 dias.
    await decide(future);
    assert.equal((await item(future)).decidedToday, true);
    now.setTime(Date.parse("2026-12-11T12:00:00Z"));
    assert.equal((await item(future)).pending, false, "virar o dia não reapresenta tarefa estável");
    assert.equal((await item(future)).lastDecisionDate, "2026-12-10");
    const f = await item(future);
    await run({ type: "task.update", scope: "pessoal", taskId: future, expectedVersion: f.task.version, title: "Futura renomeada" });
    assert.equal((await item(future)).pending, false, "título cosmético não cobra decisão");
    await configure(future, { dueDate: "2027-02-05" });
    assert.equal((await item(future)).need.code, "changed");
    assert.match((await item(future)).need.reason, /prazo/);
    await decide(future);
    assert.equal((await item(future)).pending, false);
    now.setTime(Date.parse("2026-12-18T12:00:00Z"));
    assert.equal((await item(future)).need.code, "periodic");
    // Rever em: data escolhida antecipa/adia; não pode ser anterior ao dia.
    await assert.rejects(decide(future, { reviewOn: "2026-12-01" }), /anterior/);
    await decide(future, { reviewOn: "2027-01-10" });
    now.setTime(Date.parse("2026-12-30T12:00:00Z"));
    assert.equal((await item(future)).pending, false);
    assert.equal((await item(future)).need.nextReviewDate, "2027-01-10");
    now.setTime(Date.parse("2027-01-10T12:00:00Z"));
    assert.equal((await item(future)).need.code, "scheduled");
    now.setTime(Date.parse("2026-12-10T12:00:00Z"));

    // Espera: antes e depois da próxima checagem.
    const waiting = await create("Esperando", { plannedDate: "2026-12-14" });
    const w = await item(waiting);
    await run({ type: "task.state", scope: "pessoal", taskId: waiting, expectedVersion: w.task.version, status: "waiting", waitingReason: "Terceiro" });
    assert.equal((await item(waiting)).pending, false, "antes da checagem a espera não é tarefa diária");
    now.setTime(Date.parse("2026-12-14T12:00:00Z"));
    assert.equal((await item(waiting)).need.code, "wait_check");
    now.setTime(Date.parse("2026-12-10T12:00:00Z"));

    // Bloqueio novo.
    const dep = await create("Pré-requisito", { dueDate: "2027-03-01" });
    const blocked = await create("Bloqueada", { dueDate: "2027-03-01", dependencyIds: [dep] });
    assert.equal((await item(blocked)).need.code, "blocked");

    // Arquivada e concluída não entram; mesma tarefa só uma vez.
    const gone = await create("Arquivar");
    await run({ type: "task.archive", scope: "pessoal", taskId: gone, expectedVersion: 1 });
    const q1 = await queue();
    assert.equal(q1.items.some((i) => i.task.id === gone), false);
    assert.equal(new Set(q1.items.map((i) => i.task.id)).size, q1.items.length);

    // Rascunho e pular não são decisão; versão concorrente e idempotência.
    const q2 = await queue();
    const base = { type: "treatment.save", scope: "pessoal", taskId: overdue, date: q2.date, expectedVersion: 0, taskVersion: 1, notes, confirmed: false } as const;
    await run({ ...base, status: "draft" });
    assert.equal((await item(overdue)).pending, true);
    await run({ ...base, expectedVersion: 1, status: "skipped" });
    assert.equal((await item(overdue)).pending, true);
    assert.equal((await queue()).skipped, 1);
    await assert.rejects(run({ ...base, expectedVersion: 1, status: "skipped" }), /mudou em outra sessão/);
    const op = randomUUID();
    const treat = { ...base, expectedVersion: 2, status: "treated", confirmed: true } as const;
    await run(treat, op);
    assert.equal((await run(treat, op)).receipt.replayed, true);
    assert.equal((await item(overdue)).decidedToday, true);
    assert.equal((await item(overdue)).task.status, "open", "tratar não conclui");
    // Atraso real permanece no dia seguinte, mesmo já decidido.
    now.setTime(Date.parse("2026-12-11T12:00:00Z"));
    assert.equal((await item(overdue)).pending, true);

    // Isolamento por âmbito.
    assert.equal((await queue("profissional")).totalOpen, 0);
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("estudos: ocorrências vinculadas por cronograma entram em grupo; futuras não geram decisões; vencida permanece visível", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-need-study-"));
  const now = new Date("2026-12-07T12:00:00Z");
  const store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command) => store.execute(store.owner.id, { command, operationId: randomUUID() });
  const queue = () => store.queryOwnerData(store.owner.id, "pessoal", { view: "treatmentQueue" }) as Promise<TreatmentQueue>;
  try {
    const subject = (await run({ type: "subject.create", scope: "pessoal", name: "Matéria sintética", objective: "" } as Command)).receipt.entityId;
    await run({
      type: "studyProgram.create", scope: "pessoal", title: "Cronograma sintético", subjectId: subject, projectId: null, stageId: null,
      goal: "", startDate: "2026-12-07", endDate: "2027-03-01", weekdays: [1, 2, 3, 4, 5], minutes: 30, time: null,
    } as Command);
    const q = await queue();
    const study = q.items.filter((i) => i.study);
    assert.ok(study.length >= 1, "tarefas do cronograma são reconhecidas pelo vínculo real");
    assert.equal(q.groups.length, 1);
    assert.equal(q.groups[0].kind, "program");
    assert.equal(q.groups[0].name, "Cronograma sintético");
    assert.equal(q.groups[0].total, study.length);
    // Nenhuma ocorrência de estudo futura vira decisão; no máximo as de hoje/atrasadas com sinal real.
    for (const i of study) {
      if ((i.task.dueDate ?? "9999") > q.date) assert.equal(i.pending, false);
      if (i.task.dueDate === q.date) assert.equal(i.pending, false, "prevista para hoje: executar, não tratar");
    }
    // Nada é concluído nem marcado como tratado automaticamente.
    assert.equal(q.treated, 0);
    assert.ok(study.every((i) => i.task.status !== "completed" && i.treatment === null));
    // Dias depois, sem estudar: ocorrências vencidas continuam visíveis no grupo, com a mais antiga e a quantidade.
    now.setTime(Date.parse("2026-12-14T12:00:00Z"));
    const later = await queue();
    const g = later.groups[0];
    const overdue = later.items.filter((i) => i.study && i.task.dueDate && i.task.dueDate < later.date);
    assert.equal(g.overdue, overdue.length);
    if (overdue.length) {
      assert.equal(g.oldestDueDate, overdue.map((i) => i.task.dueDate!).sort()[0]);
      assert.ok(overdue.every((i) => i.pending && i.need.code === "overdue"));
      assert.equal(g.pending >= overdue.length, true);
    }
    assert.ok(later.pending <= later.totalOpen);
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
