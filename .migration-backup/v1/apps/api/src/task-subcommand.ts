// Frente 1 — operações compostas (conclusão de projeto com decisões, Foco que conclui a tarefa).
// Cada efeito derivado passa pelo MESMO executor: recibo, evento, auditoria, ator/origem e invariantes
// próprios. A identidade da sub-operação deriva da operação principal, então a repetição da principal
// devolve o recibo original sem reexecutar nada (o recibo principal é verificado antes de qualquer efeito).
import { createHash } from 'node:crypto';
import type { Command, CommandRequest, CommandResult } from '@imperador/contracts';

export type SubCommandRunner = (command: Command) => Promise<CommandResult>;

/** Deterministic RFC 4122 v5-shaped UUID from the parent operation and the item position. */
export function derivedOperationId(parent: string, index: number): string {
  const hex = createHash('sha256').update(`imperador:sub:${parent}:${index}`).digest('hex');
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Builds the runner the executor hands to composite commands. */
export function subCommandRunner(
  parentOperationId: string,
  execute: (request: CommandRequest) => Promise<CommandResult>,
): SubCommandRunner {
  let index = 0;
  return (command) => execute({ operationId: derivedOperationId(parentOperationId, index++), command });
}
