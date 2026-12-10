import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { assertObjectKey, type ObjectStat, type ObjectStorage, type StoredObject } from './object-storage';

/**
 * G3 — implementação em disco do ObjectStorage (modo local). Diretório de dados do servidor, ao lado
 * do banco e nunca no repositório. Cada objeto é gravado de forma atômica (arquivo temporário +
 * rename) com um arquivo lateral `.meta.json` contendo apenas tipo e tamanho.
 */
export function createDiskObjectStorage(root: string): ObjectStorage {
  const base = path.resolve(root);
  const locate = (key: string) => {
    const target = path.resolve(base, ...assertObjectKey(key).split('/'));
    const relative = path.relative(base, target);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative))
      throw new Error('Chave de objeto inválida.');
    return { data: `${target}.bin`, meta: `${target}.meta.json` };
  };
  const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT';
  const atomic = async (file: string, content: Uint8Array | string) => {
    const temporary = `${file}.${randomUUID()}.tmp`;
    await writeFile(temporary, content, { flag: 'wx', mode: 0o600 });
    try {
      await rename(temporary, file);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  };
  async function readMeta(key: string): Promise<ObjectStat | null> {
    const { meta } = locate(key);
    try {
      const parsed = JSON.parse(await readFile(meta, 'utf8')) as { contentType?: unknown; size?: unknown };
      if (typeof parsed.contentType !== 'string' || typeof parsed.size !== 'number') return null;
      return { key, contentType: parsed.contentType, size: parsed.size };
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }
  return {
    async put(key, bytes, contentType) {
      const { data, meta } = locate(key);
      await mkdir(path.dirname(data), { recursive: true, mode: 0o700 });
      await atomic(data, bytes);
      await atomic(meta, JSON.stringify({ contentType, size: bytes.byteLength }));
    },
    async get(key): Promise<StoredObject | null> {
      const info = await readMeta(key);
      if (!info) return null;
      try {
        const bytes = new Uint8Array(await readFile(locate(key).data));
        return { ...info, size: bytes.byteLength, bytes };
      } catch (error) {
        if (missing(error)) return null;
        throw error;
      }
    },
    async delete(key) {
      const { data, meta } = locate(key);
      await rm(data, { force: true });
      await rm(meta, { force: true });
    },
    async stat(key) {
      const info = await readMeta(key);
      if (!info) return null;
      try {
        const found = await stat(locate(key).data);
        return { ...info, size: found.size };
      } catch (error) {
        if (missing(error)) return null;
        throw error;
      }
    },
  };
}

/** Implementação em memória para testes (mesma interface). */
export function createMemoryObjectStorage(): ObjectStorage & { keys(): string[] } {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  return {
    async put(key, bytes, contentType) {
      objects.set(assertObjectKey(key), { bytes: new Uint8Array(bytes), contentType });
    },
    async get(key) {
      const found = objects.get(assertObjectKey(key));
      return found ? { key, contentType: found.contentType, size: found.bytes.byteLength, bytes: new Uint8Array(found.bytes) } : null;
    },
    async delete(key) {
      objects.delete(assertObjectKey(key));
    },
    async stat(key) {
      const found = objects.get(assertObjectKey(key));
      return found ? { key, contentType: found.contentType, size: found.bytes.byteLength } : null;
    },
    keys: () => [...objects.keys()],
  };
}

/**
 * Diretório local dos arquivos privados: V1_FILES_DIR, ou ao lado do banco PGlite
 * (`<dataDir>-arquivos`). Com PostgreSQL gerenciado e sem V1_FILES_DIR: null (a G7 injeta o Supabase Storage).
 */
export function localLibraryFilesDir(
  env: Record<string, string | undefined>,
  database: { kind: string; dataDir?: string },
): string | null {
  if (env.V1_FILES_DIR) return path.resolve(env.V1_FILES_DIR);
  if (database.kind === 'pglite' && database.dataDir) return `${path.resolve(database.dataDir)}-arquivos`;
  return null;
}
