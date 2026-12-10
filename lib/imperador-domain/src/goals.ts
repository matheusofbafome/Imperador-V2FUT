import type {
  GoalCommand,
  GoalDefinition,
  GoalEvidence,
  ReviewMeasure,
  StudySession,
} from "@imperador/contracts";
import {
  addCivilDays,
  DomainError,
  integer,
  parseCivilDate,
  parseId,
  parseScope,
  record,
  text,
} from "./index";

export const isGoal = (command: { type: string }): command is GoalCommand =>
  ["goal.save", "goal.archive"].includes(command.type);
export function parseGoalDefinition(value: unknown): GoalDefinition {
  const d = record(value, [
    "name",
    "metric",
    "from",
    "to",
    "target",
    "projectId",
    "subjectId",
  ]);
  if (
    ![
      "tasks",
      "focus_minutes",
      "study_minutes",
      "study_confirmed_minutes",
      "milestones",
    ].includes(String(d.metric))
  )
    throw new DomainError("VALIDATION_ERROR", "Métrica de meta inválida.");
  const from = parseCivilDate(d.from, "Início"),
    to = parseCivilDate(d.to, "Fim");
  if (!from || !to || to < from || to > addCivilDays(from, 365))
    throw new DomainError(
      "VALIDATION_ERROR",
      "Informe um período de até 366 dias.",
    );
  const projectId =
    d.projectId === null ? null : parseId(d.projectId, "Projeto");
  const subjectId =
    d.subjectId === null ? null : parseId(d.subjectId, "Matéria");
  if (projectId && subjectId)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Escolha um projeto ou uma matéria por meta.",
    );
  if (
    subjectId &&
    !["study_minutes", "study_confirmed_minutes"].includes(String(d.metric))
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "Metas de matéria usam tempo de estudo.",
    );
  const target = integer(d.target, "Quantidade", 1);
  if (target > 1_000_000)
    throw new DomainError("VALIDATION_ERROR", "Quantidade acima do limite.");
  return {
    name: text(d.name, "Nome", 120, true),
    metric: d.metric as GoalDefinition["metric"],
    from,
    to,
    target,
    projectId,
    subjectId,
  };
}
export function parseGoalCommand(value: unknown): GoalCommand | null {
  if (!value || typeof value !== "object" || !isGoal(value as { type: string }))
    return null;
  const r = value as Record<string, unknown>,
    scope = parseScope(r.scope);
  if (r.type === "goal.save") {
    record(r, ["type", "scope", "id", "expectedVersion", "definition"]);
    const id = r.id === null ? null : parseId(r.id, "Meta");
    const expectedVersion = integer(
      r.expectedVersion,
      "Versão",
      id === null ? 0 : 1,
    );
    if (!id && expectedVersion !== 0)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Uma nova meta começa na versão zero.",
      );
    const definition = parseGoalDefinition(r.definition);
    if (
      scope !== "pessoal" &&
      (definition.subjectId || definition.metric.startsWith("study_"))
    )
      throw new DomainError(
        "VALIDATION_ERROR",
        "Metas de estudo pertencem ao âmbito pessoal.",
      );
    return { type: "goal.save", scope, id, expectedVersion, definition };
  }
  record(r, ["type", "scope", "id", "expectedVersion", "archived"]);
  if (typeof r.archived !== "boolean")
    throw new DomainError(
      "VALIDATION_ERROR",
      "Estado de arquivamento inválido.",
    );
  return {
    type: "goal.archive",
    scope,
    id: parseId(r.id, "Meta"),
    expectedVersion: integer(r.expectedVersion, "Versão", 1),
    archived: r.archived,
  };
}

/** Deduplicate original entities, never linked calendar/task projections of the same execution. */
export function reviewMeasure(
  evidence: GoalEvidence[],
  unit: ReviewMeasure["unit"],
  reason: string,
): ReviewMeasure {
  const unique = [
    ...new Map(evidence.map((e) => [`${e.kind}:${e.id}`, e])).values(),
  ];
  return {
    status: "available",
    value: unique.reduce((sum, e) => sum + e.value, 0),
    unit,
    reason,
    evidence: unique,
  };
}
export function studyGoalEvidence(
  sessions: StudySession[],
  definition: Pick<GoalDefinition, "from" | "to" | "projectId" | "subjectId">,
  confirmedOnly = false,
): GoalEvidence[] {
  return sessions
    .filter(
      (s) =>
        s.status === "completed" &&
        s.date >= definition.from &&
        s.date <= definition.to &&
        (!definition.subjectId || s.subjectId === definition.subjectId) &&
        (!definition.projectId || s.projectId === definition.projectId),
    )
    .map((s) => ({
      kind: "study",
      id: s.id,
      label: s.topic || "Sessão de estudo",
      date: s.date,
      // A correction explicitly confirms the final total, superseding the original segments.
      value:
        Math.max(
          0,
          confirmedOnly
            ? s.lastCorrectionId
              ? s.effectiveSeconds
              : Math.min(s.effectiveSeconds, s.confirmedSeconds)
            : s.effectiveSeconds,
        ) / 60,
      href: "/estudos?tab=sessions",
    }));
}
