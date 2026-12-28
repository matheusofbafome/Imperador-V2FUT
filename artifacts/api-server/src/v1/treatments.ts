import { randomUUID } from "node:crypto";
import type {
  OperationSource,
  Scope,
  TaskTreatment,
  TreatmentCommand,
  TreatmentEvent,
  TreatmentQueue,
} from "@imperador/contracts";
import {
  civilDay,
  DomainError,
  evaluateTreatmentNeed,
  parseId,
  snapshotOf,
  TREATMENT_NEAR_DUE_DAYS,
  TREATMENT_PERIODIC_DAYS,
  type TreatmentLastDecision,
} from "@imperador/domain";
import type { Task, TreatmentSnapshot, TreatmentStudyGroup } from "@imperador/contracts";
import { iso, readTasks, type Queryable } from "./read-model";
import { effectiveTimeZoneName } from "./timezone";

type Row = Record<string, unknown>;
function fromRow(r: Row): TaskTreatment {
  const { snap: _snap, ...notes } = (r.notes ?? {}) as Record<string, unknown>;
  void _snap;
  return {
    ...(notes as unknown as TaskTreatment),
    reviewOn: typeof notes.reviewOn === "string" ? notes.reviewOn : "",
    deferredUntil: typeof notes.deferredUntil === "string" ? notes.deferredUntil : "",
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
interface NeedContext {
  followupNext: Map<string, string>;
  studyGroup: Map<string, { kind: "program" | "subject"; id: string }>;
  issues: Set<string>;
  groupNames: Map<string, string>;
}
/** Reads the real links (study program/subject columns, planned blocks, sessions) and active follow-ups; never title words. */
async function loadNeedContext(tx: Queryable, owner: string, scope: Scope, tasks: Task[]): Promise<NeedContext> {
  const followupNext = new Map<string, string>();
  const ids = tasks.map((t) => t.followupId).filter((x): x is string => !!x);
  if (ids.length)
    for (const r of (
      await tx.query<Row>(
        "SELECT id,to_char(next_check_date,'YYYY-MM-DD') AS next FROM followups WHERE owner_id=$1 AND scope=$2 AND status='active' AND id = ANY($3::uuid[])",
        [owner, scope, ids],
      )
    ).rows)
      followupNext.set(String(r.id), String(r.next));
  const studyGroup = new Map<string, { kind: "program" | "subject"; id: string }>();
  const issues = new Set<string>();
  const groupNames = new Map<string, string>();
  if (scope === "pessoal") {
    for (const r of (
      await tx.query<Row>("SELECT task_id,subject_id FROM study_blocks WHERE owner_id=$1 AND scope=$2 AND status='planned' AND task_id IS NOT NULL", [owner, scope])
    ).rows)
      studyGroup.set(String(r.task_id), { kind: "subject", id: String(r.subject_id) });
    for (const t of tasks) {
      if (t.studyProgramId) studyGroup.set(t.id, { kind: "program", id: t.studyProgramId });
      else if (t.studySubjectId) studyGroup.set(t.id, { kind: "subject", id: t.studySubjectId });
    }
    for (const r of (
      await tx.query<Row>("SELECT DISTINCT task_id FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND status='recovery_required' AND deleted_at IS NULL AND task_id IS NOT NULL", [owner, scope])
    ).rows)
      issues.add(String(r.task_id));
    for (const r of (await tx.query<Row>("SELECT id,title FROM study_programs WHERE owner_id=$1 AND scope=$2", [owner, scope])).rows)
      groupNames.set("program:" + r.id, String(r.title));
    for (const r of (await tx.query<Row>("SELECT id,name FROM study_subjects WHERE owner_id=$1 AND scope=$2", [owner, scope])).rows)
      groupNames.set("subject:" + r.id, String(r.name));
  }
  return { followupNext, studyGroup, issues, groupNames };
}
function inputOf(task: Task, byId: Map<string, Task>, ctx: NeedContext, lastDecision: TreatmentLastDecision | null) {
  return {
    task,
    lastDecision,
    blockedBy: task.dependencyIds.filter((id) => byId.get(id)?.status !== "completed"),
    // Sem acompanhamento vinculado, o retorno planejado da própria espera (mesma data usada ao registrar a espera) é a próxima checagem.
    followupNext:
      (task.followupId && ctx.followupNext.get(task.followupId)) ||
      (task.status === "waiting" ? task.plannedDate : null) ||
      null,
    studyLinked: ctx.studyGroup.has(task.id),
    executionIssue: ctx.issues.has(task.id),
  };
}
export async function readTreatmentQueue(
  tx: Queryable,
  owner: string,
  scope: Scope,
  now: Date,
): Promise<TreatmentQueue> {
  const date = civilDay(now, await effectiveTimeZoneName(tx, owner));
  const all = await readTasks(tx, owner, scope);
  const byId = new Map(all.map((t) => [t.id, t]));
  const open = all.filter((t) => !t.archivedAt && !["completed", "cancelled"].includes(t.status));
  const ctx = await loadNeedContext(tx, owner, scope, open);
  const records = (
    await tx.query<Row>(select + " AND treatment_date=$3::date", [owner, scope, date])
  ).rows.map(fromRow);
  const lastRows = (
    await tx.query<Row>(
      select.replace("SELECT *,", "SELECT DISTINCT ON (task_id) *,") +
        " AND status='treated' ORDER BY task_id,treatment_date DESC",
      [owner, scope],
    )
  ).rows;
  const last = new Map<string, TreatmentLastDecision>(
    lastRows.map((r) => [
      String(r.task_id),
      {
        date: String(r.date),
        reviewedVersion: Number(r.reviewed_version),
        reviewOn: ((r.notes as Row)?.reviewOn as string) || null,
        deferredUntil: ((r.notes as Row)?.deferredUntil as string) || null,
        snapshot: ((r.notes as Row)?.snap as TreatmentSnapshot) ?? null,
      },
    ]),
  );
  const items = open.map((task) => {
    const treatment = records.find((r) => r.taskId === task.id) ?? null;
    const input = inputOf(task, byId, ctx, last.get(task.id) ?? null);
    const ev = evaluateTreatmentNeed(input, date);
    const decidedToday = treatment?.status === "treated" && !ev.changedSinceReview;
    return {
      task,
      treatment,
      blockedBy: input.blockedBy,
      reasons: ev.reasons,
      changedSinceReview: ev.changedSinceReview,
      need: ev.need,
      executionToday:
        !ctx.studyGroup.has(task.id) &&
        task.status !== "waiting" &&
        task.plannedDate === date,
      deferred: ev.need.category === "deferred",
      deferredUntil: last.get(task.id)?.deferredUntil ?? null,
      decidedToday,
      pending: ev.need.decide && !decidedToday,
      lastDecisionDate: last.get(task.id)?.date ?? null,
      study: ctx.studyGroup.get(task.id) ?? null,
    };
  });
  const priority = { urgent: 4, high: 3, normal: 2, low: 1, none: 0 };
  const score = (x: (typeof items)[number]) =>
    (x.pending ? 5000 : 0) +
    (x.executionToday ? 300 : 0) +
    (x.task.dueDate && x.task.dueDate < date ? 1000 : x.task.dueDate === date ? 500 : 0) +
    priority[x.task.priority] * 50 +
    (x.blockedBy.length ? 20 : 0) +
    (x.task.status === "in_progress" ? 10 : 0);
  items.sort(
    (a, b) =>
      score(b) - score(a) ||
      (a.task.dueDate ?? "9999").localeCompare(b.task.dueDate ?? "9999") ||
      a.task.id.localeCompare(b.task.id),
  );
  const treated = items.filter((i) => i.decidedToday).length;
  const pending = items.filter((i) => i.pending).length;
  const groups = new Map<string, TreatmentStudyGroup>();
  for (const i of items) {
    if (!i.study) continue;
    const key = `${i.study.kind}:${i.study.id}`;
    const g =
      groups.get(key) ??
      { key, kind: i.study.kind, id: i.study.id, name: ctx.groupNames.get(key) ?? "Estudos", total: 0, pending: 0, overdue: 0, oldestDueDate: null, taskIds: [] };
    g.total++;
    g.taskIds.push(i.task.id);
    if (i.pending) g.pending++;
    // Aula atrasada: prazo ou dia planejado já passou (ocorrências de estudo costumam ter só o dia planejado).
    const late = [i.task.dueDate, i.task.plannedDate]
      .filter((d): d is string => !!d && d < date)
      .sort()[0];
    if (late && i.task.status !== "in_progress") {
      g.overdue++;
      if (!g.oldestDueDate || late < g.oldestDueDate) g.oldestDueDate = late;
    }
    groups.set(key, g);
  }
  const drafts = items
    .filter((i) => i.treatment?.status === "draft")
    .sort((a, b) => b.treatment!.updatedAt.localeCompare(a.treatment!.updatedAt));
  return {
    scope,
    date,
    items,
    total: items.length,
    totalOpen: items.length,
    treated,
    pending,
    remaining: pending,
    context: items.length - pending - treated,
    executionToday: items.filter((i) => i.executionToday).length,
    deferred: items.filter((i) => i.deferred).length,
    waiting: items.filter((i) => i.need.category === "waiting_return").length,
    scheduled: items.filter((i) => i.need.category === "scheduled_review").length,
    skipped: items.filter((i) => i.pending && i.treatment?.status === "skipped").length,
    coverage: treated + pending ? Math.round((treated * 100) / (treated + pending)) : 100,
    resumeTaskId:
      drafts[0]?.task.id ??
      items.find((i) => i.pending)?.task.id ??
      items.find((i) => i.executionToday)?.task.id ??
      null,
    groups: [...groups.values()].sort((a, b) => b.pending - a.pending || a.name.localeCompare(b.name)),
    nearDueDays: TREATMENT_NEAR_DUE_DAYS,
    periodicDays: TREATMENT_PERIODIC_DAYS,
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
  if (c.notes.reviewOn && c.notes.reviewOn < date)
    throw new DomainError("VALIDATION_ERROR", "A data para rever não pode ser anterior ao dia do tratamento.");
  if (c.status === "treated" && c.notes.deferredUntil && c.notes.deferredUntil <= date)
    throw new DomainError("VALIDATION_ERROR", "A data para adiar precisa ser posterior ao dia do tratamento.");
  const all = await readTasks(tx, owner, c.scope);
  const ctx = await loadNeedContext(tx, owner, c.scope, [task]);
  const snap = snapshotOf(inputOf(task, new Map(all.map((t) => [t.id, t])), ctx, null));
  const stored = JSON.stringify({ ...c.notes, snap });
  const id = before?.id ?? randomUUID();
  if (before)
    await tx.query(
      "UPDATE task_treatments SET notes=$4::jsonb,status=$5,reviewed_version=$6,version=version+1,updated_at=$7 WHERE owner_id=$1 AND scope=$2 AND id=$3",
      [
        owner,
        c.scope,
        id,
        stored,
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
        stored,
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
