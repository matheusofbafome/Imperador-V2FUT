import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createCoordinator} from '../src/coordinator';
import {createEmptyState,snapshot} from '../src/data/adapter';
import {mountIntelligence,defaultPolicy} from '../src/features/configuracoes/inteligencia';
import {ApiFailure} from '../src/api';
import type {Bootstrap,Command,Receipt} from '../src/data/types';
const tick=()=>new Promise(r=>setTimeout(r,8));
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
function boot(overrides:{execute?:(c:Command)=>Promise<Receipt>;fresh?:(initial:Bootstrap)=>Promise<Bootstrap>;review?:()=>Promise<unknown>;apply?:(id:string,ids:string[])=>Promise<unknown>}={}){
 const dom=new JSDOM('<div id="save-status"></div><main id="main"></main><dialog id="dialog"></dialog>',{url:'https://private.test',pretendToBeVisual:true}),w=dom.window;
 Object.assign(globalThis,{window:w,document:w.document,FormData:w.FormData});Object.defineProperty(globalThis,'navigator',{value:w.navigator,configurable:true});
 const state=createEmptyState('2030-04-05'),projects:any[]=[],messages:string[]=[],commands:Command[]=[];state.intelligence=defaultPolicy();state.intelligence.enabled=true;state.intelligence.scopes.profissional.maxActionsPerDay=7;
 const initial:Bootstrap={schemaVersion:1,revision:1,serverTime:'2030-04-05T12:00:00Z',capabilities:{private:true,openai:false},entities:snapshot(state,projects).map(e=>({...e,version:1,deleted:false,updatedAt:'2030-04-05T12:00:00Z'})),intelligence:{configured:true,enabled:true,state:'ready',month:'2030-04',spentMicrousd:0,reservedMicrousd:0,admissionLimitMicrousd:13500000,hardLimitMicrousd:15000000,jobs:[]}};
 const bridge=createCoordinator(initial,state,projects,{execute:async c=>{commands.push(c);if(overrides.execute)return overrides.execute(c);return {operationId:c.operationId,revision:2,replayed:false,entities:c.changes.map(ch=>({...ch,scope:c.scope,area:ch.data!.area,data:ch.data!,version:2,deleted:ch.op==='delete',updatedAt:initial.serverTime}))};},bootstrap:()=>overrides.fresh?.(initial)||Promise.resolve(initial)});
 const ctx:any={state,projects,escape:esc,actions:{},plugins:{},mutationActions:new Set(),renderHooks:[],button:(label:string,action:string,_primary=false,extra='')=>`<button type="button" data-action="${action}" ${extra}>${label}</button>`,showDialog:(_title:string,body:string)=>{const d=document.querySelector('dialog')!;d.innerHTML=body;d.setAttribute('open','');},closeDialog:()=>{document.querySelector('dialog')!.removeAttribute('open');},notify:(message:string)=>bridge.notice(()=>messages.push(message)),render:()=>{if(ctx.plugins.intelligence)document.getElementById('main')!.innerHTML=ctx.plugins.intelligence.panel();ctx.renderHooks.forEach((fn:()=>void)=>fn());bridge.check();}};
 document.addEventListener('submit',()=>queueMicrotask(bridge.check));
 document.addEventListener('click',event=>{const el=(event.target as Element).closest<HTMLElement>('[data-action]');if(el){ctx.actions[el.dataset.action!]?.(el);bridge.check();}});
 bridge.attach({render:ctx.render,refreshStatus:()=>ctx.plugins.intelligence.refreshStatus(),notify:m=>messages.push(m),context:ctx});
 mountIntelligence(ctx,bridge,{review:overrides.review||(async()=>({status:'pending'})),apply:overrides.apply||(async()=>({})),undo:async()=>({}),dismiss:async()=>({})});ctx.render();
 return {dom,w,state,ctx,bridge,initial,messages,commands};
}
test('policy submit through the real coordinator waits for receipt and preserves the other scoped policy',async()=>{
 let resolve!:(value:Receipt)=>void;const r=boot({execute:()=>new Promise<Receipt>(done=>resolve=done)});await tick();
 const form=document.querySelector('form')!,input=form.querySelector<HTMLInputElement>('[name=maxActionsPerDay]')!;input.value='5';input.dispatchEvent(new r.w.Event('input',{bubbles:true}));form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));await tick();
 assert.equal(r.commands.length,1);assert.equal(r.bridge.paused,true);assert.deepEqual(r.messages,[]);const command=r.commands[0],policy=command.changes.find(c=>c.kind==='runtime_preferences')!.data!.intelligence;assert.equal(policy.scopes.pessoal.maxActionsPerDay,5);assert.equal(policy.scopes.profissional.maxActionsPerDay,7);
 resolve({operationId:command.operationId,revision:2,replayed:false,entities:command.changes.map(c=>({id:c.id,kind:c.kind,scope:command.scope,area:c.data!.area,data:c.data!,version:2,deleted:false,updatedAt:r.initial.serverTime}))});await tick();assert.equal(r.messages.length,1);assert.match(r.messages[0],/Preferências da IA salvas/);assert.equal(r.bridge.paused,false);r.dom.window.close();
});
test('a refused policy commit restores confirmed policy and emits no saved confirmation',async()=>{
 const r=boot({execute:async()=>{throw new ApiFailure('INVALID_ENTITY','Preferência recusada.',422);}});await tick();const form=document.querySelector('form')!;form.querySelector<HTMLInputElement>('[name=maxActionsPerDay]')!.value='6';form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));await tick();assert.equal(r.state.intelligence.scopes.pessoal.maxActionsPerDay,3);assert.deepEqual(r.messages,['Preferência recusada.']);r.dom.window.close();
});

test('complete reading is committed through the coordinator without enabling professional automation',async()=>{
 const r=boot();await tick();const form=document.querySelector('form')!,toggle=form.querySelector<HTMLInputElement>('[name=contextAccess]')!;toggle.click();form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));await tick();
 assert.equal(r.commands.length,1);const policy=r.commands[0].changes.find(c=>c.kind==='runtime_preferences')!.data!.intelligence;
 assert.equal(policy.contextAccess,'all_app');assert.equal(policy.scopes.profissional.enabled,false);assert.equal(policy.scopes.profissional.mode,'preview');assert.equal(policy.scopes.profissional.maxActionsPerDay,7);assert.equal(policy.scopes.pessoal.allowFinanceContext,false);
 assert.equal(r.bridge.readConfirmed().entities.find(e=>e.kind==='runtime_preferences')!.data.intelligence.contextAccess,'all_app');assert.equal(r.messages.length,1);r.dom.window.close();
});
test('applying from the real review dialog closes only that dialog, sends IDs once and waits for confirmed refreshed entities',async()=>{
 let resolveAction!:(value:unknown)=>void,resolveFresh!:(value:Bootstrap)=>void;const calls:any[]=[];
 const r=boot({apply:(id,ids)=>{calls.push([id,ids]);return new Promise(done=>resolveAction=done);},fresh:()=>new Promise(done=>resolveFresh=done)});await tick();r.state.intelligenceStatus.jobs=[{id:'job-a',scope:'pessoal',status:'proposed',summary:'Proposta',actions:[{id:'create-a',type:'create_task',title:'Nova tarefa',reason:'Contexto'}],canApply:true,canUndo:false}];r.ctx.render();r.ctx.actions['ai-job']({dataset:{id:'job-a'}});await tick();
 document.querySelector<HTMLButtonElement>('[data-action=ai-apply]')!.click();await tick();assert.deepEqual(calls,[['job-a',['create-a']]]);assert.equal(document.querySelector('dialog')!.hasAttribute('open'),false);assert.equal(r.bridge.paused,true);assert.deepEqual(r.messages,[]);
 resolveAction({operationId:'backend-op'});await tick();assert.deepEqual(r.messages,[]);const fresh=structuredClone(r.initial);fresh.revision=2;fresh.entities.push({id:'created-task',kind:'task',scope:'pessoal',area:'pessoal',data:{id:'created-task',area:'pessoal',title:'Nova tarefa',status:'a_fazer'},version:1,deleted:false,updatedAt:fresh.serverTime});fresh.intelligence!.jobs=[];resolveFresh(fresh);await tick();assert.equal(r.state.tasks[0].id,'created-task');assert.equal(r.messages.length,1);assert.match(r.messages[0],/Ações aplicadas/);assert.equal(r.commands.length,0);assert.equal(r.bridge.paused,false);r.dom.window.close();
});
test('review reports disabled and replay results honestly after confirmed metadata refresh',async()=>{
 for(const [status,expected] of [['disabled',/não foi enfileirada/],['pending',/na fila/],['proposed',/Já existe/],['applied',/já foi aplicada/],['noop',/sem nova ação/],['unexpected',/Nenhuma nova execução/]] as const){
  const r=boot({review:async()=>({status})});await tick();await r.ctx.actions['ai-review']();await tick();assert.match(r.messages.at(-1)!,expected,status);if(status!=='pending')assert.doesNotMatch(r.messages.at(-1)!,/Revisão na fila/);r.dom.window.close();
 }
});
test('an unsaved policy blocks server actions without discarding the draft',async()=>{
 let reviews=0;const r=boot({review:async()=>{reviews++;return {status:'pending'};}});await tick();const input=document.querySelector<HTMLInputElement>('[name=maxActionsPerDay]')!;input.value='9';input.dispatchEvent(new r.w.Event('input',{bubbles:true}));await r.ctx.actions['ai-review']();assert.equal(reviews,0);assert.equal(input.value,'9');assert.match(r.messages.at(-1)!,/Conclua a edição/);r.dom.window.close();
});
