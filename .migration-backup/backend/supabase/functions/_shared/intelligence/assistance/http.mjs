import {CommandError,requestHash} from '../../validation.mjs';
import {schedulerDay} from '../../study-scheduler.mjs';
import {uuid,id,only,fail} from './contract.mjs';
import {validateAssistanceResult,prepareReviewedGuidedPlan,prepareReviewedGuidedUndo} from './validation.mjs';
import {restoreAssistanceContext} from './context.mjs';
import {runAssistance,assistanceResponse} from './worker.mjs';
import {conversationHistory} from './conversation.mjs';
import {continuationState} from './continuation.mjs';

const messages={STALE_CONVERSATION:[409,'O contexto desta conversa mudou ou expirou. Inicie uma nova conversa.'],UNAUTHORIZED:[401,'Entre novamente para continuar.'],FORBIDDEN:[403,'Assistência indisponível neste contexto.'],INVALID_REQUEST:[400,'Revise o pedido enviado à Atena.'],INVALID_SELECTION:[400,'Selecione os itens do plano que deseja criar.'],FORBIDDEN_FIELD:[400,'Este campo não permite preenchimento pela Atena.'],FORBIDDEN_SCOPE:[403,'Este contexto não permite esta assistência.'],POLICY_DISABLED:[409,'A Atena está desligada neste âmbito.'],STALE_REFERENCE:[409,'Um vínculo mudou. Atualize o contexto da sugestão.'],STALE_CONTEXT:[409,'O contexto mudou. Esta sugestão foi preservada sem aplicação.'],STALE_POLICY:[409,'As permissões da Atena mudaram.'],REVIEW_REQUIRED:[409,'Revise e selecione o plano antes de criar os registros.'],MISSING_PLAN_PARENT:[409,'Inclua o projeto ou a etapa que este item precisa.'],DUPLICATE_PLAN_ITEM:[409,'Há um item equivalente. Revise o plano para evitar duplicação.'],IDEMPOTENCY_CONFLICT:[409,'Este plano já foi aplicado com outra seleção.'],NOT_FOUND:[404,'Sugestão indisponível ou expirada.'],JOB_NOT_DISMISSIBLE:[409,'Esta sugestão já está em processamento ou encerrada.'],SERVER_ERROR:[503,'A Atena não confirmou esta operação. O trabalho manual continua disponível.']};
Object.assign(messages,{UNDO_CONFLICT:[409,'Há edições ou vínculos posteriores. Eles foram preservados; este plano não foi desfeito.'],UNDO_EXPIRED:[409,'O período de reversão deste plano terminou.']});
function publicError(error){const code=Object.hasOwn(messages,error?.code)?error.code:'SERVER_ERROR';return new CommandError(code,messages[code][1],messages[code][0]);}
const authority=owner=>{if(!uuid(owner))fail('UNAUTHORIZED');};
const terminal={pending:'pending',claimed:'pending',processing:'pending',validating:'pending',budget_blocked:'budget_blocked',uncertain:'uncertain',failed:'failed',cancelled:'cancelled',applied:'applied',undone:'undone'};
function appliedResult(receipt,jobId,operationId,selectedItemIds,{replayed=false}={}){
 if(receipt?.operationId!==operationId||!Number.isSafeInteger(receipt.revision))fail('SERVER_ERROR');
 const entities=Array.isArray(receipt.entities)?receipt.entities.filter(row=>row&&['project','project_section','task','study_subject'].includes(row.kind)&&id(row.id)&&row.id.startsWith('atena:'+jobId+':')&&selectedItemIds.includes(row.id.slice(('atena:'+jobId+':').length))&&Number.isSafeInteger(row.version)&&row.version>0):[];
 const created=entities.map(row=>({localId:row.id.slice(('atena:'+jobId+':').length),kind:row.kind,id:row.id,version:row.version}));
 return {jobId,status:'applied',operationId,revision:receipt.revision,created,entities,replayed:replayed||receipt.replayed===true};
}
/** @param {any} options Backend-owned authenticated dependencies; validated before use. */
export function createAssistanceGateway({rpc,snapshot,apiKey='',now=()=>Date.now(),invoke,fetchImpl}={}){
 if(typeof rpc!=='function'||typeof snapshot!=='function')throw Error('Assistance requires authenticated snapshot and service RPC.');
 const safe=fn=>async(...args)=>{try{return await fn(...args);}catch(error){throw publicError(error);}};
 async function detail(ownerId,jobId){authority(ownerId);if(!uuid(jobId))fail('INVALID_REQUEST');const job=await rpc('gn_ai_assist_detail',{p_owner_id:ownerId,p_job_id:jobId});if(!job||job.ownerId!==ownerId||job.id!==jobId||!['form_assist','guided_plan'].includes(job.purpose))fail('NOT_FOUND');return job;}
 const key=()=>typeof apiKey==='function'?apiKey():apiKey;
 return {
  history:safe(async(ownerId)=>{authority(ownerId);const current=await snapshot(ownerId),history=await rpc('gn_ai_assist_history',{p_owner_id:ownerId});return {...history,conversations:await conversationHistory(rpc,current,{now:now()})};}),
  request:safe((ownerId,body)=>runAssistance({rpc,snapshot},{ownerId,body,apiKey:key(),now,invoke,fetchImpl})),
  read:safe(async(ownerId,jobId)=>{
   const job=await detail(ownerId,jobId);let proposal=null,status=terminal[job.status]||'unavailable',continuation;
   if(['proposed','noop'].includes(job.status)){const current=await snapshot(ownerId),args={ownerId,today:schedulerDay(current),now:now()},context=await restoreAssistanceContext(job.context,current,args);proposal=validateAssistanceResult(job.proposal,context,current,args);status=job.status==='noop'?'no_suggestions':'ready';continuation=continuationState(context,proposal);}
   return assistanceResponse({jobId:job.id,purpose:job.purpose,status,requestHash:job.requestHash,proposal,replayed:true,continuationState:continuation});
  }),
  apply:safe(async(ownerId,body)=>{
   authority(ownerId);only(body,['jobId','selectedItemIds']);if(!Array.isArray(body.selectedItemIds)||!body.selectedItemIds.length||body.selectedItemIds.length>8||body.selectedItemIds.some(id=>typeof id!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,29}$/.test(id))||new Set(body.selectedItemIds).size!==body.selectedItemIds.length)fail('INVALID_SELECTION');
   const job=await detail(ownerId,body.jobId);if(job.purpose!=='guided_plan'||job.status==='undone')fail('REVIEW_REQUIRED');
   const selectionHash=await requestHash([...body.selectedItemIds].sort()),operationId='atena-review:'+job.id+':'+selectionHash.slice(0,20);
   // Receipt first: lost HTTP response must not recreate or reject already-created entities.
   if(job.receipt){if(job.receipt.operationId!==operationId)fail('IDEMPOTENCY_CONFLICT');return appliedResult(job.receipt,job.id,operationId,body.selectedItemIds,{replayed:true});}
   if(job.status!=='proposed')fail('REVIEW_REQUIRED');
   const current=await snapshot(ownerId),argsContext={ownerId,today:schedulerDay(current),now:now()},context=await restoreAssistanceContext(job.context,current,argsContext),plan=await prepareReviewedGuidedPlan(job.proposal,context,current,{...argsContext,jobId:job.id,selectedItemIds:body.selectedItemIds,reviewed:true});
   const args={p_owner_id:ownerId,p_job_id:job.id,p_operation_id:plan.operationId,p_request_hash:plan.requestHash,p_base_revision:plan.command.baseRevision,p_selected_item_ids:[...body.selectedItemIds].sort(),p_changes:plan.prepared.changes,p_links:plan.prepared.links,p_journal:plan.journal,p_action_count:plan.actionCount};
   let receipt;try{receipt=await rpc('gn_ai_assist_apply',args);}catch(error){if(error.code!=='NETWORK_UNCERTAIN')throw error;receipt=await rpc('gn_ai_assist_apply',args);}
   return appliedResult(receipt,job.id,operationId,body.selectedItemIds);
  }),
  dismiss:safe(async(ownerId,body)=>{authority(ownerId);only(body,['jobId']);const job=await detail(ownerId,body.jobId);if(job.status==='cancelled')return {jobId:job.id,status:'cancelled',replayed:true};if(!['proposed','pending','noop','budget_blocked','failed'].includes(job.status))fail('JOB_NOT_DISMISSIBLE');const result=await rpc('gn_ai_assist_dismiss',{p_owner_id:ownerId,p_job_id:job.id});if(result?.status!=='cancelled')fail('SERVER_ERROR');return {jobId:job.id,status:'cancelled',replayed:false};}),
  undo:safe(async(ownerId,body)=>{
   authority(ownerId);only(body,['jobId']);const job=await detail(ownerId,body.jobId),operationId='atena-undo:'+job.id;
   if(job.purpose!=='guided_plan')fail('UNDO_CONFLICT');
   const result=(receipt,replayed=false)=>{if(receipt?.operationId!==operationId||!Number.isSafeInteger(receipt.revision))fail('SERVER_ERROR');return {jobId:job.id,status:'undone',operationId,revision:receipt.revision,replayed:replayed||receipt.replayed===true};};
   if(job.status==='undone')return result(job.undoReceipt,true);
   const current=await snapshot(ownerId),plan=await prepareReviewedGuidedUndo(job,current,{ownerId,today:schedulerDay(current)});
   const args={p_owner_id:ownerId,p_job_id:job.id,p_operation_id:operationId,p_request_hash:plan.requestHash,p_base_revision:plan.command.baseRevision,p_changes:plan.prepared.changes,p_links:plan.prepared.links};
   let receipt;try{receipt=await rpc('gn_ai_assist_undo',args);}catch(error){if(error.code!=='NETWORK_UNCERTAIN')throw error;receipt=await rpc('gn_ai_assist_undo',args);}return result(receipt);
  })
 };
}
