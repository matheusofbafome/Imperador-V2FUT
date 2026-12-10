// CAL-02/04/05 — compromissos independentes, expansão de recorrência, importação ICS e conflitos.
// Regras puras; datas e horas civis no fuso do dono. Dados externos nunca são escritos de volta.
import type {
  CalendarConflict,
  CalendarEventCommand,
  CalendarEventInput,
  CalendarNature,
  CalendarRecurrence,
  Command,
  OccupancyClass,
  OccupancyInterval,
} from '@imperador/contracts';
import { DomainError, integer, parseId, parseScope, text } from './index';
import { parseCivilDate } from './task-planning';
import { parseTaskTime } from './task-depth';

const invalid = (message: string): never => {
  throw new DomainError('VALIDATION_ERROR', message);
};
export const calendarNatures: readonly CalendarNature[] = ['fixed', 'flexible'];
export const calendarRecurrences: readonly CalendarRecurrence[] = ['none', 'daily', 'weekly', 'monthly', 'yearly'];
export const MAX_ICS_BYTES = 1_000_000;
export const MAX_ICS_EVENTS = 500;
const minutesOf = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const dayMs = 86_400_000;
const toDayNumber = (day: string) => Math.floor(Date.parse(`${day}T00:00:00Z`) / dayMs);
const fromDayNumber = (n: number) => new Date(n * dayMs).toISOString().slice(0, 10);
export const addCivilDays = (day: string, amount: number) => fromDayNumber(toDayNumber(day) + amount);
function addMonthsClamped(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12),
    month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Valida e normaliza o conteúdo de um compromisso (criação, edição e importação). */
export function parseCalendarEventInput(raw: Record<string, unknown>): CalendarEventInput {
  const allDay = raw.allDay === true;
  if (raw.allDay !== undefined && typeof raw.allDay !== 'boolean') invalid('Dia inteiro deve ser verdadeiro ou falso.');
  const startDate = parseCivilDate(raw.startDate ?? null) ?? invalid('Informe a data de início.');
  const endDate = parseCivilDate(raw.endDate ?? raw.startDate ?? null) ?? invalid('Informe a data de fim.');
  if (endDate < startDate) invalid('O fim vem antes do início.');
  let startTime: string | null = null;
  let endTime: string | null = null;
  if (!allDay) {
    startTime = parseTaskTime(raw.startTime ?? null) ?? invalid('Informe o horário de início.');
    endTime = parseTaskTime(raw.endTime ?? null) ?? invalid('Informe o horário de fim.');
    if (endDate === startDate && minutesOf(endTime) <= minutesOf(startTime))
      invalid('O horário de fim precisa ser depois do início.');
  } else if (raw.startTime != null || raw.endTime != null) invalid('Compromisso de dia inteiro não tem horário.');
  const nature = raw.nature === undefined ? 'fixed' : raw.nature;
  if (!calendarNatures.includes(nature as CalendarNature)) invalid('Escolha compromisso fixo ou flexível.');
  const recurrence = raw.recurrence === undefined ? 'none' : raw.recurrence;
  if (!calendarRecurrences.includes(recurrence as CalendarRecurrence)) invalid('Recorrência inválida.');
  const recurrenceUntil = raw.recurrenceUntil == null ? null : parseCivilDate(raw.recurrenceUntil);
  if (recurrenceUntil && recurrenceUntil < startDate) invalid('A recorrência termina antes do início.');
  if (recurrence === 'none' && recurrenceUntil) invalid('Informe a recorrência para usar uma data final.');
  const alertMinutes = raw.alertMinutes == null ? null : integer(raw.alertMinutes, 'Alerta', 0);
  if (alertMinutes !== null && alertMinutes > 10080) invalid('O alerta pode antecipar no máximo 7 dias.');
  return {
    title: text(raw.title, 'Título do compromisso', 180, true, false),
    description: raw.description == null ? '' : text(raw.description, 'Descrição', 4000, false),
    location: raw.location == null ? '' : text(raw.location, 'Local', 300, false, false),
    allDay,
    startDate,
    endDate,
    startTime,
    endTime,
    nature: nature as CalendarNature,
    recurrence: recurrence as CalendarRecurrence,
    recurrenceUntil,
    alertMinutes,
  };
}
const inputKeys = [
  'title',
  'description',
  'location',
  'allDay',
  'startDate',
  'endDate',
  'startTime',
  'endTime',
  'nature',
  'recurrence',
  'recurrenceUntil',
  'alertMinutes',
];
export const calendarEventCommandTypes = ['calendarEvent.create', 'calendarEvent.update', 'calendarEvent.delete', 'calendarImport.ics'] as const;
export function isCalendarEventCommand(value: { type: string }): value is CalendarEventCommand {
  return (calendarEventCommandTypes as readonly string[]).includes(value.type);
}
export function parseCalendarEventCommand(value: unknown): Command | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !isCalendarEventCommand(value as { type: string })) return null;
  const raw = value as Record<string, unknown>;
  const scope = parseScope(raw.scope);
  const only = (keys: string[]) => {
    if (Object.keys(raw).some((key) => !keys.includes(key)))
      invalid('O pedido contém campos ausentes ou desconhecidos.');
  };
  switch (raw.type) {
    case 'calendarEvent.create':
      only(['type', 'scope', ...inputKeys]);
      return { type: 'calendarEvent.create', scope, ...parseCalendarEventInput(raw) } as Command;
    case 'calendarEvent.update':
      only(['type', 'scope', 'eventId', 'expectedVersion', ...inputKeys]);
      return {
        type: 'calendarEvent.update',
        scope,
        eventId: parseId(raw.eventId, 'Compromisso'),
        expectedVersion: integer(raw.expectedVersion, 'Versão', 1),
        ...parseCalendarEventInput(raw),
      } as Command;
    case 'calendarEvent.delete':
      only(['type', 'scope', 'eventId', 'expectedVersion']);
      return {
        type: 'calendarEvent.delete',
        scope,
        eventId: parseId(raw.eventId, 'Compromisso'),
        expectedVersion: integer(raw.expectedVersion, 'Versão', 1),
      };
    default: {
      only(['type', 'scope', 'content', 'calendarName']);
      if (typeof raw.content !== 'string' || !raw.content.includes('BEGIN:VCALENDAR'))
        invalid('Envie o conteúdo de um arquivo ICS válido.');
      if (new TextEncoder().encode(raw.content as string).length > MAX_ICS_BYTES)
        invalid('O arquivo ICS é grande demais (máximo de 1 MB).');
      return {
        type: 'calendarImport.ics',
        scope,
        content: raw.content as string,
        calendarName: raw.calendarName == null ? null : text(raw.calendarName, 'Nome do calendário', 120, false, false),
      };
    }
  }
}

// --- Expansão de recorrência ------------------------------------------------------------------
export interface EventPiece {
  date: string;
  /** Minutos desde 00:00; null em dia inteiro. */
  start: number | null;
  end: number | null;
  occurrenceKey: string;
}
/** Peças diárias de um compromisso dentro de [from, to] (no máximo 400). */
export function expandEvent(
  event: Pick<CalendarEventInput, 'allDay' | 'startDate' | 'endDate' | 'startTime' | 'endTime' | 'recurrence' | 'recurrenceUntil'>,
  from: string,
  to: string,
): EventPiece[] {
  const span = toDayNumber(event.endDate) - toDayNumber(event.startDate);
  const pieces: EventPiece[] = [];
  const emit = (occurrenceStart: string) => {
    for (let offset = 0; offset <= span; offset += 1) {
      const date = addCivilDays(occurrenceStart, offset);
      if (date < from || date > to) continue;
      pieces.push({
        date,
        start: event.allDay ? null : offset === 0 ? minutesOf(event.startTime!) : 0,
        end: event.allDay ? null : offset === span ? minutesOf(event.endTime!) : 1440,
        occurrenceKey: occurrenceStart,
      });
    }
  };
  if (event.recurrence === 'none') {
    emit(event.startDate);
    return pieces;
  }
  const until = event.recurrenceUntil ?? to;
  const stepDays = event.recurrence === 'daily' ? 1 : event.recurrence === 'weekly' ? 7 : 0;
  if (stepDays) {
    const first = toDayNumber(event.startDate);
    const skip = Math.max(0, Math.floor((toDayNumber(from) - span - first) / stepDays));
    for (let n = skip; n < skip + 400; n += 1) {
      const start = fromDayNumber(first + n * stepDays);
      if (start > to || start > until) break;
      emit(start);
    }
  } else {
    const step = event.recurrence === 'monthly' ? 1 : 12;
    for (let n = 0; n < 5000; n += 1) {
      const start = addMonthsClamped(event.startDate, n * step);
      if (start > to || start > until) break;
      emit(start);
    }
  }
  return pieces.slice(0, 400);
}

// --- Conflitos (CAL-04) -----------------------------------------------------------------------
/**
 * Conflito real: dois compromissos fixos se sobrepõem. Sobreposição planejada: ao menos um lado é
 * flexível. Reservas opcionais e informações sem impacto temporal nunca geram conflito.
 */
export function detectConflicts(intervals: readonly OccupancyInterval[]): CalendarConflict[] {
  const counted = intervals.filter((i) => (i.class === 'fixed' || i.class === 'flexible') && i.end > i.start);
  const conflicts: CalendarConflict[] = [];
  const byDate = new Map<string, OccupancyInterval[]>();
  for (const item of counted) byDate.set(item.date, [...(byDate.get(item.date) ?? []), item]);
  for (const [date, list] of byDate) {
    const sorted = [...list].sort((a, b) => a.start - b.start || a.key.localeCompare(b.key));
    for (let i = 0; i < sorted.length; i += 1)
      for (let j = i + 1; j < sorted.length && sorted[j].start < sorted[i].end; j += 1) {
        const a = sorted[i],
          b = sorted[j];
        conflicts.push({
          kind: a.class === 'fixed' && b.class === 'fixed' ? 'fixed_conflict' : 'flexible_overlap',
          date,
          a: a.key,
          b: b.key,
          start: Math.max(a.start, b.start),
          end: Math.min(a.end, b.end),
        });
      }
  }
  return conflicts.slice(0, 200);
}
export type { OccupancyClass };

// --- Importação ICS (CAL-05) ------------------------------------------------------------------
export interface IcsEvent {
  uid: string;
  input: CalendarEventInput;
}
export interface IcsParse {
  events: IcsEvent[];
  skipped: Array<{ uid: string | null; reason: string }>;
}
function unfold(content: string): string[] {
  const lines: string[] = [];
  for (const raw of content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && lines.length) lines[lines.length - 1] += raw.slice(1);
    else lines.push(raw);
  }
  return lines;
}
const unescapeText = (value: string) =>
  value.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
function offsetMinutes(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - instant) / 60000);
}
const validZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};
/** Data/hora local em `zone` para o fuso do dono. */
function convert(date: string, time: string, zone: string, target: string): { date: string; time: string } {
  const guess = Date.parse(`${date}T${time}:00Z`);
  let instant = guess - offsetMinutes(guess, zone) * 60000;
  instant = guess - offsetMinutes(instant, zone) * 60000;
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: target,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(instant));
  return { date: parts.slice(0, 10), time: parts.slice(11, 16) };
}
interface Stamp {
  date: string;
  time: string | null;
}
function parseStamp(value: string, params: string, ownerZone: string): Stamp | null {
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (date) return { date: `${date[1]}-${date[2]}-${date[3]}`, time: null };
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(value);
  if (!dt) return null;
  const day = `${dt[1]}-${dt[2]}-${dt[3]}`,
    time = `${dt[4]}:${dt[5]}`;
  if (dt[7]) return convert(day, time, 'UTC', ownerZone);
  const tzid = /TZID=([^;:]+)/i.exec(params)?.[1];
  if (tzid && validZone(tzid)) return convert(day, time, tzid, ownerZone);
  return { date: day, time };
}
/**
 * Lê eventos de um arquivo ICS (somente leitura). Converte horários para o fuso do dono, registra o
 * UID como identificador externo e recusa, com motivo, o que não consegue representar com fidelidade.
 */
export function parseIcs(content: string, ownerZone: string): IcsParse {
  const events: IcsEvent[] = [];
  const skipped: IcsParse['skipped'] = [];
  const seen = new Set<string>();
  let current: Array<{ name: string; params: string; value: string }> | null = null;
  for (const line of unfold(content)) {
    if (line === 'BEGIN:VEVENT') {
      current = [];
      continue;
    }
    if (line === 'END:VEVENT' && current) {
      const props = current;
      current = null;
      const get = (name: string) => props.find((p) => p.name === name);
      const uid = get('UID')?.value.trim() || null;
      if (events.length + skipped.length >= MAX_ICS_EVENTS) {
        skipped.push({ uid, reason: 'LIMIT' });
        continue;
      }
      try {
        if (!uid) throw new Error('SEM_UID');
        if (get('RECURRENCE-ID')) throw new Error('EXCECAO_DE_SERIE_NAO_SUPORTADA');
        if (seen.has(uid)) throw new Error('UID_DUPLICADO');
        const start = get('DTSTART');
        if (!start) throw new Error('SEM_INICIO');
        const s = parseStamp(start.value.trim(), start.params, ownerZone);
        if (!s) throw new Error('INICIO_INVALIDO');
        const endProp = get('DTEND');
        let e = endProp ? parseStamp(endProp.value.trim(), endProp.params, ownerZone) : null;
        const allDay = s.time === null;
        let endDate = allDay ? addCivilDays((e ?? { date: addCivilDays(s.date, 1) }).date, -1) : (e?.date ?? s.date);
        let endTime = allDay ? null : (e?.time ?? s.time);
        if (!allDay && !e) {
          const duration = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(get('DURATION')?.value.trim() ?? '');
          const minutes = duration ? Number(duration[1] ?? 0) * 1440 + Number(duration[2] ?? 0) * 60 + Number(duration[3] ?? 0) : 60;
          const total = minutesOf(s.time!) + minutes;
          endDate = addCivilDays(s.date, Math.floor(total / 1440));
          endTime = `${String(Math.floor((total % 1440) / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
        }
        if (endDate < s.date) endDate = s.date;
        if (!allDay && endDate === s.date && minutesOf(endTime!) <= minutesOf(s.time!)) endTime = '23:59';
        let recurrence: CalendarRecurrence = 'none';
        let recurrenceUntil: string | null = null;
        const rrule = get('RRULE')?.value.trim();
        if (rrule) {
          const rule = Object.fromEntries(rrule.split(';').map((part) => part.split('=') as [string, string]));
          const freq = String(rule.FREQ ?? '').toLowerCase();
          const map: Record<string, CalendarRecurrence> = { daily: 'daily', weekly: 'weekly', monthly: 'monthly', yearly: 'yearly' };
          if (!map[freq] || (rule.INTERVAL && rule.INTERVAL !== '1') || rule.BYDAY || rule.BYMONTHDAY || rule.BYSETPOS || rule.COUNT)
            throw new Error('RECORRENCIA_NAO_SUPORTADA');
          recurrence = map[freq];
          if (rule.UNTIL) recurrenceUntil = parseStamp(rule.UNTIL, '', ownerZone)?.date ?? null;
        }
        const input = parseCalendarEventInput({
          title: unescapeText(get('SUMMARY')?.value ?? '').trim().slice(0, 180) || 'Compromisso sem título',
          description: unescapeText(get('DESCRIPTION')?.value ?? '').slice(0, 4000),
          location: unescapeText(get('LOCATION')?.value ?? '').slice(0, 300),
          allDay,
          startDate: s.date,
          endDate,
          startTime: s.time,
          endTime,
          nature: 'fixed',
          recurrence,
          recurrenceUntil,
          alertMinutes: null,
        });
        seen.add(uid);
        events.push({ uid, input });
      } catch (error) {
        skipped.push({ uid, reason: error instanceof DomainError ? error.message : (error as Error).message });
      }
      continue;
    }
    if (!current) continue;
    const match = /^([A-Za-z0-9-]+)((?:;[^:]*)*):(.*)$/.exec(line);
    if (match) current.push({ name: match[1].toUpperCase(), params: match[2], value: match[3] });
  }
  return { events, skipped };
}
