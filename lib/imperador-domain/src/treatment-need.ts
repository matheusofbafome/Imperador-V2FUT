import type {
  Task,
  TreatmentCategory,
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
  deferredUntil?: string | null;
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
    priority: t.priority,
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
  ["priority", "prioridade"],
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
    fields: fieldLabels
      .filter(([k]) => {
        // Snapshots anteriores não guardavam prioridade. Não transforme essa ausência
        // retroativa em uma mudança para todos os tratamentos já registrados.
        if (k === "priority" && !Object.prototype.hasOwnProperty.call(last.snapshot, k))
          return false;
        return !same(now[k], last.snapshot![k]);
      })
      .map(([, l]) => l),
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
  const change = materialChanges(i);
  const dueWasReviewed = !!dec && !!t.dueDate && dec.date >= t.dueDate;
  const planWasReviewed = !!dec && !!t.plannedDate && dec.date >= t.plannedDate;
  const externalCritical =
    external &&
    !!t.dueDate &&
    t.dueDate <= addCivilDays(today, TREATMENT_NEAR_DUE_DAYS);
  const deferredUntil = dec?.deferredUntil ?? null;
  const deferActive = !!deferredUntil && deferredUntil > today;
  if (
    t.dueDate &&
    t.dueDate < today &&
    (external || !dueWasReviewed || change.fields.includes("prazo"))
  )
    signals.push(["overdue", `${external ? "Prazo externo vencido" : "Prazo vencido"} em ${br(t.dueDate)}`]);
  if (t.dueDate === today && (!i.studyLinked || external))
    signals.push(["due_today", external ? "Prazo externo hoje" : "Prazo hoje"]);
  if (
    t.plannedDate &&
    t.plannedDate < today &&
    t.status !== "waiting" &&
    (!planWasReviewed || change.fields.includes("planejamento"))
  )
    signals.push(["lost_plan", `Planejamento perdido (${br(t.plannedDate)})`]);
  const knownBlock = new Set(dec?.snapshot?.blocked ?? []);
  if (i.blockedBy.some((id) => !knownBlock.has(id)))
    signals.push(["blocked", `${i.blockedBy.length} dependência(s) pendente(s)`]);
  if (i.executionIssue && !dec?.snapshot?.issue)
    signals.push(["study_issue", "Sessão de estudo aguardando recuperação"]);
  if (t.status === "waiting") {
    if (
      i.followupNext &&
      i.followupNext <= today &&
      (!dec || dec.date < i.followupNext || change.fields.includes("próxima checagem"))
    )
      signals.push(["wait_check", `Checagem de espera vencida (${br(i.followupNext)})`]);
    else if (!i.followupNext && !dec)
      signals.push(["wait_undefined", "Espera sem checagem definida"]);
  }
  if (t.status === "inbox" && !dec) signals.push(["inbox", "Entrada sem organização"]);
  if (t.status === "open" && !t.dueDate && !t.plannedDate && !dec)
    signals.push(["no_due", "Sem prazo nem planejamento: organizar"]);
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
    (!dec ||
      dec.date < addCivilDays(t.dueDate, -TREATMENT_NEAR_DUE_DAYS) ||
      (external && deferActive))
  )
    signals.push([
      "near_due",
      `Prazo ${external ? "externo " : ""}em até ${TREATMENT_NEAR_DUE_DAYS} dias (${br(t.dueDate)})`,
    ]);
  const deferExpired = !!deferredUntil && deferredUntil <= today;
  const deferHolding = deferActive && !externalCritical && change.fields.length === 0;
  if (deferExpired)
    signals.push(["deferred", `Adiamento chegou à data de revisão (${br(deferredUntil)})`]);
  const periodicOn = dec ? (dec.reviewOn ?? addCivilDays(dec.date, TREATMENT_PERIODIC_DAYS)) : null;
  // Estudo organizado não tem revisão periódica automática; só volta na data escolhida em "Rever em".
  if (dec && t.status !== "waiting" && periodicOn && periodicOn <= today && (!i.studyLinked || dec.reviewOn))
    signals.push([
      dec.reviewOn ? "scheduled" : "periodic",
      dec.reviewOn ? `Revisão agendada para ${br(dec.reviewOn)}` : `Revisão periódica (${TREATMENT_PERIODIC_DAYS} dias)`,
    ]);
  const activeSignals = deferHolding ? [] : signals;
  const decide = activeSignals.length > 0;
  const executionToday =
    !i.studyLinked && t.status !== "waiting" && t.plannedDate === today;
  const nextReviewDate = decide
    ? null
    : deferHolding
      ? deferredUntil
    : t.status === "waiting"
      ? i.followupNext
      : dec
        ? (dec.reviewOn ?? (i.studyLinked ? null : addCivilDays(dec.date, TREATMENT_PERIODIC_DAYS)))
        : t.dueDate && (!i.studyLinked || t.dueKind === "external") && t.dueDate > today
          ? addCivilDays(t.dueDate, -TREATMENT_NEAR_DUE_DAYS)
          : null;
  const context = deferHolding
    ? `Revisão adiada até ${br(deferredUntil!)}; os dados da tarefa permanecem intactos`
    : i.studyLinked
      ? "Estudo programado; execute pelo fluxo de estudos"
      : executionToday
        ? "Planejada para hoje; execute pelo fluxo da tarefa"
        : t.status === "waiting"
          ? `Aguardando${i.followupNext ? `; próxima checagem ${br(i.followupNext)}` : ""}`
          : t.dueDate && t.dueDate < today
            ? `Prazo vencido em ${br(t.dueDate)}; já revisado e mantido no contexto`
          : t.plannedDate && t.plannedDate < today
              ? `Planejada para ${br(t.plannedDate)}; já revisada e mantida no contexto`
              : dec
                ? `Decidida em ${br(dec.date)}; próxima revisão ${nextReviewDate ? br(nextReviewDate) : "por mudança"}`
                : t.dueDate
                  ? `Futura e organizada (prazo ${br(t.dueDate)})`
                  : "Organizada; sem exceção";
  const category: TreatmentCategory = decide
    ? "decision"
    : deferHolding
      ? "deferred"
      : executionToday
        ? "execution_today"
        : t.status === "waiting"
          ? "waiting_return"
          : nextReviewDate
            ? "scheduled_review"
            : "context";
  const primary = activeSignals[0]?.[1] ?? context;
  return {
    need: {
      decide,
      category,
      code: activeSignals[0]?.[0] ?? null,
      reason: primary,
      secondaryReasons: activeSignals.slice(1).map((s) => s[1]),
      nextReviewDate,
    },
    changedSinceReview: change.fields.length > 0,
    reasons: decide ? activeSignals.map((s) => s[1]) : [context],
  };
}
