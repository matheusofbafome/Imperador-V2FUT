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
import { kanbanVisibleTasks } from "../../artifacts/imperador-cockpit/src/lib/tasks";
import {
  fmtCount,
  fmtCurrency,
  fmtMonth,
  fmtMonthShort,
  fmtNumber,
} from "../../artifacts/imperador-cockpit/src/lib/v1-api";
import {
  projectProgressLabel,
  projectProgressFromTasks,
  stageExecutionStats,
  taskMatchesDateFilters,
} from "../../artifacts/imperador-cockpit/src/lib/tasks";
import type { Task, TaskDateFilter } from "../../lib/imperador-contracts/src/index";
import { parseTaskViewFilters } from "../../lib/imperador-domain/src/task-depth";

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

const stageTask = (id: string, patch: Record<string, unknown> = {}) =>
  ({ id, status: "open", archivedAt: null, stageId: null, ...patch }) as never;

it("project progress keeps the current formula and excludes cancelled and archived tasks", () => {
  const tasks = [
    stageTask("a", { status: "completed" }),
    stageTask("b"),
    stageTask("c", { status: "cancelled" }),
    stageTask("d", { archivedAt: "2026-01-01T00:00:00Z", status: "completed" }),
  ];
  const result = projectProgressFromTasks(tasks, [{ status: "achieved" }, { status: "pending" }]);
  assert.deepEqual(result, { tasks: 2, done: 1, pct: 50, milestones: 2, milestonesDone: 1 });
});

it("projects without eligible tasks show an empty state instead of zero percent", () => {
  assert.equal(projectProgressLabel({ tasks: 0, pct: 0 }), "Sem tarefas definidas");
  assert.equal(projectProgressLabel({ tasks: 4, pct: 75 }), "75%");
});

it("Kanban counts only the active tasks its four columns can render", () => {
  const tasks = [
    dateTask({ id: "inbox", status: "inbox" }),
    dateTask({ id: "open", status: "open" }),
    dateTask({ id: "progress", status: "in_progress" }),
    dateTask({ id: "waiting", status: "waiting" }),
    dateTask({ id: "completed", status: "completed" }),
    dateTask({ id: "cancelled", status: "cancelled" }),
    dateTask({ id: "archived", status: "open", archivedAt: "2026-12-15" }),
  ];
  assert.deepEqual(
    kanbanVisibleTasks(tasks).map((item) => item.id),
    ["inbox", "open", "progress", "waiting"],
  );
});

it("formats Portuguese counts, months, numbers, and currencies consistently", () => {
  assert.equal(fmtCount(1, "ponto de atenção", "pontos de atenção"), "1 ponto de atenção");
  assert.equal(fmtCount(2, "ponto de atenção", "pontos de atenção"), "2 pontos de atenção");
  assert.equal(fmtMonth("2026-12"), "dezembro de 2026");
  assert.equal(fmtMonth("2026-13"), "Mês indisponível");
  assert.equal(fmtMonthShort("2026-12"), "dez/2026");
  assert.equal(fmtNumber(1234), "1.234");
  assert.match(fmtCurrency(0, "USD"), /^US\$\s?0,00$/);
});

it("an empty stage is never reported as complete and stage counts exclude ineligible tasks", () => {
  const stages = [{ id: "s1" }, { id: "s2" }];
  const tasks = [
    stageTask("a", { stageId: "s1", status: "completed" }),
    stageTask("b", { stageId: "s1", status: "cancelled" }),
    stageTask("c", { stageId: "s1", archivedAt: "2026-01-01T00:00:00Z" }),
    stageTask("d", { stageId: "gone" }),
    stageTask("e"),
  ];
  assert.deepEqual(stageExecutionStats(tasks, "s1", stages), { total: 1, done: 1, open: 0, pct: 100 });
  assert.deepEqual(stageExecutionStats(tasks, "s2", stages), { total: 0, done: 0, open: 0, pct: 0 });
  assert.equal(stageExecutionStats(tasks, null, stages).total, 2);
});

const dateFilter = (
  mode: TaskDateFilter["mode"] = "all",
  date: string | null = null,
): TaskDateFilter => ({ mode, date });
const dateTask = (patch: Record<string, unknown> = {}) =>
  ({
    id: "task",
    status: "open",
    archivedAt: null,
    dueDate: null,
    plannedDate: null,
    ...patch,
  }) as unknown as Task;

it("task date filters match overdue and exact dates independently", () => {
  assert.equal(
    taskMatchesDateFilters(
      dateTask({ dueDate: "2026-12-14" }),
      dateFilter("exact", "2026-12-14"),
      dateFilter(),
      "2026-12-15",
    ),
    true,
  );
  assert.equal(
    taskMatchesDateFilters(
      dateTask({ dueDate: "2026-12-14", plannedDate: "2026-12-16" }),
      dateFilter("overdue"),
      dateFilter("exact", "2026-12-16"),
      "2026-12-15",
    ),
    true,
  );
  assert.equal(
    taskMatchesDateFilters(
      dateTask({ dueDate: "2026-12-15", plannedDate: "2026-12-16" }),
      dateFilter("overdue"),
      dateFilter(),
      "2026-12-15",
    ),
    false,
  );
  assert.equal(
    taskMatchesDateFilters(
      dateTask({ dueDate: "2026-12-14", plannedDate: "2026-12-16" }),
      dateFilter("exact", "2026-12-14"),
      dateFilter("exact", "2026-12-17"),
      "2026-12-15",
    ),
    false,
  );
});

it("overdue task filters exclude completed, cancelled, and archived tasks", () => {
  for (const patch of [
    { status: "completed" },
    { status: "cancelled" },
    { archivedAt: "2026-12-14T10:00:00.000Z" },
  ]) {
    assert.equal(
      taskMatchesDateFilters(
        dateTask({ dueDate: "2026-12-14", ...patch }),
        dateFilter("overdue"),
        dateFilter(),
        "2026-12-15",
      ),
      false,
    );
  }
});

it("saved task views accept legacy filters and validate new date filters", () => {
  const legacy = {
    collection: "all",
    status: "all",
    projectId: null,
    priority: "all",
    query: "",
    records: "active",
  };
  assert.deepEqual(parseTaskViewFilters(legacy), legacy);
  assert.deepEqual(
    parseTaskViewFilters({
      ...legacy,
      dueDateFilter: { mode: "exact", date: "2026-12-15" },
      plannedDateFilter: { mode: "overdue", date: null },
    }),
    {
      ...legacy,
      dueDateFilter: { mode: "exact", date: "2026-12-15" },
      plannedDateFilter: { mode: "overdue", date: null },
    },
  );
  assert.throws(
    () =>
      parseTaskViewFilters({
        ...legacy,
        dueDateFilter: { mode: "exact", date: null },
      }),
    /Escolha uma data/,
  );
});
