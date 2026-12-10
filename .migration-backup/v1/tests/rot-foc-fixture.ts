// ROT/FOC — banco temporário com as migrações 049 e 050 aplicadas mesmo antes de o coordenador registrá-las em store.ts.
// Abre o store (migrações registradas), fecha, aplica os arquivos SQL (idempotentes) e restaura a versão registrada.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { TestContext } from 'node:test';
import { createStore } from '../apps/api/src/store';

const FILES = ['049_rot_rotina_flexivel.sql', '050_foc_sessao_motor.sql'];

/** Prepara um diretório de dados novo (já existente e vazio) e devolve o store aberto. */
export async function rotFocStoreAt(directory: string, clock: () => Date) {
  await (await createStore({ dataDir: directory, clock })).close();
  const pg = await PGlite.create(join(directory, 'postgres'), { relaxedDurability: false });
  const registered = (await pg.query<{ version: number }>('SELECT version FROM schema_version WHERE singleton=true')).rows[0]!.version;
  for (const file of FILES) {
    try {
      await pg.exec(await readFile(new URL(`../database/${file}`, import.meta.url), 'utf8'));
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') continue;
      throw error;
    }
  }
  await pg.query('UPDATE schema_version SET version=$1 WHERE singleton=true', [registered]);
  await pg.close();
  return createStore({ dataDir: directory, clock });
}
export async function rotFocStore(t: TestContext, prefix: string, now: string | (() => Date)) {
  const directory = await mkdtemp(join(tmpdir(), `imperador-${prefix}-`));
  const store = await rotFocStoreAt(directory, typeof now === 'string' ? () => new Date(now) : now);
  t.after(async () => {
    await store.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep) && basename(directory).startsWith(`imperador-${prefix}-`));
    await rm(directory, { recursive: true, force: true });
  });
  return { store, owner: store.owner.id, directory };
}
import assert from 'node:assert/strict';
