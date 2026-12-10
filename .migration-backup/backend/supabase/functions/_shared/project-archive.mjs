import {CommandError, LIMITS, canonical, clone} from './validation.mjs';

const key = row => row.kind + ':' + row.id;
const archived = row => !!(row.data.archived || row.data.archived_at);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const fail = (code, message, status = 409) => { throw new CommandError(code, message, status); };
const validId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_:.@/-]{0,159}$/.test(id) && !id.includes('..');

/**
 * Pure, server-owned archive preview. The caller authenticates the owner, supplies
 * that owner's snapshot, checks every dependent decision at apply, and commits
 * against its workspace revision. Missing decisions are valid during preview.
 * now/today are deliberately unused: timestamps must not change the preview hash.
 */
export function planProjectArchive(entities, {id, scope, decisions = [], now, today} = {}) {
  if (!Array.isArray(entities) || !validId(id) || !['pessoal', 'profissional'].includes(scope)) fail('INVALID_COMMAND', 'Projeto ou contexto inválido.', 400);
  const live = entities.filter(row => !row.deleted);
  const rows = live.filter(row => row.scope === scope);
  const project = rows.find(row => row.kind === 'project' && row.id === id);
  if (!project) fail('NOT_FOUND', 'Projeto indisponível neste contexto.', 404);
  const incoming = rows.filter(row => row.kind === 'project_relation' && row.data.type === 'depends_on' && row.data.to === id).sort((a, b) => compare(a.id, b.id));
  const dependents = incoming.map(relation => {
    const dependent = rows.find(row => row.kind === 'project' && row.id === relation.data.from);
    if (!dependent || dependent.id === id) fail('INVALID_REFERENCE', 'Revise os vínculos do projeto antes de arquivar.');
    return {relationId:relation.id, projectId:dependent.id, name:dependent.data.name || dependent.data.title || 'Projeto', relationType:relation.data.type};
  });
  if (!Array.isArray(decisions) || decisions.length > incoming.length) fail('INVALID_ARCHIVE_DECISION', 'Escolhas de dependência inválidas.', 400);
  const choices = new Map();
  for (const decision of decisions) {
    if (!decision || typeof decision !== 'object' || Array.isArray(decision) || Object.keys(decision).some(k => !['relationId','choice'].includes(k)) || !incoming.some(row => row.id === decision.relationId) || !['keep','unlink'].includes(decision.choice) || choices.has(decision.relationId)) fail('INVALID_ARCHIVE_DECISION', 'Escolha manter ou retirar cada vínculo dependente, sem repetições.', 400);
    choices.set(decision.relationId, decision.choice);
  }

  const tasks = rows.filter(row => row.kind === 'task');
  const taskIds = new Set(tasks.filter(row => row.data.project === id).map(row => row.id));
  // Preserve old imported descendants with a missing project, but never cross into
  // a different project or context through a malformed parent/checklist link.
  let previousSize = -1;
  while (previousSize !== taskIds.size) {
    previousSize = taskIds.size;
    for (const row of tasks) if (taskIds.has(row.data.parentId)) {
      if (row.data.project && row.data.project !== id) fail('INVALID_REFERENCE', 'Uma subtarefa possui vínculo incompatível; revise antes de arquivar.');
      taskIds.add(row.id);
    }
  }
  for (const row of tasks.filter(row => taskIds.has(row.id))) for (const item of row.data.checklist || []) if (item.subtaskId) {
    const child = tasks.find(task => task.id === item.subtaskId);
    if (!child || child.data.parentId !== row.id || !taskIds.has(child.id)) fail('INVALID_REFERENCE', 'Uma subtarefa possui vínculo incompatível; revise antes de arquivar.');
  }
  if (live.some(row => row.scope !== scope && (row.kind === 'task' && (row.data.project === id || taskIds.has(row.data.parentId)) || ['study_program','followup'].includes(row.kind) && row.data.project === id || row.kind === 'project_relation' && [row.data.from,row.data.to].includes(id)))) fail('INVALID_REFERENCE', 'Um vínculo possui contexto incompatível; revise antes de arquivar.');

  const taskRows = tasks.filter(row => taskIds.has(row.id));
  const linkedProgramIds = new Set(taskRows.map(row => row.data.studyProgramId).filter(Boolean));
  const linkedFollowupIds = new Set(taskRows.map(row => row.data.followupId || row.data.followup).filter(Boolean));
  const programs = rows.filter(row => row.kind === 'study_program' && (row.data.project === id || linkedProgramIds.has(row.id)));
  const followups = rows.filter(row => row.kind === 'followup' && (row.data.project === id || linkedFollowupIds.has(row.id) || taskIds.has(row.data.activeTaskId) || taskIds.has(row.data.taskId)));
  if ([...programs,...followups].some(row => row.data.project && row.data.project !== id)) fail('INVALID_REFERENCE', 'Um gerador possui vínculo incompatível; revise antes de arquivar.');
  const programIds = new Set(programs.map(row => row.id)), followupIds = new Set(followups.map(row => row.id));
  const related = new Set([key(project),...taskRows.map(key),...programs.map(key),...followups.map(key)]);
  for (const row of rows) if (['project_section','milestone','day_block'].includes(row.kind) && row.data.project === id) related.add(key(row));
  const touched = data => data.project === id || data.projectId === id || taskIds.has(data.task) || taskIds.has(data.taskId) || taskIds.has(data.sourceTaskId) || programIds.has(data.studyProgramId) || followupIds.has(data.followupId) || related.has(key(data.insight?.primary || {})) || (data.insight?.references || []).some(ref => related.has(key(ref)));
  const changes = [], countMap = new Map();
  function count(kind, action) { const k = kind + ':' + action, entry = countMap.get(k) || {kind,action,count:0}; entry.count++; countMap.set(k,entry); }
  function put(row, data, action) {
    if (canonical(data) === canonical(row.data)) return;
    if (!Number.isSafeInteger(row.version) || row.version < 1) fail('INVALID_ENTITY', 'Versão do registro inválida.');
    changes.push({op:'put',kind:row.kind,id:row.id,expectedVersion:row.version,data}); count(row.kind,action);
  }
  if (!archived(project)) put(project,{...clone(project.data),archived:true},'archive');
  for (const row of taskRows) if (!archived(row)) put(row,{...clone(row.data),archived:true},'archive');
  for (const row of programs) if (!['completed','cancelled'].includes(row.data.status)) put(row,{...clone(row.data),status:'paused',active:false},'pause');
  for (const row of followups) if (row.data.status !== 'resolved') {
    const data = {...clone(row.data),status:'paused'};
    // Keep cancellation bookkeeping coherent without manufacturing a completed
    // check, advancing its date, or restarting the recurrence after restoration.
    const previous = taskRows.find(task => task.id === data.pausedByTaskId) || taskRows.find(task => task.id === data.activeTaskId) || taskRows.filter(task => (task.data.followupId || task.data.followup) === row.id).sort((a,b) => compare(a.id,b.id)).at(-1);
    if (previous) { data.activeTaskId = null; data.pausedByTaskId = previous.id; }
    put(row,data,'pause');
  }
  for (const row of rows) if (row.kind === 'notification' && touched(row.data)) put(row,{...clone(row.data),archived:true,dismissed:true,read:true,resolved:true},'archive');
  for (const row of incoming) if (choices.get(row.id) === 'unlink') {
    if (!Number.isSafeInteger(row.version) || row.version < 1) fail('INVALID_ENTITY', 'Versão do registro inválida.');
    changes.push({op:'delete',kind:row.kind,id:row.id,expectedVersion:row.version}); count(row.kind,'unlink');
  }
  changes.sort((a,b) => compare(key(a),key(b)));
  const counts = [...countMap.values()].sort((a,b) => compare(a.kind+':'+a.action,b.kind+':'+b.action));
  const warnings = ['Restaurar o projeto não restaura suas tarefas nem retoma programas ou acompanhamentos automaticamente.'];
  if (dependents.some(dependent => choices.get(dependent.relationId) !== 'unlink')) warnings.push('Os vínculos mantidos continuam pendentes; nenhum projeto dependente será concluído ou arquivado.');
  const blockers = [];
  if (rows.some(row => row.kind === 'active_focus' && touched(row.data))) blockers.push('Finalize a sessão de foco vinculada antes de arquivar o projeto.');
  if (changes.length > LIMITS.changes || new TextEncoder().encode(canonical({changes})).length > LIMITS.requestBytes - 4096) blockers.push('O arquivamento excede o limite de uma operação atômica; nenhum registro deve ser alterado parcialmente.');
  return {changes,dependents,counts,warnings,blockers};
}
