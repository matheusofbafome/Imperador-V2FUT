import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyState, hydrate, snapshot, diff, reconcileInPlace, entityKey, collections } from '../src/data/adapter';
import type { Bootstrap, Entity, EntityDraft } from '../src/data/types';
import { readFileSync } from 'node:fs';

const today='2026-11-24';
const bootstrap=(entities:EntityDraft[]):Bootstrap=>({schemaVersion:1,revision:3,serverTime:today+'T12:00:00Z',entities:entities.map(e=>({...structuredClone(e),version:2,deleted:false,updatedAt:today+'T12:00:00Z'})),capabilities:{private:true,openai:false}});
const versions=(rows:EntityDraft[])=>new Map(bootstrap(rows).entities.map(e=>[entityKey(e),e]));
function entity(kind:string,id:string,data:Record<string,any>={},area='estudos'):EntityDraft{return {kind,id,scope:area==='profissional'?'profissional':'pessoal',area,data:{...data,id,area}};}
function base(){const state=createEmptyState(today);const projects=[{id:'p-synthetic',area:'estudos',name:'Projeto sintético',sourceIds:[]}];return {state,projects};}

test('empty state contains no fixtures and all persisted array paths exist',()=>{
 const s=createEmptyState(today);assert.equal(s.tasks.length,0);assert.equal(s.finance.accounts.length,0);assert.equal(s.disciplines.length,0);
 for(const [path] of collections)assert.ok(Array.isArray(path.split('.').reduce((value,key)=>value[key],s)),path);
 assert.throws(()=>createEmptyState('2026-02-30'),/Data/);
});

test('source references survive a different array order and persist IDs only',()=>{
 const rows=[entity('project','p',{name:'Projeto sintético',sourceRefs:['s-z']}),entity('source','s-z',{name:'Fonte Z'}),entity('source','s-a',{name:'Fonte A'})];
 const {state,projects}=hydrate(bootstrap(rows));assert.deepEqual(projects[0].sourceIds,[0]);
 const saved=snapshot(state,projects);assert.deepEqual(saved.find(e=>e.kind==='project')!.data.sourceRefs,['s-z']);assert.equal('sourceIds' in saved.find(e=>e.kind==='project')!.data,false);
 const restored=hydrate(bootstrap(saved));assert.equal(restored.state.sources[restored.projects[0].sourceIds[0]].id,'s-z');
 restored.projects[0].sourceIds=[];assert.deepEqual(snapshot(restored.state,restored.projects).find(e=>e.kind==='project')!.data.sourceRefs,[]);
 assert.throws(()=>hydrate(bootstrap([entity('project','p',{sourceRefs:['missing']})])),/Fonte/);
});

test('task, multiple-project subject and measured session stay distinct through completion/reload',()=>{
 const rows=[entity('project','p',{name:'Projeto sintético'}),entity('project','p2',{name:'Outro projeto'}),entity('study_subject','s',{name:'Idioma sintético',projectIds:['p','p2']}),entity('task','t',{title:'Prática sintética',project:'p',studySubjectId:'s',done:false,status:'a_fazer',date:'',plannedDate:today,estimate:25}),entity('study_log','log',{subject:'s',task:'t',date:today,seconds:121,source:'timer'})];
 const {state,projects}=hydrate(bootstrap(rows));assert.equal(state.tasks[0].subject,'s');assert.deepEqual(state.disciplines[0].projectIds,['p','p2']);
 const before=snapshot(state,projects);state.tasks[0].done=true;state.tasks[0].status='concluida';const after=snapshot(state,projects);
 const result=diff(before,after,versions(before));assert.deepEqual(result.changes.map(c=>c.kind),['task']);assert.equal(state.studyLogs.length,1);assert.equal(state.studyLogs[0].seconds,121);
 const savedTask=after.find(e=>e.kind==='task')!.data;assert.equal(savedTask.studySubjectId,'s');assert.equal('subject' in savedTask,false);assert.equal(savedTask.date,'');
 const again=hydrate(bootstrap(after));assert.equal(again.state.studyLogs.length,1);assert.equal(again.state.studyLogs.reduce((total:number,l:any)=>total+l.seconds,0),121);
});

test('explicit empty project links and subject unlink beat legacy aliases',()=>{
 const {state,projects}=hydrate(bootstrap([entity('study_subject','s',{name:'Matéria',projectIds:[],project:'p-old'}),entity('task','t',{title:'Tarefa',studySubjectId:'',subject:'s-old'})]));
 assert.deepEqual(state.disciplines[0].projectIds,[]);assert.equal(state.disciplines[0].project,'');assert.equal(state.tasks[0].subject,'');
 assert.equal(snapshot(state,projects).find(e=>e.kind==='task')!.data.studySubjectId,'');
});

test('study program exports and restores one rule with its occurrence, without generating plans or sessions',async()=>{
 const {prepareCommand}=await import('../../backend/supabase/functions/_shared/validation.mjs');
 const {state,projects}=base();Object.assign(projects[0],{goal:'Resultado sintético verificável',criteria:'Evidência sintética',lifecycle:'ativo',targetPrecision:'month',targetDate:'',targetMonth:'2027-09'});
 state.projectSections.push({id:'stage',project:'p-synthetic',name:'Idioma sintético',area:'estudos'});
 state.disciplines.push({id:'subject',name:'Idioma sintético',projectIds:['p-synthetic'],area:'estudos'});
 state.studyPrograms.push({id:'program',title:'Praticar idioma',subject:'subject',project:'p-synthetic',section:'stage',targetLevel:'B2 — meta sintética',startDate:today,endDate:'2027-09-01',days:[1,2,3,4,5],minutes:25,time:'',area:'estudos',status:'active',active:true,activeTaskId:'practice',lastGeneratedDate:today});
 state.tasks.push({id:'practice',title:'Praticar idioma',area:'estudos',project:'p-synthetic',section:'stage',studySubjectId:'subject',studyProgramId:'program',studyOccurrenceDate:today,status:'a_fazer',done:false,priority:'nenhuma',date:'',dueType:'meta',plannedDate:today,plannedTime:'',estimate:25,planningFlexible:true});
 const exported=JSON.parse(JSON.stringify(snapshot(state,projects))) as EntityDraft[];
 const rows=exported.filter(e=>e.scope==='pessoal');
 const prepared=prepareCommand([],{operationId:'program-export',baseRevision:0,scope:'pessoal',changes:rows.map(e=>({op:'put',kind:e.kind,id:e.id,expectedVersion:null,data:e.data}))},{today});
 const persisted=prepared.projected.map((e:EntityDraft)=>({...e,version:1,deleted:false,updatedAt:today+'T12:00:00Z'}));
 const loaded=hydrate({...bootstrap([]),entities:persisted},today);
 assert.equal(loaded.state.studyPrograms.length,1);assert.equal(loaded.state.studyPrograms[0].activeTaskId,'practice');assert.equal(loaded.state.tasks[0].studyProgramId,'program');assert.equal(loaded.state.tasks[0].studyOccurrenceDate,today);assert.equal(loaded.state.tasks[0].subject,'subject');
 assert.equal(loaded.state.studyPlans.length,0);assert.equal(loaded.state.studySchedules.length,0);assert.equal(loaded.state.studyLogs.length,0);assert.equal(loaded.projects[0].targetPrecision,'month');assert.equal(loaded.projects[0].targetDate,'');assert.equal(loaded.projects[0].targetMonth,'2027-09');
 assert.deepEqual(diff(persisted,snapshot(loaded.state,loaded.projects).filter(e=>e.scope==='pessoal'),new Map(persisted.map((e:Entity)=>[entityKey(e),e]))).changes,[]);
 const before=snapshot(loaded.state,loaded.projects);loaded.state.tasks[0].done=true;loaded.state.tasks[0].status='concluida';
 assert.deepEqual(diff(before,snapshot(loaded.state,loaded.projects),versions(before)).changes.map(c=>c.kind),['task']);assert.equal(loaded.state.studyLogs.length,0);
});

test('study program edits use CAS and rollback preserves captured rule and occurrence identities',()=>{
 const original=[entity('study_program','program',{title:'Prática',subject:'subject',project:'project',startDate:today,days:[2],minutes:25,status:'active',activeTaskId:'practice'}),entity('task','practice',{title:'Prática',studyProgramId:'program',studyOccurrenceDate:today,studySubjectId:'subject',plannedDate:today})];
 const {state,projects}=hydrate(bootstrap(original)),programs=state.studyPrograms,program=programs[0],task=state.tasks[0],before=snapshot(state,projects);
 program.status='paused';program.minutes=40;state.tasks[0].plannedDate='2026-11-25';
 const changes=diff(before,snapshot(state,projects),versions(before)).changes;assert.deepEqual(changes.map(c=>[c.kind,c.expectedVersion]),[['study_program',2],['task',2]]);
 reconcileInPlace(state,projects,before);assert.equal(state.studyPrograms,programs);assert.equal(state.studyPrograms[0],program);assert.equal(program.minutes,25);assert.equal(program.status,'active');assert.equal(state.tasks[0],task);assert.equal(task.studyOccurrenceDate,today);assert.equal(task.plannedDate,today);assert.equal(state.studyPlans.length,0);
 assert.equal(createEmptyState(today).studyPrograms.length,0);
});

test('undo/rollback preserves captured references and does not reset navigation or drafts',()=>{
 const {state,projects}=base();state.tasks.push({id:'t',area:'estudos',title:'Antes',checklist:[{id:'c',text:'Item',done:false}]});state.finance.accounts.push({id:'a',area:'pessoal',name:'Conta'});
 const original=snapshot(state,projects),task=state.tasks[0],tasks=state.tasks,checklist=task.checklist,item=checklist[0],finance=state.finance,accounts=finance.accounts,account=accounts[0],project=projects[0];
 task.title='Depois';item.done=true;accounts[0].name='Mudou';state.tasks.push({id:'new',area:'estudos',title:'Criada'});state.route='estudos';state.search='texto local';state.activeDayDraft={text:'não enviado'};
 reconcileInPlace(state,projects,original);
 assert.equal(state.tasks,tasks);assert.equal(state.tasks[0],task);assert.equal(task.checklist,checklist);assert.equal(checklist[0],item);assert.equal(item.done,false);assert.equal(task.title,'Antes');assert.equal(state.tasks.length,1);
 assert.equal(state.finance,finance);assert.equal(finance.accounts,accounts);assert.equal(accounts[0],account);assert.equal(account.name,'Conta');assert.equal(projects[0],project);
 assert.equal(state.route,'estudos');assert.equal(state.search,'texto local');assert.equal(state.activeDayDraft.text,'não enviado');
});

test('failed materialization does not partially reconcile live data',()=>{
 const {state,projects}=base();const before=JSON.stringify(state);assert.throws(()=>reconcileInPlace(state,projects,[entity('task','t',{title:'Novo'}),entity('unknown','x')]),/adaptador/);assert.equal(JSON.stringify(state),before);assert.equal(projects.length,1);
});

test('rehydrated running focus pauses; no closed-app time becomes a completed session',()=>{
 const {state,projects}=hydrate(bootstrap([entity('active_focus','focus',{value:{id:'focus',subject:'s',running:true,segmentStartedAt:1234,accumulatedMs:61000}})]));
 assert.equal(state.activeFocus.running,false);assert.equal(state.activeFocus.segmentStartedAt,null);assert.equal(state.activeFocus.accumulatedMs,61000);assert.equal(state.activeFocus.recovered,true);assert.equal(state.studyLogs.length,0);
 state.activeFocus.running=true;state.activeFocus.segmentStartedAt=9999;const running=snapshot(state,projects);reconcileInPlace(state,projects,running);assert.equal(state.activeFocus.running,true);assert.equal(state.activeFocus.segmentStartedAt,9999);
});

test('private context, automation and budget receipts keep their own scope; UI values excluded',()=>{
 const {state,projects}=base();state.dayInputs={pessoal:{text:'texto pessoal'},profissional:{text:'texto profissional'}};state.search='rascunho da busca';state.demoState='offline';state.healthEditId='draft-private';
 state.taskAutomation.proposals=[{id:'pp',area:'pessoal',title:'proposta pessoal'},{id:'pw',area:'profissional',title:'proposta profissional'}];state.taskAutomation.signatures={pessoal:'assinatura pessoal',estudos:'assinatura estudos',profissional:'assinatura profissional'};
 state.finance.budgets.push({id:'b',area:'profissional',month:'2026-11',categoryId:'c',amountCents:500});state.finance.budgetOperations.push({id:'bo',budgetId:'b',request:'{}'});
 const rows=snapshot(state,projects),personal=rows.find(e=>e.kind==='automation'&&e.scope==='pessoal')!,work=rows.find(e=>e.kind==='automation'&&e.scope==='profissional')!;
 assert.equal(JSON.stringify(personal).includes('proposta profissional'),false);assert.equal(JSON.stringify(work).includes('proposta pessoal'),false);assert.equal(JSON.stringify(work).includes('assinatura estudos'),false);assert.equal(rows.find(e=>e.kind==='finance_budget_operation')!.scope,'profissional');
 const prefs=rows.find(e=>e.kind==='runtime_preferences')!.data;assert.equal('demoState' in prefs,false);assert.equal('search' in prefs,false);assert.equal('healthEditId' in prefs,false);
 const loaded=hydrate(bootstrap(rows)).state;assert.equal(loaded.dayInputs.profissional.text,'texto profissional');assert.equal(loaded.taskAutomation.proposals.length,2);
});

test('both finance planning contexts survive switching, saving and rollback',()=>{
 const data=[entity('finance_planning','finance_planning:pessoal',{value:{scope:'pessoal',month:'2026-11',currency:'EUR'}},'pessoal'),entity('finance_planning','finance_planning:profissional',{value:{scope:'profissional',month:'2026-12',currency:'BRL'}},'profissional')];
 const {state,projects}=hydrate(bootstrap(data));state.scope='profissional';state.financePlanning={scope:'profissional',month:'2027-01',currency:'BRL'};
 const rows=snapshot(state,projects);assert.equal(rows.filter(e=>e.kind==='finance_planning').length,2);assert.equal(rows.find(e=>e.kind==='finance_planning'&&e.scope==='pessoal')!.data.month,'2026-11');reconcileInPlace(state,projects,rows);assert.equal(state.financePlanning.month,'2027-01');
});

test('CAS diff covers create, edit, delete and keeps same-scope area changes',()=>{
 const before=[entity('task','edit',{title:'A'}),entity('task','delete',{title:'B'})],after=[entity('task','edit',{title:'Alterada'},'pessoal'),entity('task','create',{title:'Nova'})];
 const result=diff(before,after,versions(before));assert.equal(result.changes.find(c=>c.id==='edit')!.expectedVersion,2);assert.equal(result.changes.find(c=>c.id==='create')!.expectedVersion,null);assert.equal(result.changes.find(c=>c.id==='delete')!.op,'delete');
 assert.throws(()=>diff(before,[entity('task','edit',{title:'A'},'profissional')],versions(before)),/âmbito/);assert.throws(()=>diff(before,after,new Map()),/Versão/);
});

test('payment diff sends typed intent, never client transactions or receipts',()=>{
 const before=[entity('finance_obligation','o',{amountCents:10000,direction:'pay'},'pessoal')];
 const request={kind:'settle',scope:'pessoal',input:{obligationId:'o',accountId:'a',cents:2000,date:today}};
 const after=[...before,entity('finance_operation','op',{kind:'settle',request:JSON.stringify(request),scope:'pessoal'},'pessoal'),entity('finance_transaction','op',{kind:'payment',obligation:'o',from:'a',to:null,cents:2000,date:today,reversed:false},'pessoal')];
 const result=diff(before,after,versions(before));assert.equal(result.changes.length,0);assert.deepEqual(result.finance,[{type:'settle',id:'op',input:request.input}]);assert.throws(()=>diff(before,after.filter(e=>e.kind!=='finance_operation'),versions(before)),/intenção/);
});

test('reversal cannot smuggle an amount edit and cancellation is sent once as intent',()=>{
 const oldTx=entity('finance_transaction','tx',{kind:'payment',cents:1000,date:today,reversed:false},'pessoal');
 const rev=entity('finance_operation','reverse',{kind:'reverse',scope:'pessoal',request:JSON.stringify({kind:'reverse',scope:'pessoal',input:{transactionId:'tx',reason:'Correção sintética'}})},'pessoal');
 const tx=structuredClone(oldTx);Object.assign(tx.data,{reversed:true,reversalId:'reverse',reversalDate:today,reversalReason:'Correção sintética'});
 assert.equal(diff([oldTx],[tx,rev],versions([oldTx])).finance[0].type,'reverse');tx.data.cents=2000;assert.throws(()=>diff([oldTx],[tx,rev],versions([oldTx])),/original/);
 const old=entity('finance_obligation','o',{title:'Conta',amountCents:1000},'pessoal'),changed=structuredClone(old);Object.assign(changed.data,{archived:true,cancelled:true});
 const cancel=entity('finance_operation','cancel',{kind:'cancel',scope:'pessoal',request:JSON.stringify({kind:'cancel',scope:'pessoal',input:{obligationId:'o'}})},'pessoal');
 const result=diff([old],[changed,cancel],versions([old]));assert.equal(result.changes.length,0);assert.equal(result.finance.length,1);
});

test('backend contract contains every adapter kind',()=>{
 const contract=JSON.parse(readFileSync(new URL('../../contratos/v1.json',import.meta.url),'utf8'));
 for(const [,kind] of collections)assert.ok(contract.entityKinds.includes(kind),kind);
});

test('export, backend validation and restoration preserve all critical singleton and study links',async()=>{
 const {prepareCommand}=await import('../../backend/supabase/functions/_shared/validation.mjs');
 const {state,projects}=base();Object.assign(projects[0],{goal:'Objetivo sintético',lifecycle:'ativo',criteria:'Evidência sintética'});
 state.disciplines.push({id:'subject',name:'Matéria sintética',area:'estudos',projectIds:['p-synthetic']});
 state.tasks.push({id:'task',title:'Ação sintética',area:'estudos',project:'p-synthetic',studySubjectId:'subject',status:'a_fazer',priority:'nenhuma',done:false,date:'',dueType:'meta',estimate:25});
 state.studyLogs.push({id:'log',subject:'subject',taskId:'task',date:today,durationSeconds:67,source:'timer'});
 state.activeFocus={id:'focus',subject:'subject',taskId:'task',running:true,accumulatedMs:12000,segmentStartedAt:456};
 state.dayInputs.pessoal={text:'Contexto sintético',mode:'preview',maxActions:3};state.focusTask='task';state.timezone='America/Sao_Paulo';
 const exported=JSON.parse(JSON.stringify(snapshot(state,projects))) as EntityDraft[];
 let persisted:Entity[]=[];
 for(const scope of ['pessoal','profissional'] as const){
  const changes=exported.filter(e=>e.scope===scope).map(e=>({op:'put' as const,kind:e.kind,id:e.id,expectedVersion:null,data:e.data}));
  const prepared=prepareCommand(persisted,{operationId:'export-'+scope,baseRevision:0,scope,changes,finance:[]},{today});
  persisted=prepared.projected.map((e:Entity)=>({...e,version:1,updatedAt:today+'T12:00:00Z'}));
 }
 const archive=JSON.parse(JSON.stringify({...bootstrap([]),entities:persisted}));
 const restored=hydrate(archive,today);assert.equal(restored.state.timezone,'America/Sao_Paulo');assert.equal(restored.state.focusTask,'task');assert.equal(restored.state.dayInputs.pessoal.text,'Contexto sintético');assert.equal(restored.state.studyLogs[0].durationSeconds,67);assert.equal(restored.state.activeFocus.subject,'subject');assert.equal(restored.state.activeFocus.running,false);assert.equal(restored.state.tasks[0].done,false);
 const again=snapshot(restored.state,restored.projects);const changes=diff(persisted.filter(e=>!e.deleted),again,new Map(persisted.map(e=>[entityKey(e),e]))).changes;
 assert.deepEqual(changes.map(c=>c.kind),['active_focus']);
});

test('typed finance round trip restores exact cents, partial balance and reversal history',async()=>{
 const {prepareCommand}=await import('../../backend/supabase/functions/_shared/validation.mjs');
 const initial=[
  entity('finance_account','account',{name:'Conta sintética',bank:'Instituição exemplo',nickname:'',type:'checking',currency:'EUR',openingCents:0,openingDate:'2026-11-01'},'pessoal'),
  entity('finance_category','category',{name:'Categoria sintética',direction:'pay'},'pessoal'),
  entity('finance_obligation','obligation',{title:'Compromisso sintético',direction:'pay',amountCents:10001,currency:'EUR',dueDate:today,categoryId:'category',projectIds:[],project:''},'pessoal')
 ];
 const initialized=prepareCommand([],{operationId:'finance-initial',baseRevision:0,scope:'pessoal',changes:initial.map(e=>({op:'put',kind:e.kind,id:e.id,expectedVersion:null,data:e.data}))},{today});
 let persisted:Entity[]=initialized.projected.map((e:Entity)=>({...e,version:1,updatedAt:today+'T12:00:00Z'}));
 const payment={type:'settle',id:'payment',input:{obligationId:'obligation',accountId:'account',cents:2001,date:today}};
 const paid=prepareCommand(persisted,{operationId:'pay-command',baseRevision:1,scope:'pessoal',changes:[],finance:[payment]},{today});
 persisted=paid.projected.map((e:Entity)=>({...e,version:e.version||1,updatedAt:today+'T12:00:00Z'}));
 const loaded=hydrate({...bootstrap([]),entities:JSON.parse(JSON.stringify(persisted))});assert.equal(loaded.state.finance.transactions[0].cents,2001);assert.equal(loaded.state.finance.obligations[0].amountCents-loaded.state.finance.transactions[0].cents,8000);
 assert.equal(diff(persisted,snapshot(loaded.state,loaded.projects),new Map(persisted.map(e=>[entityKey(e),e]))).finance.length,0);
 const reversed=prepareCommand(persisted,{operationId:'reverse-command',baseRevision:2,scope:'pessoal',changes:[],finance:[{type:'reverse',id:'reversal',input:{transactionId:'payment',reason:'Correção sintética'}}]},{today});
 const restored=hydrate({...bootstrap([]),entities:reversed.projected});assert.equal(restored.state.finance.transactions.length,1);assert.equal(restored.state.finance.transactions[0].reversed,true);assert.equal(restored.state.finance.transactions[0].cents,2001);assert.equal(restored.state.finance.transactions[0].reversalReason,'Correção sintética');assert.equal(restored.state.finance.operations.length,2);
});
