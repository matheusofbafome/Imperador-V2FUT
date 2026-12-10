// L1 — fonte única das colisões de horário entre blocos de estudo, tarefas e reservas de programa.
// O guard usa a mesma consulta (sem a colisão projetada, que vira aviso em vez de bloqueio);
// o overview de Estudos a usa para devolver avisos informativos dos próximos dias.
import type { Queryable } from './read-model';

export type ScheduleConflictKind = 'study' | 'task' | 'program' | 'projected';
export interface ScheduleConflict {
  kind: ScheduleConflictKind;
  date: string;
}

/**
 * Colisões entre blocos de estudo, tarefas planejadas e reservas de programa.
 * `boundBlocks` restringe a CTE de blocos (e as tarefas) ao intervalo `[from, to]` —
 * usado pelo overview (aviso dos próximos dias). No guard, `boundBlocks=false` preserva
 * o comportamento original (blocos de qualquer data participam dos ramos study/task).
 */
export async function learningScheduleConflicts(
  tx: Queryable,
  owner: string,
  options: {
    from: string;
    to: string;
    boundBlocks: boolean;
    includeProjected: boolean;
    limit: number;
  },
): Promise<ScheduleConflict[]> {
  const blockDate = options.boundBlocks ? 'AND b.date>=$2::date AND b.date<=$3::date' : '';
  const taskDate = options.boundBlocks ? 'AND t.planned_date>=$2::date AND t.planned_date<=$3::date' : '';
  const sql = `WITH blocks AS (
    SELECT b.id,b.date,b.task_id,
      split_part(b.data->>'time',':',1)::integer*60+split_part(b.data->>'time',':',2)::integer AS starts,
      coalesce((b.data->>'remainingMinutes')::integer,(b.data->>'reservedMinutes')::integer) AS minutes
    FROM study_blocks b
    JOIN study_curricula c ON c.owner_id=b.owner_id AND c.scope=b.scope AND c.id=b.curriculum_id
    JOIN study_subjects s ON s.owner_id=c.owner_id AND s.scope=c.scope AND s.id=c.subject_id
    LEFT JOIN projects p ON p.owner_id=c.owner_id AND p.scope=c.scope AND p.id=c.project_id
    WHERE b.owner_id=$1 AND b.scope='pessoal' AND b.status='planned' AND b.deleted_at IS NULL AND b.archived_at IS NULL
      AND c.deleted_at IS NULL AND c.archived_at IS NULL AND s.deleted_at IS NULL AND s.archived_at IS NULL
      AND (c.project_id IS NULL OR (p.deleted_at IS NULL AND p.archived_at IS NULL AND p.lifecycle NOT IN ('paused','abandoned','completed')))
      AND b.data->>'time' IS NOT NULL
      ${blockDate}
  )
  SELECT * FROM (
    SELECT 'study' AS kind, a.date::text AS date FROM blocks a JOIN blocks b ON a.id<b.id AND a.date=b.date
      WHERE a.minutes IS NOT NULL AND b.minutes IS NOT NULL AND a.starts<b.starts+b.minutes AND b.starts<a.starts+a.minutes
    UNION ALL
    SELECT 'task' AS kind, b.date::text AS date FROM blocks b JOIN tasks t ON t.owner_id=$1 AND t.scope='pessoal' AND t.planned_date=b.date
      WHERE b.minutes IS NOT NULL AND t.id IS DISTINCT FROM b.task_id AND t.deleted_at IS NULL AND t.archived_at IS NULL
        AND t.status NOT IN ('completed','cancelled') AND t.planned_time IS NOT NULL AND t.estimate_minutes IS NOT NULL
        ${taskDate}
        AND (split_part(t.planned_time,':',1)::integer*60+split_part(t.planned_time,':',2)::integer)<b.starts+b.minutes
        AND b.starts<(split_part(t.planned_time,':',1)::integer*60+split_part(t.planned_time,':',2)::integer+t.estimate_minutes)
    UNION ALL
    SELECT 'program' AS kind, b.date::text AS date FROM blocks b JOIN study_programs r ON r.owner_id=$1 AND r.scope='pessoal'
      LEFT JOIN projects p ON p.owner_id=r.owner_id AND p.scope=r.scope AND p.id=r.project_id
      JOIN study_subjects s ON s.owner_id=r.owner_id AND s.scope=r.scope AND s.id=r.subject_id
      WHERE b.minutes IS NOT NULL AND r.status='active' AND r.deleted_at IS NULL AND r.archived_at IS NULL AND r.time IS NOT NULL
        AND (p.id IS NULL OR (p.deleted_at IS NULL AND p.archived_at IS NULL AND p.lifecycle NOT IN ('paused','abandoned','completed'))) AND s.deleted_at IS NULL AND s.archived_at IS NULL
        AND b.date>=$2::date AND b.date<=$3::date AND r.start_date<=b.date AND (r.end_date IS NULL OR r.end_date>=b.date) AND extract(dow from b.date)::integer=ANY(r.weekdays)
        AND b.date<=CASE p.target_precision
          WHEN 'day' THEN p.target_value::date
          WHEN 'month' THEN ((p.target_value||'-01')::date + interval '1 month' - interval '1 day')::date
          WHEN 'year' THEN (p.target_value||'-12-31')::date
          ELSE DATE '9999-12-31' END
        AND (split_part(r.time,':',1)::integer*60+split_part(r.time,':',2)::integer)<b.starts+b.minutes
        AND b.starts<(split_part(r.time,':',1)::integer*60+split_part(r.time,':',2)::integer+r.minutes)
    UNION ALL
    SELECT 'projected' AS kind, t.planned_date::text AS date FROM tasks t JOIN study_programs r ON r.owner_id=t.owner_id AND r.scope=t.scope
      LEFT JOIN projects p ON p.owner_id=r.owner_id AND p.scope=r.scope AND p.id=r.project_id
      JOIN study_subjects s ON s.owner_id=r.owner_id AND s.scope=r.scope AND s.id=r.subject_id
      WHERE t.owner_id=$1 AND t.scope='pessoal' AND t.deleted_at IS NULL AND t.archived_at IS NULL
        AND t.status NOT IN ('completed','cancelled') AND t.planned_time IS NOT NULL AND t.estimate_minutes IS NOT NULL
        AND t.planned_date>=$2::date AND t.planned_date<=$3::date AND t.study_program_id IS DISTINCT FROM r.id
        AND r.status='active' AND r.deleted_at IS NULL AND r.archived_at IS NULL AND r.time IS NOT NULL AND r.minutes IS NOT NULL
        AND (p.id IS NULL OR (p.deleted_at IS NULL AND p.archived_at IS NULL AND p.lifecycle NOT IN ('paused','abandoned','completed'))) AND s.deleted_at IS NULL AND s.archived_at IS NULL
        AND r.start_date<=t.planned_date AND (r.end_date IS NULL OR r.end_date>=t.planned_date) AND extract(dow from t.planned_date)::integer=ANY(r.weekdays)
        AND t.planned_date<=CASE p.target_precision
          WHEN 'day' THEN p.target_value::date
          WHEN 'month' THEN ((p.target_value||'-01')::date + interval '1 month' - interval '1 day')::date
          WHEN 'year' THEN (p.target_value||'-12-31')::date
          ELSE DATE '9999-12-31' END
        AND NOT EXISTS (SELECT 1 FROM tasks m WHERE m.owner_id=r.owner_id AND m.scope=r.scope AND m.study_program_id=r.id
          AND m.study_occurrence_date=t.planned_date AND m.deleted_at IS NULL)
        AND (split_part(t.planned_time,':',1)::integer*60+split_part(t.planned_time,':',2)::integer)<(split_part(r.time,':',1)::integer*60+split_part(r.time,':',2)::integer+r.minutes)
        AND (split_part(r.time,':',1)::integer*60+split_part(r.time,':',2)::integer)<(split_part(t.planned_time,':',1)::integer*60+split_part(t.planned_time,':',2)::integer+t.estimate_minutes)
  ) c
  WHERE ($4::boolean OR c.kind <> 'projected')
  ORDER BY c.date, c.kind
  LIMIT $5`;
  const rows = await tx.query<ScheduleConflict>(sql, [
    owner,
    options.from,
    options.to,
    options.includeProjected,
    options.limit,
  ]);
  return rows.rows.map((row) => ({ kind: row.kind, date: row.date }));
}
