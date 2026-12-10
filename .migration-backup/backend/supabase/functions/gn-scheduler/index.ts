import {runCoreScheduler} from '../_shared/core-scheduler.mjs';
import {SCHEDULER_LIMITS} from '../_shared/study-scheduler.mjs';

function keyFromDictionary(name:string){try{const value=JSON.parse(Deno.env.get(name)||'{}');return value&&!Array.isArray(value)&&typeof value.default==='string'?value.default.trim():'';}catch{return '';}}
const url=Deno.env.get('SUPABASE_URL')||'',service=Deno.env.get('GN_SERVICE_KEY')||keyFromDictionary('SUPABASE_SECRET_KEYS')||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function coded(code:string){return Object.assign(new Error(code),{code});}
export async function handleScheduler(req:Request){
  if(req.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
  const token=req.headers.get('x-gn-scheduler-token')||'';
  if(!/^[a-f0-9]{64}$/.test(token))return json({error:'UNAUTHORIZED'},401);
  if(!url||!service)return json({error:'NOT_CONFIGURED'},503);
  const signal=AbortSignal.timeout(SCHEDULER_LIMITS.timeoutMs);
  async function rpc(name:string,body:unknown){
    const headers:Record<string,string>={apikey:service,'Content-Type':'application/json'};
    if(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(service))headers.Authorization='Bearer '+service;
    let response;try{response=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(body),signal});}catch{throw coded('NETWORK_UNCERTAIN');}
    const value=await response.json().catch(()=>null);
    if(!response.ok){const message=String(value?.message||'');for(const code of ['AUTOMATION_UNAVAILABLE','STALE_VERSION','LEASE_EXPIRED','FORBIDDEN','PROJECT_GOAL_WARNING'])if(message.includes(code))throw coded(code);throw coded('INVARIANT_VIOLATION');}
    return value;
  }
  try{
    if(await rpc('gn_scheduler_auth',{p_token:token})!==true)return json({error:'UNAUTHORIZED'},401);
    if(Number(req.headers.get('Content-Length')||0)>64)return json({error:'INVALID_REQUEST'},400);
    const body=await req.text();if(body.length>64||body.trim()&&body.trim()!=='{}')return json({error:'INVALID_REQUEST'},400);
    if(!Deno.env.get('OPENAI_API_KEY')?.trim())return json({status:'blocked',reason:'missing_key'});
    const runId=crypto.randomUUID();
    const result=await runCoreScheduler({
      claim:(id:string)=>rpc('gn_scheduler_claim',{p_run_id:id}),
      refresh:(id:string)=>rpc('gn_scheduler_refresh',{p_run_id:id}),
      commit:(id:string,plan:any)=>rpc('gn_scheduler_commit',{p_run_id:id,p_operation_id:plan.command.operationId,p_request_hash:plan.hash,p_base_revision:plan.command.baseRevision,p_changes:plan.prepared.changes,p_links:plan.prepared.links}),
      finish:(id:string,status:string,counts:unknown,code:string,cursor:string)=>rpc('gn_scheduler_finish',{p_run_id:id,p_status:status,p_counts:counts,p_code:code,p_cursor:cursor})
    },{runId});
    return json(result);
  }catch{return json({error:'SCHEDULER_UNAVAILABLE'},503);}
}
Deno.serve(handleScheduler);
