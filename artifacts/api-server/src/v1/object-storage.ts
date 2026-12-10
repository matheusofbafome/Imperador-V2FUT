/**
 * Interface mínima de armazenamento de objetos privados (rodada 2, G3 ↔ G7).
 *
 * - G3 fornece a implementação em disco (`library-files-storage.ts`) usada localmente.
 * - G7 fornece a implementação Supabase Storage contra esta MESMA assinatura.
 * - Chaves são opacas (ex.: `biblioteca/<uuid>`), geradas pelo servidor; nunca o nome original
 *   do arquivo. Formato aceito: segmentos `[a-z0-9-]` separados por `/`, sem `..`.
 * - A integridade (SHA-256), o dono e o âmbito ficam no banco; o armazenamento só guarda bytes.
 *
 * Não mude esta assinatura sem registrar em ORQUESTRACAO.md (G3 e G7 dependem dela).
 */

export interface ObjectStat {
  key: string;
  size: number;
  contentType: string;
}

export interface StoredObject extends ObjectStat {
  bytes: Uint8Array;
}

export interface ObjectStorage {
  /** Grava (ou substitui) o objeto. */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Lê o objeto; `null` quando não existe. */
  get(key: string): Promise<StoredObject | null>;
  /** Remove o objeto; não falha quando já não existe. */
  delete(key: string): Promise<void>;
  /** Metadados sem ler o conteúdo; `null` quando não existe. */
  stat(key: string): Promise<ObjectStat | null>;
}

const OBJECT_KEY = /^[a-z0-9][a-z0-9-]{0,62}(\/[a-z0-9][a-z0-9-]{0,62}){0,4}$/;

/** Valida uma chave opaca; lança erro para chaves fora do formato (defesa contra path traversal). */
export function assertObjectKey(key: string): string {
  if (typeof key !== 'string' || !OBJECT_KEY.test(key)) {
    throw new Error('Chave de objeto inválida.');
  }
  return key;
}
