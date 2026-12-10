// G5 — Lista fechada das operações atendidas pelo roteador genérico de /api/v1/ (fim de semantic-api.ts).
// Antes, qualquer método/caminho com o formato `recurso[/id][/ação]` chegava aos ramos genéricos (ex.:
// GET em uma ação caía em "Idempotency-Key ausente" 400; DELETE/GET por id valiam para todo recurso).
// Agora a combinação precisa constar aqui — e tests/g5-router.test.ts prova que esta lista é EXATAMENTE
// o subconjunto do contrato OpenAPI com esse formato. Fora dela: 404 (formato sem operação) ou 405.
import { RouteError } from './semantic-api';

const OPERATIONS = new Set([
  'GET projects',
  'POST projects',
  'GET projects/{id}',
  'PATCH projects/{id}',
  'DELETE projects/{id}',
  'POST projects/{id}/reorder',
  'POST projects/{id}/complete',
  'POST projects/{id}/reopen',
  'GET tasks',
  'POST tasks',
  'GET tasks/{id}',
  'PATCH tasks/{id}',
  'DELETE tasks/{id}',
  'POST tasks/{id}/reorder',
  'POST tasks/{id}/move',
  'POST tasks/{id}/complete',
  'POST tasks/{id}/reopen',
  'PATCH tasks/{id}/planning',
  'PATCH tasks/{id}/stage',
  'GET task-activities',
  'POST task-activities',
  'GET task-activities/{id}',
  'PATCH task-activities/{id}',
  'DELETE task-activities/{id}',
  'GET followups',
  'POST followups',
  'GET followups/{id}',
  'PATCH followups/{id}',
  'DELETE followups/{id}',
  'GET project-stages',
  'POST project-stages',
  'GET project-stages/{id}',
  'PATCH project-stages/{id}',
  'DELETE project-stages/{id}',
  'POST project-stages/{id}/reorder',
  'GET project-milestones',
  'POST project-milestones',
  'GET project-milestones/{id}',
  'PATCH project-milestones/{id}',
  'DELETE project-milestones/{id}',
]);

export const GENERIC_OPERATIONS: ReadonlySet<string> = OPERATIONS;

/** Recusa (antes de ler corpo, cabeçalhos ou banco) o que não está no contrato. */
export function assertGenericOperation(method: string | undefined, resource: string, rawId: string | undefined, action: string | undefined) {
  // O contrato declara {id} como UUID: outro segmento (ex.: /tasks/reorder) não é um caminho do contrato.
  if (rawId !== undefined && !/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(rawId))
    throw new RouteError(404, 'ROUTE_NOT_FOUND', 'Esta operação ainda não existe na API local.');
  const hasId = rawId !== undefined;
  const shape = `${resource}${hasId ? '/{id}' : ''}${action ? `/${action}` : ''}`;
  if (OPERATIONS.has(`${method ?? ''} ${shape}`)) return;
  if (['GET', 'POST', 'PATCH', 'DELETE', 'PUT'].some((m) => OPERATIONS.has(`${m} ${shape}`)))
    throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível para este recurso.');
  throw new RouteError(404, 'ROUTE_NOT_FOUND', 'Esta operação ainda não existe na API local.');
}
