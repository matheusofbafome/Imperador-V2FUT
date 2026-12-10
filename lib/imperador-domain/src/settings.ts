// G2 — regras puras de Configurações transversais, busca global e exportação verificável.
// Sem I/O: validação de entrada, JSON canônico e conferência estrutural do manifesto.
import type {
  ExportFile,
  HealthExportField,
  OwnerSettingsInput,
  SearchResultKind,
  SettingsCommand,
} from '@imperador/contracts';
import { DomainError } from './index';
import { DEFAULT_TIME_ZONE, isValidTimeZone, parseCivilDate } from './time';

export { DEFAULT_TIME_ZONE, isValidTimeZone };
const invalid = (message: string, field?: string): never => {
  throw new DomainError('VALIDATION_ERROR', message, field ? { field, retryable: false } : { retryable: false });
};

function exact(raw: Record<string, unknown>, keys: readonly string[]) {
  const extra = Object.keys(raw).find((key) => !keys.includes(key));
  if (extra) invalid(`Campo não permitido: ${extra}.`, extra);
  const missing = keys.find((key) => !Object.hasOwn(raw, key));
  if (missing) invalid(`Campo obrigatório ausente: ${missing}.`, missing);
}
const settingsKeys = ['displayName', 'timeZone', 'hideFinanceValues'] as const;

export function parseSettingsInput(value: unknown): OwnerSettingsInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Envie as preferências como objeto.');
  const raw = value as Record<string, unknown>;
  exact(raw, settingsKeys);
  if (typeof raw.displayName !== 'string' || /[\u0000-\u001f\u007f]/.test(raw.displayName))
    invalid('Nome de exibição: texto inválido.', 'displayName');
  const displayName = (raw.displayName as string).trim();
  if (Array.from(displayName).length > 80) invalid('Nome de exibição: use até 80 caracteres.', 'displayName');
  const timeZone = typeof raw.timeZone === 'string' ? raw.timeZone.trim() : '';
  if (!isValidTimeZone(timeZone)) invalid('Fuso horário: use um nome IANA válido, como Europe/Madrid.', 'timeZone');
  if (typeof raw.hideFinanceValues !== 'boolean') invalid('Ocultar valores financeiros: informe sim ou não.', 'hideFinanceValues');
  return { displayName, timeZone, hideFinanceValues: raw.hideFinanceValues as boolean };
}

export const isSettings = (command: { type: string }): command is SettingsCommand =>
  command.type === 'settings.update';

export function parseSettingsCommand(value: unknown): SettingsCommand | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.type !== 'settings.update') return null;
  exact(raw, ['type', 'scope', 'expectedVersion', ...settingsKeys]);
  if (raw.scope !== 'pessoal' && raw.scope !== 'profissional')
    invalid('Escolha o âmbito pessoal ou profissional.');
  const expected = raw.expectedVersion;
  if (!Number.isInteger(expected) || (expected as number) < 0 || (expected as number) > 2_147_483_646)
    invalid('Versão esperada inválida.');
  const { displayName, timeZone, hideFinanceValues } = parseSettingsInput({
    displayName: raw.displayName,
    timeZone: raw.timeZone,
    hideFinanceValues: raw.hideFinanceValues,
  });
  return {
    type: 'settings.update',
    scope: raw.scope as SettingsCommand['scope'],
    expectedVersion: expected as number,
    displayName,
    timeZone,
    hideFinanceValues,
  };
}

// ---------- Busca ----------
export const SEARCH_KINDS_PROFESSIONAL: readonly SearchResultKind[] = [
  'project',
  'task',
  'followup',
  'reference',
];
/** Saúde e Financeiro existem somente no Pessoal; Estudos e Rotina também são pessoais no esquema atual. */
export const SEARCH_KINDS_PERSONAL: readonly SearchResultKind[] = [
  'project',
  'task',
  'followup',
  'reference',
  'subject',
  'curriculum',
  'studyProgram',
  'routine',
  'financeObligation',
  'healthFactor',
  'healthCheckin',
];
export interface SearchQuery {
  q: string;
  limit: number;
}
export function parseSearchQuery(input: { q?: unknown; limit?: unknown }): SearchQuery {
  if (typeof input.q !== 'string') invalid('Informe o termo de busca.');
  const q = (input.q as string).trim().replace(/\s+/g, ' ');
  if (/[\u0000-\u001f\u007f]/.test(q)) invalid('Termo de busca inválido.');
  if (Array.from(q).length < 2) invalid('Use pelo menos 2 caracteres na busca.');
  if (Array.from(q).length > 120) invalid('Use até 120 caracteres na busca.');
  let limit = 40;
  if (input.limit !== undefined && input.limit !== null) {
    if (typeof input.limit !== 'string' || !/^[1-9]\d{0,2}$/.test(input.limit) || Number(input.limit) > 100)
      invalid('Limite de resultados: de 1 a 100.');
    limit = Number(input.limit);
  }
  return { q, limit };
}
/** Escapa curingas do LIKE: a busca é por texto literal. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
/** Trecho curto (até ~140 caracteres) em torno da primeira ocorrência, sem quebrar palavras no meio. */
export function searchExcerpt(text: string, q: string, size = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= size) return clean;
  const at = clean.toLocaleLowerCase('pt-BR').indexOf(q.toLocaleLowerCase('pt-BR'));
  if (at < 0) return `${clean.slice(0, size - 1).trimEnd()}…`;
  const start = Math.max(0, at - Math.floor((size - q.length) / 2));
  const end = Math.min(clean.length, start + size);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '…' : ''}`;
}

// ---------- Exportação ----------
export const HEALTH_EXPORT_FIELDS: readonly HealthExportField[] = [
  'mood',
  'energy',
  'sleepMinutes',
  'trainingMinutes',
  'note',
  'factors',
];
const civil = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const civilDate = (value: unknown, label: string) => {
  if (typeof value !== 'string' || !civil.test(value)) invalid(`${label}: use AAAA-MM-DD.`);
  const parsed = new Date(`${value as string}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value)
    invalid(`${label}: data inexistente.`);
  return value as string;
};
export interface HealthExportRequest {
  from: string;
  to: string;
  fields: HealthExportField[];
}
/** Exportação seletiva da Saúde: período fechado (até 3660 dias) e campos escolhidos explicitamente. */
export function parseHealthExportRequest(input: { from?: unknown; to?: unknown; fields?: unknown }): HealthExportRequest {
  const from = civilDate(input.from, 'Início do período');
  const to = civilDate(input.to, 'Fim do período');
  if (from > to) invalid('O início do período deve ser anterior ou igual ao fim.');
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  if (days > 3660) invalid('Período máximo: 10 anos.');
  if (typeof input.fields !== 'string' || !input.fields.trim()) invalid('Escolha ao menos um campo da Saúde.');
  const fields = [...new Set((input.fields as string).split(',').map((item) => item.trim()))];
  if (fields.some((field) => !HEALTH_EXPORT_FIELDS.includes(field as HealthExportField)))
    invalid('Campo da Saúde desconhecido.');
  return { from, to, fields: HEALTH_EXPORT_FIELDS.filter((field) => fields.includes(field)) };
}

/** JSON canônico: chaves ordenadas, sem espaços; bigint vira texto. Base do SHA-256 do manifesto. */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'bigint') return JSON.stringify(value.toString());
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return 'null';
}

/**
 * Conferência estrutural de um arquivo exportado (sem o hash, que depende de SHA-256 do ambiente).
 * Devolve os problemas encontrados e o texto canônico de `data` para o chamador calcular o SHA-256.
 */
export function inspectExport(file: unknown): { problems: string[]; canonical: string; declared: string | null } {
  const problems: string[] = [];
  if (!file || typeof file !== 'object' || Array.isArray(file))
    return { problems: ['O arquivo não contém um objeto de exportação.'], canonical: '', declared: null };
  const { manifest, data } = file as Partial<ExportFile>;
  if (!manifest || typeof manifest !== 'object') problems.push('Manifesto ausente.');
  if (!data || typeof data !== 'object' || Array.isArray(data))
    return { problems: [...problems, 'Conteúdo (data) ausente.'], canonical: '', declared: null };
  if (manifest) {
    if (manifest.format !== 'imperador-v1-export') problems.push('Formato desconhecido.');
    if (manifest.formatVersion !== 1) problems.push('Versão do formato desconhecida.');
    if (!['scope','modules','health-selective'].includes(manifest.kind)) problems.push('Tipo de exportação desconhecido.');
    if (manifest.scope !== 'pessoal' && manifest.scope !== 'profissional') problems.push('Âmbito inválido.');
    if (manifest.algorithm !== 'sha256') problems.push('Algoritmo de verificação desconhecido.');
    if (!Number.isInteger(manifest.schemaVersion)) problems.push('schema_version ausente.');
    if (typeof manifest.exportedAt !== 'string' || Number.isNaN(Date.parse(manifest.exportedAt)))
      problems.push('Data da exportação ausente.');
    const counts = manifest.counts ?? {};
    const tables = new Set([...Object.keys(counts), ...Object.keys(data)]);
    let total = 0;
    for (const table of tables) {
      const rows = (data as Record<string, unknown>)[table];
      if (!Array.isArray(rows)) {
        problems.push(`Tabela ${table} declarada no manifesto e ausente do conteúdo.`);
        continue;
      }
      total += rows.length;
      if (counts[table] !== rows.length)
        problems.push(`Contagem divergente em ${table}: manifesto ${counts[table] ?? 'ausente'}, arquivo ${rows.length}.`);
    }
    if (manifest.total !== total) problems.push(`Total divergente: manifesto ${manifest.total}, arquivo ${total}.`);
  }
  const declared = manifest && typeof manifest.sha256 === 'string' && /^[a-f0-9]{64}$/.test(manifest.sha256) ? manifest.sha256 : null;
  if (!declared) problems.push('SHA-256 ausente ou inválido no manifesto.');
  return { problems, canonical: canonicalJson(data), declared };
}
