import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ApiFailure} from '../src/api';
import {mountKnowledgeImport,minimizeSelection} from '../src/features/conhecimento/importacao';
import type {ImportPreview,ImportSelection} from '../src/features/conhecimento/importacao/types';
import {createEmptyState} from '../src/data/adapter';

const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function selection():ImportSelection{
 const source={id:'source-import',area:'pessoal',name:'Fonte sintética',source_path:'04 Projetos/Sintética.md',sha256:'a'.repeat(64)};
 return {schemaVersion:1,scope:'pessoal',entities:[{kind:'source',id:source.id,scope:'pessoal',area:'pessoal',data:source}],manifest:{scope:'pessoal',sources:[{id:source.id,path:source.source_path,sha256:source.sha256}]}};
}
function preview():ImportPreview{return {schemaVersion:1,selectionHash:'b'.repeat(64),baseRevision:7,status:'prepared_not_imported',summary:{selected:1,create:1,unchanged:0,conflicts:0,links:0,warnings:0},records:[{kind:'source',id:'source-import',title:'<img src=x onerror=alert(1)>',state:'new'}],sources:[{id:'source-import',path:'04 Projetos/<fonte>.md',sha256:'a'.repeat(64)}],warnings:[],canApply:true};}
function boot(){
 const dom=new JSDOM('<main></main><dialog id="dialog"></dialog>',{url:'https://private.test'}),w=dom.window;
 Object.assign(globalThis,{document:w.document});
 const state:any=createEmptyState('2030-04-05'),calls:any[]=[],messages:string[]=[];let failure:Error|undefined,afterReceiptFailure=false;
 const escape=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
 const ctx:any={state,escape,plugins:{},actions:{},mutationActions:new Set(),renderHooks:[],heading:(title:string,description:string)=>`<h1>${escape(title)}</h1><p>${escape(description)}</p>`,button:(label:string,action:string,_primary=false,extra='')=>`<button data-action="${action}" ${extra}>${escape(label)}</button>`,showDialog:(_title:string,body:string)=>{const d=w.document.querySelector('dialog')!;d.innerHTML=body;d.open=true;},closeDialog(){w.document.querySelector('dialog')!.open=false;},render(){for(const hook of ctx.renderHooks)hook();w.document.querySelector('main')!.innerHTML=ctx.plugins.knowledgeImport.panel();}};
 const bridge={paused:false,async runServerAction(fn:()=>Promise<unknown>,message:(result:unknown)=>string){try{const result=await fn();if(afterReceiptFailure)throw new ApiFailure('NETWORK','Synthetic refresh failed',0);messages.push(message(result));}catch(error){messages.push(error instanceof Error?error.message:'Failure');}}};
 const transport={preview:async(value:ImportSelection)=>{calls.push(['preview',copy(value)]);return preview();},apply:async(value:any)=>{calls.push(['apply',copy(value)]);if(failure)throw failure;return {status:'imported' as const,operationId:'selection-import-synthetic',revision:8,entities:[],replayed:false};}};
 const plugin=mountKnowledgeImport(ctx,bridge,transport);ctx.render();
 return {dom,w,state,ctx,bridge,transport,plugin,calls,messages,set failure(value:Error|undefined){failure=value;},set afterReceiptFailure(value:boolean){afterReceiptFailure=value;},async file(value:any=selection(),size?:number){const input=w.document.querySelector('input')!,text=typeof value==='string'?value:JSON.stringify(value);Object.defineProperty(input,'files',{value:[{name:'seleção.json',size:size??new TextEncoder().encode(text).byteLength,text:async()=>text}],configurable:true});input.dispatchEvent(new w.Event('change',{bubbles:true}));await flush();},async action(action:string){ctx.actions[action]();await flush();},text:()=>w.document.querySelector('main')!.textContent!};
}
test('selection envelope excludes extra manifest metadata and refuses mixed scopes',()=>{
 const s:any=selection();s.manifest.privateVaultRoot='LOCAL_SECRET';s.manifest.sources[0].unnecessaryContent='PRIVATE_EXTRA';s.otherMetadata='not sent';const minimal=minimizeSelection(s);assert.deepEqual(minimal,selection());assert.doesNotMatch(JSON.stringify(minimal),/LOCAL_SECRET|PRIVATE_EXTRA|otherMetadata/);
 s.entities[0].scope='profissional';assert.throws(()=>minimizeSelection(s),/pessoais/);
});
test('import preview escapes server values, sends the minimum package and does not mutate runtime data',async()=>{
 const r=boot();try{const before=structuredClone(r.state);await r.file();await r.action('knowledge-import-preview');assert.deepEqual(r.calls,[['preview',selection()]]);assert.equal(r.w.document.querySelector('main img'),null);assert.match(r.text(),/não verifica os arquivos físicos/);assert.match(r.text(),/não autoriza envio dessas fontes à OpenAI/);assert.deepEqual(r.state,before);await r.action('knowledge-import-open');assert.equal(r.w.document.querySelector('dialog img'),null);assert.ok(r.w.document.querySelector('[data-action="knowledge-import-apply"]'));}finally{r.dom.window.close();}
});
test('apply uses exactly the reviewed hash and revision through the bridge; success never writes local entities',async()=>{
 const r=boot();try{const before=structuredClone(r.state);await r.file();await r.action('knowledge-import-preview');await r.action('knowledge-import-apply');assert.deepEqual(r.calls[1],['apply',{selection:selection(),selectionHash:'b'.repeat(64),baseRevision:7}]);assert.match(r.text(),/Importação confirmada/);assert.deepEqual(r.state,before);await r.action('knowledge-import-apply');assert.equal(r.calls.length,2);}finally{r.dom.window.close();}
});
test('network uncertainty locks the file and replays the identical reviewed request',async()=>{
 const r=boot();try{await r.file();await r.action('knowledge-import-preview');r.failure=new ApiFailure('NETWORK','Synthetic connection lost',0);await r.action('knowledge-import-apply');assert.match(r.text(),/resposta não foi confirmada/);assert.equal(r.w.document.querySelector<HTMLInputElement>('input')!.disabled,true);await r.action('knowledge-import-preview');assert.equal(r.calls.length,2);r.failure=undefined;await r.action('knowledge-import-apply');assert.deepEqual(r.calls[1],r.calls[2]);assert.match(r.text(),/Importação confirmada/);}finally{r.dom.window.close();}
});
test('server uncertainty and a failed refresh after receipt retain recovery instead of allowing a replacement file',async()=>{
 const r=boot();try{await r.file();await r.action('knowledge-import-preview');r.failure=new ApiFailure('SERVER_ERROR','Synthetic unavailable',503);await r.action('knowledge-import-apply');assert.equal(r.w.document.querySelector<HTMLInputElement>('input')!.disabled,true);r.failure=undefined;r.afterReceiptFailure=true;await r.action('knowledge-import-apply');assert.match(r.text(),/lote foi recebido/);assert.equal(r.w.document.querySelector<HTMLInputElement>('input')!.disabled,true);r.afterReceiptFailure=false;await r.action('knowledge-import-apply');assert.deepEqual(r.calls[1],r.calls[3]);assert.match(r.text(),/Importação confirmada/);}finally{r.dom.window.close();}
});
test('conflict discards the stale preview and requires a new review without replacing human data',async()=>{
 const r=boot();try{await r.file();await r.action('knowledge-import-preview');r.failure=new ApiFailure('STALE_VERSION','Synthetic stale',409);await r.action('knowledge-import-apply');assert.match(r.text(),/Gere uma nova prévia/);await r.action('knowledge-import-apply');assert.equal(r.calls.length,2);r.failure=undefined;await r.action('knowledge-import-preview');assert.equal(r.calls[2][0],'preview');}finally{r.dom.window.close();}
});
test('scope change discards pending file and ignores a late preview response',async()=>{
 const r=boot();try{await r.file();let resolve!:(v:ImportPreview)=>void;r.transport.preview=async()=>new Promise(done=>resolve=done);r.ctx.actions['knowledge-import-preview']();await flush();r.state.scope='profissional';r.ctx.render();resolve(preview());await flush();assert.match(r.text(),/somente no contexto pessoal/);assert.equal(r.w.document.querySelector('input'),null);r.state.scope='pessoal';r.ctx.render();await r.action('knowledge-import-preview');assert.equal(r.calls.length,0);assert.doesNotMatch(r.text(),/Arquivo selecionado/);}finally{r.dom.window.close();}
});
test('offline, oversized or malformed packages never reach the importer',async()=>{
 const r=boot();try{await r.file(selection(),1048577);assert.match(r.text(),/no máximo 1 MiB/);await r.action('knowledge-import-preview');await r.file('invalid json');assert.match(r.text(),/JSON válido/);await r.action('knowledge-import-preview');await r.file();r.bridge.paused=true;await r.action('knowledge-import-preview');assert.equal(r.calls.length,0);}finally{r.dom.window.close();}
});
test('contradictory preview counters cannot expose apply and an identical selection has no apply button',async()=>{
 const r=boot();try{await r.file();r.transport.preview=async()=>({...preview(),summary:{...preview().summary,selected:2}});await r.action('knowledge-import-preview');assert.match(r.text(),/prévia válida/);await r.action('knowledge-import-apply');assert.equal(r.calls.length,0);r.transport.preview=async()=>({...preview(),status:'already_present',canApply:false,summary:{...preview().summary,create:0,unchanged:1},records:preview().records.map(v=>({...v,state:'unchanged' as const}))});await r.action('knowledge-import-preview');await r.action('knowledge-import-open');assert.equal(r.w.document.querySelector('[data-action="knowledge-import-apply"]'),null);}finally{r.dom.window.close();}
});
