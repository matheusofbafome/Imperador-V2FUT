import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  AutomationPreview,
  Command,
  NoticeList,
  Scope,
  StudyPage,
  CurriculumActivity,
} from "@imperador/contracts";
import { createStore } from "../src/v1/store";

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "imperador-intelligent-notices-"));
  const now = new Date("2026-12-10T10:00:00Z");
  let store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(store.owner.id, { command, operationId });
  const read = (
    status = "active",
    scope: Scope = "pessoal",
    extra: Record<string, unknown> = {},
  ) => store.queryNotices(store.owner.id, scope, { status, ...extra });
  const task = async (
    title: string,
    dueDate: string | null = null,
    scope: Scope = "pessoal",
  ) =>
    (await run({ type: "task.create", scope, projectId: null, title, dueDate }))
      .receipt.entityId;
  const taskRow = async (id: string) =>
    (await store.getState(store.owner.id, "pessoal")).tasks.find(
      (t) => t.id === id,
    )!;
  await run({
    type: "settings.update",
    scope: "pessoal",
    expectedVersion: 0,
    displayName: "Teste",
    timeZone: "UTC",
    hideFinanceValues: false,
  });
  return {
    get store() {
      return store;
    },
    now,
    run,
    read,
    task,
    taskRow,
    async close() {
      await store.close();
      await rm(dir, { recursive: true, force: true });
    },
    async reopen() {
      await store.close();
      store = await createStore({ dataDir: dir, clock: () => new Date(now) });
    },
  };
}
const notes = {
  observation: "Revisada",
  blockers: "",
  decision: "Manter",
  evidence: "Sintética",
  nextStep: "Executar depois",
  result: "",
};
describe("V2 avisos inteligentes", () => {
  it("preserves a multi-day snooze when the daily treatment occurrence changes, then resolves the original when its task ends", async () => {
    const h = await fixture();
    try {
      const taskId = await h.task("Revisão diária adiada");
      await h.store.generateNotices(h.now);
      const first = (await h.read()).items.find((n) => n.sourceId === taskId)!;
      await h.run({
        type: "notice.snooze",
        scope: "pessoal",
        id: first.id,
        expectedVersion: first.version,
        until: "2026-12-12T10:00:00.000Z",
      });
      h.now.setTime(Date.parse("2026-12-11T10:00:00.000Z"));
      await h.store.generateNotices(h.now);
      assert.ok(!(await h.read()).items.some((n) => n.sourceId === taskId));
      const snoozed = (await h.read("snoozed")).items.filter(
        (n) => n.sourceId === taskId,
      );
      assert.equal(snoozed.length, 1);
      assert.equal(snoozed[0].id, first.id);
      assert.equal(
        (await h.read("all")).items.filter((n) => n.sourceId === taskId).length,
        1,
      );
      await h.run({
        type: "task.progress",
        scope: "pessoal",
        taskId,
        expectedVersion: 1,
        kind: "complete",
        note: "Feita explicitamente",
      });
      assert.equal(
        (await h.read("snoozed")).items.filter((n) => n.sourceId === taskId)
          .length,
        0,
      );
      await h.store.generateNotices(h.now);
      assert.ok(
        (await h.read("resolved")).items.some((n) => n.id === first.id),
      );
      const dismissedTask = await h.task("Adiado e depois dispensado");
      await h.store.generateNotices(h.now);
      const second = (await h.read()).items.find(
        (n) => n.sourceId === dismissedTask,
      )!;
      await h.run({
        type: "notice.snooze",
        scope: "pessoal",
        id: second.id,
        expectedVersion: second.version,
        until: "2026-12-13T10:00:00.000Z",
      });
      h.now.setTime(Date.parse("2026-12-12T10:00:00.000Z"));
      await h.store.generateNotices(h.now);
      const carried = (await h.read("snoozed")).items.find(
        (n) => n.id === second.id,
      )!;
      await h.run({
        type: "notice.dismiss",
        scope: "pessoal",
        id: second.id,
        expectedVersion: carried.version,
      });
      await h.store.generateNotices(h.now);
      assert.ok(
        !(await h.read()).items.some((n) => n.sourceId === dismissedTask),
      );
      assert.equal(
        (await h.read("all")).items.filter((n) => n.sourceId === dismissedTask)
          .length,
        1,
      );
    } finally {
      await h.close();
    }
  });
  it("recalculates priority and treatment/dependency context without false urgency, duplicate alerts or changing tasks", async () => {
    const h = await fixture();
    try {
      const due = await h.task("Prazo de hoje", "2026-12-10"),
        future = await h.task("Futura", "2027-03-10"),
        dep = await h.task("Pré-requisito"),
        blocked = await h.task("Depende de outra");
      await h.task("Conteúdo profissional privado", null, "profissional");
      await h.run({
        type: "task.configure",
        scope: "pessoal",
        taskId: blocked,
        expectedVersion: 1,
        priority: "high",
        dueDate: null,
        estimateMinutes: 20,
        parentTaskId: null,
        dependencyIds: [dep],
      });
      const snapshot = await h.store.getState(h.store.owner.id, "pessoal");
      await h.store.generateNotices(h.now);
      let rows = await h.read();
      assert.equal(
        rows.items.find((n) => n.sourceId === due)!.priority,
        "high",
      );
      assert.equal(
        rows.items.find((n) => n.sourceId === future)!.priority,
        "normal",
      );
      const blockedNotice = rows.items.find((n) => n.sourceId === blocked)!;
      assert.equal(blockedNotice.kind, "task_blocked");
      assert.equal(blockedNotice.priority, "normal");
      assert.match(blockedNotice.reasons!.join(" "), /dependência/);
      assert.ok(
        blockedNotice.actions!.some(
          (a) => a.href === `/tratamento?id=${blocked}`,
        ),
      );
      assert.ok(
        !JSON.stringify(rows).includes("Conteúdo profissional privado"),
      );
      assert.equal((await h.store.generateNotices(h.now)).created, 0);
      assert.deepEqual(
        (await h.store.getState(h.store.owner.id, "pessoal")).tasks,
        snapshot.tasks,
      );
      await h.run({
        type: "task.progress",
        scope: "pessoal",
        taskId: dep,
        expectedVersion: 1,
        kind: "complete",
        note: "Concluído explicitamente",
      });
      rows = await h.read();
      assert.equal(
        rows.items.find((n) => n.sourceId === blocked)!.kind,
        "treatment_pending",
      );
      await h.run({
        type: "treatment.save",
        scope: "pessoal",
        taskId: future,
        date: "2026-12-10",
        taskVersion: 1,
        expectedVersion: 0,
        status: "treated",
        notes,
        confirmed: true,
      });
      assert.ok(!(await h.read()).items.some((n) => n.sourceId === future));
      await h.store.generateNotices(h.now);
      assert.ok(
        (await h.read("resolved")).items.some((n) => n.sourceId === future),
      );
      await h.run({
        type: "task.configure",
        scope: "pessoal",
        taskId: future,
        expectedVersion: 1,
        priority: "high",
        dueDate: "2027-03-10",
        estimateMinutes: 30,
        parentTaskId: null,
        dependencyIds: [],
      });
      await h.store.generateNotices(h.now);
      const changed = (await h.read()).items.find(
        (n) => n.sourceId === future,
      )!;
      assert.equal(changed.kind, "source_changed");
      assert.equal(changed.priority, "normal");
      assert.match(changed.reasons!.join(" "), /mudou/);
      const operation = randomUUID();
      const dismiss = {
        type: "notice.dismiss",
        scope: "pessoal",
        id: changed.id,
        expectedVersion: changed.version,
      } as const;
      await h.run(dismiss, operation);
      assert.equal((await h.run(dismiss, operation)).receipt.replayed, true);
      await h.store.generateNotices(h.now);
      assert.equal(
        (await h.read("dismissed")).items.filter((n) => n.id === changed.id)
          .length,
        1,
      );
      assert.equal((await h.taskRow(future)).version, 2);
      await h.run({
        type: "task.configure",
        scope: "pessoal",
        taskId: due,
        expectedVersion: 1,
        priority: "normal",
        dueDate: "2027-02-01",
        estimateMinutes: null,
        parentTaskId: null,
        dependencyIds: [],
      });
      assert.ok(
        (await h.read("resolved")).items.some(
          (n) => n.sourceId === due && n.kind === "task_due",
        ),
      );
      await h.store.generateNotices(h.now);
      assert.equal(
        (await h.read()).items.find((n) => n.sourceId === due)!.priority,
        "normal",
      );
      const page1 = await h.read("all", "pessoal", { limit: 2 });
      assert.equal(page1.items.length, 2);
      assert.equal(page1.nextOffset, 2);
      const page2 = await h.read("all", "pessoal", { limit: 2, offset: 2 });
      assert.ok(
        page2.items.every(
          (n) => !page1.items.some((first) => first.id === n.id),
        ),
      );
    } finally {
      await h.close();
    }
  });
  it("honors civil timezone, digest time, overnight quiet and mute without resolving still-valid sources", async () => {
    const h = await fixture();
    try {
      const due = await h.task("Prazo real", "2026-12-10"),
        normal = await h.task("Sem urgência");
      await h.store.generateNotices(h.now);
      await h.run({
        type: "noticeSettings.save",
        scope: "pessoal",
        expectedVersion: 0,
        quietStart: "22:00",
        quietEnd: "07:00",
        mutedKinds: [],
        deliveryMode: "daily_digest",
        digestTime: "12:00",
      });
      let list = await h.read();
      assert.equal(list.summary!.available, false);
      assert.ok(list.items.some((n) => n.sourceId === due));
      assert.ok(!list.items.some((n) => n.sourceId === normal));
      h.now.setUTCHours(12);
      list = await h.read();
      assert.equal(list.summary!.available, true);
      assert.ok(list.items.some((n) => n.sourceId === normal));
      const n = list.items.find((n) => n.sourceId === normal)!;
      await h.run({
        type: "notice.snooze",
        scope: "pessoal",
        id: n.id,
        expectedVersion: n.version,
        until: "2026-12-10T18:00:00.000Z",
      });
      await h.reopen();
      assert.ok((await h.read("snoozed")).items.some((i) => i.id === n.id));
      await h.run({
        type: "noticeSettings.save",
        scope: "pessoal",
        expectedVersion: 1,
        quietStart: "22:00",
        quietEnd: "07:00",
        mutedKinds: ["task_due"],
        deliveryMode: "daily_digest",
        digestTime: "12:00",
      });
      assert.ok(!(await h.read()).items.some((i) => i.sourceId === due));
      assert.equal(
        (await h.read("all")).items.find((i) => i.sourceId === due)!.status,
        "active",
      );
      h.now.setUTCHours(23);
      const run = await h.store.generateNotices(h.now);
      assert.ok(run.skipped.some((s) => s.scope === "pessoal"));
      assert.equal((await h.read()).activeCount, 0);
      assert.equal((await h.read()).quietNow, true);
      await h.run({
        type: "settings.update",
        scope: "pessoal",
        expectedVersion: 1,
        displayName: "Teste",
        timeZone: "Pacific/Auckland",
        hideFinanceValues: false,
      });
      const civil = await h.read("all");
      assert.equal(civil.timezone, "Pacific/Auckland");
      assert.equal(civil.nextMorning, "2026-12-11T19:00:00.000Z");
    } finally {
      await h.close();
    }
  });
  it("covers overdue finances, followups, study blocks and real calendar conflicts with only timing across scopes", async () => {
    const h = await fixture();
    try {
      const categoryId = (
        await h.run({
          type: "financeCategory.create",
          scope: "pessoal",
          name: "Sintética",
          nature: "expense",
        })
      ).receipt.entityId;
      const obligation = (
        await h.run({
          type: "financeObligation.create",
          scope: "pessoal",
          description: "Dívida de novembro",
          amountCents: 10000,
          currency: "EUR",
          dueDate: "2026-11-15",
          competence: "2026-11",
          categoryId,
          projectIds: [],
          direction: "pay",
        })
      ).receipt.entityId;
      await h.run({
        type: "followup.create",
        scope: "pessoal",
        title: "Retorno esperado",
        projectId: null,
        intervalDays: 7,
        nextCheckDate: "2026-12-10",
        externalDueDate: null,
      });
      const subjectId = (
        await h.run({
          type: "subject.create",
          scope: "pessoal",
          name: "Matéria",
        })
      ).receipt.entityId;
      const curriculumId = (
        await h.run({
          type: "studyCurriculum.create",
          scope: "pessoal",
          subjectId,
          projectId: null,
          referenceId: null,
          title: "Conteúdo",
          sourceHash: null,
          activities: [
            {
              title: "Aula",
              kind: "lesson",
              pages: [],
              referenceIds: [],
              originalDate: "2026-12-10",
              estimateMinutes: 30,
            },
          ],
        })
      ).receipt.entityId;
      const activity = (
        (await h.store.queryStudies(h.store.owner.id, "pessoal", {
          collection: "activities",
          curriculumId,
        })) as StudyPage<CurriculumActivity>
      ).items[0];
      await h.run({
        type: "studyActivity.schedule",
        scope: "pessoal",
        subjectId,
        activityId: activity.id,
        title: "Aula",
        kind: "lesson",
        date: "2026-12-10",
        time: "11:00",
        minutes: 30,
      });
      const event = {
        type: "calendarEvent.create",
        scope: "pessoal",
        title: "Compromisso pessoal",
        description: "",
        location: "",
        allDay: false,
        startDate: "2026-12-10",
        endDate: "2026-12-10",
        startTime: "11:00",
        endTime: "12:00",
        nature: "fixed",
        recurrence: "none",
        recurrenceUntil: null,
        alertMinutes: null,
      } as const;
      await h.run(event);
      await h.run({
        ...event,
        scope: "profissional",
        title: "Segredo profissional",
        startTime: "11:15",
        endTime: "11:45",
      });
      await h.store.generateNotices(h.now);
      let list = await h.read();
      for (const kind of [
        "finance_due",
        "followup_due",
        "study_due",
        "event_due",
        "calendar_conflict",
      ])
        assert.ok(
          list.items.some((n) => n.kind === kind),
          kind,
        );
      assert.ok(!JSON.stringify(list).includes("Segredo profissional"));
      assert.ok(
        list.items
          .filter((n) => n.title === "Sobreposição entre âmbitos")
          .every((n) => n.priority === "normal"),
      );
      await h.run({
        type: "financeObligation.cancel",
        scope: "pessoal",
        obligationId: obligation,
        expectedVersion: 1,
        reason: "Cancelada explicitamente",
      });
      assert.ok(!(await h.read()).items.some((n) => n.sourceId === obligation));
      await h.store.generateNotices(h.now);
      assert.ok(
        (await h.read("resolved")).items.some((n) => n.sourceId === obligation),
      );
      assert.equal((await h.store.generateNotices(h.now)).created, 0);
    } finally {
      await h.close();
    }
  });
  it("resolves automation notices from the same source rule while pausing delivery alone preserves relevance", async () => {
    const h = await fixture();
    try {
      const taskId = await h.task("Atrasada", "2026-12-09");
      const id = (
        await h.run({
          type: "automation.save",
          scope: "pessoal",
          id: null,
          expectedVersion: 0,
          definition: {
            name: "Atrasos",
            description: "",
            trigger: "task_overdue",
            action: "suggest_replan",
            delayDays: 0,
            minimumPriority: "any",
            dailyLimit: 5,
          },
        })
      ).receipt.entityId;
      const preview = (await h.store.queryOwnerData(
        h.store.owner.id,
        "pessoal",
        { view: "automationPreview", id },
      )) as AutomationPreview;
      await h.run({
        type: "automation.run",
        scope: "pessoal",
        id,
        expectedVersion: 1,
        fingerprint: preview.fingerprint,
        confirmed: true,
      });
      const notice = (await h.read()).items.find(
        (n) => n.kind === "automation",
      )!;
      assert.ok(notice);
      await h.run({
        type: "automation.setEnabled",
        scope: "pessoal",
        id,
        expectedVersion: 1,
        enabled: false,
        confirmed: false,
      });
      await h.store.generateNotices(h.now);
      assert.ok((await h.read()).items.some((n) => n.id === notice.id));
      await h.run({
        type: "task.progress",
        scope: "pessoal",
        taskId,
        expectedVersion: 1,
        kind: "complete",
        note: "Execução explícita",
      });
      assert.ok(
        (await h.read("resolved")).items.some((n) => n.id === notice.id),
      );
      await h.store.generateNotices(h.now);
      await h.reopen();
      assert.ok(
        (await h.read("resolved")).items.some((n) => n.id === notice.id),
      );
      assert.equal((await h.taskRow(taskId)).status, "completed");
    } finally {
      await h.close();
    }
  });
});
