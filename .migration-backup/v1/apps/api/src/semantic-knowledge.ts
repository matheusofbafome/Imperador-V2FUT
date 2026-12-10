import type { Scope } from '@imperador/contracts';
import { DomainError, parseId, record } from '@imperador/domain';
import { parseKnowledgeCommand, parseKnowledgeQuery } from '../../../packages/domain/src/knowledge';
import { version, RouteError, type Context, type RouteResponse } from './semantic-api';

export async function knowledgeRoute(
  context: Context,
  scope: Scope,
): Promise<RouteResponse | null> {
  const { request, url, store, actor, readJson } = context;
  const path = url.pathname,
    method = request.method,
    owner = store.owner.id;
  if (!path.startsWith('/api/v1/knowledge')) return null;
  const collection = path === '/api/v1/knowledge';
  const sync = /^\/api\/v1\/knowledge\/sync\/(preview|apply)$/.exec(path);
  const item = /^\/api\/v1\/knowledge\/([^/]+)(?:\/(document|review|reading|study-links|annotations|annotations\/delete|connections|connections\/delete|share))?$/.exec(
    path,
  );
  if (!collection && !sync && !item) return null;
  if (method === 'GET') {
    if (collection) {
      const allowed = [
        'scope',
        'q',
        'status',
        'kind',
        'course',
        'module',
        'tag',
        'projectId',
        'subjectId',
        'page',
        'pageSize',
      ];
      const input: Record<string, unknown> = { view: 'list' };
      for (const [key, value] of url.searchParams) {
        if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
          throw new DomainError('VALIDATION_ERROR', 'Filtro ausente, repetido ou inválido.');
        if (key !== 'scope') {
          if ((key === 'page' || key === 'pageSize') && !/^[1-9]\d*$/.test(value))
            throw new DomainError('VALIDATION_ERROR', 'Página inválida.');
          input[key] = key === 'page' || key === 'pageSize' ? Number(value) : value;
        }
      }
      return {
        status: 200,
        body: await store.queryKnowledge(owner, scope, parseKnowledgeQuery(input)),
      };
    }
    if (item && !item[2])
      return {
        status: 200,
        body: await store.queryKnowledge(owner, scope, {
          view: 'entry',
          referenceId: parseId(item[1]),
        }),
      };
    if (item?.[2] === 'study-links') {
      const input: Record<string, unknown> = { view: 'study-links', referenceId: parseId(item[1]) };
      for (const [key, value] of url.searchParams) {
        if (
          !['scope', 'page', 'pageSize'].includes(key) ||
          url.searchParams.getAll(key).length !== 1
        )
          throw new DomainError('VALIDATION_ERROR', 'Filtro inválido.');
        if (key !== 'scope') {
          if (!/^[1-9]\d*$/.test(value))
            throw new DomainError('VALIDATION_ERROR', 'Página inválida.');
          input[key] = Number(value);
        }
      }
      return { status: 200, body: await store.queryKnowledge(owner, scope, input) };
    }
    throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível.');
  }
  if (sync?.[1] === 'preview' && method === 'POST') {
    const raw = record(await readJson(), ['package']);
    return {
      status: 200,
      body: await store.queryKnowledge(owner, scope, {
        view: 'sync-preview',
        package: raw.package,
      }),
    };
  }
  const operationId = parseId(request.headers['idempotency-key'], 'Idempotency-Key');
  const raw = await readJson();
  let command: Record<string, unknown>;
  if (collection && method === 'POST')
    command = {
      type: 'knowledge.create',
      scope,
      ...record(raw, ['reference', 'details', 'document']),
    };
  else if (sync?.[1] === 'apply' && method === 'POST')
    command = {
      type: 'knowledge.sync.apply',
      scope,
      ...record(raw, ['package', 'previewHash', 'reviewRevision', 'decisions']),
    };
  else if (item) {
    const referenceId = parseId(item[1]),
      action = item[2];
    if (!action && method === 'PATCH')
      command = {
        type: 'knowledge.configure',
        scope,
        referenceId,
        expectedVersion: version(request),
        ...record(raw, ['reference', 'details']),
      };
    else if (action === 'document' && method === 'POST')
      command = {
        type: 'knowledge.document',
        scope,
        referenceId,
        expectedVersion: version(request),
        document: record(raw, ['state', 'evidence', 'validUntil']),
      };
    else if (action === 'review' && method === 'POST')
      command = {
        type: 'knowledge.review',
        scope,
        referenceId,
        expectedVersion: version(request),
        ...record(raw, []),
      };
    else if (action === 'reading' && method === 'PATCH')
      command = {
        type: 'knowledge.reading',
        scope,
        referenceId,
        ...record(raw, ['expectedReadingVersion', 'contentHash', 'offset']),
      };
    else if (action === 'annotations' && method === 'POST')
      command = {
        type: 'knowledge.annotation.save',
        scope,
        referenceId,
        ...record(raw, ['kind', 'quote', 'note'], ['annotationId', 'expectedVersion', 'fileId', 'page', 'start', 'end']),
      };
    else if (action === 'annotations/delete' && method === 'POST')
      command = { type: 'knowledge.annotation.delete', scope, referenceId, ...record(raw, ['annotationId', 'expectedVersion']) };
    else if (action === 'connections' && method === 'POST')
      command = { type: 'knowledge.connect', scope, referenceId, ...record(raw, ['targetKind', 'targetId'], ['anchorId', 'label']) };
    else if (action === 'connections/delete' && method === 'POST')
      command = { type: 'knowledge.disconnect', scope, referenceId, ...record(raw, ['connectionId', 'expectedVersion']) };
    else if (action === 'share' && method === 'POST')
      command = { type: 'knowledge.share', scope, referenceId, ...record(raw, ['destinationScope', 'includeBody', 'confirm']) };
    else throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível.');
  } else throw new RouteError(405, 'METHOD_NOT_ALLOWED', 'Método não disponível.');
  const parsed = parseKnowledgeCommand(command)!;
  const result = await store.execute(owner, { operationId, command: parsed }, actor);
  return {
    status: parsed.type === 'knowledge.create' && !result.receipt.replayed ? 201 : 200,
    body: result,
  };
}
