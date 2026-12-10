// ARQ-07: backup — retenção configurável e manifesto cifrado (AES-256-GCM), com restauração da versão
// cifrada. Somente diretórios temporários (mkdtemp) e dados fictícios.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, realpath, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Command } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';
import {
  backupPglite,
  ENCRYPTED_MANIFEST,
  MANIFEST,
  openManifest,
  pruneBackups,
  readManifest,
  restorePglite,
  sealManifest,
} from '../scripts/backup-lib.mjs';

const KEY = 'a'.repeat(64);

async function sandbox() {
  const base = await mkdtemp(join(await realpath(tmpdir()), 'imperador-arq07-'));
  return {
    base,
    async dispose() {
      await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

test('manifesto cifrado: backup cifrado, leitura exige chave, restauração íntegra', async () => {
  const s = await sandbox();
  try {
    const source = join(s.base, 'dados');
    const store = await createStore({ dataDir: source, clock: () => new Date('2030-05-01T10:00:00Z') });
    await store.execute(store.owner.id, {
      operationId: randomUUID(),
      command: { type: 'project.create', scope: 'pessoal', name: '[Fictício] Cifrado', outcome: 'Cifrar o backup.' } as Command,
    });
    await store.close();

    const backup = join(s.base, 'backup-cifrado');
    const manifest = await backupPglite({ source, dest: backup, encryptKey: KEY });
    assert.equal(manifest.verification.schemaVersion, 60);
    assert.ok(!(await readdir(backup)).includes(MANIFEST), 'manifesto simples não é gravado');
    assert.ok((await readdir(backup)).includes(ENCRYPTED_MANIFEST));

    // Sem chave: recusa clara. Com chave: lê e confere.
    await assert.rejects(readManifest(backup), /cifrado/);
    assert.equal((await readManifest(backup, KEY)).format, 'imperador-v1-pglite-backup');

    const restored = join(s.base, 'restaurado');
    const result = await restorePglite({ backup, dest: restored, encryptKey: KEY });
    assert.equal(result.verification.schemaVersion, 60);
    const reopened = await createStore({ dataDir: restored });
    assert.equal((await reopened.getState(reopened.owner.id, 'pessoal')).projects[0].name, '[Fictício] Cifrado');
    await reopened.close();
  } finally {
    await s.dispose();
  }
});

test('sealManifest/openManifest: ida e volta e rejeição de chave errada', () => {
  const sealed = sealManifest('{"format":"imperador-v1-pglite-backup"}', KEY);
  assert.ok(sealed.startsWith('v1.'));
  assert.equal(openManifest(sealed, KEY), '{"format":"imperador-v1-pglite-backup"}');
  assert.throws(() => sealManifest('x', 'curta'), /Chave de criptografia inválida/);
  assert.throws(() => openManifest(sealed, 'b'.repeat(64)));
});

test('pruneBackups: mantém os N mais recentes e nunca apaga diretório sem manifesto', async () => {
  const s = await sandbox();
  try {
    const source = join(s.base, 'dados');
    const store = await createStore({ dataDir: source });
    await store.close();

    const root = join(s.base, 'backups');
    const made: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const dest = join(root, `bk-${i}`);
      const manifest = await backupPglite({ source, dest, now: new Date(`2030-05-0${i + 1}T10:00:00Z`), verify: false });
      made.push(manifest.createdAt);
    }
    // Diretório alheio, sem manifesto: nunca deve ser apagado.
    const foreign = join(root, 'nao-e-backup');
    await mkdir(foreign);
    await writeFile(join(foreign, 'nota.txt'), 'x');

    const result = await pruneBackups(root, 2);
    assert.equal(result.kept, 2);
    assert.equal(result.removed, 1);
    const remaining = (await readdir(root)).sort();
    assert.deepEqual(remaining, ['bk-1', 'bk-2', 'nao-e-backup'], 'os dois mais novos ficam; a pasta alheia é preservada');
  } finally {
    await s.dispose();
  }
});
