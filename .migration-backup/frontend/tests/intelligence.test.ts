import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountIntelligence,defaultPolicy} from '../src/features/configuracoes/inteligencia';
import {createEmptyState,snapshot,hydrate} from '../src/data/adapter';
function boot(logoUrl=''){
 const dom=new JSDOM('<main></main><dialog></dialog>',{url:'https://private.test'}),w=dom.window;
 Object.assign(globalThis,{document:w.document,FormData:w.FormData});
 const state:any=createEmptyState('2030-04-05'),calls:any[]=[],messages:string[]=[];let checks=0;
 const escape=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
 const ctx:any={state,escape,plugins:{},actions:{},mutationActions:new Set(),button:(label:string,action:string,_primary=false,extra='')=>`<button data-action="${action}" ${extra}>${label}</button>`,showDialog:(_title:string,body:string)=>{w.document.querySelector('dialog')!.innerHTML=body;},closeDialog(){},notify:(message:string)=>messages.push(message),render:()=>{w.document.querySelector('main')!.innerHTML=ctx.plugins.intelligence.panel();}};
 const bridge={paused:false,check(){checks++;},async runServerAction(fn:()=>Promise<unknown>,message:string|((result:unknown)=>string)){const result=await fn();messages.push(typeof message==='function'?message(result):message);}};
 const transport={review:async(scope:any)=>calls.push(['review',scope]),apply:async(...args:any[])=>calls.push(['apply',...args]),undo:async(id:string)=>calls.push(['undo',id]),dismiss:async(id:string)=>calls.push(['dismiss',id])};
 const plugin=mountIntelligence(ctx,bridge,transport,logoUrl);ctx.render();
 return{dom,w,state,ctx,bridge,plugin,calls,messages,get checks(){return checks;},submit:()=>w.document.querySelector('form')!.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}))};
}

test('Atena identity uses the optional decorative logo in preferences and its analysis dialog',()=>{
 const r=boot('/assets/atena-test.png');let logo=r.w.document.querySelector('main img')!;assert.equal(logo.getAttribute('src'),'/assets/atena-test.png');assert.equal(logo.getAttribute('alt'),'');assert.equal(logo.getAttribute('width'),'24');assert.equal(logo.getAttribute('height'),'24');assert.match(r.w.document.querySelector('.panel-heading')!.textContent!,/Atena/);assert.doesNotMatch(r.w.document.querySelector('main')!.textContent!,/Sem chatbot/);
 r.state.intelligenceStatus={jobs:[{id:'job-logo',scope:'pessoal',status:'noop',summary:'Nada novo',actions:[],canApply:false,canUndo:false}]};r.ctx.actions['ai-job']({dataset:{id:'job-logo'}});logo=r.w.document.querySelector('dialog img')!;assert.equal(logo.getAttribute('src'),'/assets/atena-test.png');assert.match(r.w.document.querySelector('dialog .panel-heading')!.textContent!,/Atena/);r.dom.window.close();
});
test('AI policy survives persistence as one global record and preserves the other scope',()=>{
 const r=boot();r.state.intelligence=defaultPolicy();r.state.intelligence.scopes.profissional={enabled:true,mode:'plan',maxActionsPerDay:7,allowedSourceIds:['work-source'],allowFinanceContext:true};r.ctx.render();
 const form=r.w.document.querySelector('form')!;(form.elements.namedItem('enabled') as HTMLInputElement).checked=true;(form.elements.namedItem('mode') as HTMLSelectElement).value='create';(form.elements.namedItem('maxActionsPerDay') as HTMLInputElement).value='4';r.submit();
 assert.equal(r.checks,1);assert.equal(r.state.intelligence.scopes.pessoal.mode,'create');assert.equal(r.state.intelligence.scopes.profissional.maxActionsPerDay,7);
 const entities=snapshot(r.state,[]).map(e=>({...e,version:1,deleted:false}));const prefs=entities.filter(e=>e.kind==='runtime_preferences');assert.equal(prefs.length,1);assert.equal(prefs[0].id,'runtime_preferences:pessoal');
 const restored=hydrate({schemaVersion:1,revision:1,serverTime:'2030-04-05T12:00:00Z',entities,links:[]} as any);assert.deepEqual(restored.state.intelligence,r.state.intelligence);r.dom.window.close();
});

test('complete app reading persists across saves and returns to the retained selective policy without enabling work',()=>{
 const r=boot();r.state.intelligence=defaultPolicy();r.state.intelligence.enabled=true;r.state.intelligence.scopes.pessoal.allowHealthContext=true;r.state.intelligence.scopes.pessoal.allowedSourceIds=['selected','archived-source'];
 r.state.sources=[{id:'selected',area:'pessoal',name:'Fonte selecionada'},{id:'future',area:'pessoal',name:'Fonte nova'},{id:'archived-source',area:'pessoal',name:'Fonte arquivada',archived:true}];
 const other=structuredClone(r.state.intelligence.scopes.profissional);r.ctx.render();
 const toggle=()=>{const input=r.w.document.querySelector<HTMLInputElement>('[name=contextAccess]')!;input.checked=!input.checked;input.dispatchEvent(new r.w.Event('change',{bubbles:true}));};
 toggle();assert.equal(r.w.document.querySelector<HTMLInputElement>('[name=allowHealthContext]')!.matches(':disabled'),true);assert.equal(r.w.document.querySelector<HTMLInputElement>('[name=scopeEnabled]')!.disabled,false);
 r.plugin.refreshStatus();assert.equal(r.w.document.querySelector<HTMLInputElement>('[name=contextAccess]')!.checked,true);
 r.submit();assert.equal(r.state.intelligence.contextAccess,'all_app');assert.deepEqual(r.state.intelligence.scopes.profissional,other);assert.equal(r.state.intelligence.scopes.pessoal.allowFinanceContext,false);assert.equal(r.state.intelligence.scopes.pessoal.allowHealthContext,true);assert.deepEqual(r.state.intelligence.scopes.pessoal.allowedSourceIds,['selected','archived-source']);
 r.submit();assert.equal(r.state.intelligence.contextAccess,'all_app');assert.deepEqual(r.state.intelligence.scopes.profissional,other);
 const entities=snapshot(r.state,[]).map(e=>({...e,version:1,deleted:false}));const restored=hydrate({schemaVersion:1,revision:1,serverTime:'2030-04-05T12:00:00Z',entities,links:[]} as any);assert.deepEqual(restored.state.intelligence,r.state.intelligence);
 toggle();assert.equal(r.w.document.querySelector<HTMLInputElement>('[name=allowHealthContext]')!.matches(':disabled'),false);assert.equal(r.w.document.querySelector<HTMLInputElement>('[name=allowHealthContext]')!.checked,true);assert.equal(r.w.document.querySelector<HTMLInputElement>('[name=allowedSourceIds]')!.checked,true);
 r.submit();assert.equal(r.state.intelligence.contextAccess,'selected');assert.equal(r.state.intelligence.scopes.pessoal.allowHealthContext,true);assert.equal(r.state.intelligence.scopes.pessoal.allowFinanceContext,false);assert.deepEqual(r.state.intelligence.scopes.pessoal.allowedSourceIds,['selected','archived-source']);assert.deepEqual(r.state.intelligence.scopes.profissional,other);r.dom.window.close();
});

test('complete reading preserves selective edits made before the checkbox and remains global from the work panel',()=>{
 const r=boot();r.state.intelligence=defaultPolicy();r.state.sources=[{id:'p-source',area:'pessoal',name:'Fonte'}];r.ctx.render();
 r.w.document.querySelector<HTMLInputElement>('[name=allowFinanceContext]')!.checked=true;r.w.document.querySelector<HTMLInputElement>('[name=allowedSourceIds]')!.checked=true;
 const checkbox=r.w.document.querySelector<HTMLInputElement>('[name=contextAccess]')!;checkbox.click();r.submit();const personal=structuredClone(r.state.intelligence.scopes.pessoal);
 r.state.scope='profissional';r.ctx.render();assert.equal(r.w.document.querySelector<HTMLInputElement>('[name=contextAccess]')!.checked,true);assert.equal(r.w.document.querySelector<HTMLInputElement>('[name=scopeEnabled]')!.checked,false);assert.equal(r.w.document.querySelector('[name=allowHealthContext]'),null);
 r.submit();assert.equal(r.state.intelligence.contextAccess,'all_app');assert.deepEqual(r.state.intelligence.scopes.pessoal,personal);assert.equal(r.state.intelligence.scopes.profissional.enabled,false);assert.equal(r.state.intelligence.scopes.profissional.mode,'preview');r.dom.window.close();
});

test('complete app reading does not turn ordinary sources into inspiration or override hide controls',()=>{
 const r=boot();r.state.intelligence=defaultPolicy();r.state.intelligence.enabled=true;r.state.intelligence.contextAccess='all_app';
 const source={id:'source',area:'pessoal',name:'Fonte de teste',description:'Leitura voluntária.',reflectionEligible:false,reflectionType:'authorial',reference:''};r.state.sources=[source];r.state._today='2030-04-05';
 r.state.intelligenceStatus={reflection:{date:'2030-04-05',sourceId:'source',text:source.description,sourceName:source.name,reference:'',classification:'authorial'},jobs:[]};
 assert.doesNotMatch(r.plugin.reflectionPanel(),/Leitura voluntária/);source.reflectionEligible=true;assert.match(r.plugin.reflectionPanel(),/Selecionada pela IA/);
 r.state.hidePhrase=true;assert.equal(r.plugin.reflectionPanel(),'<div data-reflection-slot="full"></div>');r.state.hidePhrase=false;r.state.scope='profissional';assert.doesNotMatch(r.plugin.reflectionPanel(),/Leitura voluntária/);r.dom.window.close();
});
test('AI panel escapes sources, hides other scope, and status refresh preserves unsaved policy',()=>{
 const r=boot();r.state.sources=[{id:'a',area:'pessoal',name:'<img src=x onerror=alert(1)>'},{id:'w',area:'profissional',name:'WORK_SECRET'}];r.ctx.render();assert.equal(r.w.document.querySelector('main img'),null);assert.doesNotMatch(r.w.document.querySelector('main')!.textContent!,/WORK_SECRET/);
 const input=r.w.document.querySelector<HTMLInputElement>('[name=maxActionsPerDay]')!;input.value='9';r.state.intelligenceStatus={state:'disabled',configured:false,enabled:false,month:'2030-04',spentMicrousd:100000,reservedMicrousd:200000,hardLimitMicrousd:15000000,admissionLimitMicrousd:13500000,jobs:[]};r.plugin.refreshStatus();assert.equal(input.value,'9');const budget=r.w.document.getElementById('ai-budget-summary')!.textContent!;assert.match(budget,/UTC/);assert.match(budget,/Teto mensal: US\$\s*15,00/);r.dom.window.close();
});

test('health history is an explicit personal preference and survives refresh without enabling work scope',()=>{
 const r=boot();const input=r.w.document.querySelector<HTMLInputElement>('[name=allowHealthContext]')!;assert.equal(input.checked,false);input.checked=true;r.plugin.refreshStatus();assert.equal(input.checked,true);r.submit();assert.equal(r.state.intelligence.scopes.pessoal.allowHealthContext,true);assert.equal(r.state.intelligence.scopes.profissional.allowHealthContext,false);r.state.scope='profissional';r.ctx.render();assert.equal(r.w.document.querySelector('[name=allowHealthContext]'),null);r.submit();assert.equal(r.state.intelligence.scopes.pessoal.allowHealthContext,true);assert.equal(r.state.intelligence.scopes.profissional.allowHealthContext,false);r.dom.window.close();
});
test('review uses current scope and apply sends only displayed job action IDs, never prompt or owner',async()=>{
 const r=boot();r.state.intelligenceStatus={jobs:[{id:'job-a',scope:'pessoal',status:'preview',summary:'Proposta',actions:[{id:'a1',type:'create_task',title:'Tarefa sintética',reason:'Referência sintética'}],canApply:true,canUndo:false},{id:'job-work',scope:'profissional',status:'preview',summary:'OTHER_SCOPE',actions:[],canApply:true}]};
 await r.ctx.actions['ai-review']();await r.ctx.actions['ai-apply']({dataset:{id:'job-work'}});assert.equal(r.calls.length,1);await r.ctx.actions['ai-apply']({dataset:{id:'job-a'}});assert.deepEqual(r.calls,[['review','pessoal'],['apply','job-a',['a1']]]);assert.equal(JSON.stringify(r.calls).includes('owner'),false);r.dom.window.close();
});
test('offline policy edit is refused and stale-scope form cannot mutate another policy',()=>{
 const r=boot();r.bridge.paused=true;r.submit();assert.equal(r.checks,0);assert.equal(r.state.intelligence,undefined);r.bridge.paused=false;r.state.scope='profissional';r.submit();assert.equal(r.checks,0);assert.match(r.messages.at(-1)!,/Reabra/);r.dom.window.close();
});
test('metadata-only status changes update review availability without replacing policy inputs',()=>{
 const r=boot();r.state.intelligence=defaultPolicy();r.state.intelligence.enabled=true;r.state.intelligenceStatus={state:'unconfigured',configured:false,enabled:false,month:'2030-04',jobs:[]};r.ctx.render();const input=r.w.document.querySelector<HTMLInputElement>('[name=maxActionsPerDay]')!,button=r.w.document.querySelector<HTMLButtonElement>('[data-action=ai-review]')!;
 input.value='8';assert.equal(button.disabled,true);Object.assign(r.state.intelligenceStatus,{state:'ready',configured:true,enabled:true});r.plugin.refreshStatus();assert.equal(button.disabled,false);assert.equal(input.value,'8');r.state.intelligenceStatus.enabled=false;r.plugin.refreshStatus();assert.equal(button.disabled,true);assert.equal(input.value,'8');r.dom.window.close();
});
test('priority-only advice has no apply control and never sends an empty apply request',async()=>{
 const r=boot();r.state.intelligenceStatus={jobs:[{id:'advice',scope:'pessoal',status:'proposed',summary:'Rever prioridade',actions:[{id:'a1',type:'suggest_priority',taskId:'task-a',priority:'alta',reason:'Motivo'}],canApply:true,canUndo:false}]};r.ctx.actions['ai-job']({dataset:{id:'advice'}});assert.equal(r.w.document.querySelector('[data-action=ai-apply]'),null);assert.match(r.w.document.querySelector('dialog')!.textContent!,/prioridade manual permanece igual/);await r.ctx.actions['ai-apply']({dataset:{id:'advice'}});assert.equal(r.calls.length,0);r.dom.window.close();
});

test('reviewed background insight can be published using only the authoritative action id',async()=>{
 const r=boot();r.state.intelligenceStatus={jobs:[{id:'insight-job',scope:'pessoal',status:'proposed',summary:'Revisar critério',actions:[{id:'notice-1',type:'publish_insight',title:'Definir critério',reason:'O projeto não tem um critério verificável.',references:[{kind:'project',id:'p1',version:1}]}],canApply:true,canUndo:false}]};
 r.ctx.actions['ai-job']({dataset:{id:'insight-job'}});assert.ok(r.w.document.querySelector('[data-action=ai-apply]'));assert.match(r.w.document.querySelector('dialog')!.textContent!,/critério verificável/);
 await r.ctx.actions['ai-apply']({dataset:{id:'insight-job'}});assert.deepEqual(r.calls,[['apply','insight-job',['notice-1']]]);r.dom.window.close();
});

test('optional reflection preserves source text, escapes HTML and falls back when selection is revoked',()=>{
 const r=boot();r.state.sources=[{id:'phrase',area:'pessoal',name:'Fonte sintética',description:'<b>Um passo voluntário.</b>',reflectionEligible:true,reflectionType:'authorial',reference:'Texto sintético'}];
 r.state.intelligence=defaultPolicy();r.state.intelligence.enabled=true;r.state.intelligence.scopes.pessoal.allowedSourceIds=['phrase'];
 r.state.intelligenceStatus={jobs:[],reflection:{date:'2030-04-05',sourceId:'phrase',sourceVersion:1,text:'<b>Um passo voluntário.</b>',sourceName:'Fonte sintética',reference:'Texto sintético',classification:'authorial',method:'ai_selection'}};
 r.w.document.querySelector('main')!.innerHTML=r.plugin.reflectionPanel();assert.match(r.w.document.querySelector('main')!.textContent!,/Selecionada pela IA/);assert.equal(r.w.document.querySelector('blockquote b'),null);assert.match(r.w.document.querySelector('blockquote')!.textContent!,/<b>Um passo voluntário/);
 r.state.intelligence.scopes.pessoal.allowedSourceIds=[];r.plugin.refreshStatus();assert.match(r.w.document.querySelector('main')!.textContent!,/Do seu acervo/);
 r.state.routineInspirationHidden=true;r.plugin.refreshStatus();assert.equal(r.w.document.querySelector('main')!.textContent,'');
 r.state.routineInspirationHidden=false;r.state.scope='profissional';assert.doesNotMatch(r.plugin.reflectionPanel(),/passo voluntário/);r.dom.window.close();
});
test('quotation requires a reference and unselected sources do not become daily inspiration',()=>{
 const r=boot();r.state.sources=[{id:'bad',name:'Fonte',description:'Não publicar',reflectionEligible:true,reflectionType:'quotation',reference:''},{id:'off',name:'Fonte reservada',description:'Não publicar',reflectionEligible:false,reflectionType:'authorial'}];assert.doesNotMatch(r.plugin.reflectionPanel(),/Não publicar/);r.dom.window.close();
});
test('compact reflection hides its entire card when empty and updates visibility from the same eligibility rules',()=>{
 const r=boot();r.w.document.querySelector('main')!.innerHTML='<section data-reflection-card><h2>Uma reflexão para hoje</h2><div data-reflection-slot="compact"></div></section>';const card=r.w.document.querySelector<HTMLElement>('[data-reflection-card]')!;
 r.plugin.refreshStatus();assert.equal(r.plugin.hasReflection(),false);assert.equal(card.hidden,true);
 r.state.sources=[{id:'phrase',area:'pessoal',name:'Fonte sintética',description:'Um passo voluntário.',reflectionEligible:true,reflectionType:'authorial'}];r.plugin.refreshStatus();assert.equal(r.plugin.hasReflection(),true);assert.equal(card.hidden,false);assert.match(card.textContent!,/Um passo voluntário/);
 r.state.sources[0].reflectionEligible=false;r.plugin.refreshStatus();assert.equal(card.hidden,true);assert.equal(card.querySelector('blockquote'),null);r.dom.window.close();
});
