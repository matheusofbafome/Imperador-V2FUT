// G2 — busca global somente leitura, estritamente por proprietário E âmbito.
// Nunca cruza Pessoal↔Profissional; Saúde e Financeiro só são consultados no Pessoal.
// Busca literal (curingas do LIKE escapados), sem ranking inferido: ordem fixa por tipo e título.
import type { Scope, SearchResponse, SearchResult, SearchResultKind } from '@imperador/contracts';
import {
  SEARCH_KINDS_PERSONAL,
  SEARCH_KINDS_PROFESSIONAL,
  likePattern,
  searchExcerpt,
  type SearchQuery,
} from '@imperador/domain';
import type { Queryable } from './read-model';

interface Source {
  kind: SearchResultKind;
  /** SQL com $1 owner, $2 scope, $3 padrão LIKE; devolve id, title, body, archived. */
  sql: string;
  path: (id: string) => string;
}
const PER_KIND = 25;
const sources: Source[] = [
  {
    kind: 'project',
    sql: `SELECT id, name AS title, concat_ws(' ', outcome, description, criteria) AS body, archived_at IS NOT NULL AS archived
          FROM projects WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL
          AND (name ILIKE $3 ESCAPE '\\' OR outcome ILIKE $3 ESCAPE '\\' OR description ILIKE $3 ESCAPE '\\' OR criteria ILIKE $3 ESCAPE '\\')`,
    path: (id) => `/projetos/${id}`,
  },
  {
    kind: 'task',
    sql: `SELECT id, title, concat_ws(' ', waiting_reason, due_source) AS body, archived_at IS NOT NULL AS archived
          FROM tasks WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL
          AND (title ILIKE $3 ESCAPE '\\' OR waiting_reason ILIKE $3 ESCAPE '\\' OR due_source ILIKE $3 ESCAPE '\\')`,
    path: (id) => `/tarefas/${id}`,
  },
  {
    kind: 'followup',
    sql: `SELECT id, title, '' AS body, status='resolved' AS archived
          FROM followups WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND title ILIKE $3 ESCAPE '\\'`,
    path: (id) => `/tarefas/acompanhamentos/${id}`,
  },
  {
    kind: 'reference',
    sql: `SELECT r.id, r.title, concat_ws(' ', r.excerpt, r.provenance, d.body) AS body, r.archived_at IS NOT NULL AS archived
          FROM knowledge_references r
          LEFT JOIN knowledge_details d ON d.owner_id=r.owner_id AND d.scope=r.scope AND d.reference_id=r.id
          WHERE r.owner_id=$1 AND r.scope=$2 AND r.deleted_at IS NULL
          AND (r.title ILIKE $3 ESCAPE '\\' OR r.excerpt ILIKE $3 ESCAPE '\\' OR r.provenance ILIKE $3 ESCAPE '\\' OR d.body ILIKE $3 ESCAPE '\\')`,
    path: (id) => `/conhecimento/biblioteca/${id}`,
  },
  {
    kind: 'subject',
    sql: `SELECT id, name AS title, objective AS body, archived_at IS NOT NULL AS archived
          FROM study_subjects WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL
          AND (name ILIKE $3 ESCAPE '\\' OR objective ILIKE $3 ESCAPE '\\')`,
    path: (id) => `/estudos/materias/${id}`,
  },
  {
    kind: 'curriculum',
    sql: `SELECT id, coalesce(nullif(data->>'title',''), 'Currículo sem título') AS title, '' AS body, archived_at IS NOT NULL AS archived
          FROM study_curricula WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND data->>'title' ILIKE $3 ESCAPE '\\'`,
    path: (id) => `/estudos/curriculos/${id}`,
  },
  {
    kind: 'studyProgram',
    sql: `SELECT id, title, goal AS body, archived_at IS NOT NULL AS archived
          FROM study_programs WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL
          AND (title ILIKE $3 ESCAPE '\\' OR goal ILIKE $3 ESCAPE '\\')`,
    path: (id) => `/estudos/programas/${id}`,
  },
  {
    kind: 'routine',
    sql: `SELECT id, title, '' AS body, archived_at IS NOT NULL AS archived
          FROM routines WHERE owner_id=$1 AND scope=$2 AND title ILIKE $3 ESCAPE '\\'`,
    path: (id) => `/rotina/regras/${id}`,
  },
  {
    // Somente a descrição: valores nunca entram no trecho (privacidade de apresentação).
    kind: 'financeObligation',
    sql: `SELECT id, description AS title, '' AS body, cancelled_at IS NOT NULL AS archived
          FROM finance_obligations WHERE owner_id=$1 AND scope=$2 AND description ILIKE $3 ESCAPE '\\'`,
    path: (id) => `/financeiro/titulos/${id}`,
  },
  {
    kind: 'healthFactor',
    sql: `SELECT id, name AS title, description AS body, archived_at IS NOT NULL AS archived
          FROM health_factors WHERE owner_id=$1 AND scope=$2
          AND (name ILIKE $3 ESCAPE '\\' OR description ILIKE $3 ESCAPE '\\')`,
    path: () => '/saude/fatores',
  },
  {
    kind: 'healthCheckin',
    sql: `SELECT id, 'Registro de ' || to_char(date, 'DD/MM/YYYY') AS title, note AS body, false AS archived
          FROM health_checkins WHERE owner_id=$1 AND scope=$2 AND deleted_at IS NULL AND note ILIKE $3 ESCAPE '\\'`,
    path: (id) => `/saude/registros/${id}`,
  },
];

export function searchableKinds(scope: Scope): readonly SearchResultKind[] {
  return scope === 'pessoal' ? SEARCH_KINDS_PERSONAL : SEARCH_KINDS_PROFESSIONAL;
}

export async function readSearch(
  tx: Queryable,
  owner: string,
  scope: Scope,
  query: SearchQuery,
): Promise<SearchResponse> {
  const allowed = searchableKinds(scope);
  const pattern = likePattern(query.q);
  const results: SearchResult[] = [];
  let truncated = false;
  for (const source of sources) {
    if (!allowed.includes(source.kind)) continue;
    const rows = (
      await tx.query<{ id: string; title: string; body: string | null; archived: boolean }>(
        `${source.sql} ORDER BY 2, 1 LIMIT ${PER_KIND + 1}`,
        [owner, scope, pattern],
      )
    ).rows;
    if (rows.length > PER_KIND) truncated = true;
    for (const row of rows.slice(0, PER_KIND)) {
      results.push({
        kind: source.kind,
        id: row.id,
        title: row.title,
        excerpt: searchExcerpt(row.body ?? '', query.q),
        path: source.path(row.id),
        archived: Boolean(row.archived),
      });
    }
  }
  if (results.length > query.limit) truncated = true;
  return { scope, query: query.q, results: results.slice(0, query.limit), searched: [...allowed], truncated };
}
