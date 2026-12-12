export type Scope = 'pessoal' | 'profissional';
export type TaskCollection = 'all' | 'standalone' | 'project';
export type TaskView = 'list' | 'kanban' | 'calendar';
export type TaskPriority = 'none' | 'low' | 'normal' | 'high' | 'urgent';
export interface TaskPlan {
  priority: TaskPriority;
  dueDate: string | null;
  estimateMinutes: number | null;
  parentTaskId: string | null;
  dependencyIds: string[];
}
export type TaskStatus = 'inbox' | 'open' | 'in_progress' | 'waiting' | 'completed' | 'cancelled';
export interface Project extends ProjectDetails {
  id: string;
  scope: Scope;
  name: string;
  outcome: string;
  version: number;
  createdAt: string;
  updatedAt?: string;
  position?: number;
}
export interface Task extends TaskPlan, TaskDetails, ResourceTaskDetails {
  stageId: string | null;
  followupId: string | null;
  id: string;
  projectId: string | null;
  scope: Scope;
  title: string;
  status: TaskStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
  position?: number;
}
export interface TaskActivity {
  id: string;
  taskId: string;
  projectId: string | null;
  scope: Scope;
  kind: 'progress' | 'complete';
  note: string;
  createdAt: string;
  updatedAt?: string;
  version?: number;
  source?: OperationSource;
  actorId?: string;
}
export interface WorkspaceState extends PreparationResourcesState {
  relations: ProjectRelation[];
  completions: ProjectCompletion[];
  checklist: TaskChecklistItem[];
  savedViews: TaskSavedView[];
  batches: TaskBatch[];
  recurrences: TaskRecurrence[];
  stages: ProjectStage[];
  milestones: ProjectMilestone[];
  followups: Followup[];
  revision: number;
  projects: Project[];
  tasks: Task[];
  activities: TaskActivity[];
}
export type Command =
  | TreatmentCommand
  | AdvancedStudiesCommand
  | GoalCommand
  | ProjectDevelopmentCommand
  | AutomationCommand
  | PortabilityCommand
  | SettingsCommand
  | HealthCommand
  | FocusCommand
  | RoutineCommand
  | FinanceCommand
  | DayPlanCommand
  | FollowupCheckCommand
  | CalendarEventCommand
  | NoticeCommand
  | KnowledgeCommand
  | StudiesCommand
  | ProjectPreparationCommand
  | PreparationResourceCommand
  | ProjectDepthCommand
  | TaskDepthCommand
  | { type: 'stage.create'; scope: Scope; projectId: string; name: string }
  | { type: 'stage.update'; scope: Scope; stageId: string; expectedVersion: number; name: string }
  | {
      type: 'stage.reorder';
      scope: Scope;
      stageId: string;
      expectedVersion: number;
      position: number;
    }
  | {
      type: 'stage.delete';
      scope: Scope;
      stageId: string;
      expectedVersion: number;
      destinationStageId: string | null;
    }
  | {
      type: 'task.stage';
      scope: Scope;
      taskId: string;
      expectedVersion: number;
      stageId: string | null;
    }
  | {
      type: 'milestone.create';
      scope: Scope;
      projectId: string;
      title: string;
      criteria: string;
      dueDate: string | null;
    }
  | {
      type: 'milestone.update';
      scope: Scope;
      milestoneId: string;
      expectedVersion: number;
      title: string;
      criteria: string;
      dueDate: string | null;
      evidence: string;
      status: 'pending' | 'achieved';
    }
  | { type: 'milestone.delete'; scope: Scope; milestoneId: string; expectedVersion: number }
  | ({ type: 'followup.create'; scope: Scope } & FollowupInput)
  | ({
      type: 'followup.update';
      scope: Scope;
      followupId: string;
      expectedVersion: number;
      status: FollowupStatus;
    } & FollowupInput)
  | { type: 'followup.delete'; scope: Scope; followupId: string; expectedVersion: number }
  | {
      type: 'project.create';
      scope: Scope;
      name: string;
      outcome?: string;
      details?: ProjectCreateDetails;
    }
  | ({
      type: 'task.create';
      scope: Scope;
      projectId: string | null;
      title: string;
      /** L2: dia planejado opcional já na criação (padrão sugerido: o próprio prazo). */
      plannedDate?: string | null;
      /** TAR-02: nasce na Entrada (situação inbox), para processar depois. */
      inbox?: boolean;
    } & Partial<TaskPlan>)
  | ({ type: 'task.configure'; scope: Scope; taskId: string; expectedVersion: number } & TaskPlan)
  | {
      type: 'task.progress';
      scope: Scope;
      taskId: string;
      expectedVersion: number;
      kind: 'progress' | 'complete';
      note: string;
      /** TAR-06: ao concluir, marca os itens pendentes do checklist como feitos. */
      resolveChecklist?: boolean;
    }
  | {
      type: 'project.update';
      scope: Scope;
      projectId: string;
      expectedVersion: number;
      name?: string;
      outcome?: string;
    }
  | { type: 'project.delete'; scope: Scope; projectId: string; expectedVersion: number }
  // L3 / v2.5.1: descarte em cascata; confirmName = nome atual do projeto; allowHistory permite excluir projeto com histórico após aviso explícito.
  | { type: 'project.discard'; scope: Scope; projectId: string; expectedVersion: number; confirmName: string; allowHistory?: boolean }
  | {
      type: 'project.reorder';
      scope: Scope;
      projectId: string;
      expectedVersion: number;
      position: number;
    }
  | { type: 'task.update'; scope: Scope; taskId: string; expectedVersion: number; title: string }
  | { type: 'task.delete'; scope: Scope; taskId: string; expectedVersion: number; cascade?: boolean }
  | { type: 'task.reopen'; scope: Scope; taskId: string; expectedVersion: number }
  | {
      type: 'task.reorder';
      scope: Scope;
      taskId: string;
      expectedVersion: number;
      position: number;
    }
  | {
      type: 'task.move';
      scope: Scope;
      taskId: string;
      expectedVersion: number;
      projectId: string | null;
      position: number;
    }
  | {
      type: 'activity.update';
      scope: Scope;
      activityId: string;
      expectedVersion: number;
      kind?: 'progress' | 'complete';
      note?: string;
    }
  | { type: 'activity.delete'; scope: Scope; activityId: string; expectedVersion: number };
export interface CommandRequest {
  operationId: string;
  command: Command;
  guideRunId?: string;
}
export interface Receipt {
  operationId: string;
  commandType: Command['type'];
  entityId: string;
  revision: number;
  createdAt: string;
  replayed: boolean;
  source?: OperationSource;
  actorId?: string;
  guideRunId?: string;
  activityId?: string;
  preparation?: ProjectPreparationIds;
}
export interface DomainEvent {
  id: string;
  type:
    | SettingsEvent
    | AdvancedStudiesEvent
    | PortabilityEvent
    | TreatmentEvent
    | GoalEvent
    | ProjectDevelopmentEvent
    | AutomationEvent
    | HealthEvent
    | FocusEvent
    | RoutineEvent
    | FinanceEvent
    | DayPlanEvent
    | FollowupCheckEvent
    | CalendarEventEvent
    | NoticeEvent
    | KnowledgeEvent
    | StudiesEvent
    | 'project.prepared'
    | PreparationResourceEvent
    | ProjectDepthEvent
    | TaskDepthEvent
    | 'stage.created'
    | 'stage.updated'
    | 'stage.reordered'
    | 'stage.deleted'
    | 'milestone.created'
    | 'milestone.updated'
    | 'milestone.deleted'
    | 'followup.created'
    | 'followup.updated'
    | 'followup.deleted'
    | 'project.created'
    | 'project.updated'
    | 'project.deleted'
    | 'project.discarded'
    | 'project.reordered'
    | 'task.created'
    | 'task.updated'
    | 'task.deleted'
    | 'task.reordered'
    | 'task.moved'
    | 'task.reopened'
    | 'task.progress_recorded'
    | 'task.completed'
    | 'activity.updated'
    | 'activity.deleted';
  entityId: string;
  projectId: string | null;
  operationId: string;
  revision: number;
  occurredAt: string;
  source?: OperationSource;
  actorId?: string;
}
export interface CommandResult {
  receipt: Receipt;
  event: DomainEvent;
}
export interface ActivityPage {
  items: ActivityEntry[];
  nextCursor: number | null;
  revision: number;
}
export interface ActivityEntry extends DomainEvent {
  record: {
    type: 'project' | 'task' | 'followup' | 'reference' | 'subject' | 'curriculum' | 'session' | 'evaluation' | 'review';
    id: string;
    label: string;
  } | null;
}
export interface LocalSession {
  owner: { id: string; name: string };
  csrfToken: string;
  /** Item 6: 'hosted' somente com V1_MODE=hosted (login humano). */
  mode: 'local' | 'hosted';
}
export interface ApiError {
  code: string;
  message: string;
  /** Campo ou parâmetro específico onde ocorreu o erro, quando aplicável. */
  field?: string;
  /** Operação (rota REST, comando ou ferramenta MCP) associada ao erro. */
  operation?: string;
  /** Indica se a repetição da chamada pode ter sucesso (ex.: indisponibilidade transitória, limite de taxa ou conflito de versão após releitura). */
  retryable?: boolean;
  /** Tempo sugerido de espera em segundos antes de repetir, quando aplicável. */
  retryAfterSeconds?: number;
}
export type OperationSource = 'user' | 'atena' | 'dot';
export interface ProjectStage {
  id: string;
  projectId: string;
  scope: Scope;
  name: string;
  position: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface ProjectMilestone {
  id: string;
  projectId: string;
  scope: Scope;
  title: string;
  criteria: string;
  evidence: string;
  dueDate: string | null;
  status: 'pending' | 'achieved';
  version: number;
  createdAt: string;
  updatedAt: string;
}
export type FollowupStatus = 'active' | 'paused' | 'resolved';
/** ACO-01: qualquer número inteiro de dias (3/5/7/15/30 são só atalhos). */
export type FollowupInterval = number;
export interface FollowupInput {
  title: string;
  projectId: string | null;
  intervalDays: FollowupInterval;
  nextCheckDate: string;
  externalDueDate: string | null;
  /** ACO-01/02 (opcionais na escrita): unidade e valor livres, modo e horário da checagem. */
  intervalUnit?: FollowupUnit;
  intervalValue?: number;
  recurrenceMode?: FollowupMode;
  nextCheckTime?: string | null;
  /** V2: responsável, contato e próximo passo do acompanhamento. */
  responsible?: string;
  contact?: string;
  nextStep?: string;
}
export interface Followup extends FollowupInput {
  id: string;
  scope: Scope;
  status: FollowupStatus;
  version: number;
  lastCheckedDate: string | null;
  activeTaskId: string | null;
  intervalUnit: FollowupUnit;
  intervalValue: number;
  recurrenceMode: FollowupMode;
  nextCheckTime: string | null;
  responsible: string;
  contact: string;
  nextStep: string;
  resolvedDate: string | null;
  pausedReason: string | null;
  createdAt: string;
  updatedAt: string;
}
export * from './time';
export * from './discovery';
export type {
  OnboardingState,
  OnboardingActionRequest,
  OnboardingActionResult,
} from './onboarding';
import type {
  ProjectCreateDetails,
  ProjectDetails,
  ProjectDepthCommand,
  ProjectDepthEvent,
  ProjectRelation,
  ProjectCompletion,
} from './project-depth';
import type {
  TaskDetails,
  TaskDepthCommand,
  TaskDepthEvent,
  TaskChecklistItem,
  TaskSavedView,
  TaskBatch,
  TaskRecurrence,
} from './task-depth';
export * from './project-depth';
export * from './task-depth';
import type { ProjectPreparationCommand, ProjectPreparationIds } from './project-preparation';
import type { PreparationResourceCommand, PreparationResourceEvent, PreparationResourcesState, ResourceTaskDetails } from './preparation-resources';
export * from './project-preparation';
export * from './preparation-resources';
import type { KnowledgeCommand, KnowledgeEvent } from './knowledge';
import type { StudiesCommand, StudiesEvent } from './studies';
import type { DayPlanCommand, DayPlanEvent } from './day-plan';
import type { FollowupCheckCommand, FollowupCheckEvent, FollowupMode, FollowupUnit } from './followups';
export * from './followups';
import type { CalendarEventCommand, CalendarEventEvent } from './calendar-events';
export * from './calendar-events';
import type { NoticeCommand, NoticeEvent } from './notices';
export * from './notices';
import type { FinanceCommand, FinanceEvent } from './finance';
export * from './knowledge';
export * from './studies';
export * from './day-plan';
export * from './finance';
import type { RoutineCommand, RoutineEvent } from './routine';
export * from './routine';
import type { FocusCommand, FocusEvent } from './focus';
export * from './focus';
import type { HealthCommand, HealthEvent } from './health';
export * from './health';
import type { SettingsCommand, SettingsEvent } from './settings';
import type { AdvancedStudiesCommand, AdvancedStudiesEvent } from './advanced-studies';
export * from './advanced-studies';
import type { PortabilityCommand, PortabilityEvent } from './portability';
import type { AutomationCommand, AutomationEvent } from './automations';
import type { GoalCommand, GoalEvent } from './goals';
import type { ProjectDevelopmentCommand, ProjectDevelopmentEvent } from './project-development';
export * from './project-development';
export * from './calendar-interaction';
export * from './goals';
export * from './automations';
export * from './portability';
export * from './settings';
export * from './atena';

import type { TreatmentCommand, TreatmentEvent } from './treatments';
export * from './treatments';
