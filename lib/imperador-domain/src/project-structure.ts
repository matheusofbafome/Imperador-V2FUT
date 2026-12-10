import type { ProjectMilestone, ProjectStage, Scope } from '@imperador/contracts';
import { DomainError } from './index';

export function assertMilestone(
  milestone: Pick<ProjectMilestone, 'status' | 'criteria' | 'evidence'>,
): void {
  if (milestone.status === 'achieved' && (!milestone.criteria.trim() || !milestone.evidence.trim()))
    throw new DomainError('VALIDATION_ERROR', 'Um marco alcançado exige critério e evidência.');
}
export function assertStageProject(
  stage: Pick<ProjectStage, 'scope' | 'projectId'>,
  scope: Scope,
  projectId: string | null,
): void {
  if (stage.scope !== scope || stage.projectId !== projectId)
    throw new DomainError(
      'DEPENDENCY_CONFLICT',
      'A etapa deve pertencer ao mesmo projeto e âmbito.',
    );
}
