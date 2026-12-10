import type { Scope } from './index';

export interface OnboardingState {
  id: string | null;
  scope: Scope;
  tourVersion: 1;
  status: 'not_started' | 'in_progress' | 'paused' | 'completed';
  revision: number;
  invitationDismissed: boolean;
  projectId: string | null;
  taskId: string | null;
  progressOperationId: string | null;
  requiredWorkspaceRevision: number;
  completedAt: string | null;
}
export interface OnboardingActionRequest {
  operationId: string;
  scope: Scope;
  expectedRevision: number;
  action: 'start' | 'pause' | 'resume' | 'defer' | 'finish';
  observedWorkspaceRevision?: number;
}
export interface OnboardingActionResult {
  state: OnboardingState;
  operationId: string;
  replayed: boolean;
}
