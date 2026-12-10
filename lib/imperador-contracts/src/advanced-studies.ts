import type { Scope, StudyEntity, StudyPlanExam } from "./index";

/** Evidence belongs to the existing evaluation; this is not a second question bank or time log. */
export interface StudyQuestionResponse {
  id: string;
  topic: string;
  activityId: string | null;
  prompt: string;
  answer: string;
  expectedAnswer: string;
  /** null = not corrected yet, never counted as a wrong answer or as zero knowledge. */
  correct: boolean | null;
}
export interface StudyExamPreparation {
  /** Additional remaining work, beyond the exercises/reviews already present in the curriculum. */
  practiceMinutes: number | null;
  reviewMinutes: number | null;
}
export interface StudyPathInput {
  subjectId: string;
  title: string;
  /** Ordered references to existing curricula; no copied activities or progress. */
  curriculumIds: string[];
  prerequisiteSubjectIds: string[];
}
export interface StudyPath extends StudyEntity, StudyPathInput {}
export type AdvancedStudiesCommand =
  | ({ type: "studyPath.create"; scope: Scope } & StudyPathInput)
  | ({
      type: "studyPath.update";
      scope: Scope;
      id: string;
      expectedVersion: number;
    } & StudyPathInput)
  | {
      type: "studyPath.archive" | "studyPath.restore";
      scope: Scope;
      id: string;
      expectedVersion: number;
    };
export type AdvancedStudiesEvent =
  | "studyPath.created"
  | "studyPath.updated"
  | "studyPath.archived"
  | "studyPath.restored";
export interface AcademicExamProjection extends StudyPlanExam {
  contentMinutes: number;
  practiceMinutes: number | null;
  reviewMinutes: number | null;
  /** Existing study reservations before the exam, capped by their associated remaining work. */
  reservedMinutes: number;
  freeMinutes: number | null;
  capacityKnown: boolean;
  status: "fits" | "shortage" | "inconclusive";
  reasons: string[];
  alternatives: string[];
}
export interface AcademicSubjectEvidence {
  subjectId: string;
  name: string;
  exposure: { done: number; total: number };
  practice: {
    questions: number;
    correct: number;
    uncorrected: number;
    percent: number | null;
  };
  assessments: { count: number; percent: number | null };
  reviews: { answered: number; again: number; percent: number | null };
  effectiveSeconds: number;
  mastery: {
    percent: number | null;
    rule: "minimum_of_practice_assessment_review";
    reasons: string[];
  };
}
export interface AcademicTopicEvidence {
  subjectId: string;
  topic: string;
  activityId: string | null;
  questions: number;
  correct: number;
  uncorrected: number;
  reinforcement: Array<{
    evaluationId: string;
    questionId: string;
    prompt: string;
    answer: string;
    expectedAnswer: string;
  }>;
}
export interface AdvancedStudiesOverview {
  scope: "pessoal";
  today: string;
  revision: number;
  paths: StudyPath[];
  subjects: AcademicSubjectEvidence[];
  topics: AcademicTopicEvidence[];
  exams: AcademicExamProjection[];
}
