import type { NoticeContext, Task, TreatmentQueue } from "@imperador/contracts";
import type { NoticeCandidate } from "./notices";

/** Importance and pending review explain attention; only a nearby consequence makes it high priority. */
export function noticeContext(
  candidate: NoticeCandidate,
  today: string,
  task?: Task,
  treatment?: TreatmentQueue["items"][number],
): NoticeContext {
  const due = [
    "task_due",
    "milestone_due",
    "finance_due",
    "followup_due",
  ].includes(candidate.kind);
  const reasons: string[] = [];
  if (due)
    reasons.push(
      candidate.occurrenceDate < today
        ? "Prazo vencido"
        : candidate.occurrenceDate === today
          ? "Prazo hoje"
          : "Prazo futuro",
    );
  if (task?.priority === "high" || task?.priority === "urgent")
    reasons.push(
      `Importância definida: ${task.priority === "urgent" ? "urgente" : "alta"}`,
    );
  if (treatment?.blockedBy.length)
    reasons.push(`${treatment.blockedBy.length} dependência(s) pendente(s)`);
  if (treatment?.changedSinceReview)
    reasons.push("A tarefa mudou depois do último tratamento");
  else if (treatment?.treatment?.status === "treated")
    reasons.push("Tratamento de hoje confirmado para a versão atual");
  else if (treatment) reasons.push("Tratamento de hoje ainda não confirmado");
  if (task?.status === "waiting") reasons.push("Aguardando retorno");
  if (!reasons.length)
    reasons.push(
      candidate.kind === "calendar_conflict"
        ? "Sobreposição confirmada de horários"
        : candidate.kind === "event_due"
          ? "Compromisso no calendário"
          : candidate.kind === "study_due"
            ? "Bloco de estudo planejado"
            : "Condição registrada na origem",
    );
  const priority =
    (due && candidate.occurrenceDate <= today) ||
    (candidate.kind === "calendar_conflict" &&
      candidate.occurrenceDate === today) ||
    (candidate.kind === "task_blocked" &&
      !!task?.dueDate &&
      task.dueDate <= today)
      ? "high"
      : "normal";
  const actions: NoticeContext["actions"] = [];
  if (task) {
    actions.push(
      { label: "Abrir prontuário", href: `/tarefas?id=${task.id}` },
      { label: "Tratar tarefa", href: `/tratamento?id=${task.id}` },
    );
    if (!treatment?.blockedBy.length)
      actions.push({ label: "Abrir foco", href: `/foco?tarefa=${task.id}` });
    if (task.projectId)
      actions.push({
        label: "Abrir projeto",
        href: `/projetos?id=${task.projectId}`,
      });
  } else if (candidate.link)
    actions.push({
      label:
        candidate.kind === "calendar_conflict"
          ? "Consultar conflito"
          : "Abrir origem",
      href: candidate.link,
    });
  if (task?.plannedDate || candidate.kind === "study_due")
    actions.push({
      label: "Revisar planejamento",
      href:
        candidate.kind === "study_due"
          ? "/estudos?tab=schedules"
          : `/calendario?date=${task?.plannedDate ?? today}`,
    });
  return {
    priority,
    reasons,
    actions,
    restAllowed:
      candidate.kind === "finance_due" ||
      candidate.kind === "document_due" ||
      candidate.kind === "event_due" ||
      candidate.kind === "calendar_conflict" ||
      (candidate.kind === "task_due" && task?.dueKind === "external"),
  };
}
