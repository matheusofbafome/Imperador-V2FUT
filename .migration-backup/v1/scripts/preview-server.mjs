// Prévia local da produção: serve apps/web/dist e faz proxy de /api e /internal para a API local.
// Uso: node scripts/preview-server.mjs  (lê V1_WEB_PORT e V1_API_PORT)
import { createServer, request as proxyRequest } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const distDir = join(root, 'apps/web/dist');
const webPort = Number(process.env.V1_WEB_PORT || 8781);
const apiPort = Number(process.env.V1_API_PORT || 8782);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

const server = createServer((req, res) => {
  const pathname = (req.url || '/').split('?')[0];
  if (pathname.startsWith('/api/') || pathname.startsWith('/internal/')) {
    const proxy = proxyRequest(
      { host: '127.0.0.1', port: apiPort, path: req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${apiPort}` } },
      (pres) => {
        res.writeHead(pres.statusCode || 502, pres.headers);
        pres.pipe(res);
      },
    );
    proxy.on('error', () => {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('API indisponível');
    });
    req.pipe(proxy);
    return;
  }
  let file = decodeURIComponent(pathname.replace(/^\/+/, '')) || 'index.html';
  let full = join(distDir, normalize(file));
  if (!existsSync(full) || statSync(full).isDirectory()) full = join(distDir, 'index.html');
  const type = MIME[extname(full).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
  createReadStream(full).pipe(res);
});

server.listen(webPort, '127.0.0.1', () => {
  console.log(`Prévia de produção em http://127.0.0.1:${webPort} (API em ${apiPort})`);
});
