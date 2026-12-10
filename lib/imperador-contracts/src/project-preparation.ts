import type {
  FollowupInterval,
  ProjectCreateDetails,
  ProjectRelationType,
  Scope,
  TaskDetails,
  TaskPriority,
} from './index';
import type { ReferenceInput, ReferenceTarget, StudySubjectInput } from './preparation-resources';

/** Local draft names never become database identifiers. They are unique within one preparation. */
export type PreparationClientRef = string;
export interface PreparationExistingRef {
  id: string;
  expectedVersion: number;
}
export type PreparationTaskRef = { clientRef: PreparationClientRef } | PreparationExistingRef;
export interface PreparedStage {
  clientRef: PreparationClientRef;
  name: string;
}
export interface PreparedMilestone {
  clientRef: PreparationClientRef;
  title: string;
  criteria: string;
  dueDate: string | null;
}
export interface PreparedTemplateSelection {
  sourceProject: PreparationExistingRef;
  stages: Array<{ clientRef: PreparationClientRef; sourceId: string }>;
  milestones: Array<{ clientRef: PreparationClientRef; sourceId: string }>;
}
export interface PreparedChecklistItem {
  clientRef: PreparationClientRef;
  text: string;
  subtaskRef: PreparationClientRef | null;
  required?: boolean;
}
export interface PreparedTask {
  clientRef: PreparationClientRef;
  title: string;
  stageRef: PreparationClientRef | null;
  dueDate: string | null;
  priority: TaskPriority;
  estimateMinutes: number | null;
  parentRef: PreparationClientRef | null;
  dependencies: PreparationTaskRef[];
  checklist: PreparedChecklistItem[];
  planning: Omit<TaskDetails, 'waitingReason' | 'archivedAt'>;
  subjectRef: PreparationClientRef | null;
}
export interface PreparedFollowup {
  clientRef: PreparationClientRef;
  title: string;
  intervalDays: FollowupInterval;
  nextCheckDate: string;
  externalDueDate: string | null;
}
export interface PreparedRelation {
  clientRef: PreparationClientRef;
  project: PreparationExistingRef;
  direction: 'outgoing' | 'incoming';
  type: ProjectRelationType;
}
export type PreparedSubject =
  | { clientRef: PreparationClientRef; kind: 'new'; input: StudySubjectInput }
  | { clientRef: PreparationClientRef; kind: 'existing'; existing: PreparationExistingRef };
export type PreparedReference = (
  | { clientRef: PreparationClientRef; kind: 'new'; input: ReferenceInput }
  | { clientRef: PreparationClientRef; kind: 'existing'; existing: PreparationExistingRef }
) & {
  /** null identifies the new project; other targets must name a compatible draft item. */
  targets: Array<{ type: ReferenceTarget; clientRef: PreparationClientRef | null }>;
};
export interface PreparedStudyProgram {
  clientRef: PreparationClientRef;
  title: string;
  subjectRef: PreparationClientRef;
  stageRef: PreparationClientRef | null;
  goal: string;
  startDate: string;
  endDate: string | null;
  weekdays: number[];
  minutes: number;
  time: string | null;
}
export interface ProjectPreparationDraft {
  project: { name: string; outcome: string; details?: ProjectCreateDetails };
  stages: PreparedStage[];
  milestones: PreparedMilestone[];
  template: PreparedTemplateSelection | null;
  tasks: PreparedTask[];
  followups: PreparedFollowup[];
  relations: PreparedRelation[];
  references: PreparedReference[];
  subjects: PreparedSubject[];
  studyPrograms: PreparedStudyProgram[];
}
export interface ProjectPreparationIssue {
  id: string;
  code: string;
  message: string;
  clientRef: PreparationClientRef | null;
}
export interface ProjectPreparationCounts {
  projects: number;
  stages: number;
  milestones: number;
  tasks: number;
  checklist: number;
  followups: number;
  relations: number;
  newReferences: number;
  linkedReferences: number;
  newSubjects: number;
  linkedSubjects: number;
  studyPrograms: number;
}
export interface ProjectPreparationPreview {
  revision: number;
  draftHash: string;
  /** Civil day is part of the reviewed snapshot; confirmation across midnight requires review. */
  reviewDay: string;
  counts: ProjectPreparationCounts;
  warnings: ProjectPreparationIssue[];
  conflicts: ProjectPreparationIssue[];
  firstAction: { clientRef: string; title: string; dueDate: string } | null;
  occurrences: Array<{
    clientRef: string;
    kind: 'followup' | 'studyProgram';
    dueDate: string | null;
    title: string;
  }>;
}
export interface ProjectPreparationReview {
  revision: number;
  draftHash: string;
  reviewDay: string;
  acknowledgedWarningIds: string[];
}
export interface ProjectPreparationCommand {
  type: 'project.prepare';
  scope: Scope;
  draft: ProjectPreparationDraft;
  review: ProjectPreparationReview;
}
export interface ProjectPreparationIds {
  projectId: string;
  stages: Record<string, string>;
  milestones: Record<string, string>;
  tasks: Record<string, string>;
  checklist: Record<string, string>;
  followups: Record<string, string>;
  followupTasks: Record<string, string>;
  relations: Record<string, string>;
  references: Record<string, string>;
  subjects: Record<string, string>;
  studyPrograms: Record<string, string>;
  studyProgramTasks: Record<string, string>;
  firstTaskId: string | null;
}
