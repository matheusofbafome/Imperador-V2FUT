import { randomUUID } from "node:crypto";
import type {
  DayPlanBatchItem,
  FinanceObligation,
  FocusExecution,
  FocusReport,
  Goal,
  GoalCommand,
  GoalDefinition,
  GoalEvidence,
  GoalEvent,
  GoalProgress,
  OperationSource,
  ReviewMeasure,
  Scope,
  StudySession,
  WeeklyReview,
} from "@imperador/contracts";
import {
  addCivilDays,
  capacityForDay,
  civilDay,
  dayOccupations,
  DomainError,
  parseCivilDate,
  parseGoalDefinition,
  record,
  reviewMeasure,
  splitByCivilDay,
  studyGoalEvidence,
} from "@imperador/domain";
import { iso, readState, type Queryable } from "./read-model";
import { effectiveTimeZoneName } from "./timezone";
import { studyEntity, type StudyRow } from "./studies-storage";
import { readFocus } from "./focus";
import { listFinanceObligations } from "./finance";
import { planningInputs } from "./day-plan";

type Row = Record<string, unknown>;
const inRange = (date: string, from: string, to: string) =>
  date >= from && date <= to;
const unavailable = (
  unit: ReviewMeasure["unit"],
  reason: string,
  evidence: GoalEvidence[] = [],
): ReviewMeasure => ({
  status: "unavailable",
  value: null,
  unit,
  reason,
  evidence,
});
function goalOf(row: Row): Goal {
  return {
    ...parseGoalDefinition(row.definition),
    id: row.id as string,
    scope: row.scope as Scope,
    version: row.version as number,
    archivedAt: row.archived_at ? iso(row.archived_at as Date) : null,
    createdAt: iso(row.created_at as Date),
    updatedAt: iso(row.updated_at as Date),
  };
}
async function loadGoal(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
) {
  const row = (
    await tx.query<Row>(
      "SELECT * FROM goals WHERE owner_id=$1 AND scope=$2 AND id=$3",
      [owner, scope, id],
    )
  ).rows[0];
  if (!row)
    throw new DomainError("NOT_FOUND", "Meta não encontrada neste âmbito.");
  return goalOf(row);
}
export async function executeGoal(
  tx: Queryable,
  owner: string,
  command: GoalCommand,
  now: string,
  source: OperationSource,
) {
  if (source !== "user" && source !== "dot")
    throw new DomainError(
      "FORBIDDEN_ACTION",
      "Somente o proprietário ou operador autorizado altera metas.",
    );
  const before = command.id
    ? await loadGoal(tx, owner, command.scope, command.id)
    : null;
  if ((before?.version ?? 0) !== command.expectedVersion)
    throw new DomainError(
      "VERSION_CONFLICT",
      "A meta mudou. Reabra para conferir.",
    );
  const id = command.id ?? randomUUID();
  let eventType: GoalEvent = "goal.saved";
  if (command.type === "goal.save") {
    const d = parseGoalDefinition(command.definition);
    if (
      command.scope !== "pessoal" &&
      (d.subjectId || d.metric.startsWith("study_"))
    )
      throw new DomainError(
        "VALIDATION_ERROR",
        "Estudos pertencem ao âmbito pessoal.",
      );
    if (before?.archivedAt)
      throw new DomainError(
        "INVALID_STATE",
        "Restaure a meta antes de editar.",
      );
    if (
      d.projectId &&
      !(
        await tx.query(
          "SELECT id FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL AND archived_at IS NULL",
          [owner, command.scope, d.projectId],
        )
      ).rows.length
    )
      throw new DomainError(
        "NOT_FOUND",
        "Projeto não encontrado neste âmbito.",
      );
    if (
      d.subjectId &&
      !(
        await tx.query(
          "SELECT id FROM study_subjects WHERE owner_id=$1 AND scope='pessoal' AND id=$2 AND deleted_at IS NULL AND archived_at IS NULL",
          [owner, d.subjectId],
        )
      ).rows.length
    )
      throw new DomainError("NOT_FOUND", "Matéria não encontrada.");
    if (
      !before &&
      Number(
        (
          await tx.query<{ count: string }>(
            "SELECT count(*) AS count FROM goals WHERE owner_id=$1 AND scope=$2",
            [owner, command.scope],
          )
        ).rows[0]!.count,
      ) >= 100
    )
      throw new DomainError(
        "VALIDATION_ERROR",
        "Use no máximo 100 metas por âmbito.",
      );
    if (before)
      await tx.query(
        "UPDATE goals SET definition=$4::jsonb,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3",
        [owner, command.scope, id, JSON.stringify(d), now],
      );
    else
      await tx.query(
        "INSERT INTO goals(id,owner_id,scope,definition,created_at,updated_at) VALUES($1,$2,$3,$4::jsonb,$5,$5)",
        [id, owner, command.scope, JSON.stringify(d), now],
      );
  } else {
    await tx.query(
      "UPDATE goals SET archived_at=$4,version=version+1,updated_at=$5 WHERE owner_id=$1 AND scope=$2 AND id=$3",
      [owner, command.scope, id, command.archived ? now : null, now],
    );
    eventType = command.archived ? "goal.archived" : "goal.restored";
  }
  const after = await loadGoal(tx, owner, command.scope, id);
  return { entityId: id, projectId: after.projectId, eventType, before, after };
}

/** Load source facts once per range. There is no progress counter or duplicate task table. */
async function facts(
  tx: Queryable,
  owner: string,
  scope: Scope,
  from: string,
  to: string,
  now: Date,
) {
  const state = await readState(tx, owner, scope, now),
    timeZone = await effectiveTimeZoneName(tx, owner);
  const tasks = new Map(state.tasks.map((t) => [t.id, t]));
  const sessions =
    scope === "pessoal"
      ? (
          await tx.query<StudyRow>(
            "SELECT * FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND status='completed' AND date BETWEEN $3::date AND $4::date",
            [owner, scope, from, to],
          )
        ).rows
          .map((r) => studyEntity<StudySession>(r))
          .map((s) => ({
            ...s,
            projectId:
              s.projectId ??
              (s.taskId ? tasks.get(s.taskId)?.projectId : null) ??
              null,
          }))
      : [];
  // An achieved milestone's edit date is not its achievement date. Read the actual transition audit.
  const transitions = (
    await tx.query<{ id: string; occurred_at: Date }>(
      `SELECT DISTINCT ON(e.entity_id) e.entity_id AS id,e.occurred_at
    FROM domain_events e JOIN mutation_audit a ON a.owner_id=e.owner_id AND a.operation_id=e.operation_id
    WHERE e.owner_id=$1 AND e.scope=$2 AND e.event_type IN ('milestone.created','milestone.updated')
      AND a.after_state->>'status'='achieved' AND COALESCE(a.before_state->>'status','pending')<>'achieved'
    ORDER BY e.entity_id,e.revision DESC`,
      [owner, scope],
    )
  ).rows;
  const milestoneDates = new Map(
    transitions.map((r) => [r.id, civilDay(new Date(r.occurred_at), timeZone)]),
  );
  const executions = new Map<string, FocusExecution>();
  // The existing focus report owns signal-gap exclusion and civil-day boundaries (62-day read limit).
  for (let start = from; start <= to; start = addCivilDays(start, 62)) {
    const end = addCivilDays(start, 61) < to ? addCivilDays(start, 61) : to;
    const report = (await readFocus(
      tx,
      owner,
      scope,
      { view: "report", from: start, to: end },
      now,
    )) as FocusReport;
    report.executions.forEach((e) => executions.set(e.id, e));
  }
  return {
    state,
    tasks,
    sessions,
    milestoneDates,
    executions: [...executions.values()],
    timeZone,
  };
}
type Facts = Awaited<ReturnType<typeof facts>>;
function progress(
  data: Facts,
  d: Pick<GoalDefinition, "metric" | "projectId" | "subjectId" | "from" | "to">,
  scope: Scope,
): ReviewMeasure {
  if (
    (d.projectId && !data.state.projects.some((p) => p.id === d.projectId)) ||
    (d.subjectId && !data.state.subjects.some((s) => s.id === d.subjectId))
  )
    return unavailable(
      d.metric.endsWith("minutes") ? "minutes" : "count",
      "O vínculo original não está disponível. Restaure a fonte ou revise a meta; ausência não foi contada como zero.",
    );
  if (d.metric.startsWith("study_")) {
    if (scope !== "pessoal")
      return unavailable("minutes", "Estudos não se aplicam a este âmbito.");
    const confirmed = d.metric === "study_confirmed_minutes";
    return reviewMeasure(
      studyGoalEvidence(data.sessions, d, confirmed),
      "minutes",
      confirmed
        ? "Somente tempo informado ou confirmado, incluindo a última retificação; exclui tempo apenas cronometrado. Data da sessão registrada."
        : "Tempo efetivo das sessões concluídas na data registrada, com a última retificação. Sessões em andamento e descartadas não entram.",
    );
  }
  if (d.metric === "tasks") {
    const completions = new Map<string, GoalEvidence>();
    for (const a of data.state.activities) {
      const task = data.tasks.get(a.taskId),
        date = civilDay(new Date(a.createdAt), data.timeZone);
      if (
        a.kind === "complete" &&
        task?.status === "completed" &&
        (!d.projectId || task.projectId === d.projectId) &&
        inRange(date, d.from, d.to)
      )
        completions.set(task.id, {
          kind: "task",
          id: task.id,
          label: task.title,
          date,
          value: 1,
          href: `/tarefas?id=${task.id}`,
        });
    }
    return reviewMeasure(
      [...completions.values()],
      "count",
      "Conclusões registradas no período, ainda vigentes; uma por tarefa. Reabertas e registros removidos ficam fora.",
    );
  }
  if (d.metric === "milestones") {
    const evidence: GoalEvidence[] = [],
      unknown: string[] = [];
    for (const m of data.state.milestones.filter(
      (m) =>
        m.status === "achieved" &&
        (!d.projectId || m.projectId === d.projectId),
    )) {
      const date = data.milestoneDates.get(m.id);
      if (!date) {
        unknown.push(m.id);
        continue;
      }
      if (inRange(date, d.from, d.to))
        evidence.push({
          kind: "milestone",
          id: m.id,
          label: m.title,
          date,
          value: 1,
          href: `/projetos?id=${m.projectId}`,
        });
    }
    return unknown.length
      ? unavailable(
          "count",
          `${unknown.length} marco(s) alcançado(s) sem data de transição comprovada; não foram atribuídos a este período.`,
          evidence,
        )
      : reviewMeasure(
          evidence,
          "count",
          "Marcos atualmente alcançados, pela última transição registrada. Editar o texto não desloca a realização.",
        );
  }
  const evidence: GoalEvidence[] = [];
  for (const execution of data.executions) {
    if (
      d.projectId &&
      (!execution.taskId ||
        data.tasks.get(execution.taskId)?.projectId !== d.projectId)
    )
      continue;
    let seconds = 0;
    for (const segment of execution.segments) {
      if (segment.kind !== "focus" || segment.seconds <= 0 || !segment.endedAt)
        continue;
      const parts = execution.manual
        ? [{ date: execution.date, seconds: segment.seconds }]
        : splitByCivilDay(segment.startedAt, segment.endedAt, data.timeZone);
      for (const part of parts)
        if (inRange(part.date, d.from, d.to)) seconds += part.seconds;
    }
    if (seconds > 0)
      evidence.push({
        kind: "focus",
        id: execution.id,
        label: execution.label || "Foco registrado",
        date: execution.date,
        value: seconds / 60,
        href: "/foco",
      });
  }
  return reviewMeasure(
    evidence,
    "minutes",
    "Segmentos de foco de execuções encerradas, divididos pelo fuso local. Pausas, lazer, lacunas sem confirmação e Estudos ficam fora.",
  );
}
export async function readGoals(
  tx: Queryable,
  owner: string,
  scope: Scope,
  now: Date,
): Promise<{ items: GoalProgress[] }> {
  const goals = (
    await tx.query<Row>(
      "SELECT * FROM goals WHERE owner_id=$1 AND scope=$2 ORDER BY created_at,id",
      [owner, scope],
    )
  ).rows.map(goalOf);
  const cache = new Map<string, Facts>(),
    items: GoalProgress[] = [];
  for (const goal of goals) {
    if (goal.archivedAt) {
      items.push({
        goal,
        progress: unavailable(
          goal.metric.endsWith("minutes") ? "minutes" : "count",
          "Meta arquivada; restaure para atualizar o progresso.",
        ),
      });
      continue;
    }
    const key = `${goal.from}:${goal.to}`;
    let data = cache.get(key);
    if (!data) {
      data = await facts(tx, owner, scope, goal.from, goal.to, now);
      cache.set(key, data);
    }
    items.push({ goal, progress: progress(data, goal, scope) });
  }
  return { items };
}
/** Project workspace reuses the same evidence semantics as the weekly review. */
export async function readProjectMeasures(
  tx: Queryable,
  owner: string,
  scope: Scope,
  projectId: string,
  now: Date,
) {
  const to = civilDay(now, await effectiveTimeZoneName(tx, owner)),
    from = addCivilDays(to, -6);
  const data = await facts(tx, owner, scope, from, to, now),
    base = { from, to, projectId, subjectId: null };
  return {
    period: { from, to },
    focus: progress(data, { ...base, metric: "focus_minutes" }, scope),
    study: progress(data, { ...base, metric: "study_minutes" }, scope),
    studyConfirmed: progress(
      data,
      { ...base, metric: "study_confirmed_minutes" },
      scope,
    ),
  };
}
export async function readWeeklyReview(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: unknown,
  now: Date,
): Promise<WeeklyReview> {
  const q = record(input, [], ["from"]),
    timeZone = await effectiveTimeZoneName(tx, owner),
    today = civilDay(now, timeZone);
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const from =
    q.from === undefined
      ? addCivilDays(today, -((weekday + 6) % 7))
      : parseCivilDate(q.from, "Início");
  if (!from)
    throw new DomainError("VALIDATION_ERROR", "Informe o início da semana.");
  const to = addCivilDays(from, 6),
    data = await facts(tx, owner, scope, from, to, now);
  const base = { from, to, projectId: null, subjectId: null };
  const measure = (metric: GoalDefinition["metric"]) =>
    progress(data, { ...base, metric }, scope);
  const pending = data.state.tasks.filter(
    (t) => !t.archivedAt && !["completed", "cancelled"].includes(t.status),
  );
  const planning = await planningInputs(tx, owner, scope, now, { from, to });
  const capacity = [];
  for (let day = from; day <= to; day = addCivilDays(day, 1))
    capacity.push(
      capacityForDay({
        day,
        scope,
        policy: planning.policy,
        occupations: dayOccupations({ ...planning, day, scope }),
      }),
    );
  const batches = (
    await tx.query<{ id: string; items: DayPlanBatchItem[]; created_at: Date }>(
      "SELECT id,items,created_at FROM day_plan_batches WHERE owner_id=$1 AND scope=$2 AND status='applied'",
      [owner, scope],
    )
  ).rows;
  const postponed: GoalEvidence[] = [];
  for (const batch of batches) {
    const date = civilDay(new Date(batch.created_at), timeZone);
    if (!inRange(date, from, to)) continue;
    for (const item of batch.items)
      if (
        item.before.plannedDate &&
        item.after.plannedDate &&
        item.after.plannedDate > item.before.plannedDate
      )
        postponed.push({
          kind: "replan",
          id: `${batch.id}:${item.taskId}`,
          label: data.tasks.get(item.taskId)?.title ?? "Tarefa replanejada",
          date,
          value: 1,
          href: `/tarefas?id=${item.taskId}`,
        });
  }
  const obligations = (
    await listFinanceObligations(tx, owner, scope, today)
  ).filter((o) => !o.cancelledAt && inRange(o.dueDate, from, to));
  const activeFocus = Number(
    (
      await tx.query<{ count: string }>(
        "SELECT count(*) AS count FROM focus_executions WHERE owner_id=$1 AND scope=$2 AND status='active'",
        [owner, scope],
      )
    ).rows[0]!.count,
  );
  const unfinishedStudy =
    scope === "pessoal"
      ? Number(
          (
            await tx.query<{ count: string }>(
              "SELECT count(*) AS count FROM study_sessions WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND status IN ('active','paused','recovery_required')",
              [owner, scope],
            )
          ).rows[0]!.count,
        )
      : 0;
  const nextFrom = addCivilDays(to, 1);
  return {
    scope,
    from,
    to,
    today,
    timeZone,
    completed: measure("tasks"),
    focus: measure("focus_minutes"),
    study: measure("study_minutes"),
    studyConfirmed: measure("study_confirmed_minutes"),
    milestones: measure("milestones"),
    planned: reviewMeasure(
      data.state.tasks
        .filter(
          (t) =>
            !t.archivedAt &&
            t.status !== "cancelled" &&
            t.plannedDate &&
            inRange(t.plannedDate, from, to),
        )
        .map((t) => ({
          kind: "task",
          id: t.id,
          label: t.title,
          date: t.plannedDate!,
          value: 1,
          href: `/tarefas?id=${t.id}`,
        })),
      "count",
      "Planejamento atualmente registrado para o período; não é uma fotografia histórica da semana original.",
    ),
    postponed: reviewMeasure(
      postponed,
      "count",
      "Movimentos para data posterior nos lotes de planejamento aplicados neste período. Não inclui edições diretas ou lotes desfeitos.",
    ),
    pending: pending.map((t) => ({
      id: t.id,
      title: t.title,
      waiting: t.status === "waiting",
      blocked: t.dependencyIds.some(
        (id) => data.tasks.get(id)?.status !== "completed",
      ),
      overdue: !!t.dueDate && t.dueDate < today,
    })),
    projects: data.state.projects
      .filter((p) => !p.archivedAt)
      .map((p) => ({
        id: p.id,
        name: p.name,
        lifecycle: p.lifecycle,
        pending: pending.filter((t) => t.projectId === p.id).length,
        completed: data.state.tasks.filter(
          (t) => t.projectId === p.id && t.status === "completed",
        ).length,
      })),
    capacity,
    policyConfigured: planning.policy !== null,
    obligations,
    excluded: { activeFocus, unfinishedStudy },
    notes: [
      "Zero significa nenhum registro elegível; não significa que não houve atividade fora do sistema.",
      "Capacidade e pendências representam a agenda e a política atuais, sem reconstruir reservas históricas. Descanso não reduz pontuação: não há pontuação.",
      "Foco e Estudos ficam separados. Tarefas ligadas a sessões não acrescentam tempo novamente; confirmado é parte do estudo efetivo, nunca uma soma adicional.",
      "Obrigações mostram vencimentos do período com o saldo pendente atual, separado por moeda. Valores financeiros não representam capacidade de tempo.",
    ],
    nextPeriod: { from: nextFrom, to: addCivilDays(nextFrom, 6) },
  };
}
