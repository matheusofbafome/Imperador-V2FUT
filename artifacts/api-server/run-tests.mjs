import { readdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const dir = path.dirname(fileURLToPath(import.meta.url));
const testsDir = path.join(dir, 'tests');
const outDir = path.join(dir, '.test-dist');

const entries = (await readdir(testsDir))
  .filter((f) => f.endsWith('.test.ts'))
  .sort()
  .map((f) => path.join(testsDir, f));

if (entries.length === 0) {
  console.log('No test files found.');
  process.exit(0);
}

await rm(outDir, { recursive: true, force: true });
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
  const run = spawnSync(process.execPath, ['--test', ...built], { stdio: 'inherit' });
  process.exitCode = run.status ?? 1;
} finally {
  await rm(outDir, { recursive: true, force: true });
}
