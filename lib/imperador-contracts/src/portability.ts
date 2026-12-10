import type { ExportFile, Scope } from "./index";

export const EXPORT_MODULES = [
  "projects",
  "tasks",
  "studies",
  "finance",
  "calendar",
  "focus",
  "library",
  "goals",
  "automations",
  "settings",
  "history",
] as const;
export type ExportModule = (typeof EXPORT_MODULES)[number];
export interface PortabilityIssue {
  table?: string;
  key?: string;
  message: string;
}
export interface PortabilityPreview {
  scope: Scope;
  previewToken: string;
  canImport: boolean;
  newRecords: number;
  identicalRecords: number;
  conflicts: PortabilityIssue[];
  errors: PortabilityIssue[];
  warnings: string[];
  tables: Array<{
    table: string;
    newRecords: number;
    identicalRecords: number;
    conflicts: number;
  }>;
}
export interface TrashItem {
  table: string;
  id: string;
  title: string;
  version: number;
  deletedAt: string;
}
export interface TrashPage {
  scope: Scope;
  items: TrashItem[];
  offset: number;
  nextOffset: number | null;
  total: number;
}
export interface TrashRestorePreview {
  scope: Scope;
  item: TrashItem;
  previewToken: string;
  canRestore: boolean;
  problems: string[];
  dependencies: Array<{ table: string; id: string; title: string }>;
  taskEffect?: { id: string; status: string; version: number };
}
export type PortabilityCommand =
  | {
      type: "portability.import";
      scope: Scope;
      file: ExportFile;
      previewToken: string;
    }
  | {
      type: "portability.restore";
      scope: Scope;
      table: string;
      id: string;
      expectedVersion: number;
      previewToken: string;
    };
export type PortabilityEvent = "portability.imported" | "portability.restored";
