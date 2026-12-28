// G1 — fontes adicionais do calendário unificado: marcos de projetos e blocos de foco registrados.
// Uma verdade, outra vista: cada item aponta o registro de origem pelo próprio ID, sem cópia.
import type { CalendarItem, Scope } from '@imperador/contracts';
import {
  addDays,
  civilDateInTimeZone,
  civilTimeInTimeZone,
  splitByCivilDay,
} from '@imperador/domain';
import { iso, type Queryable } from './read-model';
import { civil } from './studies-storage';

type Row = Record<string, unknown>;

/** Hora civil hh:mm de um instante no fuso informado. */
export function civilTime(at: string | Date, timezone: string): string {
  return civilTimeInTimeZone(at, timezone);
}

/** Marcos com data-alvo no período; marcos de projetos arquivados ou excluídos ficam fora. */
export async function milestoneCalendarItems(
  tx: Queryable,
  owner: string,
  scope: Scope,
  from: string,
  to: string,
): Promise<CalendarItem[]> {
  const rows = (
    await tx.query<Row>(
      `SELECT m.id, m.title, to_char(m.due_date,'YYYY-MM-DD') AS due_date, m.status, p.name AS project_name
       FROM project_milestones m JOIN projects p ON p.owner_id=m.owner_id AND p.scope=m.scope AND p.id=m.project_id
       WHERE m.owner_id=$1 AND m.scope=$2 AND m.deleted_at IS NULL AND p.deleted_at IS NULL AND p.archived_at IS NULL
         AND m.due_date BETWEEN $3::date AND $4::date
       ORDER BY m.due_date, m.title, m.id`,
      [owner, scope, from, to],
    )
  ).rows;
  return rows.map((row) => ({
    sourceType: 'milestone',
    sourceId: row.id as string,
    occurrenceKey: row.due_date as string,
    kind: 'milestone',
    date: row.due_date as string,
    time: null,
    minutes: null,
    title: `${row.title as string} · ${row.project_name as string}`,
    dueKind: null,
    done: row.status === 'achieved',
    projected: false,
    linkedTaskId: null,
  }));
}

/**
 * Blocos de foco já encerrados (foco em tarefa ou livre; Lazer não entra). A duração é a do bloco
 * inteiro, do início ao fim registrados; a medição por segmento continua só no Pomodoro.
 */
export async function focusCalendarItems(
  tx: Queryable,
  owner: string,
  scope: Scope,
  from: string,
  to: string,
  timezone: string,
): Promise<CalendarItem[]> {
  const rows = (
    await tx.query<Row>(
      `SELECT id, activity, task_id, label, date, started_at, ended_at FROM focus_executions
       WHERE owner_id=$1 AND scope=$2 AND status='finished' AND activity IN ('task','free')
         AND ended_at IS NOT NULL AND date BETWEEN $3::date AND $4::date
       ORDER BY date, started_at, id`,
      [owner, scope, from, to],
    )
  ).rows;
  return rows.map((row) => {
    const started = iso(row.started_at as string | Date),
      ended = iso(row.ended_at as string | Date);
    const minutes = Math.max(0, Math.round((Date.parse(ended) - Date.parse(started)) / 60_000));
    const label = (row.label as string).trim();
    return {
      sourceType: 'focus_execution',
      sourceId: row.id as string,
      occurrenceKey: started,
      kind: 'focus',
      date: civil(row.date)!,
      time: civilTime(started, timezone),
      minutes,
      title: label ? `Foco: ${label}` : 'Foco',
      dueKind: null,
      done: true,
      projected: false,
      linkedTaskId: (row.task_id as string | null) ?? null,
    } satisfies CalendarItem;
  });
}

/**
 * Sessões de estudo concluídas (tempo realizado, nunca projeção). A duração é o tempo efetivo registrado;
 * sessões informadas manualmente (sem início medido) entram sem horário. Descartadas ficam fora.
 */
export async function studySessionCalendarItems(
  tx: Queryable,
  owner: string,
  scope: Scope,
  from: string,
  to: string,
  timezone: string,
): Promise<CalendarItem[]> {
  const rows = (
    await tx.query<Row>(
      `SELECT s.id, s.task_id, s.date, s.data, sub.name AS subject_name, s.data->>'topic' AS topic FROM study_sessions s
       LEFT JOIN study_subjects sub ON sub.owner_id=s.owner_id AND sub.scope=s.scope AND sub.id=s.subject_id
       WHERE s.owner_id=$1 AND s.scope=$2 AND s.status='completed' AND s.deleted_at IS NULL
         AND (
           (s.data->>'startedAt' IS NULL AND s.date BETWEEN $3::date AND $4::date)
           OR (
             s.data->>'startedAt' IS NOT NULL AND s.data->>'finishedAt' IS NOT NULL
             AND (s.data->>'startedAt')::timestamptz < $6::timestamptz
             AND (s.data->>'finishedAt')::timestamptz >= $5::timestamptz
           )
         )
       ORDER BY s.date, s.data->>'startedAt', s.id`,
      [owner, scope, from, to, `${addDays(from, -1)}T00:00:00Z`, `${addDays(to, 2)}T00:00:00Z`],
    )
  ).rows;
  return rows.flatMap((row) => {
    const data = (row.data ?? {}) as {
      startedAt?: string | null;
      finishedAt?: string | null;
      effectiveSeconds?: number;
      segments?: { startedAt?: string; endedAt?: string; seconds?: number }[];
    };
    const started = data.startedAt ? iso(data.startedAt) : null;
    const subject = ((row.subject_name as string | null) || (row.topic as string | null) || '').trim();
    const fallbackDate = civil(row.date)!;
    const totalMinutes = Math.max(0, Math.round((data.effectiveSeconds ?? 0) / 60));
    const dayWeights = new Map<string, number>();
    const dayStarts = new Map<string, { instant: number; time: string }>();
    for (const segment of data.segments ?? []) {
      if (!segment.startedAt || !segment.endedAt || (segment.seconds ?? 0) <= 0) continue;
      const segmentStart = Date.parse(segment.startedAt);
      const segmentStartDate = civilDateInTimeZone(segment.startedAt, timezone);
      for (const part of splitByCivilDay(segment.startedAt, segment.endedAt, timezone)) {
        dayWeights.set(part.date, (dayWeights.get(part.date) ?? 0) + part.seconds);
        const partStart = {
          instant: segmentStart,
          time: part.date === segmentStartDate ? civilTime(segment.startedAt, timezone) : '00:00',
        };
        if (!dayStarts.has(part.date) || partStart.instant < dayStarts.get(part.date)!.instant)
          dayStarts.set(part.date, partStart);
      }
    }
    if (dayWeights.size === 0) dayWeights.set(fallbackDate, 1);
    const weightTotal = [...dayWeights.values()].reduce((sum, weight) => sum + weight, 0);
    const allocation = [...dayWeights].map(([date, weight]) => {
      const exact = (totalMinutes * weight) / weightTotal;
      return { date, minutes: Math.floor(exact), remainder: exact - Math.floor(exact) };
    });
    let remaining = totalMinutes - allocation.reduce((sum, item) => sum + item.minutes, 0);
    for (const item of [...allocation]
      .sort((a, b) => b.remainder - a.remainder || a.date.localeCompare(b.date))
      .slice(0, remaining))
      item.minutes += 1;
    return allocation
      .filter((item) => item.date >= from && item.date <= to)
      .map(({ date, minutes }) => ({
        sourceType: 'study_session',
        sourceId: row.id as string,
        occurrenceKey: `${started ?? (row.id as string)}:${date}`,
        kind: 'focus',
        date,
        time: dayStarts.has(date)
          ? dayStarts.get(date)!.time
          : started ? civilTime(started, timezone) : null,
        minutes,
        title: subject ? `Estudo: ${subject}` : 'Estudo',
        dueKind: null,
        done: true,
        projected: false,
        linkedTaskId: (row.task_id as string | null) ?? null,
      } satisfies CalendarItem));
  });
}
