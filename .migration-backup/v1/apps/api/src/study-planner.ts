// EST-12: reúne os dados do overview e entrega a proposta determinística do planejador (somente leitura).
import type { SchedulingPolicy, StudyAgenda, StudyPlanProposal, StudyWeeklySlot } from '@imperador/contracts';
import { civilWeekday } from '../../../packages/domain/src/rest-calendar';
import { planStudy, type PlannerItem } from '../../../packages/domain/src/study-planner';
import { shiftDay, studyRestDay } from './study-calendar';
import type { Queryable } from './read-model';

const EXAM_HORIZON_DAYS = 120;

export async function readStudyPlan(
  tx: Queryable,
  owner: string,
  policy: SchedulingPolicy | null,
  today: string,
  agenda: StudyAgenda,
): Promise<StudyPlanProposal> {
  const subjects = (
    await tx.query<{ id: string; weekly_plan: StudyWeeklySlot[] }>(
      "SELECT id,weekly_plan FROM study_subjects WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND archived_at IS NULL",
      [owner],
    )
  ).rows;
  const planOf = new Map(subjects.map((s) => [s.id, Array.isArray(s.weekly_plan) ? s.weekly_plan : []]));
  const declared = (date: string, only?: string) => {
    const weekday = civilWeekday(date);
    let total = 0;
    for (const [id, slots] of planOf)
      if (!only || id === only) total += slots.find((slot) => slot.weekday === weekday)?.minutes ?? 0;
    return total;
  };
  const week = agenda.week ?? [agenda.today, agenda.tomorrow];
  const days = week.map((day) => ({
    date: day.date,
    restDay: day.restDay,
    capacityMinutes: declared(day.date),
    committedMinutes: day.items
      .filter((item) => item.kind === 'session' || item.kind === 'block')
      .reduce((sum, item) => sum + (item.minutes ?? 0), 0),
  }));

  const rows = (
    await tx.query<{
      id: string;
      curriculum_id: string;
      subject_id: string;
      position: number;
      data: Record<string, unknown>;
      cposition: number;
    }>(
      `SELECT a.id,a.curriculum_id,c.subject_id,a.position,a.data,
        row_number() OVER (ORDER BY c.created_at,c.id)::integer cposition
       FROM study_activities a
       JOIN study_curricula c ON c.id=a.curriculum_id AND c.owner_id=a.owner_id
       JOIN study_subjects s ON s.id=c.subject_id AND s.owner_id=c.owner_id
       WHERE a.owner_id=$1 AND a.scope='pessoal' AND a.deleted_at IS NULL AND a.archived_at IS NULL AND a.status<>'done'
         AND c.deleted_at IS NULL AND c.archived_at IS NULL AND s.deleted_at IS NULL AND s.archived_at IS NULL
         AND NOT EXISTS(SELECT 1 FROM study_block_activities b WHERE b.owner_id=a.owner_id AND b.activity_id=a.id)
       ORDER BY c.created_at,c.id,a.position LIMIT 500`,
      [owner],
    )
  ).rows;
  const pendingIds = new Set(rows.map((row) => row.id));
  const items: PlannerItem[] = rows.map((row, index) => {
    const estimate = row.data.estimateMinutes;
    return {
      activityId: row.id,
      curriculumId: row.curriculum_id,
      subjectId: row.subject_id,
      title: String(row.data.title ?? 'Atividade'),
      order: index,
      estimateMinutes: typeof estimate === 'number' && estimate > 0 ? estimate : null,
      // Dependência só pesa enquanto estiver pendente (não concluída).
      pendingDependencies: ((row.data.dependsOn as string[] | undefined) ?? []).filter((dep) => pendingIds.has(dep)),
    };
  });

  const exams = (
    await tx.query<{ id: string; subject_id: string; data: Record<string, unknown> }>(
      `SELECT id,subject_id,data FROM study_evaluations
       WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL AND archived_at IS NULL
         AND data->>'phase'='planned' AND data->>'performedOn'>=$2 AND data->>'performedOn'<=$3
       ORDER BY data->>'performedOn' LIMIT 20`,
      [owner, today, shiftDay(today, EXAM_HORIZON_DAYS)],
    )
  ).rows.map((row) => ({
    evaluationId: row.id,
    subjectId: row.subject_id,
    title: String(row.data.title ?? 'Prova'),
    date: String(row.data.performedOn),
  }));
  // Minutos já programados em blocos por matéria e dia (reduzem a capacidade declarada).
  const blocks = (
    await tx.query<{ subject_id: string; date: string; minutes: number | null }>(
      `SELECT subject_id,date::text AS date,coalesce((data->>'remainingMinutes')::integer,(data->>'reservedMinutes')::integer) AS minutes
       FROM study_blocks WHERE owner_id=$1 AND scope='pessoal' AND status='planned' AND deleted_at IS NULL AND archived_at IS NULL AND date>=$2::date`,
      [owner, today],
    )
  ).rows;
  const examAvailability = (exam: { subjectId: string; date: string }) => {
    let total = 0;
    for (let day = today; day < exam.date; day = shiftDay(day, 1)) {
      if (studyRestDay(policy, day)) continue;
      const free =
        declared(day, exam.subjectId) -
        blocks
          .filter((block) => block.subject_id === exam.subjectId && block.date === day)
          .reduce((sum, block) => sum + (block.minutes ?? 0), 0);
      total += Math.max(0, free);
    }
    return total;
  };
  return planStudy({ days, items, exams, examAvailability });
}
