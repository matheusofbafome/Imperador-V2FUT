import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const dir = path.dirname(fileURLToPath(import.meta.url));
const testsDir = path.join(dir, 'tests');
const available = (await readdir(testsDir))
  .filter((f) => f.endsWith('.test.ts'))
  .sort();
// Optional exact file names make isolated regression checks reproducible without rebuilding every suite.
const requested = process.argv.slice(2);
for (const name of requested) {
  if (!available.includes(name)) throw new Error(`Unknown test file: ${name}`);
}
const entries = (requested.length ? [...new Set(requested)] : available).map((f) => path.join(testsDir, f));

if (entries.length === 0) {
  console.log('No test files found.');
  process.exit(0);
}

const outputRoot = path.join(dir, '.test-dist');
await mkdir(outputRoot, { recursive: true });
// Only this invocation's generated directory is removed; independent checks cannot erase each other.
const outDir = await mkdtemp(path.join(outputRoot, 'run-'));
try {
  await build({
    entryPoints: entries,
    platform: 'node',
    bundle: true,
    format: 'esm',
    outdir: outDir,
    outExtension: { '.js': '.mjs' },
    sourcemap: 'inline',
    external: ['@electric-sql/pglite', 'pg', 'pdfjs-dist', 'pino', 'pino-pretty', 'thread-stream'],
  });
  const built = entries.map((e) => path.join(outDir, path.basename(e).replace(/\.ts$/, '.mjs')));
  // PGlite instances are memory-intensive; keep the complete suite bounded on a desktop.
  const concurrency = process.env.IMPERADOR_TEST_CONCURRENCY || '2';
  if (!/^[1-4]$/.test(concurrency)) throw new Error('IMPERADOR_TEST_CONCURRENCY must be 1..4.');
  const run = spawnSync(process.execPath, ['--test', `--test-concurrency=${concurrency}`, ...built], { stdio: 'inherit' });
  process.exitCode = run.status ?? 1;
} finally {
  await rm(outDir, { recursive: true, force: true });
}
