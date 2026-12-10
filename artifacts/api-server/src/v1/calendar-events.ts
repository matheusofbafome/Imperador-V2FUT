// CAL-02/05 — compromissos independentes e importação ICS (somente leitura da origem).
// Migração 046: sem a tabela, as leituras devolvem vazio e os comandos recusam com mensagem clara.
import { randomUUID } from 'node:crypto';
import type {
  CalendarEvent,
  CalendarEventCommand,
  CalendarImportPreview,
  CalendarImportResult,
  CalendarItem,
  DomainEvent,
  OperationSource,
  Scope,
} from '@imperador/contracts';
import { DomainError, expandEvent, parseIcs } from '@imperador/domain';
import { iso, type Queryable } from './read-model';
import { effectiveTimeZoneName } from './timezone';

type Row = Record<string, unknown>;
export async function calendarEventsReady(tx: Queryable): Promise<boolean> {
  const { rows } = await tx.query("SELECT to_regclass('public.calendar_events')::text AS name");
  return Boolean((rows[0] as { name: string | null }).name);
}
function toEvent(row: Row): CalendarEvent {
  return {
    id: row.id as string,
    scope: row.scope as Scope,
    title: row.title as string,
    description: row.description as string,
    location: row.location as string,
    allDay: row.all_day as boolean,
    startDate: row.start_date as string,
    endDate: row.end_date as string,
    startTime: (row.start_time as string | null) ?? null,
    endTime: (row.end_time as string | null) ?? null,
    timezone: row.timezone as string,
    nature: row.nature as CalendarEvent['nature'],
    recurrence: row.recurrence as CalendarEvent['recurrence'],
    recurrenceUntil: (row.recurrence_until as string | null) ?? null,
    alertMinutes: (row.alert_minutes as number | null) ?? null,
    externalSource: (row.external_source as CalendarEvent['externalSource']) ?? null,
    externalId: (row.external_id as string | null) ?? null,
    externalCalendar: (row.external_calendar as string | null) ?? null,
    externalState: (row.external_state as CalendarEvent['externalState']) ?? null,
    externalSyncedAt: row.external_synced_at ? iso(row.external_synced_at as string | Date) : null,
    version: row.version as number,
    createdAt: iso(row.created_at as string | Date),
    updatedAt: iso(row.updated_at as string | Date),
  };
}
const columns = `id,scope,title,description,location,all_day,to_char(start_date,'YYYY-MM-DD') AS start_date,to_char(end_date,'YYYY-MM-DD') AS end_date,start_time,end_time,timezone,nature,recurrence,to_char(recurrence_until,'YYYY-MM-DD') AS recurrence_until,alert_minutes,external_source,external_id,external_calendar,external_state,external_synced_at,version,created_at,updated_at`;
/** Compromissos que tocam o período (séries recorrentes incluídas); a expansão é feita no domínio. */
export async function readCalendarEvents(
  tx: Queryable,
  owner: string,
  scope: Scope,
  from: string,
  to: string,
  includeRemoved = false,
): Promise<CalendarEvent[]> {
  if (!(await calendarEventsReady(tx))) return [];
  const rows = (
    await tx.query<Row>(
      `SELECT ${columns} FROM calendar_events WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND ($5::boolean OR external_state IS DISTINCT FROM 'removed_upstream')
       AND start_date <= $4::date AND (CASE WHEN recurrence='none' THEN end_date >= $3::date ELSE (recurrence_until IS NULL OR recurrence_until >= $3::date) END)
       ORDER BY start_date,start_time NULLS FIRST,id LIMIT 2000`,
      [owner, scope, from, to, includeRemoved],
    )
  ).rows;
  return rows.map(toEvent);
}
export async function readAllCalendarEvents(
  tx: Queryable,
  owner: string,
  scope: Scope,
  includeRemoved = false,
): Promise<CalendarEvent[]> {
  if (!(await calendarEventsReady(tx))) return [];
  const rows = (
    await tx.query<Row>(
      `SELECT ${columns} FROM calendar_events WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND ($3::boolean OR external_state IS DISTINCT FROM 'removed_upstream')
       ORDER BY start_date,start_time NULLS FIRST,id LIMIT 2000`,
      [owner, scope, includeRemoved],
    )
  ).rows;
  return rows.map(toEvent);
}
export async function readCalendarEventById(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
): Promise<CalendarEvent> {
  if (!(await calendarEventsReady(tx)))
    throw new DomainError('NOT_FOUND', 'Compromisso não encontrado neste âmbito.');
  const row = (
    await tx.query<Row>(
      `SELECT ${columns} FROM calendar_events WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL`,
      [owner, scope, id],
    )
  ).rows[0];
  if (!row) throw new DomainError('NOT_FOUND', 'Compromisso não encontrado neste âmbito.');
  return toEvent(row);
}
export function eventCalendarItems(events: readonly CalendarEvent[], from: string, to: string): CalendarItem[] {
  const items: CalendarItem[] = [];
  for (const event of events)
    for (const piece of expandEvent(event, from, to))
      items.push({
        sourceType: 'calendar_event',
        sourceId: event.id,
        occurrenceKey: `${piece.occurrenceKey}:${piece.date}`,
        kind: 'event',
        date: piece.date,
        time: piece.start === null ? null : `${String(Math.floor(piece.start / 60)).padStart(2, '0')}:${String(piece.start % 60).padStart(2, '0')}`,
        minutes: piece.start === null || piece.end === null ? null : piece.end - piece.start,
        title: event.title,
        dueKind: null,
        done: false,
        projected: event.recurrence !== 'none',
        linkedTaskId: null,
        allDay: event.allDay,
        nature: event.nature,
        location: event.location || null,
        external: event.externalSource,
      });
  return items;
}
/** Ocupação de tempo (sem conteúdo) de compromissos num dia: usada na capacidade e em conflitos. */
export function eventBusyForDay(events: readonly CalendarEvent[], date: string) {
  const busy: Array<{ key: string; time: string | null; minutes: number | null; class: 'fixed' | 'flexible' | 'informational'; title: string }> = [];
  for (const event of events)
    for (const piece of expandEvent(event, date, date)) {
      if (piece.start === null || piece.end === null) {
        busy.push({ key: `event:${event.id}:${date}`, time: null, minutes: null, class: 'informational', title: event.title });
        continue;
      }
      busy.push({
        key: `event:${event.id}:${date}`,
        time: `${String(Math.floor(piece.start / 60)).padStart(2, '0')}:${String(piece.start % 60).padStart(2, '0')}`,
        minutes: Math.max(0, Math.min(1440, piece.end) - piece.start),
        class: event.nature,
        title: event.title,
      });
    }
  return busy;
}

async function load(tx: Queryable, owner: string, scope: Scope, id: string): Promise<CalendarEvent> {
  const row = (
    await tx.query<Row>(`SELECT ${columns} FROM calendar_events WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL FOR UPDATE`, [owner, scope, id])
  ).rows[0];
  if (!row) throw new DomainError('NOT_FOUND', 'Compromisso não encontrado neste âmbito.');
  return toEvent(row);
}
const same = (a: CalendarEvent, b: Partial<CalendarEvent>) =>
  (['title', 'description', 'location', 'allDay', 'startDate', 'endDate', 'startTime', 'endTime', 'recurrence', 'recurrenceUntil'] as const).every((k) => a[k] === b[k]);

export async function executeCalendarEvent(
  tx: Queryable,
  owner: string,
  command: CalendarEventCommand,
  now: string,
  source: OperationSource,
): Promise<{ entityId: string; projectId: string | null; eventType: DomainEvent['type']; before: unknown; after: unknown }> {
  if (!(await calendarEventsReady(tx)))
    throw new DomainError('INVALID_STATE', 'O calendário ainda não recebeu a atualização do banco (046).');
  const scope = command.scope;
  const timezone = await effectiveTimeZoneName(tx, owner);
  if (command.type === 'calendarEvent.create') {
    const id = randomUUID();
    await tx.query(
      `INSERT INTO calendar_events(id,owner_id,scope,title,description,location,all_day,start_date,end_date,start_time,end_time,timezone,nature,recurrence,recurrence_until,alert_minutes,source,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$18)`,
      [id, owner, scope, command.title, command.description, command.location, command.allDay, command.startDate, command.endDate, command.startTime, command.endTime, timezone, command.nature, command.recurrence, command.recurrenceUntil, command.alertMinutes, source, now],
    );
    return { entityId: id, projectId: null, eventType: 'calendarEvent.created', before: null, after: { id, version: 1, title: command.title, startDate: command.startDate } };
  }
  if (command.type === 'calendarEvent.update' || command.type === 'calendarEvent.delete') {
    const before = await load(tx, owner, scope, command.eventId);
    if (before.version !== command.expectedVersion)
      throw new DomainError('VERSION_CONFLICT', 'O compromisso mudou. Revise a versão atual.');
    if (command.type === 'calendarEvent.delete') {
      await tx.query('UPDATE calendar_events SET deleted_at=$2,updated_at=$2,version=version+1 WHERE id=$1', [before.id, now]);
      return { entityId: before.id, projectId: null, eventType: 'calendarEvent.deleted', before: { id: before.id, version: before.version, title: before.title }, after: { id: before.id, deleted: true } };
    }
    await tx.query(
      `UPDATE calendar_events SET title=$2,description=$3,location=$4,all_day=$5,start_date=$6,end_date=$7,start_time=$8,end_time=$9,nature=$10,recurrence=$11,recurrence_until=$12,alert_minutes=$13,timezone=$14,version=version+1,updated_at=$15,source=$16 WHERE id=$1`,
      [before.id, command.title, command.description, command.location, command.allDay, command.startDate, command.endDate, command.startTime, command.endTime, command.nature, command.recurrence, command.recurrenceUntil, command.alertMinutes, timezone, now, source],
    );
    return { entityId: before.id, projectId: null, eventType: 'calendarEvent.updated', before: { id: before.id, version: before.version, title: before.title }, after: { id: before.id, version: before.version + 1, title: command.title } };
  }
  // Importação ICS: cópias locais identificadas pelo UID. Nada é escrito ou apagado na origem.
  const parsed = parseIcs(command.content, timezone);
  const result: CalendarImportResult = { created: 0, updated: 0, unchanged: 0, skipped: parsed.skipped };
  const calendar = command.calendarName;
  const batch = randomUUID();
  for (const { uid, input } of parsed.events) {
    const found = (
      await tx.query<Row>(`SELECT ${columns} FROM calendar_events WHERE owner_id=$1 AND scope=$2 AND external_source='ics' AND external_id=$3 AND deleted_at IS NULL FOR UPDATE`, [owner, scope, uid])
    ).rows[0];
    if (!found) {
      await tx.query(
        `INSERT INTO calendar_events(id,owner_id,scope,title,description,location,all_day,start_date,end_date,start_time,end_time,timezone,nature,recurrence,recurrence_until,alert_minutes,external_source,external_id,external_calendar,external_state,external_synced_at,source,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'fixed',$13,$14,NULL,'ics',$15,$16,'imported',$17,$18,$17,$17)`,
        [randomUUID(), owner, scope, input.title, input.description, input.location, input.allDay, input.startDate, input.endDate, input.startTime, input.endTime, timezone, input.recurrence, input.recurrenceUntil, uid, calendar, now, source],
      );
      result.created += 1;
      continue;
    }
    const existing = toEvent(found);
    if (same(existing, input) && existing.externalState === 'imported') {
      await tx.query('UPDATE calendar_events SET external_synced_at=$2 WHERE id=$1', [existing.id, now]);
      result.unchanged += 1;
      continue;
    }
    await tx.query(
      `UPDATE calendar_events SET title=$2,description=$3,location=$4,all_day=$5,start_date=$6,end_date=$7,start_time=$8,end_time=$9,recurrence=$10,recurrence_until=$11,external_state='imported',external_calendar=COALESCE($12,external_calendar),external_synced_at=$13,version=version+1,updated_at=$13 WHERE id=$1`,
      [existing.id, input.title, input.description, input.location, input.allDay, input.startDate, input.endDate, input.startTime, input.endTime, input.recurrence, input.recurrenceUntil, calendar, now],
    );
    result.updated += 1;
  }
  // Itens que sumiram do arquivo são apenas marcados; a cópia local nunca é apagada em silêncio.
  if (calendar) {
    const uids = parsed.events.map((e) => e.uid);
    await tx.query(
      `UPDATE calendar_events SET external_state='removed_upstream',version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND external_source='ics' AND external_calendar=$3 AND deleted_at IS NULL AND external_state IS DISTINCT FROM 'removed_upstream' AND NOT (external_id = ANY($5::text[]))`,
      [owner, scope, calendar, now, uids],
    );
  }
  return { entityId: batch, projectId: null, eventType: 'calendarImport.completed', before: null, after: result };
}

/** Prévia da importação ICS: mesma leitura do arquivo e mesma comparação por UID, sem gravar nada. */
export async function readIcsPreview(tx: Queryable, owner: string, scope: Scope, content: string): Promise<CalendarImportPreview> {
  const timezone = await effectiveTimeZoneName(tx, owner);
  const parsed = parseIcs(content, timezone);
  const result: CalendarImportPreview = { created: 0, updated: 0, unchanged: 0, skipped: parsed.skipped, total: parsed.events.length };
  for (const { uid, input } of parsed.events) {
    const found = (
      await tx.query<Row>(`SELECT ${columns} FROM calendar_events WHERE owner_id=$1 AND scope=$2 AND external_source='ics' AND external_id=$3 AND deleted_at IS NULL`, [owner, scope, uid])
    ).rows[0];
    if (!found) result.created += 1;
    else if (same(toEvent(found), input) && toEvent(found).externalState === 'imported') result.unchanged += 1;
    else result.updated += 1;
  }
  return result;
}
