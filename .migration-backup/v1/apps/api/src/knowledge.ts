import { createHash, randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import { assertReviewRevision } from './review-revision';
import type { OperationSource, Reference, ReferenceLink, Scope } from '@imperador/contracts';
import type {
  KnowledgeCommand,
  KnowledgeDetails,
  KnowledgeDocumentHistory,
  KnowledgeDocumentInput,
  KnowledgeEditorialField,
  KnowledgeEntry,
  KnowledgeEvent,
  KnowledgeFacet,
  KnowledgeList,
  KnowledgeListQuery,
  KnowledgeQuery,
  KnowledgeQueryResult,
  KnowledgeReading,
  KnowledgeSummary,
  KnowledgeSyncPackage,
  KnowledgeSyncPreview,
  KnowledgeStudyLink,
  KnowledgeStudyLinks,
} from '../../../packages/contracts/src/knowledge';
import { DomainError, profileDay } from '@imperador/domain';
import {
  knowledgeReadingExcerpt,
  knowledgeReadingPercentBasis,
  normalizeKnowledgeSearch,
  parseKnowledgeCommand,
  parseKnowledgeQuery,
  resolveKnowledgeReading,
} from '../../../packages/domain/src/knowledge';
import { parseReferenceInput } from '../../../packages/domain/src/preparation-resources';
import { executePreparationResource } from './preparation-resources';
import { iso, type Queryable } from './read-model';
import { executeLibraryFile, isLibraryFileCommand } from './library-files';
import { executeKnowledgeLinks, isKnowledgeLinkCommand, readAnnotations, readBacklinks, readConnections } from './knowledge-links';

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');
const civil = (value: unknown) =>
  value === null || value === undefined
    ? null
    : value instanceof Date
      ? value.toISOString().slice(0, 10)
      : String(value).slice(0, 10);
const fail = (
  code: 'NOT_FOUND' | 'VERSION_CONFLICT' | 'INVALID_STATE' | 'VALIDATION_ERROR',
  message: string,
): never => {
  throw new DomainError(code, message);
};
type Row = Record<string, unknown> & {
  id: string;
  scope: Scope;
  title: string;
  kind: Reference['kind'];
  locator: string;
  excerpt: string;
  provenance: string;
  atena_allowed: boolean;
  version: number;
  archived_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  body: string | null;
  course: string | null;
  module: string | null;
  tags: string[] | null;
  review_state: KnowledgeDetails['reviewState'] | null;
  reviewed_at: Date | string | null;
  document_state: KnowledgeDocumentInput['state'] | null;
  document_evidence: string | null;
  valid_until: Date | string | null;
  origin_key: string | null;
  origin_path: string | null;
  origin_hash: string | null;
  previous_origin_hash: string | null;
  origin_received_at: Date | string | null;
  field_hashes: Partial<Record<KnowledgeEditorialField, string>> | null;
};
const columns =
  'r.*,d.body,d.course,d.module,d.tags,d.review_state,d.reviewed_at,d.document_state,d.document_evidence,d.valid_until,d.origin_key,d.origin_path,d.origin_hash,d.previous_origin_hash,d.origin_received_at,d.field_hashes';
const joined =
  'knowledge_references r LEFT JOIN knowledge_details d ON d.owner_id=r.owner_id AND d.scope=r.scope AND d.reference_id=r.id';
const studyReferences = `(
  SELECT m.owner_id,m.scope,m.reference_id,'material' AS kind,m.id,m.subject_id,r.title,m.archived_at FROM study_materials m JOIN knowledge_references r ON r.owner_id=m.owner_id AND r.scope=m.scope AND r.id=m.reference_id WHERE m.deleted_at IS NULL
  UNION ALL SELECT owner_id,scope,reference_id,'curriculum',id,subject_id,data->>'title',archived_at FROM study_curricula WHERE deleted_at IS NULL AND reference_id IS NOT NULL
  UNION ALL SELECT owner_id,scope,reference_id,'session',id,subject_id,data->>'topic',archived_at FROM study_sessions WHERE deleted_at IS NULL AND reference_id IS NOT NULL
  UNION ALL SELECT owner_id,scope,reference_id,'evaluation',id,subject_id,data->>'title',archived_at FROM study_evaluations WHERE deleted_at IS NULL AND reference_id IS NOT NULL
  UNION ALL SELECT owner_id,scope,reference_id,'review',id,subject_id,data->>'title',archived_at FROM study_reviews WHERE deleted_at IS NULL AND reference_id IS NOT NULL
  UNION ALL SELECT a.owner_id,a.scope,l.reference_id,'activity',a.id,c.subject_id,a.data->>'title',coalesce(a.archived_at,c.archived_at) FROM study_activity_references l JOIN study_activities a ON a.owner_id=l.owner_id AND a.scope=l.scope AND a.id=l.activity_id JOIN study_curricula c ON c.owner_id=a.owner_id AND c.scope=a.scope AND c.id=a.curriculum_id WHERE a.deleted_at IS NULL AND c.deleted_at IS NULL
)`;
async function studyLinks(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
  requestedPage: number,
  pageSize: 25 | 50,
): Promise<KnowledgeStudyLinks> {
  await load(tx, owner, scope, id);
  const where = 's.owner_id=$1 AND s.scope=$2 AND s.reference_id=$3';
  const total = Number(
    (
      await tx.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM ${studyReferences} s WHERE ${where}`,
        [owner, scope, id],
      )
    ).rows[0].total,
  );
  const pages = Math.max(1, Math.ceil(total / pageSize)),
    page = Math.min(requestedPage, pages);
  const rows = (
    await tx.query<
      Record<string, unknown> & {
        kind: KnowledgeStudyLink['kind'];
        id: string;
        title: string | null;
        subject_id: string | null;
        archived_at: Date | string | null;
      }
    >(
      `SELECT kind,id,title,subject_id,archived_at FROM ${studyReferences} s WHERE ${where} ORDER BY kind,knowledge_sort(coalesce(title,'')),id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      [owner, scope, id],
    )
  ).rows;
  return {
    items: rows.map((row) => ({
      kind: row.kind,
      id: row.id,
      title: row.title ?? 'Registro de estudo',
      subjectId: row.subject_id,
      archivedAt: row.archived_at ? iso(row.archived_at) : null,
    })),
    total,
    page,
    pages,
    pageSize,
    revision: await revision(tx, owner, scope),
  };
}
async function load(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
  expectedVersion?: number,
): Promise<Row> {
  const row = (
    await tx.query<Row>(
      'SELECT ' +
        columns +
        ' FROM ' +
        joined +
        ' WHERE r.owner_id=$1 AND r.scope=$2 AND r.id=$3 AND r.deleted_at IS NULL',
      [owner, scope, id],
    )
  ).rows[0];
  if (!row) fail('NOT_FOUND', 'Fonte não encontrada neste âmbito.');
  if (expectedVersion !== undefined && row.version !== expectedVersion)
    fail('VERSION_CONFLICT', 'A fonte mudou. Reabra a versão atual antes de salvar.');
  return row;
}
function reference(row: Row): Reference {
  return {
    id: row.id,
    scope: row.scope,
    title: row.title,
    kind: row.kind,
    locator: row.locator,
    excerpt: row.excerpt,
    provenance: row.provenance,
    atenaAllowed: row.atena_allowed,
    version: row.version,
    archivedAt: row.archived_at ? iso(row.archived_at) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}
function document(row: Row): KnowledgeDocumentInput | null {
  return row.document_state
    ? {
        state: row.document_state,
        evidence: row.document_evidence ?? '',
        validUntil: civil(row.valid_until),
      }
    : null;
}
function details(row: Row): KnowledgeDetails {
  return {
    body: row.body ?? '',
    course: row.course ?? '',
    module: row.module ?? '',
    tags: row.tags ?? [],
    reviewState: row.review_state ?? 'current',
    reviewedAt: row.reviewed_at ? iso(row.reviewed_at) : null,
    document: document(row),
    origin: row.origin_key
      ? {
          key: row.origin_key,
          path: row.origin_path!,
          hash: row.origin_hash!,
          previousHash: row.previous_origin_hash,
          receivedAt: iso(row.origin_received_at!),
          fieldHashes: row.field_hashes ?? {},
        }
      : null,
  };
}
function content(row: Row) {
  return row.body || row.excerpt;
}
function active(row: Row) {
  if (row.archived_at) fail('INVALID_STATE', 'Restaure a fonte antes de editar.');
}
async function revision(tx: Queryable, owner: string, scope: Scope) {
  const row = (
    await tx.query<{ revision: number }>(
      'SELECT revision FROM workspace_revisions WHERE owner_id=$1 AND scope=$2',
      [owner, scope],
    )
  ).rows[0];
  if (!row) fail('NOT_FOUND', 'Âmbito não encontrado.');
  return row.revision;
}
async function reading(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
): Promise<KnowledgeReading> {
  const row = (
    await tx.query<{
      version: number;
      position: number;
      content_hash: string;
      updated_at: string | Date;
      excerpt: string;
      percent_basis: number | null;
    }>(
      'SELECT version,position,content_hash,updated_at,excerpt,percent_basis FROM knowledge_reading WHERE owner_id=$1 AND scope=$2 AND reference_id=$3',
      [owner, scope, id],
    )
  ).rows[0];
  return row
    ? {
        version: row.version,
        offset: row.position,
        contentHash: row.content_hash,
        updatedAt: iso(row.updated_at),
        excerpt: row.excerpt,
        percentBasis: row.percent_basis,
      }
    : { version: 0, offset: 0, contentHash: null, updatedAt: null, excerpt: '', percentBasis: null };
}
async function entry(
  tx: Queryable,
  owner: string,
  scope: Scope,
  id: string,
  currentRevision?: number,
): Promise<KnowledgeEntry> {
  const row = await load(tx, owner, scope, id),
    hash = digest(content(row));
  const currentReading = await reading(tx, owner, scope, id);
  const linkedStudies = await studyLinks(tx, owner, scope, id, 1, 25);
  const history = (
    await tx.query<
      Record<string, unknown> & {
        id: string;
        state: KnowledgeDocumentInput['state'];
        evidence: string;
        valid_until: unknown;
        source: OperationSource;
        recorded_at: string | Date;
      }
    >(
      'SELECT id,state,evidence,valid_until,source,recorded_at FROM knowledge_document_history WHERE owner_id=$1 AND scope=$2 AND reference_id=$3 ORDER BY recorded_at,id',
      [owner, scope, id],
    )
  ).rows;
  const links = (
    await tx.query<
      Record<string, unknown> & {
        id: string;
        target_type: ReferenceLink['targetType'];
        target_id: string;
      }
    >(
      `SELECT id,CASE WHEN project_id IS NOT NULL THEN 'project' WHEN task_id IS NOT NULL THEN 'task' WHEN milestone_id IS NOT NULL THEN 'milestone' WHEN subject_id IS NOT NULL THEN 'subject' ELSE 'program' END AS target_type,coalesce(project_id,task_id,milestone_id,subject_id,program_id) AS target_id FROM knowledge_reference_links WHERE owner_id=$1 AND scope=$2 AND reference_id=$3 ORDER BY id`,
      [owner, scope, id],
    )
  ).rows;
  return {
    reference: reference(row),
    details: details(row),
    contentHash: hash,
    reading: currentReading,
    readingCurrent: currentReading.contentHash === hash,
    readingResume: resolveKnowledgeReading(content(row), hash, currentReading),
    studyLinks: linkedStudies.items,
    studyLinkTotal: linkedStudies.total,
    documentHistory: history.map((item): KnowledgeDocumentHistory => ({
      id: item.id,
      state: item.state,
      evidence: item.evidence,
      validUntil: civil(item.valid_until),
      source: item.source,
      recordedAt: iso(item.recorded_at),
    })),
    links: links.map((item) => ({
      id: item.id,
      scope,
      referenceId: id,
      targetType: item.target_type,
      targetId: item.target_id,
    })),
    annotations: await readAnnotations(tx, owner, scope, id),
    connections: await readConnections(tx, owner, scope, id),
    backlinks: await readBacklinks(tx, owner, scope, id),
    revision: currentRevision ?? (await revision(tx, owner, scope)),
  };
}
async function list(
  tx: Queryable,
  owner: string,
  scope: Scope,
  query: KnowledgeListQuery,
  now: Date,
): Promise<KnowledgeList> {
  const args: unknown[] = [owner, scope],
    filters = ['r.owner_id=$1', 'r.scope=$2', 'r.deleted_at IS NULL'];
  const add = (value: unknown) => {
    args.push(value);
    return `$${args.length}`;
  };
  if (query.status === 'archived') filters.push('r.archived_at IS NOT NULL');
  else if (query.status !== 'all') filters.push('r.archived_at IS NULL');
  const today = profileDay(now);
  if (query.status === 'review')
    filters.push(`(d.review_state='needs-review' OR d.valid_until<${add(today)}::date)`);
  if (query.kind !== 'all')
    filters.push(`d.document_state IS ${query.kind === 'reference' ? '' : 'NOT '}NULL`);
  for (const token of normalizeKnowledgeSearch(query.q).split(' ').filter(Boolean))
    filters.push(
      `position(${add(token)} in knowledge_search(concat_ws(' ',r.title,r.excerpt,r.locator,r.provenance,d.body,d.course,d.module,array_to_string(d.tags,' '))))>0`,
    );
  for (const key of ['projectId', 'subjectId'] as const)
    if (query[key]) {
      const parameter = add(query[key]);
      const direct = `EXISTS(SELECT 1 FROM knowledge_reference_links l WHERE l.owner_id=r.owner_id AND l.scope=r.scope AND l.reference_id=r.id AND l.${key === 'projectId' ? 'project_id' : 'subject_id'}=${parameter}::uuid)`;
      filters.push(
        key === 'subjectId'
          ? `(${direct} OR EXISTS(SELECT 1 FROM ${studyReferences} s WHERE s.owner_id=r.owner_id AND s.scope=r.scope AND s.reference_id=r.id AND s.subject_id=${parameter}::uuid))`
          : direct,
      );
    }
  const base = [...filters],
    baseArgs = [...args];
  if (query.course) filters.push(`coalesce(d.course,'')=${add(query.course)}`);
  if (query.module) filters.push(`coalesce(d.module,'')=${add(query.module)}`);
  if (query.tag) filters.push(`${add(query.tag)}=ANY(d.tags)`);
  const where = filters.join(' AND ');
  const total = Number(
    (
      await tx.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM ${joined} WHERE ${where}`,
        args,
      )
    ).rows[0].total,
  );
  const pages = Math.max(1, Math.ceil(total / query.pageSize)),
    page = Math.min(query.page, pages);
  type SummaryRow = Record<string, unknown> & {
    id: string;
    scope: Scope;
    title: string;
    kind: Reference['kind'];
    locator: string;
    provenance: string;
    excerpt_preview: string;
    version: number;
    archived_at: Date | string | null;
    updated_at: Date | string;
    atena_allowed: boolean;
    course: string;
    module: string;
    tags: string[];
    review_state: KnowledgeDetails['reviewState'];
    document_state: KnowledgeDocumentInput['state'] | null;
    document_evidence: string | null;
    valid_until: unknown;
    link_count: string;
  };
  const rows = (
    await tx.query<SummaryRow>(
      `SELECT r.id,r.scope,r.title,r.kind,r.locator,r.provenance,left(r.excerpt,240) AS excerpt_preview,r.version,r.archived_at,r.updated_at,r.atena_allowed,coalesce(d.course,'') AS course,coalesce(d.module,'') AS module,coalesce(d.tags,'{}') AS tags,coalesce(d.review_state,'current') AS review_state,d.document_state,d.document_evidence,d.valid_until,((SELECT count(*) FROM knowledge_reference_links l WHERE l.owner_id=r.owner_id AND l.scope=r.scope AND l.reference_id=r.id)+(SELECT count(*) FROM ${studyReferences} s WHERE s.owner_id=r.owner_id AND s.scope=r.scope AND s.reference_id=r.id))::text AS link_count FROM ${joined} WHERE ${where} ORDER BY knowledge_sort(r.title),r.id LIMIT ${query.pageSize} OFFSET ${(page - 1) * query.pageSize}`,
      args,
    )
  ).rows;
  const facets = async (field: 'course' | 'module' | 'tags'): Promise<KnowledgeFacet[]> => {
    const tag = field === 'tags',
      expression = tag ? 'tag.value' : `d.${field}`;
    return (
      await tx.query<{ value: string; count: string }>(
        `SELECT ${expression} AS value,count(DISTINCT r.id)::text AS count FROM ${joined} ${tag ? 'CROSS JOIN LATERAL unnest(d.tags) tag(value)' : ''} WHERE ${base.join(' AND ')} AND ${expression}<>'' GROUP BY ${expression} ORDER BY knowledge_sort(${expression}),${expression}`,
        baseArgs,
      )
    ).rows.map((row) => ({ value: row.value, count: Number(row.count) }));
  };
  const items = rows.map((row): KnowledgeSummary => ({
    id: row.id,
    scope: row.scope,
    title: row.title,
    kind: row.kind,
    locator: row.locator,
    provenance: row.provenance,
    excerptPreview: row.excerpt_preview,
    version: row.version,
    archivedAt: row.archived_at ? iso(row.archived_at) : null,
    updatedAt: iso(row.updated_at),
    atenaAllowed: row.atena_allowed,
    course: row.course,
    module: row.module,
    tags: row.tags,
    reviewState: row.review_state,
    document: row.document_state
      ? {
          state: row.document_state,
          evidence: row.document_evidence ?? '',
          validUntil: civil(row.valid_until),
        }
      : null,
    expired: !!civil(row.valid_until) && civil(row.valid_until)! < today,
    linkCount: Number(row.link_count),
  }));
  return {
    items,
    total,
    page,
    pages,
    pageSize: query.pageSize,
    revision: await revision(tx, owner, scope),
    facets: {
      courses: await facets('course'),
      modules: await facets('module'),
      tags: await facets('tags'),
    },
  };
}
export async function previewKnowledgeSync(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: KnowledgeSyncPackage,
  currentRevision?: number,
): Promise<KnowledgeSyncPreview> {
  const baseRevision = currentRevision ?? (await revision(tx, owner, scope));
  const records: KnowledgeSyncPreview['records'] = [];
  let canApply = false;
  for (const source of input.sources) {
    const row = await load(tx, owner, scope, source.referenceId);
    active(row);
    if (
      row.origin_key &&
      (row.origin_key !== source.origin.key || row.origin_path !== source.origin.path)
    )
      fail('VERSION_CONFLICT', 'A identidade ou caminho de origem diverge do registro.');
    const duplicate = (
      await tx.query<{ reference_id: string }>(
        'SELECT reference_id FROM knowledge_details WHERE owner_id=$1 AND scope=$2 AND origin_key=$3 AND reference_id<>$4',
        [owner, scope, source.origin.key, row.id],
      )
    ).rows[0];
    if (duplicate) fail('VERSION_CONFLICT', 'Esta identidade de origem já pertence a outra fonte.');
    parseReferenceInput({
      title: source.fields.title,
      kind: row.kind,
      locator: source.fields.locator,
      excerpt: source.fields.excerpt,
      provenance: source.fields.provenance,
      atenaAllowed: row.atena_allowed,
    });
    const fields = (Object.keys(source.fields) as KnowledgeEditorialField[]).map((field) => {
      const before = field === 'body' ? (row.body ?? '') : row[field],
        incoming = source.fields[field]!;
      const previous = row.field_hashes?.[field],
        currentHash = digest(before),
        nextHash = digest(incoming);
      const state =
        before === incoming
          ? 'identical'
          : !previous
            ? 'unknown-base'
            : currentHash !== previous && nextHash !== previous
              ? 'both-changed'
              : currentHash !== previous
                ? 'local-changed'
                : 'source-changed';
      if (before !== incoming || previous !== nextHash) canApply = true;
      return {
        field,
        before,
        incoming,
        changed: before !== incoming,
        state,
      } as KnowledgeSyncPreview['records'][number]['fields'][number];
    });
    if (row.origin_hash !== source.origin.hash || !row.origin_key) canApply = true;
    records.push({
      referenceId: row.id,
      title: row.title,
      version: row.version,
      origin: source.origin,
      previousHash: row.origin_hash,
      originChanged: row.origin_hash !== source.origin.hash,
      fields,
    });
  }
  const packageHash = digest(JSON.stringify(input));
  const previewHash = digest(
    JSON.stringify({ owner, scope, revision: baseRevision, packageHash, records }),
  );
  return { revision: baseRevision, previewHash, packageHash, canApply, records };
}
export async function readKnowledge(
  tx: Queryable,
  owner: string,
  scope: Scope,
  input: KnowledgeQuery | unknown,
  now = new Date(),
): Promise<KnowledgeQueryResult> {
  const query = parseKnowledgeQuery(input);
  if (query.view === 'entry') return entry(tx, owner, scope, query.referenceId);
  if (query.view === 'study-links')
    return studyLinks(tx, owner, scope, query.referenceId, query.page, query.pageSize);
  if (query.view === 'sync-preview') return previewKnowledgeSync(tx, owner, scope, query.package);
  return list(tx, owner, scope, query, now);
}
export interface KnowledgeResult {
  entityId: string;
  projectId: null;
  eventType: KnowledgeEvent;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
}
async function ensureDetails(tx: Transaction, owner: string, scope: Scope, id: string) {
  await tx.query(
    'INSERT INTO knowledge_details(reference_id,owner_id,scope) VALUES($1,$2,$3) ON CONFLICT(reference_id) DO NOTHING',
    [id, owner, scope],
  );
}
async function saveDocument(
  tx: Transaction,
  owner: string,
  scope: Scope,
  id: string,
  value: KnowledgeDocumentInput,
  now: string,
  source: OperationSource,
) {
  await ensureDetails(tx, owner, scope, id);
  await tx.query(
    'UPDATE knowledge_details SET document_state=$4,document_evidence=$5,valid_until=$6 WHERE owner_id=$1 AND scope=$2 AND reference_id=$3',
    [owner, scope, id, value.state, value.evidence, value.validUntil],
  );
  await tx.query(
    'INSERT INTO knowledge_document_history(id,owner_id,scope,reference_id,state,evidence,valid_until,source,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [randomUUID(), owner, scope, id, value.state, value.evidence, value.validUntil, source, now],
  );
}
export async function executeKnowledge(
  tx: Transaction,
  owner: string,
  input: KnowledgeCommand,
  now: string,
  currentRevision: number,
  source: OperationSource = 'user',
): Promise<KnowledgeResult> {
  const command = parseKnowledgeCommand(input)!;
  const scope = command.scope;
  // G3: arquivos privados têm executor próprio (mesma transação, recibo e auditoria).
  if (isLibraryFileCommand(command)) return executeLibraryFile(tx, owner, command, now, source);
  if (isKnowledgeLinkCommand(command)) return executeKnowledgeLinks(tx, owner, command, now);
  if (command.type === 'knowledge.sync.apply') {
    await assertReviewRevision(tx, owner, scope, command.reviewRevision, currentRevision - 1);
    const preview = await previewKnowledgeSync(
      tx,
      owner,
      scope,
      command.package,
      command.reviewRevision,
    );
    if (preview.previewHash !== command.previewHash)
      fail('VERSION_CONFLICT', 'O pacote ou os registros mudaram desde a prévia.');
    if (!preview.canApply) fail('INVALID_STATE', 'Já atualizado. Nenhuma alteração para aplicar.');
    const expected = new Set(
      preview.records.flatMap((row) =>
        row.fields
          .filter((field) => field.changed)
          .map((field) => `${row.referenceId}:${field.field}`),
      ),
    );
    const decisions = new Map(
      command.decisions.map((decision) => [
        `${decision.referenceId}:${decision.field}`,
        decision.choice,
      ]),
    );
    if (decisions.size !== expected.size || [...decisions.keys()].some((key) => !expected.has(key)))
      fail(
        'VALIDATION_ERROR',
        'Escolha manter ou aceitar cada campo alterado, sem escolhas adicionais.',
      );
    const before: KnowledgeEntry[] = [],
      after: KnowledgeEntry[] = [];
    let changes = 0;
    for (const result of preview.records) {
      const row = await load(tx, owner, scope, result.referenceId, result.version);
      before.push(await entry(tx, owner, scope, row.id, currentRevision - 1));
      const next = {
        title: row.title,
        excerpt: row.excerpt,
        locator: row.locator,
        provenance: row.provenance,
        body: row.body ?? '',
      };
      const fieldHashes = { ...(row.field_hashes ?? {}) };
      for (const field of result.fields) {
        if (field.changed && decisions.get(`${row.id}:${field.field}`) === 'source')
          next[field.field] = field.incoming;
        fieldHashes[field.field] = digest(field.incoming);
      }
      const normalized = parseReferenceInput({
        title: next.title,
        kind: row.kind,
        locator: next.locator,
        excerpt: next.excerpt,
        provenance: next.provenance,
        atenaAllowed: row.atena_allowed,
      });
      const changed =
        result.originChanged ||
        !row.origin_key ||
        result.fields.some(
          (field) =>
            fieldHashes[field.field] !== row.field_hashes?.[field.field] ||
            (field.changed && decisions.get(`${row.id}:${field.field}`) === 'source'),
        );
      if (changed) {
        changes += 1;
        await ensureDetails(tx, owner, scope, row.id);
        await tx.query(
          'UPDATE knowledge_references SET title=$4,excerpt=$5,locator=$6,provenance=$7,version=version+1,updated_at=$8 WHERE owner_id=$1 AND scope=$2 AND id=$3',
          [
            owner,
            scope,
            row.id,
            normalized.title,
            normalized.excerpt,
            normalized.locator,
            normalized.provenance,
            now,
          ],
        );
        await tx.query(
          'UPDATE knowledge_details SET body=$4,origin_key=$5,origin_path=$6,origin_hash=$7,previous_origin_hash=$8,origin_received_at=$9,field_hashes=$10::jsonb WHERE owner_id=$1 AND scope=$2 AND reference_id=$3',
          [
            owner,
            scope,
            row.id,
            next.body,
            result.origin.key,
            result.origin.path,
            result.origin.hash,
            result.originChanged ? row.origin_hash : row.previous_origin_hash,
            now,
            JSON.stringify(fieldHashes),
          ],
        );
      }
      after.push(await entry(tx, owner, scope, row.id, currentRevision));
    }
    if (!changes)
      fail('INVALID_STATE', 'Já atualizado. As escolhas mantêm o conteúdo e a origem existentes.');
    return {
      entityId: preview.records[0].referenceId,
      projectId: null,
      eventType: 'knowledge.synced',
      before: { entries: before },
      after: { entries: after, decisions: command.decisions, packageHash: preview.packageHash },
    };
  }
  let id: string,
    before: Record<string, unknown> | null = null,
    eventType: KnowledgeEvent;
  if (command.type === 'knowledge.create') {
    const result = await executePreparationResource(
      tx,
      owner,
      { type: 'reference.create', scope, ...command.reference },
      now,
      currentRevision,
      source,
    );
    id = result.entityId;
    eventType = 'knowledge.created';
  } else {
    id = command.referenceId;
    const row = await load(
      tx,
      owner,
      scope,
      id,
      'expectedVersion' in command ? command.expectedVersion : undefined,
    );
    before = { ...(await entry(tx, owner, scope, id, currentRevision - 1)) };
    if (command.type === 'knowledge.reading') {
      const point = await reading(tx, owner, scope, id),
        hash = digest(content(row));
      if (point.version !== command.expectedReadingVersion || hash !== command.contentHash)
        fail(
          'VERSION_CONFLICT',
          'A posição ou o conteúdo mudou. Reabra a leitura antes de salvar o ponto.',
        );
      if (command.offset > Array.from(content(row)).length)
        fail('VALIDATION_ERROR', 'O ponto de leitura ultrapassa o conteúdo.');
      await tx.query(
        'INSERT INTO knowledge_reading(owner_id,scope,reference_id,version,position,content_hash,updated_at,excerpt,percent_basis) VALUES($1,$2,$3,1,$4,$5,$6,$7,$8) ON CONFLICT(owner_id,scope,reference_id) DO UPDATE SET version=knowledge_reading.version+1,position=EXCLUDED.position,content_hash=EXCLUDED.content_hash,updated_at=EXCLUDED.updated_at,excerpt=EXCLUDED.excerpt,percent_basis=EXCLUDED.percent_basis',
        [
          owner,
          scope,
          id,
          command.offset,
          hash,
          now,
          knowledgeReadingExcerpt(content(row), command.offset),
          knowledgeReadingPercentBasis(content(row), command.offset),
        ],
      );
      return {
        entityId: id,
        projectId: null,
        eventType: 'knowledge.reading.saved',
        before,
        after: { ...(await entry(tx, owner, scope, id, currentRevision)) },
      };
    }
    active(row);
    if (command.type === 'knowledge.configure') {
      await executePreparationResource(
        tx,
        owner,
        {
          type: 'reference.update',
          scope,
          referenceId: id,
          expectedVersion: command.expectedVersion,
          ...command.reference,
        },
        now,
        currentRevision,
        source,
      );
      eventType = 'knowledge.configured';
    } else {
      await ensureDetails(tx, owner, scope, id);
      await tx.query(
        'UPDATE knowledge_references SET version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND id=$3',
        [owner, scope, id, now],
      );
      if (command.type === 'knowledge.document') {
        await saveDocument(tx, owner, scope, id, command.document, now, source);
        eventType = 'knowledge.documented';
      } else {
        await tx.query(
          "UPDATE knowledge_details SET review_state='current',reviewed_at=$4 WHERE owner_id=$1 AND scope=$2 AND reference_id=$3",
          [owner, scope, id, now],
        );
        eventType = 'knowledge.reviewed';
      }
    }
  }
  if (command.type === 'knowledge.create' || command.type === 'knowledge.configure') {
    const value = command.details;
    await ensureDetails(tx, owner, scope, id);
    await tx.query(
      'UPDATE knowledge_details SET body=$4,course=$5,module=$6,tags=$7,review_state=$8 WHERE owner_id=$1 AND scope=$2 AND reference_id=$3',
      [owner, scope, id, value.body, value.course, value.module, value.tags, value.reviewState],
    );
    if (command.type === 'knowledge.create' && command.document)
      await saveDocument(
        tx,
        owner,
        scope,
        id,
        { state: 'prepared', evidence: '', validUntil: null },
        now,
        source,
      );
  }
  return {
    entityId: id,
    projectId: null,
    eventType,
    before,
    after: { ...(await entry(tx, owner, scope, id, currentRevision)) },
  };
}
