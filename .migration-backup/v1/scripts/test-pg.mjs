// G5 — Executa suítes pelo protocolo PostgreSQL REAL (driver `pg` → TCP loopback → pglite-socket → PGlite
// em memória). Nada de servidor oficial, nada de private/, nenhuma rede externa.
//
//   node scripts/test-pg.mjs                 # harness direto + conjunto representativo, uma suíte por vez
//   node scripts/test-pg.mjs --only tests/f1-projetos.test.ts [outra.test.ts ...]
//   node scripts/test-pg.mjs --list          # mostra o conjunto padrão
//
// Cada suíte roda num processo próprio, em sequência (memória limitada). Nas suítes comuns, toda abertura
// createStore({ dataDir }) é redirecionada (tests/pg/preload.ts) para um banco próprio no roteador
// (porta 8781–8785). Suítes que testam o bloqueio por ARQUIVO ou copiam o diretório do PGlite (backup)
// não fazem sentido aqui e ficam de fora.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Suítes que exercitam store/HTTP com idempotência, conflito, concorrência e rollback. */
export const DEFAULT_SUITES = [
  'tests/pg/g5-pg-store.test.ts',
  'tests/domain-api.test.ts',
  'tests/standalone-tasks.test.ts',
  'tests/f1-projetos.test.ts',
  'tests/f1-http.test.ts',
  'tests/followups.test.ts',
  'tests/task-planning.test.ts',
  'tests/finance.test.ts',
  'tests/f3-finance.test.ts',
  'tests/health.test.ts',
  'tests/focus.test.ts',
  'tests/routine.test.ts',
  'tests/studies.test.ts',
  'tests/knowledge.test.ts',
  'tests/day-plan.test.ts',
  'tests/f4-hosted-auth.test.ts',
  'tests/adversarial.test.ts',
  'tests/g5-security.test.ts',
];

/**
 * Casos que montam à mão um diretório PGlite com schema antigo (evolução N→M) ou testam o bloqueio por
 * arquivo, ou que abrem o PGlite do diretório diretamente (sem a store): dependem do formato em disco
 * do PGlite, não do driver. Ficam de fora do harness pg.
 */
export const SKIP_PATTERN = '(evolu|Evolu|bloqueio por arquivo|segunda instância|recusa abertura simultânea|PostgreSQL impede vínculos cruzados|break-glass)';

const args = process.argv.slice(2);
if (args.includes('--list')) {
  console.log(DEFAULT_SUITES.join('\n'));
  process.exit(0);
}
const only = args.indexOf('--only');
const suites = only >= 0 ? args.slice(only + 1) : DEFAULT_SUITES;
const missing = suites.filter((file) => !existsSync(resolve(root, file)));
if (missing.length) {
  console.error(`Suíte inexistente: ${missing.join(', ')}`);
  process.exit(2);
}

const results = [];
for (const file of suites) {
  const direct = file.replace(/\\/g, '/').startsWith('tests/pg/');
  const started = Date.now();
  const run = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      ...(direct ? [] : ['--import', './tests/pg/preload.ts']),
      '--test',
      '--test-concurrency=1',
      '--test-reporter=dot',
      ...(direct ? [] : [`--test-skip-pattern=${SKIP_PATTERN}`]),
      file,
    ],
    {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, IMPERADOR_PG_HARNESS: direct ? '0' : '1', V1_MODE: 'local', DATABASE_URL: '' },
    },
  );
  results.push({ file, ok: run.status === 0, seconds: Math.round((Date.now() - started) / 1000) });
  console.log(`${run.status === 0 ? 'ok  ' : 'FALHA'} ${file} (${results.at(-1).seconds}s)`);
}
const failed = results.filter((r) => !r.ok);
console.log(`\nHarness pg: ${results.length - failed.length}/${results.length} suítes aprovadas.`);
if (failed.length) {
  console.log(`Falharam: ${failed.map((r) => r.file).join(', ')}`);
  process.exit(1);
}
