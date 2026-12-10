import { DefaultScheduler, type DefaultSchedulerCard, type DefaultSchedulerOptions } from 'ts-fsrs';
import { DomainError } from '@imperador/domain';
import type { SchedulingPolicy } from '@imperador/contracts';
import { fsrsPresentationDate } from './study-calendar';

/** Server-only adapter. Persist the actual parameters with every card, not only a package label. */
export interface StoredFsrsState {
  algorithm: 'FSRS-7';
  packageVersion: '6.0.1';
  config: Record<string, unknown>;
  card: Record<string, unknown>;
  dueAt: string;
  lastReviewAt: string | null;
}
const policy = {
  version: 'FSRS-7',
  enableFuzz: false,
  desiredRetention: 0.9,
  maximumInterval: 36500,
  enableShortTerm: true,
  learningSteps: ['1m', '10m'],
  relearningSteps: ['10m'],
  graduatingInterval: 1,
  allowModelOverride: true,
  clearStatsOnForget: true,
} as const satisfies DefaultSchedulerOptions<'FSRS-7'>;
const parameterVersion = 'imperador-fsrs-1';
/** EST-21: faixa aceita para a retenção desejada (mesma faixa usada pela biblioteca ts-fsrs). */
export const RETENTION_RANGE = { min: 0.7, max: 0.99 } as const;
function retentionOf(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < RETENTION_RANGE.min ||
    value > RETENTION_RANGE.max
  )
    return invalid('A retenção desejada deve ficar entre 70% e 99%.');
  return value;
}
function invalid(message: string): never {
  throw new DomainError('INVALID_STATE', message);
}
function date(value: unknown): Date {
  if (!(value instanceof Date) && typeof value !== 'string')
    return invalid('Instante de revisão inválido.');
  const parsed = value instanceof Date ? new Date(value) : new Date(value);
  if (!Number.isFinite(parsed.getTime())) return invalid('Instante de revisão inválido.');
  return parsed;
}
function json(value: object): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}
function stored(
  card: DefaultSchedulerCard<'FSRS-7'>,
  config: Record<string, unknown>,
): StoredFsrsState {
  return {
    algorithm: 'FSRS-7',
    packageVersion: '6.0.1',
    config: json(config),
    card: json(card),
    dueAt: date(card.dueAt).toISOString(),
    lastReviewAt: card.lastReviewAt === null ? null : date(card.lastReviewAt).toISOString(),
  };
}
export async function createFsrsState(
  now: Date,
  options: { desiredRetention?: number } = {},
): Promise<StoredFsrsState> {
  const desiredRetention =
    options.desiredRetention === undefined ? policy.desiredRetention : retentionOf(options.desiredRetention);
  const scheduler = await DefaultScheduler({ ...policy, desiredRetention });
  const config = {
    parameterVersion,
    ...policy,
    desiredRetention,
    weights: [...scheduler.model.config.weights],
  };
  return stored(scheduler.newCard({ now: date(now) }), config);
}
export async function advanceFsrsState(
  state: StoredFsrsState,
  grade: 1 | 2 | 3 | 4,
  now: Date,
): Promise<{ state: StoredFsrsState; log: Record<string, unknown> }> {
  if (![1, 2, 3, 4].includes(grade))
    throw new DomainError('VALIDATION_ERROR', 'Informe como foi recordar o conteúdo.');
  if (
    state.algorithm !== 'FSRS-7' ||
    state.packageVersion !== '6.0.1' ||
    state.config.parameterVersion !== parameterVersion
  )
    return invalid(
      'Esta revisão usa uma versão diferente do algoritmo. Preserve o histórico antes de atualizar.',
    );
  const desiredRetention = retentionOf(state.config.desiredRetention);
  for (const [key, expected] of Object.entries(policy)) {
    if (key === 'desiredRetention') continue;
    if (JSON.stringify(state.config[key]) !== JSON.stringify(expected))
      return invalid('A configuração da revisão não corresponde à versão registrada.');
  }
  const weights = state.config.weights;
  if (
    !Array.isArray(weights) ||
    weights.length !== 34 ||
    weights.some((n) => typeof n !== 'number' || !Number.isFinite(n))
  )
    return invalid('Os parâmetros de revisão estão incompletos.');
  const current = date(now);
  const last = state.lastReviewAt === null ? null : date(state.lastReviewAt);
  if (last && current.getTime() <= last.getTime())
    return invalid('O instante da revisão precisa ser posterior ao registro anterior.');
  const due = date(state.dueAt);
  if (!last && current.getTime() < due.getTime())
    return invalid('A revisão não pode preceder a criação do cartão.');
  if (state.card.dueAt !== due.toISOString() || state.card.lastReviewAt !== state.lastReviewAt)
    return invalid('Os instantes do cartão não correspondem ao histórico.');
  const numeric = [
    'stability',
    'stabilityFast',
    'difficulty',
    'reps',
    'lapses',
    'scheduledDays',
    'learningStep',
    'state',
  ];
  if (
    numeric.some(
      (key) =>
        typeof state.card[key] !== 'number' ||
        !Number.isFinite(state.card[key]) ||
        (state.card[key] as number) < 0,
    )
  )
    return invalid('O estado de memória está incompleto.');
  if (typeof state.card.cardId !== 'string' || typeof state.card.scheduleStatus !== 'string')
    return invalid('A identidade do cartão está incompleta.');
  const scheduler = await DefaultScheduler({
    ...policy,
    desiredRetention,
    weights: weights as number[],
  });
  const card = { ...state.card, dueAt: due, lastReviewAt: last } as DefaultSchedulerCard<'FSRS-7'>;
  const result = scheduler.review({ card, grade, now: current });
  return { state: stored(result.card, state.config), log: json(result.revlog) };
}

/** EST-20: prévia do próximo intervalo por nota (sem avançar o cartão). */
export interface FsrsIntervalPreview {
  rating: 1 | 2 | 3 | 4;
  dueAt: string;
  intervalDays: number;
}
/** EST-20: estimativa do próximo intervalo para cada um dos quatro níveis, calculada a partir do
 * instante de vencimento do cartão (nunca antes dele). Não grava nem avança o estado de memória. */
export async function previewFsrsIntervals(
  state: StoredFsrsState,
  now: Date,
): Promise<FsrsIntervalPreview[]> {
  if (
    state.algorithm !== 'FSRS-7' ||
    state.packageVersion !== '6.0.1' ||
    state.config.parameterVersion !== parameterVersion
  )
    return invalid('Esta revisão usa uma versão diferente do algoritmo. Preserve o histórico antes de atualizar.');
  const desiredRetention = retentionOf(state.config.desiredRetention);
  const weights = state.config.weights;
  if (
    !Array.isArray(weights) ||
    weights.length !== 34 ||
    weights.some((n) => typeof n !== 'number' || !Number.isFinite(n))
  )
    return invalid('Os parâmetros de revisão estão incompletos.');
  const scheduler = await DefaultScheduler({ ...policy, desiredRetention, weights: weights as number[] });
  const due = date(state.dueAt);
  const last = state.lastReviewAt === null ? null : date(state.lastReviewAt);
  const at = date(now).getTime() < due.getTime() ? due : date(now);
  const base = { ...state.card, dueAt: due, lastReviewAt: last } as DefaultSchedulerCard<'FSRS-7'>;
  return ([1, 2, 3, 4] as const).map((grade) => {
    const result = scheduler.review({ card: { ...base }, grade, now: at });
    return {
      rating: grade,
      dueAt: date(result.card.dueAt).toISOString(),
      intervalDays: Number(result.revlog.scheduledDays ?? 0),
    };
  });
}

/**
 * Presentation date only: the computed dueAt is never replaced. L1: fuso e descanso vêm da política
 * salva (calendário único); sem política, nenhum dia é tratado como descanso.
 */
export function fsrsPlannedDate(dueAt: string, policy: SchedulingPolicy | null = null, ownerTimeZone?: string | null): string {
  return fsrsPresentationDate(dueAt, policy, ownerTimeZone);
}
