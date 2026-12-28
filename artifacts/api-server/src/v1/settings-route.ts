// G2 — superfície HTTP (paridade do Dot): configurações, busca global e exportação verificável.
// Contrato: .local/v1-implementation/openapi-patches/g2.mjs. Escrita só pelo executor (Idempotency-Key + If-Match).
// Exportação: corpo JSON montado em memória e devolvido com Content-Disposition; nada vai ao disco do servidor.
import type { ExportFile, Scope } from '@imperador/contracts';
import { DomainError, integer, parseId } from '@imperador/domain';
import { assertRouteAuthorized, type AgentAction, type AgentModule } from './agent-authz';
import { RouteError, version, type Context, type RouteResponse } from './semantic-api';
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
  const { request, url, store, actor, agentGrants, readJson } = context;
  const path = url.pathname;
  const owner = store.owner.id;
  const param = (key: string) => url.searchParams.get(key) ?? undefined;
  const requireAgentGrant = (module: AgentModule, action: AgentAction, operationId: string) => {
    if (actor.source === 'user') return;
    if (actor.source !== 'dot' || !agentGrants)
      throw new DomainError('FORBIDDEN_ACTION', 'Esta operação exige credencial autorizada.');
    assertRouteAuthorized(agentGrants, scope, module, action, operationId);
  };
  if (path === '/api/v1/goals' || path === '/api/v1/weekly-review') {
    method(context, 'GET');
    only(url, path === '/api/v1/goals' ? ['scope'] : ['scope','from']);
    requireAgentGrant(
      path === '/api/v1/goals' ? 'planning' : 'tasks',
      'read',
      path === '/api/v1/goals' ? 'planning.goals.read' : 'activity.weekly_review',
    );
    return { status: 200, body: await store.queryOwnerData(owner, scope, path === '/api/v1/goals' ? { view: 'goals' } : { view: 'weeklyReview', ...(param('from') ? { from: param('from') } : {}) }) };
  }
  if (path === '/api/v1/treatments' || path === '/api/v1/treatments/history') {
    method(context,'GET');only(url,path.endsWith('/history')?['scope','taskId']:['scope']);
    requireAgentGrant('tasks', 'read', path.endsWith('/history') ? 'tasks.treatment.history' : 'tasks.treatment.queue');
    return {status:200,body:await store.queryOwnerData(owner,scope,{view:path.endsWith('/history')?'treatmentHistory':'treatmentQueue',taskId:param('taskId')})};
  }
  if (path === '/api/v1/automations' || /^\/api\/v1\/automations\/[^/]+\/preview$/.test(path)) {
    only(url, ['scope']);
    if (path === '/api/v1/automations') {
      method(context, 'GET');
      requireAgentGrant('settings', 'read', 'settings.automations.read');
      return { status: 200, body: await store.queryOwnerData(owner, scope, { view: 'automations' }) };
    }
    method(context, 'POST');
    requireAgentGrant('settings', 'preview', 'settings.automations.preview');
    return { status: 200, body: await store.queryOwnerData(owner, scope, { view: 'automationPreview', id: parseId(path.split('/')[4], 'Regra') }) };
  }
  if (path === '/api/v1/deletion-impact') {
    method(context, 'GET');
    only(url, ['scope', 'entity', 'id']);
    if (actor.source !== 'user')
      throw new DomainError(
        'FORBIDDEN_ACTION',
        'A prévia de impacto de exclusão exige uma sessão do proprietário.',
      );
    return {
      status: 200,
      body: await store.queryOwnerData(owner, scope, {
        view: 'deletionImpact',
        entity: param('entity') ?? '',
        id: param('id') ?? '',
      }),
    };
  }
  if (path.startsWith('/api/v1/portability/')) {
    if (path === '/api/v1/portability/trash') {
      method(context,'GET');only(url,['scope','offset','limit']);
      requireAgentGrant('export', 'read', 'export.trash');
      return {status:200,body:await store.queryOwnerData(owner,scope,{view:'portabilityTrash',offset:param('offset'),limit:param('limit')})};
    }
    only(url,['scope']);method(context,'POST');
    const raw=await readJson();
    if(!raw || typeof raw!=='object' || Array.isArray(raw)) throw new DomainError('VALIDATION_ERROR','Envie um objeto.');
    const body=raw as Record<string,unknown>;
    const fields=(allowed:string[])=>{if(Object.keys(body).some(k=>!allowed.includes(k)))throw new DomainError('VALIDATION_ERROR','Campo não permitido.');};
    if(path==='/api/v1/portability/import/preview') {
      requireAgentGrant('export', 'preview', 'export.import.preview');
      fields(['file']);return {status:200,body:await store.queryOwnerData(owner,scope,{view:'portabilityPreview',file:body.file})};
    }
    if(path==='/api/v1/portability/restore/preview') {
      requireAgentGrant('export', 'preview', 'export.restore.preview');
      fields(['table','id']);return {status:200,body:await store.queryOwnerData(owner,scope,{view:'portabilityRestorePreview',table:body.table,id:body.id})};
    }
    if(path==='/api/v1/portability/purge-all/preview') {
      if (actor.source !== 'user') throw new DomainError('FORBIDDEN_ACTION','A prévia de exclusão permanente exige uma sessão do proprietário.');
      fields(['items']);
      return {status:200,body:await store.queryOwnerData(owner,scope,{view:'portabilityPurgePreview',items:body.items})};
    }
    if(path==='/api/v1/portability/import' || path==='/api/v1/portability/restore') {
      if (actor.source !== 'user') throw new DomainError('FORBIDDEN_ACTION','Aplicar importação ou restauração exige uma sessão do proprietário.');
      const importing=path.endsWith('/import');fields(importing?['file','previewToken']:['table','id','previewToken']);
      const result=await store.execute(owner,{operationId:parseId(request.headers['idempotency-key'],'Idempotency-Key'),command:{...body,type:importing?'portability.import':'portability.restore',scope,...(importing?{}:{expectedVersion:version(request)})}},actor);
      return {status:result.receipt.replayed?200:201,body:result};
    }
    if(path==='/api/v1/portability/purge' || path==='/api/v1/portability/purge-all') {
      if (actor.source !== 'user') throw new DomainError('FORBIDDEN_ACTION','Excluir permanentemente da lixeira exige uma sessão do proprietário.');
      const purgeAll=path.endsWith('/purge-all');
      fields(purgeAll?['confirm','items','previewToken']:['table','id']);
      const result=await store.execute(owner,{operationId:parseId(request.headers['idempotency-key'],'Idempotency-Key'),command:purgeAll?{type:'portability.purgeAll',scope,confirm:body.confirm,...(body.items!==undefined?{items:body.items,previewToken:body.previewToken}:{})}:{type:'portability.purge',scope,table:body.table,id:body.id,expectedVersion:version(request)}},actor);
      return {status:result.receipt.replayed?200:201,body:result};
    }
    throw new DomainError('NOT_FOUND','Operação de portabilidade não encontrada.');
  }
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
    if (actor.source !== 'user') throw new DomainError('FORBIDDEN_ACTION','A exportação integral ou seletiva exige uma sessão do proprietário.');
    method(context, 'GET');
    const health = path.endsWith('/health');
    only(url, health ? ['scope', 'from', 'to', 'fields'] : ['scope','modules']);
    const file = (await store.queryOwnerData(
      owner,
      scope,
      health ? { view: 'healthExport', from: param('from'), to: param('to'), fields: param('fields') } : { view: 'export',modules:param('modules') },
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
