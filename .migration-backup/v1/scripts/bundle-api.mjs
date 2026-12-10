// G7 — Pré-empacota a Function Node do Vercel (api/index.ts → api/index.js) para resolver os
// imports sem extensão do monorepo (moduleResolution: bundler), que o nft do Vercel não rastreia.
// Pacotes com carregamento próprio (WASM/worker/dynamic require) ficam externos e são rastreados
// pelo Vercel a partir do node_modules.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));

await build({
  entryPoints: [path.join(root, 'api', 'index.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  outfile: path.join(root, 'api', 'index.js'),
  // Não empacotar: WASM do PGlite, driver pg (dynamic requires) e o worker do pdfjs.
  external: [
    '@electric-sql/pglite',
    '@electric-sql/pglite/*',
    '@electric-sql/pg-protocol',
    '@electric-sql/pg-protocol/*',
    'pg',
    'pg-native',
    'pg-query-stream',
    'pdfjs-dist',
    'pdfjs-dist/*',
  ],
  logLevel: 'info',
});
console.log('Function V1 empacotada em api/index.js');

// Ponte MCP (Function separada, sem PGlite/pg): /api/mcp.
await build({
  entryPoints: [path.join(root, 'api', 'mcp.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  outfile: path.join(root, 'api', 'mcp.js'),
  logLevel: 'info',
});
console.log('Function MCP empacotada em api/mcp.js');
