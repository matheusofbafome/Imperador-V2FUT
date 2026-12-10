import type { Bootstrap, Change, Entity, EntityDraft, FinanceIntent, RecordData, Scope } from './types';
export type { Bootstrap, Change, Command, Entity, EntityDraft, FinanceIntent, Receipt, Scope } from './types';

type RuntimeState = RecordData;
const clone = <T>(v:T):T => structuredClone(v);
const own = (o:RecordData,k:string) => Object.prototype.hasOwnProperty.call(o,k);
const stable = (value:unknown):string => JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const boundary = (value:unknown):Scope => value==='profissional'?'profissional':'pessoal';
export const entityKey = (e:Pick<EntityDraft,'id'|'kind'>):string => `${e.kind}:${e.id}`;

// Runtime array path, persisted kind, default area. Projects are supplied separately.
export const collections = [
 ['tasks','task','pessoal'],['projectSections','project_section','pessoal'],['relations','project_relation','pessoal'],['projectEvents','project_event','pessoal'],['milestones','milestone','pessoal'],
 ['taskSavedViews','task_view','pessoal'],['taskBatches','task_batch','pessoal'],['followups','followup','pessoal'],['followupDeferred','followup_deferred','pessoal'],
 ['dayPlans','day_plan','pessoal'],['planBatches','planning_batch','pessoal'],['dayBlocks','day_block','pessoal'],['notifications','notification','pessoal'],
 ['sources','source','pessoal'],['knowledgeImports','knowledge_import','pessoal'],['disciplines','study_subject','estudos'],['studyPrograms','study_program','estudos'],['studyMaterials','study_material','estudos'],['studySchedules','study_schedule','estudos'],['studyPlans','study_plan','estudos'],['studyLogs','study_log','estudos'],['reviews','study_review','estudos'],['reviewLogs','study_review_log','estudos'],
 ['habits','routine','pessoal'],['routineOccurrences','routine_occurrence','pessoal'],['routineLogs','routine_log','pessoal'],['routineBatches','routine_batch','pessoal'],['wellness','health_checkin','pessoal'],['healthFactors','health_factor','pessoal'],['healthChanges','health_batch','pessoal'],
 ['finance.accounts','finance_account','pessoal'],['finance.categories','finance_category','pessoal'],['finance.obligations','finance_obligation','pessoal'],['finance.series','finance_series','pessoal'],['finance.transactions','finance_transaction','pessoal'],['finance.operations','finance_operation','pessoal'],['finance.budgets','finance_budget','pessoal'],['finance.budgetOperations','finance_budget_operation','pessoal'],
] as const;
const byKind = new Map<string,readonly [string,string,string]>(collections.map(row=>[row[1],row]));
const prefsKeys = ['timezone','compact','reducedMotion','alertPreferences','favorite','hidePhrase','routineInspirationHidden','focusTaskByScope','intelligence'] as const;
const singletons = [
 ['followupPolicy','followup_policy','pessoal'],['healthPreferences','health_preferences','pessoal'],['activeFocus','active_focus','estudos'],['dailyReview','daily_review','pessoal'],
] as const;
const getPath=(s:RuntimeState,path:string):any=>path.split('.').reduce((o,k)=>o?.[k],s);
function setPath(s:RuntimeState,path:string,value:any){const keys=path.split('.');let target=s;for(const key of keys.slice(0,-1))target=target[key]??={};target[keys.at(-1)!]=value;}

/** No fixture or personal content. Caller supplies the local date in the configured timezone. */
export function createEmptyState(today:string):RuntimeState {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(today)||Number.isNaN(Date.parse(today+'T12:00:00Z'))||new Date(today+'T12:00:00Z').toISOString().slice(0,10)!==today)throw Error('Data de referência inválida.');
 const state:RuntimeState={
  _today:today,route:'dashboard',previous:[],scope:'pessoal',project:'',projectTab:'list',tasksTab:'abertas',taskPriority:'todas',taskProjectFilter:'all',taskQuick:'all',taskView:'quadro',tasksSection:'execution',search:'',view:'month',calendarDate:new Date(today+'T12:00:00Z'),selectedDate:today,demoState:'normal',phrase:0,favorite:false,hidePhrase:false,reducedMotion:false,compact:false,noteFilter:'pendentes',budget:0,
  finance:{},financeTab:'overview',studyTab:'overview',studyWeek:today,routineTab:'today',healthTab:'overview',activeFocus:null,focusTask:null,focusTaskByScope:{pessoal:null,profissional:null},timezone:'Europe/Paris',followupDate:today,followupPolicy:{maxNew:3,capacityMinutes:180},dayInputs:{},healthPreferences:{notesInline:false,reminderOnOpen:false},alertPreferences:{popups:true,silent:false,sound:false,urgentMinutes:60},routineInspirationHidden:false,dailyReview:null,
  taskAutomation:{policies:{pessoal:{mode:'preview',paused:false,maxPerDay:1},profissional:{mode:'preview',paused:false,maxPerDay:1}},proposals:[],jobs:[],history:[],signatures:{},lastRuns:{},diagnostics:{},sequence:0},
 };
 for(const [path] of collections)setPath(state,path,[]);
 return state;
}

function normalizeLinks(data:RecordData,kind:string,sources:RecordData[],direction:'read'|'write') {
 if(kind==='task'){
  if(!own(data,'studySubjectId')&&typeof data.subject==='string')data.studySubjectId=data.subject;
  if(own(data,'studySubjectId')){if(direction==='read')data.subject=data.studySubjectId;else delete data.subject;}
 }
 if(kind==='study_subject'||kind==='finance_obligation'||kind==='finance_series'){
  if(!Array.isArray(data.projectIds))data.projectIds=data.project?[data.project]:[];
  data.projectIds=[...new Set(data.projectIds)];data.project=data.projectIds[0]||'';
 }
 if(kind==='project'){
  if(direction==='read'){
   data.sourceIds=(data.sourceRefs||[]).map((id:string)=>sources.findIndex(s=>s.id===id));
   if(data.sourceIds.some((i:number)=>i<0))throw Error('Fonte vinculada indisponível.');
  }
  else {
   if(Array.isArray(data.sourceIds)){
    if(data.sourceIds.some((i:number)=>!Number.isInteger(i)||!sources[i]))throw Error('Índice de fonte indisponível.');
    data.sourceRefs=[...new Set(data.sourceIds.map((i:number)=>sources[i].id))];
   }
   delete data.sourceIds;
  }
 }
 return data;
}

function makeDraft(kind:string,id:string,value:RecordData,area:string,scope=boundary(area)):EntityDraft {
 if(typeof id!=='string'||!id||id.length>160)throw Error(`Identidade inválida em ${kind}.`);
 const data=clone(value);data.id=id;data.area=area;
 return {kind,id,scope,area,data};
}
function resolveArea(record:RecordData,fallback:string,state:RuntimeState,projects:RecordData[]):string {
 const direct=record.area||record.ambito||record.scope;
 if(direct==='profissional')return 'profissional';
 if(direct==='estudos')return 'estudos';
 if(direct==='pessoal')return 'pessoal';
 const reference=projects.find(p=>p.id===(record.project||record.from));
 if(reference)return reference.area||'pessoal';
 const related=record.task&&state.tasks.find((t:RecordData)=>t.id===record.task)||record.id&&state.followups.find((f:RecordData)=>f.id===record.id)||record.budgetId&&state.finance.budgets.find((b:RecordData)=>b.id===record.budgetId);
 return related?.area||fallback;
}

function automationParts(value:RecordData,scope:Scope):RecordData {
 const same=(row:RecordData)=>boundary(row.scope||row.area||row.source?.area)===scope;
 const keys=(o:RecordData={})=>Object.fromEntries(Object.entries(o).filter(([key])=>boundary(key)===scope));
 const proposals=(value.proposals||[]).filter(same),jobs=(value.jobs||[]).filter(same),history=(value.history||[]).filter(same);
 // The runtime counter allocates unique IDs across both scopes. Persist only
 // this scope's watermark; otherwise a personal review also writes work data.
 const sequence=[...proposals,...jobs,...history].reduce((max,row)=>{const match=String(row.id||'').match(/^task-auto-(?:proposal|job|history)-(\d+)$/);return match?Math.max(max,Number(match[1])):max;},value._sequenceByScope?.[scope]||0);
 return {policies:{[scope]:clone(value.policies?.[scope]||{mode:'preview',paused:false,maxPerDay:1})},proposals:clone(proposals),jobs:clone(jobs),history:clone(history),signatures:clone(keys(value.signatures)),lastRuns:clone(keys(value.lastRuns)),diagnostics:clone(keys(value.diagnostics)),sequence};
}

/** Stable copies; UI drafts, search, navigation, connection state and source indices are excluded. */
export function snapshot(state:RuntimeState,projects:RecordData[]):EntityDraft[] {
 const result:EntityDraft[]=[];
 for(const p of projects)result.push(makeDraft('project',p.id,normalizeLinks(clone(p),'project',state.sources||[],'write'),p.area||'pessoal'));
 for(const [path,kind,fallback] of collections){
  for(const record of getPath(state,path)||[]){
   const area=resolveArea(record,fallback,state,projects);
   result.push(makeDraft(kind,record.id,normalizeLinks(clone(record),kind,state.sources||[],'write'),area));
  }
 }
 for(const [key,kind,area] of singletons){
  const value=state[key];if(value==null)continue;
  result.push(makeDraft(kind,value.id||`${kind}:pessoal`,value,area));
 }
 for(const scope of ['pessoal','profissional'] as const){
  if(state.dayInputs?.[scope])result.push(makeDraft('day_context',`day_context:${scope}`,state.dayInputs[scope],scope,scope));
  if(state.taskAutomation)result.push(makeDraft('automation',`automation:${scope}`,automationParts(state.taskAutomation,scope),scope,scope));
 }
 const financePreferences={...state._financePlanningByScope};
 if(state.financePlanning)financePreferences[boundary(state.financePlanning.scope)]=state.financePlanning;
 for(const [scope,value] of Object.entries(financePreferences))result.push(makeDraft('finance_planning',`finance_planning:${boundary(scope)}`,value as RecordData,boundary(scope)));
 const prefs=Object.fromEntries(prefsKeys.filter(k=>own(state,k)).map(k=>[k,clone(state[k])]));
 prefs.focusTaskByScope??={pessoal:null,profissional:null};
 const focus=state.tasks.find((t:RecordData)=>t.id===state.focusTask);
 if(focus&&boundary(focus.area)===boundary(state.scope))prefs.focusTaskByScope[boundary(state.scope)]=focus.id;
 else if(!state.focusTask)prefs.focusTaskByScope[boundary(state.scope)]=null;
 result.push(makeDraft('runtime_preferences','runtime_preferences:pessoal',prefs,'pessoal'));
 const seen=new Set<string>();for(const row of result){const key=entityKey(row);if(seen.has(key))throw Error('Identidade duplicada na coleção '+row.kind+'.');seen.add(key);}
 return result.sort((a,b)=>entityKey(a).localeCompare(entityKey(b)));
}

function materialize(rows:EntityDraft[],today:string){
 const state=createEmptyState(today),projects:RecordData[]=[];const seen=new Set<string>();
 for(const entity of rows){
  const key=entityKey(entity);if(seen.has(key))throw Error('Entidade duplicada no retorno.');seen.add(key);
  if(!['pessoal','profissional'].includes(entity.scope)||boundary(entity.area)!==entity.scope)throw Error('Âmbito da entidade inválido.');
  const data=clone(entity.data);data.id=entity.id;data.area=entity.area;
  if(entity.kind==='project'){projects.push(data);continue;}
  const mapping=byKind.get(entity.kind);if(mapping){getPath(state,mapping[0]).push(data);continue;}
  const singleton=singletons.find(([,kind])=>kind===entity.kind);
  if(singleton){state[singleton[0]]=clone(data.value??data);continue;}
  if(entity.kind==='day_context'){state.dayInputs[entity.scope]=clone(data.value??data);continue;}
  if(entity.kind==='automation'){
   const value=data.value??data,store=state.taskAutomation;
   store._sequenceByScope??={};store._sequenceByScope[entity.scope]=value.sequence||0;
   for(const name of ['policies','signatures','lastRuns','diagnostics'])Object.assign(store[name],value[name]||{});
   for(const name of ['proposals','jobs','history'])store[name].push(...clone(value[name]||[]));
   store.sequence=Math.max(store.sequence,value.sequence||0);continue;
  }
  if(entity.kind==='finance_planning'){state._financePlanningByScope??={};state._financePlanningByScope[entity.scope]=clone(data.value??data);if(entity.scope==='pessoal')state.financePlanning=clone(data.value??data);continue;}
  if(entity.kind==='runtime_preferences'){const values=data.value??data;for(const name of prefsKeys)if(own(values,name))state[name]=clone(values[name]);continue;}
  throw Error('Tipo de entidade sem adaptador: '+entity.kind);
 }
 for(const p of projects)normalizeLinks(p,'project',state.sources,'read');
 for(const [path,kind] of collections)for(const record of getPath(state,path))normalizeLinks(record,kind,state.sources,'read');
 state.focusTask=state.focusTaskByScope.pessoal||null;
 return {state,projects};
}

export function hydrate(bootstrap:Bootstrap,today=bootstrap.serverTime.slice(0,10)) {
 if(bootstrap.schemaVersion!==1||!Array.isArray(bootstrap.entities))throw Error('Versão de dados não suportada.');
 const result=materialize(bootstrap.entities.filter(e=>!e.deleted),today);
 // performance.now belongs to the previous page. Time with a closed app is not study evidence.
 if(result.state.activeFocus){result.state.activeFocus.running=false;result.state.activeFocus.segmentStartedAt=null;result.state.activeFocus.recovered=true;}
 return result;
}

function mergeInPlace(target:any,next:any):any {
 if(Array.isArray(target)&&Array.isArray(next)){
  const existing=new Map(target.filter(x=>x&&typeof x==='object'&&typeof x.id==='string').map(x=>[x.id,x]));
  const items=next.map((item,index)=>item&&typeof item==='object'?mergeInPlace(item.id?existing.get(item.id):target[index],item):clone(item));
  target.splice(0,target.length,...items);return target;
 }
 if(target&&next&&typeof target==='object'&&typeof next==='object'&&!Array.isArray(target)&&!Array.isArray(next)){
  for(const key of Object.keys(target))if(!own(next,key))delete target[key];
  for(const [key,value] of Object.entries(next))target[key]=mergeInPlace(target[key],value);
  return target;
 }
 return clone(next);
}

/** Apply a complete domain snapshot atomically after validation, retaining live array/object references. */
export function reconcileInPlace(state:RuntimeState,projects:RecordData[],rows:EntityDraft[]) {
 const next=materialize(rows,state._today||new Date().toISOString().slice(0,10));
 mergeInPlace(projects,next.projects);
 for(const [path] of collections)setPath(state,path,mergeInPlace(getPath(state,path),getPath(next.state,path)));
 for(const [key] of singletons)state[key]=mergeInPlace(state[key],next.state[key]);
 for(const key of ['dayInputs','taskAutomation'])state[key]=mergeInPlace(state[key],next.state[key]);
 for(const key of prefsKeys)state[key]=mergeInPlace(state[key],next.state[key]);
 state.focusTask=state.focusTaskByScope[boundary(state.scope)]||null;
 if(next.state._financePlanningByScope){state._financePlanningByScope=mergeInPlace(state._financePlanningByScope,next.state._financePlanningByScope);const selected=next.state._financePlanningByScope[boundary(state.scope)];if(selected)state.financePlanning=mergeInPlace(state.financePlanning,selected);}
 return {state,projects};
}

const serverMoney=new Set(['finance_transaction','finance_operation']);
export function diff(before:EntityDraft[],after:EntityDraft[],versions:Map<string,Entity>):{changes:Change[];finance:FinanceIntent[]} {
 const old=new Map(before.map(e=>[entityKey(e),e])),next=new Map(after.map(e=>[entityKey(e),e]));
 if(old.size!==before.length||next.size!==after.length)throw Error('Identidade duplicada no lote.');
 const finance:FinanceIntent[]=[];
 for(const row of after.filter(e=>e.kind==='finance_operation')){
  const prior=old.get(entityKey(row));if(prior){if(stable({...prior.data,id:prior.id,area:prior.area})!==stable(row.data))throw Error('Recibo financeiro não pode ser reescrito.');continue;}
  let request:RecordData;try{request=JSON.parse(row.data.request);}catch{throw Error('Operação financeira sem intenção válida.');}
  if(!['settle','transfer','reverse','cancel'].includes(request.kind)||request.kind!==row.data.kind||boundary(request.scope)!==row.scope)throw Error('Operação financeira incompatível.');
  finance.push({type:request.kind,id:row.id,input:clone(request.input)});
 }
 for(const row of before.filter(e=>serverMoney.has(e.kind)))if(!next.has(entityKey(row)))throw Error('Histórico financeiro não pode ser removido.');
 for(const row of after.filter(e=>e.kind==='finance_transaction')){
  const prior=old.get(entityKey(row));if(prior&&stable(prior.data)===stable(row.data))continue;
  const intent=finance.find(i=>prior?i.type==='reverse'&&i.input.transactionId===row.id:(i.type==='settle'||i.type==='transfer')&&i.id===row.id);
  if(!intent)throw Error('Movimento financeiro exige uma intenção tipada.');
  if(prior){const comparable=clone(row.data);for(const field of ['reversed','reversalId','reversalDate','reversalReason']){if(own(prior.data,field))comparable[field]=prior.data[field];else delete comparable[field];}if(stable(comparable)!==stable(prior.data))throw Error('Estorno não pode alterar o movimento original.');}
 }
 const changes:Change[]=[];
 for(const [key,row] of next){
  if(serverMoney.has(row.kind))continue;
  const prior=old.get(key);let data=clone(row.data);
  if(row.kind==='finance_obligation'&&finance.some(i=>i.type==='cancel'&&i.input.obligationId===row.id)&&prior){for(const field of ['archived','cancelled']){if(own(prior.data,field))data[field]=prior.data[field];else delete data[field];}}
  if(prior&&stable(prior.data)===stable(data))continue;
  if(prior&&prior.scope!==row.scope)throw Error('Mudança de âmbito exige uma operação específica.');
  const version=versions.get(key);if(prior&&!version&&!sameUnpersistedSingleton(row))throw Error('Versão indisponível. Atualize antes de gravar.');
  changes.push({op:'put',kind:row.kind,id:row.id,expectedVersion:version?.version??null,data});
 }
 for(const [key,row] of old){if(next.has(key)||serverMoney.has(row.kind))continue;const version=versions.get(key);if(!version)continue;changes.push({op:'delete',kind:row.kind,id:row.id,expectedVersion:version.version});}
 return {changes,finance};
}
function sameUnpersistedSingleton(row:EntityDraft){return ['runtime_preferences','automation','followup_policy','health_preferences','day_context','active_focus','daily_review','finance_planning'].includes(row.kind);}
