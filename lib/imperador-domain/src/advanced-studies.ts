import type {
  AcademicExamProjection,
  AcademicSubjectEvidence,
  AdvancedStudiesCommand,
  StudyExamPreparation,
  StudyPathInput,
  StudyQuestionResponse,
} from "@imperador/contracts";
import {
  DomainError,
  integer,
  parseId,
  parseScope,
  record,
  text,
} from "./index";

const invalid = (message: string): never => {
  throw new DomainError("VALIDATION_ERROR", message);
};
function uniqueIds(value: unknown, label: string, max = 100): string[] {
  if (!Array.isArray(value) || value.length > max)
    invalid(`${label}: informe até ${max} vínculos.`);
  const ids = (value as unknown[]).map((v) => parseId(v, label));
  if (new Set(ids).size !== ids.length)
    invalid(`${label}: não repita vínculos.`);
  return ids;
}
export function parseStudyPathInput(value: unknown): StudyPathInput {
  const raw = record(value, [
    "subjectId",
    "title",
    "curriculumIds",
    "prerequisiteSubjectIds",
  ]);
  const subjectId = parseId(raw.subjectId, "Matéria");
  const prerequisiteSubjectIds = uniqueIds(
    raw.prerequisiteSubjectIds,
    "Pré-requisitos",
    30,
  );
  if (prerequisiteSubjectIds.includes(subjectId))
    invalid("Uma matéria não pode ser pré-requisito de si mesma.");
  return {
    subjectId,
    title: text(raw.title, "Trilha", 160, true),
    curriculumIds: uniqueIds(raw.curriculumIds, "Currículos"),
    prerequisiteSubjectIds,
  };
}
export const isAdvancedStudies = (c: {
  type: string;
}): c is AdvancedStudiesCommand =>
  /^studyPath\.(create|update|archive|restore)$/.test(c.type);
export function parseAdvancedStudiesCommand(
  value: unknown,
): AdvancedStudiesCommand | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!isAdvancedStudies(raw as { type: string })) return null;
  const scope = parseScope(raw.scope);
  if (scope !== "pessoal") invalid("Estudos existe somente no âmbito pessoal.");
  const create = raw.type === "studyPath.create";
  const change = create || raw.type === "studyPath.update";
  const keys = [
    "type",
    "scope",
    ...(create ? [] : ["id", "expectedVersion"]),
    ...(change
      ? ["subjectId", "title", "curriculumIds", "prerequisiteSubjectIds"]
      : []),
  ];
  record(raw, keys);
  const version = create
    ? {}
    : {
        id: parseId(raw.id),
        expectedVersion: integer(raw.expectedVersion, "Versão", 1),
      };
  const input = change
    ? parseStudyPathInput(
        Object.fromEntries(
          ["subjectId", "title", "curriculumIds", "prerequisiteSubjectIds"].map(
            (k) => [k, raw[k]],
          ),
        ),
      )
    : {};
  return {
    type: raw.type,
    scope,
    ...version,
    ...input,
  } as AdvancedStudiesCommand;
}
export function parseQuestionResponses(
  value: unknown,
): StudyQuestionResponse[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 200)
    invalid("Use até 200 questões por avaliação.");
  const responses = (value as unknown[]).map((value) => {
    const r = record(value, [
      "id",
      "topic",
      "activityId",
      "prompt",
      "answer",
      "expectedAnswer",
      "correct",
    ]);
    if (r.correct !== null && typeof r.correct !== "boolean")
      invalid("Marque acerto, erro ou ainda não corrigida.");
    return {
      id: parseId(r.id, "Questão"),
      topic: text(r.topic, "Tópico", 160, true),
      activityId:
        r.activityId === null ? null : parseId(r.activityId, "Atividade"),
      prompt: text(r.prompt, "Questão", 4000, true),
      answer: text(r.answer, "Resposta", 4000, false),
      expectedAnswer: text(r.expectedAnswer, "Gabarito", 4000, false),
      correct: r.correct as boolean | null,
    };
  });
  if (new Set(responses.map((r) => r.id)).size !== responses.length)
    invalid("As questões precisam de identidades distintas.");
  return responses;
}
export function parseExamPreparation(
  value: unknown,
): StudyExamPreparation | undefined {
  if (value === undefined) return undefined;
  const r = record(value, ["practiceMinutes", "reviewMinutes"]);
  const minutes = (value: unknown) => {
    if (value === null) return null;
    const n = integer(value, "Minutos adicionais", 0);
    if (n > 100000) invalid("Use até 100 mil minutos adicionais.");
    return n;
  };
  return {
    practiceMinutes: minutes(r.practiceMinutes),
    reviewMinutes: minutes(r.reviewMinutes),
  };
}
/** A transparent evidence index, never a diagnosis of mastery. Exposure does not enter the formula. */
export function masteryFromEvidence(
  practice: number | null,
  assessment: number | null,
  review: number | null,
): AcademicSubjectEvidence["mastery"] {
  const reasons: string[] = [];
  if (practice === null) reasons.push("Faltam questões de prática corrigidas.");
  if (assessment === null)
    reasons.push("Falta avaliação ou simulado com nota.");
  if (review === null) reasons.push("Faltam respostas de revisão registradas.");
  return {
    percent: reasons.length
      ? null
      : Math.round(Math.min(practice!, assessment!, review!) * 10) / 10,
    rule: "minimum_of_practice_assessment_review",
    reasons,
  };
}
export function projectAcademicExam(input: {
  evaluationId: string;
  subjectId: string;
  title: string;
  date: string;
  contentMinutes: number;
  curriculumPracticeMinutes: number;
  curriculumReviewMinutes: number;
  unestimatedActivities: number;
  additional: StudyExamPreparation | undefined;
  freeMinutes: number | null;
  reservedMinutes: number;
  capacityKnown: boolean;
  reasons?: string[];
}): AcademicExamProjection {
  const practiceMinutes =
    input.additional?.practiceMinutes == null
      ? null
      : input.curriculumPracticeMinutes + input.additional.practiceMinutes;
  const reviewMinutes =
    input.additional?.reviewMinutes == null
      ? null
      : input.curriculumReviewMinutes + input.additional.reviewMinutes;
  const remainingMinutes =
    input.contentMinutes +
    (practiceMinutes ?? input.curriculumPracticeMinutes) +
    (reviewMinutes ?? input.curriculumReviewMinutes);
  const availableMinutes = (input.freeMinutes ?? 0) + input.reservedMinutes;
  const reasons = [...(input.reasons ?? [])];
  if (input.unestimatedActivities)
    reasons.push(
      `${input.unestimatedActivities} atividade(s) sem estimativa restante confiável.`,
    );
  if (practiceMinutes === null)
    reasons.push(
      "Prática adicional ainda não estimada (zero também precisa ser informado).",
    );
  if (reviewMinutes === null)
    reasons.push(
      "Revisão adicional ainda não estimada (zero também precisa ser informado).",
    );
  if (!input.capacityKnown)
    reasons.push(
      "Disponibilidade incompleta: confirme política, pausas e durações dos compromissos.",
    );
  const known = !reasons.length;
  const shortageMinutes = Math.max(0, remainingMinutes - availableMinutes);
  const status = known
    ? shortageMinutes
      ? "shortage"
      : "fits"
    : "inconclusive";
  return {
    evaluationId: input.evaluationId,
    subjectId: input.subjectId,
    title: input.title,
    date: input.date,
    remainingMinutes,
    unestimatedActivities: input.unestimatedActivities,
    availableMinutes,
    enough: known ? shortageMinutes === 0 : null,
    shortageMinutes,
    contentMinutes: input.contentMinutes,
    practiceMinutes,
    reviewMinutes,
    reservedMinutes: input.reservedMinutes,
    freeMinutes: input.freeMinutes,
    capacityKnown: input.capacityKnown,
    status,
    reasons,
    alternatives:
      status === "fits"
        ? [
            "O saldo é compartilhado com outros estudos; confirme os horários no planejador.",
          ]
        : status === "shortage"
          ? [
              "Reduza o escopo de conteúdo com prioridade explícita.",
              "Reorganize compromissos flexíveis no planejador e confira a nova prévia.",
              "Se for possível, negocie a data da avaliação; não altere prazos externos automaticamente.",
            ]
          : [
              "Informe estimativas restantes e carga adicional de prática/revisão.",
              "Confirme a disponibilidade real antes de avaliar suficiência.",
            ],
  };
}
