// BIB-02/04/08: anotações persistidas, conexões estáveis (com backlinks) e compartilhamento explícito entre âmbitos.
// Roda dentro da transação do executor (recibo, evento e auditoria comuns).
import { randomUUID } from 'node:crypto';
import type { Transaction } from '@electric-sql/pglite';
import type { Scope } from '@imperador/contracts';
import { DomainError } from '@imperador/domain';
import type {
  KnowledgeAnnotation,
  KnowledgeBacklink,
  KnowledgeCommand,
  KnowledgeConnection,
  KnowledgeConnectionKind,
} from '../../../packages/contracts/src/knowledge';
import { iso, type Queryable } from './read-model';

const LINK_TYPES = [
  'knowledge.annotation.save',
  'knowledge.annotation.delete',
  'knowledge.connect',
  'knowledge.disconnect',
  'knowledge.share',
] as const;
export type LinkCommand = Extract<KnowledgeCommand, { type: (typeof LINK_TYPES)[number] }>;
export const isKnowledgeLinkCommand = (command: KnowledgeCommand): command is LinkCommand =>
  (LINK_TYPES as readonly string[]).includes(command.type);

const TARGET_TABLES: Record<KnowledgeConnectionKind, string> = {
  reference: 'knowledge_references',
  project: 'projects',
  task: 'tasks',
  subject: 'study_subjects',
  study_session: 'study_sessions',
  study_material: 'study_materials',
  study_curriculum: 'study_curricula',
  study_activity: 'study_activities',
  study_review: 'study_reviews',
};
const titleSql = "coalesce(to_jsonb(t)->>'title', to_jsonb(t)->>'name', to_jsonb(t)->'data'->>'title')";
const fail = (code: 'NOT_FOUND' | 'VERSION_CONFLICT' | 'INVALID_STATE' | 'VALIDATION_ERROR', message: string): never => {
  throw new DomainError(code, message);
};

async function activeReference(tx: Queryable, owner: string, scope: Scope, id: string) {
  const row = (
    await tx.query<Record<string, unknown>>(
      'SELECT * FROM knowledge_references WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    )
  ).rows[0];
  if (!row) return fail('NOT_FOUND', 'Fonte não encontrada neste âmbito.');
  if (row.archived_at) return fail('INVALID_STATE', 'A fonte está arquivada. Restaure-a antes de alterar.');
  return row;
}
const annotation = (row: Record<string, unknown>): KnowledgeAnnotation => ({
  id: row.id as string,
  referenceId: row.reference_id as string,
  fileId: (row.file_id as string | null) ?? null,
  kind: row.kind as 'highlight' | 'note',
  page: (row.page as number | null) ?? null,
  start: (row.start_offset as number | null) ?? null,
  end: (row.end_offset as number | null) ?? null,
  quote: row.quote as string,
  note: row.note as string,
  version: row.version as number,
  createdAt: iso(row.created_at as string),
  updatedAt: iso(row.updated_at as string),
});

export async function readAnnotations(tx: Queryable, owner: string, scope: Scope, referenceId: string) {
  return (
    await tx.query<Record<string, unknown>>(
      'SELECT * FROM knowledge_annotations WHERE owner_id=$1 AND scope=$2 AND reference_id=$3 AND deleted_at IS NULL ORDER BY created_at,id',
      [owner, scope, referenceId],
    )
  ).rows.map(annotation);
}
export async function readConnections(tx: Queryable, owner: string, scope: Scope, referenceId: string) {
  const rows = (
    await tx.query<Record<string, unknown>>(
      'SELECT * FROM knowledge_connections WHERE owner_id=$1 AND scope=$2 AND reference_id=$3 AND deleted_at IS NULL ORDER BY created_at,id',
      [owner, scope, referenceId],
    )
  ).rows;
  const out: KnowledgeConnection[] = [];
  for (const row of rows) {
    const kind = row.target_kind as KnowledgeConnectionKind;
    const title = (
      await tx.query<{ title: string | null }>(
        `SELECT ${titleSql} AS title FROM ${TARGET_TABLES[kind]} t WHERE owner_id=$1 AND scope=$2 AND id=$3 AND (to_jsonb(t)->>'deleted_at') IS NULL`,
        [owner, scope, row.target_id],
      )
    ).rows[0];
    out.push({
      id: row.id as string,
      referenceId,
      targetKind: kind,
      targetId: row.target_id as string,
      targetTitle: title ? (title.title ?? 'Sem título') : null,
      anchorId: (row.anchor_id as string | null) ?? null,
      label: row.label as string,
      version: row.version as number,
    });
  }
  return out;
}
/** Backlinks derivados: conexões de outras fontes ativas que apontam para esta. */
export async function readBacklinks(tx: Queryable, owner: string, scope: Scope, referenceId: string): Promise<KnowledgeBacklink[]> {
  return (
    await tx.query<KnowledgeBacklink>(
      `SELECT c.id AS "connectionId", c.reference_id AS "fromReferenceId", r.title AS "fromTitle", c.anchor_id AS "anchorId", c.label
       FROM knowledge_connections c JOIN knowledge_references r ON r.owner_id=c.owner_id AND r.scope=c.scope AND r.id=c.reference_id
       WHERE c.owner_id=$1 AND c.scope=$2 AND c.target_kind='reference' AND c.target_id=$3 AND c.deleted_at IS NULL AND r.deleted_at IS NULL AND r.archived_at IS NULL
       ORDER BY r.title,c.id`,
      [owner, scope, referenceId],
    )
  ).rows;
}

export interface LinkResult {
  entityId: string;
  projectId: null;
  eventType: 'knowledge.annotation.saved' | 'knowledge.annotation.deleted' | 'knowledge.connected' | 'knowledge.disconnected' | 'knowledge.shared';
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
}

export async function executeKnowledgeLinks(tx: Transaction, owner: string, command: LinkCommand, now: string): Promise<LinkResult> {
  const { scope } = command;
  const reference = await activeReference(tx, owner, scope, command.referenceId);
  if (command.type === 'knowledge.annotation.save') {
    if (command.fileId) {
      const file = (
        await tx.query('SELECT 1 FROM library_files WHERE owner_id=$1 AND scope=$2 AND id=$3 AND reference_id=$4 AND trashed_at IS NULL AND purged_at IS NULL', [owner, scope, command.fileId, command.referenceId])
      ).rows[0];
      if (!file) fail('NOT_FOUND', 'Arquivo não encontrado nesta fonte.');
    }
    if (!command.annotationId) {
      const id = randomUUID();
      const after = (
        await tx.query<Record<string, unknown>>(
          'INSERT INTO knowledge_annotations(id,owner_id,scope,reference_id,file_id,kind,page,start_offset,end_offset,quote,note,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12) RETURNING *',
          [id, owner, scope, command.referenceId, command.fileId, command.kind, command.page, command.start, command.end, command.quote, command.note, now],
        )
      ).rows[0];
      return { entityId: id, projectId: null, eventType: 'knowledge.annotation.saved', before: null, after: { ...annotation(after) } };
    }
    const before = (
      await tx.query<Record<string, unknown>>('SELECT * FROM knowledge_annotations WHERE owner_id=$1 AND scope=$2 AND id=$3 AND reference_id=$4 AND deleted_at IS NULL FOR UPDATE', [owner, scope, command.annotationId, command.referenceId])
    ).rows[0];
    if (!before) return fail('NOT_FOUND', 'Anotação não encontrada.');
    if (before.version !== command.expectedVersion) return fail('VERSION_CONFLICT', 'A anotação mudou. Reabra antes de salvar.');
    const after = (
      await tx.query<Record<string, unknown>>(
        'UPDATE knowledge_annotations SET kind=$2,page=$3,start_offset=$4,end_offset=$5,quote=$6,note=$7,file_id=$8,version=version+1,updated_at=$9 WHERE id=$1 RETURNING *',
        [command.annotationId, command.kind, command.page, command.start, command.end, command.quote, command.note, command.fileId, now],
      )
    ).rows[0];
    return { entityId: command.annotationId, projectId: null, eventType: 'knowledge.annotation.saved', before: { ...annotation(before) }, after: { ...annotation(after) } };
  }
  if (command.type === 'knowledge.annotation.delete') {
    const before = (
      await tx.query<Record<string, unknown>>('SELECT * FROM knowledge_annotations WHERE owner_id=$1 AND scope=$2 AND id=$3 AND reference_id=$4 AND deleted_at IS NULL FOR UPDATE', [owner, scope, command.annotationId, command.referenceId])
    ).rows[0];
    if (!before) return fail('NOT_FOUND', 'Anotação não encontrada.');
    if (before.version !== command.expectedVersion) return fail('VERSION_CONFLICT', 'A anotação mudou. Reabra antes de remover.');
    // Conexões ancoradas nesta anotação perdem a âncora (a conexão em si permanece).
    await tx.query('UPDATE knowledge_connections SET anchor_id=NULL,version=version+1,updated_at=$4 WHERE owner_id=$1 AND scope=$2 AND anchor_id=$3 AND deleted_at IS NULL', [owner, scope, command.annotationId, now]);
    const after = (
      await tx.query<Record<string, unknown>>('UPDATE knowledge_annotations SET deleted_at=$2,updated_at=$2,version=version+1 WHERE id=$1 RETURNING *', [command.annotationId, now])
    ).rows[0];
    return { entityId: command.annotationId, projectId: null, eventType: 'knowledge.annotation.deleted', before: { ...annotation(before) }, after: { ...annotation(after) } };
  }
  if (command.type === 'knowledge.connect') {
    const table = TARGET_TABLES[command.targetKind];
    const target = (
      await tx.query(`SELECT 1 FROM ${table} t WHERE owner_id=$1 AND scope=$2 AND id=$3 AND (to_jsonb(t)->>'deleted_at') IS NULL`, [owner, scope, command.targetId])
    ).rows[0];
    if (!target) fail('NOT_FOUND', 'O destino não existe neste âmbito. Âmbitos nunca se misturam.');
    if (command.targetKind === 'reference' && command.targetId === command.referenceId) fail('VALIDATION_ERROR', 'Uma fonte não se conecta a si mesma.');
    if (command.anchorId) {
      const anchor = (
        await tx.query('SELECT 1 FROM knowledge_annotations WHERE owner_id=$1 AND scope=$2 AND id=$3 AND reference_id=$4 AND deleted_at IS NULL', [owner, scope, command.anchorId, command.referenceId])
      ).rows[0];
      if (!anchor) fail('NOT_FOUND', 'A anotação-âncora não pertence a esta fonte.');
    }
    const duplicate = (
      await tx.query(
        "SELECT 1 FROM knowledge_connections WHERE owner_id=$1 AND scope=$2 AND reference_id=$3 AND target_kind=$4 AND target_id=$5 AND coalesce(anchor_id,'00000000-0000-0000-0000-000000000000'::uuid)=coalesce($6::uuid,'00000000-0000-0000-0000-000000000000'::uuid) AND deleted_at IS NULL",
        [owner, scope, command.referenceId, command.targetKind, command.targetId, command.anchorId],
      )
    ).rows[0];
    if (duplicate) fail('INVALID_STATE', 'Esta conexão já existe.');
    const id = randomUUID();
    await tx.query(
      'INSERT INTO knowledge_connections(id,owner_id,scope,reference_id,target_kind,target_id,anchor_id,label,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)',
      [id, owner, scope, command.referenceId, command.targetKind, command.targetId, command.anchorId, command.label, now],
    );
    return { entityId: id, projectId: null, eventType: 'knowledge.connected', before: null, after: { id, referenceId: command.referenceId, targetKind: command.targetKind, targetId: command.targetId, anchorId: command.anchorId, label: command.label } };
  }
  if (command.type === 'knowledge.disconnect') {
    const before = (
      await tx.query<Record<string, unknown>>('SELECT * FROM knowledge_connections WHERE owner_id=$1 AND scope=$2 AND id=$3 AND reference_id=$4 AND deleted_at IS NULL FOR UPDATE', [owner, scope, command.connectionId, command.referenceId])
    ).rows[0];
    if (!before) return fail('NOT_FOUND', 'Conexão não encontrada.');
    if (before.version !== command.expectedVersion) return fail('VERSION_CONFLICT', 'A conexão mudou. Reabra antes de remover.');
    await tx.query('UPDATE knowledge_connections SET deleted_at=$2,updated_at=$2,version=version+1 WHERE id=$1', [command.connectionId, now]);
    return { entityId: command.connectionId, projectId: null, eventType: 'knowledge.disconnected', before: { id: before.id, targetKind: before.target_kind, targetId: before.target_id }, after: { id: command.connectionId, deleted: true } };
  }
  // knowledge.share — cópia independente no outro âmbito, somente por decisão explícita.
  const dest = command.destinationScope;
  const existing = (
    await tx.query('SELECT 1 FROM knowledge_shares WHERE owner_id=$1 AND source_scope=$2 AND source_reference_id=$3 AND target_scope=$4', [owner, scope, command.referenceId, dest])
  ).rows[0];
  if (existing) fail('INVALID_STATE', 'Esta fonte já foi compartilhada com o outro âmbito.');
  const copyId = randomUUID();
  const label = scope === 'profissional' ? 'Profissional' : 'Pessoal';
  await tx.query(
    'INSERT INTO knowledge_references(id,owner_id,scope,title,kind,locator,excerpt,provenance,atena_allowed,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,false,$9,$9)',
    [copyId, owner, dest, reference.title, reference.kind, reference.locator, reference.excerpt, `${String(reference.provenance).slice(0, 1900)} [Compartilhado do âmbito ${label}]`.trim(), now],
  );
  const body = command.includeBody
    ? ((await tx.query<{ body: string }>('SELECT body FROM knowledge_details WHERE owner_id=$1 AND scope=$2 AND reference_id=$3', [owner, scope, command.referenceId])).rows[0]?.body ?? '')
    : '';
  await tx.query('INSERT INTO knowledge_details(reference_id,owner_id,scope,body) VALUES($1,$2,$3,$4)', [copyId, owner, dest, body]);
  await tx.query(
    'INSERT INTO knowledge_shares(id,owner_id,source_scope,source_reference_id,target_scope,target_reference_id,include_body,shared_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    [randomUUID(), owner, scope, command.referenceId, dest, copyId, command.includeBody, now],
  );
  return { entityId: copyId, projectId: null, eventType: 'knowledge.shared', before: null, after: { sourceReferenceId: command.referenceId, targetReferenceId: copyId, destinationScope: dest, includeBody: command.includeBody } };
}
