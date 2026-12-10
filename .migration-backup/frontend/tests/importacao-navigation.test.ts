import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {createEmptyState,reconcileInPlace} from '../src/data/adapter';
import {mountKnowledgeImport} from '../src/features/conhecimento/importacao';
import {createImportGateway} from '../../backend/supabase/functions/_shared/importacao/http.mjs';
import * as Context from '../src/domain/context.mjs';

const today='2030-04-05',owner='11111111-1111-4111-8111-111111111111';
const source=(file:string)=>readFileSync(new URL('../src/runtime/'+file,import.meta.url),'utf8');
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function preparedSelection(){
 const reference={id:'source-nav',area:'pessoal',name:'Fonte sintética de navegação',source_path:'04 Projetos/Sintética.md',sha256:'a'.repeat(64)};
 const project={id:'project-nav',area:'estudos',name:'Projeto sintético de navegação',goal:'Verificar importação pela interface',lifecycle:'ativo',sourceRefs:[reference.id]};
 const task={id:'task-nav',area:'estudos',title:'Revisar fonte sintética',project:project.id,status:'a_fazer',priority:'normal',dueType:'meta',date:'',estimate:25,sourceRefs:[reference.id]};
 return {schemaVersion:1,scope:'pessoal',entities:[['source',reference],['project',project],['task',task]].map(([kind,data]:any)=>({kind,id:data.id,scope:'pessoal',area:data.area,data})),manifest:{scope:'pessoal',sources:[{id:reference.id,path:reference.source_path,sha256:reference.sha256}]}};
}
function boot(){
 const dom=new JSDOM('<body>'+source('shell.html')+'</body>',{url:'https://private.test',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window as any;
 Object.assign(globalThis,{document:w.document});w.GNProduction={timezone:'Europe/Paris'};w.scrollTo=()=>{};w.setInterval=()=>0;w.setTimeout=()=>0;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 for(const file of ['domain.js','finance-domain.js','planning-domain.js','tasks/domain.js','modules.js','learning.js','living.js','finance-v2.js','experience.js','planning.js','alerts.js','capture.js','daily.js','tasks/editor.js','tasks/automation.js','tasks/system.js','projects/system.js','finance/system.js','study/system.js','health/system.js','routine/system.js','knowledge/system.js','workspaces.js']){
  w.eval(source(file));if(file==='planning-domain.js'){w.Context=Context;w.eval(source('context.js').replace(/^import[^\n]+\n/,''));}if(file==='study/system.js')w.eval(source('study/programs.js'));
 }
 w.eval(source('app.js').replace('export function mountRuntime','window.mountRuntime=function'));
 const state=createEmptyState(today),projects:any[]=[],messages:string[]=[],calls:string[]=[],receipts=new Map();let rows:any[]=[],revision=0,pendingAction:Promise<void>|undefined,pendingTransport:Promise<any>|undefined;
 const gateway=createImportGateway({snapshot:async()=>({schemaVersion:1,ownerId:owner,revision,serverTime:today+'T12:00:00Z',entities:rows}),today:()=>today,prior:async(_owner:string,id:string)=>receipts.get(id)||null,commit:async(_owner:string,command:any,hash:string,prepared:any)=>{
  revision++;rows=prepared.projected.map((row:any)=>({...row,version:row.version||1}));const result={operationId:command.operationId,revision,entities:rows.filter(row=>prepared.changes.some((change:any)=>change.id===row.id&&change.kind===row.kind)),replayed:false};receipts.set(command.operationId,{request_hash:hash,result});return result;
 }});
 const bridge={paused:false,check(){},attach(){},notice(fn:()=>void){fn();},updatePassword(){},runServerAction(action:()=>Promise<any>,message:(result:any)=>string){pendingAction=(async()=>{const receipt=await action();reconcileInPlace(state,projects,rows);messages.push(message(receipt));})();return pendingAction;}};
 const ctx=w.mountRuntime({state,projects,today,bridge,signOut:async()=>{}});
 mountKnowledgeImport(ctx,bridge,{preview:async(selection:any)=>{calls.push('preview');pendingTransport=gateway.preview(owner,{selection});return pendingTransport;},apply:async(body:any)=>{calls.push('apply');pendingTransport=gateway.apply(owner,body);return pendingTransport;}});
 const field=(selector:string)=>{const node=w.document.querySelector(selector);assert.ok(node,'Missing actual UI control: '+selector);return node as HTMLElement;};
 const click=async(selector:string)=>{field(selector).click();await flush();};
 const file=async()=>{const input=field('#knowledge-import-file'),value=new File([JSON.stringify(preparedSelection())],'selecao-sintetica.json',{type:'application/json'});Object.defineProperty(input,'files',{value:[value],configurable:true});input.dispatchEvent(new w.Event('change',{bubbles:true}));await flush();};
 return {dom,w,state,projects,ctx,calls,messages,field,click,file,async settled(){await pendingTransport;await pendingAction;await flush();}};
}
test('production taskbar → Knowledge sidebar → Import reads a chosen file, previews and applies through the real mounted feature',async()=>{
 const r=boot();try{
  assert.equal(r.state.sources.length,0);assert.equal(r.state.tasks.length,0);assert.equal(r.projects.length,0);
  await r.click('#workspace-taskbar [data-space="knowledge"]');
  assert.match(r.field('#sidebar [data-module="import"]').textContent!,/Importação/);
  await r.click('#sidebar [data-space="knowledge"][data-module="import"]');
  assert.equal(r.state.route,'conhecimento');assert.equal(r.state.knowledgeSection,'import');assert.equal(r.field('#sidebar [data-module="import"]').getAttribute('aria-current'),'page');
  await r.file();assert.match(r.field('#main').textContent!,/selecao-sintetica.json/);
  await r.click('#main [data-action="knowledge-import-preview"]');await r.settled();assert.deepEqual(r.calls,['preview']);assert.match(r.field('#main').textContent!,/3 novos/);assert.equal(r.state.sources.length,0);
  await r.click('#main [data-action="knowledge-import-open"]');
  await r.click('#dialog [data-action="knowledge-import-apply"]');
  await r.settled();
  assert.deepEqual(r.calls,['preview','apply']);assert.match(r.field('#main').textContent!,/Importação confirmada/);assert.equal(r.state.sources.length,1);assert.equal(r.projects.length,1);assert.equal(r.state.tasks.length,1);assert.equal(r.state.tasks[0].project,r.projects[0].id);
  await r.click('#workspace-taskbar [data-space="tasks"]');await r.click('#workspace-taskbar [data-space="knowledge"]');
  assert.equal(r.state.knowledgeSection,'import');assert.ok(r.field('#knowledge-import-file'));assert.equal(r.state.tasks.length,1);
 }finally{r.dom.window.close();}
});
test('production import module remains navigable in professional scope but exposes no file input or importer request',async()=>{
 const r=boot();try{
  const scope=r.field('#scope') as HTMLSelectElement;scope.value='profissional';scope.dispatchEvent(new r.w.Event('change',{bubbles:true}));
  await r.click('#workspace-taskbar [data-space="knowledge"]');await r.click('#sidebar [data-module="import"]');
  assert.match(r.field('#main').textContent!,/somente no contexto pessoal/);assert.equal(r.w.document.querySelector('#knowledge-import-file'),null);assert.deepEqual(r.calls,[]);
 }finally{r.dom.window.close();}
});
