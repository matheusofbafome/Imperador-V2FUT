import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type {
  Command,
  ExportFile,
  FocusReport,
  PortabilityPreview,
  TaskTreatment,
  TreatmentQueue,
  WeeklyReview,
} from "@imperador/contracts";
import { createStore } from "../src/v1/store";
import { localUser } from "../src/v1/executor";
import {
  applyCalendarInteraction,
  previewCalendarInteraction,
} from "../src/v1/calendar-interaction";
import { verifyExport } from "../src/v1/export";

/** Jornada pelos serviços originais. REST/MCP, UI e cenários de conflito têm suítes próprias. */
it("V2 #28/#37 projeto → nota → tarefa → calendário → tratamento → foco → aviso → revisão → recuperação mantém a mesma origem", async () => {
  const dirs = [
    await mkdtemp(join(tmpdir(), "imperador-journey-source-")),
    await mkdtemp(join(tmpdir(), "imperador-journey-target-")),
  ];
  const now = new Date("2026-12-10T08:00:00Z");
  let source = await createStore({
    dataDir: dirs[0],
    clock: () => new Date(now),
  });
  let target = await createStore({
    dataDir: dirs[1],
    clock: () => new Date(now),
  });
  const run = (command: Command, operationId = randomUUID()) =>
    source.execute(source.owner.id, { command, operationId });
  const task = async (id: string) =>
    (await source.getState(source.owner.id, "pessoal")).tasks.find(
      (t) => t.id === id,
    )!;
  const development = (store = source) =>
    store.queryProjectDevelopment(
      store.owner.id,
      "pessoal",
      projectId,
      localUser,
    );
  const review = (store = source) =>
    store.queryOwnerData(store.owner.id, "pessoal", {
      view: "weeklyReview",
      from: "2026-12-07",
    }) as Promise<WeeklyReview>;
  let projectId = "";
  try {
    await run({
      type: "schedulingPolicy.save",
      scope: "pessoal",
      expectedVersion: 0,
      policy: {
        timezone: "Europe/Paris",
        restDays: [0, 6],
        planningStart: "09:00",
        planningEnd: "18:00",
        workWindowStart: "09:00",
        workWindowEnd: "18:00",
        workMinutes: 0,
        breakMinutes: 30,
        restDayExceptions: [],
      },
    });
    projectId = (
      await run({
        type: "project.create",
        scope: "pessoal",
        name: "Entrega integrada sintética",
        outcome: "Preservar uma origem entre módulos",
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
          kind: "decision",
          title: "Entrega aprovada",
          body: "Converter esta decisão em uma tarefa quando houver confirmação explícita.",
        },
      })
    ).receipt.entityId;
    assert.equal((await development()).overview!.tasks.length, 0);
    const conversion = {
      type: "projectNote.convert",
      scope: "pessoal",
      projectId,
      id: noteId,
      expectedVersion: 1,
      projectVersion: (await development()).overview!.project.version,
      confirmed: true,
      target: "task",
      title: "Entrega original",
      criteria: "",
    } as const;
    const conversionId = randomUUID();
    await run(conversion, conversionId);
    assert.equal((await run(conversion, conversionId)).receipt.replayed, true);
    const taskId = (await development()).notes.find((n) => n.id === noteId)!
      .converted!.id;
    assert.equal((await task(taskId)).dueDate, null);
    assert.equal((await task(taskId)).plannedDate, null);
    await run({
      type: "task.configure",
      scope: "pessoal",
      taskId,
      expectedVersion: (await task(taskId)).version,
      priority: "normal",
      dueDate: "2026-12-10",
      estimateMinutes: 30,
      parentTaskId: null,
      dependencyIds: [],
    });
    await run({
      type: "task.details",
      scope: "pessoal",
      taskId,
      expectedVersion: (await task(taskId)).version,
      dueKind: "external",
      dueSource: "Entrega contratada sintética",
      dueTime: "17:00",
      plannedDate: "2026-12-10",
      plannedTime: "10:00",
      planningFlexible: true,
      restDayException: "",
      notes: "Origem preservada",
    });
    const original = await task(taskId);
    const change = {
      kind: "task",
      taskId,
      expectedVersion: original.version,
      date: "2026-12-10",
      time: "11:00",
      minutes: 45,
    } as const;
    const beforePreview = await source.getState(source.owner.id, "pessoal");
    const preview = await previewCalendarInteraction(
      source,
      localUser,
      "pessoal",
      change,
    );
    assert.equal(preview.canApply, true);
    assert.deepEqual(
      await source.getState(source.owner.id, "pessoal"),
      beforePreview,
    );
    const calendarOperation = randomUUID(),
      applyRequest = {
        operationId: calendarOperation,
        change,
        fingerprint: preview.fingerprint,
        confirmed: true,
      };
    const applied = await applyCalendarInteraction(
      source,
      localUser,
      "pessoal",
      applyRequest,
    );
    assert.deepEqual(
      await applyCalendarInteraction(
        source,
        localUser,
        "pessoal",
        applyRequest,
      ),
      applied,
    );
    const moved = await task(taskId);
    assert.equal(moved.id, taskId);
    assert.equal(moved.projectId, projectId);
    assert.equal(moved.plannedTime, "11:00");
    assert.equal(moved.estimateMinutes, 45);
    assert.equal(moved.dueDate, original.dueDate);
    assert.equal(moved.dueTime, original.dueTime);
    assert.equal(moved.dueSource, original.dueSource);

    const queue = (await source.queryOwnerData(source.owner.id, "pessoal", {
      view: "treatmentQueue",
    })) as TreatmentQueue;
    assert.deepEqual(
      queue.items.map((item) => item.task.id),
      [taskId],
    );
    const treatment = {
      type: "treatment.save",
      scope: "pessoal",
      taskId,
      date: queue.date,
      expectedVersion: 0,
      taskVersion: moved.version,
      status: "treated",
      confirmed: true,
      notes: {
        observation: "Conferida",
        blockers: "",
        decision: "Preservar prazo",
        evidence: "Decisão do projeto",
        nextStep: "Executar a entrega",
        result: "Revisada, ainda não executada",
      },
    } as const;
    const treatmentOperation = randomUUID();
    const treatmentId = (await run(treatment, treatmentOperation)).receipt
      .entityId;
    assert.equal(
      (await run(treatment, treatmentOperation)).receipt.replayed,
      true,
    );
    assert.deepEqual(await task(taskId), moved);
    assert.equal((await review()).completed.value, 0);
    assert.equal((await review()).focus.value, 0);
    const focusId = (
      await run({
        type: "focus.start",
        scope: "pessoal",
        activity: "task",
        taskId,
        label: "",
        focusMinutes: 25,
        breakMinutes: 5,
      })
    ).receipt.entityId;
    assert.equal((await review()).excluded.activeFocus, 1);
    now.setTime(now.getTime() + 10 * 60_000);
    const finish = {
        type: "focus.finish",
        scope: "pessoal",
        executionId: focusId,
        expectedVersion: 1,
      } as const,
      finishOperation = randomUUID();
    await run(finish, finishOperation);
    assert.equal((await run(finish, finishOperation)).receipt.replayed, true);
    assert.deepEqual(await task(taskId), moved);
    const measured = await review();
    assert.equal(measured.focus.value, 10);
    assert.equal(measured.completed.value, 0);
    assert.equal(measured.study.value, 0);
    assert.deepEqual(
      measured.focus.evidence.map((e) => e.id),
      [focusId],
    );
    await source.generateNotices(now);
    const due = (
      await source.queryNotices(source.owner.id, "pessoal", { status: "all" })
    ).items.find((n) => n.sourceId === taskId && n.kind === "task_due");
    assert.ok(due);
    assert.equal(due.link, `/tarefas?id=${taskId}`);
    await source.generateNotices(now);
    assert.equal(
      (
        await source.queryNotices(source.owner.id, "pessoal", { status: "all" })
      ).items.filter((n) => n.id === due.id).length,
      1,
    );
    await run({
      type: "notice.dismiss",
      scope: "pessoal",
      id: due.id,
      expectedVersion: due.version,
    });
    assert.deepEqual(await task(taskId), moved);

    // Só a conclusão explicitamente registrada muda execução; os demais módulos preservam a tarefa.
    const completion = {
      type: "task.progress",
      scope: "pessoal",
      taskId,
      expectedVersion: moved.version,
      kind: "complete",
      note: "Entrega explicitamente conferida",
    } as const;
    const completionOperation = randomUUID();
    await run(completion, completionOperation);
    assert.equal(
      (await run(completion, completionOperation)).receipt.replayed,
      true,
    );
    assert.equal((await review()).completed.value, 1);
    const completed = await task(taskId);
    await source.close();
    source = await createStore({
      dataDir: dirs[0],
      clock: () => new Date(now),
    });
    assert.deepEqual(await task(taskId), completed);
    assert.equal(
      (await development()).notes.find((n) => n.id === noteId)!.converted!.id,
      taskId,
    );
    const file = (await source.queryOwnerData(source.owner.id, "pessoal", {
      view: "export",
    })) as ExportFile;
    assert.equal(verifyExport(file).ok, true);
    for (const [table, id] of [
      ["projects", projectId],
      ["project_notes", noteId],
      ["tasks", taskId],
      ["task_treatments", treatmentId],
      ["focus_executions", focusId],
      ["notices", due.id],
    ])
      assert.equal(
        file.data[table]?.filter((row) => (row as { id: string }).id === id)
          .length,
        1,
        table,
      );
    const importPreview = (await target.queryOwnerData(
      target.owner.id,
      "pessoal",
      { view: "portabilityPreview", file },
    )) as PortabilityPreview;
    assert.deepEqual(importPreview.errors, []);
    assert.deepEqual(importPreview.conflicts, []);
    assert.equal(importPreview.canImport, true);
    assert.equal(
      (await target.getState(target.owner.id, "pessoal")).tasks.length,
      0,
    );
    const importOperation = randomUUID(),
      importCommand = {
        type: "portability.import",
        scope: "pessoal",
        file,
        previewToken: importPreview.previewToken,
      } as const;
    await target.execute(target.owner.id, {
      operationId: importOperation,
      command: importCommand,
    });
    assert.equal(
      (
        await target.execute(target.owner.id, {
          operationId: importOperation,
          command: importCommand,
        })
      ).receipt.replayed,
      true,
    );
    await target.close();
    target = await createStore({
      dataDir: dirs[1],
      clock: () => new Date(now),
    });
    const recovered = await target.getState(target.owner.id, "pessoal");
    assert.equal(recovered.projects.length, 1);
    assert.equal(recovered.tasks.length, 1);
    assert.deepEqual(recovered.tasks[0], completed);
    assert.equal(
      (await development(target)).notes.find((n) => n.id === noteId)!.converted!
        .id,
      taskId,
    );
    const history = (await target.queryOwnerData(target.owner.id, "pessoal", {
      view: "treatmentHistory",
      taskId,
    })) as TaskTreatment[];
    assert.deepEqual(
      history.map((item) => item.id),
      [treatmentId],
    );
    assert.equal(history[0].reviewedVersion, moved.version);
    const focus = (await target.queryFocus(target.owner.id, "pessoal", {
      view: "report",
      from: "2026-12-10",
      to: "2026-12-10",
    })) as FocusReport;
    assert.equal(focus.executions.length, 1);
    assert.equal(focus.executions[0].id, focusId);
    assert.equal(focus.executions[0].taskId, taskId);
    assert.equal(focus.totals.focusSeconds, 600);
    const notices = await target.queryNotices(target.owner.id, "pessoal", {
      status: "all",
    });
    assert.equal(
      notices.items.filter((n) => n.id === due.id && n.status === "dismissed")
        .length,
      1,
    );
    const finalReview = await review(target);
    assert.equal(finalReview.completed.value, 1);
    assert.equal(finalReview.focus.value, 10);
    assert.equal(finalReview.study.value, 0);
    assert.deepEqual(
      finalReview.completed.evidence.map((e) => e.id),
      [taskId],
    );
    assert.deepEqual(
      finalReview.focus.evidence.map((e) => e.id),
      [focusId],
    );
    assert.equal(
      (await target.getState(target.owner.id, "profissional")).tasks.length,
      0,
    );
    const repeat = (await target.queryOwnerData(target.owner.id, "pessoal", {
      view: "portabilityPreview",
      file,
    })) as PortabilityPreview;
    assert.equal(repeat.canImport, true);
    assert.equal(repeat.newRecords, 0);
    await target.execute(target.owner.id, {
      operationId: randomUUID(),
      command: { ...importCommand, previewToken: repeat.previewToken },
    });
    assert.equal(
      (await target.getState(target.owner.id, "pessoal")).tasks.length,
      1,
    );
  } finally {
    await source.close();
    await target.close();
    // Apenas os dois diretórios descartáveis criados neste teste são removidos.
    for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  }
});
