import type { Command, CommandRequest, Scope } from '@imperador/contracts';
import { isRecordDestination } from './command-navigation';

/**
 * ARQ-01: operações pendentes independentes. Cada pedido mantém a própria identificação (operationId),
 * então um salvamento que ficou sem confirmação só bloqueia outro pedido sobre a MESMA entidade.
 */
export interface PendingOperation {
  ownerId: string;
  request: CommandRequest;
  returnTo?: string;
  quiet?: boolean;
}

export const legacyPendingKey = 'imperador.v1.pending-command';
export const queuePendingKey = 'imperador.v1.pending-queue';

const TARGET_FIELDS = [
  'executionId',
  'sessionId',
  'taskId',
  'projectId',
  'followupId',
  'accountId',
  'entityId',
  'id',
  // ARQ-01: identificadores específicos de entidade, para que a fila por entidade
  // distinga um fator de saúde, uma regra financeira, uma matéria etc. — e não
  // apenas o tipo do comando. Mantidos após os campos já existentes (ordem
  // preservada para comandos antigos).
  'factorId',
  'ruleId',
  'categoryId',
  'movementId',
  'budgetId',
  'obligationId',
  'eventId',
  'routineId',
  'noteId',
  'referenceId',
  'subjectId',
  'programId',
  'stageId',
  'milestoneId',
  'viewId',
  'batchId',
  'checkinId',
  'blockId',
  'cardId',
  'materialId',
  'reviewId',
  'activityId',
  'relationId',
  'templateId',
  'curriculumId',
  'recurrenceId',
  'scenarioId',
] as const;

/** Entidade afetada pelo comando; sem identificador, o tipo do comando (criações do mesmo tipo). */
export type CommandKey = { type: string; scope: Scope } & Record<string, unknown>;
export type BlockableCommand = Command | CommandKey;

export function commandTarget(command: BlockableCommand): string {
  const fields = command as unknown as Record<string, unknown>;
  for (const key of TARGET_FIELDS) {
    const value = fields[key];
    if (typeof value === 'string' && value) return `${command.scope}:${value}`;
  }
  return `${command.scope}:${command.type}`;
}

/** Pedido ainda sem confirmação que depende da mesma entidade do novo comando. */
export function blockingOperation<T extends { request: CommandRequest }>(
  operations: readonly T[],
  command: BlockableCommand,
): T | undefined {
  const target = commandTarget(command);
  return operations.find((item) => commandTarget(item.request.command) === target);
}

function valid(value: unknown): value is PendingOperation {
  const item = value as PendingOperation | null;
  return Boolean(item?.ownerId && item.request?.operationId && item.request.command);
}

export function readQueue(storage: Pick<Storage, 'getItem'>): PendingOperation[] {
  const clean = (item: PendingOperation): PendingOperation => ({
    ...item,
    returnTo: isRecordDestination(item.returnTo) ? item.returnTo : undefined,
  });
  try {
    const queue = JSON.parse(storage.getItem(queuePendingKey) || 'null') as unknown;
    if (Array.isArray(queue)) {
      const seen = new Set<string>();
      return queue.filter(valid).filter((item) => {
        if (item.quiet || seen.has(item.request.operationId)) return false;
        seen.add(item.request.operationId);
        return true;
      }).map(clean);
    }
    const legacy = JSON.parse(storage.getItem(legacyPendingKey) || 'null') as unknown;
    return valid(legacy) && !legacy.quiet ? [clean(legacy)] : [];
  } catch {
    return [];
  }
}

/**
 * ARQ-01: estados visíveis do salvamento, derivados da fila de pendentes e dos
 * resultados dos reenvios. Um único estado por vez; eventos técnicos internos
 * (pulsos de cronômetro, heartbeat) não produzem estado.
 */
export type SavePhase = 'idle' | 'saving' | 'saved' | 'awaiting' | 'conflict' | 'review';

export const SAVE_PHASE_LABEL: Record<SavePhase, string> = {
  idle: '',
  saving: 'Salvando…',
  saved: 'Salvo',
  awaiting: 'Aguardando conexão',
  conflict: 'Conflito',
  review: 'Necessita revisão',
};

/** ARQ-01: classifica a falha de um pedido (reenviado) para o estado visível correspondente. */
export function savePhaseForFailure(status: number | undefined, code?: string): SavePhase {
  if (code === 'VERSION_CONFLICT' || code === 'DEPENDENCY_CONFLICT' || status === 409) return 'conflict';
  return status === undefined ? 'awaiting' : 'review';
}

/** Pulsos silenciosos são descartáveis e nunca são persistidos. O formato antigo guarda o primeiro pedido. */
export function writeQueue(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  operations: readonly PendingOperation[],
): void {
  try {
    const durable = operations.filter((item) => !item.quiet);
    if (durable.length) {
      storage.setItem(queuePendingKey, JSON.stringify(durable));
      storage.setItem(legacyPendingKey, JSON.stringify(durable[0]));
    } else {
      storage.removeItem(queuePendingKey);
      storage.removeItem(legacyPendingKey);
    }
  } catch {
    /* A fila em memória continua disponível se o armazenamento estiver bloqueado. */
  }
}
