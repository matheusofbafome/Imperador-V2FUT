// Item 4 — Saúde (âmbito pessoal). Registros voluntários em séries temporais.
// Ausência é lacuna (null), nunca zero. Sem diagnóstico, interpretação clínica ou recomendação.
export type HealthMood = 'very_low' | 'low' | 'neutral' | 'good' | 'very_good';
export interface HealthCheckinInput {
  date: string;
  mood: HealthMood | null;
  energy: number | null;
  sleepMinutes: number | null;
  trainingMinutes: number | null;
  note: string;
}
export interface HealthCheckin extends HealthCheckinInput {
  id: string;
  scope: 'pessoal';
  recordedAt: string;
  version: number;
}
/** One value per day per field (the latest record that day); null = sem registro. */
export interface HealthSeries {
  from: string;
  to: string;
  dates: string[];
  sleepHours: (number | null)[];
  energy: (number | null)[];
  mood: (number | null)[];
  trainingMinutes: (number | null)[];
  /** Rotina: occurrences done / planned that day (null when nothing was planned). */
  routineDone: (number | null)[];
  routinePlanned: (number | null)[];
  /** Days with at least one health record. */
  recordedDays: number;
}
interface Base {
  scope: 'pessoal';
}
export type HealthCommand =
  | (Base & HealthCheckinInput & { type: 'healthCheckin.create' })
  | (Base & HealthCheckinInput & { type: 'healthCheckin.update'; checkinId: string; expectedVersion: number })
  | (Base & { type: 'healthCheckin.delete'; checkinId: string; expectedVersion: number })
  | HealthFactorCommand;
export type HealthEvent =
  | 'healthCheckin.created'
  | 'healthCheckin.updated'
  | 'healthCheckin.deleted'
  | HealthFactorEvent;

// F2 — fatores presente/ausente por dia. Registro pessoal e descritivo: sem conclusão, pontuação ou orientação.
export interface HealthFactorInput {
  name: string;
  description: string;
}
export interface HealthFactor extends HealthFactorInput {
  id: string;
  scope: 'pessoal';
  archivedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface HealthFactorDay {
  factorId: string;
  date: string;
  present: boolean;
  version: number;
  recordedAt: string;
  source: 'user' | 'atena' | 'dot';
}
/** States per day: true = presente, false = ausente, null = sem registro (nunca equivale a ausente). */
export interface HealthFactorSeries {
  from: string;
  to: string;
  dates: string[];
  factors: Array<{
    id: string;
    name: string;
    archived: boolean;
    states: (boolean | null)[];
    versions: (number | null)[];
    presentDays: number;
    absentDays: number;
    unrecordedDays: number;
  }>;
  /** Contagem descritiva de dias em que dois fatores foram marcados presentes. Não indica causa nem relação. */
  cooccurrence: Array<{ firstId: string; secondId: string; bothPresent: number; bothRecorded: number }>;
}
/** SAU-02 — uma entrada do lote: present=true (presente), false (ausente) ou null (sem registro / limpar). */
export interface HealthFactorBatchEntry {
  factorId: string;
  present: boolean | null;
}
export type HealthFactorCommand =
  | (Base & HealthFactorInput & { type: 'healthFactor.create' })
  | (Base & HealthFactorInput & { type: 'healthFactor.update'; factorId: string; expectedVersion: number })
  | (Base & { type: 'healthFactor.archive' | 'healthFactor.restore'; factorId: string; expectedVersion: number })
  | (Base & { type: 'healthFactorDay.set'; factorId: string; date: string; present: boolean; expectedVersion: number | null })
  | (Base & { type: 'healthFactorDay.clear'; factorId: string; date: string; expectedVersion: number })
  | (Base & { type: 'healthFactorDay.batch'; date: string; entries: HealthFactorBatchEntry[] });
export type HealthFactorEvent =
  | 'healthFactor.created'
  | 'healthFactor.updated'
  | 'healthFactor.archived'
  | 'healthFactor.restored'
  | 'healthFactorDay.recorded'
  | 'healthFactorDay.cleared'
  | 'healthFactorDay.batched';
