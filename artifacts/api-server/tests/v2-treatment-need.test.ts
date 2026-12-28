import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type { Command, TreatmentQueue } from "@imperador/contracts";
import { materialChanges, snapshotOf } from "@imperador/domain";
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
    // Atraso real permanece visível no contexto sem repetir a mesma cobrança diária.
    now.setTime(Date.parse("2026-12-11T12:00:00Z"));
    assert.equal((await item(overdue)).pending, false);
    assert.equal((await item(overdue)).need.category, "scheduled_review");
    assert.match((await item(overdue)).need.reason, /mantido no contexto/);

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
      if (i.task.dueDate === q.date) {
        assert.equal(i.pending, false, "prevista para hoje: executar, não tratar");
        assert.equal(i.executionToday, false, "estudos permanecem no fluxo de estudos");
      }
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

import type { Task, StudyPage, StudyBlock } from "@imperador/contracts";

type Q = TreatmentQueue;
async function rig(startIso: string, timeZone = "UTC") {
  const dir = await mkdtemp(join(tmpdir(), "imperador-need-extra-"));
  const now = new Date(startIso);
  const store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command, operationId = randomUUID()) => store.execute(store.owner.id, { command, operationId });
  await run({ type: "settings.update", scope: "pessoal", expectedVersion: 0, displayName: "Teste", timeZone, hideFinanceValues: false } as Command);
  const queue = (scope: "pessoal" | "profissional" = "pessoal") =>
    store.queryOwnerData(store.owner.id, scope, { view: "treatmentQueue" }) as Promise<Q>;
  const item = async (id: string) => (await queue()).items.find((i) => i.task.id === id)!;
  const notes = { observation: "", blockers: "", decision: "Manter plano atual", evidence: "", nextStep: "", result: "" };
  const decide = async (id: string, extra: Record<string, unknown> = {}) => {
    const q = await queue();
    const i = q.items.find((x) => x.task.id === id)!;
    return run({ type: "treatment.save", scope: "pessoal", taskId: id, date: q.date, expectedVersion: i.treatment?.version ?? 0, taskVersion: i.task.version, status: "treated", notes: { ...notes, ...extra }, confirmed: true } as Command);
  };
  const curriculum = async (subjectName: string, dates: string[]) => {
    const subjectId = (await run({ type: "subject.create", scope: "pessoal", name: subjectName } as Command)).receipt.entityId;
    const curriculumId = (
      await run({
        type: "studyCurriculum.create", scope: "pessoal", subjectId, projectId: null, referenceId: null, title: "Currículo sintético", sourceHash: null,
        activities: dates.map((d, n) => ({ title: `Aula ${n + 1}`, kind: "lesson", pages: [], referenceIds: [], originalDate: d, estimateMinutes: 30 })),
      } as Command)
    ).receipt.entityId;
    const acts = (await store.queryStudies(store.owner.id, "pessoal", { collection: "activities", curriculumId, pageSize: 100 })) as StudyPage<{ id: string; title: string }>;
    return { subjectId, curriculumId, activities: acts.items };
  };
  const schedule = (subjectId: string, activityId: string, date: string, time = "11:00") =>
    run({ type: "studyActivity.schedule", scope: "pessoal", subjectId, activityId, title: "x", kind: "lesson", date, time, minutes: 30 } as Command);
  const create = async (title: string, extra: Record<string, unknown> = {}) =>
    (await run({ type: "task.create", scope: "pessoal", projectId: null, title, ...extra } as Command)).receipt.entityId;
  const configure = async (id: string, patch: Record<string, unknown>) => {
    const task = (await item(id)).task;
    return run({
      type: "task.configure",
      scope: "pessoal",
      taskId: id,
      expectedVersion: task.version,
      priority: task.priority,
      dueDate: task.dueDate,
      estimateMinutes: task.estimateMinutes,
      parentTaskId: task.parentTaskId,
      dependencyIds: task.dependencyIds,
      ...patch,
    } as Command);
  };
  return { dir, now, store, run, queue, item, decide, configure, curriculum, schedule, create, notes, close: async () => { await store.close(); await rm(dir, { recursive: true, force: true }); } };
}

it("estudo só por aula/matéria (sem cronograma): vínculo real, futura/hoje fora da revisão, vencida visível", async () => {
  const r = await rig("2026-12-10T12:00:00Z");
  try {
    const c = await r.curriculum("Matéria sintética", ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    const [late, today, future, future2] = c.activities;
    await r.schedule(c.subjectId, late.id, "2026-12-08");
    await r.schedule(c.subjectId, today.id, "2026-12-10");
    await r.schedule(c.subjectId, future.id, "2026-12-15");
    await r.schedule(c.subjectId, future2.id, "2026-12-16");
    const q = await r.queue();
    const study = q.items.filter((i) => i.study);
    // Esperado: 4 tarefas ligadas pela matéria (sem studyProgramId), num único grupo "subject".
    assert.equal(study.length, 4);
    assert.ok(study.every((i) => i.task.studyProgramId === null && i.study!.kind === "subject"));
    assert.equal(q.groups.length, 1);
    assert.equal(q.groups[0].kind, "subject");
    assert.equal(q.groups[0].name, "Matéria sintética");
    assert.equal(q.groups[0].total, 4);
    // Esperado: só a vencida pede decisão; hoje e futuras ficam fora (executar pelo fluxo de estudos).
    const by = (d: string) => study.find((i) => i.task.dueDate === d || i.task.plannedDate === d)!;
    assert.equal(by("2026-12-08").pending, true);
    assert.equal(by("2026-12-08").need.code, "lost_plan", "aula vencida = planejamento perdido");
    assert.equal(by("2026-12-10").pending, false);
    assert.equal(by("2026-12-15").pending, false);
    assert.equal(by("2026-12-16").pending, false);
    assert.equal(q.groups[0].pending, 1);
    assert.equal(q.groups[0].overdue, 1);
    assert.equal(q.groups[0].oldestDueDate, "2026-12-08");
    assert.equal(q.pending, 1);
    assert.equal(q.treated, 0, "nada é tratado nem concluído automaticamente");
  } finally {
    await r.close();
  }
});

it("muitas futuras planejadas + 1 vencida + 1 bloqueada: grupo não esconde risco nem gera centenas de decisões", async () => {
  const r = await rig("2026-12-10T12:00:00Z");
  try {
    const dates = Array.from({ length: 40 }, (_, n) => `2026-11-${String((n % 28) + 1).padStart(2, "0")}`);
    const c = await r.curriculum("Muitas aulas", dates);
    for (let n = 0; n < 38; n++) await r.schedule(c.subjectId, c.activities[n].id, `2027-01-${String((n % 28) + 1).padStart(2, "0")}`, `${String(6 + Math.floor(n / 28) * 3).padStart(2, "0")}:00`);
    await r.schedule(c.subjectId, c.activities[38].id, "2026-12-05"); // vencida
    await r.schedule(c.subjectId, c.activities[39].id, "2027-01-20", "20:00"); // futura, depois bloqueada
    const prereq = await r.create("Pré-requisito comum", { dueDate: "2027-03-01" });
    const q0 = await r.queue();
    const blockedTask = q0.items.find((i) => i.task.title.includes("Aula 40") || i.task.studyOccurrenceDate === "2027-01-20" || i.task.plannedDate === "2027-01-20")!;
    const t = blockedTask.task;
    await r.run({ type: "task.configure", scope: "pessoal", taskId: t.id, expectedVersion: t.version, priority: t.priority, dueDate: t.dueDate, estimateMinutes: t.estimateMinutes, parentTaskId: null, dependencyIds: [prereq] } as Command);
    const q = await r.queue();
    const g = q.groups[0];
    // Esperado: 40 no grupo; só 2 decisões (vencida + bloqueada); a pré-requisito comum (sem prazo próximo) fica fora.
    assert.equal(g.total, 40);
    assert.equal(g.pending, 2);
    assert.equal(g.overdue, 1);
    assert.equal(q.pending, 2);
    assert.equal(q.totalOpen, 41);
    assert.deepEqual(
      new Set(q.items.filter((i) => i.pending).map((i) => i.need.code)),
      new Set(["lost_plan", "blocked"]),
    );
    // Todas continuam acessíveis na lista completa.
    assert.equal(g.taskIds.length, 40);
  } finally {
    await r.close();
  }
});

it("sessão de estudo em recuperação associada à tarefa vira decisão, mesmo com aula futura", async () => {
  const r = await rig("2026-12-10T12:00:00Z");
  try {
    const c = await r.curriculum("Matéria recuperação", ["2026-12-01"]);
    await r.schedule(c.subjectId, c.activities[0].id, "2026-12-20");
    const planned = (await r.queue()).items.find((i) => i.study)!;
    assert.equal(planned.pending, false);
    const start = await r.run({
      type: "studySession.start", scope: "pessoal", subjectId: c.subjectId, curriculumId: c.curriculumId,
      activityIds: [], taskId: planned.task.id, blockId: null, referenceId: null, topic: "Parcial",
    } as Command);
    r.now.setTime(r.now.getTime() + 1500_000);
    await r.run({ type: "studySession.heartbeat", scope: "pessoal", id: start.receipt.entityId, expectedVersion: 1 } as Command);
    const after = await r.item(planned.task.id);
    // Esperado: tarefa futura passa a pedir decisão por problema de execução (não por data), sem concluir nada.
    assert.equal(after.pending, true);
    assert.equal(after.need.code, "study_issue");
    assert.equal(after.task.status !== "completed", true);
  } finally {
    await r.close();
  }
});

it("prazo externo antecipa revisão; continuidade, rascunho/pular, versões e metadados internos", async () => {
  const r = await rig("2026-12-10T12:00:00Z");
  try {
    const ext = await r.create("Prazo externo", { dueDate: "2026-12-12" });
    const et = (await r.item(ext)).task;
    await r.run({ type: "task.details", scope: "pessoal", taskId: ext, expectedVersion: et.version, dueKind: "external", dueSource: "Órgão sintético", dueTime: null, plannedDate: null, plannedTime: null, planningFlexible: false, restDayException: "" } as Command);
    const e1 = await r.item(ext);
    // Esperado: faltam 2 dias (<= 3): antecipa a revisão; rótulo informa a janela.
    assert.equal(e1.need.code, "near_due");
    assert.match(e1.need.reason, /3 dias/);
    assert.match(e1.need.reason, /Prazo externo/);
    // Rascunho e pular não tiram da fila.
    const q = await r.queue();
    const base = { type: "treatment.save", scope: "pessoal", taskId: ext, date: q.date, expectedVersion: 0, taskVersion: e1.task.version, notes: r.notes, confirmed: false } as const;
    await r.run({ ...base, status: "draft" } as Command);
    await r.run({ ...base, expectedVersion: 1, status: "skipped" } as Command);
    assert.equal((await r.item(ext)).pending, true);
    // Versão da tarefa desatualizada é recusada sem gravar.
    await assert.rejects(r.run({ ...base, expectedVersion: 2, taskVersion: e1.task.version + 5, status: "treated", confirmed: true } as Command), /tarefa mudou/);
    // Texto livre com a palavra "snap" é preservado e não se confunde com o metadado interno.
    await r.decide(ext, { observation: 'snap: {"status":"x"}', reviewOn: "2026-12-20" });
    const hist = (await r.store.queryOwnerData(r.store.owner.id, "pessoal", { view: "treatmentHistory", taskId: ext })) as Array<Record<string, unknown>>;
    assert.ok(hist.length >= 1);
    assert.equal(hist[0].observation, 'snap: {"status":"x"}');
    assert.equal(hist[0].reviewOn, "2026-12-20");
    assert.ok(hist.every((h) => !("snap" in h)), "metadado interno não aparece no histórico");
    const fresh = await r.queue();
    assert.ok(fresh.items.every((i) => !i.treatment || !("snap" in i.treatment)), "nem na fila");
    // Dia seguinte: decidida e "Rever em" no futuro; prazo ainda vale (dia do prazo vira 'hoje').
    r.now.setTime(Date.parse("2026-12-11T12:00:00Z"));
    assert.equal((await r.item(ext)).pending, false);
    r.now.setTime(Date.parse("2026-12-12T12:00:00Z"));
    assert.equal((await r.item(ext)).need.code, "due_today");
    // Mesma ação repetida na mesma operação é idempotente (não duplica).
    const op = randomUUID();
    const q2 = await r.queue();
    const again = { type: "treatment.save", scope: "pessoal", taskId: ext, date: q2.date, expectedVersion: 0, taskVersion: (await r.item(ext)).task.version, status: "treated", notes: r.notes, confirmed: true } as Command;
    await r.run(again, op);
    assert.equal((await r.run(again, op)).receipt.replayed, true);
  } finally {
    await r.close();
  }
});

it("fuso: o dia civil do tratamento segue o fuso configurado; escopos não se misturam", async () => {
  const r = await rig("2026-12-10T12:00:00Z", "Pacific/Auckland");
  try {
    const t = await r.create("Vence amanhã UTC, hoje em Auckland", { dueDate: "2026-12-11" });
    const q = await r.queue();
    // Esperado: 12:00Z = 01:00 de 11/12 em Auckland.
    assert.equal(q.date, "2026-12-11");
    assert.equal((await r.item(t)).need.code, "due_today");
    await r.run({ type: "task.create", scope: "profissional", projectId: null, title: "Profissional" } as Command);
    assert.equal((await r.queue("profissional")).totalOpen, 1);
    assert.equal((await r.queue("pessoal")).totalOpen, 1);
  } finally {
    await r.close();
  }
});

it("aceite: prazo externo de estudo, Rever em de estudo e bloqueio novo no mesmo dia", async () => {
  const r = await rig("2026-12-10T12:00:00Z");
  try {
    const c = await r.curriculum("Matéria aceite", ["2026-12-01", "2026-12-02", "2026-12-03"]);
    const [a, b, d] = c.activities;
    await r.schedule(c.subjectId, a.id, "2026-12-10", "08:00");
    await r.schedule(c.subjectId, b.id, "2026-12-11", "09:00");
    await r.schedule(c.subjectId, d.id, "2026-12-31", "09:00");
    const items = (await r.queue()).items.filter((i) => i.study);
    const find = (date: string) => items.find((i) => i.task.plannedDate === date || i.task.dueDate === date)!;
    // 1) Esperado: estudo com prazo EXTERNO hoje entra como decisão (due_today), mesmo ligado a estudo.
    const today = find("2026-12-10");
    const ext = async (id: string, dueDate: string) => {
      const t = (await r.item(id)).task;
      await r.run({ type: "task.configure", scope: "pessoal", taskId: id, expectedVersion: t.version, priority: t.priority, dueDate, estimateMinutes: t.estimateMinutes, parentTaskId: null, dependencyIds: [] } as Command);
      const t2 = (await r.item(id)).task;
      await r.run({ type: "task.details", scope: "pessoal", taskId: id, expectedVersion: t2.version, dueKind: "external", dueSource: "Órgão sintético", dueTime: null, plannedDate: t2.plannedDate, plannedTime: t2.plannedTime, planningFlexible: false, restDayException: "" } as Command);
    };
    await ext(today.task.id, "2026-12-10");
    assert.equal((await r.item(today.task.id)).need.code, "due_today");
    // Esperado: prazo externo em 2 dias antecipa a revisão, mesmo com "Rever em" distante.
    const near = find("2026-12-11");
    await ext(near.task.id, "2026-12-14");
    await r.decide(near.task.id, { reviewOn: "2027-02-01" });
    assert.equal((await r.item(near.task.id)).pending, false, "decidida hoje");
    r.now.setTime(Date.parse("2026-12-11T12:00:00Z"));
    assert.equal((await r.item(near.task.id)).need.code, "near_due");
    // 2) Esperado: estudo comum organizado com "Rever em" volta só na data; sem data não há revisão periódica.
    const plain = find("2026-12-31");
    r.now.setTime(Date.parse("2026-12-10T12:00:00Z"));
    await r.decide(plain.task.id, { reviewOn: "2026-12-15" });
    r.now.setTime(Date.parse("2026-12-14T12:00:00Z"));
    assert.equal((await r.item(plain.task.id)).pending, false);
    assert.equal((await r.item(plain.task.id)).need.nextReviewDate, "2026-12-15");
    r.now.setTime(Date.parse("2026-12-15T12:00:00Z"));
    assert.equal((await r.item(plain.task.id)).need.code, "scheduled");
    await r.decide(plain.task.id);
    r.now.setTime(Date.parse("2027-01-20T12:00:00Z"));
    const later = await r.item(plain.task.id);
    assert.notEqual(later.need.code, "periodic", "estudo sem Rever em não ganha revisão periódica");
    // 3) Esperado: novo bloqueio sem mudar dependencyIds invalida a decisão do mesmo dia.
    r.now.setTime(Date.parse("2026-12-10T12:00:00Z"));
    const dep = await r.create("Pré-req", { dueDate: "2027-05-01" });
    const dd = await r.item(dep);
    await r.run({ type: "task.progress", scope: "pessoal", taskId: dep, expectedVersion: dd.task.version, kind: "complete", note: "feito" } as Command);
    const main = await r.create("Dependente", { dueDate: "2027-05-01" });
    const m = (await r.item(main)).task;
    await r.run({ type: "task.configure", scope: "pessoal", taskId: main, expectedVersion: m.version, priority: m.priority, dueDate: m.dueDate, estimateMinutes: null, parentTaskId: null, dependencyIds: [dep] } as Command);
    assert.equal((await r.item(main)).blockedBy.length, 0);
    await r.decide(main);
    assert.equal((await r.item(main)).decidedToday, true);
    // Reabrir o pré-requisito: dependencyIds de "main" não muda, mas o bloqueio é novo.
    const dn = (await r.store.getState(r.store.owner.id, "pessoal")).tasks.find((t) => t.id === dep)!;
    await r.run({ type: "task.reopen", scope: "pessoal", taskId: dep, expectedVersion: dn.version } as Command);
    const after = await r.item(main);
    assert.equal(after.blockedBy.length, 1);
    assert.equal(after.pending, true);
    assert.equal(after.decidedToday, false);
  } finally {
    await r.close();
  }
});

it("aceite: espera com prazo externo próximo continua pedindo revisão; espera comum não", async () => {
  const r = await rig("2026-12-10T12:00:00Z");
  try {
    const mk = async (title: string, external: boolean) => {
      const id = await r.create(title, { dueDate: "2026-12-12", plannedDate: "2026-12-11" });
      let t = (await r.item(id)).task;
      if (external)
        await r.run({ type: "task.details", scope: "pessoal", taskId: id, expectedVersion: t.version, dueKind: "external", dueSource: "Órgão sintético", dueTime: null, plannedDate: t.plannedDate, plannedTime: t.plannedTime, planningFlexible: false, restDayException: "" } as Command);
      t = (await r.item(id)).task;
      await r.run({ type: "task.state", scope: "pessoal", taskId: id, expectedVersion: t.version, status: "waiting", waitingReason: "Terceiro" } as Command);
      return id;
    };
    const ext = await mk("Espera com prazo externo", true);
    const plain = await mk("Espera comum", false);
    // Esperado: prazo externo em 2 dias aparece mesmo aguardando; espera comum antes da checagem não.
    assert.equal((await r.item(ext)).need.code, "near_due");
    assert.equal((await r.item(ext)).pending, true);
    assert.equal((await r.item(plain)).pending, false);
  } finally {
    await r.close();
  }
});

it("execução de hoje, categoria e sinais secundários ficam explícitos", async () => {
  const r = await rig("2026-12-10T12:00:00Z");
  try {
    const planned = await r.create("Planejada para hoje", {
      plannedDate: "2026-12-10",
    });
    const prerequisite = await r.create("Pré-requisito", {
      dueDate: "2027-01-20",
    });
    const mixed = await r.create("Vencida e bloqueada", {
      dueDate: "2026-12-08",
      dependencyIds: [prerequisite],
    });

    const todayItem = await r.item(planned);
    assert.equal(todayItem.executionToday, true);
    assert.equal(todayItem.need.category, "execution_today");
    assert.equal(todayItem.pending, false);
    assert.equal(todayItem.task.status, "open");
    assert.equal(todayItem.task.plannedDate, "2026-12-10");

    const mixedItem = await r.item(mixed);
    assert.equal(mixedItem.need.category, "decision");
    assert.equal(mixedItem.need.code, "overdue");
    assert.ok(
      mixedItem.need.secondaryReasons.some((reason) =>
        reason.includes("dependência"),
      ),
      "a decisão mantém o bloqueio como motivo secundário",
    );
  } finally {
    await r.close();
  }
});

it("prioridade é material, snapshot antigo continua compatível e adiar não altera a tarefa", async () => {
  const r = await rig("2026-12-10T12:00:00Z");
  try {
    const future = await r.create("Prioridade revisável", {
      dueDate: "2027-01-20",
    });
    await r.decide(future);
    await r.configure(future, { priority: "urgent" });
    const changed = await r.item(future);
    assert.equal(changed.need.code, "changed");
    assert.match(changed.need.reason, /prioridade/);
    await r.decide(future);
    assert.equal((await r.item(future)).pending, false);

    const current = await r.item(future);
    const legacySnapshot = snapshotOf({
      task: current.task,
      blockedBy: current.blockedBy,
      followupNext: null,
      executionIssue: false,
    });
    delete legacySnapshot.priority;
    const legacyChange = materialChanges({
      task: current.task,
      lastDecision: {
        date: "2026-12-10",
        reviewedVersion: current.task.version,
        reviewOn: null,
        snapshot: legacySnapshot,
      },
      blockedBy: current.blockedBy,
      followupNext: null,
      studyLinked: false,
      executionIssue: false,
    });
    assert.deepEqual(legacyChange.fields, [], "snapshots antigos não ganham mudança retroativa");
    r.now.setTime(Date.parse("2026-12-11T12:00:00Z"));
    assert.equal((await r.item(future)).pending, false, "prioridade estável não cobra novamente no dia seguinte");
    r.now.setTime(Date.parse("2026-12-10T12:00:00Z"));

    const overdue = await r.create("Vencida para adiar", {
      dueDate: "2026-12-08",
    });
    await r.decide(overdue, { deferredUntil: "2026-12-14" });
    const held = await r.item(overdue);
    assert.equal(held.deferred, true);
    assert.equal(held.need.category, "deferred");
    assert.equal(held.pending, false);
    assert.equal(held.deferredUntil, "2026-12-14");
    assert.equal(held.task.status, "open");
    assert.equal(held.task.dueDate, "2026-12-08");

    r.now.setTime(Date.parse("2026-12-13T12:00:00Z"));
    assert.equal((await r.item(overdue)).pending, false);
    r.now.setTime(Date.parse("2026-12-14T12:00:00Z"));
    const dueToReturn = await r.item(overdue);
    assert.equal(dueToReturn.need.code, "deferred");
    assert.equal(dueToReturn.pending, true);
    await assert.rejects(
      r.decide(overdue, { deferredUntil: "2026-12-14" }),
      /posterior/,
    );
  } finally {
    await r.close();
  }
});

it("prazo externo crítico interrompe adiamento no momento adequado", async () => {
  const r = await rig("2026-12-10T12:00:00Z");
  try {
    const id = await r.create("Obrigação externa", {
      dueDate: "2026-12-12",
    });
    let task = (await r.item(id)).task;
    await r.run({
      type: "task.details",
      scope: "pessoal",
      taskId: id,
      expectedVersion: task.version,
      dueKind: "external",
      dueSource: "Órgão sintético",
      dueTime: null,
      plannedDate: null,
      plannedTime: null,
      planningFlexible: false,
      restDayException: "",
    } as Command);
    await r.decide(id, { deferredUntil: "2026-12-20" });
    r.now.setTime(Date.parse("2026-12-11T12:00:00Z"));
    const critical = await r.item(id);
    assert.equal(critical.deferred, false);
    assert.equal(critical.pending, true);
    assert.equal(critical.need.code, "near_due");
    assert.match(critical.need.reason, /Prazo externo/);
    assert.equal(critical.deferredUntil, "2026-12-20");
    task = critical.task;
    assert.equal(task.status, "open");
    assert.equal(task.dueDate, "2026-12-12");
  } finally {
    await r.close();
  }
});
