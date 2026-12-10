// G2 — Configurações transversais, busca global e exportação verificável.
// Preferências do proprietário (uma por proprietário); busca e exportação são sempre por âmbito.
import type { Scope } from './index';

export interface OwnerSettingsInput {
  /** Nome de exibição; vazio usa o nome do proprietário. */
  displayName: string;
  /** Fuso IANA usado para apresentar datas e horários (datas civis não mudam). */
  timeZone: string;
  /** Oculta valores financeiros em telas compartilhadas (apresentação; não altera dados nem cálculos). */
  hideFinanceValues: boolean;
}
export type NoticeChannelState = 'active' | 'future';
export interface OwnerSettings extends OwnerSettingsInput {
  /** 0 = nunca salvo (valores padrão exibidos, nada persistido ainda). */
  version: number;
  updatedAt: string | null;
  /** Nome do proprietário (somente leitura) para o caso de displayName vazio. */
  ownerName: string;
  /** Somente "na interface" está ativo; e-mail e push são futuros, desligados e não configuráveis. */
  channels: { interface: 'active'; email: 'future'; push: 'future' };
}
export type SettingsCommand = {
  type: 'settings.update';
  scope: Scope;
  /** Versão lida (0 quando nunca salvo). */
  expectedVersion: number;
} & OwnerSettingsInput;
export type SettingsEvent = 'settings.updated';

// ---------- Busca global ----------
export type SearchResultKind =
  | 'project'
  | 'task'
  | 'followup'
  | 'reference'
  | 'subject'
  | 'curriculum'
  | 'studyProgram'
  | 'routine'
  | 'financeObligation'
  | 'healthFactor'
  | 'healthCheckin';
export interface SearchResult {
  kind: SearchResultKind;
  id: string;
  title: string;
  /** Trecho curto em torno do termo (texto puro). */
  excerpt: string;
  /** Rota da interface para abrir o registro no mesmo âmbito. */
  path: string;
  archived: boolean;
}
export interface SearchResponse {
  scope: Scope;
  query: string;
  results: SearchResult[];
  /** Tipos consultados neste âmbito (Saúde/Financeiro só no Pessoal). */
  searched: SearchResultKind[];
  truncated: boolean;
}

// ---------- Exportação verificável ----------
export type HealthExportField = 'mood' | 'energy' | 'sleepMinutes' | 'trainingMinutes' | 'note' | 'factors';
export interface ExportManifest {
  format: 'imperador-v1-export';
  formatVersion: 1;
  kind: 'scope' | 'modules' | 'health-selective';
  scope: Scope;
  schemaVersion: number;
  exportedAt: string;
  ownerId: string;
  /** Contagem de linhas por tabela/entidade presente em `data`. */
  counts: Record<string, number>;
  total: number;
  algorithm: 'sha256';
  /** SHA-256 (hex) do JSON canônico de `data` (chaves ordenadas, sem espaços). */
  sha256: string;
  canonicalization: string;
  /** O que ficou de fora de propósito (segredos, sessões, conteúdo binário). */
  excluded: { tables: string[]; columns: Record<string, string[]> };
  selection?: { from: string; to: string; fields: HealthExportField[] };
  /** Seleção de módulos; vínculos transitivos são incluídos e discriminados. */
  modules?: import('./portability').ExportModule[];
  dependencies?: Record<string, number>;
}
export interface ExportFile {
  manifest: ExportManifest;
  data: Record<string, unknown[]>;
}
export interface ExportVerification {
  ok: boolean;
  problems: string[];
}
