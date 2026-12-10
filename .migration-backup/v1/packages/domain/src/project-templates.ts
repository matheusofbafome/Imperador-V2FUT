// Frente 1 — moldes reutilizáveis de projeto. Regras puras: retrato da estrutura e geração do rascunho
// de preparação. O rascunho só vira registro pela prévia + confirmação de project.prepare.
import type {
  ProjectPreparationDraft,
  ProjectTemplateContent,
  ProjectTemplateDraftInput,
  TaskPriority,
} from '@imperador/contracts';
import { DomainError, record, text } from './index';
import { addDays } from './day-plan';
import { parseCivilDate } from './task-planning';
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
    checklist: string[];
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
  return {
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
      dueOffsetDays: offset(t.dueDate) ?? 0,
      priority: t.priority,
      estimateMinutes: t.estimateMinutes,
      checklist: t.checklist.slice(0, TEMPLATE_MAX_ITEMS),
      parentIndex: t.parentId ? all.findIndex((o) => o.id === t.parentId) : null,
      dependsOn: (t.dependsOnIds ?? []).map((id) => all.findIndex((o) => o.id === id)).filter((i) => i >= 0),
    })),
  };
}

export function parseProjectTemplateDraftInput(value: unknown): ProjectTemplateDraftInput {
  const raw = record(value, ['name', 'startDate'], ['outcome']);
  const startDate = parseCivilDate(raw.startDate);
  if (!startDate) throw new DomainError('VALIDATION_ERROR', 'Informe a data de início (AAAA-MM-DD).');
  return {
    name: text(raw.name, 'Nome do projeto', 120, true, false),
    outcome: raw.outcome === undefined ? '' : text(raw.outcome, 'Resultado desejado', 2000, false),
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
  return {
    project: {
      name: input.name,
      outcome: input.outcome,
      details: {
        criteria: content.criteria,
        description: content.description,
        lifecycle: 'planned',
        targetPrecision: 'none',
        targetValue: null,
      },
    },
    stages: content.stages.map((stage) => ({ clientRef: stage.key, name: stage.name })),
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
      stageRef: t.stageKey,
      dueDate: addDays(input.startDate, t.dueOffsetDays),
      priority: t.priority,
      estimateMinutes: t.estimateMinutes,
      parentRef: t.parentIndex != null && t.parentIndex >= 0 ? `tarefa_${t.parentIndex + 1}` : null,
      dependencies: (t.dependsOn ?? []).map((i) => ({ clientRef: `tarefa_${i + 1}` })),
      checklist: t.checklist.map((item, position) => ({
        clientRef: `item_${index + 1}_${position + 1}`,
        text: item,
        subtaskRef: null,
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
