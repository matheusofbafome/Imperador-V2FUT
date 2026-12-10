import type {
  ProjectDevelopmentCommand,
  ProjectNoteDefinition,
} from "@imperador/contracts";
import {
  DomainError,
  integer,
  parseId,
  parseScope,
  record,
  text,
} from "./index";
export const isProjectDevelopment = (c: {
  type: string;
}): c is ProjectDevelopmentCommand =>
  [
    "projectNote.save",
    "projectNote.archive",
    "projectNote.convert",
    "projectDevelopment.access",
  ].includes(c.type);
/** Recognizable credentials are rejected before persistence/audit; prose is rendered as text, never executed. */
export function assertProjectNoteText(value: string) {
  if (
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:ghp_|github_pat_|sk-(?:proj-)?)[A-Za-z0-9_-]{16,}|\bAKIA[A-Z0-9]{16}\b|\bBearer\s+[A-Za-z0-9._~+\/-]{12,}|\b(?:password|passwd|senha|api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*["']?[^\s"']{4,}|:\/\/[^\s/:]+:[^\s/@]+@/i.test(
      value,
    )
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "Remova credenciais da nota. Guarde apenas contexto técnico sem valores secretos.",
    );
}
export function parseProjectNoteDefinition(
  value: unknown,
): ProjectNoteDefinition {
  const r = record(value, ["kind", "title", "body"]);
  if (
    !["idea", "hypothesis", "research", "decision", "mcp"].includes(
      String(r.kind),
    )
  )
    throw new DomainError("VALIDATION_ERROR", "Tipo de nota inválido.");
  const title = text(r.title, "Título", 160, true),
    body = text(r.body, "Conteúdo", 20_000, true);
  assertProjectNoteText(`${title}\n${body}`);
  return { kind: r.kind as ProjectNoteDefinition["kind"], title, body };
}
export function parseProjectDevelopmentCommand(
  value: unknown,
): ProjectDevelopmentCommand | null {
  if (
    !value ||
    typeof value !== "object" ||
    !isProjectDevelopment(value as { type: string })
  )
    return null;
  const r = value as Record<string, unknown>,
    scope = parseScope(r.scope),
    projectId = parseId(r.projectId, "Projeto");
  const bool = (key: string) => {
    if (typeof r[key] !== "boolean")
      throw new DomainError("VALIDATION_ERROR", `${key}: informe sim ou não.`);
    return r[key] as boolean;
  };
  if (r.type === "projectDevelopment.access") {
    record(r, [
      "type",
      "scope",
      "projectId",
      "expectedVersion",
      "read",
      "write",
      "confirmed",
    ]);
    const read = bool("read"),
      write = bool("write");
    if (write && !read)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Atualizar contexto exige também poder ler o contexto.",
      );
    return {
      type: r.type,
      scope,
      projectId,
      expectedVersion: integer(r.expectedVersion, "Versão", 0),
      read,
      write,
      confirmed: bool("confirmed"),
    };
  }
  const id =
    r.type === "projectNote.save" && r.id === null
      ? null
      : parseId(r.id, "Nota");
  const expectedVersion = integer(
    r.expectedVersion,
    "Versão",
    id === null ? 0 : 1,
  );
  if (id === null && expectedVersion !== 0)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Nota nova começa na versão zero.",
    );
  if (r.type === "projectNote.save") {
    record(r, [
      "type",
      "scope",
      "projectId",
      "id",
      "expectedVersion",
      "definition",
    ]);
    return {
      type: r.type,
      scope,
      projectId,
      id,
      expectedVersion,
      definition: parseProjectNoteDefinition(r.definition),
    };
  }
  if (r.type === "projectNote.archive") {
    record(r, [
      "type",
      "scope",
      "projectId",
      "id",
      "expectedVersion",
      "archived",
    ]);
    return {
      type: r.type,
      scope,
      projectId,
      id: id!,
      expectedVersion,
      archived: bool("archived"),
    };
  }
  record(r, [
    "type",
    "scope",
    "projectId",
    "id",
    "expectedVersion",
    "projectVersion",
    "confirmed",
    "target",
    "title",
    "criteria",
  ]);
  if (!["task", "stage", "milestone"].includes(String(r.target)))
    throw new DomainError(
      "VALIDATION_ERROR",
      "Escolha tarefa, etapa ou marco.",
    );
  const title = text(r.title, "Título", 160, true),
    criteria = text(r.criteria, "Critério", 2000, r.target === "milestone");
  assertProjectNoteText(`${title}\n${criteria}`);
  return {
    type: "projectNote.convert",
    scope,
    projectId,
    id: id!,
    expectedVersion,
    projectVersion: integer(r.projectVersion, "Versão do projeto", 1),
    confirmed: bool("confirmed"),
    target: r.target as "task" | "stage" | "milestone",
    title,
    criteria,
  };
}
