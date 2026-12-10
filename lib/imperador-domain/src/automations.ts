import type {
  AutomationCommand,
  AutomationDefinition,
} from "@imperador/contracts";
import {
  DomainError,
  integer,
  parseId,
  parseScope,
  record,
  text,
} from "./index";
export const isAutomation = (command: {
  type: string;
}): command is AutomationCommand =>
  ["automation.save", "automation.setEnabled", "automation.run"].includes(
    command.type,
  );
export function parseAutomationDefinition(
  value: unknown,
): AutomationDefinition {
  const d = record(value, [
    "name",
    "description",
    "trigger",
    "action",
    "delayDays",
    "minimumPriority",
    "dailyLimit",
  ]);
  if (
    !["task_overdue", "task_waiting", "finance_due", "study_review"].includes(
      String(d.trigger),
    ) ||
    !["notice", "suggest_checkin", "suggest_replan", "suggest_study"].includes(
      String(d.action),
    )
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "Escolha um gatilho e uma ação disponíveis.",
    );
  if (!["any", "high"].includes(String(d.minimumPriority)))
    throw new DomainError("VALIDATION_ERROR", "Prioridade inválida.");
  const taskTrigger =
    d.trigger === "task_overdue" || d.trigger === "task_waiting";
  if (
    (d.action === "suggest_study" && d.trigger !== "study_review") ||
    (["suggest_checkin", "suggest_replan"].includes(String(d.action)) &&
      !taskTrigger)
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "A ação precisa corresponder ao tipo de origem.",
    );
  if (!taskTrigger && d.minimumPriority !== "any")
    throw new DomainError(
      "VALIDATION_ERROR",
      "O filtro de prioridade só se aplica a tarefas.",
    );
  const delayDays = integer(d.delayDays, "Dias de espera", 0);
  const dailyLimit = integer(d.dailyLimit, "Limite diário", 1);
  if (delayDays > 30 || dailyLimit > 20)
    throw new DomainError(
      "VALIDATION_ERROR",
      "Use até 30 dias de espera e 20 avisos por dia.",
    );
  return {
    name: text(d.name, "Nome", 120, true),
    description: text(d.description, "Descrição", 500, false),
    trigger: d.trigger as AutomationDefinition["trigger"],
    action: d.action as AutomationDefinition["action"],
    delayDays,
    dailyLimit,
    minimumPriority:
      d.minimumPriority as AutomationDefinition["minimumPriority"],
  };
}
export function parseAutomationCommand(
  value: unknown,
): AutomationCommand | null {
  if (
    !value ||
    typeof value !== "object" ||
    !isAutomation(value as { type: string })
  )
    return null;
  const r = value as Record<string, unknown>;
  const scope = parseScope(r.scope);
  if (r.type === "automation.save") {
    record(r, ["type", "scope", "id", "expectedVersion", "definition"]);
    return {
      type: r.type,
      scope,
      id: r.id === null ? null : parseId(r.id, "Regra"),
      expectedVersion: integer(
        r.expectedVersion,
        "Versão",
        r.id === null ? 0 : 1,
      ),
      definition: parseAutomationDefinition(r.definition),
    };
  }
  record(r, [
    "type",
    "scope",
    "id",
    "expectedVersion",
    "confirmed",
    r.type === "automation.run" ? "fingerprint" : "enabled",
  ]);
  if (typeof r.confirmed !== "boolean")
    throw new DomainError("VALIDATION_ERROR", "Confirmação inválida.");
  const base = {
    scope,
    id: parseId(r.id, "Regra"),
    expectedVersion: integer(r.expectedVersion, "Versão", 1),
    confirmed: r.confirmed,
  };
  if (r.type === "automation.run")
    return {
      type: r.type,
      ...base,
      fingerprint: text(r.fingerprint, "Prévia", 64, true),
    };
  if (typeof r.enabled !== "boolean")
    throw new DomainError("VALIDATION_ERROR", "Estado inválido.");
  return { type: "automation.setEnabled", ...base, enabled: r.enabled };
}
