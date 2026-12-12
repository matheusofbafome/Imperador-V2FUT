// L3 (Rodada 3) — descarte em cascata de projeto sem progresso. Regras puras: parsing e confirmação.
// A verificação de progresso/execução fica no servidor (apps/api/src/project-discard.ts), por consulta.
import type { Command } from '@imperador/contracts';
import { DomainError, parseId, parseScope, record, text } from './index';

export type ProjectDiscardCommand = Extract<Command, { type: 'project.discard' }>;

export const isProjectDiscard = (command: { type: string }): command is ProjectDiscardCommand =>
  command.type === 'project.discard';

/** Comparação tolerante a espaços nas pontas e caixa; nunca aceita nome vazio. */
export function discardNameMatches(projectName: string, typed: string): boolean {
  const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
  return normalize(typed).length > 0 && normalize(typed) === normalize(projectName);
}

export function parseProjectDiscard(raw: unknown): ProjectDiscardCommand | null {
  if (!raw || typeof raw !== 'object' || (raw as { type?: unknown }).type !== 'project.discard')
    return null;
  const input = record(
    raw,
    ['type', 'scope', 'projectId', 'expectedVersion', 'confirmName'],
    ['allowHistory'],
  );
  const version = input.expectedVersion;
  if (!Number.isSafeInteger(version) || (version as number) < 1)
    throw new DomainError('VALIDATION_ERROR', 'Versão inválida.');
  if (input.allowHistory !== undefined && typeof input.allowHistory !== 'boolean')
    throw new DomainError('VALIDATION_ERROR', 'Confirmação de histórico inválida.');
  return {
    type: 'project.discard',
    scope: parseScope(input.scope),
    projectId: parseId(input.projectId, 'Projeto'),
    expectedVersion: version as number,
    confirmName: text(input.confirmName, 'Confirmação do nome', 120, true, false),
    ...(input.allowHistory ? { allowHistory: true } : {}),
  };
}
