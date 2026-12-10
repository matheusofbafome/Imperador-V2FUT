import {CommandError, canonical, clone, requestHash, prepareLifecycleCommand, LIMITS} from './validation.mjs';
import {planProjectArchive} from './project-archive.mjs';

const archived = r => !!(r?.data?.archived || r?.data?.archived_at);
const key = r => r.kind + ':' + r.id;
const idOK = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_:.@/-]{0,159}$/.test(id) && !id.includes('..');
const fail = (code, message, status = 409) => { throw new CommandError(code, message, status); };
const immutable = new Set(['study_log','study_review_log','routine_log','project_event','knowledge_import','finance_transaction','finance_operation','finance_budget_operation']);
const put = (r, data) => ({op:'put', kind:r.kind, id:r.id, expectedVersion:r.version, data});
const remove = r => ({op:'delete', kind:r.kind, id:r.id, expectedVersion:r.version});

/** Constructs a server-owned deletion plan. It never mutates the snapshot. */
export function planDeletion(entities, {kind, id, scope}) {
  const rows = entities.filter(r => !r.deleted && r.scope === scope).sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
  const target = rows.find(r => r.kind === kind && r.id === id);
  if (!target) fail('NOT_FOUND', 'Registro indisponível neste contexto.', 404);
  if (!archived(target)) fail('ARCHIVE_REQUIRED', 'Arquive o registro antes de excluir.');
  const project = kind === 'project' ? id : null;
  const taskIds = new Set(rows.filter(r => r.kind === 'task' && (kind === 'task' ? r.id === id : r.data.project === project)).map(r => r.id));
  // Include descendants even when an older imported snapshot did not copy the project field.
  let previous = -1;
  while (previous !== taskIds.size) { previous = taskIds.size; for (const r of rows) if (r.kind === 'task' && taskIds.has(r.data.parentId)) { const parent=rows.find(p=>p.kind==='task'&&p.id===r.data.parentId); if(r.data.project&&r.data.project!==parent?.data.project)fail('INVALID_REFERENCE','Uma subtarefa pertence a outro projeto. Revise o vínculo antes de excluir.'); taskIds.add(r.id); } }
  const doomed = new Set([key(target)]);
  for (const r of rows) {
    if (r.kind === 'task' && taskIds.has(r.id) || project && ['project_section','milestone','study_program','followup','day_block'].includes(r.kind) && r.data.project === project || project && r.kind === 'project_relation' && [r.data.from,r.data.to].includes(project)) doomed.add(key(r));
  }
  const touched = d => taskIds.has(d.taskId) || taskIds.has(d.task) || taskIds.has(d.sourceTaskId) || project && (d.project === project || d.projectId === project) || (d.insight?.references || []).some(r => doomed.has(key(r)));
  const blockers = rows.filter(r => r.kind === 'active_focus' && touched(r.data)).map(() => 'Finalize ou descarte o cronômetro vinculado antes de excluir.');
  for (const r of rows) if (r.kind === 'notification' && touched(r.data)) doomed.add(key(r));
  const changes = [], counts = new Map();
  function count(kind, action) { const k = kind + ':' + action; const v = counts.get(k) || {kind, action, count:0}; v.count++; counts.set(k, v); }
  for (const r of rows) {
    if (doomed.has(key(r))) { changes.push(remove(r)); count(r.kind, 'delete'); continue; }
    if (immutable.has(r.kind)) { if (touched(r.data)) count(r.kind, 'preserve'); continue; }
    const d = clone(r.data); let action = 'unlink';
    if (project && ['study_subject','finance_obligation','finance_series','finance_planning','source','study_plan','study_schedule','study_material','routine','routine_occurrence','automation'].includes(r.kind)) {
      const ids = Array.isArray(d.projectIds) ? d.projectIds : d.project ? [d.project] : [];
      if (ids.includes(project)) d.projectIds = ids.filter(x => x !== project);
      if (d.project === project) d.project = '';
      if (d.projectId === project) d.projectId = '';
    }
    if (r.kind === 'task') {
      if ((d.dependsOn || []).some(x => taskIds.has(x))) d.dependsOn = d.dependsOn.filter(x => !taskIds.has(x));
      if ((d.checklist || []).some(x => taskIds.has(x.subtaskId))) d.checklist = d.checklist.map(x => { if (!taskIds.has(x.subtaskId)) return x; const item = {...x}; delete item.subtaskId; return item; });
    }
    if (r.kind === 'followup' && (taskIds.has(d.activeTaskId) || taskIds.has(d.taskId) || rows.some(t => t.kind === 'task' && taskIds.has(t.id) && (t.data.followupId || t.data.followup) === r.id))) {
      if (d.status !== 'resolved') d.status = 'paused'; d.activeTaskId = null; if (taskIds.has(d.taskId)) d.taskId = null; action = 'pause';
    }
    if (r.kind === 'study_program' && (taskIds.has(d.activeTaskId) || rows.some(t => t.kind === 'task' && taskIds.has(t.id) && t.data.studyProgramId === r.id))) { d.activeTaskId = null; d.active = false; if(!['completed','cancelled'].includes(d.status))d.status = 'paused'; action = 'pause'; }
    if (['study_plan','study_schedule','day_block'].includes(r.kind)) for (const field of ['taskId','task','sourceTaskId']) if (taskIds.has(d[field])) d[field] = '';
    if (r.kind === 'runtime_preferences') {
      if (taskIds.has(d.focusTask)) d.focusTask = null;
      if (taskIds.has(d.focusTaskByScope?.[scope])) d.focusTaskByScope[scope] = null;
    }
    // Drafts cannot be applied against removed records. Applied batch journals remain immutable evidence.
    if (r.kind === 'day_plan' && !d.applied && (d.operations || []).some(touched)) { d.status = 'invalidated'; d.operations = []; d.invalidatedReason = 'Um registro do plano foi excluído.'; }
    if (canonical(d) !== canonical(r.data)) { changes.push(put(r, d)); count(r.kind, action); }
  }
  if (changes.length > LIMITS.changes) blockers.push('O impacto excede o tamanho máximo de uma operação. Reduza o conteúdo vinculado antes de excluir.');
  if (new TextEncoder().encode(canonical({changes})).length > LIMITS.requestBytes - 4096) blockers.push('O conteúdo excede o tamanho máximo de uma operação. Nenhuma parte será excluída isoladamente.');
  return {changes, counts:[...counts.values()], dependents:[], blockers,
    warnings:[...(project ? ['Outros projetos serão preservados; os vínculos com este projeto serão removidos.'] : []), 'Sessões realizadas, históricos e registros financeiros serão preservados. Entidades compartilhadas apenas perderão o vínculo.', 'A exclusão não possui restauração pelo aplicativo.']};
}

export function createLifecycleGateway({snapshot, prior, commit, today}) {
  function validate(body, apply = false) {
    const keys = ['action','kind','id','scope', ...(apply ? ['baseRevision','previewHash','targetVersion','operationId','decisions'] : [])];
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !keys.includes(k)) || !['archive','delete'].includes(body.action) || !['task','project'].includes(body.kind) || body.action === 'archive' && body.kind !== 'project' || !idOK(body.id) || !['pessoal','profissional'].includes(body.scope)) fail('INVALID_COMMAND', 'Pedido de arquivamento ou exclusão inválido.', 400);
    if (apply && (!idOK(body.operationId) || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0 || !Number.isSafeInteger(body.targetVersion) || body.targetVersion < 1 || typeof body.previewHash !== 'string' || !/^[a-f\d]{64}$/.test(body.previewHash) || !Array.isArray(body.decisions))) fail('INVALID_COMMAND', 'Revise a prévia antes de confirmar.', 400);
  }
  async function current(owner) {
    if (typeof owner !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(owner)) fail('FORBIDDEN', 'Acesso não autorizado.', 403);
    const state = await snapshot(owner); if (state?.ownerId !== owner) fail('FORBIDDEN', 'Acesso não autorizado.', 403); return state;
  }
  const plan = (state, body, decisions) => body.action === 'delete' ? planDeletion(state.entities, body) : planProjectArchive(state.entities, {...body, decisions, today:today(state), now:state.serverTime});
  async function previewOf(owner, state, body) {
    const target = state.entities.find(r => !r.deleted && r.kind === body.kind && r.id === body.id && r.scope === body.scope);
    if (!target) fail('NOT_FOUND', 'Registro indisponível neste contexto.', 404);
    const p = plan(state, body);
    const value = {action:body.action,kind:body.kind,id:body.id,scope:body.scope,title:target.data.name || target.data.title,baseRevision:state.revision,targetVersion:target.version,counts:p.counts,dependents:p.dependents,warnings:p.warnings,blockers:p.blockers};
    return {...value, previewHash:await requestHash({owner,version:1,value,changes:p.changes})};
  }
  return {
    preview:async(owner, body) => { validate(body); return previewOf(owner, await current(owner), body); },
    apply:async(owner, body) => {
      validate(body, true);
      if (typeof owner !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(owner)) fail('FORBIDDEN', 'Acesso não autorizado.', 403);
      const hash = await requestHash({type:'lifecycle',version:1,owner,...body});
      // Lost responses must replay even after the target was removed or the revision advanced.
      const previous = await prior(owner, body.operationId);
      if (previous) { if (previous.request_hash !== hash) fail('IDEMPOTENCY_CONFLICT', 'Identificador já usado por outra operação.'); return {...previous.result, replayed:true}; }
      const state = await current(owner);
      if (state.revision !== body.baseRevision) fail('STALE_VERSION', 'Os dados mudaram. Confira uma nova prévia.');
      const preview = await previewOf(owner, state, body);
      if (preview.previewHash !== body.previewHash || preview.targetVersion !== body.targetVersion) fail('STALE_VERSION', 'O impacto mudou. Confira uma nova prévia.');
      if (preview.blockers.length) fail('ACTIVE_FOCUS', preview.blockers[0]);
      const expected = new Set(preview.dependents.map(d => d.relationId));
      if (body.decisions.length !== expected.size || body.decisions.some(d => !d || Object.keys(d).some(k => !['relationId','choice'].includes(k)) || !expected.delete(d.relationId) || !['keep','unlink'].includes(d.choice)) || expected.size) fail('INVALID_COMMAND', 'Escolha o destino de cada vínculo dependente.', 400);
      const p = plan(state, body, body.decisions);
      const command = {operationId:body.operationId,baseRevision:body.baseRevision,scope:body.scope,changes:p.changes,reason:body.action === 'archive' ? 'Arquivamento de projeto e tarefas confirmado pelo proprietário.' : 'Exclusão operacional confirmada pelo proprietário.'};
      const prepared = prepareLifecycleCommand(state.entities, command, {today:today(state),action:body.action,kind:body.kind,id:body.id});
      return commit(owner, command, hash, prepared);
    }
  };
}
