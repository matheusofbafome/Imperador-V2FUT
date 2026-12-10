// V2 — Camada temporal canônica (regras puras, sem I/O).
// Separa explicitamente datas civis (AAAA-MM-DD), horários locais (HH:mm) e instantes UTC (ISO-8601 com Z).
import type {
  CivilDate,
  CivilDayUtcBounds,
  CivilMonth,
  CivilTime,
  EffectiveTimeZone,
  UtcInstant,
} from '@imperador/contracts';
import { DomainError } from './index';

export const DEFAULT_TIME_ZONE = 'Europe/Madrid';

const DAY_MS = 86_400_000;
const CIVIL_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CIVIL_TIME_RE = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
const CIVIL_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const IANA_TZ_RE = /^(?:UTC|GMT|Etc\/GMT(?:[+-]\d{1,2})?|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2})$/;
const ISO_INSTANT_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function invalid(message: string, field?: string): never {
  throw new DomainError('VALIDATION_ERROR', message, field ? { field, retryable: false } : { retryable: false });
}

/** Valida um fuso horário IANA aceito pelo motor Intl (ex.: Europe/Madrid, America/Sao_Paulo, UTC). */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 64) return false;
  if (!IANA_TZ_RE.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function parseTimeZone(value: unknown, field = 'timeZone'): string {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!isValidTimeZone(normalized)) {
    invalid('Fuso horário: use um nome IANA válido, como Europe/Madrid ou America/Sao_Paulo.', field);
  }
  return normalized;
}

/**
 * Resolve o fuso efetivo do proprietário de forma determinística, sem depender do fuso da máquina servidora.
 * Precedência: Política de Programação → Configurações do proprietário → padrão do sistema (Europe/Madrid).
 */
export function resolveEffectiveTimeZone(input?: {
  schedulingPolicyTimeZone?: string | null;
  ownerSettingsTimeZone?: string | null;
}): EffectiveTimeZone {
  const policyTz =
    input?.schedulingPolicyTimeZone && isValidTimeZone(input.schedulingPolicyTimeZone)
      ? input.schedulingPolicyTimeZone
      : null;
  const settingsTz =
    input?.ownerSettingsTimeZone && isValidTimeZone(input.ownerSettingsTimeZone)
      ? input.ownerSettingsTimeZone
      : null;
  if (policyTz) {
    return {
      effective: policyTz,
      source: 'scheduling_policy',
      defaultTimeZone: DEFAULT_TIME_ZONE,
      ownerSettingsTimeZone: settingsTz,
      schedulingPolicyTimeZone: policyTz,
    };
  }
  if (settingsTz) {
    return {
      effective: settingsTz,
      source: 'owner_settings',
      defaultTimeZone: DEFAULT_TIME_ZONE,
      ownerSettingsTimeZone: settingsTz,
      schedulingPolicyTimeZone: null,
    };
  }
  return {
    effective: DEFAULT_TIME_ZONE,
    source: 'default',
    defaultTimeZone: DEFAULT_TIME_ZONE,
    ownerSettingsTimeZone: null,
    schedulingPolicyTimeZone: null,
  };
}

/** Valida uma data civil (AAAA-MM-DD) aceitando null. Rejeita datas inexistentes como 2026-02-31. */
export function parseCivilDate(value: unknown, field = 'date'): CivilDate | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !CIVIL_DATE_RE.test(value) || value.startsWith('0000')) {
    invalid('Informe uma data válida no formato AAAA-MM-DD.', field);
  }
  const parsed = new Date(`${value}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    invalid('Esta data não existe no calendário.', field);
  }
  return value;
}

/** Valida uma data civil obrigatória (AAAA-MM-DD). */
export function requireCivilDate(value: unknown, field = 'date', label = 'Data'): CivilDate {
  const parsed = parseCivilDate(value ?? null, field);
  if (!parsed) invalid(`Informe ${label}.`, field);
  return parsed;
}

/** Valida um horário civil (HH:mm, 00:00–23:59) aceitando null/undefined. */
export function parseCivilTime(value: unknown, field = 'time'): CivilTime | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !CIVIL_TIME_RE.test(value)) {
    invalid('Informe o horário no formato HH:MM (00:00 a 23:59).', field);
  }
  return value;
}

/** Valida um mês civil (AAAA-MM). */
export function parseCivilMonth(value: unknown, field = 'month', label = 'Mês'): CivilMonth {
  if (typeof value !== 'string' || !CIVIL_MONTH_RE.test(value) || value.startsWith('0000')) {
    invalid(`${label}: use o formato AAAA-MM.`, field);
  }
  return value;
}

/**
 * Valida um instante UTC ou com deslocamento explícito (ISO-8601 com Z ou ±HH:MM)
 * e devolve sua forma canônica em UTC (terminando em Z). Recusa timestamps sem fuso explícito.
 */
export function parseUtcInstant(value: unknown, field = 'instant'): UtcInstant {
  if (typeof value !== 'string' || !ISO_INSTANT_RE.test(value)) {
    invalid('Informe um instante ISO-8601 válido com fuso explícito (ex.: 2026-12-10T15:00:00Z).', field);
  }
  parseCivilDate(value.slice(0, 10), field);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    invalid('Instante temporal inválido.', field);
  }
  return date.toISOString();
}

export function toUtcInstant(value: Date | string, field = 'instant'): UtcInstant {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) invalid('Instante temporal inválido.', field);
    return value.toISOString();
  }
  return parseUtcInstant(value, field);
}

/** Minutos desde 00:00 para um horário civil HH:mm válido. */
export function civilTimeToMinutes(time: CivilTime): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

function asValidDate(instant: Date | string, field = 'instant'): Date {
  const d = instant instanceof Date ? instant : new Date(instant);
  if (!Number.isFinite(d.getTime())) invalid('Instante temporal inválido.', field);
  return d;
}

function zonedParts(instant: Date, timeZone: string) {
  const tz = parseTimeZone(timeZone, 'timeZone');
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '00';
  const rawHour = get('hour');
  const hour = rawHour === '24' ? '00' : rawHour;
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour,
    minute: get('minute'),
    second: get('second'),
  };
}

/** Data civil (AAAA-MM-DD) correspondente ao instante UTC no fuso especificado. */
export function civilDateInTimeZone(instant: Date | string, timeZone: string): CivilDate {
  const p = zonedParts(asValidDate(instant), timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Horário local (HH:mm, 00:00–23:59) correspondente ao instante UTC no fuso especificado. */
export function civilTimeInTimeZone(instant: Date | string, timeZone: string): CivilTime {
  const p = zonedParts(asValidDate(instant), timeZone);
  return `${p.hour}:${p.minute}`;
}

/** Minutos decorridos desde 00:00 no fuso especificado (0..1439). */
export function civilMinutesInTimeZone(instant: Date | string, timeZone: string): number {
  return civilTimeToMinutes(civilTimeInTimeZone(instant, timeZone));
}

/** Deslocamento em minutos do fuso em relação ao UTC no instante fornecido (positivo a leste de UTC). */
export function timeZoneOffsetMinutes(instantMs: number, timeZone: string): number {
  const p = zonedParts(new Date(instantMs), timeZone);
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return Math.round((asUtc - instantMs) / 60_000);
}

/**
 * Converte data civil + horário local em um fuso para instante UTC canônico.
 * Em transições de horário de verão:
 * - Ambiguidade (volta de 1h): escolhe de forma determinística a primeira ocorrência (pré-transição).
 * - Lacuna (avanço de 1h): avança para o instante equivalente após a lacuna (comportamento compatível).
 */
export function civilDateTimeToUtcInstant(
  date: CivilDate,
  time: CivilTime,
  timeZone: string,
): UtcInstant {
  const validDate = requireCivilDate(date, 'date');
  const validTime = parseCivilTime(time, 'time');
  if (!validTime) invalid('Informe o horário no formato HH:MM.', 'time');
  const tz = parseTimeZone(timeZone, 'timeZone');
  const guess = Date.parse(`${validDate}T${validTime}:00Z`);
  const approx = guess - timeZoneOffsetMinutes(guess, tz) * 60_000;
  const earlyOff = timeZoneOffsetMinutes(approx - 6 * 3_600_000, tz);
  const lateOff = timeZoneOffsetMinutes(approx + 6 * 3_600_000, tz);

  const candEarly = guess - earlyOff * 60_000;
  const earlyLocal = zonedParts(new Date(candEarly), tz);
  if (`${earlyLocal.year}-${earlyLocal.month}-${earlyLocal.day}` === validDate && `${earlyLocal.hour}:${earlyLocal.minute}` === validTime) {
    return new Date(candEarly).toISOString();
  }

  if (lateOff !== earlyOff) {
    const candLate = guess - lateOff * 60_000;
    const lateLocal = zonedParts(new Date(candLate), tz);
    if (`${lateLocal.year}-${lateLocal.month}-${lateLocal.day}` === validDate && `${lateLocal.hour}:${lateLocal.minute}` === validTime) {
      return new Date(candLate).toISOString();
    }
  }

  // Lacuna de horário de verão (spring-forward): avança pelo deslocamento pré-transição.
  return new Date(candEarly).toISOString();
}

/** Converte data/hora civil de `fromTimeZone` para `toTimeZone`, retornando data, hora e instante UTC. */
export function convertCivilDateTime(
  date: CivilDate,
  time: CivilTime,
  fromTimeZone: string,
  toTimeZone: string,
): { date: CivilDate; time: CivilTime; instant: UtcInstant } {
  const instant = civilDateTimeToUtcInstant(date, time, fromTimeZone);
  return {
    date: civilDateInTimeZone(instant, toTimeZone),
    time: civilTimeInTimeZone(instant, toTimeZone),
    instant,
  };
}

/** Limites exatos em UTC [start, end) de um dia civil em determinado fuso (sensível ao horário de verão). */
export function utcDayBoundsInTimeZone(date: CivilDate, timeZone: string): CivilDayUtcBounds {
  const validDate = requireCivilDate(date, 'date');
  const tz = parseTimeZone(timeZone, 'timeZone');
  const start = civilDateTimeToUtcInstant(validDate, '00:00', tz);
  const end = civilDateTimeToUtcInstant(addCivilDays(validDate, 1), '00:00', tz);
  const durationMinutes = Math.round((Date.parse(end) - Date.parse(start)) / 60_000);
  return { date: validDate, timeZone: tz, start, end, durationMinutes };
}

/** Número de dias civis desde 1970-01-01 (aritmética pura em UTC, sem fuso). */
export function civilDayNumber(day: CivilDate): number {
  const valid = requireCivilDate(day, 'date');
  return Math.floor(Date.parse(`${valid}T00:00:00Z`) / DAY_MS);
}

/** Soma dias a uma data civil (AAAA-MM-DD), imune a horário de verão e fuso da máquina. */
export function addCivilDays(day: CivilDate, amount: number): CivilDate {
  const valid = requireCivilDate(day, 'date');
  const date = new Date(`${valid}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** Diferença em dias civis (`to - from`). */
export function diffCivilDays(from: CivilDate, to: CivilDate): number {
  return civilDayNumber(to) - civilDayNumber(from);
}

/**
 * Soma meses preservando o dia âncora; quando o mês de destino tem menos dias, recua para o último dia do mês.
 * Ex.: 2026-01-31 + 1 mês → 2026-02-28; com anchorDay 31 + 1 mês → 2026-03-31.
 */
export function addCivilMonthsClamped(day: CivilDate, months: number, anchorDay?: number): CivilDate {
  const valid = requireCivilDate(day, 'date');
  const [y, m, d] = valid.split('-').map(Number);
  const targetAnchor = anchorDay ?? d;
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  if (year < 1 || year > 9999) invalid('A data calculada ultrapassa o calendário aceito.', 'date');
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(targetAnchor, last)).padStart(2, '0')}`;
}

/** Dia da semana de uma data civil (0 = domingo … 6 = sábado), independente de fuso. */
export function civilWeekday(day: CivilDate): number {
  const valid = requireCivilDate(day, 'date');
  return new Date(`${valid}T12:00:00Z`).getUTCDay();
}

/** Verifica se um vencimento (data civil + horário opcional) já venceu em `now` no fuso efetivo. */
export function isDueDateOverdue(
  dueDate: CivilDate | null,
  dueTime: CivilTime | null,
  now: Date,
  timeZone: string,
): boolean {
  if (!dueDate) return false;
  const today = civilDateInTimeZone(now, timeZone);
  if (dueDate < today) return true;
  if (dueDate > today || !dueTime) return false;
  return civilTimeToMinutes(dueTime) <= civilMinutesInTimeZone(now, timeZone);
}
