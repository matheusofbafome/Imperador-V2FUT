import type { OperationSource, Scope } from './index';
import type { Reference, ReferenceInput, ReferenceLink } from './preparation-resources';

export type KnowledgeReviewState = 'current' | 'needs-review';
export type KnowledgeDocumentState = 'prepared' | 'sent' | 'received' | 'accepted' | 'rejected';
export interface KnowledgeDetailsInput {
  body: string;
  course: string;
  module: string;
  tags: string[];
  reviewState: KnowledgeReviewState;
}
export interface KnowledgeDocumentInput {
  state: KnowledgeDocumentState;
  evidence: string;
  validUntil: string | null;
}
export interface KnowledgeDocumentHistory extends KnowledgeDocumentInput {
  id: string;
  recordedAt: string;
  source: OperationSource;
}
export type KnowledgeEditorialField = 'title' | 'excerpt' | 'locator' | 'provenance' | 'body';
export interface KnowledgeOriginInput {
  key: string;
  path: string;
  hash: string;
}
export interface KnowledgeOrigin extends KnowledgeOriginInput {
  previousHash: string | null;
  receivedAt: string;
  fieldHashes: Partial<Record<KnowledgeEditorialField, string>>;
}
export interface KnowledgeReading {
  version: number;
  offset: number;
  contentHash: string | null;
  updatedAt: string | null;
  /** F2: trecho local a partir do ponto (até 120 caracteres) e percentual em base 10000. */
  excerpt: string;
  percentBasis: number | null;
}
/** F2: onde retomar no texto atual; exact = mesmo texto; excerpt/percent = texto mudou. */
export interface KnowledgeReadingResume {
  offset: number;
  method: 'exact' | 'excerpt' | 'percent' | 'none';
}
export interface KnowledgeDetails extends KnowledgeDetailsInput {
  reviewedAt: string | null;
  document: KnowledgeDocumentInput | null;
  origin: KnowledgeOrigin | null;
}
export interface KnowledgeEntry {
  reference: Reference;
  details: KnowledgeDetails;
  contentHash: string;
  reading: KnowledgeReading;
  readingCurrent: boolean;
  readingResume: KnowledgeReadingResume;
  documentHistory: KnowledgeDocumentHistory[];
  links: ReferenceLink[];
  studyLinks: KnowledgeStudyLink[];
  studyLinkTotal: number;
  annotations?: KnowledgeAnnotation[];
  connections?: KnowledgeConnection[];
  backlinks?: KnowledgeBacklink[];
  revision: number;
}
/** BIB-02: destaque ou nota ancorada (offset no texto ou página do arquivo). */
export interface KnowledgeAnnotation {
  id: string;
  referenceId: string;
  fileId: string | null;
  kind: 'highlight' | 'note';
  page: number | null;
  start: number | null;
  end: number | null;
  quote: string;
  note: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export type KnowledgeConnectionKind =
  | 'reference'
  | 'project'
  | 'task'
  | 'subject'
  | 'study_session'
  | 'study_material'
  | 'study_curriculum'
  | 'study_activity'
  | 'study_review';
/** BIB-04: conexão estável por ID. Título e rótulo exibidos são lidos no momento, nunca gravados como chave. */
export interface KnowledgeConnection {
  id: string;
  referenceId: string;
  targetKind: KnowledgeConnectionKind;
  targetId: string;
  /** Título atual do alvo (null se o alvo não existe mais). */
  targetTitle: string | null;
  anchorId: string | null;
  label: string;
  version: number;
}
/** Conexão de outra fonte que aponta para esta (backlink derivado). */
export interface KnowledgeBacklink {
  connectionId: string;
  fromReferenceId: string;
  fromTitle: string;
  anchorId: string | null;
  label: string;
}
export interface KnowledgeStudyLink {
  kind: 'material' | 'curriculum' | 'session' | 'evaluation' | 'review' | 'activity';
  id: string;
  title: string;
  /** L1: sessão de estudo livre (tema livre) não possui matéria. */
  subjectId: string | null;
  archivedAt: string | null;
}
export interface KnowledgeStudyLinks {
  items: KnowledgeStudyLink[];
  total: number;
  page: number;
  pages: number;
  pageSize: 25 | 50;
  revision: number;
}
export interface KnowledgeSummary {
  id: string;
  scope: Scope;
  title: string;
  kind: Reference['kind'];
  locator: string;
  provenance: string;
  excerptPreview: string;
  version: number;
  archivedAt: string | null;
  updatedAt: string;
  atenaAllowed: boolean;
  course: string;
  module: string;
  tags: string[];
  reviewState: KnowledgeReviewState;
  document: KnowledgeDocumentInput | null;
  expired: boolean;
  linkCount: number;
}
export interface KnowledgeListQuery {
  view: 'list';
  q: string;
  status: 'active' | 'archived' | 'review' | 'all';
  kind: 'all' | 'reference' | 'document';
  course: string;
  module: string;
  tag: string;
  projectId: string | null;
  subjectId: string | null;
  page: number;
  pageSize: 25 | 50;
}
export interface KnowledgeFacet {
  value: string;
  count: number;
}
export interface KnowledgeList {
  items: KnowledgeSummary[];
  total: number;
  page: number;
  pages: number;
  pageSize: 25 | 50;
  revision: number;
  facets: { courses: KnowledgeFacet[]; modules: KnowledgeFacet[]; tags: KnowledgeFacet[] };
}
export interface KnowledgeSyncSource {
  referenceId: string;
  origin: KnowledgeOriginInput;
  fields: Pick<ReferenceInput, 'title' | 'excerpt' | 'locator' | 'provenance'> & { body?: string };
}
export interface KnowledgeSyncPackage {
  version: 1;
  sources: KnowledgeSyncSource[];
}
export interface KnowledgeSyncField {
  field: KnowledgeEditorialField;
  before: string;
  incoming: string;
  changed: boolean;
  state: 'identical' | 'unknown-base' | 'local-changed' | 'source-changed' | 'both-changed';
}
export interface KnowledgeSyncPreview {
  revision: number;
  previewHash: string;
  packageHash: string;
  canApply: boolean;
  records: Array<{
    referenceId: string;
    title: string;
    version: number;
    origin: KnowledgeOriginInput;
    previousHash: string | null;
    originChanged: boolean;
    fields: KnowledgeSyncField[];
  }>;
}
export interface KnowledgeSyncDecision {
  referenceId: string;
  field: KnowledgeEditorialField;
  choice: 'keep' | 'source';
}
export type KnowledgeQuery =
  | KnowledgeListQuery
  | { view: 'entry'; referenceId: string }
  | { view: 'study-links'; referenceId: string; page: number; pageSize: 25 | 50 }
  | { view: 'sync-preview'; package: KnowledgeSyncPackage };
export type KnowledgeQueryResult =
  KnowledgeList | KnowledgeEntry | KnowledgeSyncPreview | KnowledgeStudyLinks;
export type KnowledgeCommand =
  | {
      type: 'knowledge.create';
      scope: Scope;
      reference: ReferenceInput;
      details: KnowledgeDetailsInput;
      document: boolean;
    }
  | {
      type: 'knowledge.configure';
      scope: Scope;
      referenceId: string;
      expectedVersion: number;
      reference: ReferenceInput;
      details: KnowledgeDetailsInput;
    }
  | {
      type: 'knowledge.document';
      scope: Scope;
      referenceId: string;
      expectedVersion: number;
      document: KnowledgeDocumentInput;
    }
  | { type: 'knowledge.review'; scope: Scope; referenceId: string; expectedVersion: number }
  | {
      type: 'knowledge.reading';
      scope: Scope;
      referenceId: string;
      expectedReadingVersion: number;
      contentHash: string;
      offset: number;
    }
  | {
      type: 'knowledge.sync.apply';
      scope: Scope;
      package: KnowledgeSyncPackage;
      previewHash: string;
      reviewRevision: number;
      decisions: KnowledgeSyncDecision[];
    }
  | {
      type: 'knowledge.annotation.save';
      scope: Scope;
      referenceId: string;
      /** null cria; com ID, atualiza (exige expectedVersion). */
      annotationId: string | null;
      expectedVersion: number;
      fileId: string | null;
      kind: 'highlight' | 'note';
      page: number | null;
      start: number | null;
      end: number | null;
      quote: string;
      note: string;
    }
  | { type: 'knowledge.annotation.delete'; scope: Scope; referenceId: string; annotationId: string; expectedVersion: number }
  | {
      type: 'knowledge.connect';
      scope: Scope;
      referenceId: string;
      targetKind: KnowledgeConnectionKind;
      targetId: string;
      anchorId: string | null;
      label: string;
    }
  | { type: 'knowledge.disconnect'; scope: Scope; referenceId: string; connectionId: string; expectedVersion: number }
  | {
      type: 'knowledge.share';
      scope: Scope;
      referenceId: string;
      destinationScope: Scope;
      includeBody: boolean;
      /** Confirmação humana explícita de que o conteúdo pode ir ao outro âmbito. */
      confirm: true;
    }
  | LibraryFileCommand;
export type KnowledgeEvent =
  | 'knowledge.annotation.saved'
  | 'knowledge.annotation.deleted'
  | 'knowledge.connected'
  | 'knowledge.disconnected'
  | 'knowledge.shared'
  | 'knowledge.created'
  | 'knowledge.configured'
  | 'knowledge.documented'
  | 'knowledge.reviewed'
  | 'knowledge.reading.saved'
  | 'knowledge.synced'
  | 'knowledge.file.attached'
  | 'knowledge.file.trashed'
  | 'knowledge.file.restored'
  | 'knowledge.file.reading.saved';

// G3 — arquivos privados vinculados a uma fonte da Biblioteca. Os bytes ficam no ObjectStorage
// (disco local ou Supabase Storage); o contrato só expõe metadados, texto extraído e ponto de leitura.
export type LibraryFileMediaType =
  | 'application/pdf'
  | 'text/plain'
  | 'text/markdown'
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif';
/** text = texto extraído; empty = sem camada de texto (OCR não disponível); truncated = acima do teto. */
export type LibraryFileExtraction = 'text' | 'empty' | 'failed' | 'not_applicable' | 'truncated';
export interface LibraryFileReading {
  version: number;
  page: number | null;
  excerpt: string;
  updatedAt: string | null;
}
export interface LibraryFile {
  id: string;
  scope: Scope;
  referenceId: string;
  name: string;
  mediaType: LibraryFileMediaType;
  sizeBytes: number;
  sha256: string;
  pageCount: number | null;
  extraction: LibraryFileExtraction;
  version: number;
  source: OperationSource;
  createdAt: string;
  trashedAt: string | null;
  purgeAfter: string | null;
  reading: LibraryFileReading;
}
export interface LibraryFileLimits {
  maxFileBytes: number;
  quotaBytes: number;
  usedBytes: number;
  retentionDays: number;
  mediaTypes: LibraryFileMediaType[];
}
export interface LibraryFileList {
  referenceId: string;
  items: LibraryFile[];
  limits: LibraryFileLimits;
  /** false quando o servidor não tem armazenamento de arquivos configurado. */
  storageAvailable: boolean;
}
export interface LibraryFileSearchHit {
  page: number;
  /** Trecho de texto puro ao redor da ocorrência (nunca HTML). */
  snippet: string;
  /** Posição da ocorrência no texto da página, em pontos de código. */
  offset: number;
}
export interface LibraryFileSearch {
  fileId: string;
  q: string;
  hits: LibraryFileSearchHit[];
  total: number;
  extraction: LibraryFileExtraction;
}
export interface LibraryFilePage {
  fileId: string;
  page: number;
  pageCount: number | null;
  content: string;
}
export type LibraryFileCommand =
  | { type: 'knowledge.file.attach'; scope: Scope; referenceId: string; uploadId: string; name: string }
  | { type: 'knowledge.file.trash'; scope: Scope; referenceId: string; fileId: string; expectedVersion: number }
  | { type: 'knowledge.file.restore'; scope: Scope; referenceId: string; fileId: string; expectedVersion: number }
  | {
      type: 'knowledge.file.reading';
      scope: Scope;
      referenceId: string;
      fileId: string;
      expectedReadingVersion: number;
      page: number;
      excerpt: string;
    };
