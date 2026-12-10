import {CommandError,prepareCommand,requestHash} from '../validation.mjs';
import {planProposal,buildUndoCommand} from './context-actions.mjs';
import {resolveReflection} from './reflection.mjs';

const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const actionId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(value);
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_:.@/-]{0,159}$/.test(value)&&!value.includes('..');
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
const scopes=['pessoal','profissional'];
const types=['suggest_priority','create_task','reschedule_task','select_reflection','publish_insight'];
const states=['pending','claimed','processing','validating','proposed','applied','undone','noop','budget_blocked','uncertain','failed','cancelled'];
const errorInfo={
 UNAUTHORIZED:[401,'Entre novamente para continuar.'],FORBIDDEN:[403,'Acesso não autorizado.'],NOT_FOUND:[404,'Análise indisponível.'],INVALID_REQUEST:[400,'Revise os campos enviados.'],INVALID_SELECTION:[400,'Selecione explicitamente as ações que deseja aplicar.'],NO_MUTABLE_ACTIONS:[409,'Esta seleção contém apenas sugestões ou ações já resolvidas; não há alteração para aplicar.'],
 STALE_CONTEXT:[409,'O contexto mudou. Solicite uma nova análise antes de aplicar.'],STALE_REFERENCE:[409,'Um registro mudou. Solicite uma nova análise para preservar sua edição.'],STALE_POLICY:[409,'As permissões da IA mudaram. Revise a política e solicite uma nova análise.'],STALE_VERSION:[409,'Os dados mudaram. Atualize antes de aplicar; nenhuma alteração parcial foi gravada.'],
 IDEMPOTENCY_CONFLICT:[409,'Esta análise já foi aplicada com outra seleção.'],JOB_NOT_APPLICABLE:[409,'Esta análise não está disponível para aplicação.'],JOB_NOT_DISMISSIBLE:[409,'Esta análise está em processamento ou já foi encerrada.'],UNDO_CONFLICT:[409,'Os registros mudaram ou receberam vínculos. A reversão preserva essas alterações.'],UNDO_EXPIRED:[409,'O período de reversão desta análise terminou.'],POLICY_DISABLED:[409,'A inteligência está desligada neste âmbito.'],ACTION_LIMIT:[429,'O limite de ações da inteligência foi alcançado.'],PROJECT_GOAL_WARNING:[409,'A proposta ultrapassa a meta do projeto. Revise as datas no registro responsável.'],
 INVARIANT_VIOLATION:[422,'A proposta não respeita os vínculos, datas ou valores atuais.'],INVALID_PROPOSAL:[422,'A proposta precisa de uma nova análise antes de ser aplicada.'],SERVER_ERROR:[500,'O servidor não confirmou esta operação. Retente com a mesma seleção.']
};
const aliases={AI_JOB_UNAVAILABLE:'NOT_FOUND',AI_CONTEXT_CHANGED:'STALE_CONTEXT',AI_IDEMPOTENCY_CONFLICT:'IDEMPOTENCY_CONFLICT',AI_JOB_NOT_APPLICABLE:'JOB_NOT_APPLICABLE',AI_JOB_NOT_DISMISSIBLE:'JOB_NOT_DISMISSIBLE',AI_UNDO_CHANGED:'UNDO_CONFLICT',AI_UNDO_REFERENCED:'UNDO_CONFLICT',AI_UNDO_MISMATCH:'UNDO_CONFLICT',AI_UNDO_EXPIRED:'UNDO_EXPIRED',AI_DAILY_ACTION_LIMIT:'ACTION_LIMIT',AI_ACTION_LIMIT:'ACTION_LIMIT',AI_POLICY_REQUIRES_REVIEW:'POLICY_DISABLED',INVALID_REVIEW:'INVALID_SELECTION',INVALID_UNDO:'UNDO_CONFLICT',PROTECTED_TASK:'INVARIANT_VIOLATION',DEADLINE_EXCEEDED:'INVARIANT_VIOLATION',CAPACITY_EXCEEDED:'INVARIANT_VIOLATION',CURRENT_AVAILABILITY_REQUIRED:'INVARIANT_VIOLATION',UNSUPPORTED_DATE:'INVARIANT_VIOLATION',UNSUPPORTED_TIME:'INVARIANT_VIOLATION',INVALID_DATE:'INVARIANT_VIOLATION',INVALID_TIME:'INVARIANT_VIOLATION',INVALID_REFERENCE:'INVARIANT_VIOLATION',FORBIDDEN_ACTION:'INVALID_PROPOSAL',DUPLICATE_TARGET:'INVALID_PROPOSAL'};
Object.assign(aliases,{AI_PROTECTED_TASK:'INVARIANT_VIOLATION',AI_FORBIDDEN_ACTION:'INVALID_PROPOSAL',AI_FORBIDDEN_TASK:'INVALID_PROPOSAL',AI_INVALID_PROVENANCE:'INVALID_PROPOSAL',AI_INVALID_ACTIONS:'INVALID_PROPOSAL',AI_JOURNAL_MISMATCH:'INVALID_PROPOSAL',AI_PLAN_NOT_ALLOWED:'POLICY_DISABLED'});
const fail=code=>{const [status,message]=errorInfo[code]||errorInfo.SERVER_ERROR;throw new CommandError(code,message,status);};
function publicError(error){const supplied=String(error?.code||''),known=aliases[supplied]||supplied;if(errorInfo[known])return new CommandError(known,errorInfo[known][1],errorInfo[known][0]);const token=[...Object.keys(aliases),...Object.keys(errorInfo)].find(code=>String(error?.message||'').includes(code));const code=token?(aliases[token]||token):'SERVER_ERROR';return new CommandError(code,errorInfo[code][1],errorInfo[code][0]);}
function authority(ownerId){if(!uuid(ownerId))fail('UNAUTHORIZED');}
function bodyOnly(body,allowed){if(!object(body)||Object.keys(body).some(key=>!allowed.includes(key)))fail('INVALID_REQUEST');}
const bounded=(value,max)=>typeof value==='string'?value.slice(0,max):'';
const nullable=(value,max=160)=>typeof value==='string'?value.slice(0,max):null;
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const mutable=action=>action.type==='publish_insight'&&typeof action.title==='string'&&!!action.title.trim()||action.type==='create_task'&&typeof action.title==='string'&&!!action.title.trim()||action.type==='reschedule_task'&&id(action.taskId)&&date(action.plannedDate);
function actionView(action){
 if(!object(action)||!actionId(action.id)||!types.includes(action.type))return null;
 const references=Array.isArray(action.references)?action.references.filter(r=>object(r)&&id(r.id)&&typeof r.kind==='string'&&Number.isSafeInteger(r.version)&&r.version>0).slice(0,10).map(r=>({kind:r.kind,id:r.id,version:r.version})):[];
 return {id:action.id,type:action.type,...(action.type==='publish_insight'?{primary:references[0]||null,references}:{}),title:nullable(action.title),reason:action.type==='select_reflection'?'Trecho escolhido entre suas fontes autorizadas.':bounded(action.reason,300),taskId:id(action.taskId)?action.taskId:null,projectId:id(action.projectId)?action.projectId:null,priority:['urgente','alta','normal','baixa','nenhuma'].includes(action.priority)?action.priority:null,plannedDate:date(action.plannedDate)?action.plannedDate:null,plannedTime:typeof action.plannedTime==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(action.plannedTime)?action.plannedTime:null};
}
export function normalizeIntelligenceStatus(raw){
 if(!object(raw)||!/^\d{4}-\d{2}$/.test(raw.month||'')||!['spentMicrousd','reservedMicrousd','admissionLimitMicrousd','hardLimitMicrousd'].every(key=>integer(raw[key]))||!Array.isArray(raw.jobs))fail('SERVER_ERROR');
 const jobs=raw.jobs.slice(0,20).filter(job=>object(job)&&uuid(job.id)&&scopes.includes(job.scope)&&states.includes(job.status)).map(job=>{
  const rawActions=Array.isArray(job.actions)?job.actions.slice(0,5):[],actions=rawActions.map(actionView).filter(Boolean),seen=new Set(),unique=actions.filter(action=>{if(seen.has(action.id))return false;seen.add(action.id);return true;});
  // The SQL status compares the same semantic hash and local day as commit.
  // A workspace revision alone would also invalidate harmless navigation.
  const stale=job.status==='proposed'&&job.contextCurrent===false;
  const summary=stale?'Esta análise ficou desatualizada. Use Reavaliar contexto para obter uma nova proposta antes de aplicar.':bounded(job.summary,500);
  return {id:job.id,scope:job.scope,status:job.status,createdAt:bounded(job.createdAt,40),summary,actions:unique,canApply:job.status==='proposed'&&job.canApply===true&&job.contextCurrent===true&&Array.isArray(job.actions)&&job.actions.length<=5&&actions.length===rawActions.length&&unique.length===actions.length&&unique.some(mutable),canUndo:job.status==='applied'&&job.canUndo===true};
 });
 return {configured:raw.configured===true,enabled:raw.enabled===true,state:['unconfigured','disabled','pricing_expired','ready'].includes(raw.state)?raw.state:'unavailable',month:raw.month,spentMicrousd:raw.spentMicrousd,reservedMicrousd:raw.reservedMicrousd,admissionLimitMicrousd:raw.admissionLimitMicrousd,hardLimitMicrousd:raw.hardLimitMicrousd,jobs};
}

/** rpc(name,args) returns privileged RPC JSON. Owner comes only from server authentication. */
export function createIntelligenceGateway({rpc,today}={}){
 if(typeof rpc!=='function'||typeof today!=='function')throw Error('Gateway requires rpc and today(snapshot).');
 const safe=handler=>async(...args)=>{try{return await handler(...args);}catch(error){throw publicError(error);}};
 async function detail(ownerId,jobId){
  authority(ownerId);if(!uuid(jobId))fail('INVALID_REQUEST');
  const job=await rpc('gn_ai_detail',{p_owner_id:ownerId,p_job_id:jobId});
  if(!object(job)||job.ownerId!==ownerId||job.id!==jobId||!scopes.includes(job.scope))fail('NOT_FOUND');return job;
 }
 async function snapshotFor(ownerId,jobId){
  const snapshot=await rpc('gn_ai_validation_snapshot',{p_owner_id:ownerId,p_job_id:jobId});
  if(!object(snapshot)||snapshot.ownerId!==ownerId||!integer(snapshot.revision)||!Array.isArray(snapshot.entities))fail('FORBIDDEN');
  const day=await today(snapshot);if(!date(day))fail('SERVER_ERROR');return {snapshot,day};
 }
 async function applyId(jobId,selection){return 'ai-review:'+jobId+':'+(await requestHash([...selection].sort())).slice(0,24);}
 function appliedReplay(job,operationId){
  if(job.batch?.operationId!==operationId)fail('IDEMPOTENCY_CONFLICT');
  return {jobId:job.id,scope:job.scope,status:'applied',operationId,...(integer(job.batch.appliedRevision)?{revision:job.batch.appliedRevision}:{}),replayed:true};
 }
 function undoneReplay(job,operationId){if(job.batch?.undoOperationId!==operationId)fail('IDEMPOTENCY_CONFLICT');return {jobId:job.id,scope:job.scope,status:'undone',operationId,replayed:true};}
 const receipt=(result,jobId,scope,status,operationId)=>{
  if(!object(result)||!integer(result.revision))fail('SERVER_ERROR');
  return {jobId,scope,status,operationId,revision:result.revision,replayed:result.replayed===true};
 };
 return {
  status:safe(async ownerId=>{
   authority(ownerId);const status=normalizeIntelligenceStatus(await rpc('gn_ai_status',{p_owner_id:ownerId}));status.reflection=null;
   // The persisted job supplies an ID only; current source/policy/date authorize display.
   // No extra RPC for users/jobs without a reflection selection.
   for(const candidate of status.jobs.filter(j=>j.scope==='pessoal'&&['proposed','applied','noop'].includes(j.status)&&j.actions.some(a=>a.type==='select_reflection')).slice(0,3)){
    const job=await detail(ownerId,candidate.id),{snapshot,day}=await snapshotFor(ownerId,candidate.id);
    if(job.scope!=='pessoal'||!['proposed','applied','noop'].includes(job.status)||job.result?.context?.input?.today!==day)continue;
    const selection=job.result?.plan?.suggestions?.find(a=>a.type==='select_reflection')?.reflection;
    if(selection){status.reflection=resolveReflection(snapshot,selection,{ownerId,today:day});if(status.reflection)break;}
   }
   return status;
  }),
  review:safe(async(ownerId,body)=>{
   authority(ownerId);bodyOnly(body,['scope','requestId']);if(!scopes.includes(body.scope)||!uuid(body.requestId))fail('INVALID_REQUEST');
   const result=await rpc('gn_ai_review_request',{p_owner_id:ownerId,p_scope:body.scope,p_request_id:body.requestId});
   if(!object(result)||!['disabled',...states].includes(result.status)||result.id&&!uuid(result.id))fail('SERVER_ERROR');
   return {jobId:result.id||null,scope:body.scope,status:result.status,replayed:result.replayed===true};
  }),
  apply:safe(async(ownerId,body)=>{
   authority(ownerId);bodyOnly(body,['jobId','selectedActionIds']);const selection=body.selectedActionIds;
   if(!Array.isArray(selection)||selection.length<1||selection.length>5||selection.some(value=>!actionId(value))||new Set(selection).size!==selection.length)fail('INVALID_SELECTION');
   const job=await detail(ownerId,body.jobId),operationId=await applyId(job.id,selection);
   if(job.status==='applied')return appliedReplay(job,operationId);
   if(job.status!=='proposed')fail('JOB_NOT_APPLICABLE');
   const proposal=job.result?.proposal,context=job.result?.context;
   if(!object(proposal)||!Array.isArray(proposal.actions)||!object(context)||selection.some(value=>!proposal.actions.some(action=>action.id===value)))fail('INVALID_SELECTION');
   if(!proposal.actions.some(action=>selection.includes(action.id)&&mutable(action)))fail('NO_MUTABLE_ACTIONS');
   const {snapshot,day}=await snapshotFor(ownerId,job.id);
   const plan=planProposal(proposal,context,snapshot,{ownerId,scope:job.scope,today:day,operationId,reviewed:true,selectedActionIds:[...selection].sort(),actionsUsedToday:snapshot.actionsUsedToday??context.guard?.actionsUsedToday??0,insightsUsedToday:snapshot.insightsUsedToday??context.guard?.insightsUsedToday??0});
   if(!plan.command){const latest=await detail(ownerId,job.id);if(latest.status==='applied')return appliedReplay(latest,operationId);fail('NO_MUTABLE_ACTIONS');}
   const prepared=prepareCommand(snapshot.entities,plan.command,{today:day}),hash=await requestHash(plan.command);
   const result=await rpc('gn_ai_commit',{p_job_id:job.id,p_owner_id:ownerId,p_operation_id:operationId,p_request_hash:hash,p_base_revision:plan.command.baseRevision,p_changes:prepared.changes,p_links:prepared.links,p_journal:plan.journal,p_reviewed:true});
   return receipt(result,job.id,job.scope,'applied',operationId);
  }),
  undo:safe(async(ownerId,body)=>{
   authority(ownerId);bodyOnly(body,['jobId']);const job=await detail(ownerId,body.jobId),operationId='ai-undo:'+job.id;
   if(job.status==='undone')return undoneReplay(job,operationId);
   if(job.status!=='applied'||job.batch?.status!=='applied'||!id(job.batch.operationId)||!Array.isArray(job.journal)||!job.journal.length)fail('JOB_NOT_APPLICABLE');
   const {snapshot,day}=await snapshotFor(ownerId,job.id),plan={ownerId,scope:job.scope,operationId:job.batch.operationId,journal:job.journal};
   let command;
   try{command=buildUndoCommand(snapshot,plan,{ownerId,scope:job.scope,operationId,today:day});}catch(error){const latest=await detail(ownerId,job.id);if(latest.status==='undone')return undoneReplay(latest,operationId);throw error;}
   const prepared=prepareCommand(snapshot.entities,command,{today:day}),hash=await requestHash(command);
   const result=await rpc('gn_ai_undo',{p_job_id:job.id,p_owner_id:ownerId,p_operation_id:operationId,p_request_hash:hash,p_base_revision:command.baseRevision,p_changes:prepared.changes,p_links:prepared.links});
   return receipt(result,job.id,job.scope,'undone',operationId);
  }),
  dismiss:safe(async(ownerId,body)=>{
   authority(ownerId);bodyOnly(body,['jobId']);const job=await detail(ownerId,body.jobId);
   if(job.status==='cancelled')return {jobId:job.id,scope:job.scope,status:'cancelled',replayed:true};
   if(!['proposed','pending','budget_blocked','noop','failed'].includes(job.status))fail('JOB_NOT_DISMISSIBLE');
   const result=await rpc('gn_ai_dismiss',{p_owner_id:ownerId,p_job_id:job.id});if(result?.status!=='cancelled')fail('SERVER_ERROR');
   return {jobId:job.id,scope:job.scope,status:'cancelled',replayed:false};
  })
 };
}
