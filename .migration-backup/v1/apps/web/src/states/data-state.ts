// G2 — padrão transversal "Estados vazios e feedback" (auditoria visual, melhoria transversal P1).
// Lógica pura (sem React) para decidir QUAL estado mostrar; o componente fica em DataState.tsx.
//
// Regra: nunca confundir
//   carregando        → ainda não sabemos (skeleton só aqui);
//   erro              → não conseguimos saber (mensagem + tentar de novo; o anterior segue válido);
//   falta de configuração → o recurso depende de uma escolha sua (CTA para configurar);
//   vazio inicial     → não existe nenhum registro ainda (CTA para criar o primeiro);
//   filtro sem resultado → há registros, mas o recorte atual não mostra nenhum (CTA para limpar filtros; sem paginação);
//   descanso          → dia de descanso: nada é sugerido de propósito.
// E, para valores: zero (informado como 0) ≠ sem registro (nada informado) — ver RecordedValue em DataState.tsx.
export type DataStateKind =
  | 'loading'
  | 'error'
  | 'not-configured'
  | 'rest'
  | 'initial-empty'
  | 'filtered-empty'
  | 'ready';

export interface DataStateInput {
  loading?: boolean;
  /** Mensagem de erro de leitura; presente = erro (tem precedência sobre carregando). */
  error?: string | null;
  /** false quando o recurso depende de uma configuração ainda não feita. */
  configured?: boolean;
  /** Dia de descanso: ausência de sugestões é intencional. */
  rest?: boolean;
  /** Quantidade total de registros existentes (sem filtro). */
  total?: number;
  /** Quantidade visível no recorte atual; ausente = igual ao total. */
  visible?: number;
}

export function resolveDataState(input: DataStateInput): DataStateKind {
  if (input.error) return 'error';
  if (input.loading) return 'loading';
  if (input.configured === false) return 'not-configured';
  if (input.rest) return 'rest';
  const total = input.total ?? 0;
  if (total === 0) return 'initial-empty';
  if ((input.visible ?? total) === 0) return 'filtered-empty';
  return 'ready';
}

/** Texto de valor que separa "0" de "sem registro". */
export function recordedText(value: number | null | undefined, format: (value: number) => string = String) {
  return value === null || value === undefined ? 'Sem registro' : format(value);
}
