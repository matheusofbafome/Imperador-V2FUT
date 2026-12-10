import { readdir, readFile } from 'node:fs/promises';
import type { PGlite } from '@electric-sql/pglite';

/** Applies every migration in order: the product always runs on the latest schema. */
export async function applyCurrentSchema(db: PGlite) {
  const dir = new URL('../database/', import.meta.url);
  for (const file of (await readdir(dir)).filter((x) => /^\d{3}_.*\.sql$/.test(x)).sort())
    await db.exec(await readFile(new URL(file, dir), 'utf8'));
}
