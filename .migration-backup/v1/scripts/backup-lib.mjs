// Item 6 — Biblioteca de backup/restauração do PGlite (usada por backup.mjs, restore.mjs e testes).
// Regras: origem somente leitura e com servidor parado (sem .imperador-v1.lock); destino sempre NOVO;
// SHA-256 por arquivo e manifesto; verificação real abrindo uma cópia descartável (schema_version e
// contagens por tabela); nada é apagado. PostgreSQL gerenciado: pg_dump/pg_restore (docs/Hospedagem.md).
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const MANIFEST = 'imperador-backup-manifest.json';
export const ENCRYPTED_MANIFEST = 'imperador-backup-manifest.json.enc';
export const FORMAT = 'imperador-v1-pglite-backup';
export const LOCK_FILE = '.imperador-v1.lock';
// G5: acompanha a última migração registrada no store (030). O ensaio g5-restore falhava com 25.
export const SUPPORTED_SCHEMA_MAX = 60;

export class BackupError extends Error {}

// ARQ-07: criptografia do manifesto (AES-256-GCM). Protege a lista de arquivos e os hashes e torna o
// backup inviolável (tag de autenticação). A chave é 32 bytes em hexadecimal (nunca um segredo no repo).
function parseEncryptKey(keyHex) {
  if (typeof keyHex !== 'string' || !/^[0-9a-f]{64}$/i.test(keyHex))
    throw new BackupError('Chave de criptografia inválida: informe 32 bytes em hexadecimal (64 caracteres).');
  return Buffer.from(keyHex, 'hex');
}
export function sealManifest(plain, keyHex) {
  const key = parseEncryptKey(keyHex);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}`;
}
export function openManifest(sealed, keyHex) {
  if (typeof sealed !== 'string' || !sealed.startsWith('v1.'))
    throw new BackupError('Manifesto cifrado em formato desconhecido.');
  const key = parseEncryptKey(keyHex);
  const raw = Buffer.from(sealed.slice(3), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

const inside = (parent, child) => {
  const path = relative(parent, child);
  return path === '' || (!path.startsWith('..') && !isAbsolute(path));
};

export function sha256File(path) {
  return new Promise((done, fail) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', fail)
      .on('end', () => done(hash.digest('hex')));
  });
}

/** Lista arquivos (caminhos relativos com "/") ignorando o bloqueio e o manifesto. */
export async function listFiles(root) {
  const out = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new BackupError(`Link simbólico não suportado no backup: ${relative(root, full)}`);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) {
        const rel = relative(root, full).split(sep).join('/');
        if (rel !== LOCK_FILE && rel !== MANIFEST && rel !== ENCRYPTED_MANIFEST) out.push(rel);
      }
    }
  }
  await walk(root);
  return out.sort();
}

/** Diretórios (inclusive vazios: o PostgreSQL exige pg_tblspc, pg_twophase etc.). */
export async function listDirectories(root) {
  const out = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true }))
      if (entry.isDirectory()) {
        const full = join(dir, entry.name);
        out.push(relative(root, full).split(sep).join('/'));
        await walk(full);
      }
  }
  await walk(root);
  return out.sort();
}

export async function hashTree(root) {
  const files = [];
  for (const path of await listFiles(root)) {
    const full = join(root, ...path.split('/'));
    files.push({ path, size: (await stat(full)).size, sha256: await sha256File(full) });
  }
  return files;
}

async function exists(path) {
  return stat(path).then(
    () => true,
    () => false,
  );
}

async function isEmptyOrMissing(path) {
  if (!(await exists(path))) return true;
  return (await readdir(path)).length === 0;
}

/** Abre uma cópia descartável com PGlite e lê schema_version e contagens por tabela. */
/**
 * @param {string} dataDir
 * @returns {Promise<{ schemaVersion: number | null, tables: Record<string, number> }>}
 */
export async function inspectPglite(dataDir, { scratch = true } = {}) {
  const { PGlite } = await import('@electric-sql/pglite');
  let target = dataDir;
  let temp;
  if (scratch) {
    temp = await mkdtemp(join(await realpath(tmpdir()), 'imperador-inspect-'));
    target = join(temp, 'copy');
    await cp(dataDir, target, { recursive: true, filter: (src) => !src.endsWith(LOCK_FILE) });
  }
  const db = await PGlite.create(join(target, 'postgres'));
  try {
    const version = await db.query('SELECT version FROM schema_version WHERE singleton = true');
    const tables = await db.query(
      "SELECT table_name AS name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name",
    );
    /** @type {Record<string, number>} */
    const counts = {};
    for (const { name } of tables.rows) {
      if (!/^[a-z_][a-z0-9_]*$/.test(name)) continue;
      counts[name] = (await db.query(`SELECT count(*)::integer AS n FROM "${name}"`)).rows[0].n;
    }
    return { schemaVersion: version.rows[0]?.version ?? null, tables: counts };
  } finally {
    await db.close();
    if (temp) await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/**
 * Backup consistente de um diretório PGlite fechado para um destino NOVO.
 * @param {{ source: string, dest: string, verify?: boolean, now?: Date, encryptKey?: string }} options
 * @returns {Promise<any>} manifesto gravado
 */
export async function backupPglite({ source, dest, verify = true, now = new Date(), encryptKey }) {
  if (!source || !dest) throw new BackupError('Informe --source (diretório PGlite) e --dest (destino novo).');
  if (/^[a-z]+:\/\//i.test(source))
    throw new BackupError('Origem PostgreSQL: use pg_dump conforme docs/Hospedagem.md (este script cobre o PGlite).');
  const src = await realpath(resolve(source)).catch(() => {
    throw new BackupError('Diretório de origem inexistente.');
  });
  const target = resolve(dest);
  if (inside(src, target) || inside(target, src)) throw new BackupError('Origem e destino não podem estar um dentro do outro.');
  if (!(await exists(join(src, 'postgres')))) throw new BackupError('A origem não parece um diretório de dados da V1 (falta postgres/).');
  if (await exists(join(src, LOCK_FILE)))
    throw new BackupError(
      'A origem está aberta (bloqueio .imperador-v1.lock presente). Encerre o servidor antes do backup; não remova o bloqueio de uma instância ativa.',
    );
  if (!(await isEmptyOrMissing(target))) throw new BackupError('O destino já existe e não está vazio. O backup só grava em destino novo.');

  const before = await hashTree(src);
  const directories = await listDirectories(src);
  await mkdir(target, { recursive: true });
  for (const dir of directories) await mkdir(join(target, ...dir.split('/')), { recursive: true });
  for (const file of before) {
    const to = join(target, ...file.path.split('/'));
    await mkdir(dirname(to), { recursive: true });
    await copyFile(join(src, ...file.path.split('/')), to);
  }
  const after = await hashTree(src);
  if (JSON.stringify(after) !== JSON.stringify(before) || (await exists(join(src, LOCK_FILE))))
    throw new BackupError('A origem mudou durante a cópia (servidor ativo?). O destino ficou incompleto e não deve ser usado.');
  const copied = await hashTree(target);
  if (JSON.stringify(copied) !== JSON.stringify(before) || JSON.stringify(await listDirectories(target)) !== JSON.stringify(directories))
    throw new BackupError('Falha na verificação dos hashes da cópia.');
  const verification = verify ? await inspectPglite(target, { scratch: true }) : null;
  if (verify && (verification.schemaVersion === null || verification.schemaVersion > SUPPORTED_SCHEMA_MAX))
    throw new BackupError('Versão de schema ausente ou não suportada na cópia.');
  const manifest = {
    format: FORMAT,
    formatVersion: 1,
    createdAt: now.toISOString(),
    kind: 'pglite',
    directories,
    files: before,
    totals: { files: before.length, bytes: before.reduce((n, f) => n + f.size, 0) },
    verification,
  };
  await writeFile(join(target, encryptKey ? ENCRYPTED_MANIFEST : MANIFEST), encryptKey ? sealManifest(JSON.stringify(manifest), encryptKey) : `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
  return manifest;
}

export async function readManifest(backupDir, encryptKey) {
  let manifest;
  const encrypted = await exists(join(backupDir, ENCRYPTED_MANIFEST));
  if (encrypted) {
    if (!encryptKey) throw new BackupError('Este backup está cifrado; informe --encrypt-key para restaurá-lo.');
    try {
      manifest = JSON.parse(openManifest(await readFile(join(backupDir, ENCRYPTED_MANIFEST), 'utf8'), encryptKey));
    } catch (error) {
      if (error instanceof BackupError) throw error;
      throw new BackupError('Manifesto cifrado ilegível (chave incorreta?).');
    }
  } else {
    try {
      manifest = JSON.parse(await readFile(join(backupDir, MANIFEST), 'utf8'));
    } catch {
      throw new BackupError('Manifesto do backup ausente ou ilegível.');
    }
  }
  if (manifest.format !== FORMAT || manifest.formatVersion !== 1 || !Array.isArray(manifest.files) || !Array.isArray(manifest.directories ?? []))
    throw new BackupError('Manifesto em formato desconhecido.');
  for (const f of manifest.files)
    if (typeof f.path !== 'string' || f.path.includes('..') || f.path.startsWith('/') || /^[A-Za-z]:/.test(f.path) || !/^[0-9a-f]{64}$/.test(f.sha256))
      throw new BackupError('Manifesto com entrada inválida.');
  manifest.directories ??= [];
  for (const d of manifest.directories)
    if (typeof d !== 'string' || d.split('/').includes('..') || d.startsWith('/') || /^[A-Za-z]:/.test(d))
      throw new BackupError('Manifesto com entrada inválida.');
  return manifest;
}

/**
 * Restaura para destino NOVO. Destino existente e não vazio só com confirmOverwrite igual ao caminho
 * absoluto do destino; nesse caso o conteúdo anterior é RENOMEADO (preservado), nunca apagado.
 */
/**
 * @param {{ backup: string, dest: string, confirmOverwrite?: string, now?: Date, encryptKey?: string }} options
 * @returns {Promise<{ manifest: any, verification: { schemaVersion: number | null, tables: Record<string, number> }, preserved: string | null, files: number }>}
 */
export async function restorePglite({ backup, dest, confirmOverwrite, now = new Date(), encryptKey }) {
  if (!backup || !dest) throw new BackupError('Informe --backup (diretório do backup) e --dest (destino novo).');
  const from = await realpath(resolve(backup)).catch(() => {
    throw new BackupError('Diretório do backup inexistente.');
  });
  const target = resolve(dest);
  if (inside(from, target) || inside(target, from)) throw new BackupError('Backup e destino não podem estar um dentro do outro.');
  const manifest = await readManifest(from, encryptKey);
  const actual = await hashTree(from);
  if (JSON.stringify(actual) !== JSON.stringify(manifest.files) || JSON.stringify(await listDirectories(from)) !== JSON.stringify(manifest.directories))
    throw new BackupError('O backup não confere com o manifesto (arquivo alterado, ausente ou extra). Restauração interrompida.');
  let preserved = null;
  if (!(await isEmptyOrMissing(target))) {
    if (confirmOverwrite !== target)
      throw new BackupError(
        `O destino já existe e não está vazio. Restaure para um destino novo ou confirme com --confirm-overwrite "${target}" (o conteúdo atual será renomeado, nunca apagado).`,
      );
    if (await exists(join(target, LOCK_FILE)))
      throw new BackupError('O destino está aberto por um servidor (bloqueio presente). Encerre-o antes.');
    preserved = `${target}.pre-restore-${now.toISOString().replace(/[:.]/g, '-')}`;
    await rename(target, preserved);
  }
  await mkdir(target, { recursive: true });
  for (const dir of manifest.directories) await mkdir(join(target, ...dir.split('/')), { recursive: true });
  for (const file of manifest.files) {
    const to = join(target, ...file.path.split('/'));
    await mkdir(dirname(to), { recursive: true });
    await copyFile(join(from, ...file.path.split('/')), to);
  }
  const restored = await hashTree(target);
  if (JSON.stringify(restored) !== JSON.stringify(manifest.files))
    throw new BackupError('Falha na verificação dos hashes do destino restaurado.');
  // Verificação real numa cópia descartável: o destino permanece byte a byte igual ao backup.
  const verification = await inspectPglite(target, { scratch: true });
  if (verification.schemaVersion === null || verification.schemaVersion < 1 || verification.schemaVersion > SUPPORTED_SCHEMA_MAX)
    throw new BackupError('schema_version ausente ou não suportada pelo aplicativo no destino restaurado.');
  if (manifest.verification) {
    if (manifest.verification.schemaVersion !== verification.schemaVersion)
      throw new BackupError('schema_version restaurada difere da registrada no manifesto.');
    if (JSON.stringify(manifest.verification.tables) !== JSON.stringify(verification.tables))
      throw new BackupError('Contagens por tabela diferem das registradas no manifesto.');
  }
  return { manifest, verification, preserved, files: restored.length };
}

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) throw new BackupError(`Argumento inesperado: ${arg}`);
    const [key, inline] = arg.slice(2).split('=', 2);
    if (inline !== undefined) out[key] = inline;
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) out[key] = argv[++i];
    else out[key] = true;
  }
  return out;
}

/** ARQ-07: lê a data de criação de um backup (manifesto simples ou cifrado), ou null se inválido. */
async function backupCreatedAt(dir, encryptKey) {
  try {
    const manifest = await readManifest(dir, encryptKey);
    const at = Date.parse(manifest.createdAt);
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

/**
 * ARQ-07 — retenção configurável: mantém os `retain` backups mais recentes em `root` e remove os mais
 * antigos. Só remove diretórios que contenham um manifesto válido (nunca apaga pastas alheias).
 * @param {string} root
 * @param {number} retain
 * @param {{ encryptKey?: string, now?: Date }} [options]
 */
export async function pruneBackups(root, retain, { encryptKey, now = new Date() } = {}) {
  if (!Number.isInteger(retain) || retain < 1) throw new BackupError('Informe uma retenção inteira maior que zero.');
  const base = await realpath(resolve(root)).catch(() => {
    throw new BackupError('Diretório raiz de backups inexistente.');
  });
  const candidates = [];
  for (const entry of await readdir(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(base, entry.name);
    const at = await backupCreatedAt(dir, encryptKey);
    if (at !== null) candidates.push({ dir, at });
  }
  candidates.sort((a, b) => b.at - a.at);
  let removed = 0;
  for (const { dir } of candidates.slice(retain)) {
    const rel = relative(base, dir);
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) continue;
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    removed += 1;
  }
  return { kept: Math.min(candidates.length, retain), removed };
}
