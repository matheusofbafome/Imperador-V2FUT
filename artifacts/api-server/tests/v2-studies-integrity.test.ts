import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  Command,
  StudyActivityReportInput,
  StudyBlock,
  StudyCurriculum,
  CurriculumActivity,
  StudyPage,
  StudyOverview,
  StudyReview,
  StudySession,
  FocusReport,
  StudyReport,
  StudyReplanRequest,
  StudyPreview,
} from "@imperador/contracts";
import { DomainError } from "@imperador/domain";
import { createStore, type Store } from "../src/v1/store";
import { STUDY_HEARTBEAT_TOLERANCE_MS } from "../src/v1/studies-sessions";
import {
  createFsrsState,
  advanceFsrsState,
  fsrsPlannedDate,
} from "../src/v1/studies-fsrs";
import { issueDotCredentialScoped } from "../src/v1/agent-credentials";
import { createRequestHandler } from "../src/v1/app";
import { handleMcpRequest } from "../src/v1/mcp";

const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "imperador-study-integrity-"));
  const now = new Date("2026-12-10T10:00:00Z");
  let store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(store.owner.id, { operationId, command });
  const page = async <T>(
    collection: string,
    extra: Record<string, unknown> = {},
  ) =>
    (await store.queryStudies(store.owner.id, "pessoal", {
      collection,
      pageSize: 100,
      ...extra,
    })) as StudyPage<T>;
  const one = async <T>(collection: string, id: string) =>
    (await page<T>(collection, { id })).items[0];
  const subject = async (name = "Matéria isolada") =>
    (await run({ type: "subject.create", scope: "pessoal", name })).receipt
      .entityId;
  const curriculum = async (subjectId: string) => {
    const r = await run({
      type: "studyCurriculum.create",
      scope: "pessoal",
      subjectId,
      projectId: null,
      referenceId: null,
      title: "Currículo de teste",
      sourceHash: null,
      activities: [
        {
          title: "Atividade original",
          kind: "lesson",
          pages: [],
          referenceIds: [],
          originalDate: "2026-12-09",
          estimateMinutes: 45,
        },
      ],
    });
    const item = (
      await page<CurriculumActivity>("activities", {
        curriculumId: r.receipt.entityId,
      })
    ).items[0];
    return { curriculumId: r.receipt.entityId, activityId: item.id };
  };
  const schedule = (
    subjectId: string,
    activityId: string,
    date = "2026-12-10",
    operationId?: string,
  ) =>
    run(
      {
        type: "studyActivity.schedule",
        scope: "pessoal",
        subjectId,
        activityId,
        title: "Não deve substituir título original",
        kind: "lesson",
        date,
        time: "11:00",
        minutes: 45,
      },
      operationId,
    );
  const report = async (
    curriculumId: string,
    activityId: string,
    status: "done" | "partial" | "not_done" = "done",
  ): Promise<StudyActivityReportInput> => ({
    curriculumId,
    expectedVersion: (await one<StudyCurriculum>("curricula", curriculumId))
      .version,
    activityIds: [activityId],
    status,
    performedOn: "2026-12-10",
    completedPart: status === "not_done" ? "" : "Conteúdo estudado",
    pendingPart: status === "done" ? "" : "Exercícios pendentes",
    note: "",
    correctsReportId: null,
  });
  return {
    dir,
    now,
    get store() {
      return store;
    },
    run,
    page,
    one,
    subject,
    curriculum,
    schedule,
    report,
    async reopen() {
      await store.close();
      store = await createStore({ dataDir: dir, clock: () => new Date(now) });
    },
    async close() {
      await store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

describe("V2 #16 — ciclo de estudos com banco e relógio descartáveis", () => {
  it("agenda atividade no currículo original, expõe vínculo canônico e não duplica em retry/concorrrência", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const { curriculumId, activityId } = await h.curriculum(subjectId);
      const operationId = randomUUID();
      const results = await Promise.all([
        h.schedule(subjectId, activityId, "2026-12-10", operationId),
        h.schedule(subjectId, activityId, "2026-12-10", operationId),
      ]);
      assert.equal(results.filter((r) => r.receipt.replayed).length, 1);
      await h.schedule(subjectId, activityId); // same intent, fresh operation: keep the existing association
      assert.equal((await h.page<StudyCurriculum>("curricula")).total, 1);
      const blocks = await h.page<StudyBlock>("blocks", { curriculumId });
      assert.equal(blocks.total, 1);
      const block = blocks.items[0];
      assert.equal(block.curriculumId, curriculumId);
      assert.equal(block.subjectId, subjectId);
      assert.equal(block.status, "planned");
      assert.ok(block.taskId);
      const state = await h.store.getState(h.store.owner.id, "pessoal");
      assert.equal(state.tasks.length, 1);
      assert.equal(state.tasks[0].id, block.taskId);
      assert.equal(state.tasks[0].title, "Atividade original");
      assert.equal(state.tasks[0].dueDate, null);
      assert.equal(state.tasks[0].plannedDate, "2026-12-10");
      assert.equal(
        (await h.one<CurriculumActivity>("activities", activityId))
          .originalDate,
        "2026-12-09",
      );
      await assert.rejects(
        h.schedule(subjectId, activityId, "2026-12-11"),
        code("DEPENDENCY_CONFLICT"),
      );
      await assert.rejects(
        h.schedule(await h.subject("Outra matéria"), activityId),
        code("DEPENDENCY_CONFLICT"),
      );
      assert.equal((await h.page<StudyBlock>("blocks")).total, 1);
      const overview = (await h.store.queryStudies(
        h.store.owner.id,
        "pessoal",
        { collection: "overview" },
      )) as StudyOverview;
      assert.equal(
        overview.agenda?.today.items.filter(
          (item) => item.taskId === block.taskId,
        ).length,
        1,
      );
      const calendar = await h.store.getCalendar(
        h.store.owner.id,
        "pessoal",
        "2026-12-10",
        "2026-12-10",
      );
      assert.equal(
        calendar.items.filter(
          (item) =>
            item.linkedTaskId === block.taskId ||
            item.sourceId === block.taskId,
        ).length,
        1,
      );
      const central = await h.store.getDayOverview(h.store.owner.id, "pessoal");
      assert.equal(
        central.priorities.filter((item) => item.taskId === block.taskId)
          .length,
        1,
      );
    } finally {
      await h.close();
    }
  });

  it("replaneja e desfaz bloco+tarefa após parcial, preservando prazo, relato e identidades; rejeita prévia/desfazer obsoletos", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const { curriculumId, activityId } = await h.curriculum(subjectId);
      await h.schedule(subjectId, activityId);
      const block = (await h.page<StudyBlock>("blocks")).items[0];
      const taskId = block.taskId!;
      await h.run({
        type: "task.configure",
        scope: "pessoal",
        taskId,
        expectedVersion: 1,
        priority: "normal",
        dueDate: "2026-12-18",
        estimateMinutes: 45,
        parentTaskId: null,
        dependencyIds: [],
      });
      await h.run({
        type: "task.details",
        scope: "pessoal",
        taskId,
        expectedVersion: 2,
        dueKind: "external",
        dueSource: "Prova confirmada",
        dueTime: null,
        plannedDate: "2026-12-10",
        plannedTime: "11:00",
        planningFlexible: true,
        restDayException: "",
      });
      const report = await h.run({
        type: "studyActivity.report",
        scope: "pessoal",
        ...(await h.report(curriculumId, activityId, "partial")),
        taskUpdates: [
          {
            taskId,
            expectedVersion: 3,
            action: "progress",
            note: "Faltam exercícios",
          },
        ],
      });
      const request: StudyReplanRequest = {
        curriculumId,
        expectedVersion: (
          await h.one<StudyCurriculum>("curricula", curriculumId)
        ).version,
        moves: [
          {
            activityIds: [activityId],
            date: "2026-12-11",
            time: "12:00",
            minutes: 30,
          },
        ],
      };
      const preview = () =>
        h.store.previewStudies(h.store.owner.id, "pessoal", {
          kind: "replan",
          request,
        });
      const apply = (p: StudyPreview, operationId?: string) =>
        h.run(
          {
            type: "studyCurriculum.replan",
            scope: "pessoal",
            ...request,
            expectedRevision: p.revision,
            fingerprint: p.fingerprint,
          },
          operationId,
        );
      const stale = await preview();
      await h.subject("Mudança concorrente");
      await assert.rejects(apply(stale), code("VERSION_CONFLICT"));
      assert.equal(
        (await h.one<StudyBlock>("blocks", block.id)).date,
        "2026-12-10",
      );
      const p = await preview(),
        op = randomUUID();
      const applied = await apply(p, op);
      assert.equal((await apply(p, op)).receipt.replayed, true);
      let moved = await h.one<StudyBlock>("blocks", block.id);
      let task = (
        await h.store.getState(h.store.owner.id, "pessoal")
      ).tasks.find((t) => t.id === taskId)!;
      assert.equal(moved.taskId, taskId);
      assert.equal(moved.status, "planned");
      assert.equal(moved.date, "2026-12-11");
      assert.equal(task.plannedDate, moved.date);
      assert.equal(task.plannedTime, moved.time);
      assert.equal(task.estimateMinutes, 30);
      assert.equal(task.dueDate, "2026-12-18");
      assert.equal(task.dueSource, "Prova confirmada");
      const agenda = (
        (await h.store.queryStudies(h.store.owner.id, "pessoal", {
          collection: "overview",
        })) as StudyOverview
      ).agenda!;
      assert.equal(
        agenda.today.items.filter((i) => i.taskId === taskId).length,
        0,
      );
      assert.equal(
        agenda.tomorrow.items.filter((i) => i.taskId === taskId).length,
        1,
      );
      const calendar = await h.store.getCalendar(
        h.store.owner.id,
        "pessoal",
        "2026-12-10",
        "2026-12-11",
      );
      assert.equal(
        calendar.items.filter(
          (i) => i.linkedTaskId === taskId || i.sourceId === taskId,
        ).length,
        1,
      );
      await h.run({
        type: "studyCurriculum.undo",
        scope: "pessoal",
        id: applied.receipt.entityId,
        expectedVersion: 1,
      });
      moved = await h.one<StudyBlock>("blocks", block.id);
      task = (await h.store.getState(h.store.owner.id, "pessoal")).tasks.find(
        (t) => t.id === taskId,
      )!;
      assert.equal(moved.date, "2026-12-10");
      assert.equal(task.plannedDate, moved.date);
      assert.equal(task.estimateMinutes, 45);
      assert.equal(task.dueDate, "2026-12-18");
      const activity = await h.one<CurriculumActivity>(
        "activities",
        activityId,
      );
      assert.equal(activity.status, "partial");
      assert.equal(activity.originalDate, "2026-12-09");
      assert.equal(activity.reportId, report.receipt.entityId);
      assert.equal((await h.page<StudyReport>("reports")).total, 1);
      request.expectedVersion = (
        await h.one<StudyCurriculum>("curricula", curriculumId)
      ).version;
      const next = await apply(await preview());
      task = (await h.store.getState(h.store.owner.id, "pessoal")).tasks.find(
        (t) => t.id === taskId,
      )!;
      await h.run({
        type: "task.update",
        scope: "pessoal",
        taskId,
        expectedVersion: task.version,
        title: "Edição posterior",
      });
      await assert.rejects(
        h.run({
          type: "studyCurriculum.undo",
          scope: "pessoal",
          id: next.receipt.entityId,
          expectedVersion: 1,
        }),
        code("VERSION_CONFLICT"),
      );
      assert.equal(
        (await h.one<StudyBlock>("blocks", block.id)).date,
        "2026-12-11",
      );
      assert.equal((await h.page("sessions")).total, 0);
    } finally {
      await h.close();
    }
  });

  it("bloqueia planejamento isolado em tarefa/lote/Central sem bloquear metadados ou registros legados independentes", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const { curriculumId, activityId } = await h.curriculum(subjectId);
      await h.schedule(subjectId, activityId);
      const block = (await h.page<StudyBlock>("blocks")).items[0],
        taskId = block.taskId!;
      const details = {
        type: "task.details",
        scope: "pessoal",
        taskId,
        expectedVersion: 1,
        dueKind: "target",
        dueSource: "",
        dueTime: null,
        plannedDate: "2026-12-11",
        plannedTime: "11:00",
        planningFlexible: true,
        restDayException: "",
      } as const;
      const linkedConflict = (e: unknown) =>
        e instanceof DomainError &&
        e.code === "DEPENDENCY_CONFLICT" &&
        e.message.includes("Reagendar em Estudos");
      await assert.rejects(h.run(details), linkedConflict);
      await assert.rejects(
        h.run({
          type: "task.configure",
          scope: "pessoal",
          taskId,
          expectedVersion: 1,
          priority: "normal",
          dueDate: null,
          estimateMinutes: 60,
          parentTaskId: null,
          dependencyIds: [],
        }),
        linkedConflict,
      );
      await assert.rejects(
        h.run({
          type: "task.batch",
          scope: "pessoal",
          items: [{ taskId, expectedVersion: 1 }],
          patch: { plannedDate: "2026-12-11" },
        }),
        linkedConflict,
      );
      const task = (
        await h.store.getState(h.store.owner.id, "pessoal")
      ).tasks.find((t) => t.id === taskId)!;
      assert.equal(task.version, 1);
      assert.equal(task.plannedDate, block.date);
      assert.equal(task.estimateMinutes, 45);
      const dayPreview = await h.store.previewReplan(
        h.store.owner.id,
        "pessoal",
        { day: "2026-12-11", taskIds: [taskId] },
      );
      assert.equal(dayPreview.moves.length, 0);
      assert.equal(dayPreview.skipped[0].reason, "STUDY_LINKED");
      await assert.rejects(
        h.run({
          type: "dayPlan.replan",
          scope: "pessoal",
          day: "2026-12-11",
          fingerprint: dayPreview.fingerprint,
          moves: [
            {
              taskId,
              expectedVersion: 1,
              plannedDate: "2026-12-11",
              plannedTime: "11:00",
            },
          ],
        }),
        code("VERSION_CONFLICT"),
      );

      // Discardable fixture models a legacy Central batch from before the study association existed.
      const batchId = randomUUID();
      await h.store.runHostedAuth(async (tx) => {
        await tx.query(
          "INSERT INTO day_plan_batches(id,owner_id,scope,day,status,items,operation_id,version,source,created_at) VALUES($1,$2,'pessoal','2026-12-10','applied',$3::jsonb,$4,1,'user',$5)",
          [
            batchId,
            h.store.owner.id,
            JSON.stringify([
              {
                taskId,
                before: {
                  plannedDate: "2026-12-11",
                  plannedTime: "11:00",
                  version: 0,
                },
                after: {
                  plannedDate: "2026-12-10",
                  plannedTime: "11:00",
                  version: 1,
                },
              },
            ]),
            randomUUID(),
            h.now.toISOString(),
          ],
        );
      });
      await assert.rejects(
        h.run({
          type: "dayPlan.undo",
          scope: "pessoal",
          id: batchId,
          expectedVersion: 1,
        }),
        linkedConflict,
      );
      assert.equal(
        (await h.store.getDayPlanBatch(h.store.owner.id, "pessoal", batchId))
          .status,
        "applied",
      );

      // Legacy mismatch is not a reason to block unrelated titles, priorities or another task.
      await h.store.runHostedAuth(async (tx) => {
        await tx.query(
          "UPDATE study_blocks SET date='2026-12-09',data=jsonb_set(data,'{date}','\"2026-12-09\"'::jsonb) WHERE owner_id=$1 AND id=$2",
          [h.store.owner.id, block.id],
        );
      });
      await h.run({
        type: "task.update",
        scope: "pessoal",
        taskId,
        expectedVersion: 1,
        title: "Título corrigido",
      });
      await h.run({
        type: "task.configure",
        scope: "pessoal",
        taskId,
        expectedVersion: 2,
        priority: "high",
        dueDate: null,
        estimateMinutes: 45,
        parentTaskId: null,
        dependencyIds: [],
      });
      const unrelated = await h.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Outra tarefa",
        dueDate: null,
      });
      await h.run({
        ...details,
        taskId: unrelated.receipt.entityId,
        plannedTime: null,
      });
      const request: StudyReplanRequest = {
        curriculumId,
        expectedVersion: (
          await h.one<StudyCurriculum>("curricula", curriculumId)
        ).version,
        moves: [
          {
            activityIds: [activityId],
            date: "2026-12-11",
            time: "13:00",
            minutes: 30,
          },
        ],
      };
      const preview = await h.store.previewStudies(
        h.store.owner.id,
        "pessoal",
        { kind: "replan", request },
      );
      await h.run({
        type: "studyCurriculum.replan",
        scope: "pessoal",
        ...request,
        expectedRevision: preview.revision,
        fingerprint: preview.fingerprint,
      });
      const repaired = (
        await h.store.getState(h.store.owner.id, "pessoal")
      ).tasks.find((t) => t.id === taskId)!;
      assert.equal(repaired.plannedDate, "2026-12-11");
      assert.equal(repaired.plannedTime, "13:00");
      assert.equal(
        (await h.one<StudyBlock>("blocks", block.id)).date,
        repaired.plannedDate,
      );
    } finally {
      await h.close();
    }
  });

  it("mantém relato+tarefa atômicos, rejeita homônima e reabre por retificação com histórico", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const { curriculumId, activityId } = await h.curriculum(subjectId);
      await h.schedule(subjectId, activityId);
      const block = (await h.page<StudyBlock>("blocks")).items[0];
      const taskId = block.taskId!;
      const twin = await h.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Atividade original",
        dueDate: null,
      });
      const initial = await h.report(curriculumId, activityId);
      await assert.rejects(
        h.run({
          type: "studyActivity.report",
          scope: "pessoal",
          ...initial,
          taskUpdates: [
            {
              taskId: twin.receipt.entityId,
              expectedVersion: 1,
              action: "complete",
              note: "",
            },
          ],
        }),
        code("DEPENDENCY_CONFLICT"),
      );
      await assert.rejects(
        h.run({
          type: "studyActivity.report",
          scope: "pessoal",
          ...initial,
          taskUpdates: [
            { taskId, expectedVersion: 999, action: "complete", note: "" },
          ],
        }),
        code("VERSION_CONFLICT"),
      );
      assert.equal(
        (await h.one<CurriculumActivity>("activities", activityId)).status,
        "unknown",
      );
      assert.equal((await h.page("reports")).total, 0);
      await h.run({
        type: "checklist.create",
        scope: "pessoal",
        taskId,
        expectedVersion: 1,
        text: "Confirmar exercícios",
        required: true,
      });
      const withChecklist = {
        type: "studyActivity.report",
        scope: "pessoal",
        ...initial,
        taskUpdates: [
          { taskId, expectedVersion: 2, action: "complete", note: "" },
        ],
      } as const;
      await assert.rejects(
        h.run(withChecklist),
        (e: unknown) => e instanceof DomainError,
      );
      assert.equal((await h.page("reports")).total, 0);
      const finish = {
        ...withChecklist,
        taskUpdates: [
          {
            taskId,
            expectedVersion: 2,
            action: "complete",
            note: "Confirmação explícita",
            resolveChecklist: true,
          },
        ],
      } as const;
      const op = randomUUID();
      const completed = await h.run(finish, op);
      assert.equal((await h.run(finish, op)).receipt.replayed, true);
      assert.equal((await h.page("reports")).total, 1);
      let state = await h.store.getState(h.store.owner.id, "pessoal");
      assert.equal(
        state.tasks.find((t) => t.id === taskId)?.status,
        "completed",
      );
      assert.notEqual(
        state.tasks.find((t) => t.id === twin.receipt.entityId)?.status,
        "completed",
      );
      const reopen = await h.report(curriculumId, activityId, "not_done");
      await assert.rejects(
        h.run({ type: "studyActivity.report", scope: "pessoal", ...reopen }),
        code("INVALID_STATE"),
      );
      await h.run({
        type: "studyActivity.report",
        scope: "pessoal",
        ...reopen,
        correctsReportId: completed.receipt.entityId,
        taskUpdates: [
          {
            taskId,
            expectedVersion: state.tasks.find((t) => t.id === taskId)!.version,
            action: "reopen",
            note: "Retificação confirmada",
          },
        ],
      });
      state = await h.store.getState(h.store.owner.id, "pessoal");
      assert.notEqual(
        state.tasks.find((t) => t.id === taskId)?.status,
        "completed",
      );
      assert.equal((await h.page("reports")).total, 2);
      assert.equal(
        (await h.one<StudyBlock>("blocks", block.id)).status,
        "planned",
      );
      assert.equal(
        (await h.one<CurriculumActivity>("activities", activityId))
          .originalDate,
        "2026-12-09",
      );
      assert.equal((await h.page("sessions")).total, 0); // outcome never invents elapsed time
    } finally {
      await h.close();
    }
  });

  it("retifica conclusão para parcial ou não realizado restaurando o bloco exato da tarefa ainda aberta", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const { curriculumId, activityId } = await h.curriculum(subjectId);
      await h.schedule(subjectId, activityId);
      const block = (await h.page<StudyBlock>("blocks")).items[0];
      const firstDone = await h.run({
        type: "studyActivity.report",
        scope: "pessoal",
        ...(await h.report(curriculumId, activityId)),
      });
      assert.equal(
        (await h.one<StudyBlock>("blocks", block.id)).status,
        "cancelled",
      );
      await h.run({
        type: "studyActivity.report",
        scope: "pessoal",
        ...(await h.report(curriculumId, activityId, "partial")),
        correctsReportId: firstDone.receipt.entityId,
        taskUpdates: [
          {
            taskId: block.taskId!,
            expectedVersion: 1,
            action: "progress",
            note: "Ainda falta parte",
          },
        ],
      });
      let restored = await h.one<StudyBlock>("blocks", block.id);
      assert.equal(restored.status, "planned");
      assert.equal(restored.taskId, block.taskId);
      assert.equal(restored.date, block.date);
      await h.schedule(subjectId, activityId);
      assert.equal((await h.page("blocks")).total, 1);
      const secondDone = await h.run({
        type: "studyActivity.report",
        scope: "pessoal",
        ...(await h.report(curriculumId, activityId)),
      });
      await h.run({
        type: "studyActivity.report",
        scope: "pessoal",
        ...(await h.report(curriculumId, activityId, "not_done")),
        correctsReportId: secondDone.receipt.entityId,
      });
      restored = await h.one<StudyBlock>("blocks", block.id);
      assert.equal(restored.status, "planned");
      assert.equal(restored.date, block.date);
      assert.equal(restored.taskId, block.taskId);
      assert.equal(
        (await h.store.getState(h.store.owner.id, "pessoal")).tasks.length,
        1,
      );
      assert.equal(
        (await h.one<CurriculumActivity>("activities", activityId))
          .originalDate,
        "2026-12-09",
      );
      assert.equal((await h.page("reports")).total, 4);
      const overview = (await h.store.queryStudies(
        h.store.owner.id,
        "pessoal",
        { collection: "overview" },
      )) as StudyOverview;
      assert.equal(
        overview.agenda?.today.items.filter(
          (item) => item.taskId === block.taskId,
        ).length,
        1,
      );
    } finally {
      await h.close();
    }
  });

  it("preserva uma sessão entre pausas/recarga; falha do resultado é retomável sem duplicar tempo", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const { curriculumId, activityId } = await h.curriculum(subjectId);
      await h.schedule(subjectId, activityId);
      const block = (await h.page<StudyBlock>("blocks")).items[0];
      const start = await h.run({
        type: "studySession.start",
        scope: "pessoal",
        subjectId,
        curriculumId,
        activityIds: [activityId],
        taskId: block.taskId,
        blockId: block.id,
        referenceId: null,
        topic: "Atividade original",
        pomodoro: { focusMinutes: 25, breakMinutes: 5 },
      });
      const id = start.receipt.entityId;
      const activeOverview = (await h.store.queryStudies(
        h.store.owner.id,
        "pessoal",
        { collection: "overview" },
      )) as StudyOverview;
      assert.equal(
        activeOverview.agenda?.today.items.filter(
          (item) => item.taskId === block.taskId,
        ).length,
        1,
      );
      await assert.rejects(
        h.run({
          type: "focus.start",
          scope: "pessoal",
          activity: "free",
          taskId: null,
          label: "Foco concorrente",
          focusMinutes: 25,
          breakMinutes: 5,
        }),
        code("INVALID_STATE"),
      );
      h.now.setTime(h.now.getTime() + 120_000);
      await h.run({
        type: "studySession.pause",
        scope: "pessoal",
        id,
        expectedVersion: 1,
      });
      let session = await h.one<StudySession>("sessions", id);
      assert.equal(session.effectiveSeconds, 120);
      assert.equal(session.pausedAt, h.now.toISOString());
      h.now.setTime(h.now.getTime() + 300_000);
      await h.reopen();
      session = await h.one<StudySession>("sessions", id);
      assert.deepEqual(session.activityIds, [activityId]);
      assert.equal(session.status, "paused");
      const another = await h.curriculum(subjectId);
      await assert.rejects(
        h.run({
          type: "studySession.classify",
          scope: "pessoal",
          id,
          expectedVersion: session.version,
          subjectId,
          taskId: block.taskId,
          referenceId: null,
          topic: "Troca indevida",
          curriculumId: another.curriculumId,
        }),
        code("DEPENDENCY_CONFLICT"),
      );
      await h.run({
        type: "studySession.resume",
        scope: "pessoal",
        id,
        expectedVersion: session.version,
      });
      session = await h.one<StudySession>("sessions", id);
      assert.equal(session.resumedAt, h.now.toISOString());
      h.now.setTime(h.now.getTime() + 180_000);
      const outcome = await h.report(curriculumId, activityId);
      const op = randomUUID();
      const command = {
        type: "studySession.finish",
        scope: "pessoal",
        id,
        expectedVersion: session.version,
        note: "",
        outcome: {
          ...outcome,
          taskUpdates: [
            {
              taskId: block.taskId!,
              expectedVersion: 999,
              action: "complete",
              note: "",
            },
          ],
        },
      } as const;
      await h.run(command, op);
      assert.equal((await h.run(command, op)).receipt.replayed, true);
      session = await h.one<StudySession>("sessions", id);
      assert.equal(session.effectiveSeconds, 300);
      assert.equal(session.status, "completed");
      assert.equal(session.outcome?.status, "pending");
      assert.equal(session.outcome?.error?.code, "VERSION_CONFLICT");
      assert.equal((await h.page("reports")).total, 0);
      assert.equal(
        (await h.page("sessions", { outcomeStatus: "pending" })).total,
        1,
      );
      await h.reopen();
      const currentTask = (
        await h.store.getState(h.store.owner.id, "pessoal")
      ).tasks.find((t) => t.id === block.taskId)!;
      await h.run({
        type: "studyActivity.report",
        scope: "pessoal",
        ...(await h.report(curriculumId, activityId)),
        sessionId: id,
        taskUpdates: [
          {
            taskId: currentTask.id,
            expectedVersion: currentTask.version,
            action: "complete",
            note: "",
          },
        ],
      });
      session = await h.one<StudySession>("sessions", id);
      assert.equal(session.outcome?.status, "recorded");
      assert.equal(session.effectiveSeconds, 300);
      assert.equal((await h.page("sessions")).total, 1);
      assert.equal(
        (await h.page("sessions", { outcomeStatus: "pending" })).total,
        0,
      );
      const focus = (await h.store.queryFocus(h.store.owner.id, "pessoal", {
        view: "report",
      })) as FocusReport;
      assert.equal(focus.executions.length, 0);
      const overview = (await h.store.queryStudies(
        h.store.owner.id,
        "pessoal",
        { collection: "overview" },
      )) as StudyOverview;
      assert.equal(overview.measuredSeconds, 300);
      assert.equal(overview.doneActivities, 1);
    } finally {
      await h.close();
    }
  });

  it("recupera lacuna incerta e permite encerrar sem resultado ou conclusão automática", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const { curriculumId, activityId } = await h.curriculum(subjectId);
      const start = await h.run({
        type: "studySession.start",
        scope: "pessoal",
        subjectId,
        curriculumId,
        activityIds: [activityId],
        taskId: null,
        blockId: null,
        referenceId: null,
        topic: "Sem agendamento obrigatório",
      });
      const id = start.receipt.entityId;
      h.now.setTime(h.now.getTime() + 1500_000);
      await h.run({
        type: "studySession.heartbeat",
        scope: "pessoal",
        id,
        expectedVersion: 1,
      });
      let session = await h.one<StudySession>("sessions", id);
      assert.equal(session.status, "recovery_required");
      assert.equal(session.effectiveSeconds, 0);
      await assert.rejects(
        h.run({
          type: "studySession.confirmRecovery",
          scope: "pessoal",
          id,
          expectedVersion: session.version,
          seconds: 1501,
          note: "Tempo demais",
        }),
        code("VALIDATION_ERROR"),
      );
      await h.run({
        type: "studySession.confirmRecovery",
        scope: "pessoal",
        id,
        expectedVersion: session.version,
        seconds: 600,
        note: "Confirmei dez minutos",
      });
      session = await h.one<StudySession>("sessions", id);
      await h.run({
        type: "studySession.finish",
        scope: "pessoal",
        id,
        expectedVersion: session.version,
        note: "Resultado será registrado depois",
      });
      session = await h.one<StudySession>("sessions", id);
      assert.equal(session.confirmedSeconds, 600);
      assert.equal(session.outcome, undefined);
      assert.equal(
        (await h.one<CurriculumActivity>("activities", activityId)).status,
        "unknown",
      );
      assert.equal((await h.page("reports")).total, 0);
    } finally {
      await h.close();
    }
  });

  it("mantém ativo no limite do pulso e exige confirmação após ultrapassá-lo", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const { curriculumId, activityId } = await h.curriculum(subjectId);
      const start = await h.run({
        type: "studySession.start",
        scope: "pessoal",
        subjectId,
        curriculumId,
        activityIds: [activityId],
        taskId: null,
        blockId: null,
        referenceId: null,
        topic: "Retorno de aba suspensa",
      });
      const id = start.receipt.entityId;

      h.now.setTime(h.now.getTime() + STUDY_HEARTBEAT_TOLERANCE_MS);
      await h.run({
        type: "studySession.heartbeat",
        scope: "pessoal",
        id,
        expectedVersion: 1,
      });
      let session = await h.one<StudySession>("sessions", id);
      assert.equal(session.status, "active");
      assert.equal(
        session.measuredSeconds,
        STUDY_HEARTBEAT_TOLERANCE_MS / 1000,
      );

      h.now.setTime(h.now.getTime() + STUDY_HEARTBEAT_TOLERANCE_MS + 1);
      await h.run({
        type: "studySession.heartbeat",
        scope: "pessoal",
        id,
        expectedVersion: session.version,
      });
      session = await h.one<StudySession>("sessions", id);
      assert.equal(session.status, "recovery_required");
      assert.equal(session.measuredSeconds, STUDY_HEARTBEAT_TOLERANCE_MS / 1000);
      assert.equal(
        Date.parse(session.recoveryTo!) - Date.parse(session.recoveryFrom!),
        STUDY_HEARTBEAT_TOLERANCE_MS + 1,
      );
    } finally {
      await h.close();
    }
  });

  it("um bloco com duas atividades exige o conjunto completo antes de concluir sua tarefa", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const created = await h.run({
        type: "studyCurriculum.create",
        scope: "pessoal",
        subjectId,
        projectId: null,
        referenceId: null,
        title: "Bloco conjunto",
        sourceHash: null,
        activities: ["Primeira parte", "Segunda parte"].map((title) => ({
          title,
          kind: "lesson" as const,
          pages: [],
          referenceIds: [],
          originalDate: null,
          estimateMinutes: 20,
        })),
      });
      const curriculumId = created.receipt.entityId;
      const activities = (
        await h.page<CurriculumActivity>("activities", { curriculumId })
      ).items;
      await h.schedule(subjectId, activities[0].id);
      const block = (await h.page<StudyBlock>("blocks")).items[0];
      // Discardable fixture: multi-activity blocks are also produced by curriculum replanning.
      await h.store.runHostedAuth(async (tx) => {
        await tx.query(
          "UPDATE study_blocks SET data=jsonb_set(data,'{activityIds}',$3::jsonb) WHERE owner_id=$1 AND id=$2",
          [
            h.store.owner.id,
            block.id,
            JSON.stringify(activities.map((a) => a.id)),
          ],
        );
        await tx.query(
          "INSERT INTO study_block_activities(owner_id,scope,curriculum_id,block_id,activity_id) VALUES($1,'pessoal',$2,$3,$4)",
          [h.store.owner.id, curriculumId, block.id, activities[1].id],
        );
      });
      const single = await h.report(curriculumId, activities[0].id);
      await assert.rejects(
        h.run({
          type: "studyActivity.report",
          scope: "pessoal",
          ...single,
          taskUpdates: [
            {
              taskId: block.taskId!,
              expectedVersion: 1,
              action: "complete",
              note: "",
            },
          ],
        }),
        code("DEPENDENCY_CONFLICT"),
      );
      assert.equal((await h.page("reports")).total, 0);
      await h.run({
        type: "studyActivity.report",
        scope: "pessoal",
        ...(await h.report(curriculumId, activities[0].id, "partial")),
        taskUpdates: [
          {
            taskId: block.taskId!,
            expectedVersion: 1,
            action: "progress",
            note: "Avanço confirmado",
          },
        ],
      });
      let state = await h.store.getState(h.store.owner.id, "pessoal");
      assert.equal(
        state.tasks.find((t) => t.id === block.taskId)?.status,
        "in_progress",
      );
      await h.run({
        type: "studyActivity.report",
        scope: "pessoal",
        ...(await h.report(curriculumId, activities[0].id)),
        activityIds: activities.map((a) => a.id),
        taskUpdates: [
          {
            taskId: block.taskId!,
            expectedVersion: state.tasks.find((t) => t.id === block.taskId)!
              .version,
            action: "complete",
            note: "Ambas realizadas",
          },
        ],
      });
      state = await h.store.getState(h.store.owner.id, "pessoal");
      assert.equal(
        state.tasks.find((t) => t.id === block.taskId)?.status,
        "completed",
      );
      assert.equal(
        (await h.page<CurriculumActivity>("activities")).items.filter(
          (a) => a.status === "done",
        ).length,
        2,
      );
    } finally {
      await h.close();
    }
  });

  it("aplica limites por grupo e por dia civil, adiamento, retenção e repetição FSRS persistida", async () => {
    const h = await fixture();
    try {
      // Local midnight occurs while the UTC day is still the previous day.
      h.now.setTime(Date.parse("2026-12-10T23:10:00Z"));
      const groupSubject = await h.subject("Grupo");
      await h.run({
        type: "studySettings.save",
        scope: "pessoal",
        desiredRetention: 0.9,
        newCardsPerDay: 1,
        maxReviewsPerDay: 1,
        groups: [
          {
            id: "group-one",
            name: "Grupo",
            desiredRetention: 0.85,
            newCardsPerDay: 1,
            subjectIds: [groupSubject],
          },
        ],
      });
      const card = async (
        subjectId: string | null,
        plannedDate = "2026-12-11",
      ) =>
        (
          await h.run({
            type: "studyReview.create",
            scope: "pessoal",
            subjectId,
            referenceId: null,
            sessionId: null,
            evaluationId: null,
            mode: "fsrs",
            title: "Cartão",
            prompt: "Pergunta",
            answer: "Resposta",
            plannedDate,
          })
        ).receipt.entityId;
      const first = await card(null),
        second = await card(null),
        grouped = await card(groupSubject),
        deferred = await card(null);
      const beforeDeferral = await h.one<StudyReview>("reviews", deferred);
      await h.run({
        type: "studyReview.update",
        scope: "pessoal",
        id: deferred,
        expectedVersion: beforeDeferral.version,
        title: beforeDeferral.title,
        prompt: beforeDeferral.prompt,
        answer: beforeDeferral.answer,
        plannedDate: "2026-12-12",
      });
      const afterDeferral = await h.one<StudyReview>("reviews", deferred);
      assert.deepEqual(afterDeferral.fsrs, beforeDeferral.fsrs);
      assert.equal(afterDeferral.dueAt, beforeDeferral.dueAt);
      assert.equal(
        (await h.page("review-logs", { reviewId: deferred })).total,
        0,
      );
      const suggestion = await h.run({
        type: "studyReview.create",
        scope: "pessoal",
        subjectId: null,
        referenceId: null,
        sessionId: null,
        evaluationId: null,
        mode: "fsrs",
        title: "Sugestão de IA",
        prompt: "Revisar conteúdo",
        answer: "Confirmar fonte",
        plannedDate: "2026-12-11",
        origin: "ai_suggestion",
      });
      const unvalidated = await h.one<StudyReview>(
        "reviews",
        suggestion.receipt.entityId,
      );
      assert.equal(unvalidated.validated, false);
      await h.run({
        type: "studyReview.update",
        scope: "pessoal",
        id: unvalidated.id,
        expectedVersion: unvalidated.version,
        title: unvalidated.title,
        prompt: unvalidated.prompt,
        answer: unvalidated.answer,
        plannedDate: "2026-12-12",
      });
      assert.equal(
        (await h.one<StudyReview>("reviews", unvalidated.id)).validated,
        false,
      );
      const answer = async (id: string, op?: string) => {
        const review = await h.one<StudyReview>("reviews", id);
        return h.run(
          {
            type: "studyReview.record",
            scope: "pessoal",
            id,
            expectedVersion: review.version,
            rating: 1,
            response: "Resposta real",
            reviewedAt: h.now.toISOString(),
            nextDate: null,
          },
          op,
        );
      };
      h.now.setTime(h.now.getTime() + 1000);
      assert.equal(
        (await h.one<StudyReview>("reviews", deferred)).eligibility?.reason,
        "deferred",
      );
      await assert.rejects(answer(deferred), code("INVALID_STATE"));
      const review = await h.one<StudyReview>("reviews", first);
      const request = {
        type: "studyReview.record",
        scope: "pessoal",
        id: first,
        expectedVersion: review.version,
        rating: 1,
        response: "",
        reviewedAt: h.now.toISOString(),
        nextDate: null,
      } as const;
      const op = randomUUID();
      await h.run(request, op);
      assert.equal((await h.run(request, op)).receipt.replayed, true);
      assert.equal(
        (await h.one<StudyReview>("reviews", second)).eligibility?.reason,
        "new_limit",
      );
      assert.equal(
        (await h.one<StudyReview>("reviews", grouped)).eligibility?.canReview,
        true,
      );
      await answer(grouped);
      assert.equal(
        (await h.one<StudyReview>("reviews", grouped)).fsrs?.config
          .desiredRetention,
        0.85,
      );
      await assert.rejects(answer(first), code("INVALID_STATE")); // exact dueAt, not just today's date
      let updated = await h.one<StudyReview>("reviews", first);
      h.now.setTime(Date.parse(updated.dueAt) + 1000);
      await answer(first);
      updated = await h.one<StudyReview>("reviews", first);
      h.now.setTime(Date.parse(updated.dueAt) + 1000);
      assert.equal(
        (await h.one<StudyReview>("reviews", first)).eligibility?.reason,
        "review_limit",
      );
      await assert.rejects(answer(first), code("INVALID_STATE"));
      const overview = (await h.store.queryStudies(
        h.store.owner.id,
        "pessoal",
        { collection: "overview" },
      )) as StudyOverview;
      assert.equal(overview.today, "2026-12-11");
      assert.equal(overview.reviewLoad?.newStudiedToday, 2);
      assert.equal(overview.reviewLoad?.reviewsDoneToday, 1);
      await h.reopen();
      assert.equal((await h.one<StudyReview>("reviews", first)).repetitions, 2);
      assert.equal((await h.page("review-logs", { reviewId: first })).total, 2);
      await h.run({
        type: "schedulingPolicy.save",
        scope: "pessoal",
        expectedVersion: 0,
        policy: {
          timezone: "Europe/Madrid",
          restDays: [0, 6],
          planningStart: "08:00",
          planningEnd: "20:00",
          workWindowStart: "09:00",
          workWindowEnd: "17:00",
          workMinutes: 0,
          breakMinutes: 0,
          restDayExceptions: [],
        },
      });
      h.now.setTime(Date.parse("2026-12-12T10:00:00Z"));
      assert.equal(
        (await h.one<StudyReview>("reviews", second)).eligibility?.reason,
        "rest",
      );
      await assert.rejects(answer(second), code("INVALID_STATE"));
    } finally {
      await h.close();
    }
  });

  it("preserva FSRS determinístico, valida notas/retenção e adia apresentação no descanso sem mover dueAt", async () => {
    const now = new Date("2026-12-11T12:00:00Z");
    const state = await createFsrsState(now, { desiredRetention: 0.9 });
    const original = JSON.stringify(state);
    for (const grade of [1, 2, 3, 4] as const) {
      const a = await advanceFsrsState(
        state,
        grade,
        new Date(now.getTime() + 1000),
      );
      const b = await advanceFsrsState(
        state,
        grade,
        new Date(now.getTime() + 1000),
      );
      assert.deepEqual(a, b);
      assert.equal(JSON.stringify(state), original);
      assert.equal(a.state.card.reps, 1);
      await assert.rejects(
        advanceFsrsState(a.state, grade, new Date(now.getTime() + 1000)),
        code("INVALID_STATE"),
      );
    }
    await assert.rejects(
      createFsrsState(now, { desiredRetention: 1 }),
      code("INVALID_STATE"),
    );
    await assert.rejects(
      advanceFsrsState(state, 0 as 1, now),
      code("VALIDATION_ERROR"),
    );
    const policy = {
      timezone: "Europe/Madrid",
      restDays: [0, 6],
      planningStart: "08:00",
      planningEnd: "20:00",
      workWindowStart: "09:00",
      workWindowEnd: "17:00",
      workMinutes: 0,
      breakMinutes: 0,
      restDayExceptions: [],
    };
    assert.equal(fsrsPlannedDate("2026-12-12T10:00:00Z", policy), "2026-12-14");
    assert.equal(JSON.stringify(state), original);
  });

  it("REST/MCP mantêm confirmação, idempotência e grants de cada efeito composto", async () => {
    const h = await fixture();
    const server = createServer();
    try {
      const subjectId = await h.subject();
      const { curriculumId, activityId } = await h.curriculum(subjectId);
      await h.schedule(subjectId, activityId);
      const taskId = (await h.page<StudyBlock>("blocks")).items[0].taskId!;
      const full = await issueDotCredentialScoped(h.store, {
        scopes: ["pessoal"],
        grants: ["*:*"],
      });
      const studyOnly = await issueDotCredentialScoped(h.store, {
        scopes: ["pessoal"],
        grants: ["studies:read", "studies:update"],
      });
      const handler = createRequestHandler(
        { store: h.store },
        { localPort: () => (server.address() as AddressInfo).port },
      );
      server.on("request", (req, res) => {
        if (req.url === "/api/mcp") void handleMcpRequest(req, res, h.store);
        else void handler(req, res);
      });
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const session = await h.run({
        type: "studySession.record",
        scope: "pessoal",
        subjectId,
        taskId: null,
        blockId: null,
        referenceId: null,
        topic: "Registro API",
        date: "2026-12-10",
        seconds: 300,
        note: "",
      });
      const sessionRead = await fetch(
        `${base}/api/v1/study/sessions/${session.receipt.entityId}?scope=pessoal`,
        { headers: { authorization: `Bearer ${full.token}` } },
      );
      assert.equal(sessionRead.status, 200);
      const sessionBody = (await sessionRead.json()) as StudySession & {
        items?: unknown;
      };
      assert.equal(sessionBody.id, session.receipt.entityId);
      assert.equal(sessionBody.items, undefined);
      const outcome = {
        ...(await h.report(curriculumId, activityId)),
        taskUpdates: [
          { taskId, expectedVersion: 1, action: "complete", note: "" },
        ],
      };
      const denied = await fetch(
        `${base}/api/v1/study/curricula/${curriculumId}/reports?scope=pessoal`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${studyOnly.token}`,
            "content-type": "application/json",
            "idempotency-key": randomUUID(),
            "if-match": '"1"',
          },
          body: JSON.stringify(outcome),
        },
      );
      assert.equal(denied.status, 403);
      assert.equal((await h.page("reports")).total, 0);
      const op = randomUUID();
      const request = {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "imperador_execute_command",
          arguments: {
            operationId: op,
            command: {
              type: "studyActivity.report",
              scope: "pessoal",
              ...outcome,
            },
          },
        },
      };
      const response = await fetch(`${base}/api/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${full.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(request),
      });
      assert.equal(response.status, 200);
      const result = (await response.json()) as {
        result?: { isError?: boolean };
        error?: unknown;
      };
      assert.equal(result.error, undefined);
      assert.notEqual(result.result?.isError, true);
      assert.equal((await h.page("reports")).total, 1);
      assert.equal(
        (await h.store.getState(h.store.owner.id, "pessoal")).tasks.find(
          (t) => t.id === taskId,
        )?.status,
        "completed",
      );
    } finally {
      if (server.listening)
        await new Promise<void>((resolve) => server.close(() => resolve()));
      await h.close();
    }
  });
});
