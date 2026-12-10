import type {
  DayPlanCommand,
  PlanProposal,
  ReplanPreview,
} from "@imperador/contracts";

export function scheduleFromProposal(
  proposal: PlanProposal,
  approvedIds: readonly string[],
): DayPlanCommand {
  return {
    type: "dayPlan.schedule",
    scope: proposal.scope,
    from: proposal.from,
    to: proposal.to,
    taskIds: null,
    fingerprint: proposal.fingerprint,
    moves: proposal.items
      .filter((item) => approvedIds.includes(item.taskId))
      .map((item) => ({
        taskId: item.taskId,
        expectedVersion: item.expectedVersion,
        plannedDate: item.date,
        plannedTime: item.time,
      })),
  };
}
export function replanFromPreview(preview: ReplanPreview): DayPlanCommand {
  return {
    type: "dayPlan.replan",
    scope: preview.scope,
    day: preview.day,
    fingerprint: preview.fingerprint,
    moves: preview.moves.map((item) => ({
      taskId: item.taskId,
      expectedVersion: item.expectedVersion,
      plannedDate: item.after.plannedDate,
      plannedTime: item.after.plannedTime,
    })),
  };
}
