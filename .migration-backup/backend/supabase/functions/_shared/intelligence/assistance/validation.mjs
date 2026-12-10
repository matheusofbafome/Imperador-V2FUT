import {prepareCommand,prepareAtenaUndo,requestHash} from '../../validation.mjs';
import {revalidateAssistanceContext} from './context.mjs';
import {FORM_FIELDS,FORM_KIND,TARGET_INTENTS,PERSONAL_INTENTS,assertAssistanceOutput,assertField,assertRef,canonical,uuid,fail} from './contract.mjs';
import {sameOption} from './continuation.mjs';

const key=r=>r.kind+':'+r.id;
const smallId=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,29}$/.test(value);
const normalized=value=>String(value).normalize('NFKC').trim().toLocaleLowerCase('pt').replace(/\s+/g,' ');
function refsFor(context){return new Map(context.input.records.map(r=>[key(r),r]));}
function existing(ref,available){assertRef(ref);const record=available.get(key(ref));if(!record||record.version!==ref.version)fail('STALE_REFERENCE');if(record.facts.archived||record.facts.completed)fail('ARCHIVED_REFERENCE');return record;}
function nodeRef(ref,kind,nodes,available){
 if(ref===null)return null;
 assertRef(ref,{local:true});if(ref.kind!==kind)fail('INVALID_REFERENCE');
 if(ref.version!==null)return existing(ref,available);
 if(!ref.id.startsWith('local:'))fail('INVALID_REFERENCE');
 const node=nodes.get(ref.id.slice(6));if(!node||node.kind!==kind)fail('INVALID_REFERENCE');return node;
}
function uniqueIds(items,code='PROPOSAL_ID_INVALID'){const ids=new Set();for(const item of items){if(!smallId(item.id)||ids.has(item.id))fail(code);ids.add(item.id);}}
function validatePlan(output,context,available,snapshot){
 const nodes=new Map(output.plan.map(n=>[n.id,n]));uniqueIds(output.plan,'PLAN_ID_INVALID');
 for(const node of output.plan){
  if(!context.input.allowedKinds.includes(node.kind)||!node.name.trim()||context.input.scope==='profissional'&&node.kind==='study_subject')fail('FORBIDDEN_ACTION');
  for(const ref of node.references)existing(ref,available);
  const project=nodeRef(node.project,'project',nodes,available),section=nodeRef(node.section,'project_section',nodes,available);nodeRef(node.subject,'study_subject',nodes,available);
  if(node.kind==='project'&&(!node.goal?.trim()||project||section||node.subject))fail('PLAN_FIELDS_INVALID');
  if(node.kind==='project_section'&&(!project||node.name.length>100||section||node.subject||node.goal!==null||node.criteria!==null||node.description!==null))fail('PLAN_FIELDS_INVALID');
  if(node.kind==='task'&&(node.goal!==null||node.criteria!==null))fail('PLAN_FIELDS_INVALID');
  if(node.kind==='study_subject'&&(node.name.length>80||(node.goal?.length||0)>200||section||node.subject||node.description!==null||node.criteria!==null))fail('PLAN_FIELDS_INVALID');
  if(section){const owner=section.facts?.project?{kind:'project',id:section.facts.project,version:node.project?.version}:section.project;if(!project||owner?.id!==node.project.id)fail('INVALID_REFERENCE');}
  const same=(a,b)=>canonical(a)===canonical(b);
  if(output.plan.some(other=>other.id!==node.id&&other.kind===node.kind&&normalized(other.name)===normalized(node.name)&&same(other.project,node.project)))fail('DUPLICATE_PLAN_ITEM');
  if([...available.values()].some(row=>row.kind===node.kind&&normalized(row.facts.name||row.facts.title)===normalized(node.name)&&(node.kind!=='task'||(row.facts.project||null)===(node.project?.id||null))))fail('DUPLICATE_PLAN_ITEM');
  if(snapshot.entities.some(row=>!row.deleted&&row.scope===context.input.scope&&row.kind===node.kind&&!row.data.archived&&!row.data.archived_at&&row.data.lifecycle!=='arquivado'&&normalized(row.data.name||row.data.title)===normalized(node.name)&&(node.kind!=='task'||(row.data.project||null)===(node.project?.id||null))))fail('DUPLICATE_PLAN_ITEM');
 }
}
export function validateAssistanceResult(raw,context,snapshot,{ownerId,today,now=Date.now()}={}){
 revalidateAssistanceContext(context,snapshot,{ownerId,today,now});
 const output=assertAssistanceOutput(raw,context.input.purpose),available=refsFor(context),form=context.input.form;
 uniqueIds(output.suggestions);uniqueIds(output.nextSteps);const fields=new Set(),proposed={...form?.fields};
 for(const suggestion of output.suggestions){
  if(!form||fields.has(suggestion.field)||!context.input.requestedFields.includes(suggestion.field))fail('FORBIDDEN_FIELD');fields.add(suggestion.field);
  const spec=assertField(form.kind,suggestion.field,suggestion.value);if(spec.inputOnly)fail('FORBIDDEN_FIELD');
  if(form.kind==='routine'&&suggestion.field==='steps'&&form.fields.kind!=='routine')fail('FORBIDDEN_FIELD');
  for(const ref of suggestion.references)existing(ref,available);
  if(spec.type==='reference'||spec.type==='references'){
   const values=spec.type==='reference'?[suggestion.value].filter(Boolean):suggestion.value;
   for(const id of values){const row=available.get(spec.kind+':'+id);if(!row||!suggestion.references.some(r=>r.kind===row.kind&&r.id===id&&r.version===row.version))fail('INVALID_REFERENCE');}
  }
  proposed[suggestion.field]=suggestion.value;
 }
 if(proposed.section){const section=available.get('project_section:'+proposed.section);if(!section||section.facts.project!==proposed.project)fail('INVALID_REFERENCE');}
 if(form?.kind==='finance_obligation'&&proposed.categoryId&&output.suggestions.some(item=>item.field==='categoryId')){const category=available.get('finance_category:'+proposed.categoryId),direction=proposed.direction||available.get('finance_obligation:'+form.entityId)?.facts.direction;if(!category||!direction||category.facts.direction!==direction)fail('INVALID_REFERENCE');}
 for(const step of output.nextSteps){
  assertRef(step.target,{current:true});let kind=step.target.kind;
  if(context.input.assistanceMode==='continuation'&&!context.input.continuationOptions.some(option=>sameOption(step,option)))fail('FORBIDDEN_ACTION');
  if(kind==='current_form'){if(!form||step.target.id!==form.instanceId||step.target.version!==null)fail('INVALID_REFERENCE');kind=FORM_KIND[form.kind];}
  else if(context.input.assistanceMode!=='continuation')existing(step.target,available);
  if(!TARGET_INTENTS[step.intent].includes(kind)||context.input.scope==='profissional'&&PERSONAL_INTENTS.has(step.intent))fail('FORBIDDEN_ACTION');
 }
 validatePlan(output,context,available,snapshot);
 const comparable=value=>typeof value==='string'?value.replace(/\r\n/g,'\n').trim():value;
 const suggestions=output.suggestions.filter(item=>!Object.hasOwn(form?.fields||{},item.field)||canonical(comparable(item.value))!==canonical(comparable(form.fields[item.field])));
 return JSON.parse(JSON.stringify({...output,suggestions,requiresReview:output.plan.length>0,expiresAt:new Date(context.guard.expiresAt).toISOString()}));
}

/** Pure preparation, NEVER persistence. The caller must read its receipt before revalidating a replay,
 * then commit changes + links + journal + action quota atomically through the reviewed-plan RPC.
 * A form-assist job can never be compiled; ordinary gn_ai_commit must reject assistance purposes.
 */
export async function prepareReviewedGuidedPlan(raw,context,snapshot,{ownerId,today,now=Date.now(),jobId,selectedItemIds,reviewed=false}={}){
 if(reviewed!==true||context?.input?.purpose!=='guided_plan'||!uuid(jobId)||!Array.isArray(selectedItemIds)||!selectedItemIds.length||new Set(selectedItemIds).size!==selectedItemIds.length)fail('REVIEW_REQUIRED');
 const output=validateAssistanceResult(raw,context,snapshot,{ownerId,today,now});
 if(selectedItemIds.some(id=>!output.plan.some(n=>n.id===id)))fail('INVALID_SELECTION');
 const selected=output.plan.filter(n=>selectedItemIds.includes(n.id)),selectedIds=new Set(selected.map(n=>n.id));
 const resolve=ref=>{if(!ref)return '';if(ref.version!==null)return ref.id;const id=ref.id.slice(6);if(!selectedIds.has(id))fail('MISSING_PLAN_PARENT');return 'atena:'+jobId+':'+id;};
 const changes=selected.map(node=>{
  const id='atena:'+jobId+':'+node.id,project=resolve(node.project),section=resolve(node.section),subject=resolve(node.subject),area=context.input.scope==='profissional'?'profissional':node.kind==='study_subject'?'estudos':'pessoal';
  const provenance={jobId,proposalId:node.id,reviewed:true};
  let data={id,area,atena:provenance};
  if(node.kind==='project')data={...data,name:node.name,goal:node.goal,criteria:node.criteria||'',description:node.description||'',lifecycle:'planejado'};
  if(node.kind==='project_section')data={...data,name:node.name,project};
  if(node.kind==='task')data={...data,title:node.name,description:node.description||'',status:project?'a_fazer':'inbox',priority:'normal',prioritySource:'atena',done:false,project,section,studySubjectId:subject,date:'',dueType:'meta',plannedDate:'',plannedTime:'',dependsOn:[],checklist:[]};
  if(node.kind==='study_subject')data={...data,name:node.name,goal:node.goal||'',projectIds:project?[project]:[]};
  return {op:'put',kind:node.kind,id,expectedVersion:null,data};
 });
 const selectionHash=await requestHash([...selectedItemIds].sort()),operationId='atena-review:'+jobId+':'+selectionHash.slice(0,20);
 const command={operationId,baseRevision:snapshot.revision,scope:context.input.scope,changes,finance:[],reason:'Plano da Atena revisado pelo proprietário.'};
 const prepared=prepareCommand(snapshot.entities,command,{today});
 return {operationId,requestHash:await requestHash(command),command,prepared,journal:changes.map(c=>({kind:c.kind,id:c.id,before:null,after:c.data})),actionCount:changes.length};
}

/** No draft/context TTL is needed to undo a persisted create-only batch. */
export async function prepareReviewedGuidedUndo(job,snapshot,{ownerId,today}={}){
 if(!uuid(ownerId)||!job||job.ownerId!==ownerId||!uuid(job.id)||job.purpose!=='guided_plan'||job.status!=='applied'||job.batch?.status!=='applied'||snapshot?.ownerId!==ownerId||!Number.isSafeInteger(snapshot.revision)||!Array.isArray(snapshot.entities)||!Array.isArray(job.journal)||job.journal.length<1||job.journal.length>8)fail('UNDO_CONFLICT');
 const prefix='atena:'+job.id+':',seen=new Set(),changes=[];
 for(const entry of job.journal){
  if(!entry||!['project','project_section','task','study_subject'].includes(entry.kind)||typeof entry.id!=='string'||!entry.id.startsWith(prefix)||seen.has(key(entry))||entry.before!==null||!entry.after||!Number.isSafeInteger(entry.afterVersion))fail('UNDO_CONFLICT');seen.add(key(entry));
  const row=snapshot.entities.find(r=>key(r)===key(entry));
  if(!row||row.deleted||row.scope!==job.scope||row.version!==entry.afterVersion||canonical(row.data)!==canonical(entry.after)||row.data.atena?.jobId!==job.id||row.data.atena?.reviewed!==true)fail('UNDO_CONFLICT');
  changes.push({op:'delete',kind:row.kind,id:row.id,expectedVersion:row.version});
 }
 const operationId='atena-undo:'+job.id,command={operationId,baseRevision:snapshot.revision,scope:job.scope,changes,finance:[],reason:'Desfazer criações intactas de um plano revisado da Atena.'};
 let prepared;try{prepared=prepareAtenaUndo(snapshot.entities,command,{today,jobId:job.id});}catch(error){if(['INVALID_REFERENCE','INVARIANT_VIOLATION','SCOPE_MISMATCH'].includes(error.code))fail('UNDO_CONFLICT');throw error;}
 return {operationId,requestHash:await requestHash(command),command,prepared};
}
