// G7 — Implementação Supabase Storage da interface ObjectStorage (object-storage.ts, dona G3).
// REST via `fetch` (sem pacote novo). Bucket PRIVADO; a chave de serviço vem só do ambiente e nunca
// aparece em mensagens. O caminho no bucket é a chave opaca validada por assertObjectKey (gerada pelo
// servidor, nunca derivada do nome original do arquivo).
//
// Endpoints usados (CONFERIR na documentação oficial da API REST do Supabase Storage antes do deploy):
//   PUT/POST   {url}/storage/v1/object/{bucket}/{chave}   (gravar; cabeçalho x-upsert: true substitui)
//   GET        {url}/storage/v1/object/authenticated/{bucket}/{chave}   (ler, bucket privado)
//   HEAD       {url}/storage/v1/object/authenticated/{bucket}/{chave}   (metadados)
//   DELETE     {url}/storage/v1/object/{bucket}   corpo {"prefixes":["{chave}"]}   (remover)
// Autenticação: cabeçalhos `Authorization: Bearer <chave>` e `apikey: <chave>`.
import { assertObjectKey, type ObjectStat, type ObjectStorage, type StoredObject } from './object-storage';

type FetchBody = NonNullable<Parameters<typeof fetch>[1]>['body'];

export interface SupabaseStorageOptions {
  /** Origem https do projeto (ex.: https://<referencia>.supabase.co). */
  url: string;
  bucket: string;
  /** Chave de serviço (service role / secret key). Somente do ambiente do servidor. */
  serviceRoleKey: string;
  /** Injetável nos testes (sem rede). */
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Teto de leitura (bytes); acima disso a leitura é recusada. */
  maxBytes?: number;
}

export class ObjectStorageError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ObjectStorageError';
  }
}

const CONTENT_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}(?:\s*;\s*[a-z0-9_-]+=[a-z0-9_.-]+)?$/i;

export function createSupabaseStorage(options: SupabaseStorageOptions): ObjectStorage {
  const base = new URL(options.url);
  if (base.protocol !== 'https:' || base.pathname !== '/' || base.search || base.username)
    throw new ObjectStorageError('Endereço do Supabase Storage inválido (use a origem https:// do projeto).');
  if (!/^[a-z0-9][a-z0-9_-]{1,62}$/.test(options.bucket))
    throw new ObjectStorageError('Nome de bucket inválido.');
  if (!options.serviceRoleKey) throw new ObjectStorageError('Chave de serviço do Supabase Storage ausente.');
  const doFetch = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxBytes = options.maxBytes ?? 50 * 1024 * 1024;
  const origin = base.origin;
  const bucket = encodeURIComponent(options.bucket);
  const headers = (extra: Record<string, string> = {}) => ({
    authorization: `Bearer ${options.serviceRoleKey}`,
    apikey: options.serviceRoleKey,
    ...extra,
  });
  const objectPath = (key: string) =>
    assertObjectKey(key)
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
  const call = async (method: string, path: string, init: { body?: FetchBody; headers?: Record<string, string> } = {}) => {
    try {
      return await doFetch(`${origin}/storage/v1/${path}`, {
        method,
        headers: headers(init.headers),
        body: init.body,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ObjectStorageError('Não foi possível contatar o armazenamento de arquivos. Tente novamente.');
    }
  };
  const fail = (response: Response, action: string): never => {
    throw new ObjectStorageError(`Falha ao ${action} no armazenamento de arquivos (HTTP ${response.status}).`, response.status);
  };
  // O Storage já respondeu "não encontrado" como 404 e, em versões anteriores, como 400 com
  // statusCode "404" no corpo. Ambos viram `null` (conferir na documentação vigente).
  const isNotFound = async (response: Response) => {
    if (response.status === 404) return true;
    if (response.status !== 400) return false;
    const text = await response.text().catch(() => '');
    return /"statusCode"\s*:\s*"?404"?|not[_ ]found/i.test(text);
  };
  const statFrom = (key: string, response: Response, size?: number): ObjectStat => {
    const length = size ?? Number(response.headers.get('content-length'));
    return {
      key,
      size: Number.isSafeInteger(length) && length >= 0 ? length : 0,
      contentType: response.headers.get('content-type')?.split(',')[0].trim() || 'application/octet-stream',
    };
  };

  return {
    async put(key, bytes, contentType) {
      const path = objectPath(key);
      if (!(bytes instanceof Uint8Array)) throw new ObjectStorageError('Conteúdo inválido.');
      if (typeof contentType !== 'string' || !CONTENT_TYPE.test(contentType))
        throw new ObjectStorageError('Tipo de conteúdo inválido.');
      const response = await call('POST', `object/${bucket}/${path}`, {
        body: bytes as FetchBody,
        headers: { 'content-type': contentType, 'x-upsert': 'true', 'cache-control': 'no-store' },
      });
      await response.body?.cancel().catch(() => undefined);
      if (!response.ok) fail(response, 'gravar o arquivo');
    },
    async get(key) {
      const path = objectPath(key);
      const response = await call('GET', `object/authenticated/${bucket}/${path}`);
      if (!response.ok) {
        if (await isNotFound(response)) return null;
        fail(response, 'ler o arquivo');
      }
      const declared = Number(response.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxBytes) {
        await response.body?.cancel().catch(() => undefined);
        throw new ObjectStorageError('Arquivo maior que o limite permitido.');
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > maxBytes) throw new ObjectStorageError('Arquivo maior que o limite permitido.');
      if (Number.isFinite(declared) && response.headers.get('content-length') !== null && declared !== bytes.byteLength)
        throw new ObjectStorageError('Leitura incompleta do arquivo. Tente novamente.');
      return { ...statFrom(key, response, bytes.byteLength), bytes } satisfies StoredObject;
    },
    async delete(key) {
      const path = objectPath(key);
      const response = await call('DELETE', `object/${bucket}`, {
        body: JSON.stringify({ prefixes: [path] }),
        headers: { 'content-type': 'application/json' },
      });
      // Remover algo que já não existe não é erro (contrato da interface).
      if (!response.ok && !(await isNotFound(response))) fail(response, 'remover o arquivo');
      await response.body?.cancel().catch(() => undefined);
    },
    async stat(key) {
      const path = objectPath(key);
      const response = await call('HEAD', `object/authenticated/${bucket}/${path}`);
      if (!response.ok) {
        if (response.status === 404 || response.status === 400) return null;
        fail(response, 'consultar o arquivo');
      }
      return statFrom(key, response);
    },
  };
}
