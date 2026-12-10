import {
  canonicalJson,
  DomainError,
  parseId,
  record,
  integer,
} from "@imperador/domain";
import { createHash } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import type { Command, Scope } from "@imperador/contracts";
import type { Context, RouteResponse } from "./semantic-api";
import { readState } from "./read-model";
import { derivedOperationId } from "./task-subcommand";
import { assertActor, type TrustedActor } from "./executor";
import { assertDotCommand } from "./agent-authz";

export async function editorReceipt<T>(
  tx: Transaction,
  owner: string,
  operationId: string,
  scope: Scope,
  payload: unknown,
  actor: TrustedActor,
  commandTypes: Command["type"][],
  apply: () => Promise<T>,
): Promise<T> {
  await assertActor(tx, owner, actor);
  // Replays still require the current granular permission for every composed action.
  for (const type of commandTypes)
    await assertDotCommand(
      tx,
      owner,
      actor,
      { type, scope } as Command,
      new Date(),
    );
  const hash = createHash("sha256")
    .update(canonicalJson({ scope, payload }))
    .digest("hex");
  const prior = (
    await tx.query<{ request_hash: string; result: T }>(
      "SELECT request_hash,result FROM entity_editor_receipts WHERE owner_id=$1 AND operation_id=$2",
      [owner, operationId],
    )
  ).rows[0];
  if (prior) {
    if (prior.request_hash !== hash)
      throw new DomainError(
        "IDEMPOTENCY_CONFLICT",
        "Esta operação já identifica outro formulário.",
      );
    return prior.result;
  }
  if (
    (
      await tx.query(
        "SELECT 1 FROM command_receipts WHERE owner_id=$1 AND operation_id=$2 UNION ALL SELECT 1 FROM onboarding_action_receipts WHERE owner_id=$1 AND operation_id=$2",
        [owner, operationId],
      )
    ).rows.length
  )
    throw new DomainError(
      "IDEMPOTENCY_CONFLICT",
      "Esta operação já foi usada em outro registro.",
    );
  const result = await apply();
  await tx.query(
    "INSERT INTO entity_editor_receipts(owner_id,operation_id,scope,request_hash,result) VALUES($1,$2,$3,$4,$5)",
    [owner, operationId, scope, hash, JSON.stringify(result)],
  );
  return result;
}

async function createTask(
  context: Context,
  scope: Scope,
): Promise<RouteResponse> {
  if (context.request.method !== "POST")
    throw new DomainError("VALIDATION_ERROR", "Use POST para criar a tarefa.");
  const raw = record(await context.readJson(), ["draft", "operationId"]);
  const operationId = parseId(raw.operationId, "Operação");
  const d = record(raw.draft, [
    "title",
    "projectId",
    "stageId",
    "priority",
    "inbox",
    "dueDate",
    "dueTime",
    "dueKind",
    "dueSource",
    "plannedDate",
    "plannedTime",
    "planningFlexible",
    "estimateMinutes",
    "parentTaskId",
    "dependencyIds",
    "checklist",
    "notes",
  ]);
  if (!Array.isArray(d.checklist) || d.checklist.length > 200)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Informe até 200 itens de checklist.",
    );
  const checklist = d.checklist.map((item) =>
    record(item, ["text", "required"]),
  );
  const result = await context.store.executeAtomic(
    context.store.owner.id,
    context.actor,
    (run, tx) =>
      editorReceipt(
        tx,
        context.store.owner.id,
        operationId,
        scope,
        { type: "task.create.editor", draft: d },
        context.actor,
        [
          "task.create",
          "task.details",
          ...(checklist.length ? ["checklist.create" as const] : []),
        ],
        async () => {
          let step = 0;
          const apply = (command: Record<string, unknown>) =>
            run({
              operationId: derivedOperationId(operationId, step++),
              command: { ...command, scope },
            });
          const created = await apply({
            type: "task.create",
            title: d.title,
            projectId: d.projectId,
            priority: d.priority,
            inbox: d.inbox,
            dueDate: d.dueDate,
            plannedDate: d.plannedDate,
            estimateMinutes: d.estimateMinutes,
            parentTaskId: d.parentTaskId,
            dependencyIds: d.dependencyIds,
          });
          const taskId = created.receipt.entityId;
          let version = 1;
          const change = (command: Record<string, unknown>) =>
            apply({ ...command, taskId, expectedVersion: version++ });
          if (d.stageId !== null)
            await change({ type: "task.stage", stageId: d.stageId });
          await change({
            type: "task.details",
            dueKind: d.dueKind,
            dueSource: d.dueSource,
            dueTime: d.dueTime,
            plannedDate: d.plannedDate,
            plannedTime: d.plannedTime,
            planningFlexible: d.planningFlexible,
            restDayException: "",
            notes: d.notes,
          });
          for (const item of checklist)
            await change({ type: "checklist.create", ...item });
          return {
            item: (
              await readState(tx, context.store.owner.id, scope)
            ).tasks.find((t) => t.id === taskId),
          };
        },
      ),
  );
  return { status: 201, body: result };
}

/** Os editores completos compõem comandos existentes em uma só transação. */
export async function entityEditorRoute(
  context: Context,
  scope: Scope,
): Promise<RouteResponse | null> {
  if (context.url.pathname === "/api/v1/tasks/editor/create")
    return createTask(context, scope);
  const match = /^\/api\/v1\/(tasks|projects)\/([^/]+)\/editor$/.exec(
    context.url.pathname,
  );
  if (!match) return null;
  if (context.request.method !== "POST")
    throw new DomainError("VALIDATION_ERROR", "Use POST para salvar o editor.");
  const id = parseId(match[2], "Registro");
  const raw = record(await context.readJson(), [
    "expectedVersion",
    "draft",
    "operationId",
  ]);
  const operationId = parseId(raw.operationId, "Operação");
  const expected = integer(raw.expectedVersion, "Versão", 1);
  const task = match[1] === "tasks";
  const draft = record(
    raw.draft,
    task
      ? [
          "title",
          "status",
          "waitingReason",
          "priority",
          "estimateMinutes",
          "dueDate",
          "dueTime",
          "dueKind",
          "dueSource",
          "plannedDate",
          "plannedTime",
          "planningFlexible",
          "projectId",
          "stageId",
          "parentTaskId",
          "dependencyIds",
        ]
      : [
          "name",
          "outcome",
          "description",
          "criteria",
          "lifecycle",
          "targetPrecision",
          "targetValue",
        ],
    task ? ["notes"] : [],
  );
  const result = await context.store.executeAtomic(
    context.store.owner.id,
    context.actor,
    (run, tx) =>
      editorReceipt(
        tx,
        context.store.owner.id,
        operationId,
        scope,
        { resource: match[1], id, expected, draft },
        context.actor,
        [task ? "task.update" : "project.update"],
        async () => {
          const state = await readState(tx, context.store.owner.id, scope);
          const current = task
            ? state.tasks.find((t) => t.id === id)
            : state.projects.find((p) => p.id === id);
          if (!current)
            throw new DomainError(
              "NOT_FOUND",
              "Registro não encontrado neste âmbito.",
            );
          // O primeiro comando sempre contém o mesmo pedido; replay confere os hashes de cada subcomando.
          let version = expected;
          let step = 0;
          const apply = async (command: Record<string, unknown>) => {
            const result = await run({
              operationId: derivedOperationId(operationId, step++),
              command: { ...command, scope, expectedVersion: version++ },
            });
            return result;
          };
          let saved;
          if (task) {
            saved = await apply({
              type: "task.update",
              taskId: id,
              title: draft.title,
            });
            const original = (
              await tx.query<{
                before_state: {
                  status: string;
                  project_id: string | null;
                  stage_id: string | null;
                };
              }>(
                "SELECT before_state FROM mutation_audit WHERE owner_id=$1 AND operation_id=$2",
                [context.store.owner.id, derivedOperationId(operationId, 0)],
              )
            ).rows[0].before_state;
            // Compara com a versão auditada antes da primeira operação: replay decide os mesmos passos.
            const moved = draft.projectId !== original.project_id;
            if (moved)
              saved = await apply({
                type: "task.move",
                taskId: id,
                projectId: draft.projectId,
                position: 0,
              });
            if (draft.stageId !== (moved ? null : original.stage_id))
              saved = await apply({
                type: "task.stage",
                taskId: id,
                stageId: draft.stageId,
              });
            saved = await apply({
              type: "task.configure",
              taskId: id,
              priority: draft.priority,
              dueDate: draft.dueDate,
              estimateMinutes: draft.estimateMinutes,
              parentTaskId: draft.parentTaskId,
              dependencyIds: draft.dependencyIds,
            });
            saved = await apply({
              type: "task.details",
              taskId: id,
              dueKind: draft.dueKind,
              dueSource: draft.dueSource,
              dueTime: draft.dueTime,
              plannedDate: draft.plannedDate,
              plannedTime: draft.plannedTime,
              planningFlexible:
                draft.plannedDate === null ? false : draft.planningFlexible,
              restDayException: "",
              ...(draft.notes === undefined ? {} : { notes: draft.notes }),
            });
            const priorStatus = original.status;
            if (draft.status !== priorStatus) {
              if (draft.status === "completed")
                saved = await apply({
                  type: "task.progress",
                  taskId: id,
                  kind: "complete",
                  note: "",
                });
              else {
                if (priorStatus === "completed")
                  saved = await apply({ type: "task.reopen", taskId: id });
                if (draft.status !== "open" || priorStatus !== "completed")
                  saved = await apply({
                    type: "task.state",
                    taskId: id,
                    status: draft.status,
                    waitingReason:
                      draft.status === "waiting" ? draft.waitingReason : "",
                  });
              }
            }
          } else {
            saved = await apply({
              type: "project.update",
              projectId: id,
              name: draft.name,
              outcome: draft.outcome,
            });
            if (
              state.projects.find((p) => p.id === id)?.lifecycle !== "completed"
            )
              saved = await apply({
                type: "project.configure",
                projectId: id,
                description: draft.description,
                criteria: draft.criteria,
                lifecycle: draft.lifecycle,
                targetPrecision: draft.targetPrecision,
                targetValue: draft.targetValue,
              });
          }
          const final = await readState(tx, context.store.owner.id, scope);
          return {
            result: saved,
            item: task
              ? final.tasks.find((t) => t.id === id)
              : final.projects.find((p) => p.id === id),
          };
        },
      ),
  );
  return { status: 200, body: result };
}
