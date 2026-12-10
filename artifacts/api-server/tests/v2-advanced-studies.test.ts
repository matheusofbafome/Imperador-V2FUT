import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  AdvancedStudiesOverview,
  Command,
  CurriculumActivity,
  StudyEvaluation,
  StudyEvaluationInput,
  StudyPage,
  StudyQuestionResponse,
  StudyReview,
  StudySession,
} from "@imperador/contracts";
import {
  DomainError,
  masteryFromEvidence,
  parseStudyEvaluationInput,
  projectAcademicExam,
} from "@imperador/domain";
import { createStore } from "../src/v1/store";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createRequestHandler } from "../src/v1/app";

const code = (expected: string) => (error: unknown) =>
  error instanceof DomainError && error.code === expected;
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "imperador-academic-"));
  const now = new Date("2026-12-10T10:00:00Z");
  const store = await createStore({ dataDir: dir, clock: () => new Date(now) });
  const run = (command: Command, operationId = randomUUID()) =>
    store.execute(store.owner.id, { command, operationId });
  const page = <T>(collection: string, extra: Record<string, unknown> = {}) =>
    store.queryStudies(store.owner.id, "pessoal", {
      collection,
      ...extra,
    }) as Promise<StudyPage<T>>;
  const advanced = (subjectId?: string) =>
    store.queryStudies(store.owner.id, "pessoal", {
      collection: "advanced",
      ...(subjectId ? { subjectId } : {}),
    }) as Promise<AdvancedStudiesOverview>;
  const subject = async (name = "Matéria original") =>
    (await run({ type: "subject.create", scope: "pessoal", name })).receipt
      .entityId;
  const curriculum = async (
    subjectId: string,
    estimateMinutes: number | null = 30,
  ) =>
    (
      await run({
        type: "studyCurriculum.create",
        scope: "pessoal",
        subjectId,
        projectId: null,
        referenceId: null,
        title: "Currículo canônico",
        sourceHash: null,
        activities: [
          {
            title: "Conteúdo",
            kind: "lesson",
            pages: [],
            referenceIds: [],
            originalDate: "2026-12-10",
            estimateMinutes,
          },
        ],
      })
    ).receipt.entityId;
  const evaluation = (
    subjectId: string,
    extra: Partial<StudyEvaluationInput> = {},
  ): StudyEvaluationInput => ({
    subjectId,
    curriculumId: null,
    referenceId: null,
    title: "Avaliação",
    performedOn: "2026-12-10",
    result: "Resultado observado",
    evidence: "Registro sintético",
    score: null,
    maxScore: null,
    reviewTopics: "",
    ...extra,
  });
  const question = (
    activityId: string | null,
    correct: boolean | null,
    topic = "Conceitos",
  ): StudyQuestionResponse => ({
    id: randomUUID(),
    activityId,
    topic,
    prompt: "Como explicar este conceito?",
    answer: correct === null ? "" : "Minha resposta",
    expectedAnswer: "Explicação conferida",
    correct,
  });
  return {
    store,
    run,
    page,
    advanced,
    subject,
    curriculum,
    evaluation,
    question,
    now,
    async close() {
      await store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
describe("V2 aprendizagem avançada", () => {
  it("serves authenticated path CRUD with idempotency and exact personal read envelopes", async () => {
    const h = await fixture();
    const server = createServer();
    try {
      const subjectId = await h.subject();
      const curriculumId = await h.curriculum(subjectId);
      server.on(
        "request",
        createRequestHandler(
          { store: h.store },
          { localPort: () => (server.address() as AddressInfo).port },
        ),
      );
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const session = await fetch(`${base}/api/session`);
      const cookie = session.headers.get("set-cookie")!.split(";")[0];
      const { csrfToken } = (await session.json()) as { csrfToken: string };
      const headers = {
        "content-type": "application/json",
        cookie,
        origin: "http://127.0.0.1:8761",
        "x-csrf-token": csrfToken,
        "idempotency-key": randomUUID(),
      };
      const input = {
        subjectId,
        title: "Trilha via REST",
        curriculumIds: [curriculumId],
        prerequisiteSubjectIds: [],
      };
      const created = await fetch(`${base}/api/v1/study/paths?scope=pessoal`, {
        method: "POST",
        headers,
        body: JSON.stringify(input),
      });
      assert.equal(created.status, 201);
      const result = (await created.json()) as {
        receipt: { entityId: string };
      };
      const repeated = await fetch(`${base}/api/v1/study/paths?scope=pessoal`, {
        method: "POST",
        headers,
        body: JSON.stringify(input),
      });
      assert.equal(repeated.status, 200);
      assert.equal(
        ((await repeated.json()) as { receipt: { replayed: boolean } }).receipt
          .replayed,
        true,
      );
      const read = await fetch(
        `${base}/api/v1/study/paths/${result.receipt.entityId}?scope=pessoal`,
        { headers: { cookie } },
      );
      assert.equal(read.status, 200);
      const row = (await read.json()) as {
        id: string;
        curriculumIds: string[];
        version: number;
      };
      assert.equal(row.id, result.receipt.entityId);
      assert.deepEqual(row.curriculumIds, [curriculumId]);
      assert.equal(read.headers.get("etag"), '"1"');
      const update = await fetch(
        `${base}/api/v1/study/paths/${row.id}?scope=pessoal`,
        {
          method: "PATCH",
          headers: {
            ...headers,
            "idempotency-key": randomUUID(),
            "if-match": '"1"',
          },
          body: JSON.stringify({ ...input, title: "Trilha revisada" }),
        },
      );
      assert.equal(update.status, 200);
      const professional = await fetch(
        `${base}/api/v1/study/advanced?scope=profissional`,
        { headers: { cookie } },
      );
      assert.equal(professional.status, 400);
    } finally {
      if (server.listening)
        await new Promise<void>((resolve) => server.close(() => resolve()));
      await h.close();
    }
  });
  it("keeps unknown evidence distinct from zero and never derives mastery from exposure", () => {
    assert.equal(masteryFromEvidence(null, null, null).percent, null);
    assert.equal(masteryFromEvidence(100, null, 100).percent, null);
    assert.equal(masteryFromEvidence(0, 80, 100).percent, 0);
    assert.equal(masteryFromEvidence(80, 90, 75).percent, 75);
    const base = {
      evaluationId: randomUUID(),
      subjectId: randomUUID(),
      title: "Prova",
      date: "2026-12-11",
      contentMinutes: 30,
      curriculumPracticeMinutes: 0,
      curriculumReviewMinutes: 0,
      unestimatedActivities: 1,
      additional: { practiceMinutes: 0, reviewMinutes: 0 },
      freeMinutes: 100,
      reservedMinutes: 0,
      capacityKnown: true,
    };
    assert.equal(projectAcademicExam(base).enough, null);
    assert.equal(
      projectAcademicExam({
        ...base,
        unestimatedActivities: 0,
        additional: undefined,
      }).status,
      "inconclusive",
    );
    assert.equal(
      projectAcademicExam({
        ...base,
        unestimatedActivities: 0,
        freeMinutes: 20,
      }).shortageMinutes,
      10,
    );
  });
  it("organizes curricula by stable references and rejects prerequisite cycles, foreign curricula, stale edits and deletion of referenced subjects", async () => {
    const h = await fixture();
    try {
      const a = await h.subject("Matéria A"),
        b = await h.subject("Matéria B");
      const ca = await h.curriculum(a),
        cb = await h.curriculum(b);
      const command: Command = {
        type: "studyPath.create",
        scope: "pessoal",
        subjectId: a,
        title: "Trilha A",
        curriculumIds: [ca],
        prerequisiteSubjectIds: [b],
      };
      const op = randomUUID();
      const path = (await h.run(command, op)).receipt.entityId;
      assert.equal((await h.run(command, op)).receipt.replayed, true);
      await assert.rejects(
        () =>
          h.run({
            type: "studyPath.create",
            scope: "pessoal",
            subjectId: b,
            title: "Ciclo",
            curriculumIds: [cb],
            prerequisiteSubjectIds: [a],
          }),
        code("DEPENDENCY_CONFLICT"),
      );
      await assert.rejects(
        () =>
          h.run({
            type: "studyPath.create",
            scope: "pessoal",
            subjectId: a,
            title: "Currículo errado",
            curriculumIds: [cb],
            prerequisiteSubjectIds: [],
          }),
        code("DEPENDENCY_CONFLICT"),
      );
      await assert.rejects(
        () =>
          h.run({
            type: "subject.delete",
            scope: "pessoal",
            subjectId: b,
            expectedVersion: 1,
          }),
        code("DEPENDENCY_CONFLICT"),
      );
      const before = await h.advanced(a);
      assert.deepEqual(before.paths[0].curriculumIds, [ca]);
      assert.equal(before.subjects[0].mastery.percent, null);
      await h.run({
        type: "studyPath.archive",
        scope: "pessoal",
        id: path,
        expectedVersion: 1,
      });
      await assert.rejects(
        () =>
          h.run({
            type: "studyPath.restore",
            scope: "pessoal",
            id: path,
            expectedVersion: 1,
          }),
        code("VERSION_CONFLICT"),
      );
      await h.run({
        type: "studyPath.create",
        scope: "pessoal",
        subjectId: b,
        title: "Trilha B",
        curriculumIds: [cb],
        prerequisiteSubjectIds: [a],
      });
      await assert.rejects(
        () =>
          h.run({
            type: "studyPath.restore",
            scope: "pessoal",
            id: path,
            expectedVersion: 2,
          }),
        code("DEPENDENCY_CONFLICT"),
      );
      assert.equal(
        (await h.page<CurriculumActivity>("activities", { curriculumId: ca }))
          .total,
        1,
      );
    } finally {
      await h.close();
    }
  });
  it("records questions in evaluations, derives corrected totals, shares one session clock and keeps separate FSRS cards per question", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const curriculumId = await h.curriculum(subjectId);
      const activity = (
        await h.page<CurriculumActivity>("activities", { curriculumId })
      ).items[0];
      const sessionId = (
        await h.run({
          type: "studySession.record",
          scope: "pessoal",
          subjectId,
          taskId: null,
          blockId: null,
          referenceId: null,
          curriculumId,
          activityIds: [activity.id],
          topic: "Prática da matéria",
          date: "2026-12-10",
          seconds: 600,
          note: "Tempo único",
        })
      ).receipt.entityId;
      const responses = [
        h.question(activity.id, true),
        h.question(activity.id, false),
        h.question(activity.id, null),
      ];
      const input = h.evaluation(subjectId, {
        curriculumId,
        kind: "quiz",
        sessionId,
        responses,
      });
      const evalId = (
        await h.run({
          type: "studyEvaluation.create",
          scope: "pessoal",
          ...input,
        })
      ).receipt.entityId;
      const stored = (
        await h.page<StudyEvaluation>("evaluations", { id: evalId })
      ).items[0];
      assert.equal(stored.questions, 2);
      assert.equal(stored.correct, 1);
      await h.run({
        type: "studyEvaluation.create",
        scope: "pessoal",
        ...h.evaluation(subjectId, {
          kind: "mock",
          score: 8,
          maxScore: 10,
          sessionId,
        }),
      });
      const reviewInput = (questionId: string) => ({
        type: "studyReview.create" as const,
        scope: "pessoal" as const,
        subjectId,
        referenceId: null,
        sessionId,
        evaluationId: evalId,
        questionId,
        activityId: activity.id,
        mode: "fsrs" as const,
        title: "Conceitos",
        prompt: "Pergunta",
        answer: "Resposta conferida",
        plannedDate: "2026-12-10",
      });
      const one = (await h.run(reviewInput(responses[0].id))).receipt.entityId;
      const two = (await h.run(reviewInput(responses[1].id))).receipt.entityId;
      assert.notEqual(one, two);
      await assert.rejects(
        () => h.run(reviewInput(responses[1].id)),
        code("DEPENDENCY_CONFLICT"),
      );
      await h.run({
        type: "studyReview.record",
        scope: "pessoal",
        id: one,
        expectedVersion: 1,
        rating: 3,
        response: "Lembrei",
        reviewedAt: h.now.toISOString(),
        nextDate: null,
      });
      const cardBefore = (await h.page<StudyReview>("reviews", { id: one }))
        .items[0];
      const view = await h.advanced(subjectId);
      assert.equal(view.subjects[0].effectiveSeconds, 600);
      assert.equal(view.subjects[0].practice.percent, 50);
      assert.equal(view.subjects[0].mastery.percent, 50);
      assert.equal(view.subjects[0].practice.uncorrected, 1);
      assert.equal(view.topics[0].reinforcement.length, 1);
      const cardAfter = (await h.page<StudyReview>("reviews", { id: one }))
        .items[0];
      assert.deepEqual(cardAfter.fsrs, cardBefore.fsrs);
      assert.equal((await h.page<StudySession>("sessions")).total, 1);
      await assert.rejects(
        () =>
          h.run({
            type: "studyEvaluation.update",
            scope: "pessoal",
            id: evalId,
            expectedVersion: stored.version,
            ...input,
            responses: [],
          }),
        code("DEPENDENCY_CONFLICT"),
      );
      assert.throws(
        () => parseStudyEvaluationInput({ ...input, questions: 3, correct: 1 }),
        code("VALIDATION_ERROR"),
      );
      await assert.rejects(
        () =>
          h.run({
            type: "studyEvaluation.update",
            scope: "pessoal",
            id: evalId,
            expectedVersion: stored.version,
            ...input,
            responses: responses.map((q) => ({ ...q, activityId: null })),
          }),
        code("DEPENDENCY_CONFLICT"),
      );
      // Existing editors can omit the new fields without erasing question identities or the session link.
      const { responses: _responses, sessionId: _session, ...legacy } = input;
      await h.run({
        type: "studyEvaluation.update",
        scope: "pessoal",
        id: evalId,
        expectedVersion: stored.version,
        ...legacy,
      });
      const kept = (
        await h.page<StudyEvaluation>("evaluations", { id: evalId })
      ).items[0];
      assert.deepEqual(kept.responses, responses);
      assert.equal(kept.sessionId, sessionId);
    } finally {
      await h.close();
    }
  });
  it("projects content, extra practice and reviews against actual shared capacity, without counting its reserved block twice", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const curriculumId = await h.curriculum(subjectId, 30);
      const activity = (
        await h.page<CurriculumActivity>("activities", { curriculumId })
      ).items[0];
      const examInput = h.evaluation(subjectId, {
        curriculumId,
        phase: "planned",
        title: "Prova próxima",
        performedOn: "2026-12-11",
        result: "",
        preparation: { practiceMinutes: 20, reviewMinutes: 20 },
      });
      const examId = (
        await h.run({
          type: "studyEvaluation.create",
          scope: "pessoal",
          ...examInput,
        })
      ).receipt.entityId;
      assert.equal((await h.advanced()).exams[0].status, "inconclusive");
      await h.run({
        type: "settings.update",
        scope: "pessoal",
        expectedVersion: 0,
        displayName: "",
        timeZone: "UTC",
        hideFinanceValues: false,
      });
      await h.run({
        type: "schedulingPolicy.save",
        scope: "pessoal",
        expectedVersion: 0,
        policy: {
          timezone: "UTC",
          restDays: [],
          planningStart: "10:00",
          planningEnd: "11:00",
          workWindowStart: "10:00",
          workWindowEnd: "11:00",
          workMinutes: 0,
          breakMinutes: 0,
          restDayExceptions: [],
        },
      });
      let exam = (await h.advanced()).exams[0];
      assert.equal(exam.remainingMinutes, 70);
      assert.equal(exam.availableMinutes, 60);
      assert.equal(exam.shortageMinutes, 10);
      await h.run({
        type: "studyActivity.schedule",
        scope: "pessoal",
        subjectId,
        activityId: activity.id,
        title: "Conteúdo",
        kind: "lesson",
        date: "2026-12-10",
        time: "10:00",
        minutes: 30,
      });
      exam = (await h.advanced()).exams[0];
      assert.equal(exam.reservedMinutes, 30);
      assert.equal(exam.freeMinutes, 30);
      assert.equal(exam.availableMinutes, 60);
      await h.run({
        type: "calendarEvent.create",
        scope: "profissional",
        title: "Compromisso profissional",
        description: "",
        location: "",
        allDay: false,
        startDate: "2026-12-10",
        endDate: "2026-12-10",
        startTime: "10:30",
        endTime: "11:00",
        nature: "fixed",
        recurrence: "none",
        recurrenceUntil: null,
        alertMinutes: null,
      });
      exam = (await h.advanced()).exams[0];
      assert.equal(exam.availableMinutes, 30);
      assert.equal(exam.shortageMinutes, 40);
      assert.ok(exam.alternatives.length);
      const input = {
        ...examInput,
        preparation: { practiceMinutes: null, reviewMinutes: 20 },
      };
      await h.run({
        type: "studyEvaluation.update",
        scope: "pessoal",
        id: examId,
        expectedVersion: 1,
        ...input,
      });
      assert.equal((await h.advanced()).exams[0].enough, null);
    } finally {
      await h.close();
    }
  });
  it("keeps a partial activity inconclusive and imports curriculum content without duplicating existing activities", async () => {
    const h = await fixture();
    try {
      const subjectId = await h.subject();
      const curriculumId = await h.curriculum(subjectId, 45);
      const original = (
        await h.page<CurriculumActivity>("activities", { curriculumId })
      ).items[0];
      const imported = await h.store.previewStudies(
        h.store.owner.id,
        "pessoal",
        {
          kind: "import",
          request: { curriculumId, outline: "Conteúdo\nPrática nova" },
        },
      );
      assert.equal(
        imported.entries?.filter((e) => e.action === "added").length,
        1,
      );
      const added = imported
        .entries!.filter((e) => e.action === "added")
        .map((e) => ({ ...e.activity!, estimateMinutes: 20 }));
      const content = {
        curriculumId,
        expectedVersion: 1,
        sourceHash: "a".repeat(64),
        activities: added,
        removeIds: [],
      };
      const preview = await h.store.previewStudies(
        h.store.owner.id,
        "pessoal",
        { kind: "content", request: content },
      );
      await h.run({
        type: "studyCurriculum.content",
        scope: "pessoal",
        ...content,
        expectedRevision: preview.revision,
        fingerprint: preview.fingerprint,
      });
      const activities = (
        await h.page<CurriculumActivity>("activities", { curriculumId })
      ).items;
      assert.equal(activities.length, 2);
      assert.ok(activities.some((a) => a.id === original.id));
      await h.run({
        type: "studyActivity.report",
        scope: "pessoal",
        curriculumId,
        expectedVersion: 2,
        activityIds: [original.id],
        status: "partial",
        performedOn: "2026-12-10",
        completedPart: "Primeira parte",
        pendingPart: "Segunda parte",
        note: "",
        correctsReportId: null,
      });
      await h.run({
        type: "studyEvaluation.create",
        scope: "pessoal",
        ...h.evaluation(subjectId, {
          curriculumId,
          phase: "planned",
          performedOn: "2026-12-20",
          result: "",
          preparation: { practiceMinutes: 0, reviewMinutes: 0 },
        }),
      });
      const view = await h.advanced(subjectId);
      assert.equal(view.exams[0].enough, null);
      assert.equal(view.exams[0].unestimatedActivities, 1);
      assert.equal(view.subjects[0].mastery.percent, null);
      assert.equal((await h.page("sessions")).total, 0);
      assert.equal((await h.page("reports")).total, 1);
    } finally {
      await h.close();
    }
  });
});
