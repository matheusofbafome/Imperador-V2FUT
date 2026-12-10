import { createHash, randomUUID } from "node:crypto";
import type { Command, Scope } from "@imperador/contracts";
import {
  canonicalJson,
  DomainError,
  parseCommandRequest,
  parseId,
  record,
} from "@imperador/domain";
import type { Context, RouteResponse } from "./semantic-api";
import type { Store } from "./store";
import type { TrustedActor } from "./executor";
import { readTasks } from "./read-model";

const fingerprint = (
  owner: string,
  actor: TrustedActor,
  revision: number,
  command: Command,
) =>
  createHash("sha256")
    .update(
      canonicalJson({
        owner,
        actor: actor.actorId,
        credential: actor.credentialId ?? null,
        revision,
        command,
      }),
    )
    .digest("hex");

/** Execute as mutações reais dentro de savepoint e desfaça tudo, inclusive recibos/revisões. */
export async function previewTaskBatch(
  store: Store,
  actor: TrustedActor,
  command: unknown,
) {
  const parsed = parseCommandRequest({ operationId: randomUUID(), command });
  if (parsed.command.type !== "task.batch")
    throw new DomainError(
      "VALIDATION_ERROR",
      "A prévia aceita apenas lote de tarefas.",
    );
  const scope = parsed.command.scope;
  return store.executeAtomic(store.owner.id, actor, async (run, tx) => {
    const revision = (
      await tx.query<{ revision: number }>(
        "SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2 FOR UPDATE",
        [store.owner.id, scope],
      )
    ).rows[0].revision;
    const ids = new Set(
      parsed.command.type === "task.batch"
        ? parsed.command.items.map((i) => i.taskId)
        : [],
    );
    const before = (await readTasks(tx, store.owner.id, scope)).filter((t) =>
      ids.has(t.id),
    );
    await tx.query("SAVEPOINT batch_simulation");
    try {
      await run(parsed);
      const after = (await readTasks(tx, store.owner.id, scope)).filter((t) =>
        ids.has(t.id),
      );
      return {
        revision,
        fingerprint: fingerprint(
          store.owner.id,
          actor,
          revision,
          parsed.command,
        ),
        command: parsed.command,
        changes: before.map((t) => ({
          before: t,
          after: after.find((a) => a.id === t.id),
        })),
        undo: "Desfazer restaura os campos do lote que não receberam outra alteração depois.",
      };
    } finally {
      await tx.query("ROLLBACK TO SAVEPOINT batch_simulation");
      await tx.query("RELEASE SAVEPOINT batch_simulation");
    }
  });
}

export async function applyTaskBatchPreview(
  store: Store,
  actor: TrustedActor,
  input: unknown,
) {
  const raw = record(input, [
    "operationId",
    "command",
    "revision",
    "fingerprint",
    "confirmed",
  ]);
  if (raw.confirmed !== true)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Confirme a prévia antes de aplicar o lote.",
    );
  const parsed = parseCommandRequest({
    operationId: parseId(raw.operationId, "Operação"),
    command: raw.command,
  });
  if (parsed.command.type !== "task.batch")
    throw new DomainError(
      "VALIDATION_ERROR",
      "Esta operação aceita apenas lote de tarefas.",
    );
  return store.executeAtomic(store.owner.id, actor, async (run, tx) => {
    const previous = await tx.query(
      "SELECT 1 FROM command_receipts WHERE owner_id=$1 AND operation_id=$2",
      [store.owner.id, parsed.operationId],
    );
    // O executor confere hash + autoridade antes de reapresentar um recibo.
    if (previous.rows.length) return run(parsed);
    const revision = (
      await tx.query<{ revision: number }>(
        "SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2 FOR UPDATE",
        [store.owner.id, parsed.command.scope],
      )
    ).rows[0].revision;
    if (
      raw.revision !== revision ||
      raw.fingerprint !==
        fingerprint(store.owner.id, actor, revision, parsed.command)
    )
      throw new DomainError(
        "VERSION_CONFLICT",
        "Os dados ou o lote mudaram. Gere uma nova prévia.",
      );
    return run(parsed);
  });
}

export async function taskBatchPreviewRoute(
  context: Context,
  scope: Scope,
): Promise<RouteResponse | null> {
  const path = context.url.pathname;
  if (
    ![
      "/api/v1/task-batches/preview",
      "/api/v1/task-batches/apply-preview",
    ].includes(path)
  )
    return null;
  if (context.request.method !== "POST")
    throw new DomainError(
      "VALIDATION_ERROR",
      "Use POST para revisar ou confirmar um lote.",
    );
  for (const key of context.url.searchParams.keys())
    if (key !== "scope" || context.url.searchParams.getAll(key).length !== 1)
      throw new DomainError("VALIDATION_ERROR", "Filtro inválido.");
  const input = record(
    await context.readJson(),
    path.endsWith("/preview")
      ? ["command"]
      : ["operationId", "command", "revision", "fingerprint", "confirmed"],
  );
  if (
    record(input.command, ["type", "scope", "items", "patch"]).scope !== scope
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "O lote precisa usar o âmbito da consulta.",
    );
  return {
    status: 200,
    body: path.endsWith("/preview")
      ? await previewTaskBatch(context.store, context.actor, input.command)
      : await applyTaskBatchPreview(context.store, context.actor, input),
  };
}
