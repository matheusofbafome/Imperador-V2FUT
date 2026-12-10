import type {
  PreparedTask,
  PreparedFollowup,
  PreparedStudyProgram,
  ProjectPreparationDraft,
  WorkspaceState,
} from '@imperador/contracts';
import { emptyTaskDetails } from '@imperador/domain';

export type PreparationContent = Omit<ProjectPreparationDraft, 'project'>;
export type PreparationChoice =
  'organization' | 'relations' | 'structure' | 'studies' | 'actions' | 'references';
export type PreparationChoices = Record<PreparationChoice, boolean>;
export type PreparationStep = 'objective' | PreparationChoice | 'review';
export const choiceLabels: Record<PreparationChoice, string> = {
  organization: 'Definir critério e horizonte agora',
  relations: 'Relacionar com outros projetos',
  structure: 'Preparar etapas e marcos',
  studies: 'Vincular a estudos',
  actions: 'Preparar primeiras ações',
  references: 'Vincular referências',
};
export const preparationStepLabels: Record<PreparationStep, string> = {
  objective: 'Um objetivo claro',
  organization: 'Organização do projeto',
  relations: 'Relações',
  structure: 'Etapas e marcos',
  studies: 'Matérias de estudo',
  actions: 'Primeiras ações',
  references: 'Referências',
  review: 'Revisão final',
};
export const choiceOrder: PreparationChoice[] = [
  'organization',
  'relations',
  'structure',
  'studies',
  'actions',
  'references',
];
export const newClientRef = () => `item_${crypto.randomUUID()}`;
export const emptyPreparation = (): PreparationContent => ({
  stages: [],
  milestones: [],
  template: null,
  tasks: [],
  followups: [],
  relations: [],
  references: [],
  subjects: [],
  studyPrograms: [],
});
export const initialChoices = (draft?: ProjectPreparationDraft): PreparationChoices => ({
  organization: draft ? Boolean(draft.project.details) : true,
  relations: Boolean(draft?.relations.length),
  structure: Boolean(draft && (draft.stages.length || draft.milestones.length || draft.template)),
  studies: Boolean(draft?.subjects.length),
  actions: Boolean(
    draft && (draft.tasks.length || draft.followups.length || draft.studyPrograms.length),
  ),
  references: Boolean(draft?.references.length),
});
export function selectedPreparation(
  content: PreparationContent,
  choices: PreparationChoices,
): PreparationContent {
  return {
    stages: choices.structure ? content.stages : [],
    milestones: choices.structure ? content.milestones : [],
    template: choices.structure ? content.template : null,
    relations: choices.relations ? content.relations : [],
    subjects: choices.studies ? content.subjects : [],
    tasks: choices.actions ? content.tasks : [],
    followups: choices.actions ? content.followups : [],
    studyPrograms: choices.actions ? content.studyPrograms : [],
    references: choices.references ? content.references : [],
  };
}
export const initialPreparedTask = (): PreparedTask => {
  const { waitingReason: _waiting, archivedAt: _archived, ...planning } = emptyTaskDetails();
  return {
    clientRef: newClientRef(),
    title: '',
    stageRef: null,
    dueDate: '',
    priority: 'none',
    estimateMinutes: null,
    parentRef: null,
    dependencies: [],
    checklist: [],
    planning,
    subjectRef: null,
  };
};
export const initialPreparedFollowup = (): PreparedFollowup => ({
  clientRef: newClientRef(),
  title: '',
  intervalDays: 3,
  nextCheckDate: '',
  externalDueDate: null,
});
export const initialPreparedProgram = (subjectRef = ''): PreparedStudyProgram => ({
  clientRef: newClientRef(),
  title: '',
  subjectRef,
  stageRef: null,
  goal: '',
  startDate: '',
  endDate: null,
  weekdays: [1, 2, 3, 4, 5],
  minutes: 0,
  time: null,
});
export function preparationStages(content: PreparationContent, state: WorkspaceState) {
  return [
    ...content.stages.map((stage) => ({
      value: stage.clientRef,
      label: stage.name || 'Etapa sem nome',
    })),
    ...(content.template?.stages ?? []).map((stage) => ({
      value: stage.clientRef,
      label:
        state.stages.find((source) => source.id === stage.sourceId)?.name ??
        'Etapa de origem indisponível',
    })),
  ];
}
export function preparationSubjects(content: PreparationContent, state: WorkspaceState) {
  return content.subjects.map((subject) => ({
    value: subject.clientRef,
    label:
      subject.kind === 'new'
        ? subject.input.name || 'Matéria sem nome'
        : (state.subjects?.find((source) => source.id === subject.existing.id)?.name ??
          'Matéria indisponível'),
  }));
}
