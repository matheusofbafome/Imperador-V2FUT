// Item 4 — regras puras da Saúde. Contrato: design/v1/Demais ambientes.md
// Determinístico e descritivo: nenhuma inferência, pontuação ou diagnóstico.
import type {
  HealthCheckin,
  HealthCheckinInput,
  HealthCommand,
  HealthFactorBatchEntry,
  HealthFactorCommand,
  HealthFactorDay,
  HealthFactorSeries,
  HealthMood,
  HealthSeries,
} from '@imperador/contracts';
import { DomainError } from './index';
import { addDays } from './day-plan';
import { parseCivilDate } from './task-planning';

export const healthMoods: readonly HealthMood[] = ['very_low', 'low', 'neutral', 'good', 'very_good'];
export const HEALTH_MAX_SERIES_DAYS = 92;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function invalid(message: string): never {
  throw new DomainError('VALIDATION_ERROR', message);
}

/** Latest record per field per day; a field left empty in a later record does not erase an earlier one. */
export function healthSeries(input: {
  from: string;
  to: string;
  checkins: readonly HealthCheckin[];
  routine: ReadonlyMap<string, { done: number; planned: number }>;
}): HealthSeries {
  const dates: string[] = [];
  for (let day = input.from; day <= input.to; day = addDays(day, 1)) dates.push(day);
  const ordered = [...input.checkins].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const last = <K extends 'mood' | 'energy' | 'sleepMinutes' | 'trainingMinutes'>(day: string, key: K) => {
    let value: HealthCheckin[K] | null = null;
    for (const c of ordered) if (c.date === day && c[key] !== null) value = c[key];
    return value;
  };
  const recorded = new Set(input.checkins.map((c) => c.date));
  return {
    from: input.from,
    to: input.to,
    dates,
    sleepHours: dates.map((d) => {
      const m = last(d, 'sleepMinutes');
      return m === null ? null : Math.round(((m as number) / 60) * 100) / 100;
    }),
    energy: dates.map((d) => last(d, 'energy') as number | null),
    mood: dates.map((d) => {
      const m = last(d, 'mood') as HealthMood | null;
      return m === null ? null : healthMoods.indexOf(m) + 1;
    }),
    trainingMinutes: dates.map((d) => last(d, 'trainingMinutes') as number | null),
    routineDone: dates.map((d) => (input.routine.get(d)?.planned ? input.routine.get(d)!.done : null)),
    routinePlanned: dates.map((d) => input.routine.get(d)?.planned || null),
    recordedDays: dates.filter((d) => recorded.has(d)).length,
  };
}

// ---------- Parsing ----------
const healthFactorTypes = new Set([
  'healthFactor.create',
  'healthFactor.update',
  'healthFactor.archive',
  'healthFactor.restore',
  'healthFactorDay.set',
  'healthFactorDay.clear',
  'healthFactorDay.batch',
]);
const healthTypes = new Set([
  'healthCheckin.create',
  'healthCheckin.update',
  'healthCheckin.delete',
  ...healthFactorTypes,
]);
export const isHealthFactor = (command: { type: string }): command is HealthFactorCommand =>
  healthFactorTypes.has(command.type);
export const isHealth = (command: { type: string }): command is HealthCommand => healthTypes.has(command.type);
function exact(raw: Record<string, unknown>, keys: string[]) {
  const extra = Object.keys(raw).find((k) => !keys.includes(k));
  if (extra) invalid(`Campo não permitido: ${extra}.`);
  const missing = keys.find((k) => !(k in raw));
  if (missing) invalid(`Campo obrigatório ausente: ${missing}.`);
}
const id = (value: unknown) => {
  if (typeof value !== 'string' || !uuid.test(value)) invalid('Registro inválido.');
  return (value as string).toLowerCase();
};
const version = (value: unknown) => {
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 2_147_483_646) invalid('Versão esperada inválida.');
  return value as number;
};
const optionalInt = (value: unknown, label: string, min: number, max: number, step = 1) => {
  if (value === null) return null;
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max || (value as number) % step !== 0)
    invalid(`${label}: de ${min} a ${max}${step > 1 ? `, em múltiplos de ${step}` : ''}, ou vazio.`);
  return value as number;
};
const keys = ['date', 'mood', 'energy', 'sleepMinutes', 'trainingMinutes', 'note'];
function checkinInput(raw: Record<string, unknown>): HealthCheckinInput {
  let date: string;
  try {
    date = parseCivilDate(raw.date)!;
  } catch {
    return invalid('Informe a data do registro (AAAA-MM-DD).');
  }
  if (!date) invalid('Informe a data do registro.');
  if (raw.mood !== null && !healthMoods.includes(raw.mood as HealthMood)) invalid('Humor: escolha uma das 5 opções ou deixe vazio.');
  if (typeof raw.note !== 'string' || Array.from(raw.note.trim()).length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw.note))
    invalid('Nota: use até 1000 caracteres.');
  const input: HealthCheckinInput = {
    date,
    mood: raw.mood as HealthMood | null,
    energy: optionalInt(raw.energy, 'Energia', 1, 5),
    sleepMinutes: optionalInt(raw.sleepMinutes, 'Sono (min)', 0, 1440),
    trainingMinutes: optionalInt(raw.trainingMinutes, 'Treino (min)', 0, 1440),
    note: (raw.note as string).trim(),
  };
  if (input.mood === null && input.energy === null && input.sleepMinutes === null && input.trainingMinutes === null && !input.note)
    invalid('Preencha pelo menos um campo. Nada é obrigatório além disso.');
  return input;
}
const pessoal = (value: unknown): 'pessoal' =>
  value === 'pessoal' ? 'pessoal' : value === 'profissional' ? invalid('A Saúde pertence ao âmbito pessoal.') : invalid('Escolha o âmbito pessoal ou profissional.');

export function parseHealthCommand(value: unknown): HealthCommand | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.type !== 'string' || !healthTypes.has(raw.type)) return null;
  const scope = pessoal(raw.scope);
  if (healthFactorTypes.has(raw.type)) return parseHealthFactorCommand(raw, scope);
  if (raw.type === 'healthCheckin.create') {
    exact(raw, ['type', 'scope', ...keys]);
    return { type: 'healthCheckin.create', scope, ...checkinInput(raw) };
  }
  if (raw.type === 'healthCheckin.update') {
    exact(raw, ['type', 'scope', 'checkinId', 'expectedVersion', ...keys]);
    return { type: 'healthCheckin.update', scope, checkinId: id(raw.checkinId), expectedVersion: version(raw.expectedVersion), ...checkinInput(raw) };
  }
  exact(raw, ['type', 'scope', 'checkinId', 'expectedVersion']);
  return { type: 'healthCheckin.delete', scope, checkinId: id(raw.checkinId), expectedVersion: version(raw.expectedVersion) };
}

// ---------- F2: fatores presente/ausente ----------
export const HEALTH_MAX_FACTORS = 60;
const factorText = (value: unknown, label: string, max: number, required: boolean) => {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) invalid(`${label}: texto inválido.`);
  const clean = (value as string).trim();
  if (required && !clean) invalid(`${label}: obrigatório.`);
  if (Array.from(clean).length > max) invalid(`${label}: use até ${max} caracteres.`);
  return clean;
};
const factorDate = (value: unknown) => {
  let date: string | null;
  try {
    date = parseCivilDate(value);
  } catch {
    return invalid('Informe o dia (AAAA-MM-DD).');
  }
  return date ?? invalid('Informe o dia (AAAA-MM-DD).');
};
function parseHealthFactorCommand(raw: Record<string, unknown>, scope: 'pessoal'): HealthFactorCommand {
  const type = raw.type as HealthFactorCommand['type'];
  if (type === 'healthFactor.create') {
    exact(raw, ['type', 'scope', 'name', 'description']);
    return {
      type,
      scope,
      name: factorText(raw.name, 'Nome do fator', 120, true),
      description: factorText(raw.description, 'Descrição', 500, false),
    };
  }
  if (type === 'healthFactor.update') {
    exact(raw, ['type', 'scope', 'factorId', 'expectedVersion', 'name', 'description']);
    return {
      type,
      scope,
      factorId: id(raw.factorId),
      expectedVersion: version(raw.expectedVersion),
      name: factorText(raw.name, 'Nome do fator', 120, true),
      description: factorText(raw.description, 'Descrição', 500, false),
    };
  }
  if (type === 'healthFactor.archive' || type === 'healthFactor.restore') {
    exact(raw, ['type', 'scope', 'factorId', 'expectedVersion']);
    return { type, scope, factorId: id(raw.factorId), expectedVersion: version(raw.expectedVersion) };
  }
  if (type === 'healthFactorDay.set') {
    exact(raw, ['type', 'scope', 'factorId', 'date', 'present', 'expectedVersion']);
    if (typeof raw.present !== 'boolean') invalid('Marque presente ou ausente.');
    return {
      type,
      scope,
      factorId: id(raw.factorId),
      date: factorDate(raw.date),
      present: raw.present as boolean,
      expectedVersion: raw.expectedVersion === null ? null : version(raw.expectedVersion),
    };
  }
  if (type === 'healthFactorDay.batch') {
    exact(raw, ['type', 'scope', 'date', 'entries']);
    const date = factorDate(raw.date);
    if (!Array.isArray(raw.entries) || raw.entries.length === 0 || raw.entries.length > HEALTH_MAX_FACTORS)
      invalid(`Informe de 1 a ${HEALTH_MAX_FACTORS} fatores no lote.`);
    const seen = new Set<string>();
    const entries: HealthFactorBatchEntry[] = (raw.entries as unknown[]).map((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) invalid('Entrada do lote inválida.');
      const item = entry as Record<string, unknown>;
      const factorId = id(item.factorId);
      if (seen.has(factorId)) invalid('Fator repetido no lote.');
      seen.add(factorId);
      if (item.present !== null && typeof item.present !== 'boolean')
        invalid('Cada fator deve ser presente, ausente ou sem registro (null).');
      return { factorId, present: item.present as boolean | null };
    });
    return { type, scope, date, entries };
  }
  exact(raw, ['type', 'scope', 'factorId', 'date', 'expectedVersion']);
  return {
    type: 'healthFactorDay.clear',
    scope,
    factorId: id(raw.factorId),
    date: factorDate(raw.date),
    expectedVersion: version(raw.expectedVersion),
  };
}

/** Série descritiva: presente/ausente/sem registro por dia e contagens de coocorrência. Sem inferência. */
export function healthFactorSeries(input: {
  from: string;
  to: string;
  factors: ReadonlyArray<{ id: string; name: string; archived: boolean }>;
  days: readonly HealthFactorDay[];
}): HealthFactorSeries {
  const dates: string[] = [];
  for (let day = input.from; day <= input.to; day = addDays(day, 1)) dates.push(day);
  const index = new Map(dates.map((d, i) => [d, i]));
  const factors = input.factors.map((factor) => {
    const states: (boolean | null)[] = dates.map(() => null),
      versions: (number | null)[] = dates.map(() => null);
    for (const day of input.days) {
      const at = index.get(day.date);
      if (day.factorId !== factor.id || at === undefined) continue;
      states[at] = day.present;
      versions[at] = day.version;
    }
    const presentDays = states.filter((s) => s === true).length,
      absentDays = states.filter((s) => s === false).length;
    return {
      ...factor,
      states,
      versions,
      presentDays,
      absentDays,
      unrecordedDays: dates.length - presentDays - absentDays,
    };
  });
  const cooccurrence: HealthFactorSeries['cooccurrence'] = [];
  for (let a = 0; a < factors.length; a++)
    for (let b = a + 1; b < factors.length; b++) {
      let bothPresent = 0,
        bothRecorded = 0;
      factors[a].states.forEach((state, i) => {
        const other = factors[b].states[i];
        if (state === null || other === null) return;
        bothRecorded++;
        if (state && other) bothPresent++;
      });
      if (bothRecorded) cooccurrence.push({ firstId: factors[a].id, secondId: factors[b].id, bothPresent, bothRecorded });
    }
  return { from: input.from, to: input.to, dates, factors, cooccurrence };
}
