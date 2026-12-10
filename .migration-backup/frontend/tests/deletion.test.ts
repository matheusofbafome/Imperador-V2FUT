import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {createEmptyState} from '../src/data/adapter';
import * as Context from '../src/domain/context.mjs';
import {mountArchiveLifecycle} from '../src/features/tarefas/exclusao';
import {ApiFailure} from '../src/api';
import type {LifecyclePreview,LifecycleTarget,LifecycleRequest} from '../src/features/tarefas/exclusao/types';

const base=fileURLToPath(new URL('../src/runtime/',import.meta.url));
const source=(path:string)=>readFileSync(base+path,'utf8');
function boot(){
 const dom=new JSDOM('<body>'+source('shell.html')+'</body>',{url:'https://private.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window as any;w.scrollTo=()=>{};w.setInterval=()=>0;w.setTimeout=()=>0;w.GNProduction={timezone:'Europe/Paris'};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 for(const path of ['domain.js','finance-domain.js','planning-domain.js','tasks/domain.js','modules.js','learning.js','living.js','finance-v2.js','experience.js','planning.js','alerts.js','capture.js','daily.js','tasks/editor.js','tasks/automation.js','tasks/system.js','projects/system.js','finance/system.js','study/system.js','health/system.js','routine/system.js','knowledge/system.js','workspaces.js']){w.eval(source(path));if(path==='planning-domain.js'){w.Context=Context;w.eval(source('context.js').replace(/^import[^\n]+\n/,''));}if(path==='study/system.js')w.eval(source('study/programs.js'));}
 w.eval(source('app.js').replace('export function mountRuntime','window.mountRuntime=function'));
 const state=createEmptyState('2030-04-05'),projects:any[]=[];
 const bridge={paused:false,check(){},attach(){},notice(fn:()=>void){fn();},updatePassword(){}};
 const ctx=w.mountRuntime({state,projects,today:'2030-04-05',bridge,signOut:async()=>{}});
 return {dom,state,projects,ctx,bridge};
}
test('task deletion is exposed only after archive and delegates without changing records',()=>{
 const {dom,state,ctx}=boot();const calls:any[]=[];
 ctx.plugins.lifecycle={open:(...args:any[])=>calls.push(args)};
 state.tasks.push({id:'task-one',title:'Tarefa sintética',area:'pessoal',status:'a_fazer',archived:false});
 ctx.plugins.taskEditor.taskDetail('task-one');
 assert.equal(dom.window.document.querySelector('[data-action="ts-delete"]'),null);
 ctx.actions['ts-delete']({dataset:{id:'task-one'}});assert.equal(calls.length,0);
 state.tasks[0].archived=true;ctx.plugins.taskEditor.taskDetail('task-one');
 const before=JSON.stringify(state.tasks);
 dom.window.document.querySelector<HTMLElement>('[data-action="ts-delete"]')!.click();
 assert.deepEqual(calls,[['delete','task','task-one']]);assert.equal(JSON.stringify(state.tasks),before);
 state.scope='profissional';ctx.actions['ts-delete']({dataset:{id:'task-one'}});assert.equal(calls.length,1);
 dom.window.close();
});
test('project archiving delegates impact review and only archived projects expose deletion',()=>{
 const {dom,state,projects,ctx}=boot();const calls:any[]=[];
 ctx.plugins.lifecycle={open:(...args:any[])=>calls.push(args)};
 projects.push({id:'project-one',name:'Projeto sintético',goal:'Resultado',area:'pessoal',lifecycle:'ativo'});
 state.tasks.push({id:'task-linked',title:'Ação sintética',area:'pessoal',project:'project-one',status:'a_fazer'});
 ctx.plugins.projectsSystem.openProject('project-one');
 assert.equal(dom.window.document.querySelector('[data-action="projects-delete"]'),null);
 ctx.actions['projects-delete']({dataset:{id:'project-one'}});assert.equal(calls.length,0);
 ctx.actions['projects-archive']({dataset:{id:'project-one'}});assert.deepEqual(calls,[['archive','project','project-one']]);assert.equal(projects[0].archived,undefined);
 projects[0].archived=true;ctx.render();
 assert.equal(state.tasks[0].archived,undefined);const before=JSON.stringify({projects,tasks:state.tasks});
 dom.window.document.querySelector<HTMLElement>('[data-action="projects-delete"]')!.click();
 assert.deepEqual(calls,[['archive','project','project-one'],['delete','project','project-one']]);assert.equal(JSON.stringify({projects,tasks:state.tasks}),before);
 state.scope='profissional';ctx.actions['projects-delete']({dataset:{id:'project-one'}});assert.equal(calls.length,2);
 delete ctx.plugins.lifecycle;state.scope='pessoal';ctx.render();assert.equal(dom.window.document.querySelector('[data-action="projects-delete"]'),null);
 dom.window.close();
});
test('an archived dependency stays pending in project and task views even if its earlier lifecycle was completed',()=>{
 const {dom,state,projects,ctx}=boot();
 projects.push({id:'p-main',name:'Projeto principal',goal:'Resultado',area:'pessoal',lifecycle:'ativo'},{id:'p-prior',name:'Projeto arquivado',goal:'Referência',area:'pessoal',lifecycle:'concluido',archived:true});
 state.relations.push({id:'relation',from:'p-main',to:'p-prior',type:'depends_on'});
 state.tasks.push({id:'t-main',title:'Tarefa sintética',area:'pessoal',project:'p-main',status:'a_fazer'});
 assert.equal(ctx.plugins.projectsSystem.model.stats(projects[0]).blockers.length,1);
 assert.equal(ctx.plugins.taskEditor.domain.blockers(state,state.tasks[0],projects).length,1);
 ctx.plugins.projectsSystem.openProject('p-main','dependencias');assert.match(dom.window.document.querySelector('main')!.textContent!,/Dependência pendente · projeto arquivado/);
 dom.window.close();
});

const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function review(target:LifecycleTarget):LifecyclePreview{return {...target,title:'Projeto <sintético>',baseRevision:9,targetVersion:3,previewHash:'a'.repeat(64),counts:[{kind:'project',action:target.action,count:1},{kind:'task',action:target.action,count:2},{kind:'finance_obligation',action:'preserve',count:1},{kind:'study_log',action:'preserve',count:1}],dependents:target.action==='archive'?[{relationId:'rel-dependent',projectId:'p-dependent',name:'Projeto dependente',relationType:'depends_on'}]:[],warnings:['Sessões realizadas e finanças serão preservadas.'],blockers:[]};}
function lifecycleBoot(){
 const dom=new JSDOM('<main id="main"></main><dialog id="dialog"></dialog>',{url:'https://private.test'}),doc=dom.window.document;
 Object.assign(globalThis,{document:doc});
 const state:any={scope:'pessoal',tasks:[{id:'t-one',area:'pessoal',archived:true}],demoState:'normal'},projects=[{id:'p-one',area:'pessoal',archived:true}];
 const calls:any[]=[],messages:string[]=[];let failure:Error|undefined,afterReceiptFailure=false;
 const escape=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
 const ctx:any={state,projects,escape,plugins:{},actions:{},mutationActions:new Set(),renderHooks:[],notify:(s:string)=>messages.push(s),button:(label:string,action:string,_primary=false,extra='')=>`<button type="button" data-action="${action}" ${extra}>${escape(label)}</button>`,showDialog:(_title:string,body:string)=>{const dialog=doc.querySelector('dialog')!;dialog.innerHTML=body;dialog.open=true;},closeDialog(){doc.querySelector('dialog')!.open=false;},render(){for(const hook of ctx.renderHooks)hook();}};
 const bridge={paused:false,async runServerAction(fn:()=>Promise<unknown>,message:string){assert.equal(doc.querySelector('dialog')!.open,false);try{const result=await fn();if(afterReceiptFailure)return {confirmed:false};messages.push(message);return {confirmed:true,result};}catch{return {confirmed:false};}}};
 const transport={preview:async(target:LifecycleTarget)=>{calls.push(['preview',copy(target)]);return review(target);},apply:async(input:LifecycleRequest)=>{calls.push(['apply',copy(input)]);if(failure)throw failure;return {operationId:input.operationId,revision:10,entities:[],replayed:calls.filter(c=>c[0]==='apply').length>1};}};
 const plugin=mountArchiveLifecycle(ctx,bridge,transport);
 return {dom,doc,state,projects,ctx,bridge,transport,plugin,calls,messages,text:()=>doc.body.textContent!,async apply(){ctx.actions['lifecycle-apply']();await tick();},set failure(value:Error|undefined){failure=value;},set afterReceiptFailure(value:boolean){afterReceiptFailure=value;}};
}
test('authoritative impact requires an explicit dependency choice; no local cascade or false completion',async()=>{
 const r=lifecycleBoot();try{
  r.projects[0].archived=false;const before=copy({state:r.state,projects:r.projects});
  await r.plugin.open('archive','project','p-one');assert.match(r.text(),/Lançamentos financeiros/);assert.match(r.text(),/Sessões realizadas/);assert.match(r.text(),/Manter vínculo pendente/);assert.equal(r.doc.querySelector('sintético'),null);
  await r.apply();assert.equal(r.calls.filter(c=>c[0]==='apply').length,0);assert.match(r.text(),/Escolha manter pendente/);
  r.doc.querySelector<HTMLInputElement>('[data-lifecycle-relation][value="keep"]')!.checked=true;await r.apply();
  const request=r.calls.find(c=>c[0]==='apply')[1];assert.deepEqual(request.decisions,[{relationId:'rel-dependent',choice:'keep'}]);assert.equal(request.baseRevision,9);assert.equal(request.previewHash,'a'.repeat(64));assert.equal(request.targetVersion,3);
  assert.deepEqual({state:r.state,projects:r.projects},before);assert.equal(r.messages.length,1);assert.match(r.messages[0],/Projeto e tarefas arquivados/);assert.equal(r.doc.querySelector('dialog')!.open,false);
 }finally{r.dom.window.close();}
});
test('delete confirms operational removal and preserved history, without offering keep for removed relations',async()=>{
 const r=lifecycleBoot();try{await r.plugin.open('delete','project','p-one');assert.match(r.text(),/Não haverá restauração pela interface/);assert.match(r.text(),/backups não são apagados/);assert.equal(r.doc.querySelector('[data-lifecycle-relation]'),null);await r.apply();assert.deepEqual(r.calls[1][1].decisions,[]);assert.equal(r.projects.length,1);assert.match(r.messages[0],/Exclusão confirmada/);}finally{r.dom.window.close();}
});
test('network uncertainty and failed post-receipt refresh replay exactly the same deletion request',async()=>{
 const r=lifecycleBoot();try{
  await r.plugin.open('delete','task','t-one');r.failure=new ApiFailure('NETWORK','Connection lost',0);await r.apply();const first=copy(r.calls[1]);assert.match(r.text(),/Confira a mesma operação/);assert.equal(r.messages.length,0);
  await r.plugin.open('delete','project','p-one');assert.equal(r.calls.length,2);
  r.failure=undefined;r.afterReceiptFailure=true;await r.apply();assert.deepEqual(r.calls[2],first);assert.match(r.text(),/atualização não foi confirmada/);assert.equal(r.messages.filter(s=>/confirmada\./.test(s)).length,0);
  r.afterReceiptFailure=false;await r.apply();assert.deepEqual(r.calls[3],first);assert.match(r.messages.at(-1)!,/Exclusão confirmada/);
 }finally{r.dom.window.close();}
});
test('pending receipt can be reopened after the deleted target disappears, and its notice stays in its own scope',async()=>{
 const r=lifecycleBoot();try{
  await r.plugin.open('delete','task','t-one');r.afterReceiptFailure=true;await r.apply();const original=copy(r.calls[1]);
  r.ctx.closeDialog();r.state.tasks=[];r.ctx.render();assert.ok(r.doc.querySelector('[data-lifecycle-recovery]'));
  r.state.scope='profissional';r.ctx.render();assert.equal(r.doc.querySelector('[data-lifecycle-recovery]'),null);r.ctx.actions['lifecycle-recover']();assert.equal(r.doc.querySelector('dialog')!.open,false);
  r.state.scope='pessoal';r.ctx.render();r.ctx.actions['lifecycle-recover']();assert.equal(r.doc.querySelector('dialog')!.open,true);
  r.afterReceiptFailure=false;await r.apply();assert.deepEqual(r.calls[2],original);assert.equal(r.doc.querySelector('[data-lifecycle-recovery]'),null);
 }finally{r.dom.window.close();}
});
test('stale impact is invalidated and requires a newly reviewed preview before another apply',async()=>{
 const r=lifecycleBoot();try{await r.plugin.open('delete','task','t-one');r.failure=new ApiFailure('STALE_VERSION','Os dados mudaram.',409);await r.apply();assert.match(r.text(),/Reveja o impacto/);assert.equal(r.doc.querySelector('[data-action="lifecycle-apply"]'),null);await r.apply();assert.equal(r.calls.length,2);r.failure=undefined;r.ctx.actions['lifecycle-preview']();await tick();await r.apply();assert.equal(r.calls[2][0],'preview');assert.notEqual(r.calls[1][1].operationId,r.calls[3][1].operationId);}finally{r.dom.window.close();}
});
test('blocked, unarchived, other-scope and active-measurement targets cannot be applied',async()=>{
 const r=lifecycleBoot();try{
  r.projects[0].archived=false;await r.plugin.open('delete','project','p-one');assert.equal(r.calls.length,0);
  r.projects[0].archived=true;r.state.scope='profissional';await r.plugin.open('delete','project','p-one');assert.equal(r.calls.length,0);
  r.state.scope='pessoal';r.state.activeFocus={id:'measurement'};await r.plugin.open('delete','task','t-one');assert.equal(r.calls.length,0);delete r.state.activeFocus;
  r.transport.preview=async input=>({...review(input),blockers:['Conclua a medição vinculada.']});await r.plugin.open('delete','task','t-one');assert.match(r.text(),/Conclua a medição vinculada/);assert.equal(r.doc.querySelector('[data-action="lifecycle-apply"]'),null);await r.apply();assert.equal(r.calls.length,0);
 }finally{r.dom.window.close();}
});
test('a late preview never reopens a closed dialog or crosses a scope change',async()=>{
 const r=lifecycleBoot();try{
  let resolve!:(p:LifecyclePreview)=>void;let target!:LifecycleTarget;r.transport.preview=async input=>{target=input;return new Promise(done=>resolve=done);};
  const first=r.plugin.open('delete','task','t-one');r.ctx.closeDialog();resolve(review(target));await first;assert.equal(r.doc.querySelector('dialog')!.open,false);
  const second=r.plugin.open('delete','task','t-one');r.state.scope='profissional';r.ctx.render();resolve(review(target));await second;assert.equal(r.doc.querySelector('dialog')!.open,false);await r.apply();assert.equal(r.calls.length,0);
 }finally{r.dom.window.close();}
});
