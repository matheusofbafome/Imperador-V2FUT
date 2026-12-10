import {buildContext,eligibleTriggerReferences,planProposal,PROPOSAL_SCHEMA} from './context-actions.mjs';
import {prepareOpenAIRequest,invokeOpenAI} from './openai-adapter.mjs';
import {prepareCommand,requestHash,canonical} from '../validation.mjs';
import {schedulerDay} from '../study-scheduler.mjs';

export const INTELLIGENCE_LIMITS={entities:5000,contextBytes:16384,resultBytes:60000,timeoutMs:100000};
const fail=code=>{throw Object.assign(new Error(code),{code});};
const bytes=value=>new TextEncoder().encode(JSON.stringify(value)).length;
const safeCode=error=>/^[A-Z][A-Z0-9_]{1,60}$/.test(error?.code||'')?error.code:'AI_WORKER_FAILED';
/** One claimed job, one paid dispatch. All RPCs are service-only; no owner comes from HTTP. */
export async function runIntelligence({rpc},{apiKey='',runId=crypto.randomUUID(),requestId=crypto.randomUUID(),now=()=>Date.now(),invoke=invokeOpenAI,fetchImpl,signal}={}){
 if(typeof apiKey!=='string'||!apiKey.trim()||apiKey.length>512||/[\r\n]/.test(apiKey))return {status:'unconfigured'};
 const start=now();let claim,reservation,dispatchStarted=false,settled=false,finished=false,uncertain=false,settlementUnconfirmed=false;
 const finish=async(status,result={})=>{await rpc('gn_ai_finish',{p_job_id:claim.job.id,p_run_id:runId,p_status:status,p_result:result});finished=true;};
 const snapshot=async()=>{
  const value=await rpc('gn_ai_validation_snapshot',{p_owner_id:claim.job.ownerId,p_job_id:claim.job.id});
  if(value?.ownerId!==claim.job.ownerId||value.schemaVersion!==1||!Array.isArray(value.entities)||value.entities.length>INTELLIGENCE_LIMITS.entities)fail('AI_SNAPSHOT_INVALID');
  return value;
 };
 try{
  const tick=await rpc('gn_ai_tick',{});if(tick.status!=='ready')return {status:tick.status};
  claim=await rpc('gn_ai_claim',{p_run_id:runId});if(claim.status!=='claimed')return {status:claim.status};
  const before=await snapshot(),today=schedulerDay(before),ownerId=claim.job.ownerId,scope=claim.job.scope;
  // Root eligibility is checked on the authorized snapshot before prompt truncation.
  // Otherwise an edited record omitted from a general preview can never become a root.
  const trigger={type:claim.job.triggerType==='daily'?'daily':'domain_event',date:today,refs:eligibleTriggerReferences(before,{ownerId,scope,today,refs:claim.job.sourceRefs||[]}).slice(0,30)};
  const options={ownerId,scope,today,trigger,maxBytes:INTELLIGENCE_LIMITS.contextBytes,maxRecords:60,maxActionsPerRun:claim.config.maxActionsPerRun,actionsUsedToday:before.actionsUsedToday||0,insightsUsedToday:before.insightsUsedToday||0};
  if(claim.job.triggerType!=='daily'&&claim.job.sourceRefs?.length&&!trigger.refs.length&&claim.job.sourceRefs.every(r=>r.kind==='source'||r.kind.startsWith('health_'))){await finish('noop',{reason:'NO_AUTHORIZED_SOURCE'});return {status:'noop',jobId:claim.job.id};}
  const context=buildContext(before,options);
  if(!context.input.records.length||context.guard.dayPolicy.refs.some(r=>r.maxActions===0)){await finish('noop',{reason:'NO_ELIGIBLE_CONTEXT'});return {status:'noop',jobId:claim.job.id};}
  const preflight=prepareOpenAIRequest({config:claim.config,context:context.input,schema:PROPOSAL_SCHEMA},{now});
  reservation=await rpc('gn_ai_reserve',{p_job_id:claim.job.id,p_run_id:runId,p_request_id:requestId,p_input_tokens:preflight.inputTokenUpperBound,p_max_cost_microusd:preflight.maxCostMicrousd});
  if(reservation.status!=='reserved')return {status:reservation.status,jobId:claim.job.id};
  if(canonical(reservation.config)!==canonical(claim.config))fail('AI_CONFIG_CHANGED');
  if(signal?.aborted||now()-start>INTELLIGENCE_LIMITS.timeoutMs-50000)fail('AI_WORKER_TIMEOUT');
  // A lost dispatch-authorization response is uncertain; never send anyway or refund it.
  dispatchStarted=true;
  const permission=await rpc('gn_ai_begin_dispatch',{p_reservation_id:reservation.reservationId,p_run_id:runId});
  if(permission.authorized!==true)return {status:permission.status||'dispatch_denied',jobId:claim.job.id};
  const result=await invoke({config:reservation.config,context:context.input,schema:PROPOSAL_SCHEMA,apiKey,reservationId:reservation.reservationId,reservedMicrousd:reservation.maxCostMicrousd},{now,fetchImpl,signal});
  if(result.cost?.status!=='known'||!result.usage||!result.providerResponseId){
   uncertain=true;await rpc('gn_ai_settle',{p_reservation_id:reservation.reservationId,p_outcome:'uncertain'});settled=true;
   return {status:'uncertain',jobId:claim.job.id,code:result.code};
  }
  const settlementArgs={p_reservation_id:reservation.reservationId,p_outcome:result.status==='completed'?'completed':'failed',p_usage:result.usage,p_actual_cost_microusd:result.cost.microusd,p_provider_response_id:result.providerResponseId};
  let settlement;try{settlement=await rpc('gn_ai_settle',settlementArgs);}catch(error){if(error.code!=='NETWORK_UNCERTAIN')throw error;settlementUnconfirmed=true;settlement=await rpc('gn_ai_settle',settlementArgs);}settled=true;settlementUnconfirmed=false;
  const confirmed=result.status==='completed'&&!settlement.reviewRequired;
  const observation={p_reservation_id:reservation.reservationId,p_confirmed:confirmed,p_code:confirmed?'':settlement.reviewRequired?'USAGE_REVIEW_REQUIRED':safeCode(result)};
  try{await rpc('gn_ai_record_inference',observation);}catch(error){if(error.code!=='NETWORK_UNCERTAIN')throw error;await rpc('gn_ai_record_inference',observation);}
  if(!confirmed){await finish('failed',{reason:settlement.reviewRequired?'USAGE_REVIEW_REQUIRED':result.code});return {status:'failed',jobId:claim.job.id};}
  const current=await snapshot(),currentDay=schedulerDay(current),operationId='ai:'+claim.job.id;
  const plan=planProposal(result.output,context,current,{ownerId,scope,today:currentDay,operationId,actionsUsedToday:current.actionsUsedToday||0,insightsUsedToday:current.insightsUsedToday||0});
  const stored={context,proposal:result.output,plan};if(bytes(stored)>INTELLIGENCE_LIMITS.resultBytes)fail('AI_RESULT_LIMIT');
  await finish(plan.status==='no_change'?'noop':'proposed',stored);
  if(!plan.command||claim.job.manual===true)return {status:plan.status==='no_change'?'noop':'proposed',jobId:claim.job.id};
  const prepared=prepareCommand(current.entities,plan.command,{today:currentDay}),hash=await requestHash(plan.command);
  const commitArgs={p_job_id:claim.job.id,p_owner_id:ownerId,p_operation_id:operationId,p_request_hash:hash,p_base_revision:plan.command.baseRevision,p_changes:prepared.changes,p_links:prepared.links,p_journal:plan.journal,p_reviewed:false};
  let receipt;try{receipt=await rpc('gn_ai_commit',commitArgs);}catch(error){if(error.code!=='NETWORK_UNCERTAIN')throw error;receipt=await rpc('gn_ai_commit',commitArgs);}
  if(receipt?.operationId!==operationId||!Number.isSafeInteger(receipt.revision))fail('AI_INVALID_RECEIPT');
  return {status:'applied',jobId:claim.job.id,replayed:!!receipt.replayed};
 }catch(error){
  const code=safeCode(error);
  if(settlementUnconfirmed)uncertain=true;
  if(reservation?.status==='reserved'&&!settled&&!settlementUnconfirmed){uncertain=dispatchStarted;try{await rpc('gn_ai_settle',{p_reservation_id:reservation.reservationId,p_outcome:dispatchStarted?'uncertain':'not_sent'});settled=true;}catch{/* The durable lease retains dispatched cost and releases only never-dispatched reservations. */}}
  const reviewRequired=finished;
  if(claim?.status==='claimed'&&!finished&&!uncertain){try{await finish('failed',{reason:code});}catch{/* Uncertain reservations cannot be turned into a free failed attempt. */}}
  return {status:uncertain?'uncertain':reviewRequired?'review_required':'failed',...(claim?.job?.id?{jobId:claim.job.id}:{}),code};
 }
}
