// G2 — superfície HTTP (paridade do Dot): configurações, busca global e exportação verificável.
// Contrato: .local/v1-implementation/openapi-patches/g2.mjs. Escrita só pelo executor (Idempotency-Key + If-Match).
// Exportação: corpo JSON montado em memória e devolvido com Content-Disposition; nada vai ao disco do servidor.
import type { ExportFile, Scope } from '@imperador/contracts';
import { DomainError, integer, parseId } from '@imperador/domain';
import { RouteError, type Context, type RouteResponse } from './semantic-api';
import { exportFileName } from './export';

function only(url: URL, allowed: string[]) {
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      throw new DomainError('VALIDATION_ERROR', 'Parâmetro ausente, repetido ou inválido.');
}
const method = (context: Context, expected: string) => {
  if (context.request.method !== expected) throw new RouteError(405, 'METHOD_NOT_ALLOWED', `Use ${expected}.`);
};
/** If-Match "0" endereça as preferências ainda nunca salvas. */
function versionOrZero(context: Context) {
  const raw = context.request.headers['if-match'];
  if (raw === undefined) throw new RouteError(428, 'VERSION_REQUIRED', 'Leia a versão atual e informe If-Match.');
  const match = typeof raw === 'string' ? /^"(0|[1-9]\d*)"$/.exec(raw) : null;
  if (!match) throw new RouteError(400, 'INVALID_VERSION', 'If-Match deve conter a versão entre aspas.');
  return integer(Number(match[1]), 'Versão', 0);
}

export async function settingsRoute(context: Context, scope: Scope): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context;
  const path = url.pathname;
  const owner = store.owner.id;
  const param = (key: string) => url.searchParams.get(key) ?? undefined;
  if (path === '/api/v1/settings') {
    only(url, ['scope']);
    if (request.method === 'GET') {
      const body = (await store.queryOwnerData(owner, scope, { view: 'settings' })) as { version: number };
      return { status: 200, body, headers: { ETag: `"${body.version}"` } };
    }
    method(context, 'PUT');
    const raw = await readJson();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new DomainError('VALIDATION_ERROR', 'Envie as preferências como objeto.');
    const result = await store.execute(
      owner,
      {
        operationId: parseId(request.headers['idempotency-key'], 'Idempotency-Key'),
        command: { ...(raw as object), type: 'settings.update', scope, expectedVersion: versionOrZero(context) },
      },
      actor,
    );
    return { status: result.receipt.replayed ? 200 : 201, body: result };
  }
  if (path === '/api/v1/search') {
    method(context, 'GET');
    only(url, ['scope', 'q', 'limit']);
    return { status: 200, body: await store.queryOwnerData(owner, scope, { view: 'search', q: param('q') ?? '', limit: param('limit') }) };
  }
  if (path === '/api/v1/export' || path === '/api/v1/export/health') {
    method(context, 'GET');
    const health = path.endsWith('/health');
    only(url, health ? ['scope', 'from', 'to', 'fields'] : ['scope']);
    const file = (await store.queryOwnerData(
      owner,
      scope,
      health ? { view: 'healthExport', from: param('from'), to: param('to'), fields: param('fields') } : { view: 'export' },
    )) as ExportFile;
    return {
      status: 200,
      body: file,
      headers: {
        'Content-Disposition': `attachment; filename="${exportFileName(file)}"`,
        'X-Export-SHA256': file.manifest.sha256,
      },
    };
  }
  return null;
}
