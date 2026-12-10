// Frente 1 — moldes reutilizáveis de projeto. Regras puras: retrato da estrutura e geração do rascunho
// de preparação. O rascunho só vira registro pela prévia + confirmação de project.prepare.
import type {
  ProjectPreparationDraft,
  ProjectTemplateContent,
  ProjectTemplateDraftInput,
  ProjectTemplateCriticalPath,
  TaskPriority,
} from '@imperador/contracts';
import { DomainError, integer, record, text } from './index';
import { addDays } from './day-plan';
import { assertTaskGraph, parseCivilDate, taskPriorities } from './task-planning';
import { emptyTaskDetails } from './task-depth';

export const TEMPLATE_MAX_ITEMS = 100;
const dayIndex = (day: string) => Math.round(Date.parse(`${day}T12:00:00Z`) / 86_400_000);

export interface TemplateSourceRows {
  outcome: string;
  criteria: string;
  description: string;
  followups?: Array<{ title: string; intervalDays: 3 | 5 | 7 | 15 | 30; nextCheckDate: string }>;
  stages: Array<{ id: string; name: string }>;
  milestones: Array<{ title: string; criteria: string; dueDate: string | null }>;
  tasks: Array<{
    id?: string;
    parentId?: string | null;
    dependsOnIds?: string[];
    title: string;
    stageId: string | null;
    dueDate: string | null;
    priority: TaskPriority;
    estimateMinutes: number | null;
    checklist: Array<string | { text: string; required: boolean; subtaskId: string | null }>;
  }>;
}

/** Due dates become offsets from the earliest dated item, so the template is independent of time. */
export function buildTemplateContent(source: TemplateSourceRows): ProjectTemplateContent {
  if (
    source.stages.length > TEMPLATE_MAX_ITEMS ||
    source.milestones.length > TEMPLATE_MAX_ITEMS ||
    source.tasks.length > TEMPLATE_MAX_ITEMS
  )
    throw new DomainError(
      'VALIDATION_ERROR',
      `Um molde guarda até ${TEMPLATE_MAX_ITEMS} etapas, marcos e tarefas de cada tipo.`,
    );
  const dates = [
    ...source.milestones.map((m) => m.dueDate),
    ...source.tasks.map((t) => t.dueDate),
  ].filter((d): d is string => Boolean(d));
  const base = dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null;
  const offset = (day: string | null) => (day && base ? dayIndex(day) - dayIndex(base) : null);
  const keys = new Map(source.stages.map((stage, index) => [stage.id, `etapa_${index + 1}`]));
  return parseProjectTemplateContent({
    outcome: source.outcome,
    criteria: source.criteria,
    description: source.description,
    stages: source.stages.map((stage) => ({ key: keys.get(stage.id)!, name: stage.name })),
    milestones: source.milestones.map((m) => ({
      title: m.title,
      criteria: m.criteria,
      dueOffsetDays: offset(m.dueDate),
    })),
    followups: (source.followups ?? []).slice(0, TEMPLATE_MAX_ITEMS).map((f) => ({
      title: f.title,
      intervalDays: f.intervalDays,
      startOffsetDays: Math.max(0, base ? dayIndex(f.nextCheckDate) - dayIndex(base) : f.intervalDays),
    })),
    tasks: source.tasks.map((t, _index, all) => ({
      title: t.title,
      stageKey: t.stageId ? (keys.get(t.stageId) ?? null) : null,
      dueOffsetDays: offset(t.dueDate),
      priority: t.priority,
      estimateMinutes: t.estimateMinutes,
      checklist: t.checklist.map((item) => typeof item === 'string' ? item : ({
        text: item.text,
        required: item.required,
        subtaskIndex: item.subtaskId && all.some((task) => task.id === item.subtaskId)
          ? all.findIndex((task) => task.id === item.subtaskId) : null,
      })),
      parentIndex: t.parentId && all.some((o) => o.id === t.parentId) ? all.findIndex((o) => o.id === t.parentId) : null,
      dependsOn: (t.dependsOnIds ?? []).map((id) => all.findIndex((o) => o.id === id)).filter((i) => i >= 0),
    })),
  });
}

const invalid = (message: string): never => { throw new DomainError('VALIDATION_ERROR', message); };
function templateList<T>(value: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > TEMPLATE_MAX_ITEMS)
    return invalid(`Cada lista do modelo aceita até ${TEMPLATE_MAX_ITEMS} itens.`);
  return value.map(parse);
}
const bounded = (value: unknown, label: string, maximum: number, minimum = 0) => {
  const parsed = integer(value, label, minimum);
  return parsed <= maximum ? parsed : invalid(`${label} excede o limite de ${maximum}.`);
};
const localKey = (value: unknown): string =>
  typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(value) &&
  !['constructor', 'prototype', '__proto__', 'toString', 'valueOf', 'hasOwnProperty'].includes(value)
    ? value : invalid('Chave de etapa inválida.');

/** Editing a template never accepts IDs, completion flags or execution history. */
export function parseProjectTemplateContent(value: unknown): ProjectTemplateContent {
  const raw = record(value, ['outcome', 'criteria', 'description', 'stages', 'milestones', 'tasks'], ['followups']);
  const stages = templateList(raw.stages, (value) => {
    const row = record(value, ['key', 'name']);
    return { key: localKey(row.key), name: text(row.name, 'Etapa', 120, true, false) };
  });
  if (new Set(stages.map((s) => s.key)).size !== stages.length) invalid('Não repita chaves de etapas.');
  const content: ProjectTemplateContent = {
    outcome: text(raw.outcome, 'Resultado desejado', 2000, false),
    criteria: text(raw.criteria, 'Critérios', 2000, false),
    description: text(raw.description, 'Contexto', 2000, false),
    stages,
    milestones: templateList(raw.milestones, (value) => {
      const row = record(value, ['title', 'criteria', 'dueOffsetDays']);
      return { title: text(row.title, 'Marco', 180, true, false), criteria: text(row.criteria, 'Critérios', 2000, false),
        dueOffsetDays: row.dueOffsetDays === null ? null : bounded(row.dueOffsetDays, 'Data relativa', 36525) };
    }),
    tasks: templateList(raw.tasks, (value) => {
      const row = record(value, ['title', 'stageKey', 'dueOffsetDays', 'priority', 'estimateMinutes', 'checklist'], ['parentIndex', 'dependsOn']);
      if (!taskPriorities.includes(row.priority as TaskPriority)) invalid('Prioridade inválida.');
      return {
        title: text(row.title, 'Tarefa', 180, true, false),
        stageKey: row.stageKey === null ? null : localKey(row.stageKey),
        dueOffsetDays: row.dueOffsetDays === null ? null : bounded(row.dueOffsetDays, 'Data relativa', 36525),
        priority: row.priority as TaskPriority,
        estimateMinutes: row.estimateMinutes === null ? null : bounded(row.estimateMinutes, 'Estimativa', 10080, 1),
        parentIndex: row.parentIndex == null ? null : bounded(row.parentIndex, 'Tarefa principal', TEMPLATE_MAX_ITEMS - 1),
        dependsOn: templateList(row.dependsOn ?? [], (index) => bounded(index, 'Dependência', TEMPLATE_MAX_ITEMS - 1)),
        checklist: templateList(row.checklist, (value) => {
          if (typeof value === 'string') return text(value, 'Item', 300, true, false);
          const item = record(value, ['text', 'required', 'subtaskIndex']);
          if (typeof item.required !== 'boolean') invalid('Obrigatoriedade do checklist inválida.');
          return { text: text(item.text, 'Item', 300, true, false), required: item.required as boolean,
            subtaskIndex: item.subtaskIndex === null ? null : bounded(item.subtaskIndex, 'Subtarefa', TEMPLATE_MAX_ITEMS - 1) };
        }),
      };
    }),
    followups: templateList(raw.followups ?? [], (value) => {
      const row = record(value, ['title', 'intervalDays', 'startOffsetDays']);
      if (![3, 5, 7, 15, 30].includes(row.intervalDays as number)) invalid('Intervalo de acompanhamento inválido.');
      return { title: text(row.title, 'Acompanhamento', 180, true, false), intervalDays: row.intervalDays as 3 | 5 | 7 | 15 | 30,
        startOffsetDays: bounded(row.startOffsetDays, 'Início relativo', 36525) };
    }),
  };
  if (!content.stages.length && !content.milestones.length && !content.tasks.length)
    invalid('O modelo precisa de uma etapa, marco ou tarefa.');
  if (content.stages.length + content.milestones.length + content.tasks.length + (content.followups?.length ?? 0) +
    content.tasks.reduce((n, t) => n + t.checklist.length, 0) > 600)
    invalid('Divida o modelo em até 600 itens.');
  const converted = new Set<number>();
  for (const [index, task] of content.tasks.entries()) {
    if (task.stageKey !== null && !stages.some((stage) => stage.key === task.stageKey)) invalid('Etapa da tarefa não encontrada no modelo.');
    if (new Set(task.dependsOn).size !== task.dependsOn?.length) invalid('Não repita dependências.');
    for (const item of task.checklist) if (typeof item !== 'string' && item.subtaskIndex !== null) {
      if (content.tasks[item.subtaskIndex]?.parentIndex !== index) invalid('Checklist deve apontar para uma subtarefa direta.');
      if (converted.has(item.subtaskIndex)) invalid('Uma subtarefa representa somente um item de checklist.');
      converted.add(item.subtaskIndex);
    }
  }
  assertTaskGraph(content.tasks.map((task, index) => ({
    id: String(index), scope: 'pessoal', projectId: 'template',
    parentTaskId: task.parentIndex == null ? null : String(task.parentIndex),
    dependencyIds: (task.dependsOn ?? []).map(String),
  })));
  return content;
}

/** Precedence-only estimate, without a calendar or assumptions about parallel human capacity. */
export function projectTemplateCriticalPath(content: ProjectTemplateContent): ProjectTemplateCriticalPath {
  content = parseProjectTemplateContent(content);
  if (!content.tasks.length) return { status: 'unavailable', reason: 'no_tasks', missingTaskIndexes: [], explanation: 'O modelo não contém tarefas.' };
  const missingTaskIndexes = content.tasks.flatMap((task, index) => task.estimateMinutes === null ? [index] : []);
  if (missingTaskIndexes.length) return { status: 'unavailable', reason: 'missing_estimates', missingTaskIndexes,
    explanation: 'Informe a duração das tarefas antes de calcular o caminho crítico.' };
  if (content.tasks.some((task) => task.parentIndex != null)) return { status: 'unavailable', reason: 'summary_tasks', missingTaskIndexes: [],
    explanation: 'Tarefas principais e subtarefas podem sobrepor estimativas; o modelo não declara essa distribuição.' };
  const cache = new Map<number, { duration: number; path: number[] }>();
  const visit = (index: number): { duration: number; path: number[] } => {
    const saved = cache.get(index);
    if (saved) return saved;
    const task = content.tasks[index];
    const previous = (task.dependsOn ?? []).map(visit).sort((a, b) => b.duration - a.duration)[0];
    const result = { duration: (previous?.duration ?? 0) + task.estimateMinutes!, path: [...(previous?.path ?? []), index] };
    cache.set(index, result);
    return result;
  };
  const longest = content.tasks.map((_task, index) => visit(index)).sort((a, b) => b.duration - a.duration)[0];
  return { status: 'available', durationMinutes: longest.duration, taskIndexes: longest.path,
    explanation: 'Maior cadeia de dependências pelas estimativas informadas. Não é uma data de entrega nem disponibilidade de agenda.' };
}

export function parseProjectTemplateDraftInput(value: unknown): ProjectTemplateDraftInput {
  const raw = record(value, ['name', 'startDate'], ['outcome']);
  const startDate = parseCivilDate(raw.startDate);
  if (!startDate) throw new DomainError('VALIDATION_ERROR', 'Informe a data de início (AAAA-MM-DD).');
  return {
    name: text(raw.name, 'Nome do projeto', 120, true, false),
    ...(raw.outcome === undefined ? {} : { outcome: text(raw.outcome, 'Resultado desejado', 2000, false) }),
    startDate,
  };
}

/**
 * Pure draft for project.prepare. New identities only; relations, references and execution history
 * never travel with a template. Milestones keep criteria and relative dates, never evidence.
 */
export function projectTemplateDraft(
  content: ProjectTemplateContent,
  input: ProjectTemplateDraftInput,
): ProjectPreparationDraft {
  const { waitingReason: _w, archivedAt: _a, ...planning } = emptyTaskDetails();
  const stageRefs = new Map(content.stages.map((stage, index) => [stage.key, `etapa_${index + 1}`]));
  return {
    project: {
      name: input.name,
      outcome: input.outcome ?? content.outcome,
      details: {
        criteria: content.criteria,
        description: content.description,
        lifecycle: 'planned',
        targetPrecision: 'none',
        targetValue: null,
      },
    },
    stages: content.stages.map((stage) => ({ clientRef: stageRefs.get(stage.key)!, name: stage.name })),
    milestones: content.milestones.map((m, index) => ({
      clientRef: `marco_${index + 1}`,
      title: m.title,
      criteria: m.criteria,
      dueDate: m.dueOffsetDays === null ? null : addDays(input.startDate, m.dueOffsetDays),
    })),
    template: null,
    tasks: content.tasks.map((t, index) => ({
      clientRef: `tarefa_${index + 1}`,
      title: t.title,
      stageRef: t.stageKey === null ? null : stageRefs.get(t.stageKey)!,
      dueDate: t.dueOffsetDays === null ? null : addDays(input.startDate, t.dueOffsetDays),
      priority: t.priority,
      estimateMinutes: t.estimateMinutes,
      parentRef: t.parentIndex != null && t.parentIndex >= 0 ? `tarefa_${t.parentIndex + 1}` : null,
      dependencies: (t.dependsOn ?? []).map((i) => ({ clientRef: `tarefa_${i + 1}` })),
      checklist: t.checklist.map((item, position) => ({
        clientRef: `item_${index + 1}_${position + 1}`,
        text: typeof item === 'string' ? item : item.text,
        subtaskRef: typeof item === 'string' || item.subtaskIndex === null ? null : `tarefa_${item.subtaskIndex + 1}`,
        required: typeof item === 'string' ? true : item.required,
      })),
      planning: { ...planning },
      subjectRef: null,
    })),
    followups: (content.followups ?? []).map((f, index) => ({
      clientRef: `acompanhamento_${index + 1}`,
      title: f.title,
      intervalDays: f.intervalDays,
      nextCheckDate: addDays(input.startDate, f.startOffsetDays),
      externalDueDate: null,
    })),
    relations: [],
    references: [],
    subjects: [],
    studyPrograms: [],
  };
}
