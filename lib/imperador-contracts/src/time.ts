// V2 — Semântica temporal explícita: datas civis, horários locais, instantes UTC e fuso efetivo.

/** Data civil no calendário gregoriano (AAAA-MM-DD), sem fuso horário. */
export type CivilDate = string;

/** Horário local no relógio civil de 24 horas (HH:mm, 00:00–23:59), sem fuso horário. */
export type CivilTime = string;

/** Mês civil (AAAA-MM), sem fuso horário. */
export type CivilMonth = string;

/** Instante absoluto em UTC no formato ISO-8601 estendido (ex.: 2026-12-10T15:30:00.000Z). */
export type UtcInstant = string;

/** Origem da resolução do fuso horário efetivo do proprietário. */
export type TimeZoneSource = 'scheduling_policy' | 'owner_settings' | 'default';

/** Fuso horário efetivo resolvido de forma determinística para o proprietário. */
export interface EffectiveTimeZone {
  /** Nome IANA efetivo usado em cálculos de hoje, virada do dia, vencimentos e recorrências. */
  effective: string;
  /** Origem que determinou o fuso efetivo. */
  source: TimeZoneSource;
  /** Fuso padrão do sistema quando nem a política nem as configurações definem um fuso. */
  defaultTimeZone: string;
  /** Fuso salvo em Configurações do proprietário (ou null se nunca salvo). */
  ownerSettingsTimeZone: string | null;
  /** Fuso salvo na Política de Programação (ou null se ainda não configurada). */
  schedulingPolicyTimeZone: string | null;
}

/** Limites exatos em UTC de um dia civil em determinado fuso (considerando horário de verão). */
export interface CivilDayUtcBounds {
  date: CivilDate;
  timeZone: string;
  /** Instante UTC do início do dia civil (00:00 local). */
  start: UtcInstant;
  /** Instante UTC do início do dia civil seguinte (exclusivo). */
  end: UtcInstant;
  /** Duração real do dia civil em minutos (1440 normal, 1380 ou 1500 em transições de horário de verão). */
  durationMinutes: number;
}
