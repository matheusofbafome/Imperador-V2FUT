import type {
  PreparationResourceCommand,
  ReferenceInput,
  ReferenceTarget,
  StudyProgramInput,
  StudySubjectInput,
  StudyWeeklySlot,
} from '../../imperador-contracts/src/preparation-resources';
import { DomainError, integer, parseId, parseScope, record, text } from './index';
import { requiredDueDate } from './followups';
import { parseCivilDate } from './task-planning';
import { parseTaskTime } from './task-depth';

export const preparationResourceTypes = [
  'reference.create',
  'reference.update',
  'reference.archive',
  'reference.restore',
  'reference.delete',
  'reference.link',
  'reference.unlink',
  'subject.create',
  'subject.update',
  'subject.archive',
  'subject.restore',
  'subject.delete',
  'subject.project.link',
  'subject.project.unlink',
  'studyProgram.create',
  'studyProgram.update',
  'studyProgram.state',
  'studyProgram.archive',
  'studyProgram.restore',
  'studyProgram.delete',
  'task.study',
] as const;
export function isPreparationResource(command: {
  type: string;
}): command is PreparationResourceCommand {
  return (preparationResourceTypes as readonly string[]).includes(command.type);
}
const invalid = (message: string): never => {
  throw new DomainError('VALIDATION_ERROR', message);
};
export const referenceFields = [
  'title',
  'kind',
  'locator',
  'excerpt',
  'provenance',
  'atenaAllowed',
] as const;
export const subjectFields = ['name', 'objective', 'weeklyPlan', 'tags', 'relatedSubjectIds'] as const;
export const programFields = [
  'title',
  'subjectId',
  'projectId',
  'stageId',
  'goal',
  'startDate',
  'endDate',
  'weekdays',
  'minutes',
  'time',
] as const;
export const programOptionalFields = [
  'intervalDays',
  'weeklyMinutes',
  'sessionsPerWeek',
  'pauses',
  'skipDates',
  'overduePolicy',
] as const;
export const overduePolicies = ['skip', 'keep', 'reschedule', 'redistribute', 'weekly_only'] as const;
function optionalInteger(value: unknown, label: string, min: number, max: number): number | null {
  if (value === undefined || value === null) return null;
  const n = integer(value, label, min);
  if (n > max) invalid(`${label} aceita no máximo ${max}.`);
  return n;
}
export function parseStudyProgramInput_extras(raw: Record<string, unknown>): Partial<StudyProgramInput> {
  const out: Partial<StudyProgramInput> = {};
  if (raw.intervalDays !== undefined) out.intervalDays = optionalInteger(raw.intervalDays, 'Intervalo em dias', 2, 90);
  if (raw.weeklyMinutes !== undefined) out.weeklyMinutes = optionalInteger(raw.weeklyMinutes, 'Meta semanal em minutos', 5, 2400);
  if (raw.sessionsPerWeek !== undefined) out.sessionsPerWeek = optionalInteger(raw.sessionsPerWeek, 'Sessões por semana', 1, 7);
  if (raw.pauses !== undefined) {
    if (!Array.isArray(raw.pauses) || raw.pauses.length > 40) invalid('Informe até 40 pausas ou períodos de férias.');
    out.pauses = (raw.pauses as unknown[]).map((item) => {
      const p = record(item, ['from', 'to'], ['kind']);
      const from = requiredDueDate(p.from),
        to = requiredDueDate(p.to);
      if (to < from) invalid('O fim da pausa deve ser posterior ou igual ao início.');
      if (p.kind !== undefined && p.kind !== 'pause' && p.kind !== 'vacation') invalid('Tipo de pausa inválido.');
      return { from, to, kind: (p.kind ?? 'pause') as 'pause' | 'vacation' };
    });
  }
  if (raw.skipDates !== undefined) {
    if (!Array.isArray(raw.skipDates) || raw.skipDates.length > 200) invalid('Informe até 200 datas de exceção.');
    out.skipDates = [...new Set((raw.skipDates as unknown[]).map((d) => requiredDueDate(d)))].sort();
  }
  if (raw.overduePolicy !== undefined) {
    if (!(overduePolicies as readonly string[]).includes(String(raw.overduePolicy))) invalid('Política de atraso inválida.');
    out.overduePolicy = raw.overduePolicy as (typeof overduePolicies)[number];
  }
  return out;
}
export function parseReferenceInput(value: unknown): ReferenceInput {
  const raw = record(
    value,
    ['title', 'kind', 'locator'],
    ['excerpt', 'provenance', 'atenaAllowed'],
  );
  const kind =
    raw.kind === 'url' || raw.kind === 'text'
      ? raw.kind
      : invalid('Escolha referência de URL ou texto.');
  const locator = text(raw.locator, 'Origem ou referência', 2000, true);
  if (kind === 'url') {
    let url: URL;
    try {
      url = new URL(locator);
    } catch {
      return invalid('Informe uma URL absoluta HTTP ou HTTPS.');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      invalid('A referência deve usar HTTP/HTTPS, sem credenciais.');
  }
  if (raw.atenaAllowed !== undefined && typeof raw.atenaAllowed !== 'boolean')
    invalid('Informe a permissão de uso pela Atena.');
  return {
    title: text(raw.title, 'Título da referência', 200, true),
    kind,
    locator,
    excerpt: text(raw.excerpt ?? '', 'Trecho', 12000, false),
    provenance: text(raw.provenance ?? '', 'Proveniência', 2000, false),
    atenaAllowed: raw.atenaAllowed === true,
  };
}
/** L1 — cronograma semanal simples: até 7 dias distintos (0 = domingo … 6 = sábado), 5 a 600 minutos cada. */
export function parseStudyWeeklyPlan(value: unknown): StudyWeeklySlot[] {
  if (!Array.isArray(value) || value.length > 7)
    throw new DomainError('VALIDATION_ERROR', 'Informe até sete dias no cronograma semanal.');
  const plan = value.map((item) => {
    const slot = record(item, ['weekday', 'minutes'], []);
    const weekday = integer(slot.weekday, 'Dia da semana', 0),
      minutes = integer(slot.minutes, 'Minutos por dia', 5);
    if (weekday > 6) throw new DomainError('VALIDATION_ERROR', 'Dia da semana inválido.');
    if (minutes > 600)
      throw new DomainError('VALIDATION_ERROR', 'Reserve de 5 a 600 minutos por dia.');
    return { weekday, minutes };
  });
  if (new Set(plan.map((slot) => slot.weekday)).size !== plan.length)
    throw new DomainError('VALIDATION_ERROR', 'Cada dia da semana aparece uma única vez.');
  return plan.sort((a, b) => a.weekday - b.weekday);
}
export function parseStudySubjectInput(value: unknown): StudySubjectInput {
  const raw = record(value, ['name'], ['objective', 'weeklyPlan', 'tags', 'relatedSubjectIds']);
  let tags: string[] | undefined;
  if (raw.tags !== undefined) {
    if (!Array.isArray(raw.tags) || raw.tags.length > 20) invalid('Use até 20 etiquetas.');
    tags = [...new Set((raw.tags as unknown[]).map((t) => text(t, 'Etiqueta', 40, true).normalize('NFKC')))];
  }
  let relatedSubjectIds: string[] | undefined;
  if (raw.relatedSubjectIds !== undefined) {
    if (!Array.isArray(raw.relatedSubjectIds) || raw.relatedSubjectIds.length > 30)
      invalid('Relacione até 30 matérias.');
    relatedSubjectIds = [...new Set((raw.relatedSubjectIds as unknown[]).map((id) => parseId(id, 'Matéria relacionada')))];
  }
  return {
    ...(tags ? { tags } : {}),
    ...(relatedSubjectIds ? { relatedSubjectIds } : {}),
    name: text(raw.name, 'Nome da matéria', 100, true).normalize('NFKC'),
    objective: text(raw.objective ?? '', 'Objetivo da matéria', 2000, false),
    ...(raw.weeklyPlan !== undefined ? { weeklyPlan: parseStudyWeeklyPlan(raw.weeklyPlan) } : {}),
  };
}
export const normalizedSubjectName = (name: string) =>
  name.normalize('NFKC').trim().toLocaleLowerCase('pt');
export function parseStudyProgramInput(value: unknown): StudyProgramInput {
  const raw = record(value, [...programFields], [...programOptionalFields]);
  const startDate = requiredDueDate(raw.startDate),
    endDate = parseCivilDate(raw.endDate);
  if (endDate && endDate < startDate)
    invalid('O fim do programa deve ser posterior ou igual ao início.');
  if (
    !Array.isArray(raw.weekdays) ||
    !raw.weekdays.length ||
    raw.weekdays.length > 7 ||
    raw.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6) ||
    new Set(raw.weekdays).size !== raw.weekdays.length
  )
    invalid('Escolha dias distintos da semana (0 = domingo a 6 = sábado).');
  const weekdays = (raw.weekdays as number[]).slice().sort((a, b) => a - b);
  const minutes = integer(raw.minutes, 'Minutos planejados', 5),
    time = parseTaskTime(raw.time);
  if (minutes > 240) invalid('A prática aceita até 240 minutos planejados.');
  if (time) {
    const [hours, minute] = time.split(':').map(Number);
    if (hours * 60 + minute + minutes > 1440) invalid('A prática precisa caber no mesmo dia.');
  }
  const result = {
    title: text(raw.title, 'Prática', 180, true),
    subjectId: parseId(raw.subjectId, 'Matéria'),
    projectId: raw.projectId === null ? null : parseId(raw.projectId, 'Projeto'),
    stageId: raw.stageId === null ? null : parseId(raw.stageId, 'Etapa'),
    goal: text(raw.goal, 'Resultado do programa', 2000, false),
    startDate,
    endDate,
    weekdays,
    minutes,
    time,
    ...parseStudyProgramInput_extras(raw),
  };
  if (!nextStudyDate(result, startDate)) invalid('Não há dia de prática no período escolhido.');
  return result;
}
/** Finds a future civil occurrence without expanding a backlog or writing records. */
export function nextStudyDate(
  program: Pick<StudyProgramInput, 'startDate' | 'endDate' | 'weekdays'> &
    Partial<Pick<StudyProgramInput, 'intervalDays' | 'pauses' | 'skipDates'>>,
  minimum: string,
): string | null {
  const start = program.startDate > requiredDueDate(minimum) ? program.startDate : minimum;
  const cursor = new Date(`${start}T12:00:00Z`);
  const origin = new Date(`${program.startDate}T12:00:00Z`).getTime();
  const interval = program.intervalDays ?? null;
  const pauses = program.pauses ?? [],
    skips = program.skipDates ?? [];
  for (let offset = 0; offset < (pauses.length || skips.length ? 900 : 7 + (interval ?? 0)); offset++) {
    const day = cursor.toISOString().slice(0, 10);
    if (
      day.length !== 10 ||
      cursor.getUTCFullYear() > 9999 ||
      (program.endDate && day > program.endDate)
    )
      return null;
    const cadence = interval
      ? Math.round((cursor.getTime() - origin) / 86_400_000) % interval === 0
      : program.weekdays.includes(cursor.getUTCDay());
    if (cadence && !skips.includes(day) && !pauses.some((p) => day >= p.from && day <= p.to)) return day;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return null;
}
export function dayAfter(day: string): string | null {
  requiredDueDate(day);
  if (day === '9999-12-31') return null;
  const value = new Date(`${day}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}
export function parsePreparationResource(value: unknown): PreparationResourceCommand | null {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !isPreparationResource(value as { type: string })
  )
    return null;
  const source = value as Record<string, unknown>,
    type = source.type as PreparationResourceCommand['type'],
    scope = parseScope(source.scope);
  const base = { type, scope };
  let allowed: string[],
    ids: Record<string, unknown> = {};
  if (type === 'task.study') {
    allowed = ['taskId', 'expectedVersion', 'subjectId'];
  } else if (type.startsWith('reference.')) {
    allowed =
      type === 'reference.create'
        ? [...referenceFields]
        : [
            'referenceId',
            'expectedVersion',
            ...(type === 'reference.update'
              ? [...referenceFields]
              : type === 'reference.link' || type === 'reference.unlink'
                ? ['targetType', 'targetId']
                : []),
          ];
  } else if (type.startsWith('subject.')) {
    allowed =
      type === 'subject.create'
        ? [...subjectFields]
        : [
            'subjectId',
            'expectedVersion',
            ...(type === 'subject.update'
              ? [...subjectFields]
              : type === 'subject.project.link' || type === 'subject.project.unlink'
                ? ['projectId']
                : type === 'subject.delete'
                  ? ['cascade']
                  : []),
          ];
  } else
    allowed =
      type === 'studyProgram.create'
        ? [...programFields, ...programOptionalFields]
        : [
            'programId',
            'expectedVersion',
            ...(type === 'studyProgram.update'
              ? [...programFields, ...programOptionalFields]
              : type === 'studyProgram.state'
                ? ['status']
                : []),
          ];
  const raw = record(source, ['type', 'scope'], allowed);
  if (
    (type.startsWith('subject.') || type.startsWith('studyProgram.') || type === 'task.study') &&
    scope !== 'pessoal'
  )
    invalid('Estudos pertencem ao âmbito pessoal.');
  for (const key of ['referenceId', 'subjectId', 'programId', 'taskId', 'projectId'])
    if (
      allowed.includes(key) &&
      !(key === 'subjectId' && type === 'task.study' && raw[key] === null) &&
      !(key === 'projectId' && type.startsWith('studyProgram.') && raw[key] === null)
    )
      ids[key] = parseId(raw[key], key);
  if (allowed.includes('expectedVersion'))
    ids.expectedVersion = integer(raw.expectedVersion, 'Versão', 1);
  const pick = (fields: readonly string[]) =>
    Object.fromEntries(
      fields.filter((key) => raw[key] !== undefined).map((key) => [key, raw[key]]),
    );
  if (type === 'reference.create' || type === 'reference.update')
    return {
      ...base,
      ...ids,
      ...parseReferenceInput(pick(referenceFields)),
    } as PreparationResourceCommand;
  if (type === 'subject.create' || type === 'subject.update')
    return {
      ...base,
      ...ids,
      ...parseStudySubjectInput(pick(subjectFields)),
    } as PreparationResourceCommand;
  if (type === 'studyProgram.create' || type === 'studyProgram.update')
    return {
      ...base,
      ...ids,
      ...parseStudyProgramInput(pick([...programFields, ...programOptionalFields])),
    } as PreparationResourceCommand;
  if (type === 'reference.link' || type === 'reference.unlink') {
    if (!['project', 'task', 'milestone', 'subject', 'program'].includes(String(raw.targetType)))
      invalid('Destino da referência inválido.');
    return {
      ...base,
      ...ids,
      targetType: raw.targetType as ReferenceTarget,
      targetId: parseId(raw.targetId, 'Destino'),
    } as PreparationResourceCommand;
  }
  if (type === 'studyProgram.state') {
    if (!['active', 'paused', 'completed'].includes(String(raw.status)))
      invalid('Situação do programa inválida.');
    return { ...base, ...ids, status: raw.status } as PreparationResourceCommand;
  }
  if (type === 'task.study')
    return {
      ...base,
      ...ids,
      subjectId: raw.subjectId === null ? null : parseId(raw.subjectId, 'Matéria'),
    } as PreparationResourceCommand;
  if (type === 'subject.delete') {
    if (raw.cascade !== undefined && typeof raw.cascade !== 'boolean')
      invalid('Cascata deve ser verdadeiro ou falso.');
    return {
      ...base,
      ...ids,
      ...(raw.cascade ? { cascade: true } : {}),
    } as PreparationResourceCommand;
  }
  return { ...base, ...ids } as PreparationResourceCommand;
}
