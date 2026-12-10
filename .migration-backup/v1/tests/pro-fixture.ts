// Apoio dos testes bib-*/pro-*: banco temporário com as migrações 036–042 aplicadas à mão (store.ts ainda não as registra).
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Command } from '@imperador/contracts';
import { createStore } from '../apps/api/src/store';

export async function fixture(t: TestContext, prefix: string) {
  const directory = await mkdtemp(join(tmpdir(), `imperador-${prefix}-`));
  const clock = () => new Date('2030-03-04T12:00:00Z');
  await (await createStore({ dataDir: directory, clock })).close();
  const files = (await readdir(new URL('../database/', import.meta.url))).filter((n) => /^0(3[6-9]|4[0-5])_.*\.sql$/.test(n)).sort();
  const raw = await PGlite.create(join(directory, 'postgres'));
  // Aplica só as migrações ainda não registradas em store.ts (o coordenador as registra na integração).
  const current = (await raw.query<{ version: number }>('SELECT version FROM schema_version WHERE singleton = true')).rows[0].version;
  for (const file of files.filter((name) => Number(name.slice(0, 3)) > current))
    await raw.exec((await readFile(new URL(`../database/${file}`, import.meta.url), 'utf8')).replace(/UPDATE schema_version[^;]*;/g, ''));
  await raw.close();
  const store = await createStore({ dataDir: directory, clock });
  t.after(async () => {
    await store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const owner = store.owner.id;
  const run = (command: unknown) => store.execute(owner, { operationId: randomUUID(), command: command as Command });
  const state = () => store.getState(owner, 'pessoal');
  return { run, state, store, owner };
}

