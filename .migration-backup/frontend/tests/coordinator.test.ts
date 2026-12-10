import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createCoordinator} from '../src/coordinator';
import {createEmptyState,snapshot} from '../src/data/adapter';
import {ApiFailure} from '../src/api';
import type {Bootstrap,Command,Entity,Receipt} from '../src/data/types';
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
function setup(patch:Record<string,any>={}){
 const dom=new JSDOM('<div id="save-status"></div><main id="main"></main>',{url:'https://private.test',pretendToBeVisual:true});
 Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document});
 const state=createEmptyState('2030-04-05'),projects:any[]=[];
 Object.assign(state,patch);
 const entities=snapshot(state,projects).map(e=>({...e,version:1,deleted:false,updatedAt:'2030-04-05T12:00:00Z'}));
 const initial:Bootstrap={schemaVersion:1,revision:1,serverTime:'2030-04-05T12:00:00Z',entities,capabilities:{private:true,openai:false}};
 return {dom,state,projects,initial};
}
test('success and undo controls are released only after server receipt; repeated check does not write again',async()=>{
 const {dom,state,projects,initial}=setup();let resolve!:(r:Receipt)=>void;const sent:Command[]=[];const messages:string[]=[];
 const execute=(c:Command)=>{sent.push(c);return new Promise<Receipt>(r=>resolve=r);};
 const bridge=createCoordinator(initial,state,projects,{execute,bootstrap:async()=>initial});
 bridge.attach({render:()=>bridge.check(),notify:m=>messages.push(m),context:{}});await tick();
 state.tasks.push({id:'test-task',area:'pessoal',title:'Fixture',status:'inbox'});bridge.notice(()=>messages.push('saved'));bridge.check();await tick();
 assert.equal(sent.length,1);assert.deepEqual(messages,[]);assert.equal(bridge.paused,true);
 const c=sent[0];resolve({operationId:c.operationId,revision:2,replayed:false,entities:c.changes.map(ch=>({id:ch.id,kind:ch.kind,scope:c.scope,area:String(ch.data?.area||'pessoal'),version:1,data:ch.data!,deleted:false,updatedAt:'2030-04-05T12:00:01Z'}))});
 await tick();assert.deepEqual(messages,['saved']);assert.equal(state.tasks.length,1);assert.equal(bridge.paused,false);bridge.check();await tick();assert.equal(sent.length,1);dom.window.close();
});
test('rejection restores confirmed records in place and suppresses successful toast',async()=>{
 const {dom,state,projects,initial}=setup();const tasks=state.tasks,messages:string[]=[];
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw new ApiFailure('INVARIANT_VIOLATION','Horário em conflito.',422);},bootstrap:async()=>initial});
 bridge.attach({render:()=>{},notify:m=>messages.push(m),context:{}});await tick();state.tasks.push({id:'new-task',title:'Fixture',area:'pessoal'});bridge.notice(()=>messages.push('saved'));bridge.check();await tick();
 assert.equal(state.tasks,tasks);assert.equal(tasks.length,0);assert.deepEqual(messages,['Horário em conflito.']);dom.window.close();
});
test('a transport retry uses the identical command operationId',async()=>{
 const {dom,state,projects,initial}=setup();const ids:string[]=[];
 const bridge=createCoordinator(initial,state,projects,{execute:async command=>{ids.push(command.operationId);throw new ApiFailure('NETWORK','Não confirmado',0);},bootstrap:async()=>initial});
 bridge.attach({render:()=>{},notify:()=>{},context:{}});await tick();state.compact=true;bridge.check();await tick();assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);assert.equal(state.compact,false);assert.equal(state.demoState,'offline');dom.window.close();
});

test('automatic batches are isolated, carry their flag through retry and never absorb a manual edit',async()=>{
 const {dom,state,projects,initial}=setup(),sent:Command[]=[];let failOnce=true,revision=initial.revision;
 const execute=async(c:Command):Promise<Receipt>=>{sent.push(structuredClone(c));if(c.automation&&failOnce){failOnce=false;throw new ApiFailure('NETWORK','Resposta incerta',0);}return {operationId:c.operationId,revision:++revision,replayed:false,entities:c.changes.map(ch=>({id:ch.id,kind:ch.kind,scope:c.scope,area:String(ch.data?.area||'pessoal'),data:ch.data||{},deleted:ch.op==='delete',version:(ch.expectedVersion||0)+1,updatedAt:new Date().toISOString()}))};};
 const bridge=createCoordinator(initial,state,projects,{execute,bootstrap:async()=>initial});bridge.attach({render:()=>{},notify:()=>{},context:{automationAllowed:()=>true}});await tick();
 state.compact=true;let ran=false;bridge.runAutomation(()=>{ran=true;state.tasks.push({id:'should-not-mix',area:'pessoal',title:'Não misturar'});});assert.equal(ran,false);bridge.check();await tick();assert.equal(sent.length,1);assert.equal(sent[0].automation,undefined);
 bridge.runAutomation(()=>state.tasks.push({id:'auto-fixture',area:'pessoal',title:'Automação sintética',status:'inbox'}));await tick();assert.equal(sent.length,3);assert.equal(sent[1].automation,true);assert.deepEqual(sent[1],sent[2]);assert.equal(state.tasks.length,1);
 state.tasks=[];bridge.check();await tick();assert.equal(sent[3].automation,undefined);assert.equal(sent[3].changes[0].op,'delete');assert.equal(bridge.paused,false);dom.window.close();
});

test('confirmed snapshot excludes drafts, is detached, and commit events expose only receipt metadata after acknowledgement',async()=>{
 const {dom,state,projects,initial}=setup(),events:any[]=[];let resolve!:(r:Receipt)=>void,command!:Command;dom.window.addEventListener('gn:committed',(event:any)=>events.push(event.detail));
 const bridge=createCoordinator(initial,state,projects,{execute:c=>{command=c;return new Promise(r=>resolve=r);},bootstrap:async()=>initial});bridge.attach({render:()=>{},notify:()=>{},context:{}});await tick();
 state.compact=true;const first=bridge.readConfirmed();assert.equal(first.entities.find(e=>e.kind==='runtime_preferences')!.data.compact,false);first.capabilities.openai=true;assert.equal(state.capabilities.openai,false);bridge.check();await tick();assert.equal(bridge.hasProtectedWork,true);assert.deepEqual(events,[]);
 resolve({operationId:command.operationId,revision:2,replayed:true,entities:command.changes.map(c=>({kind:c.kind,id:c.id,scope:command.scope,area:c.data?.area||'pessoal',data:c.data!,version:(c.expectedVersion||0)+1,deleted:false,updatedAt:new Date().toISOString()}))});await tick();assert.equal(events.length,1);assert.deepEqual(Object.keys(events[0]).sort(),['automatic','changed','interactions','operationId','replayed','revision','scope']);assert.equal(events[0].scope,'pessoal');assert.ok(events[0].changed.every((r:any)=>Object.keys(r).sort().join(',')==='deleted,id,kind,version'));assert.equal(events[0].replayed,true);
 const confirmed=bridge.readConfirmed();confirmed.entities.find(e=>e.kind==='runtime_preferences')!.data.compact=false;assert.equal(bridge.readConfirmed().entities.find(e=>e.kind==='runtime_preferences')!.data.compact,true);bridge.check();await tick();assert.equal(events.length,1);assert.equal(bridge.hasProtectedWork,false);dom.window.close();
});

test('server action reports confirmed only after its refreshed state, and remains false when blocked or refresh fails',async()=>{
 const {dom,state,projects,initial}=setup(),messages:string[]=[];let calls=0,failRefresh=false;
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('not used');},bootstrap:async()=>{if(failRefresh)throw new ApiFailure('NETWORK','Consulta não confirmada',0);return initial;}});bridge.attach({render:()=>{},notify:m=>messages.push(m),context:{}});await tick();
 state.compact=true;assert.deepEqual(await bridge.runServerAction(async()=>{calls++;return {id:'server-action'};},'Salvo'),{confirmed:false});assert.equal(calls,0);state.compact=false;
 assert.deepEqual(await bridge.runServerAction(async()=>{calls++;return {id:'server-action'};},'Salvo'),{confirmed:true,result:{id:'server-action'}});assert.equal(calls,1);assert.equal(messages.at(-1),'Salvo');
 failRefresh=true;messages.length=0;assert.deepEqual(await bridge.runServerAction(async()=>{calls++;return {id:'same-idempotent-request'};},'Salvo'),{confirmed:false});assert.equal(calls,2);assert.doesNotMatch(messages.join(' '),/Salvo/);dom.window.close();
});

test('server action confirmation requires bootstrap to include the action and nested receipt revisions',async()=>{
 const {dom,state,projects,initial}=setup(),messages:string[]=[];let fresh=initial;
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:async()=>fresh});bridge.attach({render(){},notify:m=>messages.push(m),context:{}});await tick();
 assert.deepEqual(await bridge.runServerAction(async()=>({status:'applied',revision:2}),'Criação confirmada'),{confirmed:false});assert.equal(bridge.readConfirmed().revision,1);assert.doesNotMatch(messages.join(' '),/Criação confirmada/);
 fresh=withBackgroundTask(initial);messages.length=0;assert.deepEqual(await bridge.runServerAction(async()=>({revision:2,receipt:{revision:4}}),'Criação confirmada'),{confirmed:false});assert.equal(bridge.readConfirmed().revision,1);assert.equal(state.tasks.length,0);assert.doesNotMatch(messages.join(' '),/Criação confirmada/);
 fresh={...fresh,revision:4};const outcome=await bridge.runServerAction(async()=>({revision:2,receipt:{revision:4}}),'Criação confirmada');assert.equal(outcome.confirmed,true);assert.equal(bridge.readConfirmed().revision,4);assert.equal(state.tasks[0].id,'background-task');assert.equal(messages.at(-1),'Criação confirmada');dom.window.close();
});

test('automation cannot run over drafts or measurement; server rejection suspends it without blocking the next manual save',async()=>{
 const {dom,state,projects,initial}=setup(),sent:Command[]=[];initial.capabilities.automationAvailability={available:true,reason:'ready',checkedAt:new Date().toISOString(),validUntil:new Date(Date.now()+180000).toISOString(),lastConfirmedAt:new Date().toISOString(),scopes:{pessoal:{available:true,reason:'ready'},profissional:{available:false,reason:'policy_disabled'}}};
 const bridge=createCoordinator(initial,state,projects,{execute:async c=>{sent.push(c);if(c.automation)throw new ApiFailure('AUTOMATION_UNAVAILABLE','Atena indisponível.',409);return {operationId:c.operationId,revision:2,replayed:false,entities:c.changes.map(ch=>({id:ch.id,kind:ch.kind,scope:c.scope,area:ch.data?.area||'pessoal',data:ch.data!,deleted:false,version:(ch.expectedVersion||0)+1,updatedAt:new Date().toISOString()}))};},bootstrap:async()=>initial});
 bridge.attach({render:()=>{},notify:()=>{},context:{automationAllowed:()=>state.capabilities.automationAvailability.available&&state.capabilities.automationAvailability.scopes.pessoal.available}});await tick();
 const form=dom.window.document.createElement('form');form.innerHTML='<input name="title">';dom.window.document.body.append(form);const input=form.querySelector('input')!;input.value='Rascunho preservado';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));input.blur();let ran=false;bridge.runAutomation(()=>{ran=true;});assert.equal(ran,false);form.remove();
 state.activeFocus={id:'paused-fixture',running:false};bridge.runAutomation(()=>{ran=true;});assert.equal(ran,false);state.activeFocus=null;
 bridge.runAutomation(()=>state.tasks.push({id:'rejected-auto',area:'pessoal',title:'Automática'}));await tick();assert.equal(sent.length,1);assert.equal(state.tasks.length,0);assert.equal(state.capabilities.automationAvailability.available,true);assert.equal(state.capabilities.automationAvailability.scopes.pessoal.available,false);assert.equal(state.capabilities.automationAvailability.scopes.profissional.reason,'policy_disabled');assert.equal(bridge.paused,false);
 bridge.runAutomation(()=>{ran=true;});assert.equal(ran,false);state.compact=true;bridge.check();await tick();assert.equal(sent.length,2);assert.equal(sent[1].automation,undefined);assert.equal(state.compact,true);dom.window.close();
});
function withBackgroundTask(initial:Bootstrap):Bootstrap{return {...initial,revision:initial.revision+1,entities:[...initial.entities,{id:'background-task',kind:'task',scope:'pessoal',area:'estudos',version:1,deleted:false,updatedAt:'2030-04-05T12:01:00Z',data:{id:'background-task',title:'Prática do programa',area:'estudos',status:'a_fazer',plannedDate:'2030-04-05'}}]};}

test('diagnostic refresh shares one read and preserves an open form, scope, timer and confirmed entity versions',async()=>{
 const {dom,state,projects,initial}=setup();let reads=0,writes=0,renders=0,statusUpdates=0,resolve!:(b:Bootstrap)=>void;
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{writes++;throw Error('Unexpected write');},bootstrap:()=>{reads++;return new Promise(r=>resolve=r);}});bridge.attach({render:()=>renders++,refreshStatus:()=>statusUpdates++,notify(){},context:{}});await tick();
 document.getElementById('main')!.innerHTML='<dialog open><form><textarea name="notes">Rascunho inicial</textarea></form></dialog>';const input=document.querySelector('textarea')!;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));state.activeFocus={id:'paused-focus',running:false,accumulatedMs:61000};const before=snapshot(state,projects),tasks=state.tasks;
 assert.equal(await bridge.refresh(),'deferred');const pending=bridge.refreshDiagnostics();assert.equal(bridge.refreshDiagnostics(),pending);await tick();assert.equal(reads,1);input.value='Texto digitado durante a consulta';state.scope='profissional';
 const fresh=withBackgroundTask(initial);fresh.capabilities={private:true,openai:true,automationAvailability:{available:true,reason:'ready',checkedAt:new Date().toISOString(),validUntil:new Date(Date.now()+180000).toISOString(),lastConfirmedAt:new Date().toISOString(),scopes:{pessoal:{available:true,reason:'ready'},profissional:{available:false,reason:'policy_disabled'}}}};fresh.intelligence={configured:true,enabled:true,state:'ready',month:'2030-04',spentMicrousd:10,reservedMicrousd:0,admissionLimitMicrousd:13500000,hardLimitMicrousd:15000000,jobs:[]};resolve(fresh);
 assert.equal(await pending,'updated');assert.equal(input.value,'Texto digitado durante a consulta');assert.equal(document.querySelector('dialog')!.open,true);assert.equal(state.scope,'profissional');assert.deepEqual(snapshot(state,projects),before);assert.equal(state.tasks,tasks);assert.equal(state.activeFocus.accumulatedMs,61000);assert.equal(bridge.readConfirmed().revision,1);assert.equal(bridge.readConfirmed().entities.some(e=>e.id==='background-task'),false);assert.equal(state.capabilities.automationAvailability.scopes.profissional.available,false);assert.equal(state.intelligenceStatus.spentMicrousd,10);assert.equal(renders,0);assert.equal(statusUpdates,1);assert.equal(writes,0);assert.equal(await bridge.refreshDiagnostics(),'deferred');assert.equal(reads,1);dom.window.close();
});

test('diagnostic reads cannot regress a confirmed revision or overwrite a newer diagnostic',async()=>{
 const {dom,state,projects,initial}=setup();let resolve!:(b:Bootstrap)=>void;const bridge=createCoordinator(initial,state,projects,{bootstrap:()=>new Promise(r=>resolve=r),execute:async c=>({operationId:c.operationId,revision:2,replayed:false,entities:c.changes.map(ch=>({...ch,scope:c.scope,area:ch.data!.area||'pessoal',data:ch.data!,deleted:false,version:(ch.expectedVersion||0)+1,updatedAt:new Date().toISOString()}))})});bridge.attach({render(){},notify(){},context:{}});await tick();
 const pending=bridge.refreshDiagnostics();await tick();state.compact=true;bridge.check();await tick();assert.equal(bridge.readConfirmed().revision,2);resolve({...initial,capabilities:{private:true,openai:true}});assert.equal(await pending,'deferred');assert.equal(state.capabilities.openai,false);assert.equal(state.compact,true);dom.window.close();
 const second=setup(),now=Date.now();second.initial.capabilities.automationAvailability={available:false,reason:'budget_exhausted',checkedAt:new Date(now).toISOString(),validUntil:new Date(now+180000).toISOString(),lastConfirmedAt:null,scopes:{pessoal:{available:false,reason:'budget_exhausted'},profissional:{available:false,reason:'policy_disabled'}}};const old=structuredClone(second.initial);old.capabilities.openai=true;old.capabilities.automationAvailability!.checkedAt=new Date(now-1000).toISOString();const other=createCoordinator(second.initial,second.state,second.projects,{execute:async()=>{throw Error();},bootstrap:async()=>old});other.attach({render(){},notify(){},context:{}});await tick();assert.equal(await other.refreshDiagnostics(),'deferred');assert.equal(second.state.capabilities.automationAvailability.reason,'budget_exhausted');second.dom.window.close();
});

test('diagnostic failure is throttled for thirty seconds without blocking manual work or rollover',async()=>{
 const {dom,state,projects,initial}=setup();let reads=0;const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:()=>{reads++;throw new ApiFailure('NETWORK','Falha sintética',0);}});bridge.attach({render(){},notify(){},context:{}});await tick();const realNow=Date.now;let now=realNow();Date.now=()=>now;
 try{assert.equal(await bridge.refreshDiagnostics(),'unavailable');assert.equal(bridge.paused,false);assert.equal(await bridge.refreshDiagnostics(),'deferred');now+=30000;assert.equal(await bridge.refreshDiagnostics(),'unavailable');assert.equal(reads,2);bridge.requestDayChange('2030-04-06');now+=30000;assert.equal(await bridge.refreshDiagnostics(),'unavailable');assert.equal(state.dayChangePending,'2030-04-06');assert.equal(bridge.canReloadForDayChange(),true);}finally{Date.now=realNow;dom.window.close();}
});

test('sending the conversation releases its empty draft even while focused; other drafts still block apply',async()=>{
 const {dom,state,projects,initial}=setup();let actions=0;const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:async()=>initial});bridge.attach({render(){},notify(){},context:{}});await tick();
 document.getElementById('main')!.innerHTML='<form id="atena-conversation"><textarea></textarea></form>';const input=document.querySelector('textarea')!;input.value='Organizar uma proposta';input.focus();input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.equal(bridge.hasProtectedWork,true);input.value='';assert.equal(bridge.hasProtectedWork,false);assert.deepEqual(await bridge.runServerAction(async()=>{actions++;return 'receipt';},'Confirmado'),{confirmed:true,result:'receipt'});assert.equal(actions,1);
 input.value='Novo rascunho';input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.equal(bridge.hasProtectedWork,true);input.value='';input.blur();document.getElementById('main')!.insertAdjacentHTML('beforeend','<form><input name="other" value="Outro rascunho"></form>');document.querySelector('input')!.dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.equal(bridge.hasProtectedWork,true);assert.deepEqual(await bridge.runServerAction(async()=>{actions++;},'Confirmado'),{confirmed:false});assert.equal(actions,1);dom.window.close();
});
test('background refresh updates the same arrays, preserves navigation and does not echo a write',async()=>{
 const {dom,state,projects,initial}=setup();const tasks=state.tasks;let writes=0,renders=0;
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{writes++;throw Error('Unexpected write');},bootstrap:async()=>withBackgroundTask(initial)});
 state.route='estudos';state.studySubject='subject-filter';
 bridge.attach({render:()=>{renders++;bridge.check();},notify:()=>{},context:{}});await tick();
 assert.equal(await bridge.refresh(),'updated');await tick();assert.equal(state.tasks,tasks);assert.equal(tasks[0].id,'background-task');assert.equal(state.route,'estudos');assert.equal(state.studySubject,'subject-filter');assert.equal(writes,0);assert.equal(renders,1);
 assert.equal(await bridge.refresh(),'unchanged');assert.equal(renders,1);dom.window.close();
});
test('refresh defers for an open dialog and a blurred inline draft, then updates after leaving the form',async()=>{
 const {dom,state,projects,initial}=setup();let reads=0;
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:async()=>{reads++;return withBackgroundTask(initial);}});
 bridge.attach({render:()=>{},notify:()=>{},context:{}});await tick();
 document.getElementById('main')!.innerHTML='<dialog open><form><input value="rascunho"></form></dialog>';
 assert.equal(await bridge.refresh(),'deferred');assert.equal(reads,0);
 document.getElementById('main')!.innerHTML='<form><textarea>anotação sem salvar</textarea></form>';
 document.querySelector('textarea')!.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
 assert.equal(await bridge.refresh(),'deferred');assert.equal(reads,0);assert.equal(document.querySelector('textarea')!.value,'anotação sem salvar');
 document.getElementById('main')!.innerHTML='';assert.equal(await bridge.refresh(),'updated');assert.equal(reads,1);dom.window.close();
});
test('input started while a refresh is in flight is preserved and the response is deferred',async()=>{
 const {dom,state,projects,initial}=setup();let resolve!:(data:Bootstrap)=>void;
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:()=>new Promise<Bootstrap>(r=>resolve=r)});
 bridge.attach({render:()=>{document.getElementById('main')!.innerHTML='rendered';},notify:()=>{},context:{}});await tick();
 const refreshing=bridge.refresh();document.getElementById('main')!.innerHTML='<form><input value="comecei agora"></form>';
 document.querySelector('input')!.dispatchEvent(new dom.window.Event('input',{bubbles:true}));resolve(withBackgroundTask(initial));
 assert.equal(await refreshing,'deferred');assert.equal(state.tasks.length,0);assert.equal(document.querySelector('input')!.value,'comecei agora');dom.window.close();
});
test('focused visual choices protect an untouched form from refresh until the user leaves the group',async()=>{
 const {dom,state,projects,initial}=setup();let reads=0,renders=0;
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:async()=>{reads++;return withBackgroundTask(initial);}});
 bridge.attach({render:()=>{renders++;document.getElementById('main')!.innerHTML='rendered';},notify:()=>{},context:{}});await tick();
 document.getElementById('main')!.innerHTML='<form><label>Humor<select name="mood" hidden><option value="">Não informar</option><option value="bem">Bem</option></select></label><div role="radiogroup" aria-label="Humor"><button type="button" class="vn-choice" role="radio" aria-checked="false">Bem</button></div></form><button id="outside" type="button">Sair do formulário</button>';
 const choice=document.querySelector<HTMLButtonElement>('.vn-choice')!;choice.focus();
 assert.equal(bridge.hasProtectedWork,true);assert.equal(await bridge.refresh(),'deferred');assert.equal(reads,0);assert.equal(renders,0);assert.equal(document.activeElement,choice);assert.equal(state.tasks.length,0);
 document.getElementById('outside')!.focus();
 assert.equal(bridge.hasProtectedWork,false);assert.equal(await bridge.refresh(),'updated');assert.equal(reads,1);assert.equal(renders,1);assert.equal(state.tasks[0].id,'background-task');dom.window.close();
});

test('background refresh does not interrupt an active study clock or apply over an unsaved command',async()=>{
 const {dom,state,projects,initial}=setup({activeFocus:{id:'focus',subject:'s',running:true,segmentStartedAt:50,activeSeconds:12}});let reads=0;
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:async()=>{reads++;return withBackgroundTask(initial);}});
 bridge.attach({render:()=>{},notify:()=>{},context:{}});await tick();
 assert.equal(await bridge.refresh(),'deferred');assert.equal(reads,0);assert.equal(state.activeFocus.running,true);assert.equal(state.activeFocus.activeSeconds,12);
 state.activeFocus.running=false;assert.equal(await bridge.refresh(),'deferred');assert.equal(reads,0);dom.window.close();
});

test('a refresh rechecks visibility and connectivity after the response arrives',async()=>{
 for(const changed of ['visibility','network']){
  const {dom,state,projects,initial}=setup();let resolve!:(value:Bootstrap)=>void,renders=0;
  const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:()=>new Promise<Bootstrap>(r=>resolve=r)});
  bridge.attach({render:()=>{renders++;},notify:()=>{},context:{}});await tick();
  const pending=bridge.refresh();
  if(changed==='visibility')Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});
  else Object.defineProperty(navigator,'onLine',{value:false,configurable:true});
  resolve(withBackgroundTask(initial));assert.equal(await pending,'deferred',changed);assert.equal(renders,0);assert.equal(state.tasks.length,0);
  dom.window.close();
 }
});

test('reconnecting verifies the network without discarding a blurred draft or applying newer rows over it',async()=>{
 const {dom,state,projects,initial}=setup();let renders=0,reads=0,writes=0;
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{writes++;throw Error('Unexpected write');},bootstrap:async()=>{reads++;return withBackgroundTask(initial);}});
 bridge.attach({render:()=>{renders++;document.getElementById('main')!.innerHTML='repaint';},notify:()=>{},context:{}});await tick();
 document.getElementById('main')!.innerHTML='<form><textarea>rascunho conservado</textarea></form>';
 document.querySelector('textarea')!.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
 Object.defineProperty(navigator,'onLine',{value:false,configurable:true});window.dispatchEvent(new dom.window.Event('offline'));
 assert.equal(state.demoState,'offline');assert.equal(bridge.paused,true);assert.equal(renders,0);
 Object.defineProperty(navigator,'onLine',{value:true,configurable:true});window.dispatchEvent(new dom.window.Event('online'));await tick();
 assert.equal(reads,1);assert.equal(state.demoState,'normal');assert.equal(bridge.paused,false);assert.equal(state.tasks.length,0);assert.equal(renders,0);
 assert.equal(document.querySelector('textarea')!.value,'rascunho conservado');assert.equal(writes,0);
 document.getElementById('main')!.innerHTML='';assert.equal(await bridge.refresh(),'updated');assert.equal(state.tasks[0].id,'background-task');assert.equal(renders,1);
 dom.window.close();
});

test('an old refresh failure cannot mark the app offline after a concurrent commit succeeds',async()=>{
 const {dom,state,projects,initial}=setup();let reject!:(error:Error)=>void,renders=0;const commands:Command[]=[];
 const bridge=createCoordinator(initial,state,projects,{execute:async command=>{
  commands.push(command);return {operationId:command.operationId,revision:2,replayed:false,entities:command.changes.map(ch=>({id:ch.id,kind:ch.kind,scope:command.scope,area:String(ch.data?.area||'pessoal'),data:ch.data!,version:2,deleted:false,updatedAt:'2030-04-05T12:01:00Z'}))};
 },bootstrap:()=>new Promise<Bootstrap>((_,r)=>reject=r)});
 bridge.attach({render:()=>{renders++;},notify:()=>{},context:{}});await tick();const pending=bridge.refresh();
 state.compact=true;bridge.check();await tick();assert.equal(commands.length,1);assert.equal(state.compact,true);assert.equal(renders,1);
 reject(new ApiFailure('NETWORK','Leitura antiga falhou',0));assert.equal(await pending,'unavailable');
 assert.equal(state.demoState,'normal');assert.equal(bridge.paused,false);assert.equal(state.compact,true);assert.equal(renders,1);assert.equal(document.getElementById('save-status')!.textContent,'Salvo');
 dom.window.close();
});

test('a refresh resolved during a pending commit cannot replace its local records',async()=>{
 const {dom,state,projects,initial}=setup();let resolveRead!:(b:Bootstrap)=>void,resolveWrite!:(r:Receipt)=>void,command!:Command;
 const bridge=createCoordinator(initial,state,projects,{execute:c=>{command=c;return new Promise<Receipt>(r=>resolveWrite=r);},bootstrap:()=>new Promise<Bootstrap>(r=>resolveRead=r)});
 bridge.attach({render:()=>{},notify:()=>{},context:{}});await tick();const pending=bridge.refresh();
 state.tasks.push({id:'local-task',title:'Edição em curso',area:'pessoal',status:'inbox'});bridge.check();await tick();
 resolveRead(withBackgroundTask(initial));assert.equal(await pending,'deferred');assert.equal(state.tasks[0].id,'local-task');assert.equal(bridge.paused,true);
 resolveWrite({operationId:command.operationId,revision:2,replayed:false,entities:command.changes.map(ch=>({id:ch.id,kind:ch.kind,scope:command.scope,area:'pessoal',data:ch.data!,version:1,deleted:false,updatedAt:'2030-04-05T12:01:00Z'}))});await tick();
 assert.equal(state.tasks.length,1);assert.equal(state.tasks[0].id,'local-task');assert.equal(bridge.paused,false);dom.window.close();
});

test('paused clock context is protected too and offline events do not repaint it',async()=>{
 const {dom,state,projects,initial}=setup({activeFocus:{id:'paused-focus',subject:'s',running:false,segmentStartedAt:null,accumulatedMs:65000}});let reads=0,renders=0;
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:async()=>{reads++;return withBackgroundTask(initial);}});
 bridge.attach({render:()=>{renders++;},notify:()=>{},context:{}});await tick();const focus=state.activeFocus;
 assert.equal(await bridge.refresh(),'deferred');assert.equal(reads,0);
 Object.defineProperty(navigator,'onLine',{value:false,configurable:true});window.dispatchEvent(new dom.window.Event('offline'));
 assert.equal(renders,0);assert.equal(state.activeFocus,focus);assert.equal(focus.accumulatedMs,65000);dom.window.close();
});

test('scheduler capability changes at the same data revision update only the status text',async()=>{
 const {dom,state,projects,initial}=setup();let renders=0,statusUpdates=0;
 const scheduler={mode:'deterministic-study' as const,configured:true,enabled:true,healthy:true,lastRunAt:'2030-04-05T12:00:00Z',lastSuccessAt:'2030-04-05T12:00:00Z',lastStatus:'success',lastErrorCode:null};
 const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:async()=>({...initial,capabilities:{...initial.capabilities,scheduler}})});
 bridge.attach({render:()=>{renders++;},refreshStatus:()=>{statusUpdates++;document.getElementById('save-status')!.dataset.scheduler=state.capabilities.scheduler.lastStatus;},notify:()=>{},context:{}});await tick();
 assert.equal(await bridge.refresh(),'unchanged');assert.equal(state.capabilities.scheduler.healthy,true);assert.equal(statusUpdates,1);assert.equal(renders,0);
 assert.equal(document.getElementById('save-status')!.dataset.scheduler,'success');dom.window.close();
});

test('focus, visible return and the 120-second timer refresh only while visible and respect the throttle',async()=>{
 const {dom,state,projects,initial}=setup();let reads=0,now=100000;const actualNow=Date.now,intervals:Array<{fn:()=>void,delay:number}>=[];
 dom.window.setInterval=((fn:()=>void,delay:number)=>{intervals.push({fn,delay});return 1;}) as any;Date.now=()=>now;
 try{
  const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('Unexpected write');},bootstrap:async()=>{reads++;return initial;}});
  bridge.attach({render:()=>{},notify:()=>{},context:{}});await tick();assert.equal(intervals.length,2);assert.equal(intervals[0].delay,120000);assert.equal(intervals[1].delay,30000);
  now+=120000;Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});intervals[0].fn();await tick();assert.equal(reads,0);
  Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});window.dispatchEvent(new dom.window.Event('focus'));await tick();assert.equal(reads,1);
  window.dispatchEvent(new dom.window.Event('focus'));await tick();assert.equal(reads,1);
  now+=30001;document.dispatchEvent(new dom.window.Event('visibilitychange'));await tick();assert.equal(reads,2);
  now+=120000;intervals[0].fn();await tick();assert.equal(reads,3);
 }finally{Date.now=actualNow;dom.window.close();}
});

test('visible diagnostic timer renews TTL with a conversation draft and paused measurement, without hydration or writes',async()=>{
 const {dom,state,projects,initial}=setup(),intervals:Array<{fn:()=>void;delay:number}>=[];let now=Date.now(),reads=0,writes=0,renders=0,statusUpdates=0,fail=false;const actualNow=Date.now;
 const availability=(available:boolean,until:number)=>({available,reason:available?'ready':'unverified',checkedAt:new Date(now).toISOString(),validUntil:new Date(until).toISOString(),lastConfirmedAt:new Date(now-60000).toISOString(),scopes:{pessoal:{available,reason:available?'ready':'unverified'},profissional:{available:false,reason:'policy_disabled'}}}) as any;
 initial.capabilities.automationAvailability=availability(true,now-1);dom.window.setInterval=((fn:()=>void,delay:number)=>{intervals.push({fn,delay});return intervals.length;}) as any;Date.now=()=>now;
 try{
  const bridge=createCoordinator(initial,state,projects,{execute:async()=>{writes++;throw Error('Unexpected write');},bootstrap:async()=>{reads++;if(fail)throw new ApiFailure('NETWORK','Falha sintética',0);return {...withBackgroundTask(initial),capabilities:{private:true,openai:true,automationAvailability:availability(true,now+180000)}};}});
  document.getElementById('main')!.innerHTML='<section id="automation-availability">Disponibilidade não confirmada</section><form id="atena-conversation"><textarea>Rascunho sem enviar</textarea></form>';
  bridge.attach({render:()=>renders++,refreshStatus:()=>{statusUpdates++;document.getElementById('automation-availability')!.hidden=state.capabilities.automationAvailability.available&&Date.parse(state.capabilities.automationAvailability.validUntil)>Date.now();},notify(){},context:{}});await tick();const input=document.querySelector('textarea')!;input.focus();input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));state.activeFocus={id:'paused-synthetic',running:false,accumulatedMs:91000};const before=snapshot(state,projects),timer=intervals.find(i=>i.delay===30000)!;
  assert.equal(await bridge.refresh(),'deferred');timer.fn();await tick();assert.equal(reads,1);assert.equal(statusUpdates,1);assert.equal(document.getElementById('automation-availability')!.hidden,true);assert.equal(input.value,'Rascunho sem enviar');assert.equal(document.activeElement,input);assert.deepEqual(snapshot(state,projects),before);assert.equal(bridge.readConfirmed().revision,1);assert.equal(bridge.readConfirmed().entities.some(e=>e.id==='background-task'),false);assert.equal(renders,0);assert.equal(writes,0);
  timer.fn();await tick();assert.equal(reads,1);now+=90000;timer.fn();await tick();assert.equal(reads,1);now+=30000;timer.fn();await tick();assert.equal(reads,2);assert.equal(statusUpdates,2);
  now+=190000;Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});timer.fn();await tick();assert.equal(reads,2);Object.defineProperty(document,'visibilityState',{value:'visible',configurable:true});window.dispatchEvent(new dom.window.Event('focus'));await tick();assert.equal(reads,3);assert.equal(renders,0);
  now+=120000;Object.defineProperty(navigator,'onLine',{value:false,configurable:true});timer.fn();await tick();assert.equal(reads,3);Object.defineProperty(navigator,'onLine',{value:true,configurable:true});fail=true;timer.fn();await tick();assert.equal(reads,4);timer.fn();await tick();assert.equal(reads,4);assert.equal(input.value,'Rascunho sem enviar');assert.equal(writes,0);assert.equal(renders,0);
 }finally{Date.now=actualNow;dom.window.close();}
});


test('pending analysis refreshes before TTL renewal and stops polling when proposed, preserving an open draft',async()=>{
 const {dom,state,projects,initial}=setup(),intervals:Array<{fn:()=>void;delay:number}>=[];let now=Date.now(),reads=0,renders=0,statusUpdates=0;const actualNow=Date.now;
 const availability=()=>({available:true,reason:'ready',checkedAt:new Date(now).toISOString(),validUntil:new Date(now+180000).toISOString(),lastConfirmedAt:new Date(now-60000).toISOString(),scopes:{pessoal:{available:true,reason:'ready'},profissional:{available:false,reason:'policy_disabled'}}}) as any;
 initial.capabilities.automationAvailability=availability();initial.intelligence={configured:true,enabled:true,state:'ready',month:'2030-04',spentMicrousd:0,reservedMicrousd:0,uncertainMicrousd:0,hardLimitMicrousd:15000000,admissionLimitMicrousd:13500000,jobs:[{id:'synthetic-job',scope:'pessoal',status:'pending',createdAt:new Date(now).toISOString(),summary:'',actions:[],canApply:false,canUndo:false}]};
 dom.window.setInterval=((fn:()=>void,delay:number)=>{intervals.push({fn,delay});return intervals.length;}) as any;Date.now=()=>now;
 try{
  const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('No writes expected');},bootstrap:async()=>{reads++;return {...initial,capabilities:{...initial.capabilities,automationAvailability:availability()},intelligence:{...initial.intelligence!,jobs:initial.intelligence!.jobs.map(j=>({...j,status:reads===1?'processing':'proposed'}))}};}});
  document.getElementById('main')!.innerHTML='<form id="intelligence-policy"><textarea>Escolha ainda não salva</textarea></form>';
  bridge.attach({render:()=>renders++,refreshStatus:()=>statusUpdates++,notify(){},context:{}});await tick();const draft=document.querySelector('textarea')!;draft.focus();draft.dispatchEvent(new dom.window.Event('input',{bubbles:true}));const before=snapshot(state,projects),timer=intervals.find(i=>i.delay===30000)!;
  assert.equal(await bridge.refresh(),'deferred');timer.fn();await tick();assert.equal(reads,1);assert.equal(state.intelligenceStatus.jobs[0].status,'processing');
  timer.fn();await tick();assert.equal(reads,1);now+=30000;timer.fn();await tick();assert.equal(reads,2);assert.equal(state.intelligenceStatus.jobs[0].status,'proposed');
  now+=30000;timer.fn();await tick();assert.equal(reads,2);assert.equal(statusUpdates,2);assert.equal(renders,0);assert.equal(document.querySelector('textarea'),draft);assert.equal(draft.value,'Escolha ainda não salva');assert.equal(document.activeElement,draft);assert.deepEqual(snapshot(state,projects),before);assert.equal(bridge.readConfirmed().revision,1);
 }finally{Date.now=actualNow;dom.window.close();}
});

test('native event microtask checkpoints cannot discard submission before the domain handler or bind a failed form to a later save',async t=>{
 const {dom,state,projects,initial}=setup(),events:any[]=[];t.after(()=>dom.window.close());let revision=initial.revision;dom.window.addEventListener('gn:committed',(event:any)=>events.push(event.detail));const bridge=createCoordinator(initial,state,projects,{execute:async command=>({operationId:command.operationId,revision:++revision,replayed:false,entities:command.changes.map(change=>({kind:change.kind,id:change.id,scope:command.scope,area:String(change.data?.area||'pessoal'),data:change.data||{},version:(change.expectedVersion||0)+1,deleted:change.op==='delete',updatedAt:new Date().toISOString()}))}),bootstrap:async()=>initial});bridge.attach({render:()=>{},notify:()=>{},context:{}});await tick();
 // Capture callback, then a native-browser microtask checkpoint before bubbling.
 bridge.trackSubmission('valid-form');await Promise.resolve();bridge.check();await tick();assert.equal(events.length,0);
 // The later domain listener creates the row and requests its actual CAS flush.
 projects.push({id:'project-native',name:'Nome normalizado',goal:'Resultado',criteria:'Critério',area:'estudos',lifecycle:'planejado',sourceIds:[],dependencies:[]});bridge.check();await tick();bridge.finishSubmission('valid-form');assert.equal(events.length,1);assert.equal(events[0].interactions[0].id,'valid-form');assert.ok(events[0].interactions[0].changed.some((row:any)=>row.kind==='project'&&row.id==='project-native'));assert.equal(JSON.stringify(events[0]).includes('Nome normalizado'),false);
 // A rejected/no-op submit closes at the last DOM listener; a later save is unrelated.
 bridge.trackSubmission('invalid-form');await Promise.resolve();bridge.check();await tick();bridge.finishSubmission('invalid-form');state.tasks.push({id:'later-task',title:'Outra ação',area:'pessoal',status:'inbox'});bridge.check();await tick();assert.equal(events.length,2,JSON.stringify(events));assert.deepEqual(events[1].interactions,[]);dom.window.close();
});

test('rejected server action clears saving status without claiming success; a network failure retains offline status',async t=>{
 const {dom,state,projects,initial}=setup(),messages:string[]=[];t.after(()=>dom.window.close());const bridge=createCoordinator(initial,state,projects,{execute:async()=>{throw Error('No write');},bootstrap:async()=>initial});bridge.attach({render:()=>{},notify:message=>messages.push(message),context:{}});await tick();
 const rejected=await bridge.runServerAction(async()=>{assert.equal(document.getElementById('save-status')!.textContent,'Salvando…');throw new ApiFailure('STALE_CONTEXT','O contexto mudou; revise a proposta.',409);},'Não deve ser exibido');assert.deepEqual(rejected,{confirmed:false});assert.equal(document.getElementById('save-status')!.textContent,'Alteração não aplicada');assert.equal(bridge.paused,false);assert.deepEqual(messages,['O contexto mudou; revise a proposta.']);
 const offline=await bridge.runServerAction(async()=>{throw new ApiFailure('NETWORK','Resposta não confirmada.',0);},'Não deve ser exibido');assert.deepEqual(offline,{confirmed:false});assert.equal(document.getElementById('save-status')!.textContent,'Sem conexão · consulta');assert.equal(bridge.paused,true);
});
