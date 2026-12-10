// G5 — Pré-carregamento do harness pg (usado por scripts/test-pg.mjs com `--import`).
// Toda abertura "PGlite local" das suítes (createStore({ dataDir })) passa a usar o driver `pg` REAL,
// por TCP, contra um PGlite em memória por diretório (roteador em 8781–8785). O roteador só sobe na
// primeira abertura: o processo coordenador do `node --test` não ocupa porta.
import { setPgliteRedirectForTests } from '../../apps/api/src/db-driver';
import { startPgRouter, type PgRouterHandle } from './harness';

if (process.env.IMPERADOR_PG_HARNESS === '1') {
  let router: Promise<PgRouterHandle> | undefined;
  setPgliteRedirectForTests(async (dataDir) => {
    router ??= startPgRouter();
    return (await router).acquire(dataDir);
  });
}
