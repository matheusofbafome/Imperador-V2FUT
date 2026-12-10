import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type {
  Command,
  PlanProposal,
  SchedulingPolicy,
  Task,
} from "@imperador/contracts";
import { DomainError, parseCommandRequest } from "@imperador/domain";
import { proposePlan } from "@imperador/domain/src/planner";
import { previewReplan } from "@imperador/domain/src/day-plan";
import { emptyTaskDetails } from "@imperador/domain/src/task-depth";
import { emptyTaskPlan } from "@imperador/domain/src/task-planning";
import {
  scheduleFromProposal,
  replanFromPreview,
} from "../../imperador-cockpit/src/lib/planning-command";
import { createStore } from "../src/v1/store";

const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;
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
const task = (patch: Partial<Task> = {}): Task => ({
  ...emptyTaskPlan(),
  ...emptyTaskDetails(),
  id: randomUUID(),
  scope: "pessoal",
  projectId: null,
  stageId: null,
  followupId: null,
  title: "Tarefa",
  status: "open",
  version: 1,
  createdAt: "2026-12-10T09:00:00Z",
  updatedAt: "2026-12-10T09:00:00Z",
  studySubjectId: null,
  studyProgramId: null,
  studyOccurrenceDate: null,
  estimateMinutes: 30,
  ...patch,
});
const propose = (
  tasks: Task[],
  extra: Partial<Parameters<typeof proposePlan>[0]> = {},
) =>
  proposePlan({
    scope: "pessoal",
    from: "2026-12-14",
    to: "2026-12-20",
    today: "2026-12-10",
    nowMinutes: 600,
    policy,
    tasks,
    blocks: [],
    programs: [],
    ...extra,
  });

it("V2 #19 usa capacidade conhecida, respeita restrições e explica tudo que não foi alocado", () => {
  const first = task({ title: "Urgente", priority: "urgent" });
  const missing = task({ title: "Sem estimativa", estimateMinutes: null });
  const dependent = task({ title: "Dependente", dependencyIds: [first.id] });
  const future = task({
    title: "Futuro preservado",
    plannedDate: "2026-12-16",
    plannedTime: "15:00",
    planningFlexible: true,
  });
  const fixed = task({
    title: "Fixo atrasado",
    plannedDate: "2026-12-09",
    planningFlexible: false,
  });
  const expired = task({
    title: "Prazo externo",
    dueDate: "2026-12-11",
    dueKind: "external",
    dueSource: "Contrato",
  });
  const completed = task({ title: "Concluída", status: "completed" });
  const tasks = [first, missing, dependent, future, fixed, expired, completed];
  const original = structuredClone(tasks);
  const plan = propose(tasks, {
    events: [
      { date: "2026-12-14", time: "09:00", minutes: 90, class: "fixed" },
    ],
    foreign: [
      { date: "2026-12-14", time: "10:30", minutes: 30, class: "fixed" },
    ],
  });
  assert.equal(plan.days.length, 7);
  assert.equal(
    plan.items.find((item) => item.taskId === first.id)!.time,
    "11:00",
  );
  assert.ok(
    plan.items.every(
      (item) => !["2026-12-19", "2026-12-20"].includes(item.date),
    ),
  );
  assert.equal(
    plan.unplaced.find((item) => item.taskId === missing.id)!.reason,
    "NO_ESTIMATE",
  );
  assert.equal(
    plan.unplaced.find((item) => item.taskId === dependent.id)!.reason,
    "BLOCKED",
  );
  assert.equal(
    plan.unplaced.find((item) => item.taskId === fixed.id)!.reason,
    "FIXED_PLANNING",
  );
  assert.equal(
    plan.unplaced.find((item) => item.taskId === expired.id)!.reason,
    "BEYOND_DEADLINE",
  );
  assert.ok(
    !plan.items.some(
      (item) => item.taskId === future.id || item.taskId === completed.id,
    ),
  );
  assert.deepEqual(tasks, original);
  assert.throws(
    () => propose(tasks, { policy: null }),
    code("VALIDATION_ERROR"),
  );
  const noBreak = propose([first], {
    policy: { ...policy, breakMinutes: null },
  });
  assert.equal(noBreak.items.length, 0);
  assert.equal(noBreak.unplaced[0].reason, "UNKNOWN_CAPACITY");
  const unknownReservation = task({
    plannedDate: "2026-12-14",
    estimateMinutes: null,
  });
  const uncertain = propose([first, unknownReservation], { to: "2026-12-14" });
  assert.equal(uncertain.items.length, 0);
  assert.equal(uncertain.days[0].capacity.estimateCertain, false);
  assert.equal(uncertain.unplaced[0].reason, "UNKNOWN_CAPACITY");
});

it("V2 #19 replanejamento não conserva horário passado/conflitante nem move planejamento fixo", () => {
  const movable = task({
    plannedDate: "2026-12-09",
    plannedTime: "09:30",
    planningFlexible: true,
  });
  const fixed = task({
    title: "Reserva fixa",
    plannedDate: "2026-12-11",
    plannedTime: "11:00",
    planningFlexible: false,
  });
  const external = task({
    dueDate: "2026-12-09",
    dueKind: "external",
    dueSource: "Terceiro",
  });
  const base = {
    request: {
      day: "2026-12-10",
      taskIds: [movable.id, fixed.id, external.id],
    },
    today: "2026-12-10",
    nowMinutes: 600,
    scope: "pessoal" as const,
    policy,
    tasks: [movable, fixed, external],
    blocks: [],
    programs: [],
  };
  const result = previewReplan(base);
  assert.equal(result.moves.length, 1);
  assert.equal(result.moves[0].after.plannedTime, null);
  assert.equal(result.capacityBefore.nowMinutes, 600);
  assert.notEqual(
    result.material,
    previewReplan({ ...base, policy: { ...policy, breakMinutes: 45 } })
      .material,
  );
  assert.equal(
    result.skipped.find((item) => item.taskId === fixed.id)!.reason,
    "FIXED_PLANNING",
  );
  assert.equal(
    result.skipped.find((item) => item.taskId === external.id)!.reason,
    "BEYOND_EXTERNAL_DEADLINE",
  );
  const later = { ...movable, plannedTime: "11:00" };
  const busy = previewReplan({
    ...base,
    tasks: [later],
    request: { day: "2026-12-10", taskIds: [later.id] },
    foreign: [
      { date: "2026-12-10", time: "11:00", minutes: 60, class: "fixed" },
    ],
  });
  assert.equal(busy.moves[0].after.plannedTime, null);
  const command = replanFromPreview({ ...busy, fingerprint: "b".repeat(64) });
  assert.deepEqual(
    parseCommandRequest({ operationId: randomUUID(), command }).command,
    command,
  );
});

it("V2 #19 proposta→confirmação→releitura→undo é idempotente e protege alterações posteriores", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-adaptive-planning-"));
  const store = await createStore({
    dataDir: dir,
    clock: () => new Date("2026-12-10T09:00:00Z"),
  });
  const owner = store.owner.id;
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(owner, { operationId, command });
  const state = () => store.getState(owner, "pessoal");
  const proposal = () =>
    store.queryPlanning(owner, "pessoal", {
      kind: "proposal",
      from: "2026-12-14",
      to: "2026-12-20",
    }) as Promise<PlanProposal>;
  try {
    await assert.rejects(proposal, code("VALIDATION_ERROR"));
    await run({
      type: "schedulingPolicy.save",
      scope: "pessoal",
      expectedVersion: 0,
      policy,
    });
    const first = (
      await run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Uma entrega",
        dueDate: "2026-12-18",
        plannedDate: null,
        estimateMinutes: 45,
      })
    ).receipt.entityId;
    const second = (
      await run({
        type: "task.create",
        scope: "pessoal",
        projectId: null,
        title: "Outra entrega",
        dueDate: null,
        plannedDate: null,
        estimateMinutes: 30,
      })
    ).receipt.entityId;
    const before = await state();
    const preview = await proposal();
    assert.equal(preview.items.length, 2);
    assert.deepEqual(await state(), before);
    const old = scheduleFromProposal(preview, [first]);
    const oldTask = before.tasks.find((task) => task.id === first)!;
    await run({
      type: "task.update",
      scope: "pessoal",
      taskId: first,
      expectedVersion: oldTask.version,
      title: "Entrega atualizada",
    });
    await assert.rejects(() => run(old), code("VERSION_CONFLICT"));
    assert.ok((await state()).tasks.every((task) => task.plannedDate === null));
    const ready = await proposal();
    const command = scheduleFromProposal(ready, [first]);
    assert.deepEqual(
      parseCommandRequest({ operationId: randomUUID(), command }).command,
      command,
    );
    const operationId = randomUUID();
    const applied = await run(command, operationId);
    assert.equal((await run(command, operationId)).receipt.replayed, true);
    const planned = (await state()).tasks.find((task) => task.id === first)!;
    assert.equal(planned.dueDate, "2026-12-18");
    assert.equal(planned.status, "open");
    assert.equal(planned.planningFlexible, true);
    assert.equal(
      (await state()).tasks.find((task) => task.id === second)!.plannedDate,
      null,
    );
    const later = await store.previewReplan(owner, "pessoal", {
      day: "2026-12-15",
      taskIds: [first],
    });
    assert.equal(later.moves.length, 1);
    await run({
      type: "dayPlan.undo",
      scope: "pessoal",
      id: applied.receipt.entityId,
      expectedVersion: 1,
    });
    const undone = (await state()).tasks.find((task) => task.id === first)!;
    assert.equal(undone.plannedDate, null);
    assert.equal(undone.planningFlexible, false);
    assert.equal(undone.dueDate, "2026-12-18");
    const reapplied = await run(
      scheduleFromProposal(await proposal(), [first]),
    );
    const changed = (await state()).tasks.find((task) => task.id === first)!;
    await run({
      type: "task.update",
      scope: "pessoal",
      taskId: first,
      expectedVersion: changed.version,
      title: "Edição posterior protegida",
    });
    await assert.rejects(
      () =>
        run({
          type: "dayPlan.undo",
          scope: "pessoal",
          id: reapplied.receipt.entityId,
          expectedVersion: 1,
        }),
      code("VERSION_CONFLICT"),
    );
    assert.equal(
      (await state()).tasks.find((task) => task.id === first)!.title,
      "Edição posterior protegida",
    );
  } finally {
    await store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
