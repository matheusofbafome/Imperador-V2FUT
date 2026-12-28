import type { OperationSource, Scope } from './index';

export type ReferenceKind = 'url' | 'text';
export interface ReferenceInput {
  title: string;
  kind: ReferenceKind;
  locator: string;
  excerpt: string;
  provenance: string;
  atenaAllowed: boolean;
}
export interface Reference extends ReferenceInput {
  id: string;
  scope: Scope;
  version: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export type ReferenceTarget = 'project' | 'task' | 'milestone' | 'subject' | 'program';
export interface ReferenceLink {
  id: string;
  scope: Scope;
  referenceId: string;
  targetType: ReferenceTarget;
  targetId: string;
}
/** Cronograma semanal simples da matéria (L1): dia da semana (0 = domingo … 6 = sábado) e minutos. */
export interface StudyWeeklySlot {
  weekday: number;
  minutes: number;
}
export interface StudySubjectInput {
  name: string;
  objective: string;
  /** Ausente em uma edição preserva o cronograma atual. */
  weeklyPlan?: StudyWeeklySlot[];
  /** EST-04: etiquetas livres e matérias relacionadas (interdisciplinar). Ausente preserva o atual. */
  tags?: string[];
  relatedSubjectIds?: string[];
}
export interface StudySubject extends StudySubjectInput {
  weeklyPlan: StudyWeeklySlot[];
  tags: string[];
  relatedSubjectIds: string[];
  id: string;
  scope: 'pessoal';
  version: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface StudySubjectProject {
  subjectId: string;
  projectId: string;
  scope: 'pessoal';
}
export type StudyProgramStatus = 'active' | 'paused' | 'completed';
/** EST-06/07: pausa/férias do programa (datas civis inclusivas) e política de atraso. */
export interface StudyProgramPause {
  from: string;
  to: string;
  kind: 'pause' | 'vacation';
}
export type StudyOverduePolicy = 'skip' | 'keep' | 'reschedule' | 'redistribute' | 'weekly_only';
export interface StudyProgramInput {
  title: string;
  subjectId: string;
  /** EST-05: projeto é opcional; hábitos de estudo não exigem um projeto artificial. */
  projectId: string | null;
  stageId: string | null;
  goal: string;
  startDate: string;
  endDate: string | null;
  weekdays: number[];
  minutes: number;
  time: string | null;
  /** EST-06: a cada N dias (ignora weekdays), meta semanal de minutos e teto de sessões por semana. */
  intervalDays?: number | null;
  weeklyMinutes?: number | null;
  sessionsPerWeek?: number | null;
  pauses?: StudyProgramPause[];
  /** Exceções: datas específicas sem prática. */
  skipDates?: string[];
  overduePolicy?: StudyOverduePolicy;
}
export interface StudyProgram extends StudyProgramInput {
  intervalDays: number | null;
  weeklyMinutes: number | null;
  sessionsPerWeek: number | null;
  pauses: StudyProgramPause[];
  skipDates: string[];
  overduePolicy: StudyOverduePolicy;
  id: string;
  scope: 'pessoal';
  status: StudyProgramStatus;
  archivedAt: string | null;
  version: number;
  activeTaskId: string | null;
  nextDate: string | null;
  generation: number;
  generationIssue: string | null;
  source: OperationSource;
  createdAt: string;
  updatedAt: string;
}
export interface ResourceTaskDetails {
  studySubjectId: string | null;
  studyProgramId: string | null;
  studyOccurrenceDate: string | null;
}
export interface PreparationResourcesState {
  references: Reference[];
  referenceLinks: ReferenceLink[];
  subjects: StudySubject[];
  subjectProjects: StudySubjectProject[];
  studyPrograms: StudyProgram[];
}
type Base = { scope: Scope };
type RefVersion = Base & { referenceId: string; expectedVersion: number };
type SubjectVersion = Base & { subjectId: string; expectedVersion: number };
type ProgramVersion = Base & { programId: string; expectedVersion: number };
export type PreparationResourceCommand =
  | (Base & ReferenceInput & { type: 'reference.create' })
  | (RefVersion & ReferenceInput & { type: 'reference.update' })
  | (RefVersion & { type: 'reference.archive' | 'reference.restore' | 'reference.delete' })
  | (RefVersion & {
      type: 'reference.link' | 'reference.unlink';
      targetType: ReferenceTarget;
      targetId: string;
    })
  | (Base & StudySubjectInput & { type: 'subject.create' })
  | (SubjectVersion & StudySubjectInput & { type: 'subject.update' })
  | (SubjectVersion & { type: 'subject.archive' | 'subject.restore' })
  | (SubjectVersion & { type: 'subject.delete'; cascade?: boolean })
  | (SubjectVersion & {
      type: 'subject.project.link' | 'subject.project.unlink';
      projectId: string;
    })
  | (Base & StudyProgramInput & { type: 'studyProgram.create' })
  | (ProgramVersion & StudyProgramInput & { type: 'studyProgram.update' })
  | (ProgramVersion & { type: 'studyProgram.state'; status: StudyProgramStatus })
  | (ProgramVersion & {
      type: 'studyProgram.archive' | 'studyProgram.restore' | 'studyProgram.delete';
    })
  | (Base & {
      type: 'task.study';
      taskId: string;
      expectedVersion: number;
      subjectId: string | null;
    });
export type PreparationResourceEvent =
  | 'reference.created'
  | 'reference.updated'
  | 'reference.archived'
  | 'reference.restored'
  | 'reference.deleted'
  | 'reference.linked'
  | 'reference.unlinked'
  | 'subject.created'
  | 'subject.updated'
  | 'subject.archived'
  | 'subject.restored'
  | 'subject.deleted'
  | 'subject.project_linked'
  | 'subject.project_unlinked'
  | 'studyProgram.created'
  | 'studyProgram.updated'
  | 'studyProgram.state_changed'
  | 'studyProgram.archived'
  | 'studyProgram.restored'
  | 'studyProgram.deleted'
  | 'task.study_linked';
