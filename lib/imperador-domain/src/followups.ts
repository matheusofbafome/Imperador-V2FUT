import type {
  Command,
  FollowupCheckCommand,
  FollowupInterval,
  FollowupMode,
  FollowupUnit,
} from '@imperador/contracts';
import { DomainError, integer, parseId, parseScope, text } from './index';
import {
  DEFAULT_TIME_ZONE,
  addCivilDays,
  civilDateInTimeZone,
  parseCivilDate,
  parseCivilTime,
} from './time';

/** Sugestões rápidas (atalhos). Desde ACO-01 o intervalo é livre. */
export const followupIntervals: readonly FollowupInterval[] = [3, 5, 7, 15, 30];
export function requiredDueDate(value: unknown, field = 'dueDate'): string {
  const date = parseCivilDate(value ?? null, field);
  if (!date)
    throw new DomainError(
      'VALIDATION_ERROR',
      'Defina o prazo da tarefa. Para uma espera sem data certa, crie um acompanhamento.',
      { field, retryable: false },
    );
  return date;
}
/**
 * Dia civil do dono. Compatível com a assinatura antiga: sem fuso explícito usa o fuso padrão
 * das Configurações (DEFAULT_TIME_ZONE). Acompanhamentos passam o fuso efetivo do proprietário.
 */
export function profileDay(now = new Date(), timeZone: string = DEFAULT_TIME_ZONE): string {
  return civilDateInTimeZone(now, timeZone);
}
export function nextCheckDay(day: string, interval: FollowupInterval): string {
  requiredDueDate(day, 'nextCheckDate');
  // ACO-01: qualquer número inteiro de dias; 3/5/7/15/30 são só atalhos.
  if (!Number.isInteger(interval) || interval < 1 || interval > 3650)
    throw new DomainError('VALIDATION_ERROR', 'Intervalo de acompanhamento inválido.', {
      field: 'intervalDays',
      retryable: false,
    });
  return requiredDueDate(addCivilDays(day, interval), 'nextCheckDate');
}
// Descanso deixou de ser sábado/domingo fixos: a fonte única é rest-calendar.isRestDay(policy, day).
// Sem política salva, nenhum dia é tratado como descanso (decisão de Matheus, 07/12/2026).

// ---------------------------------------------------------------------------------------------
// ACO-01..04 — intervalos livres, modos de recorrência e ações diretamente na checagem.
// Datas e horas civis (o fuso da política é aplicado fora daqui); a aritmética é civil.
export const followupUnits: readonly FollowupUnit[] = ['hours', 'days', 'weeks', 'months'];
export const followupModes: readonly FollowupMode[] = ['fixed', 'after_contact', 'date'];
export const followupCheckActions = [
  'verified',
  'waiting',
  'remind_later',
  'postpone',
  'skip',
  'pause',
  'resolve',
] as const;
const unitMax: Record<FollowupUnit, number> = { hours: 8760, days: 3650, weeks: 520, months: 120 };
/** Aproximação em dias (coluna legada interval_days): horas arredondam para cima, mês = 30 dias. */
export function intervalDaysOf(unit: FollowupUnit, value: number): number {
  const days =
    unit === 'hours'
      ? Math.ceil(value / 24)
      : unit === 'days'
        ? value
        : unit === 'weeks'
          ? value * 7
          : value * 30;
  return Math.min(3650, Math.max(1, days));
}
export { parseCivilTime };
export interface FollowupSchedule {
  unit: FollowupUnit;
  value: number;
  mode: FollowupMode;
}
const badShape = () =>
  new DomainError('VALIDATION_ERROR', 'O pedido contém campos ausentes ou desconhecidos.');
function parseSchedule(raw: Record<string, unknown>): FollowupSchedule {
  const mode = raw.recurrenceMode === undefined ? 'after_contact' : raw.recurrenceMode;
  if (typeof mode !== 'string' || !followupModes.includes(mode as FollowupMode))
    throw new DomainError('VALIDATION_ERROR', 'Escolha como repetir a verificação.');
  let unit: FollowupUnit = 'days';
  let value = 1;
  if (raw.intervalUnit !== undefined || raw.intervalValue !== undefined) {
    if (typeof raw.intervalUnit !== 'string' || !followupUnits.includes(raw.intervalUnit as FollowupUnit))
      throw new DomainError('VALIDATION_ERROR', 'Escolha horas, dias, semanas ou meses.');
    unit = raw.intervalUnit as FollowupUnit;
    value = integer(raw.intervalValue, 'Intervalo', 1);
  } else if (raw.intervalDays !== undefined) value = integer(raw.intervalDays, 'Intervalo', 1);
  else if (mode !== 'date')
    throw new DomainError('VALIDATION_ERROR', 'Informe o intervalo da verificação.');
  if (value > unitMax[unit])
    throw new DomainError(
      'VALIDATION_ERROR',
      'O intervalo informado é longo demais para a unidade escolhida.',
    );
  return { unit, value, mode: mode as FollowupMode };
}
const writeKeys = [
  'type',
  'scope',
  'title',
  'projectId',
  'nextCheckDate',
  'externalDueDate',
  'intervalDays',
  'intervalUnit',
  'intervalValue',
  'recurrenceMode',
  'nextCheckTime',
  'responsible',
  'contact',
  'nextStep',
];
/**
 * Claims followup.create / followup.update / followup.check; null for any other command.
 * Create/update keep accepting the old fields (intervalDays) and add the optional new ones.
 */
export function parseFollowupCommand(value: unknown): Command | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const type = raw.type;
  if (type !== 'followup.create' && type !== 'followup.update' && type !== 'followup.check')
    return null;
  const scope = parseScope(raw.scope);
  const only = (keys: string[]) => {
    if (Object.keys(raw).some((key) => !keys.includes(key))) throw badShape();
  };
  if (type === 'followup.check') {
    only(['type', 'scope', 'followupId', 'expectedVersion', 'action', 'note', 'until', 'untilTime']);
    for (const key of ['followupId', 'expectedVersion', 'action'])
      if (!Object.hasOwn(raw, key)) throw badShape();
    if (
      typeof raw.action !== 'string' ||
      !(followupCheckActions as readonly string[]).includes(raw.action)
    )
      throw new DomainError('VALIDATION_ERROR', 'Escolha uma ação válida para a checagem.');
    const command: FollowupCheckCommand = {
      type: 'followup.check',
      scope,
      followupId: parseId(raw.followupId, 'Acompanhamento'),
      expectedVersion: integer(raw.expectedVersion, 'Versão', 1),
      action: raw.action as FollowupCheckCommand['action'],
      note: raw.note === undefined || raw.note === null ? '' : text(raw.note, 'Nota', 2000, false),
      until: raw.until === undefined ? null : parseCivilDate(raw.until),
      untilTime: parseCivilTime(raw.untilTime ?? null),
    };
    if (command.untilTime && !command.until)
      throw new DomainError('VALIDATION_ERROR', 'Informe a data junto com o horário.');
    return command;
  }
  const update = type === 'followup.update';
  only(update ? [...writeKeys, 'followupId', 'expectedVersion', 'status'] : writeKeys);
  for (const key of [
    'title',
    'projectId',
    'nextCheckDate',
    'externalDueDate',
    ...(update ? ['followupId', 'expectedVersion', 'status'] : []),
  ])
    if (!Object.hasOwn(raw, key)) throw badShape();
  const schedule = parseSchedule(raw);
  const parsed: Record<string, unknown> = {
    type,
    scope,
    title: text(raw.title, 'Título da tarefa', 180, true, false),
    projectId: raw.projectId === null ? null : parseId(raw.projectId, 'Projeto'),
    intervalDays:
      raw.intervalUnit === undefined && raw.intervalDays !== undefined
        ? schedule.value
        : intervalDaysOf(schedule.unit, schedule.value),
    nextCheckDate: requiredDueDate(raw.nextCheckDate),
    externalDueDate: parseCivilDate(raw.externalDueDate ?? null),
  };
  if (raw.intervalUnit !== undefined) {
    parsed.intervalUnit = schedule.unit;
    parsed.intervalValue = schedule.value;
  }
  if (raw.recurrenceMode !== undefined) parsed.recurrenceMode = schedule.mode;
  if (raw.nextCheckTime !== undefined) parsed.nextCheckTime = parseCivilTime(raw.nextCheckTime);
  if (raw.responsible !== undefined)
    parsed.responsible = text(raw.responsible, 'Responsável', 180, false);
  if (raw.contact !== undefined)
    parsed.contact = text(raw.contact, 'Contato', 180, false);
  if (raw.nextStep !== undefined)
    parsed.nextStep = text(raw.nextStep, 'Próximo passo', 500, false);
  if (update) {
    if (typeof raw.status !== 'string' || !['active', 'paused', 'resolved'].includes(raw.status))
      throw new DomainError('VALIDATION_ERROR', 'Situação do acompanhamento inválida.');
    parsed.followupId = parseId(raw.followupId, 'Acompanhamento');
    parsed.expectedVersion = integer(raw.expectedVersion, 'Versão', 1);
    parsed.status = raw.status;
  }
  return parsed as unknown as Command;
}
export function isFollowupCheck(value: { type: string }): value is FollowupCheckCommand {
  return value.type === 'followup.check';
}

// --- Aritmética civil -------------------------------------------------------------------------
export interface CivilMoment {
  date: string;
  time: string | null;
}
const toMs = (m: CivilMoment) => Date.parse(`${m.date}T${m.time ?? '00:00'}:00Z`);
const fromMs = (ms: number, withTime: boolean): CivilMoment => {
  const iso = new Date(ms).toISOString();
  return { date: iso.slice(0, 10), time: withTime ? iso.slice(11, 16) : null };
};
function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12),
    month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
/** Anchor + n steps of the interval (months always counted from the anchor: no day drift). */
export function stepFrom(
  anchor: CivilMoment,
  unit: FollowupUnit,
  value: number,
  steps = 1,
): CivilMoment {
  if (unit === 'months') return { date: addMonths(anchor.date, value * steps), time: anchor.time };
  const factor = unit === 'hours' ? 3_600_000 : unit === 'days' ? 86_400_000 : 7 * 86_400_000;
  return fromMs(toMs(anchor) + value * steps * factor, unit === 'hours' || anchor.time !== null);
}
/**
 * Next check after resolving an occurrence. `fixed` keeps the calendar series anchored on the
 * scheduled date (being late never shifts it and never queues retroactive checks); `after_contact`
 * counts from the real contact; `date` has no next check (null).
 */
export function nextFollowupCheck(input: {
  mode: FollowupMode;
  unit: FollowupUnit;
  value: number;
  anchor: CivilMoment;
  now: CivilMoment;
}): CivilMoment | null {
  const { mode, unit, value, anchor, now } = input;
  const hourly = unit === 'hours';
  if (mode === 'date') return null;
  if (mode === 'after_contact')
    return stepFrom(hourly ? now : { date: now.date, time: anchor.time }, unit, value);
  if (unit === 'months') {
    for (let k = 1; k < 2000; k += 1) {
      const candidate = stepFrom(anchor, unit, value, k);
      if (candidate.date > now.date) return candidate;
    }
    return stepFrom(anchor, unit, value, 2000);
  }
  const factor = hourly ? 3_600_000 : unit === 'days' ? 86_400_000 : 7 * 86_400_000;
  const unitMs = value * factor;
  const nowMs = hourly ? toMs(now) : Date.parse(`${now.date}T23:59:00Z`);
  const k = Math.max(1, Math.floor((nowMs - toMs(anchor)) / unitMs) + 1);
  return stepFrom(anchor, unit, value, k);
}
