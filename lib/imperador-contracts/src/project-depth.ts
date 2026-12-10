import type { ProjectMilestone, ProjectStage, Scope, TaskPriority } from './index';

export type ProjectLifecycle = 'planned' | 'active' | 'paused' | 'abandoned' | 'completed';
export type ProjectTargetPrecision = 'none' | 'day' | 'month' | 'year';
export type ProjectRelationType = 'depends_on' | 'parent_of' | 'related_to';
export type ProjectRelationStrength = 'required' | 'recommended';
export interface ProjectDetails {
  criteria: string;
  description: string;
  lifecycle: ProjectLifecycle;
  targetPrecision: ProjectTargetPrecision;
  targetValue: string | null;
  archivedAt: string | null;
}
export type ProjectCreateDetails = Omit<ProjectDetails, 'archivedAt' | 'lifecycle'> & {
  lifecycle: Exclude<ProjectLifecycle, 'completed'>;
};
export interface ProjectRelation {
  id: string;
  scope: Scope;
  fromProjectId: string;
  toProjectId: string;
  type: ProjectRelationType;
  strength: ProjectRelationStrength;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface ProjectPending {
  tasks: number;
  milestones: number;
  dependencies: number;
}
export interface ProjectCompletion {
  id: string;
  projectId: string;
  scope: Scope;
  criteria: string;
  evidence: string;
  /** PRO-03: 'simple' dispensa critério e evidência. */
  mode?: 'simple' | 'formal';
  pending: ProjectPending;
  confirmedAt: string;
  recordedRevision: number;
  /** Explicit per-item decisions recorded at completion; empty for legacy global acknowledgement. */
  decisions?: ProjectCompletionDecision[];
}
export type ProjectTaskDecision = 'complete' | 'move' | 'archive' | 'keep';
export type ProjectMilestoneDecision = 'achieve' | 'keep';
/**
 * One decision per pending task/milestone. `move` uses targetProjectId (null = tarefa avulsa);
 * `keep` requires a justification in `note`; `achieve` uses `note` (or the project evidence) as evidence.
 */
export type ProjectCompletionDecision =
  | {
      kind: 'task';
      id: string;
      action: ProjectTaskDecision;
      targetProjectId: string | null;
      note: string;
    }
  | {
      kind: 'milestone';
      id: string;
      action: ProjectMilestoneDecision;
      targetProjectId: null;
      note: string;
    };
export interface ProjectTemplateStage {
  key: string;
  name: string;
}
export interface ProjectTemplateMilestone {
  title: string;
  criteria: string;
  /** Days after the start date; null keeps the milestone without date. */
  dueOffsetDays: number | null;
}
export interface ProjectTemplateTask {
  title: string;
  stageKey: string | null;
  dueOffsetDays: number | null;
  priority: TaskPriority;
  estimateMinutes: number | null;
  /** Text-only entries remain readable for templates saved before V2. */
  checklist: Array<string | { text: string; required: boolean; subtaskIndex: number | null }>;
  /** PRO-06: posição (na lista de tarefas do molde) da tarefa principal e dos pré-requisitos. */
  parentIndex?: number | null;
  dependsOn?: number[];
}
export interface ProjectTemplateFollowup {
  title: string;
  intervalDays: 3 | 5 | 7 | 15 | 30;
  /** Dias a partir da data de início do novo projeto até a primeira checagem. */
  startOffsetDays: number;
}
export interface ProjectTemplateContent {
  outcome: string;
  criteria: string;
  description: string;
  stages: ProjectTemplateStage[];
  milestones: ProjectTemplateMilestone[];
  tasks: ProjectTemplateTask[];
  /** PRO-06: regras de acompanhamento ativas; nenhuma checagem realizada é copiada. */
  followups?: ProjectTemplateFollowup[];
}
export interface ProjectTemplate {
  id: string;
  scope: Scope;
  name: string;
  description: string;
  sourceProjectId: string | null;
  content: ProjectTemplateContent;
  version: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  criticalPath: ProjectTemplateCriticalPath;
}
export type ProjectTemplateCriticalPath =
  | { status: 'available'; durationMinutes: number; taskIndexes: number[]; explanation: string }
  | { status: 'unavailable'; reason: 'no_tasks' | 'missing_estimates' | 'summary_tasks'; missingTaskIndexes: number[]; explanation: string };
export interface ProjectTemplateDraftInput {
  name: string;
  outcome?: string;
  startDate: string;
}
export interface ProjectDeletionImpact {
  tasks: number;
  subtasks: number;
  taskDependencies: number;
  milestones: number;
  stages: number;
  references: number;
  followups: number;
  relations: number;
  sessions: number;
  history: number;
  /** Há progresso/evidência: a exclusão é recusada e o caminho é concluir ou arquivar. */
  hasProgress: boolean;
}
export interface ProjectReview {
  projectId: string;
  projectVersion: number;
  revision: number;
  criteria: string;
  lifecycle: ProjectLifecycle;
  archivedAt: string | null;
  pending: ProjectPending;
  tasks: Array<{ id: string; title: string; status: string }>;
  milestones: Array<{ id: string; title: string }>;
  dependencies: Array<{
    id: string;
    name: string;
    lifecycle: ProjectLifecycle;
    archivedAt: string | null;
  }>;
  dependents: Array<{ relationId: string; projectId: string; name: string }>;
  /** PRO-04: o que uma exclusão estrutural atingiria; só leitura. */
  impact?: ProjectDeletionImpact;
  completion: ProjectCompletion | null;
  targetBoundary: string | null;
  outsideTarget: Array<{ kind: 'task' | 'milestone'; id: string; title: string; dueDate: string }>;
  continuing: {
    studyPrograms: Array<{ id: string; title: string; status: 'active' | 'paused' }>;
    followups: Array<{ id: string; title: string; status: 'active' | 'paused' }>;
    curricula: Array<{ id: string; title: string; pendingActivities: number }>;
  };
}
export interface ProjectStructurePreview {
  sourceProjectId: string;
  sourceName: string;
  revision: number;
  stages: ProjectStage[];
  milestones: ProjectMilestone[];
}
type ProjectVersion = { scope: Scope; projectId: string; expectedVersion: number };
export type ProjectDepthCommand =
  | (ProjectVersion &
      ProjectCreateDetails & {
        type: 'project.configure';
      })
  | (ProjectVersion & {
      type: 'project.complete';
      reviewRevision: number;
      /** PRO-03: conclusão simples (observação opcional, sem critério). Padrão: formal. */
      simple?: boolean;
      /** PRO-03: mesma decisão para todas as pendências de tarefas/marcos, sem justificativa individual. */
      bulkDecision?: { action: 'complete' | 'archive' | 'keep'; note: string };
      criteriaChecked: boolean;
      evidence: string;
      acknowledgePending: boolean;
      /** Optional: when present it must cover every pending task and milestone. */
      decisions?: ProjectCompletionDecision[];
    })
  | (ProjectVersion & { type: 'project.reopen' })
  | (ProjectVersion & { type: 'project.restore'; reviewRevision?: number })
  | (ProjectVersion & { type: 'projectTemplate.save'; name: string; description: string })
  | { type: 'projectTemplate.delete'; scope: Scope; templateId: string; expectedVersion: number }
  | { type: 'projectTemplate.update'; scope: Scope; templateId: string; expectedVersion: number; name: string; description: string; content: ProjectTemplateContent }
  | { type: 'projectTemplate.archive'; scope: Scope; templateId: string; expectedVersion: number }
  | { type: 'projectTemplate.restore'; scope: Scope; templateId: string; expectedVersion: number }
  | (ProjectVersion & {
      type: 'project.archive';
      reviewRevision: number;
      /** PRO-04: destino das tarefas pendentes. 'keep' (padrão) as suspende com o projeto; 'detach' as torna avulsas; 'archive' as arquiva. */
      taskHandling?: 'keep' | 'detach' | 'archive';
    })
  | (ProjectVersion & {
      type: 'project.relation.create';
      toProjectId: string;
      relationType: ProjectRelationType;
      /** PRO-05: só vale para depends_on; padrão 'required'. 'recommended' não bloqueia. */
      strength?: ProjectRelationStrength;
    })
  | { type: 'project.relation.delete'; scope: Scope; relationId: string; expectedVersion: number }
  | (ProjectVersion & {
      type: 'project.structure.apply';
      sourceProjectId: string;
      reviewRevision: number;
      stageIds: string[];
      milestoneIds: string[];
    });
export type ProjectDepthEvent =
  | 'project.configured'
  | 'project.completed'
  | 'project.reopened'
  | 'project.archived'
  | 'project.restored'
  | 'project.relation_created'
  | 'project.relation_deleted'
  | 'project.structure_applied'
  | 'projectTemplate.saved'
  | 'projectTemplate.updated'
  | 'projectTemplate.archived'
  | 'projectTemplate.restored'
  | 'projectTemplate.deleted';
