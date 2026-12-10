import type { CalendarInteractionChange, Scope } from "@imperador/contracts";
import {
  DomainError,
  integer,
  parseCivilDate,
  parseCommandRequest,
  parseId,
  record,
} from "./index";
import { parseTaskTime } from "./task-depth";
export function parseCalendarInteraction(
  value: unknown,
  scope: Scope,
): CalendarInteractionChange {
  const raw = record(
    value,
    ["kind"],
    [
      "taskId",
      "expectedVersion",
      "date",
      "time",
      "minutes",
      "command",
      "allowFixedChange",
      "allowSeriesChange",
    ],
  );
  if (raw.kind === "task") {
    record(raw, [
      "kind",
      "taskId",
      "expectedVersion",
      "date",
      "time",
      "minutes",
    ]);
    const date = parseCivilDate(raw.date, "Dia planejado"),
      time = parseTaskTime(raw.time),
      minutes =
        raw.minutes === null ? null : integer(raw.minutes, "Duração", 1);
    if (!date || (minutes !== null && minutes > 1440))
      throw new DomainError(
        "VALIDATION_ERROR",
        "Informe um dia e uma duração de até 24 horas.",
      );
    if (time && minutes === null)
      throw new DomainError(
        "VALIDATION_ERROR",
        "Horário de execução exige uma duração conhecida.",
      );
    return {
      kind: "task",
      taskId: parseId(raw.taskId, "Tarefa"),
      expectedVersion: integer(raw.expectedVersion, "Versão", 1),
      date,
      time,
      minutes,
    };
  }
  if (raw.kind !== "event")
    throw new DomainError(
      "VALIDATION_ERROR",
      "Escolha uma tarefa ou compromisso.",
    );
  record(raw, ["kind", "command", "allowFixedChange"], ["allowSeriesChange"]);
  if (
    typeof raw.allowFixedChange !== "boolean" ||
    (raw.allowSeriesChange !== undefined &&
      typeof raw.allowSeriesChange !== "boolean")
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "Confirme explicitamente mudanças fixas ou de série.",
    );
  const command = parseCommandRequest({
    operationId: "00000000-0000-4000-8000-000000000001",
    command: raw.command,
  }).command;
  if (
    !["calendarEvent.create", "calendarEvent.update"].includes(command.type) ||
    command.scope !== scope
  )
    throw new DomainError(
      "VALIDATION_ERROR",
      "O compromisso deve usar o âmbito da consulta.",
    );
  return {
    kind: "event",
    command: command as Extract<
      typeof command,
      { type: "calendarEvent.create" | "calendarEvent.update" }
    >,
    allowFixedChange: raw.allowFixedChange,
    allowSeriesChange: raw.allowSeriesChange === true,
  };
}
