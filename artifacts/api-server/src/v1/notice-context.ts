import { createHash } from "node:crypto";
import type { CalendarItem, NoticeContext, Scope } from "@imperador/contracts";
import {
  addDays,
  documentNoticeCandidates,
  noticeCandidates,
  type DocumentNoticeRow,
  type NoticeCandidate,
} from "@imperador/domain";
import { noticeContext } from "@imperador/domain/src/notice-context";
import { readCalendar } from "./day-plan";
import { financeCalendarItems } from "./finance";
import { milestoneCalendarItems } from "./calendar-sources";
import { readTreatmentQueue } from "./treatments";
import type { Queryable } from "./read-model";

export type ContextualNotice = NoticeCandidate & { context: NoticeContext };
/** Projections reuse the same task treatment, finance and calendar sources as their screens. No origin is written. */
export async function collectNoticeContext(
  tx: Queryable,
  owner: string,
  scope: Scope,
  today: string,
  now: Date,
): Promise<Map<string, ContextualNotice>> {
  const queue = await readTreatmentQueue(tx, owner, scope, now);
  const byTask = new Map(queue.items.map((item) => [item.task.id, item]));
  const calendar = await readCalendar(
    tx,
    owner,
    scope,
    today,
    addDays(today, 2),
    now,
  );
  const deadlineTasks: CalendarItem[] = queue.items
    .filter((item) => item.task.dueDate)
    .map(({ task }) => ({
      sourceType: "task",
      sourceId: task.id,
      occurrenceKey: task.dueDate!,
      kind: "deadline",
      date: task.dueDate!,
      time: task.dueTime,
      minutes: null,
      title: task.title,
      dueKind: task.dueKind,
      done: false,
      projected: false,
      linkedTaskId: null,
    }));
  // These source readers have no calendar-range expansion: all overdue original obligations remain visible.
  const finance = await financeCalendarItems(
    tx,
    owner,
    scope,
    "0001-01-01",
    addDays(today, 2),
    today,
  );
  const milestones = await milestoneCalendarItems(
    tx,
    owner,
    scope,
    "0001-01-01",
    addDays(today, 1),
  );
  const reviews =
    scope === "pessoal"
      ? (
          await tx.query<{ n: number }>(
            "SELECT count(*)::integer n FROM study_reviews r JOIN study_subjects s ON s.id=r.subject_id AND s.owner_id=r.owner_id WHERE r.owner_id=$1 AND r.scope='pessoal' AND r.status='active' AND r.archived_at IS NULL AND r.deleted_at IS NULL AND s.archived_at IS NULL AND s.deleted_at IS NULL AND r.planned_date<=$2::date AND (r.data->>'dueAt' IS NULL OR (r.data->>'dueAt')::timestamptz<=$3)",
            [owner, today, now.toISOString()],
          )
        ).rows[0].n
      : 0;
  const candidates = noticeCandidates({
    scope,
    today,
    rest: false,
    muted: [],
    calendar: [
      ...calendar.items.filter((i) => i.kind === "routine"),
      ...deadlineTasks,
      ...finance,
      ...milestones,
    ],
    reviewsDue: reviews,
    includeOverdue: true,
  });
  const documents = (
    await tx.query<DocumentNoticeRow>(
      `SELECT r.id,r.title,to_char(d.valid_until,'YYYY-MM-DD') AS "validUntil",d.document_state AS "documentState",d.review_state AS "reviewState" FROM knowledge_references r JOIN knowledge_details d ON d.owner_id=r.owner_id AND d.scope=r.scope AND d.reference_id=r.id WHERE r.owner_id=$1 AND r.scope=$2 AND r.deleted_at IS NULL AND r.archived_at IS NULL`,
      [owner, scope],
    )
  ).rows;
  candidates.push(
    ...documentNoticeCandidates({ today, muted: [], rows: documents }),
  );
  const hasTaskNotice = new Set(
    candidates.filter((c) => c.sourceType === "task").map((c) => c.sourceId),
  );
  for (const item of queue.items) {
    if (hasTaskNotice.has(item.task.id)) continue;
    const pending =
      item.treatment?.status !== "treated" || item.changedSinceReview;
    if (!pending && !item.blockedBy.length) continue;
    const kind = item.changedSinceReview
      ? "source_changed"
      : item.blockedBy.length
        ? "task_blocked"
        : "treatment_pending";
    candidates.push({
      kind,
      triggerKey: `task_context:${item.task.id}:${today}`,
      title: item.task.title,
      body: item.changedSinceReview
        ? "A versão atual da tarefa ainda não foi revisada."
        : item.blockedBy.length
          ? "Confira as dependências antes de executar."
          : "Disponível para revisão diária; isso não significa atraso.",
      sourceType: "task",
      sourceId: item.task.id,
      link: `/tarefas?id=${item.task.id}`,
      occurrenceDate: today,
    });
  }
  const followups = (
    await tx.query<{
      id: string;
      title: string;
      date: string;
      project_id: string | null;
    }>(
      `SELECT f.id,f.title,to_char(f.next_check_date,'YYYY-MM-DD') AS date,f.project_id FROM followups f WHERE f.owner_id=$1 AND f.scope=$2 AND f.status='active' AND f.deleted_at IS NULL AND f.next_check_date<=$3::date AND NOT EXISTS(SELECT 1 FROM projects p WHERE p.owner_id=f.owner_id AND p.scope=f.scope AND p.id=f.project_id AND (p.deleted_at IS NOT NULL OR p.archived_at IS NOT NULL OR p.lifecycle IN ('paused','completed','abandoned')))`,
      [owner, scope, addDays(today, 1)],
    )
  ).rows;
  for (const f of followups) {
    const task = queue.items.find((i) => i.task.followupId === f.id)?.task;
    if (task) {
      for (let i = candidates.length - 1; i >= 0; i--)
        if (candidates[i].sourceId === task.id) candidates.splice(i, 1);
    }
    candidates.push({
      kind: "followup_due",
      triggerKey: `followup_due:${f.id}:${f.date}`,
      title: `Acompanhamento: ${f.title}`,
      body: `Checagem registrada para ${f.date}.`,
      sourceType: task ? "task" : "followup",
      sourceId: task?.id ?? f.id,
      link: task
        ? `/tarefas?id=${task.id}`
        : f.project_id
          ? `/projetos?id=${f.project_id}`
          : "/tarefas",
      occurrenceDate: f.date,
    });
  }
  for (const item of calendar.items.filter(
    (i) =>
      !i.done &&
      !i.projected &&
      (i.kind === "event" || i.kind === "study_block"),
  )) {
    const study = item.kind === "study_block";
    candidates.push({
      kind: study ? "study_due" : "event_due",
      triggerKey: `${study ? "study_due" : "event_due"}:${item.sourceId}:${item.occurrenceKey}`,
      title: item.title ?? (study ? "Estudo planejado" : "Compromisso"),
      body: `${item.date}${item.time ? ` às ${item.time}` : ""}${item.minutes !== null ? ` · ${item.minutes} min` : ""}.`,
      sourceType: study ? "study_block" : "calendar_event",
      sourceId: item.sourceId,
      link: study ? "/estudos?tab=schedules" : `/calendario?date=${item.date}`,
      occurrenceDate: item.date,
    });
  }
  const result = new Map<string, ContextualNotice>();
  for (const candidate of candidates) {
    const item =
      candidate.sourceType === "task" && candidate.sourceId
        ? byTask.get(candidate.sourceId)
        : undefined;
    const link =
      candidate.sourceType === "task"
        ? `/tarefas?id=${candidate.sourceId}`
        : candidate.sourceType === "finance_obligation"
          ? `/financeiro?id=${candidate.sourceId}`
          : candidate.sourceType === "study_review"
            ? "/estudos?tab=reviews"
            : candidate.sourceType === "milestone" ||
                candidate.sourceType === "routine"
              ? `/calendario?date=${candidate.occurrenceDate}`
              : candidate.sourceType === "knowledge_reference"
                ? `/buscar?q=${encodeURIComponent(candidate.title.replace(/^[^:]+: /, ""))}`
                : candidate.link;
    const normalized = { ...candidate, link };
    result.set(candidate.triggerKey, {
      ...normalized,
      context: noticeContext(normalized, today, item?.task, item),
    });
  }
  for (const conflict of calendar.conflicts) {
    const hash = createHash("sha256")
      .update([conflict.date, ...[conflict.a, conflict.b].sort()].join("|"))
      .digest("hex");
    const minutes = conflict.end - conflict.start;
    const candidate: NoticeCandidate = {
      kind: "calendar_conflict",
      triggerKey: `calendar_conflict:${hash}`,
      title: conflict.foreign
        ? "Sobreposição entre âmbitos"
        : "Conflito de horários",
      body: `${minutes} min de sobreposição ${conflict.foreign ? "com tempo ocupado em outro âmbito; nenhum conteúdo foi compartilhado." : conflict.kind === "fixed_conflict" ? "entre compromissos fixos." : "entre itens flexíveis; confira o planejamento."}`,
      sourceType: "calendar_conflict",
      sourceId: null,
      link: `/calendario?date=${conflict.date}`,
      occurrenceDate: conflict.date,
    };
    const context = noticeContext(candidate, today);
    if (conflict.foreign || conflict.kind !== "fixed_conflict")
      context.priority = "normal";
    result.set(candidate.triggerKey, { ...candidate, context });
  }
  return result;
}
