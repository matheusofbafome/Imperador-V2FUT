import type {
  PreparationExistingRef,
  PreparationTaskRef,
  ProjectPreparationCommand,
  ProjectPreparationDraft,
  ProjectPreparationReview,
  PreparedReference,
  PreparedSubject,
} from '../../imperador-contracts/src/project-preparation';
import type { Scope } from '../../imperador-contracts/src/index';
import { DomainError, integer, parseId, parseScope, record, text } from './index';
import { requiredDueDate, followupIntervals } from './followups';
import { parseCivilDate, taskPriorities } from './task-planning';
import { parseProjectCreateDetails } from './project-depth';
import { parseTaskDepth } from './task-depth';
import {
  parseReferenceInput,
  parseStudyProgramInput,
  parseStudySubjectInput,
} from './preparation-resources';

const invalid = (message: string): never => {
  throw new DomainError('VALIDATION_ERROR', message);
};
const dummyId = '00000000-0000-4000-8000-000000000001';
const ref = (value: unknown): string =>
  typeof value === 'string' &&
  /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value) &&
  !['constructor', 'prototype', '__proto__', 'toString', 'valueOf', 'hasOwnProperty'].includes(
    value,
  )
    ? value
    : invalid('Identifique cada item do rascunho com uma referência local válida.');
const nullableRef = (value: unknown) => (value === null ? null : ref(value));
function list<T>(value: unknown, maximum: number, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > maximum)
    invalid(`A preparação aceita até ${maximum} itens nesta lista.`);
  return (value as unknown[]).map(parse);
}
function choice<T extends string>(value: unknown, choices: readonly T[], name: string): T {
  return typeof value === 'string' && choices.includes(value as T)
    ? (value as T)
    : invalid(`${name} inválido.`);
}
function existing(value: unknown): PreparationExistingRef {
  const raw = record(value, ['id', 'expectedVersion']);
  return { id: parseId(raw.id), expectedVersion: integer(raw.expectedVersion, 'Versão', 1) };
}
function taskRef(value: unknown): PreparationTaskRef {
  if (value && typeof value === 'object' && Object.hasOwn(value, 'clientRef'))
    return { clientRef: ref(record(value, ['clientRef']).clientRef) };
  return existing(value);
}
function selectedSubject(value: unknown): PreparedSubject {
  const v = record(value, ['clientRef', 'kind'], ['input', 'existing']);
  if (v.kind === 'new') {
    record(v, ['clientRef', 'kind', 'input']);
    return { clientRef: ref(v.clientRef), kind: 'new', input: parseStudySubjectInput(v.input) };
  }
  if (v.kind === 'existing') {
    record(v, ['clientRef', 'kind', 'existing']);
    return { clientRef: ref(v.clientRef), kind: 'existing', existing: existing(v.existing) };
  }
  return invalid('Escolha uma matéria existente ou crie uma nova.');
}
function selectedReference(value: unknown): PreparedReference {
  const v = record(value, ['clientRef', 'kind', 'targets'], ['input', 'existing']);
  const targets = list(v.targets, 100, (value) => {
    const t = record(value, ['type', 'clientRef']);
    const type = choice(
      t.type,
      ['project', 'task', 'milestone', 'subject', 'program'] as const,
      'Destino da referência',
    );
    const clientRef = nullableRef(t.clientRef);
    if ((type === 'project') !== (clientRef === null))
      invalid('O projeto usa destino vazio; os demais destinos exigem uma referência local.');
    return { type, clientRef };
  });
  if (
    !targets.length ||
    new Set(targets.map((t) => `${t.type}:${t.clientRef}`)).size !== targets.length
  )
    invalid('Selecione destinos distintos para cada referência.');
  if (v.kind === 'new') {
    record(v, ['clientRef', 'kind', 'targets', 'input']);
    return {
      clientRef: ref(v.clientRef),
      kind: 'new',
      input: parseReferenceInput(v.input),
      targets,
    };
  }
  if (v.kind === 'existing') {
    record(v, ['clientRef', 'kind', 'targets', 'existing']);
    return {
      clientRef: ref(v.clientRef),
      kind: 'existing',
      existing: existing(v.existing),
      targets,
    };
  }
  return invalid('Escolha uma referência existente ou crie uma nova.');
}
export function parseProjectPreparationDraft(
  value: unknown,
  scope: Scope,
): ProjectPreparationDraft {
  let bytes: number;
  try {
    bytes = new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return invalid('O rascunho precisa ser serializável.');
  }
  if (bytes > 240_000)
    invalid('O rascunho excedeu 240.000 bytes. Reduza os itens ou trechos de referência.');
  const raw = record(value, [
    'project',
    'stages',
    'milestones',
    'template',
    'tasks',
    'followups',
    'relations',
    'references',
    'subjects',
    'studyPrograms',
  ]);
  const p = record(raw.project, ['name'], ['outcome', 'details']);
  const project = {
    name: text(p.name, 'Nome do projeto', 120, true, false),
    outcome: p.outcome === undefined ? '' : text(p.outcome, 'Resultado desejado', 2000, false),
    ...(p.details === undefined ? {} : { details: parseProjectCreateDetails(p.details) }),
  };
  const stages = list(raw.stages, 100, (value) => {
    const s = record(value, ['clientRef', 'name']);
    return { clientRef: ref(s.clientRef), name: text(s.name, 'Etapa', 120, true, false) };
  });
  const milestones = list(raw.milestones, 100, (value) => {
    const m = record(value, ['clientRef', 'title', 'criteria', 'dueDate']);
    return {
      clientRef: ref(m.clientRef),
      title: text(m.title, 'Marco', 180, true, false),
      criteria: text(m.criteria, 'Critério', 2000, false),
      dueDate: parseCivilDate(m.dueDate),
    };
  });
  let template: ProjectPreparationDraft['template'] = null;
  if (raw.template !== null) {
    const t = record(raw.template, ['sourceProject', 'stages', 'milestones']);
    const selection = (value: unknown) => {
      const s = record(value, ['clientRef', 'sourceId']);
      return { clientRef: ref(s.clientRef), sourceId: parseId(s.sourceId) };
    };
    template = {
      sourceProject: existing(t.sourceProject),
      stages: list(t.stages, 100, selection),
      milestones: list(t.milestones, 100, selection),
    };
    if (!template.stages.length && !template.milestones.length)
      invalid('Escolha ao menos uma etapa ou um marco do molde.');
    for (const rows of [template.stages, template.milestones])
      if (new Set(rows.map((s) => s.sourceId)).size !== rows.length)
        invalid('Não selecione o mesmo item do molde duas vezes.');
  }
  const tasks = list(raw.tasks, 100, (value) => {
    const t = record(value, [
      'clientRef',
      'title',
      'stageRef',
      'dueDate',
      'priority',
      'estimateMinutes',
      'parentRef',
      'dependencies',
      'checklist',
      'planning',
      'subjectRef',
    ]);
    const planning = parseTaskDepth({
      type: 'task.details',
      scope,
      taskId: dummyId,
      expectedVersion: 1,
      ...record(t.planning, [
        'dueKind',
        'dueSource',
        'dueTime',
        'plannedDate',
        'plannedTime',
        'planningFlexible',
        'restDayException',
      ]),
    });
    if (!planning || planning.type !== 'task.details') return invalid('Planejamento inválido.');
    const {
      type: _type,
      scope: _scope,
      taskId: _taskId,
      expectedVersion: _version,
      ...details
    } = planning;
    const estimateMinutes =
      t.estimateMinutes === null ? null : integer(t.estimateMinutes, 'Estimativa', 1);
    if (estimateMinutes !== null && estimateMinutes > 10080)
      invalid('A estimativa aceita até 10.080 minutos.');
    const dependencies = list(t.dependencies, 100, taskRef);
    if (
      new Set(
        dependencies.map((d) => ('clientRef' in d ? `draft:${d.clientRef}` : `saved:${d.id}`)),
      ).size !== dependencies.length
    )
      invalid('Não repita dependências.');
    return {
      clientRef: ref(t.clientRef),
      title: text(t.title, 'Tarefa', 180, true, false),
      stageRef: nullableRef(t.stageRef),
      dueDate: parseCivilDate(t.dueDate),
      priority: choice(t.priority, taskPriorities, 'Prioridade'),
      estimateMinutes,
      parentRef: nullableRef(t.parentRef),
      dependencies,
      checklist: list(t.checklist, 100, (value) => {
        const c = record(value, ['clientRef', 'text', 'subtaskRef'], ['required']);
        if (c.required !== undefined && typeof c.required !== 'boolean') invalid('A obrigatoriedade do item deve ser verdadeira ou falsa.');
        return {
          clientRef: ref(c.clientRef),
          text: text(c.text, 'Item', 300, true, false),
          subtaskRef: nullableRef(c.subtaskRef),
          ...(c.required === undefined ? {} : { required: c.required as boolean }),
        };
      }),
      planning: details,
      subjectRef: nullableRef(t.subjectRef),
    };
  });
  const followups = list(raw.followups, 100, (value) => {
    const f = record(value, [
      'clientRef',
      'title',
      'intervalDays',
      'nextCheckDate',
      'externalDueDate',
    ]);
    if (!followupIntervals.includes(f.intervalDays as never))
      invalid('Escolha acompanhamento a cada 3, 5, 7, 15 ou 30 dias.');
    return {
      clientRef: ref(f.clientRef),
      title: text(f.title, 'Acompanhamento', 180, true, false),
      intervalDays: f.intervalDays as 3 | 5 | 7 | 15 | 30,
      nextCheckDate: requiredDueDate(f.nextCheckDate),
      externalDueDate: parseCivilDate(f.externalDueDate),
    };
  });
  const relations = list(raw.relations, 100, (value) => {
    const r = record(value, ['clientRef', 'project', 'direction', 'type']);
    return {
      clientRef: ref(r.clientRef),
      project: existing(r.project),
      direction: choice(r.direction, ['outgoing', 'incoming'] as const, 'Direção'),
      type: choice(r.type, ['depends_on', 'parent_of', 'related_to'] as const, 'Relação'),
    };
  });
  const references = list(raw.references, 100, selectedReference);
  const subjects = list(raw.subjects, 100, selectedSubject);
  const studyPrograms = list(raw.studyPrograms, 100, (value) => {
    const s = record(value, [
      'clientRef',
      'title',
      'subjectRef',
      'stageRef',
      'goal',
      'startDate',
      'endDate',
      'weekdays',
      'minutes',
      'time',
    ]);
    const {
      subjectId: _subject,
      projectId: _project,
      stageId: _stage,
      ...input
    } = parseStudyProgramInput({
      title: s.title,
      subjectId: dummyId,
      projectId: dummyId,
      stageId: null,
      goal: s.goal,
      startDate: s.startDate,
      endDate: s.endDate,
      weekdays: s.weekdays,
      minutes: s.minutes,
      time: s.time,
    });
    return {
      clientRef: ref(s.clientRef),
      ...input,
      subjectRef: ref(s.subjectRef),
      stageRef: nullableRef(s.stageRef),
    };
  });
  if (
    scope !== 'pessoal' &&
    (subjects.length || studyPrograms.length || tasks.some((t) => t.subjectRef))
  )
    invalid('Matérias e práticas de estudo pertencem ao âmbito pessoal.');
  const draft = {
    project,
    stages,
    milestones,
    template,
    tasks,
    followups,
    relations,
    references,
    subjects,
    studyPrograms,
  };
  assertPreparationReferences(draft);
  return draft;
}
/** Close the whole local graph before any database operation. */
export function assertPreparationReferences(draft: ProjectPreparationDraft): void {
  const categories: Record<string, string[]> = {
    stage: [...draft.stages, ...(draft.template?.stages ?? [])].map((s) => s.clientRef),
    milestone: [...draft.milestones, ...(draft.template?.milestones ?? [])].map((s) => s.clientRef),
    task: draft.tasks.map((s) => s.clientRef),
    followup: draft.followups.map((s) => s.clientRef),
    relation: draft.relations.map((s) => s.clientRef),
    reference: draft.references.map((s) => s.clientRef),
    subject: draft.subjects.map((s) => s.clientRef),
    program: draft.studyPrograms.map((s) => s.clientRef),
    checklist: draft.tasks.flatMap((t) => t.checklist.map((c) => c.clientRef)),
  };
  const all = Object.values(categories).flat();
  if (all.length > 600) invalid('Divida esta preparação em até 600 itens.');
  if (new Set(all).size !== all.length)
    invalid('Cada item da preparação precisa de uma referência local exclusiva.');
  const assertReference = (kind: string, value: string | null) => {
    if (value !== null && !categories[kind].includes(value))
      invalid(`O vínculo ${value} não corresponde a ${kind} deste rascunho.`);
  };
  const usedChecklistSubtasks = new Set<string>();
  for (const task of draft.tasks) {
    assertReference('stage', task.stageRef);
    assertReference('task', task.parentRef);
    assertReference('subject', task.subjectRef);
    for (const dependency of task.dependencies)
      if ('clientRef' in dependency) assertReference('task', dependency.clientRef);
    for (const item of task.checklist)
      if (item.subtaskRef) {
        assertReference('task', item.subtaskRef);
        if (draft.tasks.find((t) => t.clientRef === item.subtaskRef)?.parentRef !== task.clientRef)
          invalid('Um item convertido deve apontar para uma subtarefa direta desta tarefa.');
        if (usedChecklistSubtasks.has(item.subtaskRef))
          invalid('Uma subtarefa só pode representar um item de checklist.');
        usedChecklistSubtasks.add(item.subtaskRef);
      }
  }
  for (const program of draft.studyPrograms) {
    assertReference('stage', program.stageRef);
    assertReference('subject', program.subjectRef);
  }
  for (const reference of draft.references)
    for (const target of reference.targets)
      if (target.type !== 'project') assertReference(target.type, target.clientRef);
  for (const rows of [draft.subjects, draft.references]) {
    const ids = rows.filter((s) => s.kind === 'existing').map((s) => s.existing.id);
    if (new Set(ids).size !== ids.length)
      invalid('Vincule cada registro existente apenas uma vez no rascunho.');
  }
}
export function parseProjectPreparationReview(value: unknown): ProjectPreparationReview {
  const r = record(value, ['revision', 'draftHash', 'reviewDay', 'acknowledgedWarningIds']);
  if (typeof r.draftHash !== 'string' || !/^[a-f0-9]{64}$/.test(r.draftHash))
    invalid('Refaça a prévia antes de confirmar.');
  const acknowledgedWarningIds = list(r.acknowledgedWarningIds, 600, (value) =>
    text(value, 'Aviso reconhecido', 200, true, false),
  ).sort();
  if (new Set(acknowledgedWarningIds).size !== acknowledgedWarningIds.length)
    invalid('Não repita avisos reconhecidos.');
  return {
    revision: integer(r.revision, 'Revisão'),
    draftHash: r.draftHash as string,
    reviewDay: requiredDueDate(r.reviewDay),
    acknowledgedWarningIds,
  };
}
export function parseProjectPreparation(value: unknown): ProjectPreparationCommand | null {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (value as { type?: unknown }).type !== 'project.prepare'
  )
    return null;
  const raw = record(value, ['type', 'scope', 'draft', 'review']),
    scope = parseScope(raw.scope);
  return {
    type: 'project.prepare',
    scope,
    draft: parseProjectPreparationDraft(raw.draft, scope),
    review: parseProjectPreparationReview(raw.review),
  };
}
