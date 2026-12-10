import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, open, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createStore, type CredentialMetadata, type Store } from './store';

const execFileAsync = promisify(execFile);
const repository = fileURLToPath(new URL('../../../../', import.meta.url));
const privateRoot = resolve(repository, 'private');
// Absolute System32 paths: a GNU whoami/icacls earlier in PATH (Git Bash, MSYS) must not
// replace the Windows tools that identify the account and restrict the credential file.
const system32 = (tool: string) =>
  win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', tool);

function inside(parent: string, child: string) {
  const path = relative(parent, child);
  return path !== '' && !path.startsWith('..') && !isAbsolute(path);
}
/** CLI/test helper: writes the bearer to a protected file. Item 5 adds a human-session HTTP issue
 * (Configurações / Agentes) that shows the token once; neither path stores or logs the plain token. */
export async function provisionDotAccess({
  store,
  outputPath,
  replacesId,
}: {
  store: Store;
  outputPath: string;
  replacesId?: string;
}): Promise<CredentialMetadata> {
  const target = resolve(outputPath);
  if (inside(repository, target) && !inside(privateRoot, target))
    throw new Error(
      'A credencial deve ficar fora do repositório ou dentro da pasta private ignorada pelo Git.',
    );
  if (inside(repository, target)) {
    try {
      await execFileAsync('git', ['check-ignore', '--no-index', '--quiet', '--', target], {
        cwd: repository,
        windowsHide: true,
      });
    } catch {
      throw new Error('O destino da credencial não está protegido pelas exclusões do Git.');
    }
  }
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const file = await open(target, 'wx', 0o600);
  let registered: CredentialMetadata | undefined;
  try {
    if (process.platform === 'win32') {
      const { stdout } = await execFileAsync(system32('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], {
        windowsHide: true,
      });
      const sid = stdout.match(/S-1-\d+(?:-\d+)+/)?.[0];
      if (!sid)
        throw new Error('Não foi possível identificar a conta local para proteger a credencial.');
      try {
        await execFileAsync(system32('icacls.exe'), [target, '/inheritance:r', '/grant:r', `*${sid}:(F)`], {
          windowsHide: true,
        });
      } catch {
        throw new Error(
          'Não foi possível restringir o arquivo à conta local. Nenhuma credencial foi ativada.',
        );
      }
    }
    const token = `iv1_dot_${randomBytes(48).toString('base64url')}`;
    await file.writeFile(
      JSON.stringify({
        format: 'imperador-dot-v1',
        actorId: 'agent:dot',
        ownerId: store.owner.id,
        apiBaseUrl: `http://127.0.0.1:${process.env.V1_API_PORT ?? '8762'}/api/v1`,
        token,
      }),
      'utf8',
    );
    await file.sync();
    registered = await store.registerDotCredential(token, replacesId);
    return registered;
  } catch (error) {
    if (registered) await store.revokeDotCredential(registered.id);
    await file.close();
    await unlink(target);
    throw error;
  } finally {
    await file.close().catch(() => undefined);
  }
}

async function main() {
  const [action, ...args] = process.argv.slice(2);
  if (!['issue', 'rotate', 'revoke'].includes(action))
    throw new Error(
      'Use issue --output <arquivo>, rotate --id <credencial> --output <novo arquivo> ou revoke --id <credencial>. Execute com a API local encerrada.',
    );
  const options = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    if (!['--output', '--id'].includes(args[index]) || !args[index + 1] || options.has(args[index]))
      throw new Error('Argumentos inválidos para a credencial local.');
    options.set(args[index], args[index + 1]);
  }
  if (action !== 'issue' && !options.get('--id')) throw new Error('Informe --id da credencial.');
  if (action === 'issue' && options.has('--id'))
    throw new Error('Use rotate para substituir uma credencial.');
  if (action === 'revoke' && options.has('--output'))
    throw new Error('A revogação não gera arquivo de segredo.');
  const store = await createStore({
    dataDir: process.env.V1_DATA_DIR ?? resolve(privateRoot, 'imperador-v1-data'),
  });
  try {
    if (action === 'revoke') {
      await store.revokeDotCredential(options.get('--id')!);
      console.info('Credencial local revogada.');
    } else {
      const outputPath =
        options.get('--output') ?? resolve(privateRoot, 'imperador-v1-dot', 'credential.json');
      const credential = await provisionDotAccess({
        store,
        outputPath,
        replacesId: action === 'rotate' ? options.get('--id') : undefined,
      });
      console.info(
        `Credencial ${credential.id} ativada. Segredo gravado somente no arquivo privado solicitado.`,
      );
    }
  } finally {
    await store.close();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Falha ao gerir a credencial local.');
    process.exitCode = 1;
  });
}
