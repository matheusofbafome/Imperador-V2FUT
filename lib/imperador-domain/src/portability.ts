import {
  EXPORT_MODULES,
  type ExportFile,
  type ExportModule,
  type PortabilityCommand,
} from "@imperador/contracts";
import { DomainError, integer, parseId, parseScope } from "./index";
import { inspectExport } from "./settings";

export function parseExportModules(value: unknown): ExportModule[] | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const items = typeof value === "string" ? value.split(",") : value;
  if (
    !Array.isArray(items) ||
    !items.length ||
    items.some((v) => !EXPORT_MODULES.includes(v as ExportModule))
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "Escolha módulos válidos para exportar.",
    );
  return EXPORT_MODULES.filter((v) => items.includes(v));
}
export function parsePortabilityFile(value: unknown): ExportFile {
  const { problems } = inspectExport(value);
  if (problems.length)
    throw new DomainError("VALIDATION_ERROR", problems.join(" "));
  const file = value as ExportFile;
  if (file.manifest.kind !== "scope" && file.manifest.kind !== "modules")
    throw new DomainError(
      "VALIDATION_ERROR",
      "Este arquivo seletivo não contém registros completos para recuperação.",
    );
  if (file.manifest.formatVersion !== 1)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Versão do formato de exportação não suportada.",
    );
  parseScope(file.manifest.scope);
  parseId(file.manifest.ownerId, "Proprietário de origem");
  if (file.manifest.total > 100_000)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Importe até 100 mil registros por arquivo; divida por módulos.",
    );
  return file;
}
export const isPortability = (command: {
  type: string;
}): command is PortabilityCommand =>
  command.type === "portability.import" ||
  command.type === "portability.restore" ||
  command.type === "portability.purge" ||
  command.type === "portability.purgeAll";
export function parsePortabilityCommand(
  value: unknown,
): PortabilityCommand | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (
    raw.type !== "portability.import" &&
    raw.type !== "portability.restore" &&
    raw.type !== "portability.purge" &&
    raw.type !== "portability.purgeAll"
  )
    return null;
  if (raw.type === "portability.purge") {
    const keys = ["type", "scope", "table", "id", "expectedVersion"];
    if (
      Object.keys(raw).some((k) => !keys.includes(k)) ||
      keys.some((k) => !Object.hasOwn(raw, k))
    )
      throw new DomainError(
        "VALIDATION_ERROR",
        "Campos da exclusão permanente inválidos.",
      );
    if (typeof raw.table !== "string" || !/^[a-z_][a-z0-9_]*$/.test(raw.table))
      throw new DomainError("VALIDATION_ERROR", "Tipo de registro inválido.");
    return {
      type: "portability.purge",
      scope: parseScope(raw.scope),
      table: raw.table,
      id: parseId(raw.id, "Registro"),
      expectedVersion: integer(raw.expectedVersion, "Versão", 1),
    };
  }
  if (raw.type === "portability.purgeAll") {
    const allowed = ["type", "scope", "confirm", "items", "previewToken"];
    if (
      Object.keys(raw).some((k) => !allowed.includes(k)) ||
      !Object.hasOwn(raw, "scope") ||
      !Object.hasOwn(raw, "confirm")
    )
      throw new DomainError(
        "VALIDATION_ERROR",
        "Campos para esvaziar a lixeira inválidos.",
      );
    if (raw.confirm !== "ESVAZIAR_LIXEIRA")
      throw new DomainError(
        "VALIDATION_ERROR",
        "Confirme explicitamente antes de esvaziar a lixeira.",
      );
    let items: Array<{ table: string; id: string }> | undefined;
    if (raw.items !== undefined) {
      if (!Array.isArray(raw.items) || raw.items.length > 500)
        throw new DomainError(
          "VALIDATION_ERROR",
          "Selecione até 500 registros por vez.",
        );
      items = raw.items.map((entry) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry))
          throw new DomainError("VALIDATION_ERROR", "Item da lixeira inválido.");
        const e = entry as Record<string, unknown>;
        if (typeof e.table !== "string" || !/^[a-z_][a-z0-9_]*$/.test(e.table))
          throw new DomainError("VALIDATION_ERROR", "Tipo de registro inválido.");
        return { table: e.table, id: parseId(e.id, "Registro") };
      });
      if (
        typeof raw.previewToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(raw.previewToken)
      )
        throw new DomainError(
          "VALIDATION_ERROR",
          "Confira novamente a prévia antes de confirmar a exclusão.",
        );
    } else if (raw.previewToken !== undefined) {
      throw new DomainError(
        "VALIDATION_ERROR",
        "A prévia só se aplica à exclusão de itens selecionados.",
      );
    }
    const scope = parseScope(raw.scope);
    if (items !== undefined)
      return {
        type: "portability.purgeAll",
        scope,
        confirm: "ESVAZIAR_LIXEIRA",
        items,
        previewToken: raw.previewToken as string,
      };
    return {
      type: "portability.purgeAll",
      scope,
      confirm: "ESVAZIAR_LIXEIRA",
    };
  }
  const keys =
    raw.type === "portability.import"
      ? ["type", "scope", "file", "previewToken"]
      : ["type", "scope", "table", "id", "expectedVersion", "previewToken"];
  if (
    Object.keys(raw).some((k) => !keys.includes(k)) ||
    keys.some((k) => !Object.hasOwn(raw, k))
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "Campos da operação de recuperação inválidos.",
    );
  const scope = parseScope(raw.scope);
  if (
    typeof raw.previewToken !== "string" ||
    !/^[a-f0-9]{64}$/.test(raw.previewToken)
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "Confira uma prévia antes de confirmar.",
    );
  if (raw.type === "portability.import")
    return {
      type: raw.type,
      scope,
      file: parsePortabilityFile(raw.file),
      previewToken: raw.previewToken,
    };
  if (typeof raw.table !== "string" || !/^[a-z_][a-z0-9_]*$/.test(raw.table))
    throw new DomainError("VALIDATION_ERROR", "Tipo de registro inválido.");
  return {
    type: raw.type,
    scope,
    table: raw.table,
    id: parseId(raw.id, "Registro"),
    expectedVersion: integer(raw.expectedVersion, "Versão", 1),
    previewToken: raw.previewToken,
  };
}
