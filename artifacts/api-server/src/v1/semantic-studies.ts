import type { Command, Scope } from '@imperador/contracts';
import { DomainError, parseAdvancedStudiesCommand, parseId } from '@imperador/domain';
import {
  parseStudiesCommand,
  parseStudiesQuery,
  parseStudyPreviewRequest,
} from '@imperador/domain/src/studies';
import type {
  StudiesCollection,
  StudyPage,
  StudiesRecord,
} from '@imperador/contracts/src/studies';
import { version, RouteError, type Context, type RouteResponse } from './semantic-api';

export async function studiesRoute(context: Context, scope: Scope): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context,
    path = url.pathname;
  if (!path.startsWith('/api/v1/study/')) return null;
  const parts = path.slice('/api/v1/study/'.length).split('/'),
    collection = parts[0],
    method = request.method;
  const owner = store.owner.id;
  // G5: ações fixas no lugar do id (sessions/start|record, reviews/generate) só existem com POST.
  if (
    parts.length === 2 &&
    ((collection === 'sessions' && ['start', 'record'].includes(parts[1])) || (collection === 'reviews' && parts[1] === 'generate')) &&
    method !== 'POST'
  )
    throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use POST para esta operação.');
  if (method === 'GET') {
    const raw: Record<string, unknown> = { collection };
    for (const [key, value] of url.searchParams) {
      if (key === 'scope') continue;
      if (url.searchParams.getAll(key).length !== 1)
        throw new DomainError('VALIDATION_ERROR', 'Filtro repetido.');
      raw[key] = key === 'pageSize' ? Number(value) : value;
    }
    if (parts.length > 3)
      throw new RouteError(404, 'ROUTE_NOT_FOUND', 'Percurso de Estudos desconhecido.');
    if (parts[1]) raw.id = parseId(parts[1]);
    if (parts[2]) {
      delete raw.id;
      if (
        collection === 'curricula' &&
        ['activities', 'blocks', 'reports', 'replans'].includes(parts[2])
      ) {
        raw.collection = parts[2];
        raw.curriculumId = parseId(parts[1]);
      } else if (collection === 'sessions' && parts[2] === 'corrections') {
        raw.collection = 'session-corrections';
        raw.sessionId = parseId(parts[1]);
      } else if (collection === 'reviews' && parts[2] === 'logs') {
        raw.collection = 'review-logs';
        raw.reviewId = parseId(parts[1]);
      } else throw new RouteError(404, 'ROUTE_NOT_FOUND', 'Percurso de Estudos desconhecido.');
    }
    const query = parseStudiesQuery(raw),
      result = await store.queryStudies(owner, scope, query);
    if (query.id && 'items' in result) {
      const item = result.items[0];
      if (!item) throw new DomainError('NOT_FOUND', 'Registro não encontrado.');
      return {
        status: 200,
        body: item,
        ...('version' in item ? { headers: { ETag: `"${item.version}"` } } : {}),
      };
    }
    return { status: 200, body: result };
  }
  const body = await readJson();
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new DomainError('VALIDATION_ERROR', 'Informe um objeto.');
  const raw = body as Record<string, unknown>;
  if (['type', 'scope', 'id', 'source', 'actorId'].some((key) => Object.hasOwn(raw, key)))
    throw new DomainError('VALIDATION_ERROR', 'Identidade e autoria são atribuídas pelo servidor.');
  if (
    collection === 'curricula' &&
    parts[1] &&
    (parts[2] === 'content-preview' ||
      parts[2] === 'replan-preview' ||
      parts[2] === 'import-preview')
  ) {
    if (method !== 'POST')
      throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Use POST para comparar.');
    const input = parseStudyPreviewRequest({
      kind:
        parts[2] === 'content-preview'
          ? 'content'
          : parts[2] === 'import-preview'
            ? 'import'
            : 'replan',
      request: { ...raw, curriculumId: parseId(parts[1]) },
    });
    return { status: 200, body: await store.previewStudies(owner, scope, input) };
  }
  const operationId = parseId(request.headers['idempotency-key'], 'Idempotency-Key');
  let type: string | null = null,
    id: string | undefined,
    extra: Record<string, unknown> = {};
  const prefixes: Record<string, string> = {
    paths: 'studyPath',
    materials: 'studyMaterial',
    curricula: 'studyCurriculum',
    evaluations: 'studyEvaluation',
    reviews: 'studyReview',
  };
  if (prefixes[collection]) {
    const prefix = prefixes[collection];
    if (parts.length === 1 && method === 'POST') type = prefix + '.create';
    else if (
      collection === 'reviews' &&
      parts.length === 2 &&
      parts[1] === 'generate' &&
      method === 'POST'
    )
      type = 'studyReview.generate';
    else if (parts.length >= 2) {
      id = parseId(parts[1]);
      if (parts.length === 2 && method === 'PATCH') type = prefix + '.update';
      if (
        parts.length === 2 &&
        method === 'DELETE' &&
        ['materials', 'curricula'].includes(collection)
      )
        type = prefix + '.delete';
      if (parts.length === 3 && ['archive', 'restore'].includes(parts[2]) && method === 'POST')
        type = prefix + '.' + parts[2];
      if (
        collection === 'reviews' &&
        parts.length === 3 &&
        parts[2] === 'state' &&
        method === 'PATCH'
      )
        type = 'studyReview.state';
      if (
        collection === 'reviews' &&
        parts.length === 3 &&
        parts[2] === 'record' &&
        method === 'POST'
      )
        type = 'studyReview.record';
      if (
        collection === 'curricula' &&
        parts.length === 3 &&
        ['content', 'replan', 'reports'].includes(parts[2]) &&
        method === 'POST'
      ) {
        type = parts[2] === 'reports' ? 'studyActivity.report' : 'studyCurriculum.' + parts[2];
        extra.curriculumId = id;
        id = undefined;
      }
    }
  } else if (collection === 'sessions') {
    if (parts.length === 2 && ['start', 'record'].includes(parts[1]) && method === 'POST')
      type = 'studySession.' + parts[1];
    else if (parts.length === 3 && method === 'POST') {
      id = parseId(parts[1]);
      const action = parts[2] === 'confirm-recovery' ? 'confirmRecovery' : parts[2];
      if (
        [
          'heartbeat',
          'pause',
          'resume',
          'recover',
          'discard',
          'confirmRecovery',
          'finish',
          'correct',
        ].includes(action)
      )
        type = 'studySession.' + action;
    }
  } else if (
    collection === 'replans' &&
    parts.length === 3 &&
    parts[2] === 'undo' &&
    method === 'POST'
  ) {
    type = 'studyCurriculum.undo';
    id = parseId(parts[1]);
  }
  if (!type)
    throw new RouteError(
      405,
      'METHOD_NOT_ALLOWED',
      'Operação de Estudos indisponível neste recurso.',
    );
  if (id || extra.curriculumId) {
    const expectedVersion = version(request);
    if (raw.expectedVersion !== undefined && raw.expectedVersion !== expectedVersion)
      throw new DomainError('VERSION_CONFLICT', 'If-Match diverge da versão informada.');
    extra.expectedVersion = expectedVersion;
  }
  const commandInput = { type, scope, ...raw, ...extra, ...(id ? { id } : {}) };
  const command = parseAdvancedStudiesCommand(commandInput) ?? parseStudiesCommand(commandInput);
  if (!command) throw new DomainError('VALIDATION_ERROR', 'Comando de Estudos inválido.');
  const result = await store.execute(owner, { operationId, command: command as Command }, actor);
  return {
    status:
      !result.receipt.replayed &&
      (type.endsWith('.create') ||
        type === 'studyReview.generate' ||
        type === 'studySession.start' ||
        type === 'studySession.record')
        ? 201
        : 200,
    body: result,
  };
}
