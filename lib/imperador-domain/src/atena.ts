// Item 5 — regras puras da Atena: custo, teto, leitura defensiva da resposta do provedor e intenções locais.
// Nada aqui grava fatos: propostas são candidatas e passam pelo parser de comandos antes de serem exibidas.
import type { AtenaProposalKind, AtenaSettings } from '@imperador/contracts';
import { DomainError } from './index';

export const ATENA_MAX_TEXT = 2000;
export const ATENA_MAX_REPLY = 4000;
export const ATENA_MAX_OUTPUT_TOKENS = 700;
export const ATENA_MAX_PROPOSALS = 3;
export const ATENA_CAP_LIMIT_MICRO_USD = 20_000_000;
export const ATENA_HISTORY_PAIRS = 6;

/** Micro-USD for a call, rounded up (prices are per million tokens). */
export function atenaCost(
  inputTokens: number,
  outputTokens: number,
  prices: Pick<AtenaSettings, 'inputPriceMicroUsd' | 'outputPriceMicroUsd'>,
): number {
  if (prices.inputPriceMicroUsd === null || prices.outputPriceMicroUsd === null)
    throw new DomainError('VALIDATION_ERROR', 'Preços do modelo não configurados.');
  return Math.ceil((inputTokens * prices.inputPriceMicroUsd + outputTokens * prices.outputPriceMicroUsd) / 1_000_000);
}
/**
 * Conservative token estimate (upper bound) used to reserve budget before calling the provider:
 * 1 token per 2 characters plus a per-message overhead. Real tokenizers use ~3–4 characters per token.
 */
export function atenaInputEstimate(messages: ReadonlyArray<{ content: string }>): number {
  return messages.reduce((total, m) => total + Math.ceil(Array.from(m.content).length / 2) + 16, 16);
}

export function parseAtenaText(value: unknown): string {
  if (typeof value !== 'string') throw new DomainError('VALIDATION_ERROR', 'Escreva sua mensagem para a Atena.');
  const text = value.trim();
  if (!text || Array.from(text).length > ATENA_MAX_TEXT)
    throw new DomainError('VALIDATION_ERROR', `Escreva de 1 a ${ATENA_MAX_TEXT} caracteres.`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text))
    throw new DomainError('VALIDATION_ERROR', 'A mensagem contém caracteres de controle.');
  return text;
}

export interface AtenaRawProposal {
  kind: AtenaProposalKind;
  [key: string]: unknown;
}
const kinds = new Set<AtenaProposalKind>(['task.create', 'followup.create', 'dayPlan.replan']);
const clean = (value: string, max: number) =>
  Array.from(value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim()).slice(0, max).join('');

/** Defensive read of the provider output. Anything unexpected degrades to plain text without proposals. */
export function parseAtenaReply(content: string): { reply: string; proposals: AtenaRawProposal[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { reply: clean(content, ATENA_MAX_REPLY) || 'Sem resposta do provedor.', proposals: [] };
  }
  const raw = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const reply = typeof raw.reply === 'string' ? clean(raw.reply, ATENA_MAX_REPLY) : '';
  const proposals = Array.isArray(raw.proposals)
    ? raw.proposals
        .filter(
          (p): p is AtenaRawProposal =>
            !!p && typeof p === 'object' && !Array.isArray(p) && kinds.has((p as { kind: AtenaProposalKind }).kind),
        )
        .slice(0, ATENA_MAX_PROPOSALS)
    : [];
  return { reply: reply || (proposals.length ? 'Preparei uma proposta para você conferir.' : 'Sem resposta do provedor.'), proposals };
}

/** Explicit, deterministic intents understood by the local mode (no inference). */
export function localAtenaIntent(text: string): AtenaRawProposal | { kind: 'summary' } {
  const task = /^(?:criar|nova|adicionar)\s+tarefa\s*[:\-–]\s*(.+?)(?:\s+até\s+(\d{4}-\d{2}-\d{2}))?$/i.exec(text);
  if (task) return { kind: 'task.create', title: clean(task[1], 180), ...(task[2] ? { dueDate: task[2] } : {}) };
  const followup = /^(?:acompanhar|registrar acompanhamento)\s*[:\-–]\s*(.+)$/i.exec(text);
  if (followup) return { kind: 'followup.create', title: clean(followup[1], 180), intervalDays: 7 };
  if (/^replanejar(?:\s+(?:o\s+)?dia)?\.?$/i.test(text)) return { kind: 'dayPlan.replan' };
  return { kind: 'summary' };
}

/** Settings input in micro-USD integers (exact; the interface converts from dollars). */
export function parseAtenaSettings(value: unknown): Omit<AtenaSettings, 'version'> & { expectedVersion: number } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DomainError('VALIDATION_ERROR', 'Configuração inválida.');
  const raw = value as Record<string, unknown>;
  const keys = ['enabled', 'model', 'monthlyCapMicroUsd', 'inputPriceMicroUsd', 'outputPriceMicroUsd', 'expectedVersion'];
  const extra = Object.keys(raw).find((k) => !keys.includes(k));
  if (extra) throw new DomainError('VALIDATION_ERROR', `Campo não permitido: ${extra}.`);
  const missing = keys.find((k) => !(k in raw));
  if (missing) throw new DomainError('VALIDATION_ERROR', `Campo obrigatório ausente: ${missing}.`);
  const int = (v: unknown, label: string, min: number, max: number) => {
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max)
      throw new DomainError('VALIDATION_ERROR', `${label} fora do intervalo permitido.`);
    return v as number;
  };
  const price = (v: unknown, label: string) => (v === null ? null : int(v, label, 0, 1_000_000_000));
  if (typeof raw.enabled !== 'boolean') throw new DomainError('VALIDATION_ERROR', 'Informe se a conversa generativa está ligada.');
  if (typeof raw.model !== 'string' || !/^[A-Za-z0-9._:-]{0,80}$/.test(raw.model.trim()))
    throw new DomainError('VALIDATION_ERROR', 'Modelo: use o identificador exato do provedor (letras, números, ponto, hífen).');
  const settings = {
    enabled: raw.enabled,
    model: raw.model.trim(),
    monthlyCapMicroUsd: int(raw.monthlyCapMicroUsd, 'Teto mensal (até US$ 20)', 0, ATENA_CAP_LIMIT_MICRO_USD),
    inputPriceMicroUsd: price(raw.inputPriceMicroUsd, 'Preço de entrada'),
    outputPriceMicroUsd: price(raw.outputPriceMicroUsd, 'Preço de saída'),
    expectedVersion: int(raw.expectedVersion, 'Versão esperada', 0, 2_147_483_646),
  };
  if (settings.enabled && (!settings.model || settings.inputPriceMicroUsd === null || settings.outputPriceMicroUsd === null))
    throw new DomainError('VALIDATION_ERROR', 'Para ligar, informe o modelo e os dois preços por milhão de tokens.');
  return settings;
}
