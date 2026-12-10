import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readStudyCollection } from "../../artifacts/imperador-cockpit/src/lib/use-study-collection";
import { RequestError } from "../../artifacts/imperador-cockpit/src/lib/v1-api";
import {
  buildStudyActivityReport,
  type StudyResultTarget,
} from "../../artifacts/imperador-cockpit/src/lib/study-result-command";
import { parseStudiesCommand } from "../../lib/imperador-domain/src/studies";
import type {
  CurriculumActivity,
  StudyCurriculum,
  Task,
} from "../../lib/imperador-contracts/src/index";

const item = (id: string) => ({ id });
const page = (
  ids: string[],
  nextCursor: string | null,
  revision = 4,
  total = 2,
) => ({
  items: ids.map(item),
  nextCursor,
  revision,
  total,
});

const ids = {
  curriculum: "11111111-1111-4111-8111-111111111111",
  activity: "22222222-2222-4222-8222-222222222222",
  report: "33333333-3333-4333-8333-333333333333",
  selected: "44444444-4444-4444-8444-444444444444",
  unselected: "55555555-5555-4555-8555-555555555555",
  archived: "66666666-6666-4666-8666-666666666666",
};

function resultTarget(
  status: StudyResultTarget["status"],
  previous: CurriculumActivity["status"] = "partial",
): StudyResultTarget {
  const task = (id: string, archivedAt: string | null = null) =>
    ({
      id,
      title: "Linked activity",
      version: 7,
      archivedAt,
      status: status === "not_done" ? "completed" : "in_progress",
    }) as Task;
  return {
    status,
    curriculum: { id: ids.curriculum, version: 9 } as StudyCurriculum,
    activity: {
      id: ids.activity,
      status: previous,
      reportId: ids.report,
    } as CurriculumActivity,
    tasks: [
      task(ids.selected),
      task(ids.unselected),
      task(ids.archived, "2026-12-09T10:00:00Z"),
    ],
  };
}

describe("Study result dialog command matches domain validation", () => {
  it("sends complete with an explicit selection and never resolves checklists implicitly", () => {
    const command = buildStudyActivityReport(
      resultTarget("done"),
      {
        performedOn: "2026-12-10",
        completedPart: "  Finished examples  ",
        pendingPart: "Stale hidden field",
        note: " Confirmed ",
      },
      [ids.selected, ids.archived],
    );
    assert.doesNotThrow(() => parseStudiesCommand(command));
    assert.equal(command.pendingPart, "");
    assert.equal(command.correctsReportId, null);
    assert.deepEqual(command.taskUpdates, [
      {
        taskId: ids.selected,
        expectedVersion: 7,
        action: "complete",
        note: "Confirmed",
        resolveChecklist: false,
      },
    ]);
    assert.deepEqual(command.activityIds, [ids.activity]);
    assert.equal(command.expectedVersion, 9);
  });

  it("sends progress without resolveChecklist and references the current report for done-to-partial correction", () => {
    const command = buildStudyActivityReport(
      resultTarget("partial", "done"),
      {
        performedOn: "2026-12-10",
        completedPart: " Examples completed ",
        pendingPart: " Exercises remain ",
        note: " Correction based on review ",
      },
      [ids.selected],
    );
    assert.doesNotThrow(() => parseStudiesCommand(command));
    assert.equal(command.correctsReportId, ids.report);
    assert.equal(command.taskUpdates?.[0].action, "progress");
    assert.equal(
      Object.hasOwn(command.taskUpdates![0], "resolveChecklist"),
      false,
    );
    assert.equal(command.completedPart, "Examples completed");
    assert.equal(command.pendingPart, "Exercises remain");
  });

  it("sends reopen without resolveChecklist or stale completedPart for not-done correction", () => {
    const command = buildStudyActivityReport(
      resultTarget("not_done", "done"),
      {
        performedOn: "2026-12-10",
        completedPart: "Stale completed content",
        pendingPart: " Must repeat ",
        note: " The prior result was incorrect ",
      },
      [ids.selected],
    );
    assert.doesNotThrow(() => parseStudiesCommand(command));
    assert.equal(command.correctsReportId, ids.report);
    assert.equal(command.completedPart, "");
    assert.equal(command.taskUpdates?.[0].action, "reopen");
    assert.equal(
      Object.hasOwn(command.taskUpdates![0], "resolveChecklist"),
      false,
    );
  });

  it("does not alter any task without explicit selection, even when titles match", () => {
    for (const status of ["done", "partial", "not_done"] as const) {
      const command = buildStudyActivityReport(
        resultTarget(status),
        {
          performedOn: "2026-12-10",
          completedPart: "Completed examples",
          pendingPart: "Pending exercises",
          note: "Observed result",
        },
        [],
      );
      assert.doesNotThrow(() => parseStudiesCommand(command));
      assert.deepEqual(command.taskUpdates, []);
    }
  });

  it("uses the refreshed version and report identity instead of a previous correction target", () => {
    const target = resultTarget("not_done", "partial");
    const refreshedReport = "77777777-7777-4777-8777-777777777777";
    target.curriculum.version = 12;
    target.activity.reportId = refreshedReport;
    const command = buildStudyActivityReport(
      target,
      {
        performedOn: "2026-12-10",
        completedPart: "",
        pendingPart: "Repeat",
        note: "Correct the latest result",
      },
      [],
    );
    assert.doesNotThrow(() => parseStudiesCommand(command));
    assert.equal(command.correctsReportId, refreshedReport);
    assert.equal(command.expectedVersion, 12);
  });
});

function reader(pages: unknown[], calls: string[] = []) {
  return async <T>(url: string, _init?: RequestInit): Promise<T> => {
    calls.push(url);
    assert.ok(pages.length, "unexpected extra page request");
    const result = pages.shift();
    if (result instanceof Error) throw result;
    return result as T;
  };
}

describe("Study collection pagination", () => {
  it("loads records beyond the first 100 and preserves filters and cursor encoding", async () => {
    const ids = Array.from({ length: 103 }, (_, i) => String(i));
    const calls: string[] = [];
    const result = await readStudyCollection(
      "/api/studies/sessions?scope=pessoal&subjectId=subject-a",
      undefined,
      reader(
        [
          page(ids.slice(0, 100), "cursor+/=", 4, 103),
          page(ids.slice(100), null, 4, 103),
        ],
        calls,
      ),
    );
    assert.deepEqual(result, ids.map(item));
    const continuation = new URL(calls[1], "http://local.invalid");
    assert.equal(continuation.searchParams.get("subjectId"), "subject-a");
    assert.equal(continuation.searchParams.get("scope"), "pessoal");
    assert.equal(continuation.searchParams.get("pageSize"), "100");
    assert.equal(continuation.searchParams.get("cursor"), "cursor+/=");
  });

  it("restarts from the first page after revision conflict without mixing snapshots", async () => {
    const calls: string[] = [];
    const result = await readStudyCollection(
      "/api/studies/activities",
      undefined,
      reader(
        [
          page(["old"], "c1", 1),
          page(["changed"], null, 2),
          page(["new-a"], "c2", 3),
          page(["new-b"], null, 3),
        ],
        calls,
      ),
    );
    assert.deepEqual(result, [item("new-a"), item("new-b")]);
    assert.equal(
      new URL(calls[2], "http://local.invalid").searchParams.has("cursor"),
      false,
    );
  });

  it("stops after the bounded retry when the collection keeps changing", async () => {
    await assert.rejects(
      readStudyCollection(
        "/api/studies/activities",
        undefined,
        reader([
          page(["a"], "c1", 1),
          page(["b"], null, 2),
          page(["a"], "c2", 3),
          page(["b"], null, 4),
        ]),
      ),
      (error: unknown) =>
        error instanceof RequestError && error.code === "VERSION_CONFLICT",
    );
  });

  it("rejects duplicate IDs instead of claiming a complete collection", async () => {
    await assert.rejects(
      readStudyCollection(
        "/api/studies/cards",
        undefined,
        reader([page(["same"], "next"), page(["same"], null)]),
      ),
      (error: unknown) =>
        error instanceof RequestError && error.code === "INVALID_COLLECTION",
    );
  });

  it("rejects cursor cycles, empty continuations and incomplete final pages", async () => {
    for (const pages of [
      [page(["a"], "same", 4, 3), page(["b"], "same", 4, 3)],
      [page([], "next")],
      [page(["a"], null)],
      [{ items: [], revision: 1, total: -1, nextCursor: null }],
    ]) {
      await assert.rejects(
        readStudyCollection("/api/studies/cards", undefined, reader(pages)),
        (error: unknown) =>
          error instanceof RequestError && error.code === "INVALID_COLLECTION",
      );
    }
  });

  it("exposes a failed continuation instead of returning the successful first page", async () => {
    const failure = new RequestError(503, "STORAGE_UNAVAILABLE", "Unavailable");
    await assert.rejects(
      readStudyCollection(
        "/api/studies/sessions",
        undefined,
        reader([page(["a"], "next"), failure]),
      ),
      (error: unknown) => error === failure,
    );
  });

  it("forwards cancellation and preserves its failure", async () => {
    const controller = new AbortController();
    controller.abort();
    const cancelled = new Error("cancelled");
    await assert.rejects(
      readStudyCollection(
        "/api/studies/cards",
        controller.signal,
        async (_url, init) => {
          assert.equal(init?.signal, controller.signal);
          throw cancelled;
        },
      ),
      (error: unknown) => error === cancelled,
    );
  });

  it("supports empty collections and the unpaginated subjects endpoint", async () => {
    assert.deepEqual(
      await readStudyCollection(
        "/api/studies/cards",
        undefined,
        reader([page([], null, 1, 0)]),
      ),
      [],
    );
    assert.deepEqual(
      await readStudyCollection(
        "/api/studies/subjects",
        undefined,
        reader([[item("subject")]]),
      ),
      [item("subject")],
    );
  });

  it("accepts the real subjects envelope but rejects missing pagination for study records", async () => {
    const subjects = { items: [item("subject")], revision: 3 };
    assert.deepEqual(
      await readStudyCollection(
        "/api/v1/study-subjects?scope=pessoal",
        undefined,
        reader([subjects]),
      ),
      subjects.items,
    );
    await assert.rejects(
      readStudyCollection(
        "/api/v1/study/activities?scope=pessoal",
        undefined,
        reader([subjects]),
      ),
      (error: unknown) =>
        error instanceof RequestError && error.code === "INVALID_COLLECTION",
    );
  });
});
