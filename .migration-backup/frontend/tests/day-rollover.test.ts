import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {civilDay,installDayChangeGuard} from '../src/day-rollover';
import {createCoordinator} from '../src/coordinator';
import {createEmptyState,snapshot} from '../src/data/adapter';
import {ApiFailure} from '../src/api';
import type {Bootstrap,Command,Receipt} from '../src/data/types';
const tick=()=>new Promise(r=>setTimeout(r,5));
function setup({focus=false,execute,load}:{focus?:boolean;execute?:(c:Command)=>Promise<Receipt>;load?:(initial:Bootstrap)=>Promise<Bootstrap>}={}){
 const dom=new JSDOM('<div id="root"><div id="save-status"></div><main id="main"></main></div>',{url:'https://private.test',pretendToBeVisual:true}),w=dom.window;
 Object.defineProperty(globalThis,'navigator',{value:w.navigator,configurable:true});Object.assign(globalThis,{window:w,document:w.document});
 const state=createEmptyState('2030-04-05'),projects:any[]=[],sent:Command[]=[],messages:string[]=[],context:any={actions:{},renderHooks:[],showDialog(){},closeDialog(){}};
 if(focus)state.activeFocus={id:'focus-synthetic',subject:'subject-synthetic',originDate:'2030-04-05',startedAt:Date.parse('2030-04-05T21:50:00Z'),segmentStartedAt:performance.now(),accumulatedMs:12000,running:true,pauseCount:0};
 const initial:Bootstrap={schemaVersion:1,revision:1,serverTime:'2030-04-05T21:59:00Z',capabilities:{private:true,openai:false},entities:snapshot(state,projects).map(e=>({...e,version:1,deleted:false,updatedAt:'2030-04-05T21:59:00Z'}))};
 let bootstraps=0,reloads=0,clock=new Date('2030-04-05T21:59:00Z'),intervalCallback=()=>{};
 const bridge=createCoordinator(initial,state,projects,{execute:async command=>{sent.push(command);if(execute)return execute(command);return {operationId:command.operationId,revision:2,replayed:false,entities:command.changes.map(c=>({kind:c.kind,id:c.id,scope:command.scope,area:c.data?.area||'pessoal',data:c.data||{},version:2,deleted:c.op==='delete',updatedAt:'2030-04-05T22:01:00Z'}))};},bootstrap:async()=>{bootstraps++;return load?load(initial):initial;}});
 bridge.attach({render(){},notify:m=>messages.push(m),context});
 const guard=installDayChangeGuard({today:'2030-04-05',timezone:'Europe/Paris',bridge,now:()=>clock,reload:()=>reloads++,interval:((fn:()=>void)=>{intervalCallback=fn;return 991;}) as typeof window.setInterval});
 return {dom,w,state,initial,projects,bridge,guard,context,sent,messages,get reloads(){return reloads;},get bootstraps(){return bootstraps;},midnight(){clock=new Date('2030-04-05T22:00:01Z');},interval(){intervalCallback();},clickUpdate(){w.document.querySelector<HTMLButtonElement>('[data-action=day-change-update]')!.click();},close(){guard.dispose();dom.window.close();}};
}
test('civil date follows configured zone and does not depend on host locale',()=>{assert.equal(civilDay(new Date('2030-04-05T22:01:00Z'),'Europe/Paris'),'2030-04-06');assert.equal(civilDay(new Date('2030-04-05T22:01:00Z'),'America/Sao_Paulo'),'2030-04-05');});
test('always-visible midnight suppresses old-day work and preserves a blurred dirty form until explicit safe update',async()=>{
 const r=setup();await tick();document.getElementById('main')!.innerHTML='<form><textarea name="note"></textarea></form>';const input=document.querySelector('textarea')!;input.value='Rascunho sintético preservado';input.dispatchEvent(new r.w.Event('input',{bubbles:true}));input.blur();
 r.midnight();let generated=0;r.guard.run(()=>generated++);r.interval();assert.equal(generated,0);assert.equal(r.bridge.paused,true);assert.equal(r.state.dayChangePending,'2030-04-06');assert.equal(input.value,'Rascunho sintético preservado');assert.equal(r.reloads,0);r.clickUpdate();assert.equal(r.reloads,0);assert.equal(await r.bridge.refresh(),'deferred');assert.equal(r.bootstraps,0);
 input.form!.remove();r.clickUpdate();assert.equal(r.reloads,1);r.close();
});
test('returning to visible preserves an open dialog and a running measurement',async()=>{
 const r=setup({focus:true});await tick();const prior=structuredClone(r.state.activeFocus);document.getElementById('main')!.innerHTML='<dialog open><form><input name="topic" value="Tópico sintético"></form></dialog>';r.midnight();document.dispatchEvent(new r.w.Event('visibilitychange'));assert.equal(document.querySelector('dialog')!.open,true);assert.deepEqual(r.state.activeFocus,prior);assert.equal(r.sent.length,0);r.clickUpdate();assert.equal(r.reloads,0);r.close();
});
test('manual finish can still save after midnight and releases update only after its receipt',async()=>{
 let release!:(value:Receipt)=>void;const r=setup({focus:true,execute:()=>new Promise(resolve=>release=resolve)});await tick();document.getElementById('main')!.innerHTML='<dialog open><form id="learning-finish-form"><input name="topic"></form></dialog>';const topic=document.querySelector('input')!;topic.value='Sessão atravessou meia-noite';topic.dispatchEvent(new r.w.Event('input',{bubbles:true}));r.midnight();r.guard.check();const focus=r.state.activeFocus;r.state.activeFocus=null;r.state.studyLogs.push({id:'log-synthetic',subject:'subject-synthetic',source:'timer',date:focus.originDate,startedAt:focus.startedAt,finishedAt:Date.parse('2030-04-05T22:00:01Z'),durationSeconds:601,minutes:601/60,topic:topic.value});document.querySelector('dialog')!.open=false;r.bridge.check();await tick();assert.equal(r.sent.length,1);r.clickUpdate();assert.equal(r.reloads,0);
 const command=r.sent[0];release({operationId:command.operationId,revision:2,replayed:false,entities:command.changes.map(c=>({kind:c.kind,id:c.id,scope:command.scope,area:'estudos',data:c.data||{},version:2,deleted:c.op==='delete',updatedAt:'2030-04-05T22:00:02Z'}))});await tick();assert.equal(r.state.studyLogs.length,1);assert.equal(r.state.studyLogs[0].durationSeconds,601);r.clickUpdate();assert.equal(r.reloads,1);r.close();
});
test('a refresh started before midnight cannot replace state after the guard detects the new day',async()=>{
 let release!:(value:Bootstrap)=>void;const r=setup({load:()=>new Promise(resolve=>release=resolve)});await tick();const read=r.bridge.refresh();r.midnight();r.guard.check();release({...r.initial,revision:2,entities:[...r.initial.entities,{kind:'task',id:'other-task',scope:'pessoal',area:'pessoal',version:1,deleted:false,updatedAt:'2030-04-05T22:00:00Z',data:{id:'other-task',title:'Outra tarefa'}}]});assert.equal(await read,'deferred');assert.equal(r.state.tasks.length,0);assert.equal(r.reloads,0);r.close();
});
test('offline rollover reconnects with an authenticated probe, without adopting new-day data or replacing a draft',async()=>{
 for(const withDraft of [false,true]){
  const r=setup({load:async initial=>({...initial,revision:2,entities:[...initial.entities,{kind:'task',id:'server-new-day',scope:'pessoal',area:'pessoal',version:1,deleted:false,updatedAt:'2030-04-05T22:00:00Z',data:{id:'server-new-day',title:'Do novo dia'}}]})});await tick();
  let online=true;Object.defineProperty(r.w.navigator,'onLine',{get:()=>online,configurable:true});
  if(withDraft){document.getElementById('main')!.innerHTML='<form><textarea name="note"></textarea></form>';const input=document.querySelector('textarea')!;input.value='Rascunho permanece';input.dispatchEvent(new r.w.Event('input',{bubbles:true}));input.blur();}
  online=false;r.w.dispatchEvent(new r.w.Event('offline'));r.midnight();r.guard.check();r.clickUpdate();assert.equal(r.reloads,0);
  online=true;r.w.dispatchEvent(new r.w.Event('online'));await tick();assert.equal(r.bootstraps,1);assert.equal(r.state.demoState,'normal');assert.equal(r.state.tasks.length,0);assert.equal(r.bridge.paused,true);assert.equal(r.reloads,0);
  if(withDraft){assert.equal(document.querySelector('textarea')!.value,'Rascunho permanece');assert.equal(r.bridge.canReloadForDayChange(),false);document.querySelector('form')!.remove();}
  r.clickUpdate();assert.equal(r.reloads,1);r.close();
 }
});
test('rejected measurement recovery without a retry command survives midnight and refuses reload',async()=>{
 const r=setup({execute:async()=>{throw new ApiFailure('INVARIANT_VIOLATION','Revisar referência sintética.',422);}});await tick();r.state.studyLogs.push({id:'recovery-log',subject:'subject-synthetic',source:'timer',date:'2030-04-05',durationSeconds:62,minutes:62/60,topic:'Não perder esta medição'});r.bridge.check();await tick();assert.ok(document.getElementById('measurement-recovery'));assert.equal(r.state.activeFocus,null);r.midnight();r.guard.check();r.clickUpdate();assert.equal(r.reloads,0);assert.equal(await r.bridge.refresh(),'deferred');assert.ok(document.getElementById('measurement-recovery'));r.close();
});
test('reinstalling the day guard stops the old detector instead of accumulating it',async()=>{
 const r=setup();await tick();let secondReloads=0;const next=installDayChangeGuard({today:'2030-04-05',timezone:'Europe/Paris',bridge:r.bridge,now:()=>new Date('2030-04-05T22:00:01Z'),reload:()=>secondReloads++,interval:(()=>992) as typeof window.setInterval});r.clickUpdate();assert.equal(secondReloads,1);assert.equal(r.reloads,0);next.dispose();r.close();
});

function downloadCapture(r:ReturnType<typeof setup>){
 let blob:Blob|undefined;const downloads:Array<{name:string;href:string;prevented:boolean}>=[];
 Object.assign(r.w.URL,{createObjectURL:(value:Blob)=>{blob=value;return 'blob:synthetic-recovery';},revokeObjectURL:()=>{}});
 r.w.HTMLAnchorElement.prototype.click=function(){const event=new r.w.MouseEvent('click',{bubbles:true,cancelable:true});let blocked=true;this.addEventListener('click',e=>{blocked=e.defaultPrevented;e.preventDefault();},{once:true});this.dispatchEvent(event);downloads.push({name:this.download,href:this.href,prevented:blocked});};
 return {downloads,async contents(){return JSON.parse(await new Promise<string>((resolve,reject)=>{const reader=new r.w.FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsText(blob!);}));}};
}
async function createRecovery(r:ReturnType<typeof setup>){r.state.studyLogs.push({id:'recovery-log',subject:'subject-synthetic',taskId:'task-synthetic',source:'timer',date:'2030-04-05',durationSeconds:62,minutes:62/60,topic:'Tópico preservado',note:'Nota sintética'});r.bridge.check();await tick();r.midnight();r.guard.check();}
test('recovery download preserves measured identity/context/duration and only explicit dismissal releases update',async()=>{
 const r=setup({execute:async()=>{throw new ApiFailure('INVARIANT_VIOLATION','Revisar referência sintética.',422);}});await tick();await createRecovery(r);const capture=downloadCapture(r),writes=r.sent.length;
 r.context.actions['measurement-recovery-dismiss']();assert.equal(r.bridge.canReloadForDayChange(),false);
 r.context.actions['measurement-recovery-export']();assert.equal(capture.downloads.length,1);assert.equal(capture.downloads[0].prevented,false);assert.match(capture.downloads[0].name,/\.json$/);const payload=await capture.contents();assert.equal(payload.exportCreatesSession,false);assert.equal(payload.writeConfirmation,'requires_review');assert.equal(payload.originalLocalDate,'2030-04-05');assert.equal(payload.measurement.durationSeconds,62);assert.equal(payload.measurement.logs[0].id,'recovery-log');assert.equal(payload.measurement.logs[0].taskId,'task-synthetic');assert.equal(payload.measurement.logs[0].note,'Nota sintética');assert.equal(r.sent.length,writes);assert.equal(r.bridge.canReloadForDayChange(),false);
 r.context.actions['measurement-recovery-dismiss']();assert.equal(document.getElementById('measurement-recovery'),null);assert.equal(r.state.studyLogs.length,0);assert.equal(r.sent.length,writes);assert.match(r.messages.at(-1)!,/Nenhuma sessão foi lançada/);r.clickUpdate();assert.equal(r.reloads,1);r.close();
});
test('failed download keeps recovery protected and cannot authorize dismissal',async()=>{
 const r=setup({execute:async()=>{throw new ApiFailure('INVARIANT_VIOLATION','Revisar medição.',422);}});await tick();await createRecovery(r);Object.assign(r.w.URL,{createObjectURL:()=>{throw Error('Synthetic failure');}});r.context.actions['measurement-recovery-export']();r.context.actions['measurement-recovery-dismiss']();assert.ok(document.getElementById('measurement-recovery'));assert.equal(r.bridge.canReloadForDayChange(),false);assert.match(r.messages.at(-1)!,/continua preservada/);r.close();
});
test('export does not release uncertain command before its original receipt is checked',async()=>{
 const r=setup({execute:async()=>{throw new ApiFailure('NETWORK','Resposta sintética perdida.',0);}});await tick();await createRecovery(r);const capture=downloadCapture(r);r.context.actions['measurement-recovery-export']();const payload=await capture.contents();assert.equal(capture.downloads[0].prevented,false);assert.equal(payload.writeConfirmation,'uncertain');assert.equal(payload.operation.id,r.sent[0].operationId);r.context.actions['measurement-recovery-dismiss']();assert.ok(document.getElementById('measurement-recovery'));r.clickUpdate();assert.equal(r.reloads,0);assert.equal(r.sent.length,2);r.close();
});
