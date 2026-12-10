import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {createEmptyState,hydrate,snapshot} from '../src/data/adapter';
import {prepareCommand} from '../../backend/supabase/functions/_shared/validation.mjs';

const today='2030-04-05';
const read=(path:string)=>readFileSync(new URL('../src/runtime/'+path,import.meta.url),'utf8');
const plain=(value:any)=>JSON.parse(JSON.stringify(value));
function boot(kind:'knowledge'|'health',initial?:any){
 const dom=new JSDOM('<body><main id="main"></main><dialog id="dialog"><h2 id="dialog-title"></h2><div id="dialog-body"></div></dialog></body>',{url:'https://private.test',runScripts:'outside-only'});
 const w=dom.window as any,state=initial||createEmptyState(today),projects:any[]=[],messages:string[]=[];
 for(const file of ['domain.js','planning-domain.js',kind+'/system.js'])w.eval(read(file));
 const safe=(v:any)=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
 const ctx:any={state,projects,TODAY:today,plugins:{},actions:{},mutationActions:new Set(),escape:safe,$:(id:string)=>w.document.getElementById(id),icon:()=>'',heading:(title:string,subtitle='',actions='')=>`<h1>${safe(title)}</h1><p>${safe(subtitle)}</p>${actions}`,
  button:(label:string,action:string,primary=false,attrs='')=>`<button type="button" class="xp-button" data-action="${action}" ${attrs}>${label}</button>`,
  showDialog:(title:string,html:string)=>{ctx.$('dialog-title').textContent=title;ctx.$('dialog-body').innerHTML=html;ctx.$('dialog').open=true;},closeDialog:()=>{ctx.$('dialog').open=false;},notify:(message:string)=>messages.push(message)};
 let plugin:any;const route=kind==='knowledge'?'conhecimento':'saude';
 ctx.render=()=>{ctx.$('main').innerHTML=plugin.pages[route]();};ctx.navigate=(next:string)=>{state.route=next;ctx.render();};
 plugin=kind==='knowledge'?w.GNKnowledgeSystemInstall(ctx):w.GNHealthSystemInstall(ctx);ctx.plugins[kind+'System']=plugin;ctx.render();
 const submit=(id:string,values:Record<string,string>={})=>{const form=ctx.$(id) as HTMLFormElement;assert.ok(form,id);for(const [key,value] of Object.entries(values))(form.elements.namedItem(key) as HTMLInputElement).value=value;form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));};
 return {dom,w,state,projects,ctx,plugin,messages,submit};
}

test('knowledge real form saves, searches and opens HTTP(S) reference with protected new tab',()=>{
 const {dom,state,ctx,plugin,submit}=boot('knowledge');
 try{
  plugin.editor();submit('knowledge-editor-form',{name:'Material sintético',reference:'https://example.org/material?q=orbita&lang=pt',description:'Trecho de teste'});
  assert.equal(state.sources.length,1);const source=state.sources[0];assert.equal(source.reference,'https://example.org/material?q=orbita&lang=pt');assert.equal(source.origin,'Cadastro manual');
  plugin.openSource(source.id);const link=ctx.$('dialog-body').querySelector('a') as HTMLAnchorElement;assert.ok(link);assert.equal(link.href,source.reference);assert.equal(link.target,'_blank');assert.ok(link.relList.contains('noopener'));assert.ok(link.relList.contains('noreferrer'));
  state.knowledgeQuery='example.org';ctx.render();assert.match(ctx.$('main').textContent,/Material sintético/);
  plugin.editor(source.id);submit('knowledge-editor-form',{reference:'Livro sintético, capítulo 3'});assert.equal(state.sources[0].id,source.id);plugin.openSource(source.id);assert.equal(ctx.$('dialog-body').querySelector('a'),null);assert.match(ctx.$('dialog-body').textContent,/Livro sintético, capítulo 3/);
  plugin.editor(source.id);submit('knowledge-editor-form',{reference:''});assert.equal(source.reference,'');
 }finally{dom.window.close();}
});

test('knowledge treats unsafe schemes and markup as text, never as a link or HTML',()=>{
 const {dom,ctx,plugin}=boot('knowledge');
 try{
  for(const [i,reference] of ['javascript:alert(1)','data:text/html,<img src=x onerror=alert(1)>','file:///C:/private.txt','//example.org/path','https:\n//example.org','<strong data-proof="injection">texto</strong>'].entries()){
   const source=plugin.model.save({name:'Fonte '+i,kind:'reference',area:'pessoal',reference,projectIds:[]});plugin.openSource(source.id);
   assert.equal(ctx.$('dialog-body').querySelector('a'),null,reference);assert.equal(ctx.$('dialog-body').querySelector('[data-proof],img,script'),null,reference);assert.ok(ctx.$('dialog-body').textContent.includes(reference),reference);
  }
  const source=plugin.model.save({name:'HTTP permitido',reference:'http://example.org/path',projectIds:[]});plugin.openSource(source.id);assert.equal(ctx.$('dialog-body').querySelector('a').protocol,'http:');
 }finally{dom.window.close();}
});

test('knowledge preserves provenance and reference on omitted field; guards reject invalid, stale or offline edits atomically',()=>{
 const {dom,state,plugin}=boot('knowledge');
 try{
  const source=plugin.model.save({name:'Fonte importada sintética',reference:'https://example.org/fonte',projectIds:[]});Object.assign(source,{origin:'Origem importada sintética',sourceKey:'synthetic:source',sha256:'a'.repeat(64),provenance:{section:'Seção sintética'}});
  const original=plain(source),input={name:source.name,description:'Atualização local',kind:'reference',projectIds:[]};
  plugin.model.save(input,source.id,plugin.model.version(source));assert.equal(source.reference,original.reference);assert.equal(source.origin,original.origin);assert.equal(source.sha256,original.sha256);assert.deepEqual(plain(source.provenance),original.provenance);
  const current=JSON.stringify(source);for(const reference of ['x'.repeat(601),{url:'https://example.org'}])assert.throws(()=>plugin.model.save({...input,reference},source.id,plugin.model.version(source)),/referência/);
  assert.throws(()=>plugin.model.save({...input,reference:'Outra'},source.id,JSON.stringify(original)),/mudou/);assert.equal(JSON.stringify(source),current);
  state.demoState='offline';assert.throws(()=>plugin.model.save({...input,reference:'Outra'},source.id),/conexão/);state.demoState='normal';state.scope='profissional';assert.throws(()=>plugin.openSource(source.id),/contexto/);assert.equal(JSON.stringify(source),current);
 }finally{dom.window.close();}
});

test('knowledge reference survives real backend validation and reload with source identity intact',()=>{
 const {dom,state,projects,plugin}=boot('knowledge');
 try{
  const source=plugin.model.save({name:'Fonte sintética',reference:'https://example.org/manual',projectIds:[]});
  const row=snapshot(state,projects).find(e=>e.kind==='source')!;
  const result=prepareCommand([],{operationId:'reference-create',baseRevision:0,scope:'pessoal',changes:[{op:'put',kind:'source',id:row.id,expectedVersion:null,data:row.data}]},{today});
  const entities=result.projected.map((e:any)=>({...e,version:1,deleted:false,updatedAt:today+'T12:00:00Z'}));
  const restored=hydrate({schemaVersion:1,revision:1,serverTime:today+'T12:00:00Z',entities,capabilities:{private:true,openai:false}},today);
  assert.equal(restored.state.sources[0].reference,source.reference);assert.equal(restored.state.sources[0].id,source.id);assert.equal(restored.state.sources[0].sourceKey,source.sourceKey);
 }finally{dom.window.close();}
});

test('health actual submissions retain earlier sleep and energy when a later check-in only reports mood',()=>{
 const {dom,state,ctx,plugin,submit}=boot('health');
 try{
  ctx.actions['health-new']();submit('health-record-form',{mood:'Bem',sleep:'8',energy:'2'});state.wellness[0].at=1000;
  ctx.actions['health-new']();submit('health-record-form',{mood:'Neutro'});state.wellness[0].at=2000;
  const original=JSON.stringify(state.wellness),summary=plugin.domain.summary(state.wellness);
  assert.equal(summary.recordCount,2);assert.equal(summary.dayCount,1);assert.equal(summary.days[0].mood,'Neutro');assert.equal(summary.days[0].energy,2);assert.equal(summary.days[0].sleep,8);assert.equal(summary.sleepAverage,8);assert.equal(summary.sleepDays,1);assert.equal(JSON.stringify(state.wellness),original);
  state.healthTab='overview';ctx.render();assert.match(ctx.$('main').textContent,/Cada campo usa o último valor informado no dia/);assert.match(ctx.$('main').textContent,/valores podem vir de relatos diferentes/);assert.match(ctx.$('main').textContent,/8\.0 h/);
 }finally{dom.window.close();}
});

test('health summary preserves zero, respects field timestamps and does not fill a different day',()=>{
 const {dom,plugin}=boot('health');
 try{
  const records=[{id:'a',date:today,at:1000,mood:'Bem',sleep:8,energy:2},{id:'c',date:today,at:3000,mood:'',sleep:null,energy:5},{id:'b',date:today,at:2000,mood:'Neutro',sleep:0,energy:null},{id:'d',date:'2030-04-04',at:500,mood:'Bem',sleep:null,energy:null}];
  const before=JSON.stringify(records),summary=plugin.domain.summary(records);
  assert.deepEqual(plain(summary.days),[{date:today,mood:'Neutro',energy:5,sleep:0},{date:'2030-04-04',mood:'Bem',energy:null,sleep:null}]);assert.equal(summary.sleepDays,1);assert.equal(summary.sleepAverage,0);assert.equal(summary.recordCount,4);assert.equal(summary.dayCount,2);assert.equal(JSON.stringify(records),before);
  assert.deepEqual(plain(plugin.domain.summary([])),{days:[],recordCount:0,dayCount:0,sleepDays:0,sleepAverage:null});
 }finally{dom.window.close();}
});
