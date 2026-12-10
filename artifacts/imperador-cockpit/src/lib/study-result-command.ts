import type {
  CurriculumActivity,
  StudiesCommand,
  StudyCurriculum,
  Task,
} from "@imperador/contracts";

export interface StudyResultTarget {
  curriculum: StudyCurriculum;
  activity: CurriculumActivity;
  status: "done" | "partial" | "not_done";
  tasks: Task[];
}
export interface StudyResultForm {
  performedOn: string;
  completedPart: string;
  pendingPart: string;
  note: string;
}

export const isStudyResultCorrection = ({
  activity,
  status,
}: StudyResultTarget) =>
  (activity.status === "done" && status !== "done") ||
  (activity.status === "partial" && status === "not_done");

export const eligibleStudyResultTasks = ({
  status,
  tasks,
}: StudyResultTarget) =>
  tasks.filter(
    (task) =>
      !task.archivedAt &&
      task.status !== "cancelled" &&
      (status === "not_done"
        ? task.status === "completed"
        : task.status !== "completed"),
  );

/** Construct the exact command confirmed in the result dialog, without implicit task decisions. */
export function buildStudyActivityReport(
  target: StudyResultTarget,
  form: StudyResultForm,
  selectedTaskIds: string[],
): Extract<StudiesCommand, { type: "studyActivity.report" }> {
  const action =
    target.status === "done"
      ? "complete"
      : target.status === "not_done"
        ? "reopen"
        : "progress";
  const completedPart =
    target.status === "not_done" ? "" : form.completedPart.trim();
  return {
    type: "studyActivity.report",
    scope: "pessoal",
    curriculumId: target.curriculum.id,
    expectedVersion: target.curriculum.version,
    activityIds: [target.activity.id],
    status: target.status,
    performedOn: form.performedOn,
    completedPart,
    pendingPart: target.status === "done" ? "" : form.pendingPart.trim(),
    note: form.note.trim(),
    correctsReportId: isStudyResultCorrection(target)
      ? target.activity.reportId
      : null,
    taskUpdates: eligibleStudyResultTasks(target)
      .filter((task) => selectedTaskIds.includes(task.id))
      .map((task) => ({
        taskId: task.id,
        expectedVersion: task.version,
        action,
        note: form.note.trim() || completedPart,
        ...(action === "complete" ? { resolveChecklist: false } : {}),
      })),
  };
}
