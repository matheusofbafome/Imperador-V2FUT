import type { Project, WorkspaceState } from '@imperador/contracts';

/** Read-only projection; the API still validates every execution transition. */
export function projectPrerequisites(
  projectId: string | null,
  state: Pick<WorkspaceState, 'projects' | 'relations'>,
): Project[] {
  if (!projectId) return [];
  const targets = new Set(
    (state.relations ?? [])
      .filter((relation) => relation.fromProjectId === projectId && relation.type === 'depends_on')
      .map((relation) => relation.toProjectId),
  );
  return state.projects.filter(
    (project) =>
      targets.has(project.id) && (project.lifecycle !== 'completed' || Boolean(project.archivedAt)),
  );
}
