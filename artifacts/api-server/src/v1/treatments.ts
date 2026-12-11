import { randomUUID } from "node:crypto";
import type {
  OperationSource,
  Scope,
  TaskTreatment,
  TreatmentCommand,
  TreatmentEvent,
  TreatmentQueue,
} from "@imperador/contracts";
import { civilDay, DomainError, parseId } from "@imperador/domain";
import { iso, readTasks, type Queryable } from "./read-model";
import { effectiveTimeZoneName } from "./timezone";

type Row = Record<string, unknown>;
function fromRow(r: Row): TaskTreatment {
  return {
    ...(r.notes as TaskTreatment),
    id: r.id as string,
    taskId: r.task_id as string,
    scope: r.scope as Scope,
    date: String(r.date),
    status: r.status as TaskTreatment["status"],
    reviewedVersion: Number(r.reviewed_version),
    version: Number(r.version),
    updatedAt: iso(r.updated_at as Date),
  };
}
const select =
  "SELECT *,to_char(treatment_date,'YYYY-MM-DD') AS date FROM task_treatments WHERE owner_id=$1 AND scope=$2";
export async function readTreatmentQueue(
  tx: Queryable,
  owner: string,
  scope: Scope,
  now: Date,
): Promise<TreatmentQueue> {
  const date = civilDay(now, await effectiveTimeZoneName(tx, owner));
  const all = await readTasks(tx, owner, scope);
  const byId = new Map(all.map((t) => [t.id, t]));
  const records = (
    await tx.query<Row>(select + " AND treatment_date=$3::date", [
      owner,
      scope,
      date,
    ])
  ).rows.map(fromRow);
  const items = all
    .filter(
      (t) => !t.archivedAt && !["completed", "cancelled"].includes(t.status),
    )
    .map((task) => {
      const treatment = records.find((r) => r.taskId === task.id) ?? null;
      const blockedBy = task.dependencyIds.filter(
        (id) => byId.get(id)?.status !== "completed",
      );
      const reasons = [
        ...(task.dueDate && task.dueDate < date
          ? ["Prazo vencido"]
          : task.dueDate === date
            ? ["Prazo hoje"]
            : []),
        ...(["high", "urgent"].includes(task.priority)
          ? ["Prioridade " + (task.priority === "urgent" ? "urgente" : "alta")]
          : []),
        ...(blockedBy.length ? ["Dependências pendentes"] : []),
        ...(task.status === "waiting"
          ? ["Aguardando retorno"]
          : task.status === "inbox"
            ? ["Precisa organizar"]
            : []),
        ...(!task.dueDate ? ["Sem prazo"] : []),
      ];
      return {
        task,
        treatment,
        blockedBy,
        reasons,
        changedSinceReview:
          treatment?.status === "treated" &&
          treatment.reviewedVersion !== task.version,
      };
    });
  const priority = { urgent: 4, high: 3, normal: 2, low: 1, none: 0 };
  items.sort((a, b) => {
    const score = (x: typeof a) =>
      (x.task.dueDate && x.task.dueDate < date
        ? 1000
        : x.task.dueDate === date
          ? 500
          : 0) +
      priority[x.task.priority] * 50 +
      (x.blockedBy.length ? 20 : 0) +
      (x.task.status === "in_progress" ? 10 : 0);
    return (
      score(b) - score(a) ||
      (a.task.dueDate ?? "9999").localeCompare(b.task.dueDate ?? "9999") ||
      a.task.id.localeCompare(b.task.id)
    );
  });
  const treated = items.filter(
    (i) => i.treatment?.status === "treated" && !i.changedSinceReview,
  ).length;
  const drafts = items
    .filter((i) => i.treatment?.status === "draft")
    .sort((a, b) =>
      b.treatment!.updatedAt.localeCompare(a.treatment!.updatedAt),
    );
  return {
    scope,
    date,
    items,
    total: items.length,
    treated,
    remaining: items.length - treated,
    skipped: items.filter((i) => i.treatment?.status === "skipped").length,
    coverage: items.length ? Math.round((treated * 100) / items.length) : 0,
    resumeTaskId:
      drafts[0]?.task.id ??
      items.find(
        (i) => i.treatment?.status !== "treated" || i.changedSinceReview,
      )?.task.id ??
      null,
  };
}
export async function readTreatmentHistory(
  tx: Queryable,
  owner: string,
  scope: Scope,
  taskId: unknown,
) {
  const id = parseId(taskId, "Tarefa");
  if (!(await readTasks(tx, owner, scope)).some((t) => t.id === id))
    throw new DomainError("NOT_FOUND", "Tarefa não encontrada neste âmbito.");
  return (
    await tx.query<Row>(
      select + " AND task_id=$3 ORDER BY treatment_date DESC LIMIT 100",
      [owner, scope, id],
    )
  ).rows.map(fromRow);
}
export async function executeTreatment(
  tx: Queryable,
  owner: string,
  c: TreatmentCommand,
  now: string,
  source: OperationSource,
) {
  if (source !== "user" && source !== "dot")
    throw new DomainError(
      "FORBIDDEN_ACTION",
      "Somente o proprietário ou operador autorizado confirma a revisão de uma tarefa.",
    );
  const date = civilDay(new Date(now), await effectiveTimeZoneName(tx, owner));
  if (c.date !== date)
    throw new DomainError(
      "VALIDATION_ERROR",
      "O dia mudou. Atualize a fila antes de continuar.",
    );
  const task = (await readTasks(tx, owner, c.scope)).find(
    (t) => t.id === c.taskId,
  );
  if (
    !task ||
    task.archivedAt ||
    ["completed", "cancelled"].includes(task.status)
  )
    throw new DomainError(
      "INVALID_STATE",
      "A tarefa não está ativa neste âmbito.",
    );
  if (task.version !== c.taskVersion)
    throw new DomainError(
      "VERSION_CONFLICT",
      "A tarefa mudou. Confira o prontuário atual antes de confirmar.",
    );
  const row = (
    await tx.query<Row>(
      select + " AND task_id=$3 AND treatment_date=$4::date FOR UPDATE",
      [owner, c.scope, c.taskId, date],
    )
  ).rows[0];
  const before = row ? fromRow(row) : null;
  if ((before?.version ?? 0) !== c.expectedVersion)
    throw new DomainError(
      "VERSION_CONFLICT",
      "O tratamento mudou em outra sessão. Atualize antes de salvar.",
    );
  if (c.status === "treated" && !c.confirmed)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Confirme que revisou esta tarefa.",
    );
  const id = before?.id ?? randomUUID();
  if (before)
    await tx.query(
      "UPDATE task_treatments SET notes=$4::jsonb,status=$5,reviewed_version=$6,version=version+1,updated_at=$7 WHERE owner_id=$1 AND scope=$2 AND id=$3",
      [
        owner,
        c.scope,
        id,
        JSON.stringify(c.notes),
        c.status,
        c.taskVersion,
        now,
      ],
    );
  else
    await tx.query(
      "INSERT INTO task_treatments(id,owner_id,scope,task_id,treatment_date,status,notes,reviewed_version,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$9)",
      [
        id,
        owner,
        c.scope,
        c.taskId,
        date,
        c.status,
        JSON.stringify(c.notes),
        c.taskVersion,
        now,
      ],
    );
  const after = fromRow(
    (await tx.query<Row>(select + " AND id=$3", [owner, c.scope, id])).rows[0],
  );
  const eventType: TreatmentEvent =
    c.status === "treated"
      ? "treatment.finished"
      : c.status === "skipped"
        ? "treatment.skipped"
        : "treatment.saved";
  return { entityId: id, projectId: task.projectId, eventType, before, after };
}
