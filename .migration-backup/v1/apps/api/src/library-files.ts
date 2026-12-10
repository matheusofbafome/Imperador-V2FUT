import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Transaction } from '@electric-sql/pglite';
import type { OperationSource, Scope } from '@imperador/contracts';
import { DomainError, parseId, parseScope, record } from '@imperador/domain';
import type {
  KnowledgeCommand,
  LibraryFile,
  LibraryFileCommand,
  LibraryFileExtraction,
  LibraryFileList,
  LibraryFileMediaType,
  LibraryFilePage,
  LibraryFileSearch,
} from '../../../packages/contracts/src/knowledge';
import {
  LIBRARY_FILE_MAX_BYTES,
  LIBRARY_FILE_MEDIA_TYPES,
  LIBRARY_FILE_QUOTA_BYTES,
  LIBRARY_FILE_RETENTION_DAYS,
  parseKnowledgeCommand,
  parseLibraryFileName,
} from '../../../packages/domain/src/knowledge';
import type { TrustedActor } from './executor';
import { extractLibraryText, sniffLibraryFile } from './library-files-content';
import type { ObjectStorage } from './object-storage';
import { iso, type Queryable } from './read-model';
import { RouteError, version } from './semantic-api';
import type { Store } from './store';

/**
 * G3 — arquivos privados vinculados a fontes da Biblioteca.
 * - Bytes no ObjectStorage (chave opaca `biblioteca/<uuid>`); metadados, SHA-256 e texto no banco.
 * - Upload em rota própria com teto próprio (o limite JSON global das demais rotas não muda).
 * - Mutações passam pelo executor comum (recibo, idempotência, auditoria e origem user|atena|dot).
 */
const ROUTE =
  /^\/api\/v1\/knowledge\/([^/]+)\/files(?:\/([^/]+)(?:\/(content|search|trash|restore|reading|pages\/([1-9]\d{0,5})))?)?$/;
export const isLibraryFileRoute = (path: string) => ROUTE.test(path);
const STALE_UPLOAD_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
type FileCommand = Extract<KnowledgeCommand, LibraryFileCommand>;

type FileRow = {
  id: string;
  scope: Scope;
  reference_id: string;
  storage_key: string;
  name: string;
  media_type: LibraryFileMediaType;
  size_bytes: number | string;
  sha256: string;
  page_count: number | null;
  extraction: LibraryFileExtraction;
  version: number;
  source: OperationSource;
  created_at: Date | string;
  trashed_at: Date | string | null;
  purge_after: Date | string | null;
  reading_page: number | null;
  reading_excerpt: string;
  reading_version: number;
  reading_updated_at: Date | string | null;
};
const fail = (code: 'NOT_FOUND' | 'VERSION_CONFLICT' | 'INVALID_STATE' | 'VALIDATION_ERROR', message: string): never => {
  throw new DomainError(code, message);
};
function file(row: FileRow): LibraryFile {
  return {
    id: row.id,
    scope: row.scope,
    referenceId: row.reference_id,
    name: row.name,
    mediaType: row.media_type,
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    pageCount: row.page_count,
    extraction: row.extraction,
    version: row.version,
    source: row.source,
    createdAt: iso(row.created_at),
    trashedAt: row.trashed_at ? iso(row.trashed_at) : null,
    purgeAfter: row.purge_after ? iso(row.purge_after) : null,
    reading: {
      version: row.reading_version,
      page: row.reading_page,
      excerpt: row.reading_excerpt,
      updatedAt: row.reading_updated_at ? iso(row.reading_updated_at) : null,
    },
  };
}
async function reference(tx: Queryable, owner: string, scope: Scope, id: string, writable: boolean) {
  const row = (
    await tx.query<{ archived_at: Date | string | null }>(
      'SELECT archived_at FROM knowledge_references WHERE owner_id=$1 AND scope=$2 AND id=$3 AND deleted_at IS NULL',
      [owner, scope, id],
    )
  ).rows[0];
  if (!row) fail('NOT_FOUND', 'Fonte não encontrada neste âmbito.');
  if (writable && row.archived_at) fail('INVALID_STATE', 'Restaure a fonte antes de alterar seus arquivos.');
}
async function loadFile(tx: Queryable, owner: string, scope: Scope, referenceId: string, id: string, lock = false) {
  const row = (
    await tx.query<FileRow>(
      `SELECT * FROM library_files WHERE owner_id=$1 AND scope=$2 AND reference_id=$3 AND id=$4 AND purged_at IS NULL${lock ? ' FOR UPDATE' : ''}`,
      [owner, scope, referenceId, id],
    )
  ).rows[0];
  if (!row) fail('NOT_FOUND', 'Arquivo não encontrado nesta fonte e âmbito.');
  return row;
}
async function usedBytes(tx: Queryable, owner: string) {
  const row = (
    await tx.query<{ used: string }>(
      `SELECT (coalesce((SELECT sum(size_bytes) FROM library_files WHERE owner_id=$1 AND purged_at IS NULL),0)
        + coalesce((SELECT sum(size_bytes) FROM library_file_uploads WHERE owner_id=$1 AND consumed_at IS NULL),0))::text AS used`,
      [owner],
    )
  ).rows[0];
  return Number(row.used);
}

export interface LibraryFileResult {
  entityId: string;
  projectId: null;
  eventType: 'knowledge.file.attached' | 'knowledge.file.trashed' | 'knowledge.file.restored' | 'knowledge.file.reading.saved';
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
}
export const isLibraryFileCommand = (command: KnowledgeCommand): command is FileCommand =>
  command.type.startsWith('knowledge.file.');

/** Executor das mutações de arquivos (chamado por executeKnowledge dentro da transação comum). */
export async function executeLibraryFile(
  tx: Transaction,
  owner: string,
  input: FileCommand,
  now: string,
  source: OperationSource,
): Promise<LibraryFileResult> {
  const command = parseKnowledgeCommand(input) as FileCommand;
  const { scope, referenceId } = command;
  if (command.type === 'knowledge.file.attach') {
    await reference(tx, owner, scope, referenceId, true);
    const upload = (
      await tx.query<{
        id: string;
        storage_key: string;
        media_type: LibraryFileMediaType;
        size_bytes: string | number;
        sha256: string;
        page_count: number | null;
        extraction: LibraryFileExtraction;
        pages: string[];
      }>(
        'SELECT * FROM library_file_uploads WHERE owner_id=$1 AND scope=$2 AND id=$3 AND consumed_at IS NULL FOR UPDATE',
        [owner, scope, command.uploadId],
      )
    ).rows[0];
    if (!upload) fail('NOT_FOUND', 'Envio não encontrado neste âmbito ou já utilizado. Envie o arquivo novamente.');
    if ((await usedBytes(tx, owner)) > LIBRARY_FILE_QUOTA_BYTES)
      fail('INVALID_STATE', 'A cota de arquivos privados foi atingida. Esvazie a lixeira ou remova arquivos.');
    await tx.query(
      `INSERT INTO library_files(id,owner_id,scope,reference_id,storage_key,name,media_type,size_bytes,sha256,page_count,extraction,source,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13)`,
      [
        upload.id,
        owner,
        scope,
        referenceId,
        upload.storage_key,
        command.name,
        upload.media_type,
        Number(upload.size_bytes),
        upload.sha256,
        upload.page_count,
        upload.extraction,
        source,
        now,
      ],
    );
    for (const [index, content] of (upload.pages ?? []).entries())
      await tx.query('INSERT INTO library_file_pages(owner_id,scope,file_id,page,content) VALUES($1,$2,$3,$4,$5)', [
        owner,
        scope,
        upload.id,
        index + 1,
        content,
      ]);
    await tx.query("UPDATE library_file_uploads SET consumed_at=$2,pages='[]'::jsonb WHERE id=$1", [upload.id, now]);
    const row = await loadFile(tx, owner, scope, referenceId, upload.id);
    return { entityId: referenceId, projectId: null, eventType: 'knowledge.file.attached', before: null, after: { file: file(row) } };
  }
  const row = await loadFile(tx, owner, scope, referenceId, command.fileId, true);
  const before = { file: file(row) };
  if (command.type === 'knowledge.file.reading') {
    if (row.reading_version !== command.expectedReadingVersion)
      fail('VERSION_CONFLICT', 'O ponto de leitura mudou em outra aba. Reabra o arquivo antes de salvar.');
    if (row.page_count !== null && command.page > Math.max(1, row.page_count))
      fail('VALIDATION_ERROR', 'A página está fora deste documento.');
    await tx.query(
      'UPDATE library_files SET reading_page=$2,reading_excerpt=$3,reading_version=reading_version+1,reading_updated_at=$4 WHERE id=$1',
      [row.id, command.page, command.excerpt, now],
    );
    return {
      entityId: referenceId,
      projectId: null,
      eventType: 'knowledge.file.reading.saved',
      before,
      after: { file: file(await loadFile(tx, owner, scope, referenceId, row.id)) },
    };
  }
  await reference(tx, owner, scope, referenceId, true);
  if (row.version !== command.expectedVersion)
    fail('VERSION_CONFLICT', 'O arquivo mudou. Consulte a versão atual antes de alterar.');
  if (command.type === 'knowledge.file.trash') {
    if (row.trashed_at) fail('INVALID_STATE', 'O arquivo já está na lixeira.');
    const purgeAfter = new Date(new Date(now).getTime() + LIBRARY_FILE_RETENTION_DAYS * DAY_MS).toISOString();
    await tx.query('UPDATE library_files SET trashed_at=$2,purge_after=$3,version=version+1,updated_at=$2 WHERE id=$1', [
      row.id,
      now,
      purgeAfter,
    ]);
  } else {
    if (!row.trashed_at) fail('INVALID_STATE', 'O arquivo não está na lixeira.');
    await tx.query('UPDATE library_files SET trashed_at=NULL,purge_after=NULL,version=version+1,updated_at=$2 WHERE id=$1', [row.id, now]);
  }
  return {
    entityId: referenceId,
    projectId: null,
    eventType: command.type === 'knowledge.file.trash' ? 'knowledge.file.trashed' : 'knowledge.file.restored',
    before,
    after: { file: file(await loadFile(tx, owner, scope, referenceId, row.id)) },
  };
}

// ---------- leituras ----------
export async function readLibraryFiles(tx: Queryable, owner: string, scope: Scope, referenceId: string, storageAvailable: boolean): Promise<LibraryFileList> {
  await reference(tx, owner, scope, referenceId, false);
  const rows = (
    await tx.query<FileRow>(
      'SELECT * FROM library_files WHERE owner_id=$1 AND scope=$2 AND reference_id=$3 AND purged_at IS NULL ORDER BY trashed_at NULLS FIRST,created_at,id LIMIT 200',
      [owner, scope, referenceId],
    )
  ).rows;
  return {
    referenceId,
    items: rows.map(file),
    limits: {
      maxFileBytes: LIBRARY_FILE_MAX_BYTES,
      quotaBytes: LIBRARY_FILE_QUOTA_BYTES,
      usedBytes: await usedBytes(tx, owner),
      retentionDays: LIBRARY_FILE_RETENTION_DAYS,
      mediaTypes: [...LIBRARY_FILE_MEDIA_TYPES],
    },
    storageAvailable,
  };
}
const fold = (c: string) => c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');
/** Busca sem acentos/maiúsculas no texto extraído; devolve página, deslocamento e trecho puro. */
export function searchPages(pages: Array<{ page: number; content: string }>, query: string, limit = 50) {
  const needle = Array.from(query.trim().replace(/\s+/g, ' ')).map(fold).join('');
  const hits: Array<{ page: number; snippet: string; offset: number }> = [];
  let total = 0;
  if (!needle) return { hits, total };
  for (const { page, content } of pages) {
    const chars = Array.from(content);
    const folded: string[] = [],
      origin: number[] = [];
    chars.forEach((c, i) => {
      const value = /\s/.test(c) ? ' ' : fold(c);
      if (value === ' ' && folded.at(-1) === ' ') return;
      for (const part of value) {
        folded.push(part);
        origin.push(i);
      }
    });
    const haystack = folded.join('');
    for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + needle.length)) {
      total += 1;
      if (hits.length < limit) {
        const offset = origin[Array.from(haystack.slice(0, at)).length] ?? 0;
        const snippet = chars
          .slice(Math.max(0, offset - 60), offset + Array.from(needle).length + 60)
          .join('')
          .replace(/\s+/g, ' ')
          .trim();
        hits.push({ page, offset, snippet });
      }
      if (total >= 1000) return { hits, total };
    }
  }
  return { hits, total };
}
async function readSearch(tx: Queryable, owner: string, scope: Scope, referenceId: string, id: string, q: string): Promise<LibraryFileSearch> {
  await reference(tx, owner, scope, referenceId, false);
  const row = await loadFile(tx, owner, scope, referenceId, id);
  const folded = fold(q.trim());
  const pages = (
    await tx.query<{ page: number; content: string }>(
      "SELECT page,content FROM library_file_pages WHERE owner_id=$1 AND scope=$2 AND file_id=$3 AND knowledge_search(regexp_replace(content,'\\s+',' ','g')) LIKE '%'||replace(replace(replace($4,'\\','\\\\'),'%','\\%'),'_','\\_')||'%' ORDER BY page",
      [owner, scope, id, folded.replace(/\s+/g, ' ')],
    )
  ).rows;
  const result = searchPages(pages, q);
  return { fileId: row.id, q, hits: result.hits, total: result.total, extraction: row.extraction };
}
async function readPage(tx: Queryable, owner: string, scope: Scope, referenceId: string, id: string, page: number): Promise<LibraryFilePage> {
  await reference(tx, owner, scope, referenceId, false);
  const row = await loadFile(tx, owner, scope, referenceId, id);
  const found = (
    await tx.query<{ content: string }>('SELECT content FROM library_file_pages WHERE owner_id=$1 AND scope=$2 AND file_id=$3 AND page=$4', [
      owner,
      scope,
      id,
      page,
    ])
  ).rows[0];
  if (!found && (row.page_count === null || page > row.page_count)) fail('NOT_FOUND', 'Página sem texto extraído neste arquivo.');
  return { fileId: id, page, pageCount: row.page_count, content: found?.content ?? '' };
}

// ---------- HTTP ----------
const securityHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
function sendJson(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, {
    ...securityHeaders,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  });
  response.end(JSON.stringify(value));
}
/** RFC 6266: nome ASCII de reserva + nome UTF-8 codificado; nunca aspas, barras ou controles. */
export function contentDisposition(name: string) {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\/;]/g, '_').slice(0, 150) || 'arquivo';
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}
function readUpload(request: IncomingMessage, limit: number): Promise<Uint8Array> {
  const declared = request.headers['content-length'];
  if (declared !== undefined && (!/^\d+$/.test(declared) || Number(declared) > limit)) {
    request.resume();
    return Promise.reject(new RouteError(413, 'FILE_TOO_LARGE', `O arquivo excede o limite de ${Math.round(limit / 1048576)} MB.`));
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0,
      failed = false;
    request.on('data', (chunk: Buffer) => {
      if (failed) return;
      size += chunk.length;
      if (size > limit) {
        failed = true;
        chunks.length = 0;
        reject(new RouteError(413, 'FILE_TOO_LARGE', `O arquivo excede o limite de ${Math.round(limit / 1048576)} MB.`));
      } else chunks.push(chunk);
    });
    request.on('end', () => {
      if (!failed) resolve(new Uint8Array(Buffer.concat(chunks)));
    });
    request.on('error', () => reject(new RouteError(400, 'INCOMPLETE_REQUEST', 'O envio foi interrompido.')));
    request.on('aborted', () => reject(new RouteError(400, 'INCOMPLETE_REQUEST', 'O envio foi interrompido.')));
  });
}
/** Identificador determinístico do envio: repetir a mesma chave com o mesmo conteúdo reproduz o mesmo comando. */
function uploadId(owner: string, scope: Scope, operationId: string, sha256: string) {
  const hex = createHash('sha256').update(`${owner}|${scope}|${operationId}|${sha256}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
function params(url: URL, allowed: string[]) {
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new DomainError('VALIDATION_ERROR', 'Parâmetro ausente, repetido ou inválido.');
}

export interface LibraryFileContext {
  request: IncomingMessage;
  response: ServerResponse;
  url: URL;
  store: Store;
  actor: TrustedActor;
  storage: ObjectStorage | null;
  readJson(): Promise<unknown>;
}
/** Rotas /api/v1/knowledge/{fonte}/files… (ligadas em app.ts antes da API semântica JSON). */
export async function libraryFileRoute({ request, response, url, store, actor, storage, readJson }: LibraryFileContext): Promise<void> {
  const match = ROUTE.exec(url.pathname)!;
  const owner = store.owner.id;
  const scope = parseScope(url.searchParams.get('scope'));
  const referenceId = parseId(match[1], 'Fonte');
  const fileId = match[2] === undefined ? null : parseId(match[2], 'Arquivo');
  const action = match[4] ? 'page' : (match[3] ?? null);
  const method = request.method ?? 'GET';
  const unavailable = () => {
    throw new RouteError(503, 'FILE_STORAGE_UNAVAILABLE', 'O armazenamento de arquivos privados não está configurado neste servidor.');
  };
  if (!fileId) {
    if (method === 'GET') {
      params(url, ['scope']);
      sendJson(response, 200, await store.runLibraryFiles((tx) => readLibraryFiles(tx, owner, scope, referenceId, storage !== null)));
      return;
    }
    if (method !== 'POST') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET ou POST.');
    params(url, ['scope']);
    const operationId = parseId(request.headers['idempotency-key'], 'Idempotency-Key');
    const previous = await store.getReceipt(owner, scope, operationId);
    if (previous) {
      // Resposta perdida: a mesma chave devolve o mesmo recibo, sem gravar outra cópia.
      request.resume();
      sendJson(response, 200, previous);
      return;
    }
    if (!storage) {
      request.resume();
      unavailable();
    }
    const rawName = request.headers['x-file-name'];
    let decodedName: string;
    try {
      decodedName = typeof rawName === 'string' ? decodeURIComponent(rawName) : '';
    } catch {
      decodedName = '';
    }
    if (!decodedName) {
      request.resume();
      throw new DomainError('VALIDATION_ERROR', 'Informe o nome do arquivo em X-File-Name (codificado).');
    }
    const name = parseLibraryFileName(decodedName);
    const bytes = await readUpload(request, LIBRARY_FILE_MAX_BYTES);
    if (!bytes.byteLength) throw new DomainError('VALIDATION_ERROR', 'O arquivo está vazio.');
    const mediaType = sniffLibraryFile(bytes, name);
    if (!mediaType)
      throw new RouteError(415, 'UNSUPPORTED_FILE_TYPE', 'Tipo não permitido. Envie PDF, texto/Markdown (UTF-8) ou imagem PNG, JPEG, WebP ou GIF.');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    await store.runLibraryFiles(async (tx) => {
      await reference(tx, owner, scope, referenceId, true);
      if ((await usedBytes(tx, owner)) + bytes.byteLength > LIBRARY_FILE_QUOTA_BYTES)
        fail('INVALID_STATE', 'A cota de arquivos privados foi atingida. Esvazie a lixeira ou remova arquivos.');
    });
    const extracted = await extractLibraryText(bytes, mediaType);
    const id = uploadId(owner, scope, operationId, sha256);
    const key = `biblioteca/${id}`;
    await storage!.put(key, bytes, mediaType);
    try {
      await store.runLibraryFiles((tx) =>
        tx.query(
          `INSERT INTO library_file_uploads(id,owner_id,scope,storage_key,media_type,size_bytes,sha256,page_count,extraction,pages,created_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) ON CONFLICT(id) DO NOTHING`,
          [id, owner, scope, key, mediaType, bytes.byteLength, sha256, extracted.pageCount, extracted.extraction, JSON.stringify(extracted.pages), new Date().toISOString()],
        ),
      );
      const result = await store.execute(owner, { operationId, command: { type: 'knowledge.file.attach', scope, referenceId, uploadId: id, name } }, actor);
      sendJson(response, result.receipt.replayed ? 200 : 201, result);
    } catch (error) {
      // Falhou antes de vincular: remove a etapa e os bytes desta tentativa (nada fica órfão).
      const linked = await store
        .runLibraryFiles(async (tx) => {
          if ((await tx.query('SELECT 1 FROM library_files WHERE storage_key=$1', [key])).rows.length) return true;
          await tx.query('DELETE FROM library_file_uploads WHERE id=$1 AND consumed_at IS NULL', [id]);
          return false;
        })
        .catch(() => true);
      if (!linked) await storage!.delete(key).catch(() => undefined);
      throw error;
    }
    return;
  }
  if (action === null) throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use uma ação do arquivo.');
  if (action === 'content') {
    if (method !== 'GET') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
    params(url, ['scope']);
    if (!storage) unavailable();
    const row = await store.runLibraryFiles(async (tx) => {
      await reference(tx, owner, scope, referenceId, false);
      return loadFile(tx, owner, scope, referenceId, fileId);
    });
    if (row.trashed_at) throw new DomainError('INVALID_STATE', 'O arquivo está na lixeira. Restaure-o para abrir.');
    const object = await storage!.get(row.storage_key);
    if (!object || createHash('sha256').update(object.bytes).digest('hex') !== row.sha256)
      throw new RouteError(410, 'FILE_INTEGRITY', 'O conteúdo guardado não confere com o registro (ausente ou alterado).');
    const textual = row.media_type === 'text/plain' || row.media_type === 'text/markdown';
    response.writeHead(200, {
      ...securityHeaders,
      'Cache-Control': 'private, no-store',
      'Content-Type': textual ? 'text/plain; charset=utf-8' : row.media_type,
      'Content-Length': String(object.bytes.byteLength),
      'Content-Disposition': contentDisposition(row.name),
      'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'",
      ETag: `"${row.sha256}"`,
    });
    response.end(Buffer.from(object.bytes.buffer, object.bytes.byteOffset, object.bytes.byteLength));
    return;
  }
  if (action === 'search') {
    if (method !== 'GET') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
    params(url, ['scope', 'q']);
    const q = url.searchParams.get('q') ?? '';
    if (!q.trim() || Array.from(q).length > 200) throw new DomainError('VALIDATION_ERROR', 'Busque com 1 a 200 caracteres.');
    sendJson(response, 200, await store.runLibraryFiles((tx) => readSearch(tx, owner, scope, referenceId, fileId, q)));
    return;
  }
  if (action === 'page') {
    if (method !== 'GET') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use GET.');
    params(url, ['scope']);
    const page = Number(match[4]);
    sendJson(response, 200, await store.runLibraryFiles((tx) => readPage(tx, owner, scope, referenceId, fileId, page)));
    return;
  }
  const operationId = parseId(request.headers['idempotency-key'], 'Idempotency-Key');
  params(url, ['scope']);
  let command: Record<string, unknown>;
  if ((action === 'trash' || action === 'restore') && method === 'POST') {
    const expectedVersion = version(request);
    record(await readJson(), []);
    command = { type: action === 'trash' ? 'knowledge.file.trash' : 'knowledge.file.restore', scope, referenceId, fileId, expectedVersion };
  } else if (action === 'reading' && method === 'PATCH') {
    command = { type: 'knowledge.file.reading', scope, referenceId, fileId, ...record(await readJson(), ['expectedReadingVersion', 'page', 'excerpt']) };
  } else throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível.');
  const parsed = parseKnowledgeCommand(command)!;
  const result = await store.execute(owner, { operationId, command: parsed }, actor);
  sendJson(response, 200, result);
}

// ---------- retenção ----------
/**
 * Esvazia a lixeira vencida (marca purged_at, apaga o texto extraído e só então os bytes) e remove
 * envios não vinculados com mais de 24 h. Sem recibo: é manutenção do sistema, não ação de pessoa.
 * O registro do arquivo permanece (nome, hash, datas) como evidência histórica.
 */
export async function runLibraryFileMaintenance(store: Store, storage: ObjectStorage, now = new Date()) {
  const purged = await store.runLibraryFiles(async (tx) => {
    const rows = (
      await tx.query<{ id: string; storage_key: string }>(
        `UPDATE library_files SET purged_at=$1 WHERE id IN (
           SELECT id FROM library_files WHERE trashed_at IS NOT NULL AND purged_at IS NULL AND purge_after<=$1 ORDER BY purge_after LIMIT 100
         ) RETURNING id,storage_key`,
        [now.toISOString()],
      )
    ).rows;
    for (const row of rows) await tx.query('DELETE FROM library_file_pages WHERE file_id=$1', [row.id]);
    return rows;
  });
  const stale = await store.runLibraryFiles(async (tx) =>
    (
      await tx.query<{ storage_key: string }>(
        'DELETE FROM library_file_uploads WHERE consumed_at IS NULL AND created_at<=$1 RETURNING storage_key',
        [new Date(now.getTime() - STALE_UPLOAD_MS).toISOString()],
      )
    ).rows,
  );
  let failures = 0;
  for (const row of [...purged, ...stale])
    await storage.delete(row.storage_key).catch(() => {
      failures += 1;
    });
  return { purged: purged.length, staleUploads: stale.length, failures };
}
