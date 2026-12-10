import { createClient } from '@supabase/supabase-js';
import type { Bootstrap, Command, Receipt } from './data/types';
import type {ImportSelection,ImportPreview,ImportRequest,ImportResult} from './features/conhecimento/importacao/types';
import type {AssistanceRequest,AssistanceResult,ApplyResult,AssistanceHistory} from './features/assistencia/types';
import type {LifecycleTarget,LifecyclePreview,LifecycleRequest} from './features/tarefas/exclusao/types';

const environment=import.meta.env||{};
const url=environment.VITE_SUPABASE_URL as string|undefined;
const key=environment.VITE_SUPABASE_PUBLISHABLE_KEY as string|undefined;
export const configured=!!url&&!!key&&/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url);
export const supabase=configured?createClient(url!,key!,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'pkce'}}):null;
export class ApiFailure extends Error {constructor(public code:string,message:string,public status:number){super(message);}}
async function request<T>(path:string,body?:unknown,timeout=20000):Promise<T>{
 if(!supabase)throw new ApiFailure('CONFIGURATION','A conexão ainda não foi configurada.',0);
 const {data:{session}}=await supabase.auth.getSession();
 if(!session)throw new ApiFailure('UNAUTHORIZED','Entre novamente para continuar.',401);
 let response:Response;
 try{response=await fetch(`${url}/functions/v1/gn-api/${path}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${session.access_token}`,apikey:key!,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(timeout)});}catch{throw new ApiFailure('NETWORK','A conexão foi interrompida. A alteração ainda não foi confirmada.',0);}
 const data=await response.json().catch(()=>null);
 if(!response.ok)throw new ApiFailure(data?.error?.code||'SERVER_ERROR',data?.error?.message||'O servidor não confirmou esta operação.',response.status);
 return data as T;
}
export const bootstrap=()=>request<Bootstrap>('bootstrap');
export const executeCommand=(command:Command)=>request<Receipt>('command',command);
export const requestIntelligenceReview=(scope:'pessoal'|'profissional')=>request('intelligence/review',{scope,requestId:crypto.randomUUID()});
export const applyIntelligenceJob=(jobId:string,selectedActionIds:string[])=>request('intelligence/apply',{jobId,selectedActionIds});
export const undoIntelligenceJob=(jobId:string)=>request('intelligence/undo',{jobId});
export const dismissIntelligenceJob=(jobId:string)=>request('intelligence/dismiss',{jobId});
export const previewImport=(selection:ImportSelection)=>request<ImportPreview>('import/preview',{selection});
export const applyImport=(input:ImportRequest)=>request<ImportResult>('import/apply',input);
export const requestAssistance=(input:AssistanceRequest)=>request<AssistanceResult>('intelligence/assist',input,60000);
export const readAssistance=(jobId:string)=>request<AssistanceResult>(`intelligence/assist/${encodeURIComponent(jobId)}`);
export const applyAssistance=(jobId:string,selectedItemIds:string[])=>request<ApplyResult>('intelligence/assist/apply',{jobId,selectedItemIds});
export const dismissAssistance=(jobId:string)=>request('intelligence/assist/dismiss',{jobId});
export const undoAssistance=(jobId:string)=>request('intelligence/assist/undo',{jobId});
export const assistanceHistory=()=>request<AssistanceHistory>('intelligence/assist/history');
export const previewLifecycle=(input:LifecycleTarget)=>request<LifecyclePreview>('lifecycle/preview',input,30000);
export const applyLifecycle=(input:LifecycleRequest)=>request<Receipt>('lifecycle/apply',input,30000);

