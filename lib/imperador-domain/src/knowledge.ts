import type {
  KnowledgeCommand,
  KnowledgeDetailsInput,
  KnowledgeDocumentInput,
  KnowledgeEditorialField,
  KnowledgeListQuery,
  KnowledgeQuery,
  KnowledgeSyncPackage,
} from '../../imperador-contracts/src/knowledge';
import { DomainError, integer, parseId, parseScope, record, text } from './index';
import { parseReferenceInput } from './preparation-resources';
import { parseCivilDate } from './task-planning';

export const knowledgeEditorialFields = [
  'title',
  'excerpt',
  'locator',
  'provenance',
  'body',
] as const;
export const knowledgePackageMaxBytes = 400_000;
export const knowledgeTypes = [
  'knowledge.create',
  'knowledge.configure',
  'knowledge.document',
  'knowledge.review',
  'knowledge.reading',
  'knowledge.sync.apply',
  'knowledge.file.attach',
  'knowledge.file.trash',
  'knowledge.file.restore',
  'knowledge.file.reading',
  'knowledge.annotation.save',
  'knowledge.annotation.delete',
  'knowledge.connect',
  'knowledge.disconnect',
  'knowledge.share',
] as const;
export const knowledgeConnectionKinds = [
  'reference',
  'project',
  'task',
  'subject',
  'study_session',
  'study_material',
  'study_curriculum',
  'study_activity',
  'study_review',
] as const;
// G3 — limites dos arquivos privados da Biblioteca (servidor e interface usam os mesmos valores).
export const LIBRARY_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const LIBRARY_FILE_QUOTA_BYTES = 500 * 1024 * 1024;
export const LIBRARY_FILE_RETENTION_DAYS = 30;
export const LIBRARY_FILE_MEDIA_TYPES = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;
/** Nome exibido/baixado: sem separadores de caminho, controles ou aspas; até 200 caracteres. */
export function parseLibraryFileName(value: unknown): string {
  const raw = text(value, 'Nome do arquivo', 400, true, false);
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f"\\/:*?<>|]/g, '_')
    .replace(/^\.+/, '_')
    .trim()
    .slice(0, 200);
  return cleaned || fail('Informe o nome do arquivo.');
}
const fail = (message: string): never => {
  throw new DomainError('VALIDATION_ERROR', message);
};
const boolean = (value: unknown) =>
  typeof value === 'boolean' ? value : fail('Informe uma escolha válida.');
export const knowledgeHash = (value: unknown): string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : fail('Hash inválido.');
export const normalizeKnowledgeSearch = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ')
    .trim();
export function parseKnowledgeDetails(value: unknown): KnowledgeDetailsInput {
  const raw = record(value, ['body', 'course', 'module', 'tags', 'reviewState']);
  if (!Array.isArray(raw.tags) || raw.tags.length > 20) fail('Use até 20 etiquetas.');
  const tags = (raw.tags as unknown[]).map((tag) => text(tag, 'Etiqueta', 40, true, false));
  if (new Set(tags.map(normalizeKnowledgeSearch)).size !== tags.length)
    fail('As etiquetas não podem se repetir.');
  if (!['current', 'needs-review'].includes(String(raw.reviewState)))
    fail('Estado de revisão inválido.');
  return {
    body: text(raw.body, 'Conteúdo', 100_000, false),
    course: text(raw.course, 'Curso', 140, false, false),
    module: text(raw.module, 'Módulo', 140, false, false),
    tags,
    reviewState: raw.reviewState as KnowledgeDetailsInput['reviewState'],
  };
}
export function parseKnowledgeDocument(value: unknown): KnowledgeDocumentInput {
  const raw = record(value, ['state', 'evidence', 'validUntil']);
  if (!['prepared', 'sent', 'received', 'accepted', 'rejected'].includes(String(raw.state)))
    fail('Estado documental inválido.');
  const validUntil = parseCivilDate(raw.validUntil);
  if (raw.validUntil !== null && validUntil === null)
    fail('Informe uma data civil válida ou deixe a validade não informada.');
  return {
    state: raw.state as KnowledgeDocumentInput['state'],
    evidence: text(raw.evidence, 'Evidência declarada', 4000, raw.state !== 'prepared'),
    validUntil,
  };
}
export function parseKnowledgeSyncPackage(value: unknown): KnowledgeSyncPackage {
  if (new TextEncoder().encode(JSON.stringify(value)).length > knowledgePackageMaxBytes)
    fail('O pacote deve ter até 400.000 bytes.');
  const raw = record(value, ['version', 'sources']);
  if (
    raw.version !== 1 ||
    !Array.isArray(raw.sources) ||
    raw.sources.length < 1 ||
    raw.sources.length > 20
  )
    fail('Compare entre 1 e 20 fontes existentes por pacote.');
  const sources = (raw.sources as unknown[]).map((source) => {
    const row = record(source, ['referenceId', 'origin', 'fields']);
    const origin = record(row.origin, ['key', 'path', 'hash']);
    const key = text(origin.key, 'Identidade de origem', 200, true, false);
    const path = text(origin.path, 'Caminho relativo declarado', 1000, true, false);
    if (
      /^(?:[/\\]|[a-z][a-z0-9+.-]*:)/i.test(path) ||
      path.split(/[\\/]/).some((part) => part === '..' || part === '.') ||
      path.includes('\\')
    )
      fail('Use um caminho relativo, sem travessia ou acesso ao disco.');
    const fields = record(row.fields, ['title', 'excerpt', 'locator', 'provenance'], ['body']);
    return {
      referenceId: parseId(row.referenceId),
      origin: { key, path, hash: knowledgeHash(origin.hash) },
      fields: {
        title: text(fields.title, 'Título', 200),
        excerpt: text(fields.excerpt, 'Trecho', 12000, false),
        locator: text(fields.locator, 'Referência', 2000),
        provenance: text(fields.provenance, 'Proveniência', 2000, false),
        ...(fields.body === undefined
          ? {}
          : { body: text(fields.body, 'Conteúdo', 100000, false) }),
      },
    };
  });
  if (
    new Set(sources.map((source) => source.referenceId)).size !== sources.length ||
    new Set(sources.map((source) => source.origin.key)).size !== sources.length
  )
    fail('O pacote contém fontes repetidas.');
  return { version: 1, sources };
}
export function isKnowledge(value: unknown): value is KnowledgeCommand {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    knowledgeTypes.includes((value as KnowledgeCommand).type)
  );
}
export function parseKnowledgeCommand(value: unknown): KnowledgeCommand | null {
  if (!isKnowledge(value)) return null;
  const fields: Record<KnowledgeCommand['type'], readonly string[]> = {
    'knowledge.create': ['reference', 'details', 'document'],
    'knowledge.configure': ['referenceId', 'expectedVersion', 'reference', 'details'],
    'knowledge.document': ['referenceId', 'expectedVersion', 'document'],
    'knowledge.review': ['referenceId', 'expectedVersion'],
    'knowledge.reading': ['referenceId', 'expectedReadingVersion', 'contentHash', 'offset'],
    'knowledge.sync.apply': ['package', 'previewHash', 'reviewRevision', 'decisions'],
    'knowledge.file.attach': ['referenceId', 'uploadId', 'name'],
    'knowledge.file.trash': ['referenceId', 'fileId', 'expectedVersion'],
    'knowledge.file.restore': ['referenceId', 'fileId', 'expectedVersion'],
    'knowledge.file.reading': ['referenceId', 'fileId', 'expectedReadingVersion', 'page', 'excerpt'],
    'knowledge.annotation.save': ['referenceId', 'annotationId', 'expectedVersion', 'fileId', 'kind', 'page', 'start', 'end', 'quote', 'note'],
    'knowledge.annotation.delete': ['referenceId', 'annotationId', 'expectedVersion'],
    'knowledge.connect': ['referenceId', 'targetKind', 'targetId', 'anchorId', 'label'],
    'knowledge.disconnect': ['referenceId', 'connectionId', 'expectedVersion'],
    'knowledge.share': ['referenceId', 'destinationScope', 'includeBody', 'confirm'],
  };
  const optionalFields = value.type === 'knowledge.annotation.save' ? ['annotationId', 'expectedVersion', 'fileId', 'page', 'start', 'end'] : value.type === 'knowledge.connect' ? ['anchorId', 'label'] : [];
  const raw = record(value, ['type', 'scope', ...fields[value.type].filter((key) => !optionalFields.includes(key))], optionalFields),
    scope = parseScope(raw.scope);
  if (value.type === 'knowledge.create')
    return {
      type: value.type,
      scope,
      reference: parseReferenceInput(raw.reference),
      details: parseKnowledgeDetails(raw.details),
      document: boolean(raw.document),
    };
  if (value.type === 'knowledge.sync.apply') {
    if (!Array.isArray(raw.decisions) || raw.decisions.length > 100)
      fail('Escolhas de atualização inválidas.');
    const decisions = (raw.decisions as unknown[]).map((decision) => {
      const item = record(decision, ['referenceId', 'field', 'choice']);
      if (
        !knowledgeEditorialFields.includes(item.field as KnowledgeEditorialField) ||
        !['keep', 'source'].includes(String(item.choice))
      )
        fail('Escolha manter ou aceitar cada campo alterado.');
      return {
        referenceId: parseId(item.referenceId),
        field: item.field as KnowledgeEditorialField,
        choice: item.choice as 'keep' | 'source',
      };
    });
    if (
      new Set(decisions.map((decision) => `${decision.referenceId}:${decision.field}`)).size !==
      decisions.length
    )
      fail('O pacote contém escolhas repetidas.');
    return {
      type: value.type,
      scope,
      package: parseKnowledgeSyncPackage(raw.package),
      previewHash: knowledgeHash(raw.previewHash),
      reviewRevision: integer(raw.reviewRevision, 'Revisão'),
      decisions,
    };
  }
  const referenceId = parseId(raw.referenceId);
  const nullableId = (item: unknown, label: string) => (item === null ? null : parseId(item, label));
  const nullableInt = (item: unknown, label: string, max: number) => {
    if (item === null) return null;
    const n = integer(item, label);
    if (n > max) fail(`${label} fora do intervalo.`);
    return n;
  };
  if (value.type === 'knowledge.annotation.save') {
    if (raw.kind !== 'highlight' && raw.kind !== 'note') fail('Escolha destaque ou nota.');
    const start = nullableInt(raw.start ?? null, 'Início', 100000),
      end = nullableInt(raw.end ?? null, 'Fim', 100000);
    if (start !== null && end !== null && end < start) fail('O fim do trecho vem antes do início.');
    const quote = text(raw.quote, 'Trecho', 1000, false),
      note = text(raw.note, 'Nota', 4000, false);
    if (raw.kind === 'highlight' && !quote) fail('Um destaque precisa do trecho destacado.');
    if (raw.kind === 'note' && !note && !quote) fail('Escreva a nota.');
    return {
      type: value.type,
      scope,
      referenceId,
      annotationId: nullableId(raw.annotationId ?? null, 'Anotação'),
      expectedVersion: raw.expectedVersion === undefined ? 0 : integer(raw.expectedVersion, 'Versão'),
      fileId: nullableId(raw.fileId ?? null, 'Arquivo'),
      kind: raw.kind as 'highlight' | 'note',
      page: raw.page === null || raw.page === undefined ? null : integer(raw.page, 'Página', 1),
      start,
      end,
      quote,
      note,
    };
  }
  if (value.type === 'knowledge.annotation.delete')
    return { type: value.type, scope, referenceId, annotationId: parseId(raw.annotationId, 'Anotação'), expectedVersion: integer(raw.expectedVersion, 'Versão', 1) };
  if (value.type === 'knowledge.connect') {
    if (!knowledgeConnectionKinds.includes(raw.targetKind as never)) fail('Tipo de destino inválido.');
    return {
      type: value.type,
      scope,
      referenceId,
      targetKind: raw.targetKind as (typeof knowledgeConnectionKinds)[number],
      targetId: parseId(raw.targetId, 'Destino'),
      anchorId: nullableId(raw.anchorId ?? null, 'Anotação'),
      label: text(raw.label ?? '', 'Rótulo', 200, false, false),
    };
  }
  if (value.type === 'knowledge.disconnect')
    return { type: value.type, scope, referenceId, connectionId: parseId(raw.connectionId, 'Conexão'), expectedVersion: integer(raw.expectedVersion, 'Versão', 1) };
  if (value.type === 'knowledge.share') {
    if (raw.confirm !== true) fail('Confirme explicitamente o compartilhamento entre âmbitos.');
    const destinationScope = parseScope(raw.destinationScope);
    if (destinationScope === scope) fail('Escolha o outro âmbito.');
    return { type: value.type, scope, referenceId, destinationScope, includeBody: boolean(raw.includeBody), confirm: true };
  }
  if (value.type === 'knowledge.file.attach')
    return {
      type: value.type,
      scope,
      referenceId,
      uploadId: parseId(raw.uploadId, 'Envio'),
      name: parseLibraryFileName(raw.name),
    };
  if (value.type === 'knowledge.file.trash' || value.type === 'knowledge.file.restore')
    return {
      type: value.type,
      scope,
      referenceId,
      fileId: parseId(raw.fileId, 'Arquivo'),
      expectedVersion: integer(raw.expectedVersion, 'Versão', 1),
    };
  if (value.type === 'knowledge.file.reading') {
    const page = integer(raw.page, 'Página', 1);
    if (page > 100000) fail('Página fora do documento.');
    return {
      type: value.type,
      scope,
      referenceId,
      fileId: parseId(raw.fileId, 'Arquivo'),
      expectedReadingVersion: integer(raw.expectedReadingVersion, 'Versão da leitura'),
      page,
      excerpt: text(raw.excerpt, 'Trecho', 280, false, false),
    };
  }
  if (value.type === 'knowledge.reading') {
    const offset = integer(raw.offset, 'Ponto de leitura');
    if (offset > 100000) fail('Ponto de leitura fora do conteúdo.');
    return {
      type: value.type,
      scope,
      referenceId,
      expectedReadingVersion: integer(raw.expectedReadingVersion, 'Versão da leitura'),
      contentHash: knowledgeHash(raw.contentHash),
      offset,
    };
  }
  const expectedVersion = integer(raw.expectedVersion, 'Versão', 1);
  if (value.type === 'knowledge.configure')
    return {
      type: value.type,
      scope,
      referenceId,
      expectedVersion,
      reference: parseReferenceInput(raw.reference),
      details: parseKnowledgeDetails(raw.details),
    };
  if (value.type === 'knowledge.document')
    return {
      type: value.type,
      scope,
      referenceId,
      expectedVersion,
      document: parseKnowledgeDocument(raw.document),
    };
  return { type: 'knowledge.review', scope, referenceId, expectedVersion };
}
export function parseKnowledgeQuery(value: unknown): KnowledgeQuery {
  const raw = record(
    value,
    ['view'],
    [
      'referenceId',
      'package',
      'q',
      'status',
      'kind',
      'course',
      'module',
      'tag',
      'projectId',
      'subjectId',
      'page',
      'pageSize',
    ],
  );
  if (raw.view === 'entry') {
    const row = record(value, ['view', 'referenceId']);
    return { view: 'entry', referenceId: parseId(row.referenceId) };
  }
  if (raw.view === 'study-links') {
    const row = record(value, ['view', 'referenceId'], ['page', 'pageSize']);
    const pageSize = row.pageSize ?? 25;
    if (pageSize !== 25 && pageSize !== 50) fail('Use 25 ou 50 vínculos por página.');
    return {
      view: 'study-links',
      referenceId: parseId(row.referenceId),
      page: integer(row.page ?? 1, 'Página', 1),
      pageSize: pageSize as 25 | 50,
    };
  }
  if (raw.view === 'sync-preview') {
    const row = record(value, ['view', 'package']);
    return { view: 'sync-preview', package: parseKnowledgeSyncPackage(row.package) };
  }
  if (raw.view !== 'list' || Object.hasOwn(raw, 'referenceId') || Object.hasOwn(raw, 'package'))
    fail('Consulta de conhecimento inválida.');
  const status = raw.status ?? 'active',
    kind = raw.kind ?? 'all',
    pageSize = raw.pageSize ?? 25;
  if (
    !['active', 'archived', 'review', 'all'].includes(String(status)) ||
    !['all', 'reference', 'document'].includes(String(kind)) ||
    ![25, 50].includes(Number(pageSize)) ||
    typeof pageSize !== 'number'
  )
    fail('Filtros de conhecimento inválidos.');
  return {
    view: 'list',
    q: text(raw.q ?? '', 'Busca', 300, false, false),
    status: status as KnowledgeListQuery['status'],
    kind: kind as KnowledgeListQuery['kind'],
    course: text(raw.course ?? '', 'Curso', 140, false, false),
    module: text(raw.module ?? '', 'Módulo', 140, false, false),
    tag: text(raw.tag ?? '', 'Etiqueta', 40, false, false),
    projectId: raw.projectId == null ? null : parseId(raw.projectId),
    subjectId: raw.subjectId == null ? null : parseId(raw.subjectId),
    page: integer(raw.page ?? 1, 'Página', 1),
    pageSize: pageSize as 25 | 50,
  };
}

// F2 — retomada exata da leitura. Offsets contam pontos de código (Array.from), como no leitor.
export const KNOWLEDGE_READING_EXCERPT = 120;
export function knowledgeReadingExcerpt(content: string, offset: number): string {
  return Array.from(content)
    .slice(offset, offset + KNOWLEDGE_READING_EXCERPT)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);
}
export function knowledgeReadingPercentBasis(content: string, offset: number): number {
  const length = Array.from(content).length;
  return length ? Math.min(10000, Math.round((offset / length) * 10000)) : 0;
}
/**
 * Onde retomar: no mesmo texto, o ponto exato; se o texto mudou, procura o trecho guardado
 * (a ocorrência mais próxima do percentual anterior) e, sem trecho, usa o percentual.
 */
export function resolveKnowledgeReading(
  content: string,
  currentHash: string,
  reading: { offset: number; contentHash: string | null; excerpt: string; percentBasis: number | null; updatedAt: string | null },
): { offset: number; method: 'exact' | 'excerpt' | 'percent' | 'none' } {
  const chars = Array.from(content);
  if (!reading.updatedAt || !reading.contentHash) return { offset: 0, method: 'none' };
  if (reading.contentHash === currentHash)
    return { offset: Math.min(reading.offset, chars.length), method: 'exact' };
  const target = reading.percentBasis === null ? null : Math.round((reading.percentBasis / 10000) * chars.length);
  const flat = chars.map((c) => (/\s/.test(c) ? ' ' : c));
  // Mapa entre texto com espaços colapsados e offsets originais.
  const collapsed: string[] = [],
    origin: number[] = [];
  flat.forEach((c, i) => {
    if (c === ' ' && collapsed.at(-1) === ' ') return;
    collapsed.push(c);
    origin.push(i);
  });
  const haystack = collapsed.join('');
  for (const size of [KNOWLEDGE_READING_EXCERPT, 60, 30]) {
    const needle = reading.excerpt.slice(0, size).trim();
    if (needle.length < 12) continue;
    const found: number[] = [];
    for (let at = haystack.indexOf(needle); at >= 0 && found.length < 50; at = haystack.indexOf(needle, at + 1))
      found.push(origin[Array.from(haystack.slice(0, at)).length] ?? 0);
    if (found.length) {
      const best = target === null ? found[0] : found.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
      // Ajusta ao primeiro caractere não branco do trecho original.
      let offset = best;
      while (offset < chars.length && /\s/.test(chars[offset]) && !/\s/.test(needle[0])) offset++;
      return { offset, method: 'excerpt' };
    }
  }
  if (target !== null) return { offset: Math.min(target, chars.length), method: 'percent' };
  return { offset: 0, method: 'none' };
}
