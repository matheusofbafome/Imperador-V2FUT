/** Stable anchors shared by real controls and the visual tour registry. */
export const tourTargets = {
  portal: 'shell.portal',
  environments: 'shell.environments',
  navigation: 'shell.navigation',
  createProject: 'projects.create',
  projectName: 'project.form.name',
  projectOutcome: 'project.form.outcome',
  projectCriteria: 'project.form.criteria',
  projectNext: 'project.form.next',
  projectReview: 'project.form.review',
  projectPreparation: 'project.form.preparation',
  projectSubmit: 'project.form.submit',
  createLinkedTask: 'project.tasks.create',
  taskTitle: 'task.form.title',
  taskProject: 'task.form.project',
  taskSubmit: 'task.form.submit',
  progressNote: 'task.progress.note',
  progressSubmit: 'task.progress.action',
  completeTask: 'task.complete.action',
  dashboardProgress: 'dashboard.project-progress',
  taskHistory: 'task.history',
} as const;
export type TourTargetId = (typeof tourTargets)[keyof typeof tourTargets];
