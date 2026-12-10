import {CommandError, LIMITS, validateCommand, prepareCommand, requestHash} from '../_shared/validation.mjs';
import {createIntelligenceGateway} from '../_shared/intelligence/http.mjs';
import {createImportGateway} from '../_shared/importacao/http.mjs';
import {schedulerDay} from '../_shared/study-scheduler.mjs';
import {automationAvailability} from '../_shared/intelligence/availability.mjs';
import {createAssistanceGateway} from '../_shared/intelligence/assistance/http.mjs';
import {createLifecycleGateway} from '../_shared/lifecycle.mjs';

const url=Deno.env.get('SUPABASE_URL')||'';
function defaultKey(name:string){
  try{const dictionary=JSON.parse(Deno.env.get(name)||'{}');return dictionary&&typeof dictionary==='object'&&!Array.isArray(dictionary)&&typeof dictionary.default==='string'?dictionary.default.trim():'';}catch{return '';}
}
const service=Deno.env.get('GN_SERVICE_KEY')||defaultKey('SUPABASE_SECRET_KEYS')||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
const publishable=Deno.env.get('GN_PUBLISHABLE_KEY')||defaultKey('SUPABASE_PUBLISHABLE_KEYS')||Deno.env.get('SUPABASE_ANON_KEY')||'';
const allowedOrigins=new Set((Deno.env.get('GN_ALLOWED_ORIGINS')||'').split(',').map(x=>x.trim()).filter(Boolean));
const publicMessages:Record<string,string>={
  UNAUTHORIZED:'Entre novamente para continuar.',FORBIDDEN:'Acesso não autorizado.',
  AUTOMATION_UNAVAILABLE:'Novas automações estão suspensas enquanto a ATENA estiver indisponível. Consulta e gravação manual continuam disponíveis.',
  STALE_VERSION:'Os dados mudaram. Atualize antes de aplicar; nenhuma alteração parcial foi gravada.',
  IDEMPOTENCY_CONFLICT:'Este identificador já pertence a outra operação.',
  INVARIANT_VIOLATION:'A operação não respeita os vínculos, datas ou valores atuais.',
  SERVER_ERROR:'Não foi possível concluir agora. O identificador permite retentar com segurança.'
};
function headers(origin:string|null){const h:Record<string,string>={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};if(origin&&allowedOrigins.has(origin)){h['Access-Control-Allow-Origin']=origin;h['Access-Control-Allow-Headers']='authorization, apikey, content-type, x-client-info';h['Access-Control-Allow-Methods']='GET, POST, OPTIONS';}return h;}
function reply(body:unknown,status:number,origin:string|null){return new Response(JSON.stringify(body),{status,headers:headers(origin)});}
async function api(path:string,opts:{token?:string;admin?:boolean;body?:unknown;method?:string}={}){
  const key=opts.admin?service:publishable;
  const requestHeaders:Record<string,string>={apikey:key,'Content-Type':'application/json'};
  // Opaque sb_secret_/sb_publishable_ keys belong only in apikey, never in Bearer.
  const bearer=opts.token||(opts.admin&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)?key:'');
  if(bearer)requestHeaders.Authorization='Bearer '+bearer;
  const response=await fetch(url+path,{method:opts.method||'GET',headers:requestHeaders,body:opts.body===undefined?undefined:JSON.stringify(opts.body)});
  const body=await response.json().catch(()=>null);if(!response.ok){const details=String(body?.message||'');const aiCode=path.startsWith('/rest/v1/rpc/gn_ai_')?details.match(/\b(AI_[A-Z_]+|STALE_CONTEXT|STALE_REFERENCE|STALE_POLICY|INVALID_REQUEST|INVALID_SELECTION|INVALID_PROPOSAL|INVALID_CONTEXT|INVALID_REFERENCE|REVIEW_REQUIRED|FORBIDDEN_ACTION|MISSING_PLAN_PARENT|NOT_FOUND|JOB_NOT_DISMISSIBLE)\b/)?.[0]:null;const code=details.includes('AUTOMATION_UNAVAILABLE')?'AUTOMATION_UNAVAILABLE':aiCode|| (details.includes('STALE_VERSION')?'STALE_VERSION':details.includes('IDEMPOTENCY_CONFLICT')?'IDEMPOTENCY_CONFLICT':response.status===401?'UNAUTHORIZED':response.status===403||details.includes('FORBIDDEN')?'FORBIDDEN':'INVARIANT_VIOLATION');throw new CommandError(code,publicMessages[code]||publicMessages.INVARIANT_VIOLATION,code==='AUTOMATION_UNAVAILABLE'||code==='STALE_VERSION'||code==='IDEMPOTENCY_CONFLICT'?409:code==='UNAUTHORIZED'?401:code==='FORBIDDEN'?403:422);}return body;
}
const intelligence=createIntelligenceGateway({rpc:(name:string,args:unknown)=>api('/rest/v1/rpc/'+name,{admin:true,method:'POST',body:args}),today:schedulerDay});
async function authenticate(req:Request){
  const auth=req.headers.get('Authorization')||'';if(!/^Bearer [A-Za-z0-9._-]+$/.test(auth))throw new CommandError('UNAUTHORIZED',publicMessages.UNAUTHORIZED,401);
  const token=auth.slice(7),user=await api('/auth/v1/user',{token});if(!user?.id||user.is_anonymous)throw new CommandError('FORBIDDEN',publicMessages.FORBIDDEN,403);
  const rows=await api('/rest/v1/gn_allowed_owner?select=user_id,active&user_id=eq.'+encodeURIComponent(user.id),{token});if(!rows?.some((x:{user_id:string;active:boolean})=>x.user_id===user.id&&x.active))throw new CommandError('FORBIDDEN',publicMessages.FORBIDDEN,403);
  return {id:user.id,token};
}
function dayAt(timezone:string){try{return new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}catch{throw new CommandError('INVALID_ENTITY','Fuso de horário inválido.');}}
Deno.serve(async(req:Request)=>{
  const origin=req.headers.get('Origin');if(origin&&!allowedOrigins.has(origin))return reply({error:{code:'FORBIDDEN',message:publicMessages.FORBIDDEN}},403,null);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:headers(origin)});
  try{
    if(!url||!service||!publishable)throw new CommandError('SERVER_ERROR',publicMessages.SERVER_ERROR,503);
    const user=await authenticate(req),pathname=new URL(req.url).pathname;
    const assistance=createAssistanceGateway({rpc:(name:string,args:unknown)=>api('/rest/v1/rpc/'+name,{admin:true,method:'POST',body:args}),snapshot:async()=>({...await api('/rest/v1/rpc/gn_bootstrap',{token:user.token,method:'POST',body:{}}),ownerId:user.id}),apiKey:Deno.env.get('OPENAI_API_KEY')||''});
    const assistRead=pathname.match(/\/intelligence\/assist\/([a-f\d-]{36})$/i)?.[1];
    if(req.method==='GET'&&pathname.endsWith('/intelligence/assist/history'))return reply(await assistance.history(user.id),200,origin);
    if(req.method==='GET'&&assistRead)return reply(await assistance.read(user.id,assistRead),200,origin);
    if(req.method==='GET'&&(pathname.endsWith('/bootstrap')||pathname.endsWith('/gn-api'))){
      const snapshot=await api('/rest/v1/rpc/gn_bootstrap',{token:user.token,method:'POST',body:{}});
      let scheduler={mode:'deterministic-study',configured:false,enabled:false,healthy:false,lastRunAt:null,lastSuccessAt:null,lastStatus:'unavailable',lastErrorCode:null};
      const [schedule,ai,aiSchedule,availability]=await Promise.allSettled([api('/rest/v1/rpc/gn_scheduler_status',{admin:true,method:'POST',body:{}}),intelligence.status(user.id),api('/rest/v1/rpc/gn_ai_scheduler_status',{admin:true,method:'POST',body:{}}),api('/rest/v1/rpc/gn_automation_availability',{admin:true,method:'POST',body:{p_owner_id:user.id}})]);
      if(schedule.status==='fulfilled')scheduler=schedule.value;
      const aiStatus=ai.status==='fulfilled'?ai.value:undefined;
      if(aiStatus?.configured&&!Deno.env.get('OPENAI_API_KEY')){aiStatus.configured=false;aiStatus.state='unconfigured';}
      else if(aiStatus?.configured&&aiStatus.enabled&&aiStatus.state==='ready'&&(aiSchedule.status!=='fulfilled'||!aiSchedule.value?.enabled))aiStatus.state='paused';
      const automation=automationAvailability(availability.status==='fulfilled'?availability.value:null,{hasKey:!!Deno.env.get('OPENAI_API_KEY')?.trim()});
      if(!automation.available)scheduler={...scheduler,healthy:false};
      return reply({...snapshot,...(aiStatus?{intelligence:aiStatus}:{}),capabilities:{private:true,openai:automation.available,scheduler,automationAvailability:automation}},200,origin);
    }
    const aiAction=pathname.match(/\/intelligence\/(review|apply|undo|dismiss)$/)?.[1] as 'review'|'apply'|'undo'|'dismiss'|undefined;
    const assistAction=pathname.endsWith('/intelligence/assist')?'request':pathname.match(/\/intelligence\/assist\/(apply|dismiss|undo)$/)?.[1] as 'apply'|'dismiss'|'undo'|undefined;
    const importAction=pathname.match(/\/import\/(preview|apply)$/)?.[1] as 'preview'|'apply'|undefined;
    const lifecycleAction=pathname.match(/\/lifecycle\/(preview|apply)$/)?.[1] as 'preview'|'apply'|undefined;
    if(req.method!=='POST'||!pathname.endsWith('/command')&&!aiAction&&!importAction&&!assistAction&&!lifecycleAction)return reply({error:{code:'NOT_FOUND',message:'Operação indisponível.'}},404,origin);
    if(Number(req.headers.get('Content-Length')||0)>LIMITS.requestBytes)throw new CommandError('INVALID_COMMAND','Lote excede o limite.',413);
    const body=await req.text();if(new TextEncoder().encode(body).length>LIMITS.requestBytes)throw new CommandError('INVALID_COMMAND','Lote excede o limite.',413);
    let command;try{command=JSON.parse(body);}catch{throw new CommandError('INVALID_COMMAND','JSON inválido.');}
    if(lifecycleAction){
      const lifecycle=createLifecycleGateway({
        snapshot:async()=>({...await api('/rest/v1/rpc/gn_bootstrap',{token:user.token,method:'POST',body:{}}),ownerId:user.id}),
        prior:async(_owner:string,operationId:string)=>(await api('/rest/v1/gn_operations?select=request_hash,result&owner_id=eq.'+encodeURIComponent(user.id)+'&operation_id=eq.'+encodeURIComponent(operationId),{admin:true}))[0]||null,
        commit:(_owner:string,c:any,hash:string,p:any)=>api('/rest/v1/rpc/gn_commit',{admin:true,method:'POST',body:{p_owner:user.id,p_operation_id:c.operationId,p_request_hash:hash,p_base_revision:c.baseRevision,p_scope:c.scope,p_changes:p.changes,p_links:p.links,p_finance:[],p_reason:c.reason}}),
        today:schedulerDay
      });
      return reply(await lifecycle[lifecycleAction](user.id,command),200,origin);
    }
    if(assistAction)return reply(await assistance[assistAction](user.id,command),200,origin);
    if(aiAction){if(aiAction==='review'&&!Deno.env.get('OPENAI_API_KEY')?.trim())throw new CommandError('AUTOMATION_UNAVAILABLE',publicMessages.AUTOMATION_UNAVAILABLE,409);return reply(await intelligence[aiAction](user.id,command),200,origin);}
    if(importAction){
      const importer=createImportGateway({
        snapshot:async()=>({...await api('/rest/v1/rpc/gn_bootstrap',{token:user.token,method:'POST',body:{}}),ownerId:user.id}),
        prior:async(_owner:string,operationId:string)=>(await api('/rest/v1/gn_operations?select=request_hash,result&owner_id=eq.'+encodeURIComponent(user.id)+'&operation_id=eq.'+encodeURIComponent(operationId),{admin:true}))[0]||null,
        commit:(_owner:string,importCommand:any,hash:string,prepared:any)=>api('/rest/v1/rpc/gn_commit',{admin:true,method:'POST',body:{p_owner:user.id,p_operation_id:importCommand.operationId,p_request_hash:hash,p_base_revision:importCommand.baseRevision,p_scope:'pessoal',p_changes:prepared.changes,p_links:prepared.links,p_finance:[],p_reason:importCommand.reason}}),
        today:schedulerDay
      });
      return reply(await importer[importAction](user.id,command),200,origin);
    }
    validateCommand(command);
    const hash=await requestHash(command);
    // The operation receipt is checked before revalidation: a lost response is safely replayed.
    const prior=await api('/rest/v1/gn_operations?select=request_hash,result&owner_id=eq.'+encodeURIComponent(user.id)+'&operation_id=eq.'+encodeURIComponent(command.operationId),{admin:true});
    if(prior.length){if(prior[0].request_hash!==hash)throw new CommandError('IDEMPOTENCY_CONFLICT',publicMessages.IDEMPOTENCY_CONFLICT,409);return reply({...prior[0].result,replayed:true},200,origin);}
    if(command.automation===true&&!Deno.env.get('OPENAI_API_KEY')?.trim())throw new CommandError('AUTOMATION_UNAVAILABLE',publicMessages.AUTOMATION_UNAVAILABLE,409);
    const snapshot=await api('/rest/v1/rpc/gn_bootstrap',{token:user.token,method:'POST',body:{}});
    if(snapshot.revision!==command.baseRevision)return reply({error:{code:'STALE_VERSION',message:publicMessages.STALE_VERSION,revision:snapshot.revision}},409,origin);
    const preferences=snapshot.entities.find((e:{kind:string;deleted:boolean;data:{timezone?:string}})=>e.kind==='runtime_preferences'&&!e.deleted&&e.data.timezone);
    const prepared=prepareCommand(snapshot.entities,command,{today:dayAt(preferences?.data.timezone||'UTC')});
    const result=await api('/rest/v1/rpc/'+(command.automation===true?'gn_commit_automatic':'gn_commit'),{admin:true,method:'POST',body:{p_owner:user.id,p_operation_id:command.operationId,p_request_hash:hash,p_base_revision:command.baseRevision,p_scope:command.scope,p_changes:prepared.changes,p_links:prepared.links,p_finance:command.finance||[],p_reason:command.reason||''}});
    return reply({...result,...(prepared.warnings?.length?{warnings:prepared.warnings}:{})},200,origin);
  }catch(error){if(error instanceof CommandError)return reply({error:{code:error.code,message:error.message,...(error.details?{details:error.details}:{})}},error.status,origin);return reply({error:{code:'SERVER_ERROR',message:publicMessages.SERVER_ERROR}},500,origin);}
});
