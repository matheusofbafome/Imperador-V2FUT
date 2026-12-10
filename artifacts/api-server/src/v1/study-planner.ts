// EST-12: reúne os dados do overview e entrega a proposta determinística do planejador (somente leitura).
import type { SchedulingPolicy, StudyAgenda, StudyPlanProposal, StudyWeeklySlot } from '@imperador/contracts';
import { civilWeekday } from '@imperador/domain/src/rest-calendar';
import { planStudy, type PlannerItem } from '@imperador/domain/src/study-planner';
import type { Queryable } from './read-model';
import { readAcademicExams } from './advanced-studies';
import { readPlanProposal } from './day-plan';

export async function readStudyPlan(
  tx: Queryable,
  owner: string,
  policy: SchedulingPolicy | null,
  today: string,
  agenda: StudyAgenda,
  now: Date = new Date(),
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
       ORDER BY c.created_at,c.id,a.position`,
      [owner],
    )
  ).rows;
  const pendingIds = new Set((await tx.query<{id:string}>(`SELECT a.id FROM study_activities a JOIN study_curricula c ON c.owner_id=a.owner_id AND c.id=a.curriculum_id WHERE a.owner_id=$1 AND a.deleted_at IS NULL AND a.archived_at IS NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL AND a.status<>'done'`,[owner])).rows.map(row=>row.id));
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

  if(policy&&days.length){const capacity=await readPlanProposal(tx,owner,'pessoal',{from:days[0].date,to:days.at(-1)!.date,taskIds:[]},now);for(const day of days){const c=capacity.days.find(d=>d.capacity.day===day.date)?.capacity;const free=c&&c.estimateCertain&&c.breakMinutes!==null?Math.max(0,c.unallocatedMinutes??0):0;day.capacityMinutes=Math.min(day.capacityMinutes,day.committedMinutes+free);}}
  else for(const day of days)day.capacityMinutes=day.committedMinutes;
  const exams=await readAcademicExams(tx,owner,now);
  const proposal=planStudy({ days, items, exams, examAvailability:()=>0 });
  // Exam sufficiency has one calculation: content + declared practice/review against real shared capacity.
  proposal.exams=exams;
  return proposal;
}
