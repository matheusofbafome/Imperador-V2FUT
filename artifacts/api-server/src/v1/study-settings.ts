// EST-21: preferências de revisão espaçada (retenção desejada, limites diários, grupos) e previsão de volume.
import type { OperationSource } from '@imperador/contracts';
import type {
  StudiesCommand,
  StudyReviewLoad,
  StudySubjectProgress,
  StudySettings,
} from '@imperador/contracts/src/studies';
import type { Transaction } from '@electric-sql/pglite';
import type { Queryable } from './read-model';
import { effectiveTimeZoneName } from './timezone';
import { failStudy, type StudiesExecutionResult } from './studies-storage';

export const DEFAULT_STUDY_SETTINGS: StudySettings = {
  desiredRetention: 0.9,
  newCardsPerDay: 20,
  maxReviewsPerDay: null,
  groups: [],
  version: 0,
};
interface SettingsRow {
  desired_retention: string | number;
  new_cards_per_day: number;
  max_reviews_per_day: number | null;
  groups: StudySettings['groups'] | null;
  version: number;
}
const fromRow = (row: SettingsRow): StudySettings => ({
  desiredRetention: Number(row.desired_retention),
  newCardsPerDay: row.new_cards_per_day,
  maxReviewsPerDay: row.max_reviews_per_day,
  groups: row.groups ?? [],
  version: row.version,
});
export async function readStudySettings(tx: Queryable, owner: string): Promise<StudySettings> {
  const row = (
    await tx.query<SettingsRow>(
      'SELECT desired_retention,new_cards_per_day,max_reviews_per_day,groups,version FROM study_settings WHERE owner_id=$1',
      [owner],
    )
  ).rows[0];
  return row ? fromRow(row) : DEFAULT_STUDY_SETTINGS;
}
/** O primeiro grupo que contém a matéria sobrepõe o padrão global. */
export function effectiveStudyConfig(settings: StudySettings, subjectId: string | null) {
  const group = subjectId ? settings.groups.find((g) => g.subjectIds.includes(subjectId)) : undefined;
  return {
    desiredRetention: group?.desiredRetention ?? settings.desiredRetention,
    newCardsPerDay: group?.newCardsPerDay ?? settings.newCardsPerDay,
    groupId: group?.id ?? null,
  };
}
export async function saveStudySettings(
  tx: Transaction,
  owner: string,
  command: Extract<StudiesCommand, { type: 'studySettings.save' }>,
  now: Date,
  source: OperationSource,
): Promise<StudiesExecutionResult> {
  const subjectIds = [...new Set(command.groups.flatMap((g) => g.subjectIds))];
  if (subjectIds.length) {
    const found = (
      await tx.query<{ id: string }>(
        'SELECT id FROM study_subjects WHERE owner_id=$1 AND scope=$2 AND id=ANY($3::uuid[]) AND deleted_at IS NULL',
        [owner, 'pessoal', subjectIds],
      )
    ).rows.length;
    if (found !== subjectIds.length) failStudy('DEPENDENCY_CONFLICT', 'Um grupo usa matéria inexistente.');
  }
  const before = await readStudySettings(tx, owner);
  const stamp = now.toISOString();
  await tx.query(
    `INSERT INTO study_settings(owner_id,desired_retention,new_cards_per_day,max_reviews_per_day,groups,version,source,created_at,updated_at)
     VALUES($1,$2,$3,$4,$5::jsonb,1,$6,$7,$7)
     ON CONFLICT(owner_id) DO UPDATE SET desired_retention=$2,new_cards_per_day=$3,max_reviews_per_day=$4,groups=$5::jsonb,
       version=study_settings.version+1,source=$6,updated_at=$7`,
    [
      owner,
      command.desiredRetention,
      command.newCardsPerDay,
      command.maxReviewsPerDay,
      JSON.stringify(command.groups),
      source,
      stamp,
    ],
  );
  const after = await readStudySettings(tx, owner);
  return { entityId: owner, projectId: null, eventType: 'studySettings.saved', before, after };
}
/** EST-01: progresso e carga restante por matéria (só atividades de currículos ativos). */
export async function readSubjectProgress(tx: Queryable, owner: string): Promise<StudySubjectProgress[]> {
  const rows = (
    await tx.query<{ id: string; name: string; total: number; done: number; remaining: number; unestimated: number }>(
      `SELECT s.id,s.name,count(*)::integer total,count(*) FILTER(WHERE a.status='done')::integer done,
        coalesce(sum((a.data->>'estimateMinutes')::integer) FILTER(WHERE a.status<>'done'),0)::integer remaining,
        count(*) FILTER(WHERE a.status<>'done' AND coalesce((a.data->>'estimateMinutes')::integer,0)=0)::integer unestimated
       FROM study_activities a
       JOIN study_curricula c ON c.id=a.curriculum_id AND c.owner_id=a.owner_id
       JOIN study_subjects s ON s.id=c.subject_id AND s.owner_id=c.owner_id
       WHERE a.owner_id=$1 AND a.scope='pessoal' AND a.deleted_at IS NULL AND a.archived_at IS NULL
         AND c.deleted_at IS NULL AND c.archived_at IS NULL AND s.deleted_at IS NULL AND s.archived_at IS NULL
       GROUP BY s.id,s.name ORDER BY s.name LIMIT 50`,
      [owner],
    )
  ).rows;
  return rows.map((r) => ({
    subjectId: r.id,
    name: r.name,
    activities: Number(r.total),
    done: Number(r.done),
    remainingMinutes: Number(r.remaining),
    unestimated: Number(r.unestimated),
  }));
}
/** Fila do dia e previsão de 14 dias. `today` é o dia civil da política; os limites são aplicados pela interface. */
export async function readStudyReviewLoad(
  tx: Queryable,
  owner: string,
  today: string,
  now: Date,
): Promise<StudyReviewLoad> {
  const base =
    "FROM study_reviews r LEFT JOIN study_subjects s ON s.id=r.subject_id AND s.owner_id=r.owner_id WHERE r.owner_id=$1 AND r.deleted_at IS NULL AND r.archived_at IS NULL AND r.status='active' AND (r.subject_id IS NULL OR (s.archived_at IS NULL AND s.deleted_at IS NULL))";
  const due = (
    await tx.query<{ n: number; r: number }>(
      `SELECT count(*) FILTER(WHERE coalesce((r.data->>'repetitions')::integer,0)=0)::integer n,
        count(*) FILTER(WHERE coalesce((r.data->>'repetitions')::integer,0)>0)::integer r
       ${base} AND (r.data->>'dueAt')::timestamptz<=$3::timestamptz AND r.planned_date<=$2::date`,
      [owner, today, now.toISOString()],
    )
  ).rows[0];
  const done = (
    await tx.query<{ n: number; r: number }>(
      `SELECT count(*) FILTER(WHERE coalesce((data->'before'->>'repetitions')::integer,0)=0)::integer n,
        count(*) FILTER(WHERE coalesce((data->'before'->>'repetitions')::integer,0)>0)::integer r
       FROM study_review_logs WHERE owner_id=$1 AND scope='pessoal' AND data->>'rating' IS NOT NULL AND ((data->>'reviewedAt')::timestamptz AT TIME ZONE $3)::date=$2::date`,
      [owner, today, await effectiveTimeZoneName(tx, owner)],
    )
  ).rows[0];
  const forecast = (
    await tx.query<{ d: string; n: number }>(
      `SELECT r.planned_date::text d,count(*)::integer n ${base} AND r.planned_date>$2::date AND r.planned_date<=$2::date+14 GROUP BY r.planned_date ORDER BY r.planned_date`,
      [owner, today],
    )
  ).rows;
  return {
    newDueNow: Number(due.n),
    reviewsDueNow: Number(due.r),
    newStudiedToday: Number(done.n),
    reviewsDoneToday: Number(done.r),
    forecast: forecast.map((row) => ({ date: String(row.d).slice(0, 10), count: Number(row.n) })),
  };
}
