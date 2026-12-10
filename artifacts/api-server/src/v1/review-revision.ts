import type { Scope } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import type { Queryable } from './read-model';

/**
 * ARQ-02: domínios cujos eventos não alteram o que uma prévia de revisão (projeto, currículo, fonte)
 * lista: pulsos legados, rotina e hábitos, saúde, finanças, foco, avisos e preferências. Uma alteração
 * neles não invalida a prévia. Qualquer outro evento na janela (tarefa, projeto, estudo, fonte…) invalida.
 * Foco que conclui tarefa emite o próprio evento de tarefa, então continua invalidando.
 */
const UNRELATED_EVENTS =
  '^(routine|health[A-Za-z]*|finance[A-Za-z]*|focus|notice|settings|schedulingPolicy)[.]|^studySession[.]heartbeat$';

/** A revisão global continua como sincronização; só eventos relacionados à prévia a invalidam. */
export async function assertReviewRevision(
  tx: Queryable,
  owner: string,
  scope: Scope,
  expected: number,
  currentBefore: number,
): Promise<void> {
  const conflict = () => {
    throw new DomainError(
      'VERSION_CONFLICT',
      'Os registros da revisão mudaram. Confira a prévia novamente.',
    );
  };
  if (!Number.isSafeInteger(expected) || expected < 0 || expected > currentBefore) conflict();
  if (expected === currentBefore) return;
  const row = (
    await tx.query<{ unrelated: number }>(
      `SELECT count(*)::integer AS unrelated FROM domain_events WHERE owner_id=$1 AND scope=$2
     AND revision>$3 AND revision<=$4 AND event_type ~ $5`,
      [owner, scope, expected, currentBefore, UNRELATED_EVENTS],
    )
  ).rows[0];
  if (row.unrelated !== currentBefore - expected) conflict();
}

/**
 * ARQ-02 — validação localizada por entidade. Substitui, quando o chamador conhece a entidade, a
 * dependência da revisão global: só a versão daquela entidade importa; mudanças em outras não invalidam.
 * A tabela é uma lista fechada (nunca concatena entrada não controlada no SQL).
 */
const ENTITY_TABLES = ['projects', 'tasks', 'task_activity', 'followups'] as const;
export async function assertEntityVersion(
  tx: Queryable,
  owner: string,
  scope: Scope,
  table: (typeof ENTITY_TABLES)[number],
  id: string,
  expectedVersion: number,
): Promise<void> {
  if (!ENTITY_TABLES.includes(table))
    throw new DomainError('VALIDATION_ERROR', 'Entidade de concorrência desconhecida.');
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
    throw new DomainError('VERSION_CONFLICT', 'A versão esperada da entidade é inválida.');
  const found = await tx.query<{ version: number }>(
    `SELECT version FROM ${table} WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL`,
    [owner, scope, id],
  );
  if (!found.rows[0])
    throw new DomainError('NOT_FOUND', 'Registro não encontrado neste âmbito.');
  if (found.rows[0].version !== expectedVersion)
    throw new DomainError('VERSION_CONFLICT', 'Este registro mudou. Confira a versão atual antes de alterar.');
}

/**
 * ARQ-02 — mesclagem segura de campos independentes. Compara a versão carregada (base), as alterações
 * locais (local) e a versão atual do servidor (server), campo a campo:
 * - campo que só o local mudou → vence o local;
 * - campo que só o servidor mudou → vence o servidor;
 * - campo que os dois mudaram → conflito real (fica o valor do servidor e o campo é listado).
 * Campos independentes são mesclados; conflito real exige revisão humana.
 */
export interface MergeResult<T extends Record<string, unknown>> {
  merged: T;
  conflicts: string[];
}
export function mergeSafeFields<T extends Record<string, unknown>>(
  base: T,
  local: Partial<T>,
  server: T,
): MergeResult<T> {
  const merged: Record<string, unknown> = { ...server };
  const conflicts: string[] = [];
  for (const key of Object.keys(local)) {
    const localValue = local[key];
    const baseValue = base[key];
    const serverValue = server[key];
    const localChanged = JSON.stringify(localValue) !== JSON.stringify(baseValue);
    const serverChanged = JSON.stringify(serverValue) !== JSON.stringify(baseValue);
    if (localChanged && !serverChanged) merged[key] = localValue;
    else if (localChanged && serverChanged) conflicts.push(key);
  }
  return { merged: merged as T, conflicts: conflicts.sort() };
}
