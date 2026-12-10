import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type {
  CalendarEventCommand,
  CalendarInteractionChange,
  Command,
  SchedulingPolicy,
  Task,
} from "@imperador/contracts";
import { parseCalendarInteraction } from "@imperador/domain/src/calendar-interaction";
import { createStore } from "../src/v1/store";
import { localUser } from "../src/v1/executor";
import {
  applyCalendarInteraction,
  previewCalendarInteraction,
} from "../src/v1/calendar-interaction";
import { issueDotCredentialScoped } from "../src/v1/agent-credentials";

const policy: SchedulingPolicy = {
  timezone: "Europe/Paris",
  restDays: [0, 6],
  planningStart: "09:00",
  planningEnd: "18:00",
  workWindowStart: "09:00",
  workWindowEnd: "18:00",
  workMinutes: 0,
  breakMinutes: 30,
  restDayExceptions: [],
};
const event = (
  scope: "pessoal" | "profissional" = "pessoal",
): Extract<CalendarEventCommand, { type: "calendarEvent.create" }> => ({
  type: "calendarEvent.create",
  scope,
  title: "Compromisso sintético",
  description: "",
  location: "",
  allDay: false,
  startDate: "2026-12-14",
  endDate: "2026-12-14",
  startTime: "10:00",
  endTime: "11:00",
  nature: "flexible",
  recurrence: "none",
  recurrenceUntil: null,
  alertMinutes: null,
});
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "imperador-calendar-interaction-"));
  const now = new Date("2026-12-10T08:00:00Z"),
    store = await createStore({ dataDir: dir, clock: () => new Date(now) }),
    owner = store.owner.id;
  const run = (command: Command) =>
    store.execute(owner, { operationId: randomUUID(), command });
  const task = async (id: string) =>
    (await store.getState(owner, "pessoal")).tasks.find((t) => t.id === id)!;
  return {
    store,
    owner,
    now,
    run,
    task,
    preview: (change: CalendarInteractionChange) =>
      previewCalendarInteraction(store, localUser, "pessoal", change),
    apply: (
      change: CalendarInteractionChange,
      fingerprint: string,
      operationId = randomUUID(),
    ) =>
      applyCalendarInteraction(store, localUser, "pessoal", {
        operationId,
        change,
        fingerprint,
        confirmed: true,
      }),
    async close() {
      await store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
const details = (
  task: Task,
  date: string,
  time: string,
  flexible = true,
): Command => ({
  type: "task.details",
  scope: "pessoal",
  taskId: task.id,
  expectedVersion: task.version,
  dueKind: task.dueDate ? "external" : "unspecified",
  dueSource: task.dueDate ? "Contrato sintético" : "",
  dueTime: null,
  plannedDate: date,
  plannedTime: time,
  planningFlexible: flexible,
  restDayException: "",
  notes: task.notes ?? "",
});

it("V2 #32 contrato exige duração para horário e impede alterar outro âmbito ou prazo pelo movimento", () => {
  const change = {
    kind: "task",
    taskId: randomUUID(),
    expectedVersion: 1,
    date: "2026-12-14",
    time: "10:00",
    minutes: 30,
  } as const;
  assert.deepEqual(parseCalendarInteraction(change, "pessoal"), change);
  assert.throws(
    () =>
      parseCalendarInteraction({ ...change, dueDate: "2027-01-01" }, "pessoal"),
    /Campo não reconhecido/,
  );
  assert.throws(
    () => parseCalendarInteraction({ ...change, minutes: null }, "pessoal"),
    /duração conhecida/,
  );
  assert.throws(
    () =>
      parseCalendarInteraction(
        {
          kind: "event",
          command: event("profissional"),
          allowFixedChange: false,
        },
        "pessoal",
      ),
    /âmbito/,
  );
});

it("V2 #32 mover e redimensionar usa prévia sem escrita, preserva prazo/ID e reaplica sem duplicar", async () => {
  const h = await fixture();
  try {
    await h.run({
      type: "schedulingPolicy.save",
      scope: "pessoal",
      expectedVersion: 0,
      policy,
    });
    const id = (
      await h.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Movível",
        dueDate: "2026-12-16",
        plannedDate: "2026-12-11",
        estimateMinutes: 30,
      })
    ).receipt.entityId;
    await h.run(details(await h.task(id), "2026-12-11", "10:00"));
    const other = (
      await h.run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Reserva que fica",
        dueDate: null,
        plannedDate: "2026-12-11",
        estimateMinutes: 30,
      })
    ).receipt.entityId;
    await h.run(details(await h.task(other), "2026-12-11", "11:00", false));
    const original = await h.task(id),
      state = await h.store.getState(h.owner, "pessoal");
    const change = {
      kind: "task",
      taskId: id,
      expectedVersion: original.version,
      date: "2026-12-14",
      time: "09:00",
      minutes: 120,
    } as const;
    const preview = await h.preview(change);
    assert.equal(preview.canApply, true);
    assert.equal(preview.capacity.length, 1);
    assert.deepEqual(await h.store.getState(h.owner, "pessoal"), state);
    const op = randomUUID(),
      applied = await h.apply(change, preview.fingerprint, op);
    assert.equal(applied.item.id, id);
    const saved = await h.task(id);
    assert.equal(saved.plannedDate, "2026-12-14");
    assert.equal(saved.estimateMinutes, 120);
    assert.equal(saved.dueDate, original.dueDate);
    assert.equal(saved.dueKind, original.dueKind);
    assert.equal(saved.status, original.status);
    assert.deepEqual(await h.apply(change, preview.fingerprint, op), applied);
    await assert.rejects(
      h.apply({ ...change, minutes: 60 }, preview.fingerprint, op),
      /outro formulário/,
    );
    assert.deepEqual(
      await h.task(other),
      state.tasks.find((t) => t.id === other),
    );
    const beyond = {
      ...change,
      expectedVersion: saved.version,
      date: "2026-12-17",
    };
    const blocked = await h.preview(beyond);
    assert.equal(blocked.canApply, false);
    assert.ok(blocked.blockers.some((b) => /prazo externo/.test(b.message)));
    assert.deepEqual(await h.task(id), saved);
    await assert.rejects(
      h.preview({
        ...change,
        taskId: other,
        expectedVersion: (await h.task(other)).version,
      }),
      /fixo/,
    );
    await assert.rejects(
      h.preview({
        ...change,
        expectedVersion: saved.version,
        date: "2026-12-10",
        time: "08:00",
      }),
      /já não|passou/,
    );
  } finally {
    await h.close();
  }
});

it("V2 #32 conflitos de outro âmbito não revelam conteúdo e invalidam prévia; fixo/série exigem aceite explícito", async () => {
  const h = await fixture();
  try {
    await h.run({
      type: "schedulingPolicy.save",
      scope: "pessoal",
      expectedVersion: 0,
      policy,
    });
    const change: CalendarInteractionChange = {
      kind: "event",
      command: event(),
      allowFixedChange: false,
    };
    const preview = await h.preview(change);
    assert.equal(preview.canApply, true);
    await h.run({
      ...event("profissional"),
      title: "CONTEUDO_PRIVADO_DE_OUTRO_AMBITO",
      nature: "fixed",
    });
    await assert.rejects(
      h.apply(change, preview.fingerprint),
      /âmbitos mudaram/,
    );
    const fresh = await h.preview(change);
    assert.ok(fresh.conflicts.some((c) => c.foreign));
    assert.ok(!JSON.stringify(fresh).includes("CONTEUDO_PRIVADO"));
    const applied = await h.apply(change, fresh.fingerprint);
    const edit: CalendarInteractionChange = {
      kind: "event",
      command: {
        ...event(),
        type: "calendarEvent.update",
        eventId: applied.item.id,
        expectedVersion: 1,
        nature: "fixed",
      },
      allowFixedChange: false,
    };
    const fixed = await h.preview(edit);
    await h.apply(edit, fixed.fingerprint);
    const move: CalendarInteractionChange = {
      ...edit,
      command: {
        ...edit.command,
        type: "calendarEvent.update",
        eventId: applied.item.id,
        expectedVersion: 2,
        startTime: "11:00",
        endTime: "12:00",
      },
    };
    await assert.rejects(h.preview(move), /compromisso fixo/);
    const allowed = { ...move, allowFixedChange: true };
    const approved = await h.preview(allowed);
    assert.ok(approved.warnings.some((w) => w.includes("fixo")));
    await h.apply(allowed, approved.fingerprint);
    const recurring: CalendarInteractionChange = {
      ...allowed,
      command: {
        ...event(),
        type: "calendarEvent.update",
        eventId: applied.item.id,
        expectedVersion: 3,
        recurrence: "weekly",
        recurrenceUntil: "2026-12-31",
      },
    };
    await assert.rejects(h.preview(recurring), /série inteira/);
    const series = await h.preview({ ...recurring, allowSeriesChange: true });
    assert.equal(series.canApply, true);
    assert.ok(series.warnings.some((w) => w.includes("série inteira")));
  } finally {
    await h.close();
  }
});

it("V2 #32 permissões de leitura não autorizam simular escrita e mudança de política invalida aceite", async () => {
  const h = await fixture();
  try {
    await h.run({
      type: "schedulingPolicy.save",
      scope: "pessoal",
      expectedVersion: 0,
      policy,
    });
    const reader = await issueDotCredentialScoped(h.store, {
      scopes: ["pessoal"],
      grants: ["calendar:read"],
    });
    const actor = (await h.store.authenticateAgent(reader.token))!;
    const change: CalendarInteractionChange = {
      kind: "event",
      command: event(),
      allowFixedChange: false,
    };
    await assert.rejects(
      previewCalendarInteraction(h.store, actor, "pessoal", change),
      /permissão|credencial|autoriz/i,
    );
    const preview = await h.preview(change);
    await h.run({
      type: "schedulingPolicy.save",
      scope: "pessoal",
      expectedVersion: 1,
      policy: { ...policy, breakMinutes: 45 },
    });
    await assert.rejects(h.apply(change, preview.fingerprint), /política/);
    const before = await h.store.getState(h.owner, "pessoal");
    const fresh = await h.preview(change);
    await assert.rejects(
      applyCalendarInteraction(h.store, localUser, "pessoal", {
        operationId: randomUUID(),
        change,
        fingerprint: fresh.fingerprint,
        confirmed: false,
      }),
      /Confirme/,
    );
    assert.deepEqual(await h.store.getState(h.owner, "pessoal"), before);
  } finally {
    await h.close();
  }
});
