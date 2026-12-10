import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type {
  Command,
  FocusActive,
  FocusExecution,
  FocusReport,
} from "@imperador/contracts";
import { createStore } from "../src/v1/store";

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "imperador-focus-notices-"));
  const now = new Date("2026-12-10T10:00:00Z");
  let store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  return {
    now,
    get store() {
      return store;
    },
    run: (command: Command, operationId = randomUUID()) =>
      store.execute(store.owner.id, { command, operationId }),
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

it("V2 #18 recupera foco, pausas, intervalo incerto e idempotência sem concluir tarefa", async () => {
  const h = await fixture();
  try {
    const task = await h.run({
      type: "task.create",
      scope: "pessoal",
      projectId: null,
      title: "Tarefa isolada",
      dueDate: "2026-12-11",
    });
    const taskId = task.receipt.entityId;
    const started = await h.run({
      type: "focus.start",
      scope: "pessoal",
      activity: "task",
      taskId,
      label: "",
      focusMinutes: 25,
      breakMinutes: 5,
    });
    const id = started.receipt.entityId;
    h.now.setTime(h.now.getTime() + 10 * 60000);
    await h.run({
      type: "focus.transition",
      scope: "pessoal",
      executionId: id,
      expectedVersion: 1,
      to: "short_break",
      note: "",
    });
    await h.reopen();
    const active = (await h.store.queryFocus(h.store.owner.id, "pessoal", {
      view: "active",
    })) as FocusActive;
    assert.equal(active.execution?.current, "short_break");
    assert.equal(active.execution?.totals.focusSeconds, 600);
    const other = (await h.store.queryFocus(h.store.owner.id, "profissional", {
      view: "active",
    })) as FocusActive;
    assert.equal(other.execution, null);
    assert.deepEqual(other.focus, { id, scope: "pessoal", version: 2 });
    assert.equal(other.otherScope, true);
    h.now.setTime(h.now.getTime() + 5 * 60000);
    await h.run({
      type: "focus.transition",
      scope: "pessoal",
      executionId: id,
      expectedVersion: 2,
      to: "focus",
      note: "",
    });
    h.now.setTime(h.now.getTime() + 50 * 1000);
    await h.run({
      type: "focus.heartbeat",
      scope: "pessoal",
      executionId: id,
      expectedVersion: 3,
    });
    h.now.setTime(h.now.getTime() + 50 * 1000);
    await h.run({
      type: "focus.heartbeat",
      scope: "pessoal",
      executionId: id,
      expectedVersion: 3,
    });
    h.now.setTime(h.now.getTime() + 30 * 60000);
    await assert.rejects(
      h.run({
        type: "focus.finish",
        scope: "pessoal",
        executionId: id,
        expectedVersion: 3,
      }),
      /intervalo sem sinal/i,
    );
    await h.run({
      type: "focus.confirmGap",
      scope: "pessoal",
      executionId: id,
      expectedVersion: 3,
      countedMinutes: 5,
      note: "Cinco minutos confirmados",
    });
    const operationId = randomUUID();
    const finish = {
      type: "focus.finish",
      scope: "pessoal",
      executionId: id,
      expectedVersion: 4,
    } as const;
    await h.run(finish, operationId);
    assert.equal((await h.run(finish, operationId)).receipt.replayed, true);
    const state = await h.store.getState(h.store.owner.id, "pessoal");
    assert.notEqual(
      state.tasks.find((t) => t.id === taskId)?.status,
      "completed",
    );
    const report = (await h.store.queryFocus(h.store.owner.id, "pessoal", {
      view: "report",
      from: "2026-12-10",
      to: "2026-12-10",
    })) as FocusReport;
    assert.equal(report.executions.length, 1);
    assert.equal(report.totals.focusSeconds, 1000);
    assert.equal(report.totals.breakSeconds, 300);
    assert.equal(report.totals.unmeasuredSeconds, 1500);
  } finally {
    await h.close();
  }
});

it("V2 #18 relatório inclui sessão iniciada dias antes e separa tempo manual de lazer", async () => {
  const h = await fixture();
  try {
    const result = await h.run({
      type: "focus.start",
      scope: "pessoal",
      activity: "free",
      taskId: null,
      label: "Trabalho longo",
      focusMinutes: 25,
      breakMinutes: 5,
    });
    const id = result.receipt.entityId;
    h.now.setTime(Date.parse("2026-12-13T10:00:00Z"));
    await h.run({
      type: "focus.confirmGap",
      scope: "pessoal",
      executionId: id,
      expectedVersion: 1,
      countedMinutes: 0,
      note: "",
    });
    h.now.setTime(h.now.getTime() + 10 * 60000);
    await h.run({
      type: "focus.finish",
      scope: "pessoal",
      executionId: id,
      expectedVersion: 2,
    });
    const command = {
      type: "focus.record",
      scope: "pessoal",
      activity: "leisure",
      taskId: null,
      label: "Descanso",
      date: "2026-12-13",
      minutes: 20,
      note: "",
    } as const;
    const operationId = randomUUID();
    await h.run(command, operationId);
    await h.run(command, operationId);
    const report = (await h.store.queryFocus(h.store.owner.id, "pessoal", {
      view: "report",
      from: "2026-12-13",
      to: "2026-12-13",
    })) as FocusReport;
    assert.equal(report.executions.length, 2);
    assert.equal(report.totals.focusSeconds, 600);
    assert.equal(report.totals.leisureSeconds, 1200);
    assert.ok(report.totals.unmeasuredSeconds > 0);
    await assert.rejects(
      h.run({ ...command, date: "2026-12-14" }),
      /já realizado/i,
    );
  } finally {
    await h.close();
  }
});

it("V2 #18 avisos deduplicam, respeitam fuso/silêncio, persistem adiamento e dispensa sem alterar origem", async () => {
  const h = await fixture();
  try {
    await h.run({
      type: "settings.update",
      scope: "pessoal",
      expectedVersion: 0,
      displayName: "Teste",
      timeZone: "Pacific/Auckland",
      hideFinanceValues: false,
    });
    const result = await h.run({
      type: "task.create",
      scope: "pessoal",
      projectId: null,
      title: "Prazo externo",
      dueDate: "2026-12-10",
    });
    const taskId = result.receipt.entityId;
    await h.store.generateNotices(h.now);
    const first = await h.store.queryNotices(h.store.owner.id, "pessoal", {
      status: "active",
    });
    const n = first.items.find((n) => n.sourceId === taskId)!;
    assert.ok(n);
    assert.equal(n.priority, "high");
    assert.equal(n.link, `/tarefas?id=${taskId}`);
    assert.equal(first.nextMorning, "2026-12-10T19:00:00.000Z");
    assert.equal((await h.store.generateNotices(h.now)).created, 0);
    await h.run({
      type: "notice.snooze",
      scope: "pessoal",
      id: n.id,
      expectedVersion: n.version,
      until: first.nextMorning,
    });
    await h.reopen();
    const snoozed = await h.store.queryNotices(h.store.owner.id, "pessoal", {
      status: "snoozed",
    });
    assert.equal(snoozed.items.filter((x) => x.id === n.id).length, 1);
    assert.equal(
      (
        await h.store.queryNotices(h.store.owner.id, "pessoal", {
          status: "active",
        })
      ).items.some((x) => x.id === n.id),
      false,
    );
    await h.run({
      type: "notice.dismiss",
      scope: "pessoal",
      id: n.id,
      expectedVersion: n.version + 1,
    });
    await h.store.generateNotices(h.now);
    assert.equal(
      (
        await h.store.queryNotices(h.store.owner.id, "pessoal", {
          status: "dismissed",
        })
      ).items.filter((x) => x.id === n.id).length,
      1,
    );
    const state = await h.store.getState(h.store.owner.id, "pessoal");
    assert.equal(state.tasks.find((t) => t.id === taskId)?.version, 1);
    assert.equal(
      state.tasks.find((t) => t.id === taskId)?.dueDate,
      "2026-12-10",
    );
    await h.run({
      type: "noticeSettings.save",
      scope: "pessoal",
      expectedVersion: 0,
      quietStart: "22:00",
      quietEnd: "07:00",
      mutedKinds: [],
    });
    const quiet = await h.store.generateNotices(h.now);
    assert.ok(
      quiet.skipped.some(
        (x) => x.scope === "pessoal" && x.reason === "quiet_window",
      ),
    );
    assert.equal(
      (await h.store.queryNotices(h.store.owner.id, "pessoal", {})).quietNow,
      true,
    );
  } finally {
    await h.close();
  }
});
