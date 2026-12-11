import type {
  Task,
  TreatmentNeed,
  TreatmentNeedCode,
  TreatmentSnapshot,
} from "@imperador/contracts";
import { addCivilDays } from "./time";

/** Janelas conservadoras, mostradas na tela. */
export const TREATMENT_NEAR_DUE_DAYS = 3;
export const TREATMENT_PERIODIC_DAYS = 7;

export interface TreatmentLastDecision {
  date: string;
  reviewedVersion: number;
  reviewOn: string | null;
  snapshot: TreatmentSnapshot | null;
}
export interface TreatmentNeedInput {
  task: Task;
  /** Última revisão confirmada (qualquer dia), se houver. */
  lastDecision: TreatmentLastDecision | null;
  /** Dependências ainda não concluídas. */
  blockedBy: string[];
  /** Próxima checagem de um acompanhamento ativo vinculado, se houver. */
  followupNext: string | null;
  /** Vínculo real com cronograma, matéria ou bloco de estudo. */
  studyLinked: boolean;
  /** Sessão de estudo da tarefa aguardando recuperação. */
  executionIssue: boolean;
}

export function snapshotOf(i: Pick<TreatmentNeedInput, "task" | "blockedBy" | "followupNext" | "executionIssue">): TreatmentSnapshot {
  const t = i.task;
  return {
    status: t.status,
    dueDate: t.dueDate,
    plannedDate: t.plannedDate,
    plannedTime: t.plannedTime,
    dependencies: [...t.dependencyIds].sort(),
    blocked: [...i.blockedBy].sort(),
    followupId: t.followupId,
    followupNext: i.followupNext,
    issue: i.executionIssue,
  };
}
const fieldLabels: Array<[keyof TreatmentSnapshot, string]> = [
  ["status", "situação"],
  ["dueDate", "prazo"],
  ["plannedDate", "planejamento"],
  ["plannedTime", "horário planejado"],
  ["dependencies", "dependências"],
  ["blocked", "bloqueios"],
  ["followupId", "acompanhamento"],
  ["followupNext", "próxima checagem"],
  ["issue", "execução de estudo"],
];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export function materialChanges(i: TreatmentNeedInput): { fields: string[]; precise: boolean } {
  const last = i.lastDecision;
  if (!last) return { fields: [], precise: true };
  if (!last.snapshot)
    return { fields: last.reviewedVersion !== i.task.version ? ["alteração sem detalhe"] : [], precise: false };
  const now = snapshotOf(i);
  return {
    fields: fieldLabels.filter(([k]) => !same(now[k], last.snapshot![k])).map(([, l]) => l),
    precise: true,
  };
}

/** Regras determinísticas: cada sinal tem código, motivo curto e fonte verificável na própria tarefa. */
export function evaluateTreatmentNeed(
  i: TreatmentNeedInput,
  today: string,
): { need: TreatmentNeed; changedSinceReview: boolean; reasons: string[] } {
  const { task: t, lastDecision: dec } = i;
  const signals: Array<[TreatmentNeedCode, string]> = [];
  const reviewHold = !!dec?.reviewOn && dec.reviewOn > today;
  const external = t.dueKind === "external";
  if (t.dueDate && t.dueDate < today)
    signals.push(["overdue", `${external ? "Prazo externo vencido" : "Prazo vencido"} em ${br(t.dueDate)}`]);
  if (t.dueDate === today && (!i.studyLinked || external))
    signals.push(["due_today", external ? "Prazo externo hoje" : "Prazo hoje"]);
  if (t.plannedDate && t.plannedDate < today && t.status !== "waiting")
    signals.push(["lost_plan", `Planejamento perdido (${br(t.plannedDate)})`]);
  const knownBlock = new Set(dec?.snapshot?.blocked ?? []);
  if (i.blockedBy.some((id) => !knownBlock.has(id)))
    signals.push(["blocked", `${i.blockedBy.length} dependência(s) pendente(s)`]);
  if (i.executionIssue) signals.push(["study_issue", "Sessão de estudo aguardando recuperação"]);
  if (t.status === "waiting") {
    if (i.followupNext && i.followupNext <= today)
      signals.push(["wait_check", `Checagem de espera vencida (${br(i.followupNext)})`]);
    else if (!i.followupNext && !dec)
      signals.push(["wait_undefined", "Espera sem checagem definida"]);
  }
  if (t.status === "inbox" && !dec) signals.push(["inbox", "Entrada sem organização"]);
  if (t.status === "open" && !t.dueDate && !t.plannedDate && !dec)
    signals.push(["no_due", "Sem prazo nem planejamento: organizar"]);
  const change = materialChanges(i);
  if (change.fields.length)
    signals.push([
      change.precise ? "changed" : "changed_unknown",
      change.precise
        ? `Mudou desde a última decisão: ${change.fields.join(", ")}`
        : "Tarefa alterada desde a última decisão (sem detalhe de campos; regra conservadora)",
    ]);
  if (
    (!i.studyLinked || external) &&
    t.dueDate &&
    t.dueDate > today &&
    t.dueDate <= addCivilDays(today, TREATMENT_NEAR_DUE_DAYS) &&
    (!reviewHold || external) &&
    (t.status !== "waiting" || external) &&
    (!dec || dec.date < addCivilDays(t.dueDate, -TREATMENT_NEAR_DUE_DAYS))
  )
    signals.push(["near_due", `Prazo em até ${TREATMENT_NEAR_DUE_DAYS} dias (${br(t.dueDate)})`]);
  const periodicOn = dec ? (dec.reviewOn ?? addCivilDays(dec.date, TREATMENT_PERIODIC_DAYS)) : null;
  // Estudo organizado não tem revisão periódica automática; só volta na data escolhida em "Rever em".
  if (dec && t.status !== "waiting" && periodicOn && periodicOn <= today && (!i.studyLinked || dec.reviewOn))
    signals.push([
      dec.reviewOn ? "scheduled" : "periodic",
      dec.reviewOn ? `Revisão agendada para ${br(dec.reviewOn)}` : `Revisão periódica (${TREATMENT_PERIODIC_DAYS} dias)`,
    ]);
  const decide = signals.length > 0;
  const nextReviewDate = decide
    ? null
    : t.status === "waiting"
      ? i.followupNext
      : dec
        ? (dec.reviewOn ?? (i.studyLinked ? null : addCivilDays(dec.date, TREATMENT_PERIODIC_DAYS)))
        : t.dueDate && (!i.studyLinked || t.dueKind === "external") && t.dueDate > today
          ? addCivilDays(t.dueDate, -TREATMENT_NEAR_DUE_DAYS)
          : null;
  const context = i.studyLinked
    ? "Estudo programado; execute pelo fluxo de estudos"
    : t.status === "waiting"
      ? `Aguardando${i.followupNext ? `; próxima checagem ${br(i.followupNext)}` : ""}`
      : dec
        ? `Decidida em ${br(dec.date)}; próxima revisão ${nextReviewDate ? br(nextReviewDate) : "por mudança"}`
        : t.dueDate
          ? `Futura e organizada (prazo ${br(t.dueDate)})`
          : "Organizada; sem exceção";
  return {
    need: {
      decide,
      code: signals[0]?.[0] ?? null,
      reason: decide ? signals[0]![1] : context,
      nextReviewDate,
    },
    changedSinceReview: change.fields.length > 0,
    reasons: decide ? signals.map((s) => s[1]) : [context],
  };
}
