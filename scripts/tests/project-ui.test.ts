import assert from "node:assert/strict";
import { it } from "node:test";
import type {
  ProjectTemplateContent,
  ProjectTemplateTask,
} from "../../lib/imperador-contracts/src/project-depth";
import { parseProjectTemplateContent } from "../../lib/imperador-domain/src/project-templates";
import { removeTemplateTask } from "../../artifacts/imperador-cockpit/src/lib/project-template-edit";
import {
  generalRows,
  generalCounts,
} from "../../artifacts/imperador-cockpit/src/lib/general-view";

const task = (
  patch: Partial<ProjectTemplateTask> = {},
): ProjectTemplateTask => ({
  title: "Tarefa",
  stageKey: null,
  dueOffsetDays: null,
  priority: "normal",
  estimateMinutes: null,
  checklist: [],
  parentIndex: null,
  dependsOn: [],
  ...patch,
});
const content = (tasks: ProjectTemplateTask[]): ProjectTemplateContent => ({
  outcome: "",
  criteria: "",
  description: "",
  stages: [],
  milestones: [],
  tasks,
});

it("removing an unrelated template task reindexes hierarchy/dependencies/checklist without losing links", () => {
  const original = content([
    task(),
    task({
      checklist: [{ text: "Subtarefa", required: true, subtaskIndex: 2 }],
    }),
    task({ parentIndex: 1 }),
    task({ dependsOn: [2] }),
  ]);
  const result = parseProjectTemplateContent(removeTemplateTask(original, 0));
  assert.equal(result.tasks[1].parentIndex, 0);
  assert.deepEqual(result.tasks[2].dependsOn, [1]);
  assert.deepEqual(result.tasks[0].checklist[0], {
    text: "Subtarefa",
    required: true,
    subtaskIndex: 1,
  });
  assert.equal(original.tasks.length, 4);
  assert.equal(result.tasks[0].dueOffsetDays, null);
});

it("does not silently delete task relationships during model maintenance", () => {
  for (const reference of [
    task({ parentIndex: 0 }),
    task({ dependsOn: [0] }),
    task({ checklist: [{ text: "Linked", required: false, subtaskIndex: 0 }] }),
  ])
    assert.throws(
      () => removeTemplateTask(content([task(), reference]), 0),
      /vínculos/,
    );
});

it("rejects a missing task and keeps the remaining model compatible with its canonical validator", () => {
  assert.throws(
    () => removeTemplateTask(content([task()]), 2),
    /não encontrada/,
  );
  const result = removeTemplateTask(content([task(), task()]), 1);
  assert.equal(parseProjectTemplateContent(result).tasks.length, 1);
});

it("General preserves original records and explicit scopes even for identical titles or local identifiers", () => {
  const personal = Object.freeze({
    id: "same",
    title: "Revisar",
    amountCents: 10000,
    currency: "BRL",
  });
  const professional = Object.freeze({
    id: "same",
    title: "Revisar",
    amountCents: 200,
    currency: "EUR",
  });
  const rows = generalRows([personal], [professional]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].scope, "pessoal");
  assert.equal(rows[1].scope, "profissional");
  assert.equal(rows[0].item, personal);
  assert.equal(rows[1].item, professional);
  assert.deepEqual(
    rows.map((row) => [row.item.amountCents, row.item.currency]),
    [
      [10000, "BRL"],
      [200, "EUR"],
    ],
  );
});

it("General counts do not revive closed or archived records and preserve separate scope totals", () => {
  const state = (tasks: unknown[], projects: unknown[], followups: unknown[]) =>
    ({
      tasks,
      projects,
      followups,
    }) as unknown as import("../../lib/imperador-contracts/src/index").WorkspaceState;
  const personal = state(
    [
      { status: "open", archivedAt: null },
      { status: "completed", archivedAt: null },
      { status: "open", archivedAt: "2026-01-01" },
    ],
    [
      { lifecycle: "planned", archivedAt: null },
      { lifecycle: "completed", archivedAt: null },
    ],
    [{ status: "active" }, { status: "paused" }],
  );
  const professional = state(
    [{ status: "cancelled", archivedAt: null }],
    [{ lifecycle: "active", archivedAt: null }],
    [],
  );
  assert.deepEqual(generalCounts(personal, professional), [
    { scope: "pessoal", projects: 1, tasks: 1, followups: 1 },
    { scope: "profissional", projects: 1, tasks: 0, followups: 0 },
  ]);
});
