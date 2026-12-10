import {runIntelligence} from '../_shared/intelligence/worker.mjs';
function dictionaryKey(name:string){try{const data=JSON.parse(Deno.env.get(name)||'{}');return typeof data?.default==='string'?data.default.trim():'';}catch{return '';}}
const url=Deno.env.get('SUPABASE_URL')||'',service=Deno.env.get('GN_SERVICE_KEY')||dictionaryKey('SUPABASE_SECRET_KEYS')||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const coded=(code:string)=>Object.assign(new Error(code),{code});
export async function handleIntelligence(req:Request){
 if(req.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
 const token=req.headers.get('x-gn-scheduler-token')||'';if(!/^[a-f0-9]{64}$/.test(token))return json({error:'UNAUTHORIZED'},401);
 if(!url||!service)return json({error:'NOT_CONFIGURED'},503);
 async function rpc(name:string,body:unknown){
  const headers:Record<string,string>={apikey:service,'Content-Type':'application/json'};
  if(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(service))headers.Authorization='Bearer '+service;
  let response,value;try{response=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});value=await response.json();}catch{throw coded('NETWORK_UNCERTAIN');}
  if(!response.ok){const code=String(value?.message||'').match(/\b(AI_[A-Z_]+|AUTOMATION_UNAVAILABLE|STALE_VERSION|IDEMPOTENCY_CONFLICT|FORBIDDEN)\b/)?.[1];throw coded(code||'INVARIANT_VIOLATION');}return value;
 }
 try{
  if(await rpc('gn_scheduler_auth',{p_token:token})!==true)return json({error:'UNAUTHORIZED'},401);
  if(Number(req.headers.get('Content-Length')||0)>64)return json({error:'INVALID_REQUEST'},400);
  const body=await req.text();if(body.length>64||body.trim()&&body.trim()!=='{}')return json({error:'INVALID_REQUEST'},400);
  return json(await runIntelligence({rpc},{apiKey:Deno.env.get('OPENAI_API_KEY')||''}));
 }catch{return json({error:'INTELLIGENCE_UNAVAILABLE'},503);}
}
Deno.serve(handleIntelligence);
