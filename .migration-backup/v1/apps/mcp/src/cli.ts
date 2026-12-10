// Ponte MCP — entrada local: sobe o servidor Streamable HTTP em http://127.0.0.1:8763 (MCP_PORT).
// Uso: npm run mcp:local  (na raiz de v1/)  ou  tsx apps/mcp/src/cli.ts
import { createServer, type Server } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createBridge, createLocalRequestHandler, type Bridge } from './server';

export interface StartedBridge {
  httpServer: Server;
  bridge: Bridge;
  port: number;
}

export function startServer(port = Number(process.env.MCP_PORT ?? 8763), host = '127.0.0.1'): Promise<StartedBridge> {
  return createBridge().then((bridge) => {
    const httpServer = createServer(createLocalRequestHandler(bridge));
    return new Promise<StartedBridge>((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, host, () => {
        const address = httpServer.address();
        const actualPort = typeof address === 'object' && address ? address.port : port;
        resolve({ httpServer, bridge, port: actualPort });
      });
    });
  });
}

async function main() {
  const { httpServer, bridge, port } = await startServer();
  process.stdout.write(
    `Ponte MCP do Imperador V1 ativa em http://127.0.0.1:${port}/mcp ` +
      `(${bridge.contract.totalOperations} operações em ${bridge.contract.domains.length} ferramentas; API em ${bridge.baseUrl}).\n`,
  );
  process.stdout.write('Túnel gratuito: cloudflared tunnel --url http://127.0.0.1:' + port + '\n');
  const shutdown = () => httpServer.close(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  void main().catch((error) => {
    process.stderr.write(`Falha ao iniciar a ponte MCP: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
