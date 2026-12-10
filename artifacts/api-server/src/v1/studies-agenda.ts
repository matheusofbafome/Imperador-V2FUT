// L1 — agenda de Estudos (Hoje e Amanhã) e avisos de horário, na projeção do overview.
// Fontes: sessões/tarefas de estudo, programas (materializados ou projetados), blocos de currículo,
// revisões FSRS vencidas/do dia e o cronograma semanal simples da matéria. Descanso e fuso vêm da
// política salva (calendário único); sem política, nenhum dia é tratado como descanso.
import type {
  SchedulingPolicy,
  StudyAgenda,
  StudyAgendaDay,
  StudyAgendaItem,
  StudyScheduleWarning,
  StudySession,
  StudyWeeklySlot,
} from '@imperador/contracts';
import { civilWeekday } from '@imperador/domain/src/rest-calendar';
import { studyRestDay, studyToday, shiftDay } from './study-calendar';
import { learningScheduleConflicts, type ScheduleConflictKind } from './study-schedule';
import type { Queryable } from './read-model';

const FREE_SUBJECT = 'Tema livre';
const WARNING_MESSAGES: Record<ScheduleConflictKind, string> = {
  study: 'Dois blocos de estudo se sobrepõem no mesmo horário.',
  task: 'Um bloco de estudo coincide com uma tarefa planejada.',
  program: 'Um bloco de estudo coincide com uma reserva de programa.',
  projected:
    'Uma tarefa planejada coincide com uma reserva de programa de estudo que ainda não virou tarefa. A gravação foi preservada; ajuste o horário se fizer sentido.',
};

const agendaRestDay = (policy: SchedulingPolicy | null, day: string) =>
  studyRestDay(policy, day);

interface SubjectRef {
  id: string;
  name: string;
  active: boolean;
  weeklyPlan: StudyWeeklySlot[];
}

async function subjectRefs(tx: Queryable, owner: string): Promise<Map<string, SubjectRef>> {
  const rows = await tx.query<{
    id: string;
    name: string;
    archived_at: string | Date | null;
    weekly_plan: StudyWeeklySlot[];
  }>(
    `SELECT id,name,archived_at,weekly_plan FROM study_subjects
     WHERE owner_id=$1 AND scope='pessoal' AND deleted_at IS NULL`,
    [owner],
  );
  return new Map(
    rows.rows.map((row) => [
      row.id,
      {
        id: row.id,
        name: row.name,
        active: row.archived_at === null,
        weeklyPlan: Array.isArray(row.weekly_plan) ? row.weekly_plan : [],
      },
    ]),
  );
}

const nameOf = (refs: Map<string, SubjectRef>, id: string | null) =>
  (id ? refs.get(id)?.name : null) ?? FREE_SUBJECT;

export async function readStudyAgenda(
  tx: Queryable,
  owner: string,
  policy: SchedulingPolicy | null,
  now: Date | string,
  activeSession: StudySession | null,
): Promise<StudyAgenda> {
  const refs = await subjectRefs(tx, owner);
  const today = await studyToday(tx, owner, now),
    tomorrow = shiftDay(today, 1),
    // EST-01: a semana (hoje + 6 dias) alimenta a visão Semana; Hoje e Amanhã seguem como antes.
    days = Array.from({ length: 7 }, (_, offset) => shiftDay(today, offset));

  const tasks = await tx.query<{
    id: string;
    title: string;
    subject_id: string;
    planned_date: string;
    planned_time: string | null;
    estimate_minutes: number | null;
  }>(
    `SELECT t.id,t.title,t.study_subject_id AS subject_id,t.planned_date::text AS planned_date,t.planned_time,t.estimate_minutes
     FROM tasks t
     WHERE t.owner_id=$1 AND t.scope='pessoal' AND t.deleted_at IS NULL AND t.archived_at IS NULL
       AND t.status NOT IN ('completed','cancelled')
       AND t.study_subject_id IS NOT NULL AND t.study_program_id IS NULL
       AND t.planned_date = ANY($2::date[])
       AND NOT EXISTS (SELECT 1 FROM study_blocks b WHERE b.owner_id=t.owner_id AND b.scope=t.scope
         AND b.task_id=t.id AND b.status='planned' AND b.deleted_at IS NULL AND b.date=t.planned_date)
     ORDER BY t.planned_time NULLS LAST, t.id`,
    [owner, days],
  );

  const programs = await tx.query<{
    id: string;
    title: string;
    subject_id: string;
    time: string | null;
    minutes: number;
    date: string;
    task_id: string | null;
    task_title: string | null;
    task_time: string | null;
    task_minutes: number | null;
  }>(
    `SELECT r.id,r.title,r.subject_id,r.time,r.minutes,d.day::text AS date,
       m.id AS task_id,m.title AS task_title,m.planned_time AS task_time,m.estimate_minutes AS task_minutes
     FROM study_programs r
     JOIN study_subjects s ON s.id=r.subject_id AND s.owner_id=r.owner_id AND s.scope=r.scope
     LEFT JOIN projects p ON p.id=r.project_id AND p.owner_id=r.owner_id AND p.scope=r.scope
     CROSS JOIN unnest($2::date[]) AS d(day)
     LEFT JOIN tasks m ON m.owner_id=r.owner_id AND m.scope=r.scope AND m.study_program_id=r.id
       AND m.study_occurrence_date=d.day AND m.deleted_at IS NULL
     WHERE r.owner_id=$1 AND r.scope='pessoal' AND r.status='active' AND r.deleted_at IS NULL AND r.archived_at IS NULL
       AND s.deleted_at IS NULL AND s.archived_at IS NULL
       AND (p.id IS NULL OR (p.deleted_at IS NULL AND p.archived_at IS NULL AND p.lifecycle NOT IN ('paused','abandoned','completed')))
       AND d.day>=r.start_date AND (r.end_date IS NULL OR d.day<=r.end_date)
       AND extract(dow from d.day)::integer=ANY(r.weekdays)
       AND d.day<=CASE p.target_precision
         WHEN 'day' THEN p.target_value::date
         WHEN 'month' THEN ((p.target_value||'-01')::date + interval '1 month' - interval '1 day')::date
         WHEN 'year' THEN (p.target_value||'-12-31')::date
         ELSE DATE '9999-12-31' END
     ORDER BY d.day,coalesce(m.planned_time,r.time) NULLS LAST,r.id`,
    [owner, days],
  );

  const blocks = await tx.query<{
    id: string;
    subject_id: string;
    task_id: string | null;
    date: string;
    time: string | null;
    minutes: number | null;
    curriculum_title: string | null;
  }>(
    `SELECT b.id,b.subject_id,b.task_id,b.date::text AS date,b.data->>'time' AS time,
       coalesce((b.data->>'remainingMinutes')::integer,(b.data->>'reservedMinutes')::integer) AS minutes,
       c.data->>'title' AS curriculum_title
     FROM study_blocks b
     JOIN study_curricula c ON c.id=b.curriculum_id AND c.owner_id=b.owner_id AND c.scope=b.scope
     LEFT JOIN projects p ON p.owner_id=c.owner_id AND p.scope=c.scope AND p.id=c.project_id
     WHERE b.owner_id=$1 AND b.scope='pessoal' AND b.status='planned' AND b.deleted_at IS NULL AND b.archived_at IS NULL
       AND b.date = ANY($2::date[])
       AND c.deleted_at IS NULL AND c.archived_at IS NULL
       AND (c.project_id IS NULL OR (p.deleted_at IS NULL AND p.archived_at IS NULL AND p.lifecycle NOT IN ('paused','abandoned','completed')))
     ORDER BY b.date,b.data->>'time' NULLS LAST,b.id`,
    [owner, days],
  );

  const reviews = await tx.query<{
    id: string;
    subject_id: string | null;
    planned_date: string;
    title: string | null;
  }>(
    `SELECT r.id,r.subject_id,r.planned_date::text AS planned_date,r.data->>'title' AS title
     FROM study_reviews r
     LEFT JOIN study_subjects s ON s.id=r.subject_id AND s.owner_id=r.owner_id AND s.scope=r.scope
     LEFT JOIN study_evaluations e ON e.owner_id=r.owner_id AND e.scope=r.scope AND e.id=r.evaluation_id
     LEFT JOIN knowledge_references k ON k.owner_id=r.owner_id AND k.scope=r.scope AND k.id=r.reference_id
     WHERE r.owner_id=$1 AND r.scope='pessoal' AND r.deleted_at IS NULL AND r.archived_at IS NULL
       AND r.status='active' AND r.planned_date<=$2
       AND (r.subject_id IS NULL OR (s.deleted_at IS NULL AND s.archived_at IS NULL))
       AND (r.evaluation_id IS NULL OR (e.archived_at IS NULL AND e.deleted_at IS NULL))
       AND (r.reference_id IS NULL OR (k.archived_at IS NULL AND k.deleted_at IS NULL))
     ORDER BY r.planned_date,r.id`,
    [owner, days[6]],
  );

  const item = (
    kind: StudyAgendaItem['kind'],
    id: string,
    subjectId: string | null,
    title: string,
    time: string | null,
    minutes: number | null,
    extra: Partial<StudyAgendaItem> = {},
  ): StudyAgendaItem => ({
    kind,
    id,
    subjectId,
    subjectName: nameOf(refs, subjectId),
    title,
    time,
    minutes,
    blockId: null,
    sessionId: null,
    reviewId: null,
    taskId: null,
    programId: null,
    ...extra,
  });

  const byDay = new Map<string, StudyAgendaItem[]>(days.map((day) => [day, []]));
  const scheduled = new Map<string, Set<string>>(days.map((day) => [day, new Set()]));
  const push = (day: string, value: StudyAgendaItem) => {
    byDay.get(day)!.push(value);
    if (value.subjectId) scheduled.get(day)!.add(value.subjectId);
  };

  for (const row of tasks.rows) {
    if (!byDay.has(row.planned_date) || !refs.get(row.subject_id)?.active) continue;
    push(
      row.planned_date,
      item('session', row.id, row.subject_id, row.title, row.planned_time, row.estimate_minutes, {
        taskId: row.id,
      }),
    );
  }

  for (const row of programs.rows) {
    if (!byDay.has(row.date) || !refs.get(row.subject_id)?.active) continue;
    push(
      row.date,
      item(
        'session',
        row.id,
        row.subject_id,
        row.task_title ?? row.title,
        row.task_time ?? row.time,
        row.task_minutes ?? row.minutes,
        { taskId: row.task_id, programId: row.id },
      ),
    );
  }

  for (const row of blocks.rows) {
    if (!byDay.has(row.date) || !refs.get(row.subject_id)?.active) continue;
    push(
      row.date,
      item('block', row.id, row.subject_id, row.curriculum_title ?? 'Bloco de estudo', row.time, row.minutes, {
        blockId: row.id,
        taskId: row.task_id,
      }),
    );
  }

  const todayRest = agendaRestDay(policy, today);
  const tomorrowRest = agendaRestDay(policy, tomorrow);
  for (const row of reviews.rows) {
    const overdueToday = !todayRest && row.planned_date <= today;
    const dueTomorrow =
      !tomorrowRest &&
      ((todayRest && row.planned_date <= tomorrow) ||
        (!todayRest && row.planned_date > today && row.planned_date <= tomorrow));
    for (const day of days.slice(2))
      if (!agendaRestDay(policy, day) && row.planned_date === day)
        push(day, item('review', row.id, row.subject_id, row.title ?? 'Revisão de estudo', null, null, { reviewId: row.id }));
    if (overdueToday) push(today, item('review', row.id, row.subject_id, row.title ?? 'Revisão de estudo', null, null, { reviewId: row.id }));
    if (dueTomorrow) push(tomorrow, item('review', row.id, row.subject_id, row.title ?? 'Revisão de estudo', null, null, { reviewId: row.id }));
  }

  for (const day of days) {
    const weekday = civilWeekday(day);
    for (const subject of refs.values()) {
      if (!subject.active) continue;
      const slot = subject.weeklyPlan.find((s) => s.weekday === weekday);
      if (!slot) continue;
      if (scheduled.get(day)!.has(subject.id)) continue;
      push(day, item('plan', subject.id, subject.id, 'Cronograma semanal', null, slot.minutes));
    }
  }

  if (activeSession) {
    const currentDay = byDay.get(today)!;
    const samePlan = (planned: StudyAgendaItem) =>
      Boolean((activeSession.blockId && planned.blockId === activeSession.blockId) || (activeSession.taskId && planned.taskId === activeSession.taskId));
    const planned = currentDay.find(samePlan);
    byDay.set(today, currentDay.filter((entry) => !samePlan(entry)));
    byDay.get(today)!.unshift(
      item('session', activeSession.id, activeSession.subjectId, activeSession.topic, planned?.time ?? null, planned?.minutes ?? null, {
        blockId: activeSession.blockId,
        sessionId: activeSession.id,
        taskId: activeSession.taskId,
      }),
    );
  }

  const order: Record<StudyAgendaItem['kind'], number> = { session: 0, block: 1, plan: 2, review: 3 };
  const dayOf = (date: string): StudyAgendaDay => ({
    date,
    restDay: agendaRestDay(policy, date),
    items: byDay
      .get(date)!
      .sort(
        (a, b) =>
          (a.time ?? '').localeCompare(b.time ?? '') ||
          order[a.kind] - order[b.kind] ||
          a.title.localeCompare(b.title),
      ),
  });

  return { today: dayOf(today), tomorrow: dayOf(tomorrow), week: days.map(dayOf) };
}

export async function readStudyScheduleWarnings(
  tx: Queryable,
  owner: string,
  today: string,
): Promise<StudyScheduleWarning[]> {
  const conflicts = await learningScheduleConflicts(tx, owner, {
    from: today,
    to: shiftDay(today, 13),
    boundBlocks: true,
    includeProjected: true,
    limit: 20,
  });
  return conflicts.map((conflict) => ({
    kind: conflict.kind,
    date: conflict.date,
    message: WARNING_MESSAGES[conflict.kind],
  }));
}
