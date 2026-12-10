import type {
  OperationSource,
  Project,
  ProjectMilestone,
  ProjectReview,
  ProjectStage,
  ReviewMeasure,
  Scope,
  Task,
  TaskActivity,
} from "./index";
export type ProjectNoteKind =
  "idea" | "hypothesis" | "research" | "decision" | "mcp";
export interface ProjectNoteDefinition {
  kind: ProjectNoteKind;
  title: string;
  body: string;
}
export interface ProjectNote extends ProjectNoteDefinition {
  id: string;
  scope: Scope;
  projectId: string;
  version: number;
  archivedAt: string | null;
  source: OperationSource;
  createdAt: string;
  updatedAt: string;
  converted: { type: "task" | "stage" | "milestone"; id: string } | null;
}
export interface ProjectDevelopmentAccess {
  read: boolean;
  write: boolean;
  version: number;
  updatedAt: string | null;
}
export interface ProjectDevelopment {
  project: Pick<Project, "id" | "scope" | "name">;
  notes: ProjectNote[];
  access: ProjectDevelopmentAccess;
  overview: null | {
    project: Project;
    review: ProjectReview;
    tasks: Task[];
    stages: ProjectStage[];
    milestones: ProjectMilestone[];
    activities: TaskActivity[];
    period: { from: string; to: string };
    focus: ReviewMeasure;
    study: ReviewMeasure;
    studyConfirmed: ReviewMeasure;
  };
}
export type ProjectDevelopmentCommand =
  | {
      type: "projectNote.save";
      scope: Scope;
      projectId: string;
      id: string | null;
      expectedVersion: number;
      definition: ProjectNoteDefinition;
    }
  | {
      type: "projectNote.archive";
      scope: Scope;
      projectId: string;
      id: string;
      expectedVersion: number;
      archived: boolean;
    }
  | {
      type: "projectNote.convert";
      scope: Scope;
      projectId: string;
      id: string;
      expectedVersion: number;
      projectVersion: number;
      confirmed: boolean;
      target: "task" | "stage" | "milestone";
      title: string;
      criteria: string;
    }
  | {
      type: "projectDevelopment.access";
      scope: Scope;
      projectId: string;
      expectedVersion: number;
      read: boolean;
      write: boolean;
      confirmed: boolean;
    };
export type ProjectDevelopmentEvent =
  | "projectNote.saved"
  | "projectNote.archived"
  | "projectNote.restored"
  | "projectNote.converted"
  | "projectDevelopment.access_changed";
