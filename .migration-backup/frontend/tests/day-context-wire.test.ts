import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {createEmptyState,snapshot,hydrate} from '../src/data/adapter';
import {prepareCommand} from '../../backend/supabase/functions/_shared/validation.mjs';
import {buildContext} from '../../backend/supabase/functions/_shared/intelligence/context-actions.mjs';
import {defaultIntelligencePolicy} from '../../backend/supabase/functions/_shared/intelligence/policy.mjs';
import * as Context from '../src/domain/context.mjs';
import {createCoordinator} from '../src/coordinator';
import {ApiFailure} from '../src/api';
const today='2030-04-05',ownerId='synthetic-owner';
function boot(){
 const base=fileURLToPath(new URL('../src/runtime/',import.meta.url)),source=(path:string)=>readFileSync(base+path,'utf8');
 const dom=new JSDOM('<body>'+source('shell.html')+'</body>',{url:'https://private.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window as any;w.scrollTo=()=>{};w.setInterval=()=>0;w.setTimeout=()=>0;w.GNProduction={timezone:'Europe/Paris'};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const scripts=['domain.js','finance-domain.js','planning-domain.js','tasks/domain.js','modules.js','learning.js','living.js','finance-v2.js','experience.js','planning.js','alerts.js','capture.js','daily.js','tasks/editor.js','tasks/automation.js','tasks/system.js','projects/system.js','finance/system.js','study/system.js','health/system.js','routine/system.js','knowledge/system.js','workspaces.js'];
 for(const path of scripts){w.eval(source(path));if(path==='planning-domain.js'){w.Context=Context;w.eval(source('context.js').replace(/^import[^\n]+\n/,''));}if(path==='study/system.js')w.eval(source('study/programs.js'));}
 w.eval(source('app.js').replace('export function mountRuntime','window.mountRuntime=function'));
 const state=createEmptyState(today),projects:any[]=[],policy=defaultIntelligencePolicy();policy.enabled=true;policy.scopes.pessoal.mode='create';state.intelligence=policy;
 const bridge={paused:false,check(){},attach(){},notice(fn:()=>void){fn();},updatePassword(){}};
 const ctx=w.mountRuntime({state,projects,today,bridge,signOut:async()=>{}});
 const form=()=>{ctx.navigate('dashboard');return w.document.querySelector('#day-context-form') as HTMLFormElement;};
 return {dom,w,state,projects,ctx,form};
}
test('real day form persists date, mode and numeric cap through adapter, validation, hydration and AI context',()=>{
 const r=boot();const initial=snapshot(r.state,r.projects).find(e=>e.kind==='day_context');assert.equal(initial?.data.date,undefined);
 const form=r.form();(form.elements.namedItem('text') as HTMLTextAreaElement).value='Preciso organizar uma referência sintética.';(form.elements.namedItem('mode') as HTMLSelectElement).value='preview';(form.elements.namedItem('maxActions') as HTMLInputElement).value='2';
 form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));
 const rows=snapshot(r.state,r.projects),day=rows.find(e=>e.kind==='day_context')!;assert.equal(day.data.date,today);assert.equal(day.data.mode,'preview');assert.equal(day.data.maxActions,2);assert.equal(day.data.day,undefined);
 const saved=prepareCommand([],{operationId:'synthetic-day-save',baseRevision:0,scope:'pessoal',changes:rows.filter(e=>e.scope==='pessoal').map(e=>({kind:e.kind,id:e.id,op:'put',expectedVersion:null,data:e.data})),finance:[]},{today}).projected;
 const entities=saved.map(e=>({...e,version:1,deleted:false})),restored=hydrate({schemaVersion:1,revision:1,serverTime:today+'T12:00:00Z',entities} as any,today);
 assert.equal(restored.state.dayInputs.pessoal.date,today);assert.equal(restored.state.dayInputs.pessoal.mode,'preview');
 const context=buildContext({ownerId,revision:1,entities},{ownerId,scope:'pessoal',today,trigger:{type:'daily',date:today,refs:[]}});assert.deepEqual(context.input.policy,{mode:'preview',maxActions:2,maxInsights:5});assert.equal(context.input.records.find(r=>r.kind==='day_context')?.dates.date,today);r.dom.window.close();
});
test('typing a day draft does not alter the persistent day context before submit',()=>{
 for(const alreadySaved of [false,true]){
  const r=boot();if(alreadySaved)r.state.dayInputs.pessoal={date:today,text:'Contexto sintético já salvo.',mode:'preview',maxActions:3};const form=r.form(),before=snapshot(r.state,r.projects).find(e=>e.kind==='day_context')!;
  const input=form.elements.namedItem('text') as HTMLTextAreaElement;input.value='Rascunho sintético ainda não enviado.';input.dispatchEvent(new r.w.Event('input',{bubbles:true}));
  const after=snapshot(r.state,r.projects).find(e=>e.kind==='day_context')!;assert.deepEqual(after,before);r.ctx.render();assert.equal((r.w.document.querySelector('#day-context-form textarea') as HTMLTextAreaElement).value,input.value);r.dom.window.close();
 }
});

test('draft controls remain local across render, offline recovery and scope switches; invalid submit preserves them',()=>{
 const r=boot(),before=snapshot(r.state,r.projects);let form=r.form();
 const edit=(name:string,value:string,event='input')=>{const input=form.elements.namedItem(name) as HTMLInputElement;input.value=value;input.dispatchEvent(new r.w.Event(event,{bubbles:true}));};
 edit('text','Texto pessoal ainda local');edit('mode','create','change');edit('maxActions','0');r.state.demoState='offline';r.ctx.render();r.state.demoState='normal';r.ctx.render();form=r.w.document.querySelector('#day-context-form');assert.equal((form.elements.namedItem('text') as HTMLTextAreaElement).value,'Texto pessoal ainda local');assert.equal((form.elements.namedItem('mode') as HTMLSelectElement).value,'create');assert.deepEqual(snapshot(r.state,r.projects),before);
 form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));assert.match(r.w.document.getElementById('context-error').textContent,/1 a 10/);assert.deepEqual(snapshot(r.state,r.projects),before);r.ctx.render();assert.equal(r.w.document.querySelector('[name=maxActions]').value,'0');
 r.state.scope='profissional';form=r.form();assert.equal((form.elements.namedItem('text') as HTMLTextAreaElement).value,'');edit('text','Texto profissional local');r.state.scope='pessoal';form=r.form();assert.equal((form.elements.namedItem('text') as HTMLTextAreaElement).value,'Texto pessoal ainda local');assert.equal(r.state.dayInputs.pessoal,undefined);assert.equal(r.state.dayInputs.profissional,undefined);r.dom.window.close();
});
test('rollover saves explicit context with the new civil date without executing the old local plan',()=>{
 const r=boot();let form=r.form();const input=form.elements.namedItem('text') as HTMLTextAreaElement;input.value='Preciso organizar o roteiro sintético amanhã.';input.dispatchEvent(new r.w.Event('input',{bubbles:true}));r.state.dayChangePending='2030-04-06';r.ctx.render();form=r.w.document.querySelector('#day-context-form');assert.match(form.textContent!,/Salvar contexto para o novo dia/);form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(r.state.dayInputs.pessoal.date,'2030-04-06');assert.equal(r.state.dayInputs.pessoal.text,input.value);assert.equal(r.state.dayPlans.length,0);assert.equal(r.state.tasks.length,0);assert.equal(r.ctx.plugins.planning.hasUnsavedDraft(),true);r.ctx.plugins.planning.confirmDayContexts(snapshot(r.state,r.projects));assert.equal(r.ctx.plugins.planning.hasUnsavedDraft(),false);r.dom.window.close();
});
test('real coordinator sends no draft before submit, preserves rejected text and protects it across rollover rerender',async()=>{
 const r=boot();Object.defineProperty(globalThis,'navigator',{value:r.w.navigator,configurable:true});Object.assign(globalThis,{window:r.w,document:r.w.document});
 const entities=snapshot(r.state,r.projects).map(e=>({...e,version:1,deleted:false,updatedAt:today+'T12:00:00Z'})),initial={schemaVersion:1,revision:1,serverTime:today+'T12:00:00Z',entities,capabilities:{private:true,openai:false}} as any;let calls=0;
 const bridge=createCoordinator(initial,r.state,r.projects,{execute:async()=>{calls++;throw new ApiFailure('INVARIANT_VIOLATION','Recusa sintética',422);},bootstrap:async()=>initial});bridge.attach({render:r.ctx.render,notify(){},context:r.ctx});await new Promise(resolve=>setTimeout(resolve,5));
 let form=r.form(),input=form.elements.namedItem('text') as HTMLTextAreaElement;input.value='Rascunho com recibo ainda pendente';input.dispatchEvent(new r.w.Event('input',{bubbles:true}));bridge.check();await new Promise(resolve=>setTimeout(resolve,5));assert.equal(calls,0);r.ctx.render();bridge.requestDayChange('2030-04-06');assert.equal(bridge.canReloadForDayChange(),false);
 form=r.w.document.querySelector('#day-context-form');form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));bridge.check();await new Promise(resolve=>setTimeout(resolve,5));assert.equal(calls,1);assert.equal(r.state.dayInputs.pessoal,undefined);r.ctx.render();assert.equal(r.w.document.querySelector('#day-context-form textarea').value,input.value);assert.equal(bridge.canReloadForDayChange(),false);
 r.ctx.actions['day-context-discard']();bridge.check();await new Promise(resolve=>setTimeout(resolve,5));assert.equal(bridge.canReloadForDayChange(),true);assert.equal(calls,1);r.dom.window.close();
});
