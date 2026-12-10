// Item 6 — Backup/restauração do PGlite somente com diretórios temporários (mkdtemp) e dados fictícios.
// Cópia consistente com servidor parado, SHA-256 e manifesto, restauração para destino NOVO com
// verificação de schema_version e contagens, recusa de sobrescrita sem confirmação explícita.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import type { Command } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';
import { backupPglite, hashTree, MANIFEST, parseArgs, restorePglite } from '../scripts/backup-lib.mjs';

async function sandbox() {
  const root = await realpath(tmpdir());
  const base = await mkdtemp(join(root, 'imperador-f4-backup-'));
  return {
    base,
    async dispose() {
      assert.equal(dirname(resolve(base)), root);
      assert.ok(basename(base).startsWith('imperador-f4-backup-'));
      await rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

test('backup e restauração verificados do PGlite (servidor parado), destino novo e dados preservados', async () => {
  const s = await sandbox();
  try {
    const source = join(s.base, 'dados');
    const store = await createStore({ dataDir: source, clock: () => new Date('2030-05-01T10:00:00Z') });
    const owner = store.owner.id;
    await store.execute(owner, {
      operationId: randomUUID(),
      command: { type: 'project.create', scope: 'pessoal', name: '[Fictício] Projeto do backup', outcome: 'Provar a restauração.' } as Command,
    });

    // Servidor aberto: backup recusado (bloqueio presente) e nada é criado no destino.
    await assert.rejects(backupPglite({ source, dest: join(s.base, 'aberto') }), /Encerre o servidor/);
    assert.deepEqual((await readdir(s.base)).sort(), ['dados']);
    await store.close();

    const backup = join(s.base, 'backup-1');
    const manifest = await backupPglite({ source, dest: backup, now: new Date('2030-05-01T11:00:00Z') });
    assert.equal(manifest.format, 'imperador-v1-pglite-backup');
    assert.equal(manifest.verification.schemaVersion, 60);
    assert.equal(manifest.verification.tables.projects, 1);
    assert.ok(manifest.files.every((f: { sha256: string }) => /^[0-9a-f]{64}$/.test(f.sha256)));
    assert.deepEqual(await hashTree(backup), manifest.files, 'cópia byte a byte');
    assert.deepEqual(await hashTree(source), manifest.files, 'origem intocada');
    await assert.rejects(backupPglite({ source, dest: backup }), /destino novo/);
    await assert.rejects(backupPglite({ source, dest: join(source, 'dentro') }), /um dentro do outro/);
    await assert.rejects(backupPglite({ source: 'postgres://x', dest: join(s.base, 'pg') }), /pg_dump/);

    // Restauração em destino novo, verificada, e reabertura real pela aplicação.
    const restored = join(s.base, 'restaurado');
    const result = await restorePglite({ backup, dest: restored });
    assert.equal(result.verification.schemaVersion, 60);
    assert.deepEqual(result.verification.tables, manifest.verification.tables);
    assert.equal(result.preserved, null);
    const reopened = await createStore({ dataDir: restored });
    const state = await reopened.getState(reopened.owner.id, 'pessoal');
    assert.equal(state.projects[0].name, '[Fictício] Projeto do backup');
    assert.equal(reopened.owner.id, owner, 'mesma identidade');
    await reopened.close();

    // Destino existente: recusado sem confirmação explícita; com confirmação, o anterior é preservado.
    await assert.rejects(restorePglite({ backup, dest: restored }), /confirm-overwrite/);
    await assert.rejects(restorePglite({ backup, dest: restored, confirmOverwrite: 'sim' }), /confirm-overwrite/);
    const again = await restorePglite({ backup, dest: restored, confirmOverwrite: resolve(restored), now: new Date('2030-05-02T00:00:00Z') });
    assert.ok(again.preserved && basename(again.preserved).startsWith('restaurado.pre-restore-'));
    assert.ok((await readdir(again.preserved!)).includes('postgres'), 'conteúdo anterior preservado, não apagado');
  } finally {
    await s.dispose();
  }
});

test('restauração recusa backup adulterado, manifesto inválido e caminhos perigosos', async () => {
  const s = await sandbox();
  try {
    const source = join(s.base, 'dados');
    const store = await createStore({ dataDir: source });
    await store.close();
    const backup = join(s.base, 'backup');
    const manifest = await backupPglite({ source, dest: backup, verify: false });
    assert.equal(manifest.verification, null);

    const victim = manifest.files.find((f: { size: number }) => f.size > 0)!.path as string;
    await appendFile(join(backup, ...victim.split('/')), 'x');
    await assert.rejects(restorePglite({ backup, dest: join(s.base, 'r1') }), /não confere com o manifesto/);

    const second = join(s.base, 'backup-2');
    await backupPglite({ source, dest: second, verify: false });
    await writeFile(join(second, 'extra.txt'), 'arquivo intruso [Fictício]');
    await assert.rejects(restorePglite({ backup: second, dest: join(s.base, 'r2') }), /não confere/);

    const third = join(s.base, 'backup-3');
    await mkdir(third);
    await writeFile(join(third, MANIFEST), JSON.stringify({ format: 'imperador-v1-pglite-backup', formatVersion: 1, files: [{ path: '../fora', sha256: 'a'.repeat(64) }] }));
    await assert.rejects(restorePglite({ backup: third, dest: join(s.base, 'r3') }), /entrada inválida/);
    await writeFile(join(third, MANIFEST), '{');
    await assert.rejects(restorePglite({ backup: third, dest: join(s.base, 'r3') }), /ilegível/);
    await assert.rejects(restorePglite({ backup: join(s.base, 'inexistente'), dest: join(s.base, 'r4') }), /inexistente/);
    assert.ok(!(await readdir(s.base)).some((name) => /^r\d$/.test(name)), 'nenhum destino criado em falha');
    JSON.parse(await readFile(join(second, MANIFEST), 'utf8'));
  } finally {
    await s.dispose();
  }
});

test('argumentos dos scripts: --chave valor e --chave=valor', () => {
  assert.deepEqual(parseArgs(['--source', 'a', '--dest=b', '--no-verify']), { source: 'a', dest: 'b', 'no-verify': true });
  assert.throws(() => parseArgs(['solto']), /inesperado/);
});
