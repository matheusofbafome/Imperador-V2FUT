import type {
  CalendarConflict,
  CalendarEvent,
  CalendarEventCommand,
  CommandResult,
  DayCapacity,
  Scope,
  Task,
} from "./index";
export type CalendarInteractionChange =
  | {
      kind: "task";
      taskId: string;
      expectedVersion: number;
      date: string;
      time: string | null;
      minutes: number | null;
    }
  | {
      kind: "event";
      command: Extract<
        CalendarEventCommand,
        { type: "calendarEvent.create" | "calendarEvent.update" }
      >;
      allowFixedChange: boolean;
      allowSeriesChange?: boolean;
    };
export interface CalendarInteractionPreview {
  scope: Scope;
  change: CalendarInteractionChange;
  fingerprint: string;
  from: string;
  to: string;
  changes: {
    kind: "task" | "event";
    before: Task | CalendarEvent | null;
    after: Task | CalendarEvent | null;
  }[];
  /** `preexisting`: a sobreposição já existia antes desta operação; as demais são provocadas por ela. */
  conflicts: (CalendarConflict & { preexisting?: boolean })[];
  capacity: DayCapacity[];
  warnings: string[];
  blockers: { code: string; message: string }[];
  canApply: boolean;
}
export interface CalendarInteractionResult {
  operationId: string;
  item: Task | CalendarEvent;
  receipts: CommandResult[];
}
