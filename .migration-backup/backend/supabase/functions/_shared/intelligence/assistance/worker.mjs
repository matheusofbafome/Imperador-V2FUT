import {requestHash,canonical} from '../../validation.mjs';
import {schedulerDay} from '../../study-scheduler.mjs';
import {automationAvailability} from '../availability.mjs';
import {prepareOpenAIRequest,invokeOpenAI} from '../openai-adapter.mjs';
import {ASSISTANCE_SCHEMAS,validateAssistanceRequest,uuid,fail} from './contract.mjs';
import {buildAssistanceContext,compactAssistanceContext,restoreAssistanceContext} from './context.mjs';
import {validateAssistanceResult} from './validation.mjs';
import {loadConversation} from './conversation.mjs';
import {completeContinuation,continuationState} from './continuation.mjs';

const safeCode=e=>/^[A-Z][A-Z0-9_]{1,63}$/.test(e?.code||'')?e.code:'ASSISTANCE_FAILED';
const statusMap={pending:'pending',claimed:'pending',processing:'pending',validating:'pending',uncertain:'uncertain',budget_blocked:'budget_blocked',failed:'failed',cancelled:'cancelled',applied:'applied',disabled:'unavailable',pricing_expired:'unavailable',rate_limited:'rate_limited'};
export function assistanceResponse({jobId=null,purpose,status,requestHash:hash='',proposal=null,replayed=false,code,rateLimitReason,retryAfterSeconds,continuationState:continuation}={}){
 const rate=status==='rate_limited'&&['cooldown','in_progress','hourly_limit','cache_alias_limit'].includes(rateLimitReason)&&Number.isInteger(retryAfterSeconds)&&retryAfterSeconds>0&&retryAfterSeconds<=3600?{rateLimitReason,retryAfterSeconds}:{};
 return {jobId,purpose,status,requestHash:hash,proposal,replayed,...(code?{code}:{}),...rate,...(['next_step','question','sufficient'].includes(continuation)?{continuationState:continuation}:{})};
}

/** Not wired to HTTP/Cron until the additive assistance RPCs are installed.
 * snapshot(owner) must use the authenticated owner; rpc is backend service-only.
 * No operational entity write is performed here, including for guided plans.
 */
export async function runAssistance({rpc,snapshot},{ownerId,body,apiKey='',runId=crypto.randomUUID(),reservationId=crypto.randomUUID(),now=()=>Date.now(),invoke=invokeOpenAI,fetchImpl,signal}={}){
 if(!uuid(ownerId)||typeof rpc!=='function'||typeof snapshot!=='function')fail('UNAUTHORIZED');
 const request=validateAssistanceRequest(body),purpose=request.purpose;
 if(typeof apiKey!=='string'||!apiKey.trim()||apiKey.length>512||/[\r\n]/.test(apiKey))return assistanceResponse({purpose,status:'unavailable',code:'UNCONFIGURED'});
 let claim,reservation,dispatched=false,settled=false,settlementUnconfirmed=false,finished=false,completionAttempted=false,hash='';
 const result=(status,extra={})=>assistanceResponse({jobId:claim?.job?.id||null,purpose,status,requestHash:hash,...extra});
 const finish=async(status,context=null,proposal=null,code='')=>{await rpc('gn_ai_assist_finish',{p_owner_id:ownerId,p_job_id:claim.job.id,p_run_id:runId,p_status:status,p_context:context,p_proposal:proposal,p_code:code});finished=true;};
 try{
  const initial=await snapshot(ownerId),today=schedulerDay(initial),conversation=purpose==='guided_plan'?await loadConversation(rpc,initial,{scope:request.scope,previousJobIds:request.previousJobIds||[],now:now()}):[],context=buildAssistanceContext(initial,request,{ownerId,today,now:now(),conversation});
  if(purpose==='form_assist'&&!context.input.records.length&&!Object.values(context.input.form.fields).some(v=>typeof v==='string'&&v.trim().length>0||Array.isArray(v)&&v.length>0))return result('no_context');
  // Manual directed requests can evaluate an unverified model; automatic form hints cannot.
  const availability=automationAvailability(await rpc('gn_automation_availability',{p_owner_id:ownerId}),{hasKey:true,now:now()});
  if(purpose==='form_assist'?!availability.scopes[request.scope].available:!availability.available&&!availability.manualEvaluationAllowed)return result('unavailable',{code:'AUTOMATION_UNAVAILABLE'});
  hash=await requestHash({purpose,...(purpose==='guided_plan'&&!request.previousJobIds?.length?{conversationRoot:request.requestId}:{}),context:context.guard.inputFingerprint,policy:context.guard.policy,request:context.guard.requestFingerprint});
  claim=await rpc('gn_ai_assist_begin',{p_owner_id:ownerId,p_request_id:request.requestId,p_request_hash:hash,p_run_id:runId,p_purpose:purpose,p_scope:request.scope,p_source_refs:context.guard.refs,p_metadata:{formInstanceId:request.form?.instanceId||null,formKind:request.form?.kind||null,entityId:request.form?.entityId||null,entityVersion:request.form?.entityVersion||null,trigger:request.trigger||'directed_request',committedOperationId:request.committedOperationId||null,baseRevision:initial.revision,...(purpose==='guided_plan'?{previousJobIds:request.previousJobIds||[]}:{}),formReferences:context.guard.formRefs||[],...(context.guard.committedEntity?{committedEntity:context.guard.committedEntity}:{})}});
  if(!claim?.job&&['disabled','unavailable','rate_limited','budget_blocked'].includes(claim?.status))return result(statusMap[claim.status]||'unavailable',{rateLimitReason:claim.rateLimitReason,retryAfterSeconds:claim.retryAfterSeconds});
  if(!claim||!claim.job||!uuid(claim.job.id)||claim.job.ownerId!==ownerId||claim.job.purpose!==purpose||claim.job.scope!==request.scope||claim.requestHash!==hash)fail('FORBIDDEN');
  if(claim.status==='proposed'||claim.status==='noop'){
   const cachedContext=await restoreAssistanceContext(claim.context,initial,{ownerId,today,now:now()});
   const proposal=validateAssistanceResult(claim.proposal,cachedContext,initial,{ownerId,today,now:now()});
   return result(claim.status==='noop'?'no_suggestions':'ready',{proposal,replayed:true,continuationState:continuationState(cachedContext,proposal)});
  }
  if(claim.status!=='claimed')return result(statusMap[claim.status]||'unavailable',{replayed:true,rateLimitReason:claim.rateLimitReason,retryAfterSeconds:claim.retryAfterSeconds});
  if(!uuid(runId)||!uuid(reservationId))fail('INVALID_REQUEST');
  const schema=ASSISTANCE_SCHEMAS[purpose],preflight=prepareOpenAIRequest({config:claim.config,context:context.input,schema,purpose},{now});
  reservation=await rpc('gn_ai_reserve',{p_job_id:claim.job.id,p_run_id:runId,p_request_id:reservationId,p_input_tokens:preflight.inputTokenUpperBound,p_max_cost_microusd:preflight.maxCostMicrousd});
  if(reservation?.status!=='reserved')return result(statusMap[reservation?.status]||'unavailable');
  if(reservation.reservationId!==reservationId||canonical(reservation.config)!==canonical(claim.config))fail('AI_CONFIG_CHANGED');
  if(signal?.aborted)fail('ABORTED');
  // A lost authorization response is uncertain; never retry the OpenAI dispatch.
  dispatched=true;const permission=await rpc('gn_ai_begin_dispatch',{p_reservation_id:reservationId,p_run_id:runId});
  if(permission?.authorized!==true)return result(permission?.status==='month_changed'?'unavailable':statusMap[permission?.status]||'uncertain');
  const response=await invoke({config:reservation.config,context:context.input,schema,purpose,apiKey,reservationId,reservedMicrousd:reservation.maxCostMicrousd},{now,fetchImpl,signal});
  if(response.cost?.status!=='known'||!response.usage||!response.providerResponseId){await rpc('gn_ai_settle',{p_reservation_id:reservationId,p_outcome:'uncertain'});settled=true;return result('uncertain',{code:safeCode(response)});}
  const args={p_reservation_id:reservationId,p_outcome:response.status==='completed'?'completed':'failed',p_usage:response.usage,p_actual_cost_microusd:response.cost.microusd,p_provider_response_id:response.providerResponseId};
  let settlement;try{settlement=await rpc('gn_ai_settle',args);}catch(error){if(error.code!=='NETWORK_UNCERTAIN')throw error;settlementUnconfirmed=true;settlement=await rpc('gn_ai_settle',args);}settled=true;settlementUnconfirmed=false;
  const confirmed=response.status==='completed'&&settlement?.reviewRequired===false;
  const observation={p_reservation_id:reservationId,p_confirmed:confirmed,p_code:confirmed?'':settlement?.reviewRequired?'USAGE_REVIEW_REQUIRED':safeCode(response)};
  try{await rpc('gn_ai_record_inference',observation);}catch(error){if(error.code!=='NETWORK_UNCERTAIN')throw error;await rpc('gn_ai_record_inference',observation);}
  if(!confirmed){await finish('failed',null,null,observation.p_code);return result('failed',{code:observation.p_code});}
  const current=await snapshot(ownerId),validation={ownerId,today:schedulerDay(current),now:now()},checked=validateAssistanceResult(response.output,context,current,validation),proposal=validateAssistanceResult(Object.fromEntries(Object.entries(completeContinuation(checked,context)).filter(([name])=>!['requiresReview','expiresAt'].includes(name))),context,current,validation);
  const status=proposal.suggestions.length||proposal.nextSteps.length||proposal.plan.length||proposal.questions.length?'proposed':'noop';
  // Form drafts remain memory-only. Explicit conversation turns retain their current request for owner-scoped history.
  const durableProposal=Object.fromEntries(Object.entries(proposal).filter(([name])=>!['requiresReview','expiresAt'].includes(name)));
  completionAttempted=true;await finish(status,await compactAssistanceContext(context,hash),durableProposal);
  return result(status==='noop'?'no_suggestions':'ready',{proposal,continuationState:continuationState(context,proposal)});
 }catch(error){
  const code=safeCode(error);let uncertain=settlementUnconfirmed;
  if(reservation?.status==='reserved'&&!settled&&!settlementUnconfirmed){uncertain=dispatched;try{await rpc('gn_ai_settle',{p_reservation_id:reservation.reservationId,p_outcome:dispatched?'uncertain':'not_sent'});}catch{uncertain=true;}}
  if(completionAttempted)return result('pending',{code:'RESULT_UNCONFIRMED'});
  if(claim?.status==='claimed'&&!finished&&!uncertain){try{await finish('failed',null,null,code);}catch{/* Preserve charged result/lease for a safe status read. */}}
  if(['UNAUTHORIZED','FORBIDDEN','POLICY_DISABLED','FORBIDDEN_SCOPE','INVALID_REQUEST','INVALID_REFERENCE','FORBIDDEN_FIELD','IDEMPOTENCY_CONFLICT','STALE_CONVERSATION'].includes(code))throw error;
  return result(uncertain?'uncertain':code.startsWith('STALE_')?'stale':'failed',{code});
 }
}
