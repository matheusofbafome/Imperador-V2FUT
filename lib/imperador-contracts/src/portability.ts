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
export interface TrashPurgePreview {
  scope: Scope;
  previewToken: string;
  items: Array<{ table: string; id: string; title: string }>;
}
export type DeletionImpactEntity =
  | "task"
  | "project"
  | "subject"
  | "curriculum"
  | "studyActivity";
export interface DeletionImpactItem {
  kind: string;
  label: string;
  count: number;
  effect: "delete" | "unlink";
}
export interface DeletionImpactPreview {
  scope: Scope;
  entity: DeletionImpactEntity;
  id: string;
  title: string;
  version: number;
  canArchive: boolean;
  archived: boolean;
  canDeleteDirect: boolean;
  canDeleteCascade: boolean;
  requiresCascade: boolean;
  requiresNameConfirm: boolean;
  hasHistory: boolean;
  blockers: string[];
  warnings: string[];
  impacts: DeletionImpactItem[];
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
    }
  | {
      type: "portability.purge";
      scope: Scope;
      table: string;
      id: string;
      expectedVersion: number;
    }
  | {
      type: "portability.purgeAll";
      scope: Scope;
      confirm: "ESVAZIAR_LIXEIRA";
      items: Array<{ table: string; id: string }>;
      previewToken: string;
    }
  | {
      type: "portability.purgeAll";
      scope: Scope;
      confirm: "ESVAZIAR_LIXEIRA";
      items?: undefined;
    };
export type PortabilityEvent =
  | "portability.imported"
  | "portability.restored"
  | "portability.purged"
  | "portability.purged_all";
