import type { Transaction } from "@electric-sql/pglite";
import type {
  AcademicSubjectEvidence,
  AcademicTopicEvidence,
  AdvancedStudiesCommand,
  AdvancedStudiesOverview,
  CurriculumActivity,
  StudyEvaluation,
  StudyPath,
  StudiesQuery,
} from "@imperador/contracts";
import {
  civilMinutesInTimeZone,
  DomainError,
  masteryFromEvidence,
  parseStudyPathInput,
  projectAcademicExam,
} from "@imperador/domain";
import { readPlanProposal, loadPolicy } from "./day-plan";
import { studyToday, shiftDay } from "./study-calendar";
import { effectiveTimeZoneName } from "./timezone";
import {
  civil,
  studyActive,
  studyEntity,
  studyInsert,
  studyLoad,
  studyParent,
  studyRevision,
  studySave,
  type StudyRow,
} from "./studies-storage";
import type { Queryable } from "./read-model";

const active = `deleted_at IS NULL AND archived_at IS NULL`;
export async function assertStudyPaths(tx: Queryable, owner: string) {
  const rows = (
    await tx.query<StudyRow>(
      `SELECT * FROM study_paths WHERE owner_id=$1 AND scope='pessoal' AND ${active}`,
      [owner],
    )
  ).rows;
  const edges = new Map<string, Set<string>>();
  const subjects = new Set(
    (
      await tx.query<{ id: string }>(
        "SELECT id FROM study_subjects WHERE owner_id=$1 AND scope='pessoal'",
        [owner],
      )
    ).rows.map((r) => r.id),
  );
  const curricula = new Map(
    (
      await tx.query<{ id: string; subject_id: string }>(
        "SELECT id,subject_id FROM study_curricula WHERE owner_id=$1 AND scope='pessoal'",
        [owner],
      )
    ).rows.map((r) => [r.id, r.subject_id]),
  );
  for (const path of rows) {
    const d = path.data;
    const input = parseStudyPathInput({
      subjectId: d.subjectId,
      title: d.title,
      curriculumIds: d.curriculumIds,
      prerequisiteSubjectIds: d.prerequisiteSubjectIds,
    });
    if (
      input.subjectId !== path.subject_id ||
      !subjects.has(input.subjectId) ||
      input.prerequisiteSubjectIds.some((id) => !subjects.has(id)) ||
      input.curriculumIds.some((id) => curricula.get(id) !== input.subjectId)
    )
      throw new DomainError(
        "DEPENDENCY_CONFLICT",
        "A trilha contém vínculos ausentes ou currículos de outra matéria.",
      );
    if (!edges.has(input.subjectId)) edges.set(input.subjectId, new Set());
    for (const id of input.prerequisiteSubjectIds)
      edges.get(input.subjectId)!.add(id);
  }
  const indegree = new Map<string, number>();
  for (const [id, deps] of edges) {
    if (!indegree.has(id)) indegree.set(id, 0);
    for (const dep of deps) indegree.set(dep, (indegree.get(dep) ?? 0) + 1);
  }
  const queue = [...indegree].filter(([, n]) => n === 0).map(([id]) => id);
  for (let i = 0; i < queue.length; i++)
    for (const dep of edges.get(queue[i]) ?? []) {
      const n = indegree.get(dep)! - 1;
      indegree.set(dep, n);
      if (n === 0) queue.push(dep);
    }
  if (queue.length !== indegree.size)
    throw new DomainError(
      "DEPENDENCY_CONFLICT",
      "Os pré-requisitos entre matérias formam um ciclo.",
    );
}
export async function executeAdvancedStudies(
  tx: Transaction,
  owner: string,
  command: AdvancedStudiesCommand,
  now: string,
) {
  if (command.scope !== "pessoal")
    throw new DomainError(
      "VALIDATION_ERROR",
      "Estudos existe somente no âmbito pessoal.",
    );
  const creating = command.type === "studyPath.create";
  const before = creating
    ? null
    : await studyLoad(
        tx,
        owner,
        "study_paths",
        command.id,
        command.expectedVersion,
      );
  let data = before?.data ?? {},
    columns: Record<string, unknown> = {};
  if (
    command.type === "studyPath.create" ||
    command.type === "studyPath.update"
  ) {
    if (before) {
      studyActive(before);
      if (before.subject_id !== command.subjectId)
        throw new DomainError(
          "DEPENDENCY_CONFLICT",
          "A trilha conserva a matéria original.",
        );
    }
    await studyParent(tx, owner, "study_subjects", command.subjectId);
    for (const id of command.prerequisiteSubjectIds)
      await studyParent(tx, owner, "study_subjects", id);
    for (const id of command.curriculumIds) {
      const curriculum = await studyLoad(tx, owner, "study_curricula", id);
      studyActive(curriculum);
      if (curriculum.subject_id !== command.subjectId)
        throw new DomainError(
          "DEPENDENCY_CONFLICT",
          "Os currículos da trilha precisam pertencer à mesma matéria.",
        );
    }
    data = {
      subjectId: command.subjectId,
      title: command.title,
      curriculumIds: command.curriculumIds,
      prerequisiteSubjectIds: command.prerequisiteSubjectIds,
    };
    columns.subject_id = command.subjectId;
  } else if (command.type === "studyPath.archive") columns.archived_at = now;
  else {
    await studyParent(tx, owner, "study_subjects", String(before!.subject_id));
    for (const id of (before!.data.prerequisiteSubjectIds ?? []) as string[])
      await studyParent(tx, owner, "study_subjects", id);
    for (const id of (before!.data.curriculumIds ?? []) as string[]) {
      const c = await studyLoad(tx, owner, "study_curricula", id);
      studyActive(c);
    }
    columns.archived_at = null;
  }
  const after = before
    ? await studySave(
        tx,
        owner,
        "study_paths",
        before,
        data,
        columns,
        new Date(now),
      )
    : await studyInsert(tx, owner, "study_paths", data, columns, new Date(now));
  await assertStudyPaths(tx, owner);
  const eventType = creating
    ? "studyPath.created"
    : command.type === "studyPath.update"
      ? "studyPath.updated"
      : command.type === "studyPath.archive"
        ? "studyPath.archived"
        : "studyPath.restored";
  return {
    entityId: after.id,
    projectId: null,
    eventType: eventType as
      | "studyPath.created"
      | "studyPath.updated"
      | "studyPath.archived"
      | "studyPath.restored",
    before: before ? studyEntity<StudyPath>(before) : null,
    after: studyEntity<StudyPath>(after),
  };
}
async function academicRows(tx: Queryable, owner: string, subjectId?: string) {
  const args = subjectId ? [owner, subjectId] : [owner];
  const filter = subjectId ? " AND subject_id=$2" : "";
  const activities = (
    await tx.query<StudyRow>(
      `SELECT a.*,c.subject_id FROM study_activities a JOIN study_curricula c ON c.owner_id=a.owner_id AND c.scope=a.scope AND c.id=a.curriculum_id JOIN study_subjects s ON s.owner_id=c.owner_id AND s.id=c.subject_id
    WHERE a.owner_id=$1 AND a.scope='pessoal' AND a.deleted_at IS NULL AND a.archived_at IS NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL AND s.deleted_at IS NULL AND s.archived_at IS NULL${subjectId ? " AND c.subject_id=$2" : ""} ORDER BY a.curriculum_id,a.position,a.id`,
      args,
    )
  ).rows.map((r) => ({
    ...studyEntity<CurriculumActivity>(r),
    subjectId: String(r.subject_id),
  }));
  const evaluations = (
    await tx.query<StudyRow>(
      `SELECT * FROM study_evaluations WHERE owner_id=$1 AND scope='pessoal' AND ${active}${filter} ORDER BY data->>'performedOn',id`,
      args,
    )
  ).rows.map((r) => studyEntity<StudyEvaluation>(r));
  const blocks = (
    await tx.query<StudyRow>(
      `SELECT * FROM study_blocks WHERE owner_id=$1 AND scope='pessoal' AND ${active} AND status='planned'${filter}`,
      args,
    )
  ).rows;
  const links = (
    await tx.query<{ block_id: string; activity_id: string }>(
      `SELECT block_id,activity_id FROM study_block_activities WHERE owner_id=$1 AND scope='pessoal'`,
      [owner],
    )
  ).rows;
  return { activities, evaluations, blocks, links };
}
export async function readAcademicExams(
  tx: Queryable,
  owner: string,
  now: Date,
  subjectId?: string,
  loaded?: Awaited<ReturnType<typeof academicRows>>,
) {
  const rows = loaded ?? (await academicRows(tx, owner, subjectId));
  const today = await studyToday(tx, owner, now);
  const nowMinutes = civilMinutesInTimeZone(
    now,
    await effectiveTimeZoneName(tx, owner),
  );
  const exams = rows.evaluations.filter((e) => e.phase === "planned");
  if (!exams.length) return [];
  const maxDate = exams
    .map((e) => e.performedOn)
    .sort()
    .at(-1)!;
  const horizonEnd =
    maxDate > shiftDay(today, 120)
      ? shiftDay(today, 120)
      : shiftDay(maxDate, -1);
  const policy = (await loadPolicy(tx, owner)).policy;
  const days: Array<{ date: string; free: number; known: boolean }> = [];
  if (policy)
    for (let from = today; from <= horizonEnd; from = shiftDay(from, 31)) {
      const to =
        shiftDay(from, 30) > horizonEnd ? horizonEnd : shiftDay(from, 30);
      const plan = await readPlanProposal(
        tx,
        owner,
        "pessoal",
        { from, to, taskIds: [] },
        now,
      );
      for (const day of plan.days) {
        const c = day.capacity;
        days.push({
          date: c.day,
          free:
            c.state === "rest" || c.state === "closed"
              ? 0
              : Math.max(0, c.unallocatedMinutes ?? 0),
          known:
            c.estimateCertain &&
            c.breakMinutes !== null &&
            c.unallocatedMinutes !== null,
        });
      }
    }
  return exams.map((exam) => {
    const pending = rows.activities.filter(
      (a) =>
        a.subjectId === exam.subjectId &&
        (!exam.curriculumId || a.curriculumId === exam.curriculumId) &&
        a.status !== "done",
    );
    const work = new Map<string, number | null>();
    let unestimated = 0,
      contentMinutes = 0,
      practiceMinutes = 0,
      reviewMinutes = 0;
    for (const activity of pending) {
      const block = rows.blocks.find((b) =>
        rows.links.some(
          (l) => l.block_id === b.id && l.activity_id === activity.id,
        ),
      );
      const soleBlock =
        block && rows.links.filter((l) => l.block_id === block.id).length === 1;
      const estimate =
        activity.status === "partial"
          ? soleBlock && typeof block!.data.remainingMinutes === "number"
            ? block!.data.remainingMinutes
            : null
          : (activity.estimateMinutes ?? null);
      const hasChildren = rows.activities.some(
        (a) =>
          a.curriculumId === activity.curriculumId &&
          a.position > activity.position &&
          (a.level ?? 0) > (activity.level ?? 0) &&
          !rows.activities.some(
            (m) =>
              m.curriculumId === a.curriculumId &&
              m.position > activity.position &&
              m.position < a.position &&
              (m.level ?? 0) <= (activity.level ?? 0),
          ),
      );
      const minutes = hasChildren && estimate !== null ? null : estimate;
      work.set(activity.id, minutes);
      if (minutes === null) {
        unestimated++;
        continue;
      }
      if (activity.kind === "exercise" || activity.kind === "assessment")
        practiceMinutes += minutes;
      else if (activity.kind === "review") reviewMinutes += minutes;
      else contentMinutes += minutes;
    }
    let reservedMinutes = 0;
    const ranges = new Map<string, Array<{ start: number; end: number }>>();
    for (const block of rows.blocks) {
      const date = civil(block.date)!;
      if (date < today || date >= exam.performedOn) continue;
      const ids = rows.links
        .filter((l) => l.block_id === block.id)
        .map((l) => l.activity_id);
      if (!ids.length || ids.some((id) => !work.has(id))) continue;
      const knownWork = ids.reduce((sum, id) => sum + (work.get(id) ?? 0), 0);
      const declared =
        block.data.remainingMinutes ?? block.data.reservedMinutes;
      if (typeof declared !== "number") continue;
      const minutes = Math.min(declared, knownWork);
      if (minutes <= 0) continue;
      const time = block.data.time;
      if (typeof time === "string") {
        const [h, m] = time.split(":").map(Number);
        const start = Math.max(h * 60 + m, date === today ? nowMinutes : 0);
        const end = h * 60 + m + minutes;
        if (end > start) {
          if (!ranges.has(date)) ranges.set(date, []);
          ranges.get(date)!.push({ start, end });
        }
      } else reservedMinutes += minutes;
    }
    for (const rangesOfDay of ranges.values()) {
      let until = -1;
      for (const range of rangesOfDay.sort((a, b) => a.start - b.start)) {
        reservedMinutes += Math.max(
          0,
          range.end - Math.max(until, range.start),
        );
        until = Math.max(until, range.end);
      }
    }
    const availableDays = days.filter((d) => d.date < exam.performedOn);
    const reasons: string[] = [];
    if (exam.performedOn <= today)
      reasons.push(
        "A preparação considera somente os dias anteriores à prova; atualize uma data já alcançada.",
      );
    if (exam.performedOn > shiftDay(today, 121))
      reasons.push("A prova está além do horizonte verificável de 120 dias.");
    const blocked = pending.filter((a) =>
      (a.dependsOn ?? []).some(
        (id) =>
          !rows.activities.some(
            (dep) => dep.id === id && dep.status === "done",
          ),
      ),
    );
    if (blocked.length)
      reasons.push(
        `${blocked.length} atividade(s) ainda dependem de pré-requisitos; confirme a sequência da trilha.`,
      );
    return projectAcademicExam({
      evaluationId: exam.id,
      subjectId: exam.subjectId,
      title: exam.title,
      date: exam.performedOn,
      contentMinutes,
      curriculumPracticeMinutes: practiceMinutes,
      curriculumReviewMinutes: reviewMinutes,
      unestimatedActivities: unestimated,
      additional: exam.preparation,
      freeMinutes: policy
        ? availableDays.reduce((sum, d) => sum + d.free, 0)
        : null,
      reservedMinutes,
      capacityKnown: !!policy && availableDays.every((d) => d.known),
      reasons,
    });
  });
}
export async function readAdvancedStudies(
  tx: Queryable,
  owner: string,
  query: StudiesQuery,
  now: Date,
): Promise<AdvancedStudiesOverview> {
  const rows = await academicRows(tx, owner, query.subjectId);
  const subjects = (
    await tx.query<{ id: string; name: string }>(
      `SELECT id,name FROM study_subjects WHERE owner_id=$1 AND scope='pessoal' AND ${active}${query.subjectId ? " AND id=$2" : ""} ORDER BY name,id`,
      query.subjectId ? [owner, query.subjectId] : [owner],
    )
  ).rows;
  const paths = (
    await tx.query<StudyRow>(
      `SELECT * FROM study_paths WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL${query.subjectId ? " AND subject_id=$2" : ""} ORDER BY created_at,id`,
      query.subjectId ? [owner, query.subjectId] : [owner],
    )
  ).rows.map((r) => studyEntity<StudyPath>(r));
  const reviewEvidence = (
    await tx.query<{
      subject_id: string;
      answered: number;
      again: number;
      success: number;
    }>(
      `SELECT r.subject_id,count(*)::integer answered,count(*) FILTER(WHERE (l.data->>'rating')::integer=1)::integer again,count(*) FILTER(WHERE (l.data->>'rating')::integer>=3)::integer success FROM study_review_logs l JOIN study_reviews r ON r.owner_id=l.owner_id AND r.id=l.review_id WHERE l.owner_id=$1 AND l.scope='pessoal' AND l.data->>'rating' IS NOT NULL GROUP BY r.subject_id`,
      [owner],
    )
  ).rows;
  const sessions = (
    await tx.query<{ subject_id: string; seconds: number }>(
      `SELECT subject_id,coalesce(sum((data->>'effectiveSeconds')::integer),0)::integer seconds FROM study_sessions WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND status='completed' GROUP BY subject_id`,
      [owner],
    )
  ).rows;
  const evidence: AcademicSubjectEvidence[] = subjects.map((subject) => {
    const evaluations = rows.evaluations.filter(
      (e) => e.subjectId === subject.id && e.phase !== "planned",
    );
    const practice = evaluations.filter((e) => e.kind === "quiz");
    const questions = practice.reduce((sum, e) => sum + (e.questions ?? 0), 0),
      correct = practice.reduce((sum, e) => sum + (e.correct ?? 0), 0),
      uncorrected = practice.reduce(
        (sum, e) =>
          sum + (e.responses ?? []).filter((q) => q.correct === null).length,
        0,
      );
    const assessment = evaluations.filter(
      (e) =>
        e.kind !== "quiz" &&
        e.score !== null &&
        e.maxScore !== null &&
        e.maxScore > 0,
    );
    const assessmentPercent = assessment.length
      ? assessment.reduce((sum, e) => sum + (e.score! / e.maxScore!) * 100, 0) /
        assessment.length
      : null;
    const reviews = reviewEvidence.find((r) => r.subject_id === subject.id);
    const practicePercent = questions ? (correct / questions) * 100 : null,
      reviewPercent = reviews?.answered
        ? (reviews.success / reviews.answered) * 100
        : null;
    const exposed = rows.activities.filter(
      (a) =>
        a.subjectId === subject.id &&
        !["exercise", "assessment", "review"].includes(a.kind),
    );
    return {
      subjectId: subject.id,
      name: subject.name,
      exposure: {
        done: exposed.filter((a) => a.status === "done").length,
        total: exposed.length,
      },
      practice: { questions, correct, uncorrected, percent: practicePercent },
      assessments: { count: assessment.length, percent: assessmentPercent },
      reviews: {
        answered: reviews?.answered ?? 0,
        again: reviews?.again ?? 0,
        percent: reviewPercent,
      },
      effectiveSeconds:
        sessions.find((s) => s.subject_id === subject.id)?.seconds ?? 0,
      mastery: masteryFromEvidence(
        practicePercent,
        assessmentPercent,
        reviewPercent,
      ),
    };
  });
  const topics = new Map<string, AcademicTopicEvidence>();
  for (const evaluation of rows.evaluations.filter(
    (e) => e.phase !== "planned",
  ))
    for (const question of evaluation.responses ?? []) {
      const key =
        evaluation.subjectId +
        ":" +
        (question.activityId ?? question.topic.toLocaleLowerCase("pt-BR"));
      if (!topics.has(key))
        topics.set(key, {
          subjectId: evaluation.subjectId,
          topic: question.topic,
          activityId: question.activityId,
          questions: 0,
          correct: 0,
          uncorrected: 0,
          reinforcement: [],
        });
      const topic = topics.get(key)!;
      if (question.correct === null) topic.uncorrected++;
      else {
        topic.questions++;
        if (question.correct) topic.correct++;
        else
          topic.reinforcement.push({
            evaluationId: evaluation.id,
            questionId: question.id,
            prompt: question.prompt,
            answer: question.answer,
            expectedAnswer: question.expectedAnswer,
          });
      }
    }
  return {
    scope: "pessoal",
    today: await studyToday(tx, owner, now),
    revision: await studyRevision(tx, owner),
    paths,
    subjects: evidence,
    topics: [...topics.values()],
    exams: await readAcademicExams(tx, owner, now, query.subjectId, rows),
  };
}
