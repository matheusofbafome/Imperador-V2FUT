import { randomUUID } from "node:crypto";
import { DomainError } from "@imperador/domain";
import type { Command } from "@imperador/contracts";
import type { TrustedActor } from "./executor";
import type { Queryable } from "./read-model";
import type { Store } from "./store";
import {
  AGENT_PERMISSION_PROFILES,
  listDotCredentialHistory,
  listDotCredentialsDetailed,
} from "./agent-credentials";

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

export interface ProjectAccessSummary {
  projectId: string;
  projectName: string;
  scope: "pessoal" | "profissional";
  read: boolean;
  write: boolean;
  version: number;
  updatedAt: string | null;
}

export async function readAgentGovernance(
  store: Store,
  allowedScopes: readonly ("pessoal" | "profissional")[] = ["pessoal", "profissional"],
) {
  const scopes = allowedScopes.filter(
    (s): s is "pessoal" | "profissional" => s === "pessoal" || s === "profissional",
  );
  const credentials = await listDotCredentialsDetailed(store);
  const history = await listDotCredentialHistory(store);
  const failures = await store.runHostedAuth(
    async (tx) =>
      (
        await tx.query(
          'SELECT id,scope,actor_id AS "actorId",command_type AS "commandType",error_code AS code,occurred_at AS "occurredAt" FROM agent_operation_failures WHERE owner_id=$1 AND scope = ANY($2::text[]) ORDER BY occurred_at DESC,id LIMIT 50',
          [store.owner.id, scopes],
        )
      ).rows,
  );
  const scopeEvents = await Promise.all(
    scopes.map(async (scope) => ({
      scope,
      items: (
        await store.getEvents(store.owner.id, scope, 0, 50, "dot", "desc")
      ).items,
    })),
  );
  const operations = scopeEvents
    .flatMap(({ scope, items }) => items.map((item) => ({ ...item, scope })))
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
  const projectAccess = await store.runHostedAuth(async (tx) => {
    const hasTable = (
      await tx.query(
        "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.project_development_access') AND attname = 'project_id' AND NOT attisdropped",
      )
    ).rows.length > 0;
    if (!hasTable) return [] as ProjectAccessSummary[];
    const rows = (
      await tx.query<{
        project_id: string;
        project_name: string;
        scope: "pessoal" | "profissional";
        can_read: boolean | null;
        can_write: boolean | null;
        version: number | null;
        updated_at: string | Date | null;
      }>(
        `SELECT p.id AS project_id, p.name AS project_name, p.scope,
                a.can_read, a.can_write, a.version, a.updated_at
         FROM projects p
         LEFT JOIN project_development_access a
           ON a.owner_id = p.owner_id AND a.scope = p.scope AND a.project_id = p.id
         WHERE p.owner_id = $1 AND p.scope = ANY($2::text[]) AND p.deleted_at IS NULL AND p.archived_at IS NULL
         ORDER BY p.scope, p.position, p.name
         LIMIT 100`,
        [store.owner.id, scopes],
      )
    ).rows;
    return rows.map((r) => ({
      projectId: r.project_id,
      projectName: r.project_name,
      scope: r.scope,
      read: Boolean(r.can_read),
      write: Boolean(r.can_write),
      version: Number(r.version ?? 0),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
    }));
  });
  return {
    credentials,
    history,
    failures,
    operations,
    profiles: AGENT_PERMISSION_PROFILES,
    projectAccess,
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
