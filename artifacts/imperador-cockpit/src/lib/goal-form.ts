import type { Goal, GoalDefinition } from "@imperador/contracts";
/** Editing an entity sends only editable definition fields, never server metadata. */
export function goalFormDefinition(goal: Goal): GoalDefinition {
  return {
    name: goal.name,
    metric: goal.metric,
    from: goal.from,
    to: goal.to,
    target: goal.target,
    projectId: goal.projectId,
    subjectId: goal.subjectId,
  };
}
