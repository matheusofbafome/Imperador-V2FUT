import type { CommandResult, WorkspaceState } from '@imperador/contracts';

export type RecoveredCommand = CommandResult & { returnTo?: string };

/** Local navigation metadata never becomes an API command or an arbitrary URL. */
export function isRecordDestination(value: unknown): value is string {
  if (
    typeof value === 'string' &&
    /^\/(?:conhecimento\/(?:biblioteca|documentos)|estudos\/(?:materias|programas|materiais|curriculos|sessoes|avaliacoes|revisoes))(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?$/i.test(
      value,
    )
  )
    return true;
  return (
    typeof value === 'string' &&
    /^\/(?:(?:projetos|tarefas(?:\/acompanhamentos)?)(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?|(?:etapas|marcos|referencias|materias|programas)\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(
      value,
    )
  );
}

export function commandDestination(result: RecoveredCommand, state: WorkspaceState | null): string {
  if (isRecordDestination(result.returnTo)) return result.returnTo;
  const { commandType: type, entityId } = result.receipt;
  if (type.startsWith('knowledge.'))
    return type === 'knowledge.sync.apply'
      ? '/conhecimento/biblioteca'
      : `/conhecimento/biblioteca/${entityId}`;
  if (type.startsWith('studyMaterial.'))
    return type.endsWith('.delete') ? '/estudos/materiais' : `/estudos/materiais/${entityId}`;
  if (type.startsWith('studyCurriculum.') || type === 'studyActivity.report')
    return '/estudos/curriculos';
  if (type.startsWith('studySession.')) return `/estudos/sessoes/${entityId}`;
  if (type.startsWith('studyEvaluation.')) return `/estudos/avaliacoes/${entityId}`;
  if (type.startsWith('studyReview.')) return `/estudos/revisoes/${entityId}`;
  if (
    type.startsWith('reference.') ||
    type.startsWith('subject.') ||
    type.startsWith('studyProgram.')
  )
    return type.endsWith('.delete')
      ? '/projetos'
      : `/${type.startsWith('reference.') ? 'referencias' : type.startsWith('subject.') ? 'materias' : 'programas'}/${entityId}`;
  if (type.startsWith('health')) return '/saude';
  if (type.startsWith('focus')) return '/foco';
  if (type.startsWith('routine')) return '/rotina';
  if (type.startsWith('finance')) return '/financeiro';
  if (type === 'schedulingPolicy.save') return '/configuracoes/descanso-e-capacidade';
  if (type === 'dayPlan.schedule') return '/planejar-dia';
  if (type.startsWith('calendarEvent.') || type === 'calendarImport.ics') return '/calendario';
  if (type.startsWith('dayPlan.')) return '/replanejar';
  if (type.startsWith('view.') || type === 'task.batch' || type === 'task.batch.undo')
    return '/tarefas';
  if (type.startsWith('project.relation.'))
    return result.event.projectId ? `/projetos/${result.event.projectId}` : '/projetos';
  if (type.startsWith('stage.') || type.startsWith('milestone.'))
    return type.endsWith('.delete')
      ? result.event.projectId
        ? `/projetos/${result.event.projectId}`
        : '/projetos'
      : `/${type.startsWith('stage.') ? 'etapas' : 'marcos'}/${entityId}`;
  if (type.startsWith('followup.'))
    return type === 'followup.delete'
      ? '/tarefas/acompanhamentos'
      : `/tarefas/acompanhamentos/${entityId}`;
  if (type.startsWith('project.'))
    return type === 'project.delete' || type === 'project.discard' ? '/projetos' : `/projetos/${entityId}`;
  if (type.startsWith('activity.')) {
    const activity = state?.activities.find((item) => item.id === entityId);
    return activity
      ? `/tarefas/${activity.taskId}`
      : state?.projects.some((item) => item.id === result.event.projectId)
        ? `/projetos/${result.event.projectId}`
        : '/tarefas';
  }
  return type === 'task.delete' ? '/tarefas' : `/tarefas/${entityId}`;
}
