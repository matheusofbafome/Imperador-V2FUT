// BIB-05 — POST /api/v1/knowledge/capture: sugere metadados de uma URL (não grava nada).
// O registro continua sendo feito por reference.create, com confirmação humana da sugestão.
import type { Scope } from '@imperador/contracts';
import { DomainError, record, text } from '@imperador/domain';
import { CaptureError, captureSource } from './bib-capture';
import { RouteError, type Context, type RouteResponse } from './semantic-api';

const PATH = '/api/v1/knowledge/capture';

export async function knowledgeCaptureRoute(context: Context, _scope: Scope): Promise<RouteResponse | null> {
  const { request, url, readJson } = context;
  if (url.pathname !== PATH) return null;
  if (request.method !== 'POST') throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use POST.');
  const body = record(await readJson(), ['url'], ['lookup']);
  const address = text(body.url, 'Endereço', 2000, true, false);
  if (body.lookup !== undefined && typeof body.lookup !== 'boolean')
    throw new DomainError('VALIDATION_ERROR', 'O campo lookup deve ser verdadeiro ou falso.');
  try {
    // lookup=false: só sugere pelo endereço, sem acesso à rede.
    const { parseCaptureUrl, suggestFromUrl } = await import('./bib-capture');
    const suggestion = body.lookup === false ? suggestFromUrl(parseCaptureUrl(address)) : await captureSource(address);
    return { status: 200, body: suggestion };
  } catch (error) {
    if (error instanceof CaptureError)
      throw new DomainError('VALIDATION_ERROR', error.message);
    throw error;
  }
}
