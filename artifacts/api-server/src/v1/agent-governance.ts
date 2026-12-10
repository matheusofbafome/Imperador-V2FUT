import { randomUUID } from "node:crypto";
import { DomainError } from "@imperador/domain";
import type { Command } from "@imperador/contracts";
import type { TrustedActor } from "./executor";
import type { Queryable } from "./read-model";
import type { Store } from "./store";
import { listDotCredentialsDetailed } from "./agent-credentials";

export async function recordAgentFailure(
  tx: Queryable,
  owner: string,
  actor: TrustedActor,
  command: Command | null,
  error: unknown,
) {
  if (actor.source !== "dot" || !command) return;
  const code = error instanceof DomainError ? error.code : "INTERNAL_ERROR";
  await tx.query(
    "INSERT INTO agent_operation_failures(id,owner_id,scope,actor_id,command_type,error_code,correlation_id,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    [
      randomUUID(),
      owner,
      command.scope,
      actor.actorId,
      command.type,
      code,
      actor.correlationId ?? null,
      new Date().toISOString(),
    ],
  );
}

export async function readAgentGovernance(store: Store) {
  const credentials = await listDotCredentialsDetailed(store);
  const failures = await store.runHostedAuth(
    async (tx) =>
      (
        await tx.query(
          'SELECT id,scope,actor_id AS "actorId",command_type AS "commandType",error_code AS code,occurred_at AS "occurredAt" FROM agent_operation_failures WHERE owner_id=$1 ORDER BY occurred_at DESC,id LIMIT 50',
          [store.owner.id],
        )
      ).rows,
  );
  const [personal, professional] = await Promise.all(
    ["pessoal", "profissional"].map((scope) =>
      store.getEvents(
        store.owner.id,
        scope as "pessoal" | "profissional",
        0,
        50,
        "dot",
        "desc",
      ),
    ),
  );
  const operations = [
    ...personal.items.map((item) => ({ ...item, scope: "pessoal" })),
    ...professional.items.map((item) => ({ ...item, scope: "profissional" })),
  ]
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 50)
    .map(({ type, occurredAt, scope, entityId, actorId, operationId }) => ({
      commandType: type,
      occurredAt,
      scope,
      outcome: "succeeded",
      entityId,
      actorId,
      operationId,
    }));
  return {
    credentials,
    failures,
    operations,
    legacyTokenConfigured: Boolean(process.env.IMPERADOR_MCP_TOKEN),
    channels: [
      {
        name: "MCP",
        protocol: "2025-03-26",
        mode: "OAuth ou credencial revogável com permissões explícitas",
      },
    ],
    externalMirroring: false,
  };
}
