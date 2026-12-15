import type {
  TreatmentCommand,
  TreatmentNotes,
  TreatmentStatus,
} from "@imperador/contracts";
import {
  DomainError,
  integer,
  parseCivilDate,
  parseId,
  parseScope,
  record,
  text,
} from "./index";
const noteLabels: Record<string, string> = {
  decision: "Decisão",
  nextStep: "Próximo passo",
  observation: "Observações",
  blockers: "Bloqueios observados",
  evidence: "Evidências",
  result: "Resultado da revisão",
};

export const isTreatment = (c: { type: string }): c is TreatmentCommand =>
  c.type === "treatment.save";
export function parseTreatmentCommand(value: unknown): TreatmentCommand | null {
  if (
    !value ||
    typeof value !== "object" ||
    !isTreatment(value as { type: string })
  )
    return null;
  const r = record(value, [
    "type",
    "scope",
    "taskId",
    "date",
    "expectedVersion",
    "taskVersion",
    "status",
    "notes",
    "confirmed",
  ]);
  const n = record(r.notes, [
    "observation",
    "blockers",
    "decision",
    "evidence",
    "nextStep",
    "result",
  ], ["reviewOn", "deferredUntil"]);
  if (
    !["draft", "skipped", "treated"].includes(String(r.status)) ||
    typeof r.confirmed !== "boolean"
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "Estado ou confirmação inválidos.",
    );
  const date = parseCivilDate(r.date, "Data");
  if (!date)
    throw new DomainError("VALIDATION_ERROR", "Informe a data de tratamento.");
  const reviewOn = n.reviewOn === undefined || n.reviewOn === "" ? "" : parseCivilDate(n.reviewOn, "Rever em");
  if (reviewOn && reviewOn < date)
    throw new DomainError("VALIDATION_ERROR", "A data para rever não pode ser anterior ao dia do tratamento.");
  const deferredUntil =
    n.deferredUntil === undefined || n.deferredUntil === ""
      ? ""
      : parseCivilDate(n.deferredUntil, "Adiar até");
  if (r.status === "treated" && deferredUntil && deferredUntil <= date)
    throw new DomainError("VALIDATION_ERROR", "A data para adiar precisa ser posterior ao dia do tratamento.");
  const notes = Object.fromEntries(
    Object.entries(n)
      .filter(([k]) => k !== "reviewOn" && k !== "deferredUntil")
      .map(([k, v]) => [k, text(v, noteLabels[k] ?? k, 4000, false)]),
  ) as unknown as TreatmentNotes;
  notes.reviewOn = reviewOn ?? "";
  notes.deferredUntil = deferredUntil ?? "";
  for (const key of [
    "observation",
    "blockers",
    "decision",
    "evidence",
    "nextStep",
    "result",
  ] as const)
    if (typeof notes[key] !== "string")
      throw new DomainError(
        "VALIDATION_ERROR",
        "Informe os campos do prontuário.",
      );
  return {
    type: "treatment.save",
    scope: parseScope(r.scope),
    taskId: parseId(r.taskId, "Tarefa"),
    date,
    expectedVersion: integer(r.expectedVersion, "Versão do tratamento", 0),
    taskVersion: integer(r.taskVersion, "Versão da tarefa", 1),
    status: r.status as TreatmentStatus,
    notes,
    confirmed: r.confirmed,
  };
}
