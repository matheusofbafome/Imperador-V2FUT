import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import type {
  Command,
  Goal,
  GoalDefinition,
  GoalProgress,
  StudySession,
  WeeklyReview,
} from "@imperador/contracts";
import { goalFormDefinition } from "../../imperador-cockpit/src/lib/goal-form";
import {
  parseCommandRequest,
  parseGoalDefinition,
  reviewMeasure,
  studyGoalEvidence,
} from "@imperador/domain";
import { createStore } from "../src/v1/store";

const definition = (patch: Partial<GoalDefinition> = {}): GoalDefinition => ({
  name: "Entrega semanal",
  metric: "tasks",
  from: "2026-12-07",
  to: "2026-12-13",
  target: 2,
  projectId: null,
  subjectId: null,
  ...patch,
});
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "imperador-goals-review-"));
  const now = new Date("2026-12-10T10:00:00Z");
  let store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  return {
    now,
    get store() {
      return store;
    },
    run: (command: Command, operationId = randomUUID()) =>
      store.execute(store.owner.id, { command, operationId }),
    review: (from?: string, scope: "pessoal" | "profissional" = "pessoal") =>
      store.queryOwnerData(store.owner.id, scope, {
        view: "weeklyReview",
        ...(from ? { from } : {}),
      }) as Promise<WeeklyReview>,
    goals: () =>
      store.queryOwnerData(store.owner.id, "pessoal", {
        view: "goals",
      }) as Promise<{ items: GoalProgress[] }>,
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

it("V2 #20 valida período e vínculos; distingue estudo efetivo, confirmado e retificado sem duplicar fonte", () => {
  assert.throws(
    () => parseGoalDefinition(definition({ target: 0 })),
    /Quantidade/,
  );
  assert.throws(
    () =>
      parseGoalDefinition(definition({ from: "2026-12-13", to: "2026-12-07" })),
    /período/,
  );
  assert.throws(
    () =>
      parseGoalDefinition(
        definition({ projectId: randomUUID(), subjectId: randomUUID() }),
      ),
    /projeto ou uma matéria/,
  );
  assert.throws(
    () => parseGoalDefinition(definition({ subjectId: randomUUID() })),
    /tempo de estudo/,
  );
  const command = {
    type: "goal.save",
    scope: "pessoal",
    id: null,
    expectedVersion: 0,
    definition: definition(),
  } as const;
  assert.deepEqual(
    parseCommandRequest({ operationId: randomUUID(), command }).command,
    command,
  );
  const saved: Goal = {
    ...definition(),
    id: randomUUID(),
    scope: "pessoal",
    version: 3,
    archivedAt: null,
    createdAt: "2026-12-10T10:00:00Z",
    updatedAt: "2026-12-10T10:00:00Z",
  };
  const editing = {
    ...command,
    id: saved.id,
    expectedVersion: saved.version,
    definition: { ...goalFormDefinition(saved), target: 30 },
  };
  assert.deepEqual(
    parseCommandRequest({ operationId: randomUUID(), command: editing })
      .command,
    editing,
  );
  assert.throws(
    () =>
      parseCommandRequest({
        operationId: randomUUID(),
        command: {
          ...command,
          scope: "profissional",
          definition: definition({ metric: "study_minutes" }),
        },
      }),
    /âmbito pessoal/,
  );
  const session = {
    id: randomUUID(),
    status: "completed",
    date: "2026-12-10",
    subjectId: null,
    projectId: null,
    topic: "Fonte original",
    effectiveSeconds: 900,
    measuredSeconds: 600,
    confirmedSeconds: 300,
    lastCorrectionId: null,
  } as StudySession;
  const source = studyGoalEvidence([session, session], definition());
  assert.equal(reviewMeasure(source, "minutes", "").value, 15);
  assert.equal(
    reviewMeasure(
      studyGoalEvidence([session], definition(), true),
      "minutes",
      "",
    ).value,
    5,
  );
  assert.equal(
    studyGoalEvidence([{ ...session, status: "active" }], definition()).length,
    0,
  );
  assert.equal(
    studyGoalEvidence(
      [{ ...session, effectiveSeconds: 120, lastCorrectionId: randomUUID() }],
      definition(),
      true,
    )[0]!.value,
    2,
  );
});

it("V2 #20 revisão usa fontes vigentes, separa execução/capacidade e inclui obrigações entre meses", async () => {
  const h = await fixture();
  try {
    const empty = await h.review();
    assert.equal(empty.from, "2026-12-07");
    assert.equal(empty.to, "2026-12-13");
    assert.equal(empty.completed.value, 0);
    assert.equal(empty.study.value, 0);
    assert.equal(empty.policyConfigured, false);
    assert.ok(empty.capacity.every((c) => c.state === "unconfigured"));
    assert.equal(
      (await h.review(undefined, "profissional")).study.status,
      "unavailable",
    );
    const projectId = (
      await h.run({
        type: "project.create",
        scope: "pessoal",
        name: "Resultado",
        outcome: "Entrega",
      })
    ).receipt.entityId;
    const taskId = (
      await h.run({
        type: "task.create",
        scope: "pessoal",
        projectId,
        title: "Fonte única",
        plannedDate: "2026-12-10",
        dueDate: null,
        estimateMinutes: 30,
      })
    ).receipt.entityId;
    const subjectId = (
      await h.run({ type: "subject.create", scope: "pessoal", name: "Física" })
    ).receipt.entityId;
    const sessionId = (
      await h.run({
        type: "studySession.record",
        scope: "pessoal",
        subjectId,
        taskId,
        blockId: null,
        referenceId: null,
        topic: "Prática",
        date: "2026-12-10",
        seconds: 1200,
        note: "Confirmado",
      })
    ).receipt.entityId;
    const focusId = (
      await h.run({
        type: "focus.record",
        scope: "pessoal",
        activity: "task",
        taskId,
        label: "Execução distinta",
        date: "2026-12-10",
        minutes: 10,
        note: "",
      })
    ).receipt.entityId;
    await h.run({
      type: "focus.record",
      scope: "pessoal",
      activity: "leisure",
      taskId: null,
      label: "Descanso",
      date: "2026-12-10",
      minutes: 45,
      note: "",
    });
    await h.run({
      type: "task.progress",
      scope: "pessoal",
      taskId,
      expectedVersion: 1,
      kind: "complete",
      note: "Entregue",
    });
    const milestoneId = (
      await h.run({
        type: "milestone.create",
        scope: "pessoal",
        projectId,
        title: "Evidência",
        criteria: "Conferida",
        dueDate: null,
      })
    ).receipt.entityId;
    const milestone = {
      type: "milestone.update",
      scope: "pessoal",
      milestoneId,
      expectedVersion: 1,
      title: "Evidência",
      criteria: "Conferida",
      dueDate: null,
      status: "achieved",
      evidence: "Documento verificado",
    } as const;
    await h.run(milestone);
    const categoryId = (
      await h.run({
        type: "financeCategory.create",
        scope: "pessoal",
        name: "Teste",
        nature: "expense",
      })
    ).receipt.entityId;
    const createObligation = (dueDate: string, currency: "EUR" | "BRL") =>
      h.run({
        type: "financeObligation.create",
        scope: "pessoal",
        direction: "pay",
        description: dueDate,
        currency,
        amountCents: 10000,
        dueDate,
        competence: null,
        categoryId,
        projectIds: [],
      });
    const november = (await createObligation("2026-11-30", "EUR")).receipt
      .entityId;
    const december = (await createObligation("2026-12-01", "BRL")).receipt
      .entityId;
    const across = await h.review("2026-11-30");
    assert.deepEqual(
      new Set(across.obligations.map((o) => o.id)),
      new Set([november, december]),
    );
    const active = (
      await h.run({
        type: "focus.start",
        scope: "pessoal",
        activity: "free",
        taskId: null,
        label: "Ainda aberto",
        focusMinutes: 25,
        breakMinutes: 5,
      })
    ).receipt.entityId;
    const before = (await h.store.getState(h.store.owner.id, "pessoal"))
      .revision;
    const review = await h.review();
    assert.equal(review.completed.value, 1);
    assert.equal(review.planned.value, 1);
    assert.equal(review.milestones.value, 1);
    assert.equal(review.focus.value, 10);
    assert.equal(review.study.value, 20);
    assert.equal(review.studyConfirmed.value, 20);
    assert.deepEqual(
      review.focus.evidence.map((e) => e.id),
      [focusId],
    );
    assert.deepEqual(
      review.study.evidence.map((e) => e.id),
      [sessionId],
    );
    assert.equal(review.excluded.activeFocus, 1);
    assert.ok(!review.focus.evidence.some((e) => e.id === active));
    assert.equal(
      (await h.store.getState(h.store.owner.id, "pessoal")).revision,
      before,
    );
    h.now.setTime(Date.parse("2026-12-21T10:00:00Z"));
    await h.run({ ...milestone, expectedVersion: 2, title: "Texto ajustado" });
    assert.equal((await h.review("2026-12-07")).milestones.value, 1);
    assert.equal((await h.review("2026-12-21")).milestones.value, 0);
  } finally {
    await h.close();
  }
});

it("V2 #20 metas derivam progresso, persistem sem duplicar tarefas e protegem versão, âmbito e origem", async () => {
  const h = await fixture();
  try {
    const projectId = (
      await h.run({
        type: "project.create",
        scope: "pessoal",
        name: "Projeto",
        outcome: "Resultado",
      })
    ).receipt.entityId;
    const taskId = (
      await h.run({
        type: "task.create",
        scope: "pessoal",
        projectId,
        title: "Entregar",
        dueDate: null,
      })
    ).receipt.entityId;
    const command = {
      type: "goal.save",
      scope: "pessoal",
      id: null,
      expectedVersion: 0,
      definition: definition({ projectId }),
    } as const;
    const op = randomUUID(),
      id = (await h.run(command, op)).receipt.entityId;
    assert.equal((await h.run(command, op)).receipt.replayed, true);
    assert.equal((await h.goals()).items[0]!.progress.value, 0);
    await h.run({
      type: "task.progress",
      scope: "pessoal",
      taskId,
      expectedVersion: 1,
      kind: "complete",
      note: "Finalizado",
    });
    assert.equal((await h.goals()).items[0]!.progress.value, 1);
    await h.run({
      ...command,
      id,
      expectedVersion: 1,
      definition: definition({ projectId, target: 5 }),
    });
    assert.equal(
      (await h.store.getState(h.store.owner.id, "pessoal")).tasks.length,
      1,
    );
    await assert.rejects(
      h.run({ ...command, id, expectedVersion: 1 }),
      /mudou/,
    );
    await assert.rejects(
      h.run({ ...command, scope: "profissional" }),
      /Projeto não encontrado/,
    );
    await assert.rejects(
      h.store.execute(
        h.store.owner.id,
        {
          operationId: randomUUID(),
          command: { ...command, id, expectedVersion: 2 },
        },
        { source: "atena", actorId: "agent:atena" },
      ),
      /proprietário/,
    );
    await h.run({
      type: "goal.archive",
      scope: "pessoal",
      id,
      expectedVersion: 2,
      archived: true,
    });
    assert.equal((await h.goals()).items[0]!.progress.status, "unavailable");
    await h.reopen();
    assert.equal((await h.goals()).items[0]!.goal.target, 5);
    await h.run({
      type: "goal.archive",
      scope: "pessoal",
      id,
      expectedVersion: 3,
      archived: false,
    });
    assert.equal((await h.goals()).items[0]!.progress.value, 1);
    assert.equal(
      (
        (await h.store.queryOwnerData(h.store.owner.id, "profissional", {
          view: "goals",
        })) as { items: unknown[] }
      ).items.length,
      0,
    );
  } finally {
    await h.close();
  }
});
