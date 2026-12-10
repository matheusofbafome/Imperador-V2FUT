// EST-12: planejador determinístico. Sem IA, sem capacidade inventada: usa só minutos declarados,
// estimativas informadas e dependências cadastradas. O resultado é uma sugestão, nunca um compromisso.
import type {
  StudyPlanDay,
  StudyPlanExam,
  StudyPlanProposal,
  StudyPlanSuggestion,
  StudyPlanUnplaced,
} from '../../imperador-contracts/src/studies';

export interface PlannerDay {
  date: string;
  restDay: boolean;
  capacityMinutes: number;
  committedMinutes: number;
}
export interface PlannerItem {
  activityId: string;
  curriculumId: string;
  subjectId: string;
  title: string;
  /** Ordem estável: currículo e posição. */
  order: number;
  estimateMinutes: number | null;
  /** Dependências ainda não concluídas (ids). */
  pendingDependencies: string[];
}
export interface PlannerExam {
  evaluationId: string;
  subjectId: string;
  title: string;
  date: string;
}
/** Menor bloco útil de uma divisão (minutos). */
export const MIN_SLICE = 15;

export function planStudy(input: {
  days: PlannerDay[];
  items: PlannerItem[];
  exams: PlannerExam[];
  /** Capacidade livre por data até a prova (para estimar a carga restante além do horizonte). */
  examAvailability: (exam: PlannerExam) => number;
  /** Quando true, dias de descanso da política não recebem sugestões (o estudo voluntário segue possível). */
  respectRestDays?: boolean;
}): StudyPlanProposal {
  const respectRest = input.respectRestDays ?? true;
  const nearest = new Map<string, string>();
  for (const exam of input.exams) {
    const current = nearest.get(exam.subjectId);
    if (!current || exam.date < current) nearest.set(exam.subjectId, exam.date);
  }
  // Prioridade: matéria com prova mais próxima; depois a ordem do currículo.
  const ordered = [...input.items].sort(
    (a, b) =>
      (nearest.get(a.subjectId) ?? '9999-99-99').localeCompare(nearest.get(b.subjectId) ?? '9999-99-99') ||
      a.order - b.order ||
      a.activityId.localeCompare(b.activityId),
  );
  const days: StudyPlanDay[] = input.days.map((day) => ({
    ...day,
    freeMinutes: Math.max(0, day.capacityMinutes - day.committedMinutes),
    suggestions: [],
  }));
  const placedBefore = new Set<string>(); // atividades já colocadas por completo
  const unplaced: StudyPlanUnplaced[] = [];
  const remaining = new Map<string, number>();
  for (const item of ordered) {
    if (item.estimateMinutes === null) {
      unplaced.push({ activityId: item.activityId, subjectId: item.subjectId, title: item.title, reason: 'no_estimate', minutes: null });
      continue;
    }
    remaining.set(item.activityId, item.estimateMinutes);
  }
  const byId = new Map(ordered.map((item) => [item.activityId, item]));
  // Várias passagens: uma dependência colocada libera a seguinte no mesmo plano.
  const pending = ordered.filter((item) => remaining.has(item.activityId));
  const blockedFinal = new Set<string>();
  let progress = true;
  const done = new Set<string>();
  while (progress) {
    progress = false;
    for (const item of pending) {
      if (done.has(item.activityId)) continue;
      const open = item.pendingDependencies.filter((dep) => !placedBefore.has(dep));
      if (open.length) continue;
      let left = remaining.get(item.activityId)!;
      for (const day of days) {
        if (left <= 0) break;
        if (respectRest && day.restDay) continue;
        const room = day.freeMinutes - day.suggestions.reduce((sum, s) => sum + s.minutes, 0);
        if (room < Math.min(left, MIN_SLICE)) continue;
        const slice = Math.min(room, left);
        day.suggestions.push({
          activityId: item.activityId,
          curriculumId: item.curriculumId,
          subjectId: item.subjectId,
          title: item.title,
          minutes: slice,
          partial: slice < (item.estimateMinutes as number),
        } satisfies StudyPlanSuggestion);
        left -= slice;
      }
      remaining.set(item.activityId, left);
      done.add(item.activityId);
      progress = true;
      if (left <= 0) placedBefore.add(item.activityId);
      else
        unplaced.push({ activityId: item.activityId, subjectId: item.subjectId, title: item.title, reason: 'no_capacity', minutes: left });
    }
  }
  for (const item of pending)
    if (!done.has(item.activityId) && !blockedFinal.has(item.activityId)) {
      blockedFinal.add(item.activityId);
      // Dependência fora do plano (ainda pendente e não colocada): bloqueada, sem forçar ordem.
      unplaced.push({ activityId: item.activityId, subjectId: item.subjectId, title: item.title, reason: 'blocked_dependency', minutes: null });
    }
  void byId;
  const exams: StudyPlanExam[] = input.exams
    .map((exam) => {
      const mine = input.items.filter((item) => item.subjectId === exam.subjectId);
      const remainingMinutes = mine.reduce((sum, item) => sum + (item.estimateMinutes ?? 0), 0);
      const availableMinutes = input.examAvailability(exam);
      return {
        evaluationId: exam.evaluationId,
        subjectId: exam.subjectId,
        title: exam.title,
        date: exam.date,
        remainingMinutes,
        unestimatedActivities: mine.filter((item) => item.estimateMinutes === null).length,
        availableMinutes,
        enough: mine.some((item) => item.estimateMinutes === null) ? null : availableMinutes >= remainingMinutes,
        shortageMinutes: Math.max(0, remainingMinutes - availableMinutes),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    horizonDays: days.length,
    days,
    unplaced,
    shortageMinutes: unplaced.reduce((sum, item) => sum + (item.reason === 'no_capacity' ? (item.minutes ?? 0) : 0), 0),
    exams,
  };
}
