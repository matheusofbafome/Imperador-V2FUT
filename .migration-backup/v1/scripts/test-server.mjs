import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dataDir = await mkdtemp(join(tmpdir(), 'imperador-v1-browser-'));
const webPort = process.env.V1_WEB_PORT || '8871';
const apiPort = process.env.V1_API_PORT || '8872';
const testEnv = { ...process.env };
delete testEnv.DATABASE_URL;
const child = spawn(process.execPath, ['scripts/dev.mjs'], {
  cwd: root,
  windowsHide: true,
  env: {
    ...testEnv,
    V1_MODE: 'local',
    V1_DATA_DIR: dataDir,
    V1_WEB_PORT: webPort,
    V1_API_PORT: apiPort,
  },
  stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
});
function stop() {
  if (child.connected) child.send({ type: 'shutdown' });
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code || 0));
