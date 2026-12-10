import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createCoordinator} from '../src/coordinator';
import {createEmptyState,snapshot} from '../src/data/adapter';
import {ApiFailure} from '../src/api';
import type {Bootstrap,Command,Receipt} from '../src/data/types';
const tick=()=>new Promise(r=>setTimeout(r,8));
const copy=<T>(v:T):T=>structuredClone(v);
const stale=()=>new ApiFailure('STALE_VERSION','Mudou em outra sessão.',409);
function setup(){
 const dom=new JSDOM('<div id="save-status"></div><main id="main"></main>',{url:'https://private.test',pretendToBeVisual:true});
 Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});Object.assign(globalThis,{window:dom.window,document:dom.window.document});
 const state=createEmptyState('2030-04-05'),projects=[{id:'project-a',area:'estudos',name:'Projeto sintético',sourceRefs:[]}];
 state.disciplines.push({id:'subject-a',name:'Matéria sintética',area:'estudos',projectIds:['project-a']});
 state.tasks.push({id:'task-a',area:'estudos',title:'Prática',project:'project-a',studySubjectId:'subject-a',status:'a_fazer',done:false});
 state.activeFocus={id:'focus-a',subject:'subject-a',taskId:'task-a',topic:'Tópico sintético',originDate:'2030-04-05',startedAt:1901620800000,segmentStartedAt:performance.now(),accumulatedMs:10000,running:true,pauseCount:0};
 const initial:Bootstrap={schemaVersion:1,revision:1,serverTime:'2030-04-05T12:00:00Z',capabilities:{private:true,openai:false},entities:snapshot(state,projects).map(e=>({...e,version:1,deleted:false,updatedAt:'2030-04-05T12:00:00Z'}))};
 const messages:string[]=[],dialogs:Array<{title:string;html:string}>=[],context:any={actions:{},renderHooks:[],showDialog:(title:string,html:string)=>dialogs.push({title,html}),closeDialog:()=>{}};
 return {dom,state,projects,initial,messages,dialogs,context};
}
function changed(initial:Bootstrap,kind:string,id:string,patch:Record<string,any>){const fresh=copy(initial);fresh.revision++;const row=fresh.entities.find(e=>e.kind===kind&&e.id===id)!;row.version++;Object.assign(row.data,patch);return fresh;}
function background(initial:Bootstrap){const fresh=copy(initial);fresh.revision++;fresh.entities.push({kind:'task',id:'worker-task',scope:'pessoal',area:'estudos',version:1,deleted:false,updatedAt:'2030-04-05T12:01:00Z',data:{id:'worker-task',area:'estudos',title:'Outra prática',status:'a_fazer'}});return fresh;}
function receipt(command:Command,base:Bootstrap,replayed=false):Receipt{
 return {operationId:command.operationId,revision:base.revision+1,replayed,entities:command.changes.map(c=>{const prior=base.entities.find(e=>e.kind===c.kind&&e.id===c.id);return {id:c.id,kind:c.kind,scope:command.scope,area:c.data?.area||prior?.area||'estudos',version:(prior?.version||0)+1,deleted:c.op==='delete',data:c.data?copy(c.data):copy(prior?.data||{}),updatedAt:'2030-04-05T12:02:00Z'};})};
}
function finish(state:any){state.activeFocus=null;state.studyLogs.push({id:'measured-log',subject:'subject-a',taskId:'task-a',date:'2030-04-05',source:'timer',startedAt:1901620800000,finishedAt:1901620937000,durationSeconds:137,minutes:137/60,topic:'Texto <strong data-proof="topic">literal</strong>',note:'Nota preservada'});}
test('pause rebases once over an unrelated scheduler write, retains new rows and metadata, and never changes measured time',async()=>{
 const x=setup(),fresh=background(x.initial),sent:Command[]=[];
 fresh.intelligence={configured:true,enabled:true,state:'ready',month:'2030-04',spentMicrousd:12,reservedMicrousd:0,admissionLimitMicrousd:13500000,hardLimitMicrousd:15000000,jobs:[]};
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async c=>{sent.push(copy(c));if(sent.length===1)throw stale();return receipt(c,fresh);},bootstrap:async()=>fresh});
 bridge.attach({render:()=>bridge.check(),notify:m=>x.messages.push(m),context:x.context});await tick();
 Object.assign(x.state.activeFocus,{running:false,accumulatedMs:137000,segmentStartedAt:null});bridge.notice(()=>x.messages.push('saved'));await tick();
 assert.equal(sent.length,2);assert.equal(sent[1].baseRevision,2);assert.equal(sent[1].operationId,`${sent[0].operationId}:r2`);assert.deepEqual(sent[1].changes,sent[0].changes);
 assert.equal(x.state.activeFocus.accumulatedMs,137000);assert.equal(x.state.activeFocus.running,false);assert.equal(x.state.studyLogs.length,0);assert(x.state.tasks.some((t:any)=>t.id==='worker-task'));
 assert.equal(x.state.intelligenceStatus.state,'ready');assert.deepEqual(x.messages,['saved']);bridge.check();await tick();assert.equal(sent.length,2);x.dom.window.close();
});
test('finalization with a lost rebased response replays the exact receipt and creates one original log ID',async()=>{
 const x=setup(),fresh=background(x.initial),sent:Command[]=[];let committed:Receipt|undefined;
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async c=>{sent.push(copy(c));if(sent.length===1)throw stale();if(sent.length===2){committed=receipt(c,fresh);throw new ApiFailure('NETWORK','Resposta perdida',0);}assert.deepEqual(c,sent[1]);return {...committed!,replayed:true};},bootstrap:async()=>fresh});
 bridge.attach({render:()=>bridge.check(),notify:m=>x.messages.push(m),context:x.context});await tick();finish(x.state);x.state.tasks[0].done=true;x.state.tasks[0].status='concluida';x.state.reviews.push({id:'review-a',subject:'subject-a',session:'measured-log',date:'2030-04-06',title:'Rever'});bridge.notice(()=>x.messages.push('saved'));await tick();
 assert.equal(sent.length,3);assert.equal(x.state.activeFocus,null);assert.equal(x.state.studyLogs.length,1);assert.equal(x.state.studyLogs[0].id,'measured-log');assert.equal(x.state.studyLogs[0].durationSeconds,137);assert.equal(x.state.reviews[0].session,'measured-log');assert.equal(x.state.tasks.find((t:any)=>t.id==='task-a').done,true);assert.equal(x.state.tasks.length,2);assert.deepEqual(x.messages,['saved']);x.dom.window.close();
});
test('a genuine remote focus edit preserves the local duration and live form fields without overwriting either session',async()=>{
 const x=setup(),fresh=changed(x.initial,'active_focus','focus-a',{running:true,accumulatedMs:42000,topic:'Outro dispositivo',segmentStartedAt:0}),sent:Command[]=[];
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async c=>{sent.push(c);throw stale();},bootstrap:async()=>fresh});
 let renders=0;bridge.attach({render:()=>{renders++;bridge.check();},notify:m=>x.messages.push(m),context:x.context});await tick();
 document.getElementById('main')!.innerHTML='<form id="learning-finish-form"><input name="topic"><textarea name="note"></textarea></form>';
 const topic=document.querySelector('input')!,note=document.querySelector('textarea')!;topic.value='<img data-proof="x">';note.value='Campo digitado depois de abrir';note.dispatchEvent(new x.dom.window.Event('input',{bubbles:true}));
 Object.assign(x.state.activeFocus,{running:false,accumulatedMs:137000,segmentStartedAt:null});bridge.check();await tick();
 assert.equal(sent.length,1);assert.equal(renders,0);assert.equal(note.value,'Campo digitado depois de abrir');assert.equal(x.state.activeFocus.topic,'Outro dispositivo');assert.equal(x.state.activeFocus.accumulatedMs,42000);assert.equal(x.state.activeFocus.running,false);assert.equal(x.state.studyLogs.length,0);
 x.context.actions['measurement-recovery-open']();const html=x.dialogs.at(-1)!.html;assert.match(html,/2 min 17 s/);assert.match(html,/Campo digitado depois de abrir/);assert.match(html,/&lt;img data-proof=&quot;x&quot;&gt;/);assert.doesNotMatch(html,/<img data-proof/);
 bridge.check();await tick();assert.equal(sent.length,1,'hydration must not echo a pause to the other device');assert(document.getElementById('measurement-recovery'));
 x.state.scope='profissional';x.context.renderHooks.forEach((f:()=>void)=>f());assert.equal(document.getElementById('measurement-recovery'),null);const count=x.dialogs.length;x.context.actions['measurement-recovery-open']();assert.equal(x.dialogs.length,count);x.dom.window.close();
});
test('a changed subject, task, or transitive project prevents automatic finalization and preserves the attempted log',async()=>{
 for(const [kind,id,patch] of [['task','task-a',{title:'Editada'}],['study_subject','subject-a',{name:'Matéria editada'}],['project','project-a',{name:'Projeto editado'}]] as const){
  const x=setup(),fresh=changed(x.initial,kind,id,patch);let writes=0;
  const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async()=>{writes++;throw stale();},bootstrap:async()=>fresh});bridge.attach({render:()=>bridge.check(),notify:()=>{},context:x.context});await tick();finish(x.state);bridge.check();await tick();
  assert.equal(writes,1,kind);assert.equal(x.state.studyLogs.length,0);assert.equal(x.state.activeFocus.running,false);x.context.actions['measurement-recovery-open']();assert.match(x.dialogs.at(-1)!.html,/2 min 17 s/);assert.match(x.dialogs.at(-1)!.html,/Nota preservada/);bridge.check();await tick();assert.equal(writes,1);x.dom.window.close();
 }
});
test('uncertain finalization stays read-only until the identical operation is confirmed; reconnect does not erase recovery',async()=>{
 const x=setup(),sent:Command[]=[];let committed:Receipt|undefined,reads=0;
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async c=>{sent.push(copy(c));committed??=receipt(c,x.initial);if(sent.length<=2)throw new ApiFailure('NETWORK','Sem resposta',0);return {...committed,replayed:true};},bootstrap:async()=>{reads++;return x.initial;}});
 bridge.attach({render:()=>bridge.check(),notify:m=>x.messages.push(m),context:x.context});await tick();finish(x.state);bridge.check();await tick();
 assert.equal(sent.length,2);assert.deepEqual(sent[0],sent[1]);assert.equal(bridge.paused,true);assert.equal(x.state.activeFocus.running,false);assert.equal(x.state.studyLogs.length,0);assert.equal(await bridge.refresh(),'deferred');assert.equal(reads,0);
 x.context.actions['measurement-recovery-retry']();await tick();assert.equal(sent.length,3);assert.deepEqual(sent[2],sent[0]);assert.equal(x.state.studyLogs.length,1);assert.equal(x.state.studyLogs[0].durationSeconds,137);assert.equal(x.state.activeFocus,null);assert.equal(bridge.paused,false);assert.equal(document.getElementById('measurement-recovery'),null);bridge.check();await tick();assert.equal(sent.length,3);x.dom.window.close();
});
test('a malformed or wrong receipt never confirms a measurement or creates a new operation identity',async()=>{
 const x=setup(),sent:Command[]=[];
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async c=>{sent.push(copy(c));return {...receipt(c,x.initial),operationId:'wrong-operation'};},bootstrap:async()=>x.initial});bridge.attach({render:()=>bridge.check(),notify:()=>{},context:x.context});await tick();finish(x.state);bridge.check();await tick();assert.equal(sent.length,2);assert.deepEqual(sent[0],sent[1]);assert.equal(x.state.studyLogs.length,0);assert.equal(bridge.paused,true);assert(document.getElementById('measurement-recovery'));x.dom.window.close();
});
test('the server can reject a compatible retry on current invariants without losing the measured draft',async()=>{
 const x=setup(),fresh=background(x.initial);let writes=0;
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async()=>{writes++;if(writes===1)throw stale();throw new ApiFailure('INVARIANT_VIOLATION','Conflito atual.',422);},bootstrap:async()=>fresh});bridge.attach({render:()=>bridge.check(),notify:()=>{},context:x.context});await tick();finish(x.state);bridge.check();await tick();assert.equal(writes,2);assert.equal(x.state.studyLogs.length,0);assert(x.state.tasks.some((t:any)=>t.id==='worker-task'));x.context.actions['measurement-recovery-open']();assert.match(x.dialogs.at(-1)!.html,/2 min 17 s/);bridge.check();await tick();assert.equal(writes,2);x.dom.window.close();
});
test('no second rebase is attempted if the workspace changes again during the retry',async()=>{
 const x=setup(),fresh=background(x.initial);let writes=0;
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async()=>{writes++;throw stale();},bootstrap:async()=>fresh});bridge.attach({render:()=>bridge.check(),notify:()=>{},context:x.context});await tick();finish(x.state);bridge.check();await tick();assert.equal(writes,2);assert.equal(x.state.studyLogs.length,0);assert(document.getElementById('measurement-recovery'));x.dom.window.close();
});
test('a project prerequisite added concurrently is a relevant change, even if the project row version stays the same',async()=>{
 const x=setup(),fresh=background(x.initial);fresh.entities.push({kind:'project',id:'other-project',scope:'pessoal',area:'estudos',data:{id:'other-project',name:'Pré-requisito',area:'estudos',sourceRefs:[]},version:1,deleted:false,updatedAt:fresh.serverTime},{kind:'project_relation',id:'new-prerequisite',scope:'pessoal',area:'estudos',data:{id:'new-prerequisite',area:'estudos',from:'project-a',to:'other-project',type:'depends_on'},version:1,deleted:false,updatedAt:fresh.serverTime});let writes=0;
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async()=>{writes++;throw stale();},bootstrap:async()=>fresh});bridge.attach({render:()=>bridge.check(),notify:()=>{},context:x.context});await tick();finish(x.state);bridge.check();await tick();assert.equal(writes,1);assert.equal(x.state.studyLogs.length,0);x.dom.window.close();
});
test('an existing prerequisite target changing prevents rebase transitively',async()=>{
 const x=setup();x.projects.push({id:'prerequisite',area:'estudos',name:'Base',sourceRefs:[]});x.state.relations.push({id:'relation-a',area:'estudos',from:'project-a',to:'prerequisite',type:'depends_on'});
 x.initial.entities=snapshot(x.state,x.projects).map(e=>({...e,version:1,deleted:false,updatedAt:x.initial.serverTime}));const fresh=changed(x.initial,'project','prerequisite',{lifecycle:'cancelado'});let writes=0;
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async()=>{writes++;throw stale();},bootstrap:async()=>fresh});bridge.attach({render:()=>bridge.check(),notify:()=>{},context:x.context});await tick();finish(x.state);bridge.check();await tick();assert.equal(writes,1);assert.equal(x.state.studyLogs.length,0);assert(document.getElementById('measurement-recovery'));x.dom.window.close();
});
test('a measured checkpoint detected offline is retained locally and paused without dispatch or invented study time',async()=>{
 const x=setup();let writes=0;
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async()=>{writes++;throw Error('No dispatch');},bootstrap:async()=>x.initial});bridge.attach({render:()=>{},notify:()=>{},context:x.context});await tick();
 Object.defineProperty(navigator,'onLine',{value:false,configurable:true});window.dispatchEvent(new x.dom.window.Event('offline'));
 Object.assign(x.state.activeFocus,{accumulatedMs:137000,segmentStartedAt:null,running:false});bridge.check();await tick();
 assert.equal(writes,0);assert.equal(x.state.studyLogs.length,0);assert.equal(x.state.activeFocus.running,false);x.context.actions['measurement-recovery-open']();assert.match(x.dialogs.at(-1)!.html,/2 min 17 s/);assert.match(x.dialogs.at(-1)!.html,/não foi salva/);assert.doesNotMatch(x.dialogs.at(-1)!.html,/measurement-recovery-retry/);x.dom.window.close();
});
test('a refresh started before the timer mutation cannot overwrite its successful rebased receipt',async()=>{
 const x=setup(),localFocus=copy(x.state.activeFocus);x.state.activeFocus=null;x.initial.entities=x.initial.entities.filter(e=>e.kind!=='active_focus');const fresh=background(x.initial);let reads=0,writes=0,resolveOld!:(v:Bootstrap)=>void;
 const bridge=createCoordinator(x.initial,x.state,x.projects,{execute:async c=>{writes++;if(writes===1)throw stale();return receipt(c,fresh);},bootstrap:()=>++reads===1?new Promise<Bootstrap>(resolve=>resolveOld=resolve):Promise.resolve(fresh)});
 bridge.attach({render:()=>bridge.check(),notify:()=>{},context:x.context});await tick();const oldRead=bridge.refresh();x.state.activeFocus={...localFocus,running:false,accumulatedMs:137000,segmentStartedAt:null};bridge.check();await tick();assert.equal(writes,2);resolveOld(x.initial);assert.equal(await oldRead,'deferred');assert.equal(x.state.activeFocus.accumulatedMs,137000);assert(x.state.tasks.some((t:any)=>t.id==='worker-task'));assert.equal(bridge.paused,false);x.dom.window.close();
});
