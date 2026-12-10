import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
// Item 6: o servidor de desenvolvimento é exclusivamente local (Vite + loopback).
if (process.env.V1_MODE && process.env.V1_MODE !== 'local') {
  console.error('npm run dev é somente local. O modo hospedado segue docs/Hospedagem.md (build estático + proxy TLS).');
  process.exit(1);
}
const env = {
  ...process.env,
  V1_WEB_ORIGIN: `http://127.0.0.1:${process.env.V1_WEB_PORT || 8761}`,
};
const api = spawn(process.execPath, ['--import', 'tsx', 'apps/api/src/server.ts'], {
  cwd: root,
  env,
  stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  windowsHide: true,
});
let web;
api.on('message', (message) => {
  if (message?.type !== 'ready' || web || stopping) return;
  web = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js')], {
    cwd: path.join(root, 'apps/web'),
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
    windowsHide: true,
  });
  web.on('error', (error) => {
    console.error(error.message);
    stop(1);
  });
  web.on('exit', (code) => {
    if (!stopping) stop(code || 1);
  });
});
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  web?.kill();
  if (api.connected) api.send({ type: 'shutdown' });
  else api.kill();
  const timeout = setTimeout(() => {
    api.kill();
    process.exit(code);
  }, 8000);
  api.once('exit', () => {
    clearTimeout(timeout);
    process.exit(code);
  });
  if (api.exitCode !== null) {
    clearTimeout(timeout);
    process.exit(code);
  }
}
api.on('error', (error) => {
  console.error(error.message);
  stop(1);
});
api.on('exit', (code) => {
  if (!stopping) stop(code || 1);
});
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
process.on('message', (message) => {
  if (message?.type === 'shutdown') stop();
});
