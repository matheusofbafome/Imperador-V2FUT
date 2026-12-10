import {canonical,bytes,uuid,fail} from './contract.mjs';
import {assistancePolicy,assistanceAuthorized,conversationAccessHash} from './context.mjs';

const retained=new Set(['proposed','noop','applied','undone','cancelled']);
const key=r=>r.kind+':'+r.id;
async function authorizeTurn(job,snapshot,scope,now){
 if(!job||job.ownerId!==snapshot.ownerId||job.scope!==scope||job.purpose!=='guided_plan'||!retained.has(job.status)||!Number.isFinite(Date.parse(job.createdAt))||Date.parse(job.createdAt)<now-30*86400000||!job.context||!job.proposal)return false;
 let policy;try{policy=assistancePolicy(snapshot,scope,'guided_plan');}catch{return false;}
 const access=job.context.conversation?.accessHash;
 // Legacy replies have no durable user request; their stricter saved policy hash
 // still prevents accidentally reusing content after a permission change.
 if(access){if(access!==await conversationAccessHash(canonical(policy)))return false;}
 else {const {requestHash}=await import('../../validation.mjs');if(job.context.guard?.policyHash!==await requestHash(canonical(policy)))return false;}
 return (job.context.guard?.refs||[]).every(ref=>{const row=snapshot.entities.find(r=>key(r)===key(ref));if(!row||row.deleted){if(ref.kind==='source'||ref.kind.startsWith('health_')||ref.kind.startsWith('finance_'))return false;return !row||assistanceAuthorized({...row,deleted:false},scope,policy.value);}return assistanceAuthorized(row,scope,policy.value);});
}
function displayTurn(job,usable){return {jobId:job.id,request:job.context.conversation?.request||null,message:job.proposal.message||'',questions:job.proposal.questions||[],createdAt:job.createdAt,contextUsable:usable};}
export async function loadConversation(rpc,snapshot,{scope,previousJobIds=[],now=Date.now()}={}){
 if(!previousJobIds.length)return [];
 const response=await rpc('gn_ai_conversation_history',{p_owner_id:snapshot.ownerId,p_job_ids:previousJobIds});
 const jobs=new Map((response?.turns||[]).map(j=>[j.id,j]));const turns=[];
 for(const id of previousJobIds){const job=jobs.get(id);if(!uuid(id)||!await authorizeTurn(job,snapshot,scope,now))fail('STALE_CONVERSATION');
  const refs=job.context.guard?.refs||[],changed=refs.some(ref=>snapshot.entities.find(r=>key(r)===key(ref))?.version!==ref.version);
  turns.push({...displayTurn(job,true),hasEarlierTurns:!job.context.conversation||(job.context.conversation.previousJobIds||[]).length>0,status:job.status,changedReferences:changed,plan:(job.proposal.plan||[]).map(n=>({kind:n.kind,name:n.name})),removedReferences:refs.some(ref=>!snapshot.entities.some(r=>key(r)===key(ref)&&!r.deleted)),historicalReferences:refs.map(r=>({kind:r.kind,id:r.id,version:r.version})),references:refs.map(ref=>snapshot.entities.find(r=>key(r)===key(ref))).filter(r=>r&&!r.deleted).map(r=>({kind:r.kind,id:r.id,version:r.version}))});
 }
 // Keep the newest complete turns. Never truncate a quoted answer mid-sentence.
 while(turns.length&&bytes(turns.map(({references,historicalReferences,...turn})=>turn))>6000)turns.shift();
 if(!turns.length)fail('STALE_CONVERSATION');return turns;
}
export async function conversationHistory(rpc,snapshot,{now=Date.now()}={}){
 const result=await rpc('gn_ai_conversation_history',{p_owner_id:snapshot.ownerId,p_job_ids:null});
 const rows=result?.turns||[],byId=new Map(rows.map(j=>[j.id,j])),conversations=[];
 for(const scope of ['pessoal','profissional']){
  const latest=rows.filter(j=>j.scope===scope).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))[0];if(!latest)continue;
  const chain=[],seen=new Set();let cursor=latest;
  while(cursor&&chain.length<20&&!seen.has(cursor.id)){seen.add(cursor.id);chain.unshift(cursor);const parents=cursor.context?.conversation?.previousJobIds||[];cursor=byId.get(parents.at(-1));}
  const turns=[];for(const job of chain)turns.push(displayTurn(job,await authorizeTurn(job,snapshot,scope,now)));
  conversations.push({scope,turns});
 }return conversations;
}
