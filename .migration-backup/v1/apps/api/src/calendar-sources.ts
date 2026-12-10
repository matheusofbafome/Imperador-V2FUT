// G1 — fontes adicionais do calendário unificado: marcos de projetos e blocos de foco registrados.
// Uma verdade, outra vista: cada item aponta o registro de origem pelo próprio ID, sem cópia.
import type { CalendarItem, Scope } from '@imperador/contracts';
import { iso, type Queryable } from './read-model';
import { civil } from './studies-storage';

type Row = Record<string, unknown>;

/** Hora civil hh:mm de um instante no fuso informado. */
export function civilTime(at: string | Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(at));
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
         AND s.date BETWEEN $3::date AND $4::date
       ORDER BY s.date, s.data->>'startedAt', s.id`,
      [owner, scope, from, to],
    )
  ).rows;
  return rows.map((row) => {
    const data = (row.data ?? {}) as { startedAt?: string | null; effectiveSeconds?: number };
    const started = data.startedAt ? iso(data.startedAt) : null;
    const subject = ((row.subject_name as string | null) || (row.topic as string | null) || '').trim();
    return {
      sourceType: 'study_session',
      sourceId: row.id as string,
      occurrenceKey: started ?? (row.id as string),
      kind: 'focus',
      date: civil(row.date)!,
      time: started ? civilTime(started, timezone) : null,
      minutes: Math.max(0, Math.round((data.effectiveSeconds ?? 0) / 60)),
      title: subject ? `Estudo: ${subject}` : 'Estudo',
      dueKind: null,
      done: true,
      projected: false,
      linkedTaskId: (row.task_id as string | null) ?? null,
    } satisfies CalendarItem;
  });
}
