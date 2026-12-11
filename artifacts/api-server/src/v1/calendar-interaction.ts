import { createHash, randomUUID } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import type {
  CalendarConflict,
  CalendarEvent,
  CalendarInteractionChange,
  CalendarInteractionPreview,
  CalendarInteractionResult,
  Command,
  CommandResult,
  Scope,
  Task,
} from "@imperador/contracts";
import {
  addCivilDays,
  canonicalJson,
  capacityForDay,
  civilMinutesInTimeZone,
  dayOccupations,
  DomainError,
  parseId,
  record,
} from "@imperador/domain";
import { parseCalendarInteraction } from "@imperador/domain/src/calendar-interaction";
import { assertActor, type TrustedActor } from "./executor";
import { grantAuthorized, loadAgentGrantsTx } from "./agent-authz";
import type { Store } from "./store";
import { iso, readTasks } from "./read-model";
import { planningInputs, readCalendar } from "./day-plan";
import { readCalendarEventById } from "./calendar-events";
import { editorReceipt } from "./entity-editor";
import { derivedOperationId } from "./task-subcommand";
import type { Context, RouteResponse } from "./semantic-api";

type Run = (request: unknown) => Promise<CommandResult>;
const calendarTask = (task: Task): Task => ({
  ...task,
  createdAt: iso(task.createdAt),
  updatedAt: iso(task.updatedAt),
  archivedAt: task.archivedAt ? iso(task.archivedAt) : null,
});
async function authorize(
  tx: Transaction,
  owner: string,
  scope: Scope,
  actor: TrustedActor,
  change: CalendarInteractionChange,
  now: Date,
) {
  await assertActor(tx, owner, actor);
  if (actor.source !== "dot") return;
  const grants = actor.credentialId
    ? await loadAgentGrantsTx(tx, owner, actor.credentialId)
    : null;
  if (
    !grants ||
    grants.revokedAt ||
    (grants.expiresAt && new Date(grants.expiresAt) <= now) ||
    !grantAuthorized(grants.grants, grants.scopes, scope, "calendar", "read") ||
    !grantAuthorized(
      grants.grants,
      grants.scopes,
      scope,
      change.kind === "task" ? "tasks" : "calendar",
      "read",
    )
  )
    throw new DomainError(
      "FORBIDDEN_ACTION",
      "A prévia exige leitura do calendário e da entidade neste âmbito.",
    );
}
async function prepare(
  tx: Transaction,
  owner: string,
  scope: Scope,
  change: CalendarInteractionChange,
  actor: TrustedActor,
  now: Date,
) {
  await authorize(tx, owner, scope, actor, change, now);
  const revisions = (
    await tx.query<{ scope: Scope; revision: number }>(
      "SELECT scope,revision FROM workspace_revisions WHERE owner_id=$1 ORDER BY scope FOR UPDATE",
      [owner],
    )
  ).rows;
  let before: Task | CalendarEvent | null = null,
    from: string,
    to: string;
  const warnings: string[] = [];
  if (change.kind === "task") {
    before =
      (await readTasks(tx, owner, scope))
        .map(calendarTask)
        .find((t) => t.id === change.taskId) ?? null;
    if (!before)
      throw new DomainError("NOT_FOUND", "Tarefa não encontrada neste âmbito.");
    if (before.version !== change.expectedVersion)
      throw new DomainError(
        "VERSION_CONFLICT",
        "A tarefa mudou. Reabra o calendário.",
      );
    if (before.archivedAt || ["completed", "cancelled"].includes(before.status))
      throw new DomainError(
        "INVALID_STATE",
        "Uma tarefa encerrada ou arquivada não pode ser reagendada.",
      );
    if (
      before.studyProgramId ||
      (
        await tx.query(
          "SELECT id FROM study_blocks WHERE owner_id=$1 AND scope=$2 AND task_id=$3 AND deleted_at IS NULL AND archived_at IS NULL",
          [owner, scope, before.id],
        )
      ).rows.length
    )
      throw new DomainError(
        "DEPENDENCY_CONFLICT",
        "Reagende a tarefa vinculada pelo cronograma de Estudos.",
      );
    if (!before.planningFlexible)
      throw new DomainError(
        "INVALID_STATE",
        "O planejamento desta tarefa é fixo. Revise a flexibilidade no cadastro antes de mover.",
      );
    if (before.status === "waiting")
      warnings.push(
        "A tarefa continua aguardando; mover o plano não libera sua execução.",
      );
    if (before.dependencyIds.length)
      warnings.push(
        "As dependências continuam registradas; o movimento não as conclui.",
      );
    from = to = change.date;
  } else {
    const command = change.command;
    if (command.type === "calendarEvent.update") {
      before = await readCalendarEventById(tx, owner, scope, command.eventId);
      if (before.version !== command.expectedVersion)
        throw new DomainError(
          "VERSION_CONFLICT",
          "O compromisso mudou. Reabra o calendário.",
        );
      if (before.nature === "fixed" && !change.allowFixedChange)
        throw new DomainError(
          "VALIDATION_ERROR",
          "Confirme explicitamente a alteração do compromisso fixo.",
        );
      if (
        (before.recurrence !== "none" || command.recurrence !== "none") &&
        !change.allowSeriesChange
      )
        throw new DomainError(
          "VALIDATION_ERROR",
          "Esta alteração afeta a série inteira. Confirme a mudança de série antes da prévia.",
        );
      if (before.nature === "fixed")
        warnings.push("Você autorizou alterar um compromisso fixo.");
    }
    if (
      command.recurrence !== "none" ||
      (before && "recurrence" in before && before.recurrence !== "none")
    )
      warnings.push(
        "A confirmação altera a série inteira. A prévia de conflitos cobre apenas o período indicado abaixo.",
      );
    from = command.startDate;
    to = command.endDate;
    if (command.recurrence !== "none")
      to = addCivilDays(from, 6) > to ? addCivilDays(from, 6) : to;
    if (to > addCivilDays(from, 61))
      throw new DomainError(
        "VALIDATION_ERROR",
        "A prévia visual cobre até 62 dias; reduza o intervalo do compromisso.",
      );
  }
  const input = await planningInputs(tx, owner, scope, now, { from, to });
  if (
    change.kind === "task" &&
    (change.date < input.today ||
      (change.date === input.today &&
        change.time !== null &&
        Number(change.time.slice(0, 2)) * 60 + Number(change.time.slice(3, 5)) <
          civilMinutesInTimeZone(now, input.timeZone)))
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "Escolha um horário de planejamento que ainda não passou.",
    );
  const fingerprint = createHash("sha256")
    .update(
      canonicalJson({
        owner,
        scope,
        actor: {
          source: actor.source,
          id: actor.actorId,
          credentialId: actor.credentialId ?? null,
        },
        change,
        revisions,
        policy: input.stored,
        timeZone: input.timeZone,
        today: input.today,
      }),
    )
    .digest("hex");
  return { before, from, to, warnings, fingerprint };
}
async function persist(
  run: Run,
  tx: Transaction,
  owner: string,
  scope: Scope,
  change: CalendarInteractionChange,
  before: Task | CalendarEvent | null,
  operationId: string,
): Promise<CalendarInteractionResult> {
  const receipts: CommandResult[] = [];
  const apply = async (command: Command) => {
    const result = await run({
      operationId: derivedOperationId(operationId, receipts.length),
      command,
    });
    receipts.push(result);
    return result;
  };
  if (change.kind === "event") {
    const created = await apply(change.command);
    return {
      operationId,
      receipts,
      item: await readCalendarEventById(
        tx,
        owner,
        scope,
        created.receipt.entityId,
      ),
    };
  }
  const task = before as Task;
  let version = task.version;
  const details = (
    date: string | null,
    time: string | null,
    flexible: boolean,
    exception: string,
  ): Command => ({
    type: "task.details",
    scope,
    taskId: task.id,
    expectedVersion: version++,
    dueKind: task.dueKind,
    dueSource: task.dueSource,
    dueTime: task.dueTime,
    plannedDate: date,
    plannedTime: time,
    planningFlexible: flexible,
    restDayException: exception,
    notes: task.notes ?? "",
  });
  if (task.estimateMinutes !== change.minutes) {
    // A changed duration can conflict with the OLD slot even when the new slot is valid. Remove only
    // that reservation inside this transaction, then use the existing validated plan/details commands.
    if (task.plannedDate) await apply(details(null, null, false, ""));
    await apply({
      type: "task.configure",
      scope,
      taskId: task.id,
      expectedVersion: version++,
      priority: task.priority,
      dueDate: task.dueDate,
      estimateMinutes: change.minutes,
      parentTaskId: task.parentTaskId,
      dependencyIds: task.dependencyIds,
    });
  }
  await apply(details(change.date, change.time, true, task.restDayException));
  return {
    operationId,
    receipts,
    item: calendarTask(
      (await readTasks(tx, owner, scope)).find((t) => t.id === task.id)!,
    ),
  };
}
async function simulate(
  run: Run,
  tx: Transaction,
  owner: string,
  scope: Scope,
  change: CalendarInteractionChange,
  prepared: Awaited<ReturnType<typeof prepare>>,
  now: Date,
): Promise<CalendarInteractionPreview> {
  const { before, from, to, fingerprint } = prepared,
    warnings = [...prepared.warnings];
  const preview: CalendarInteractionPreview = {
    scope,
    change,
    fingerprint,
    from,
    to,
    changes: [{ kind: change.kind, before, after: null }],
    conflicts: [],
    capacity: [],
    warnings,
    blockers: [],
    canApply: false,
  };
  await tx.query("SAVEPOINT calendar_interaction");
  try {
    // Conflicts that already exist before the change, so the preview can separate them from the ones this operation causes.
    const baseline = await readCalendar(tx, owner, scope, from, to, now);
    const conflictKey = (c: CalendarConflict) => [c.kind, c.date, c.a, c.b, c.start, c.end, c.foreign ? 1 : 0].join("|");
    const existing = new Set(baseline.conflicts.map(conflictKey));
    const result = await persist(
      run,
      tx,
      owner,
      scope,
      change,
      before,
      randomUUID(),
    );
    preview.changes[0]!.after = result.item;
    const calendar = await readCalendar(tx, owner, scope, from, to, now);
    preview.conflicts = calendar.conflicts.map((c) => ({ ...c, preexisting: existing.has(conflictKey(c)) }));
    if (preview.conflicts.some((c) => !c.preexisting))
      warnings.push(
        "Esta operação provoca sobreposições no período. Confira os horários antes de confirmar.",
      );
    const input = await planningInputs(tx, owner, scope, now, { from, to });
    for (let day = from; day <= to; day = addCivilDays(day, 1))
      preview.capacity.push(
        capacityForDay({
          day,
          scope,
          policy: input.policy,
          occupations: dayOccupations({ ...input, scope, day }),
        }),
      );
    if (
      preview.capacity.some(
        (d) =>
          d.state === "unconfigured" ||
          !d.estimateCertain ||
          d.breakMinutes === null,
      )
    )
      warnings.push(
        "A capacidade está indisponível ou incompleta. A confirmação move apenas o planejamento escolhido.",
      );
    if (preview.capacity.some((d) => d.overloadMinutes > 0))
      warnings.push("O período tem sobrecarga estimada.");
    preview.canApply = true;
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    // Operational authorization failures are not a preview and must retain their HTTP status.
    if (["UNAUTHORIZED", "FORBIDDEN_ACTION"].includes(error.code)) throw error;
    preview.blockers = [{ code: error.code, message: error.message }];
  } finally {
    await tx.query("ROLLBACK TO SAVEPOINT calendar_interaction");
    await tx.query("RELEASE SAVEPOINT calendar_interaction");
  }
  return preview;
}
export async function previewCalendarInteraction(
  store: Store,
  actor: TrustedActor,
  scope: Scope,
  value: unknown,
) {
  const change = parseCalendarInteraction(value, scope);
  return store.executeAtomic(store.owner.id, actor, async (run, tx, now) =>
    simulate(
      run,
      tx,
      store.owner.id,
      scope,
      change,
      await prepare(tx, store.owner.id, scope, change, actor, now),
      now,
    ),
  );
}
export async function applyCalendarInteraction(
  store: Store,
  actor: TrustedActor,
  scope: Scope,
  value: unknown,
) {
  const raw = record(value, [
    "operationId",
    "change",
    "fingerprint",
    "confirmed",
  ]);
  if (raw.confirmed !== true)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Confirme a prévia antes de aplicar.",
    );
  const operationId = parseId(raw.operationId, "Operação"),
    change = parseCalendarInteraction(raw.change, scope);
  if (
    typeof raw.fingerprint !== "string" ||
    !/^[a-f0-9]{64}$/.test(raw.fingerprint)
  )
    throw new DomainError("VALIDATION_ERROR", "Prévia inválida.");
  return store.executeAtomic(store.owner.id, actor, async (run, tx, now) => {
    await authorize(tx, store.owner.id, scope, actor, change, now);
    return editorReceipt(
      tx,
      store.owner.id,
      operationId,
      scope,
      {
        type: "calendar.interaction",
        change,
        fingerprint: raw.fingerprint,
        confirmed: true,
      },
      actor,
      change.kind === "task"
        ? ["task.details", "task.configure"]
        : [change.command.type],
      async () => {
        const prepared = await prepare(
          tx,
          store.owner.id,
          scope,
          change,
          actor,
          now,
        );
        if (prepared.fingerprint !== raw.fingerprint)
          throw new DomainError(
            "VERSION_CONFLICT",
            "A agenda, a política ou os dados de um dos âmbitos mudaram. Calcule uma nova prévia.",
          );
        const preview = await simulate(
          run,
          tx,
          store.owner.id,
          scope,
          change,
          prepared,
          now,
        );
        if (!preview.canApply)
          throw new DomainError(
            "VALIDATION_ERROR",
            preview.blockers.map((b) => b.message).join(" "),
          );
        return persist(
          run,
          tx,
          store.owner.id,
          scope,
          change,
          prepared.before,
          operationId,
        );
      },
    );
  });
}
export async function calendarInteractionRoute(
  context: Context,
  scope: Scope,
): Promise<RouteResponse | null> {
  const { url, request, store, actor, readJson } = context;
  if (
    ![
      "/api/v1/calendar/interaction-preview",
      "/api/v1/calendar/interaction-apply",
    ].includes(url.pathname)
  )
    return null;
  if (request.method !== "POST")
    throw new DomainError(
      "VALIDATION_ERROR",
      "Use POST para revisar ou confirmar.",
    );
  for (const key of url.searchParams.keys())
    if (key !== "scope" || url.searchParams.getAll(key).length !== 1)
      throw new DomainError("VALIDATION_ERROR", "Parâmetro inválido.");
  const raw = await readJson();
  return {
    status: 200,
    body: url.pathname.endsWith("interaction-preview")
      ? await previewCalendarInteraction(
          store,
          actor,
          scope,
          record(raw, ["change"]).change,
        )
      : await applyCalendarInteraction(store, actor, scope, raw),
  };
}
