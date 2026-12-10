import { randomUUID } from "node:crypto";
import type {
  Project,
  ProjectDevelopment,
  ProjectDevelopmentAccess,
  ProjectDevelopmentCommand,
  ProjectDevelopmentEvent,
  ProjectNote,
  Scope,
} from "@imperador/contracts";
import { DomainError, parseProjectNoteDefinition } from "@imperador/domain";
import { iso, readState, type Queryable } from "./read-model";
import type { TrustedActor } from "./executor";
import { grantAuthorized, loadAgentGrantsTx } from "./agent-authz";
import { readProjectReview } from "./project-depth";
import { readProjectMeasures } from "./goals";
import type { SubCommandRunner } from "./task-subcommand";

type Row = Record<string, unknown>;
async function projectRow(
  tx: Queryable,
  owner: string,
  scope: Scope,
  projectId: string,
) {
  const row = (
    await tx.query<Row>(
      "SELECT * FROM projects WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL",
      [owner, scope, projectId],
    )
  ).rows[0];
  if (!row)
    throw new DomainError("NOT_FOUND", "Projeto não encontrado neste âmbito.");
  return row;
}
async function accessOf(
  tx: Queryable,
  owner: string,
  scope: Scope,
  projectId: string,
): Promise<ProjectDevelopmentAccess> {
  const row = (
    await tx.query<Row>(
      "SELECT * FROM project_development_access WHERE owner_id=$1 AND scope=$2 AND project_id=$3",
      [owner, scope, projectId],
    )
  ).rows[0];
  return {
    read: !!row?.can_read,
    write: !!row?.can_write,
    version: (row?.version as number) ?? 0,
    updatedAt: row ? iso(row.updated_at as Date) : null,
  };
}
async function authorizeTechnical(
  tx: Queryable,
  owner: string,
  scope: Scope,
  projectId: string,
  actor: TrustedActor,
  operation: "read" | "update",
  now: Date,
) {
  if (actor.source === "user") return;
  if (
    actor.source !== "dot" ||
    actor.actorId !== "agent:dot" ||
    !actor.credentialId
  )
    throw new DomainError(
      "FORBIDDEN_ACTION",
      "Este acesso técnico exige uma credencial MCP autorizada.",
    );
  const grants = await loadAgentGrantsTx(tx, owner, actor.credentialId);
  if (
    !grants ||
    grants.revokedAt ||
    (grants.expiresAt && new Date(grants.expiresAt) <= now) ||
    !grantAuthorized(grants.grants, grants.scopes, scope, "projects", operation)
  )
    throw new DomainError(
      "FORBIDDEN_ACTION",
      "A credencial não permite esta operação neste âmbito.",
    );
  const access = await accessOf(tx, owner, scope, projectId);
  if (!access.read || (operation === "update" && !access.write))
    throw new DomainError(
      "FORBIDDEN_ACTION",
      "O proprietário não autorizou esta operação nas notas MCP deste projeto.",
    );
}
function noteOf(row: Row): ProjectNote {
  return {
    ...parseProjectNoteDefinition({
      kind: row.kind,
      title: row.title,
      body: row.body,
    }),
    id: row.id as string,
    scope: row.scope as Scope,
    projectId: row.project_id as string,
    version: row.version as number,
    archivedAt: row.archived_at ? iso(row.archived_at as Date) : null,
    source: row.source as ProjectNote["source"],
    createdAt: iso(row.created_at as Date),
    updatedAt: iso(row.updated_at as Date),
    converted: row.converted_id
      ? {
          type: row.converted_type as "task" | "stage" | "milestone",
          id: row.converted_id as string,
        }
      : null,
  };
}
async function loadNote(
  tx: Queryable,
  owner: string,
  scope: Scope,
  projectId: string,
  id: string,
) {
  const row = (
    await tx.query<Row>(
      "SELECT * FROM project_notes WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND id=$4",
      [owner, scope, projectId, id],
    )
  ).rows[0];
  if (!row)
    throw new DomainError("NOT_FOUND", "Nota não encontrada neste projeto.");
  return noteOf(row);
}
export async function readProjectDevelopment(
  tx: Queryable,
  owner: string,
  scope: Scope,
  projectId: string,
  now: Date,
  actor: TrustedActor,
): Promise<ProjectDevelopment> {
  await authorizeTechnical(tx, owner, scope, projectId, actor, "read", now);
  const row = await projectRow(tx, owner, scope, projectId);
  const notes = (
    await tx.query<Row>(
      `SELECT * FROM project_notes WHERE owner_id=$1 AND scope=$2 AND project_id=$3 ${actor.source === "user" ? "" : "AND kind='mcp' AND archived_at IS NULL"} ORDER BY created_at,id`,
      [owner, scope, projectId],
    )
  ).rows.map(noteOf);
  const access = await accessOf(tx, owner, scope, projectId);
  const project = { id: projectId, scope, name: row.name as string };
  // MCP receives only the explicitly shared technical area. General notes, execution and finances remain separate.
  if (actor.source !== "user")
    return { project, notes, access, overview: null };
  const state = await readState(tx, owner, scope, now);
  const overview = {
    project: state.projects.find((p) => p.id === projectId) as Project,
    review: await readProjectReview(tx, owner, scope, projectId),
    tasks: state.tasks.filter((t) => t.projectId === projectId),
    stages: state.stages.filter((s) => s.projectId === projectId),
    milestones: state.milestones.filter((m) => m.projectId === projectId),
    activities: state.activities.filter((a) => a.projectId === projectId),
    ...(await readProjectMeasures(tx, owner, scope, projectId, now)),
  };
  return { project, notes, access, overview };
}
export async function executeProjectDevelopment(
  tx: Queryable,
  owner: string,
  command: ProjectDevelopmentCommand,
  now: string,
  actor: TrustedActor,
  sub?: SubCommandRunner,
) {
  const { scope, projectId } = command;
  // Agents may edit the technical area only, never consent, archive, or turn notes into execution.
  if (actor.source !== "user") {
    if (
      command.type !== "projectNote.save" ||
      command.definition.kind !== "mcp"
    )
      throw new DomainError(
        "FORBIDDEN_ACTION",
        "Somente o proprietário decide acesso e converte ou arquiva notas.",
      );
    await authorizeTechnical(
      tx,
      owner,
      scope,
      projectId,
      actor,
      "update",
      new Date(now),
    );
  }
  const project = await projectRow(tx, owner, scope, projectId);
  if (project.archived_at)
    throw new DomainError(
      "INVALID_STATE",
      "Restaure o projeto antes de alterar seu desenvolvimento.",
    );
  let eventType: ProjectDevelopmentEvent = "projectNote.saved";
  if (command.type === "projectDevelopment.access") {
    const before = await accessOf(tx, owner, scope, projectId);
    if (before.version !== command.expectedVersion)
      throw new DomainError(
        "VERSION_CONFLICT",
        "As permissões mudaram. Reabra para conferir.",
      );
    if ((command.read || command.write) && !command.confirmed)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Confirme a autorização técnica deste projeto.",
      );
    await tx.query(
      `INSERT INTO project_development_access(owner_id,scope,project_id,can_read,can_write,version,updated_at) VALUES($1,$2,$3,$4,$5,1,$6)
      ON CONFLICT(owner_id,scope,project_id) DO UPDATE SET can_read=$4,can_write=$5,version=project_development_access.version+1,updated_at=$6`,
      [owner, scope, projectId, command.read, command.write, now],
    );
    return {
      entityId: projectId,
      projectId,
      eventType: "projectDevelopment.access_changed" as const,
      before,
      after: await accessOf(tx, owner, scope, projectId),
    };
  }
  const before = command.id
    ? await loadNote(tx, owner, scope, projectId, command.id)
    : null;
  if ((before?.version ?? 0) !== command.expectedVersion)
    throw new DomainError(
      "VERSION_CONFLICT",
      "A nota mudou. Reabra para conferir e preservar seu rascunho.",
    );
  if (actor.source !== "user" && before && before.kind !== "mcp")
    throw new DomainError(
      "FORBIDDEN_ACTION",
      "A credencial só pode alterar notas técnicas MCP.",
    );
  const id = command.id ?? randomUUID();
  if (command.type === "projectNote.save") {
    if (before?.archivedAt)
      throw new DomainError(
        "INVALID_STATE",
        "Restaure a nota antes de editar.",
      );
    const definition = parseProjectNoteDefinition(command.definition);
    if (
      !before &&
      Number(
        (
          await tx.query<{ count: string }>(
            "SELECT count(*) AS count FROM project_notes WHERE owner_id=$1 AND scope=$2 AND project_id=$3",
            [owner, scope, projectId],
          )
        ).rows[0]!.count,
      ) >= 500
    )
      throw new DomainError(
        "VALIDATION_ERROR",
        "Use no máximo 500 notas por projeto.",
      );
    if (before)
      await tx.query(
        "UPDATE project_notes SET kind=$5,title=$6,body=$7,source=$8,version=version+1,updated_at=$9 WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND id=$4",
        [
          owner,
          scope,
          projectId,
          id,
          definition.kind,
          definition.title,
          definition.body,
          actor.source,
          now,
        ],
      );
    else
      await tx.query(
        "INSERT INTO project_notes(id,owner_id,scope,project_id,kind,title,body,source,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)",
        [
          id,
          owner,
          scope,
          projectId,
          definition.kind,
          definition.title,
          definition.body,
          actor.source,
          now,
        ],
      );
  } else if (command.type === "projectNote.archive") {
    await tx.query(
      "UPDATE project_notes SET archived_at=$5,version=version+1,updated_at=$6 WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND id=$4",
      [owner, scope, projectId, id, command.archived ? now : null, now],
    );
    eventType = command.archived
      ? "projectNote.archived"
      : "projectNote.restored";
  } else {
    if (!command.confirmed)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Confirme a criação na estrutura do projeto.",
      );
    if (project.version !== command.projectVersion)
      throw new DomainError(
        "VERSION_CONFLICT",
        "O projeto mudou. Reabra antes de converter.",
      );
    if (before?.converted)
      throw new DomainError(
        "INVALID_STATE",
        "Esta nota já foi convertida. Abra o registro original para continuar.",
      );
    if (before?.archivedAt || before?.kind === "mcp")
      throw new DomainError(
        "INVALID_STATE",
        "Notas arquivadas ou técnicas MCP não executam conversões.",
      );
    if (["completed", "abandoned"].includes(String(project.lifecycle)))
      throw new DomainError(
        "INVALID_STATE",
        "Reabra o projeto antes de criar estrutura.",
      );
    if (!sub)
      throw new DomainError(
        "INVALID_STATE",
        "A conversão requer o executor transacional.",
      );
    const created = await sub(
      command.target === "task"
        ? {
            type: "task.create",
            scope,
            projectId,
            title: command.title,
            dueDate: null,
            plannedDate: null,
          }
        : command.target === "stage"
          ? { type: "stage.create", scope, projectId, name: command.title }
          : {
              type: "milestone.create",
              scope,
              projectId,
              title: command.title,
              criteria: command.criteria,
              dueDate: null,
            },
    );
    await tx.query(
      "UPDATE project_notes SET converted_type=$5,converted_id=$6,version=version+1,updated_at=$7 WHERE owner_id=$1 AND scope=$2 AND project_id=$3 AND id=$4",
      [
        owner,
        scope,
        projectId,
        id,
        command.target,
        created.receipt.entityId,
        now,
      ],
    );
    eventType = "projectNote.converted";
  }
  return {
    entityId: id,
    projectId,
    eventType,
    before,
    after: await loadNote(tx, owner, scope, projectId, id),
  };
}
