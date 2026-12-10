import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountAssistance} from '../src/features/assistencia';
import type {AssistanceResult,Transport} from '../src/features/assistencia/types';
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
const answer=(purpose='guided_plan',overrides:any={}):AssistanceResult=>({jobId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',purpose,status:'ready',requestHash:'fixture-hash',proposal:{version:1,purpose,message:'Proposta para revisar.',suggestions:[],nextSteps:[],plan:[],questions:[],expiresAt:new Date(Date.now()+300000).toISOString(),...overrides},replayed:false} as AssistanceResult);
function boot(overrides:Partial<Transport>={}){
 const dom=new JSDOM('<main></main><dialog id="dialog"><div id="dialog-body"></div></dialog>',{url:'https://fixture.test'}),w=dom.window;
 Object.assign(globalThis,{window:w,document:w.document,HTMLElement:w.HTMLElement,HTMLInputElement:w.HTMLInputElement,HTMLSelectElement:w.HTMLSelectElement,HTMLTextAreaElement:w.HTMLTextAreaElement,Event:w.Event,CustomEvent:w.CustomEvent,MutationObserver:w.MutationObserver});
 const rows:any[]=[],calls:any[]=[],notices:string[]=[],navigations:any[]=[];
 const state:any={scope:'pessoal',route:'projetos',intelligence:{enabled:true,scopes:{pessoal:{enabled:true},profissional:{enabled:true}}},intelligenceStatus:{configured:true,enabled:true,state:'ready'},capabilities:{automationAvailability:{available:true,validUntil:new Date(Date.now()+180000).toISOString(),scopes:{pessoal:{available:true},profissional:{available:true}}}}};
 const ctx:any={state,renderHooks:[],plugins:{},actions:{},notify:(text:string)=>notices.push(text),openProject:(id:string)=>navigations.push(['project',id]),taskDetail:(id:string)=>navigations.push(['task',id])};
 const bridge:any={hasProtectedWork:false,readConfirmed:()=>({entities:rows}),runServerAction:async(fn:()=>Promise<unknown>)=>({confirmed:true,result:await fn()})};
 const transport:Transport={request:async body=>{calls.push(body);return answer(body.purpose);},result:async()=>answer(),apply:async()=>({status:'applied',created:[]}),dismiss:async()=>({status:'cancelled'}),...overrides};
 const plugin=mountAssistance(ctx,bridge,transport,'/synthetic-logo.png');
 const refresh=()=>ctx.renderHooks.forEach((fn:()=>void)=>fn());
 const send=async(text:string)=>{plugin.open();const textarea=w.document.querySelector<HTMLTextAreaElement>('#atena-request')!;textarea.value=text;textarea.dispatchEvent(new w.Event('input',{bubbles:true}));w.document.querySelector('form#atena-conversation')!.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();};
 const cleanup=()=>{plugin.dispose();dom.window.close();};
 return {dom,w,rows,calls,notices,navigations,ctx,state,bridge,plugin,refresh,send,cleanup};
}
test('conversation is proposed first, escapes text, and only creates after selected explicit review',async()=>{
 const plan={id:'p',kind:'project',name:'<script>fixture</script>',goal:'Aprender',description:null,criteria:null,project:null,section:null,subject:null,reason:'Organizar o pedido.',references:[]};let applies=0;
 const r=boot({request:async()=>answer('guided_plan',{message:'<img src=x onerror=alert(1)>',plan:[plan]}),apply:async(job,ids)=>{applies++;assert.deepEqual(ids,['p']);r.rows.push({kind:'project',id:'created',version:1,scope:'pessoal',deleted:false,data:{name:'Projeto sintético'}});return {status:'applied',created:[{kind:'project',id:'created',version:1}]};}});
 await r.send('Prepare um projeto de estudo.');assert.equal(applies,0);assert.equal(r.w.document.querySelector('.atena-messages script'),null);assert.equal(r.w.document.querySelector('.atena-messages img'),null);assert.match(r.w.document.querySelector('.atena-messages')!.textContent!,/<img/);
 const apply=Array.from(r.w.document.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='Criar selecionados')!;apply.click();await tick();assert.equal(applies,1);assert.match(r.w.document.querySelector('.atena-messages')!.textContent!,/Criação confirmada: 1/);assert.equal(r.navigations.length,0);
 Array.from(r.w.document.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='Abrir Projeto sintético')!.click();assert.deepEqual(r.navigations,[['project','created']]);r.cleanup();
});
test('failed application never claims creation and reuses the same job and selection',async()=>{
 const node={id:'p',kind:'project',name:'Projeto sintético',goal:'Objetivo',description:null,criteria:null,project:null,section:null,subject:null,reason:'Pedido',references:[]};const seen:any[]=[];
 const r=boot({request:async()=>answer('guided_plan',{plan:[node]}),apply:async(job,ids)=>{seen.push([job,ids]);return {status:'applied'};}});
 r.bridge.runServerAction=async(fn:()=>Promise<unknown>)=>{await fn();return {confirmed:false};};await r.send('Crie um projeto.');
 for(let i=0;i<2;i++){Array.from(r.w.document.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===(i?'Conferir gravação':'Criar selecionados'))!.click();await tick();}
 assert.equal(seen.length,2);assert.deepEqual(seen[0],seen[1]);assert.doesNotMatch(r.w.document.querySelector('.atena-messages')!.textContent!,/Criação confirmada/);r.cleanup();
});
test('a late answer cannot leak the personal conversation into the professional context',async()=>{
 let finish!:(v:AssistanceResult)=>void;const r=boot({request:()=>new Promise(resolve=>{finish=resolve;})});await r.send('CONTEXTO_PESSOAL_SINTETICO');r.state.scope='profissional';r.refresh();finish(answer('guided_plan',{message:'RESPOSTA_PESSOAL_SINTETICA'}));await tick();
 assert.doesNotMatch(r.w.document.querySelector('.atena-window')!.textContent!,/PESSOAL_SINTETIC/);r.state.scope='pessoal';r.refresh();assert.match(r.w.document.querySelector('.atena-window')!.textContent!,/RESPOSTA_PESSOAL_SINTETICA/);r.cleanup();
});
test('field completion never saves and discards a suggestion after a concurrent human edit',async()=>{
 let finish!:(v:AssistanceResult)=>void;const r=boot({request:body=>{r.calls.push(body);return new Promise(resolve=>{finish=resolve;});}});let mutations=0;r.bridge.runServerAction=async()=>{mutations++;};
 const dialog=r.w.document.querySelector('dialog')!;dialog.open=true;r.w.document.getElementById('dialog-body')!.innerHTML='<form id="projects-editor-form"><label>Nome<input name="name" value="Projeto sintético"></label><label>Objetivo<textarea name="goal"></textarea></label></form>';
 const name=r.w.document.querySelector<HTMLInputElement>('[name=name]')!;name.dispatchEvent(new r.w.FocusEvent('focusout',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,850));assert.equal(r.calls.length,1);
 const goal=r.w.document.querySelector<HTMLTextAreaElement>('[name=goal]')!;goal.value='Texto humano mais recente';goal.dispatchEvent(new r.w.Event('input',{bubbles:true}));finish(answer('form_assist',{suggestions:[{id:'s',field:'goal',value:'Sugestão antiga',reason:'Proposta',references:[]}]}));await tick();
 assert.equal(goal.value,'Texto humano mais recente');assert.equal(r.w.document.querySelector('[data-atena-suggestion]'),null);assert.equal(mutations,0);r.cleanup();
});
test('unavailable Atena makes no automatic request and leaves form controls usable',async()=>{
 const r=boot();r.state.capabilities.automationAvailability.available=false;const dialog=r.w.document.querySelector('dialog')!;dialog.open=true;r.w.document.getElementById('dialog-body')!.innerHTML='<form id="projects-editor-form"><input name="name" value="Projeto sintético"><textarea name="goal">Objetivo manual</textarea><button type="submit">Salvar</button></form>';
 const input=r.w.document.querySelector<HTMLInputElement>('[name=name]')!;input.dispatchEvent(new r.w.FocusEvent('focusout',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,850));assert.equal(r.calls.length,0);assert.equal(input.disabled,false);assert.equal(r.w.document.querySelector<HTMLButtonElement>('#projects-editor-form button')!.disabled,false);r.cleanup();
});
test('saved project gets a typed next step only after receipt and opens only on click',async()=>{
 const r=boot({request:async body=>{r.calls.push(body);return answer('form_assist',{nextSteps:[{id:'next',intent:'open_project',target:{kind:'project',id:'project-fixture',version:1},label:'Revisar a estrutura',reason:'Confira o objetivo salvo.'}]});}});
 const dialog=r.w.document.querySelector('dialog')!;dialog.open=true;r.w.document.getElementById('dialog-body')!.innerHTML='<form id="projects-editor-form"><input name="name" value="Projeto sintético"><textarea name="goal">Resultado concreto</textarea></form>';
 const form=r.w.document.querySelector<HTMLFormElement>('#projects-editor-form')!;form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(r.calls.length,0);r.rows.push({id:'project-fixture',kind:'project',scope:'pessoal',area:'pessoal',version:1,deleted:false,data:{name:'Projeto sintético',goal:'Resultado concreto'}});dialog.open=false;form.remove();
 r.w.dispatchEvent(new r.w.CustomEvent('gn:committed',{detail:{scope:'pessoal',operationId:'operation-fixture',changed:[{id:'project-fixture',kind:'project',version:1,deleted:false}]}}));await tick();assert.equal(r.calls.length,1);assert.equal(r.calls[0].trigger,'saved');assert.equal(r.calls[0].committedOperationId,'operation-fixture');assert.deepEqual(r.navigations,[]);
 Array.from(r.w.document.querySelectorAll<HTMLButtonElement>('.atena-journey button')).find(b=>b.textContent==='Abrir')!.click();assert.deepEqual(r.navigations,[['project','project-fixture']]);r.cleanup();
});
test('continuing to type cancels an earlier field-completion timer',async()=>{
 const r=boot();const dialog=r.w.document.querySelector('dialog')!;dialog.open=true;r.w.document.getElementById('dialog-body')!.innerHTML='<form id="projects-editor-form"><input name="name" value="Projeto sintético"><textarea name="goal"></textarea></form>';
 r.w.document.querySelector('[name=name]')!.dispatchEvent(new r.w.FocusEvent('focusout',{bubbles:true}));const goal=r.w.document.querySelector<HTMLTextAreaElement>('[name=goal]')!;goal.value='Ainda escrevendo';goal.dispatchEvent(new r.w.Event('input',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,850));assert.equal(r.calls.length,0);r.cleanup();
});
test('accepting a field does not buy another analysis and resolves its next step through the real receipt',async()=>{
 const r=boot({request:async body=>{r.calls.push(body);assert.equal(body.purpose,'form_assist');return answer('form_assist',{suggestions:[{id:'goal',field:'goal',value:'Objetivo sugerido',reason:'Resultado observável.',references:[]}],nextSteps:[{id:'next',intent:'open_project',target:{kind:'current_form',id:(body as any).form.instanceId,version:null},label:'Conferir projeto',reason:'Revisar a estrutura salva.'}]});}});
 const dialog=r.w.document.querySelector('dialog')!;dialog.open=true;r.w.document.getElementById('dialog-body')!.innerHTML='<form id="projects-editor-form"><input name="name" value="Projeto sintético"><label>Objetivo<textarea name="goal"></textarea></label></form>';
 const form=r.w.document.querySelector<HTMLFormElement>('#projects-editor-form')!;form.querySelector('[name=name]')!.dispatchEvent(new r.w.FocusEvent('focusout',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,850));
 Array.from(form.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='Usar')!.click();assert.equal(form.querySelector<HTMLTextAreaElement>('[name=goal]')!.value,'Objetivo sugerido');await new Promise(resolve=>setTimeout(resolve,850));assert.equal(r.calls.length,1);
 form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));r.rows.push({id:'created-fixture',kind:'project',scope:'pessoal',version:1,deleted:false,data:{name:'Projeto sintético',goal:'Objetivo sugerido'}});form.remove();dialog.open=false;
 r.w.dispatchEvent(new r.w.CustomEvent('gn:committed',{detail:{scope:'pessoal',operationId:'fixture-op',changed:[{kind:'project',id:'created-fixture',version:1,deleted:false}]}}));await tick();assert.equal(r.calls.length,1);assert.equal(r.navigations.length,0);assert.equal(r.w.document.querySelector<HTMLElement>('.atena-journey')!.hidden,false);
 Array.from(r.w.document.querySelectorAll<HTMLButtonElement>('.atena-journey button')).find(b=>b.textContent==='Abrir')!.click();assert.deepEqual(r.navigations,[['project','created-fixture']]);r.cleanup();
});
test('closing a dialog cancels a queued draft analysis even when its form remains connected',async()=>{
 const r=boot(),dialog=r.w.document.querySelector('dialog')!;dialog.open=true;r.w.document.getElementById('dialog-body')!.innerHTML='<form id="projects-editor-form"><input name="name" value="Projeto sintético"></form>';r.w.document.querySelector('[name=name]')!.dispatchEvent(new r.w.FocusEvent('focusout',{bubbles:true}));dialog.open=false;dialog.dispatchEvent(new r.w.Event('close'));await new Promise(resolve=>setTimeout(resolve,850));assert.equal(r.calls.length,0);r.cleanup();
});
test('lost apply receipt can be reconciled with a frozen selection after proposal expiry',async()=>{
 const response=answer('guided_plan',{plan:[{id:'p',kind:'project',name:'Projeto sintético',goal:'Objetivo',description:null,criteria:null,project:null,section:null,subject:null,reason:'Pedido',references:[]}]});let attempts=0;const selections:any[]=[];
 const r=boot({request:async()=>response,apply:async(job,ids)=>{attempts++;selections.push([job,ids]);return {status:'applied',created:[{kind:'project',id:'confirmed-project',version:1}]};}});
 r.bridge.runServerAction=async(fn:()=>Promise<any>)=>{const result=await fn();return attempts===1?{confirmed:false}:{confirmed:true,result};};await r.send('Crie o projeto.');Array.from(r.w.document.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='Criar selecionados')!.click();await tick();
 response.proposal!.expiresAt=new Date(Date.now()-1000).toISOString();r.plugin.open();assert.equal(r.w.document.querySelector<HTMLButtonElement>('.atena-compose button[type=submit]')!.disabled,true);Array.from(r.w.document.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='Conferir gravação')!.click();await tick();assert.equal(attempts,2);assert.deepEqual(selections[0],selections[1]);assert.match(r.w.document.querySelector('.atena-messages')!.textContent!,/Criação confirmada: 1/);r.cleanup();
});
test('persisted plan history provides undo after reopening without exposing another scope',async()=>{
 let undoId='';const r=boot({history:async()=>({jobs:[{id:'personal-job',scope:'pessoal',status:'applied',createdAt:new Date().toISOString(),created:[{kind:'project',id:'p',version:1}],canUndo:true},{id:'work-secret-job',scope:'profissional',status:'applied',createdAt:new Date().toISOString(),created:[{kind:'project',id:'w',version:1},{kind:'task',id:'wt',version:1}],canUndo:true}]}),undo:async id=>{undoId=id;return {status:'undone'};}});r.plugin.open();await tick();const history=r.w.document.querySelector('details')!;assert.match(history.textContent!,/1 registro/);assert.doesNotMatch(history.textContent!,/2 registro/);history.querySelector<HTMLButtonElement>('button')!.click();await tick();assert.equal(undoId,'personal-job');assert.match(r.w.document.querySelector('.atena-messages')!.textContent!,/foram desfeitas/);r.cleanup();
});

function projectForm(r:ReturnType<typeof boot>){const dialog=r.w.document.querySelector('dialog')!;dialog.open=true;r.w.document.getElementById('dialog-body')!.innerHTML='<form id="projects-editor-form"><label>Nome<input name="name" value="Projeto sintético"></label><details><summary>Detalhes</summary><label>Objetivo<textarea name="goal"></textarea></label></details></form>';return r.w.document.querySelector<HTMLFormElement>('#projects-editor-form')!;}
async function advance(t:any,ms:number){t.mock.timers.tick(ms);for(let i=0;i<12;i++)await Promise.resolve();t.mock.timers.tick(0);for(let i=0;i<12;i++)await Promise.resolve();}
function clock(t:any){t.mock.timers.enable({apis:['setTimeout','Date'],now:new Date('2030-04-05T12:00:00Z')});}

test('typing without blur gets assistance, changed contexts continue after three analyses and whitespace uses cache',async t=>{
 clock(t);const r=boot(),form=projectForm(r),name=form.querySelector<HTMLInputElement>('[name=name]')!;
 for(let i=0;i<5;i++){name.value='Projeto sintético '+i;name.dispatchEvent(new r.w.Event('input',{bubbles:true}));await advance(t,i?11000:1400);assert.equal(r.calls.length,i+1);}
 name.value='  Projeto   sintético 4  ';name.dispatchEvent(new r.w.Event('input',{bubbles:true}));await advance(t,1400);assert.equal(r.calls.length,5);assert.equal(name.value,'  Projeto   sintético 4  ');r.cleanup();
});

test('latest completed edit waits through cooldown and in-flight analysis instead of being lost',async t=>{
 clock(t);let finish!:(value:AssistanceResult)=>void;const r=boot({request:body=>{r.calls.push(body);if(r.calls.length===1)return new Promise(resolve=>{finish=resolve;});return Promise.resolve(answer('form_assist'));}}),form=projectForm(r),name=form.querySelector<HTMLInputElement>('[name=name]')!;
 name.dispatchEvent(new r.w.FocusEvent('focusout',{bubbles:true}));await advance(t,800);assert.equal(r.calls.length,1);name.value='Última intenção humana';name.dispatchEvent(new r.w.Event('input',{bubbles:true}));name.dispatchEvent(new r.w.FocusEvent('focusout',{bubbles:true}));await advance(t,800);finish(answer('form_assist',{suggestions:[{id:'old',field:'name',value:'Nome antigo',reason:'Antigo',references:[]}]}));await advance(t,0);assert.equal(form.querySelector('[data-atena-suggestion]'),null);await advance(t,10200);assert.equal(r.calls.length,2);assert.equal(r.calls[1].form.fields.name,'Última intenção humana');r.cleanup();
});

test('network failure can be explicitly checked with the same request identity and does not consume a session allowance',async t=>{
 clock(t);let fail=true;const r=boot({request:async body=>{r.calls.push(body);if(fail)throw Object.assign(new Error('offline'),{code:'NETWORK'});return answer('form_assist');}}),form=projectForm(r);
 form.querySelector('[name=name]')!.dispatchEvent(new r.w.FocusEvent('focusout',{bubbles:true}));await advance(t,800);assert.equal(r.calls.length,2);assert.equal(r.calls[0].requestId,r.calls[1].requestId);fail=false;form.querySelector<HTMLButtonElement>('.atena-form-status button')!.click();await advance(t,11000);assert.equal(r.calls.length,3);assert.equal(r.calls[2].requestId,r.calls[0].requestId);assert.match(form.querySelector('.atena-form-status')!.textContent!,/Proposta para revisar/);r.cleanup();
});

test('server frequency limit retries after its recoverable window and a cancelled dialog never retries',async t=>{
 clock(t);const r=boot({request:async body=>{r.calls.push(body);return r.calls.length===1?{...answer('form_assist'),proposal:null,status:'rate_limited',retryAfterSeconds:20,rateLimitReason:'hourly_limit'}:answer('form_assist');}}),form=projectForm(r);
 form.querySelector('[name=name]')!.dispatchEvent(new r.w.FocusEvent('focusout',{bubbles:true}));await advance(t,800);await advance(t,19999);assert.equal(r.calls.length,1);await advance(t,1);assert.equal(r.calls.length,2);
 const name=form.querySelector<HTMLInputElement>('[name=name]')!;name.value='Outro contexto';name.dispatchEvent(new r.w.Event('input',{bubbles:true}));const dialog=form.closest('dialog')!;dialog.open=false;dialog.dispatchEvent(new r.w.Event('close'));await advance(t,30000);assert.equal(r.calls.length,2);r.cleanup();
});

test('project suggestions are visible outside collapsed details, suppress identical values and preserve manual fields until acceptance',async t=>{
 clock(t);const r=boot({request:async()=>answer('form_assist',{suggestions:[{id:'same',field:'name',value:'Projeto sintético',reason:'Nome repetido',references:[]},{id:'goal',field:'goal',value:'Resultado específico para revisar',reason:'Preencher resultado ausente',references:[]}]})}),form=projectForm(r),name=form.querySelector<HTMLInputElement>('[name=name]')!;
 name.focus();name.dispatchEvent(new r.w.Event('input',{bubbles:true}));await advance(t,1400);assert.equal(form.querySelector('[data-atena-suggestion="same"]'),null);const card=form.querySelector('[data-atena-suggestion="goal"]')!;assert.ok(card);assert.equal(card.closest('details'),null);assert.equal(form.querySelector('details')!.open,false);assert.equal(r.w.document.activeElement,name);assert.equal(form.querySelector<HTMLTextAreaElement>('[name=goal]')!.value,'');(card.querySelector('button') as HTMLButtonElement).click();assert.equal(form.querySelector<HTMLTextAreaElement>('[name=goal]')!.value,'Resultado específico para revisar');r.cleanup();
});


test('sensitive current fields require existing domain permission or explicit local analysis without enabling history',async t=>{
 clock(t);const r=boot(),dialog=r.w.document.querySelector('dialog')!;dialog.open=true;r.w.document.getElementById('dialog-body')!.innerHTML='<form id="health-record-form"><select name="mood"><option value="bem">Bem</option></select><textarea name="note">Relato voluntário sintético</textarea></form>';
 const form=r.w.document.querySelector<HTMLFormElement>('#health-record-form')!,note=form.querySelector('textarea')!;note.dispatchEvent(new r.w.Event('input',{bubbles:true}));await advance(t,1400);assert.equal(r.calls.length,0);assert.match(form.querySelector('button')!.textContent!,/Analisar este preenchimento/);form.querySelector<HTMLButtonElement>('button')!.click();await advance(t,0);assert.equal(r.calls.length,1);assert.equal(r.calls[0].form.fields.note,'Relato voluntário sintético');assert.deepEqual(r.calls[0].requestedFields,[]);assert.equal(r.state.intelligence.scopes.pessoal.allowHealthContext,undefined);assert.equal(note.value,'Relato voluntário sintético');dialog.open=false;dialog.dispatchEvent(new r.w.Event('close'));assert.equal(form.dataset.atenaConsent,undefined);r.cleanup();
 const allowed=boot();allowed.state.intelligence.scopes.pessoal.allowHealthContext=true;allowed.w.document.querySelector('dialog')!.open=true;allowed.w.document.getElementById('dialog-body')!.innerHTML='<form id="health-record-form"><textarea name="note">Outro relato informado</textarea></form>';allowed.w.document.querySelector('textarea[name=note]')!.dispatchEvent(new allowed.w.Event('input',{bubbles:true}));await advance(t,1400);assert.equal(allowed.calls.length,1);allowed.cleanup();
});


test('dismissed cached suggestions stay dismissed and a scope change removes guidance without discarding the human draft',async t=>{
 clock(t);const r=boot({request:async body=>{r.calls.push(body);return answer('form_assist',{message:'ORIENTAÇÃO_PESSOAL_SINTETICA',suggestions:[{id:'goal',field:'goal',value:'Resultado para revisar',reason:'Resultado ausente',references:[]}]});}}),form=projectForm(r),name=form.querySelector<HTMLInputElement>('[name=name]')!;
 name.dispatchEvent(new r.w.Event('input',{bubbles:true}));await advance(t,1400);Array.from(form.querySelectorAll<HTMLButtonElement>('[data-atena-suggestion] button')).find(b=>b.textContent==='Dispensar')!.click();name.dispatchEvent(new r.w.FocusEvent('focusout',{bubbles:true}));await advance(t,800);assert.equal(r.calls.length,1);assert.equal(form.querySelector('[data-atena-suggestion]'),null);r.state.scope='profissional';r.refresh();assert.doesNotMatch(form.querySelector('.atena-form-status')!.textContent!,/ORIENTAÇÃO_PESSOAL/);assert.equal(name.value,'Projeto sintético');await advance(t,20000);assert.equal(r.calls.length,1);r.cleanup();
});


test('accepting one of two suggestions preserves the remaining field with fresh guards and no implicit call or save',async t=>{
 clock(t);const r=boot({request:async body=>{r.calls.push(body);return answer('form_assist',{suggestions:[{id:'goal',field:'goal',value:'Resultado proposto',reason:'Resultado ausente',references:[]},{id:'criteria',field:'criteria',value:'Critério verificável',reason:'Critério ausente',references:[]}]});}}),form=projectForm(r);const label=r.w.document.createElement('label');label.textContent='Critério';const criteria=r.w.document.createElement('textarea');criteria.name='criteria';label.append(criteria);form.append(label);let saves=0;form.addEventListener('submit',()=>saves++);
 form.querySelector('[name=name]')!.dispatchEvent(new r.w.Event('input',{bubbles:true}));await advance(t,1400);assert.equal(form.querySelectorAll('[data-atena-suggestion]').length,2);form.querySelector<HTMLButtonElement>('[data-atena-suggestion="goal"] button')!.click();assert.equal(form.querySelector<HTMLTextAreaElement>('[name=goal]')!.value,'Resultado proposto');assert.equal(criteria.value,'');assert.ok(form.querySelector('[data-atena-suggestion="criteria"]'));form.querySelector<HTMLButtonElement>('[data-atena-suggestion="criteria"] button')!.click();assert.equal(criteria.value,'Critério verificável');await advance(t,15000);assert.equal(r.calls.length,1);assert.equal(saves,0);r.cleanup();
});


test('a human edit after accepting one suggestion invalidates the rest instead of overwriting it',async t=>{
 clock(t);const r=boot({request:async()=>answer('form_assist',{suggestions:[{id:'goal',field:'goal',value:'Resultado proposto',reason:'Resultado ausente',references:[]},{id:'criteria',field:'criteria',value:'Critério antigo',reason:'Critério ausente',references:[]}]})}),form=projectForm(r);const criteria=r.w.document.createElement('textarea');criteria.name='criteria';form.append(criteria);
 form.querySelector('[name=name]')!.dispatchEvent(new r.w.Event('input',{bubbles:true}));await advance(t,1400);form.querySelector<HTMLButtonElement>('[data-atena-suggestion="goal"] button')!.click();const stale=form.querySelector<HTMLButtonElement>('[data-atena-suggestion="criteria"] button')!;assert.ok(stale);const goal=form.querySelector<HTMLTextAreaElement>('[name=goal]')!;goal.value='Resultado humano mais recente';goal.dispatchEvent(new r.w.Event('input',{bubbles:true}));assert.equal(form.querySelector('[data-atena-suggestion]'),null);stale.click();assert.equal(criteria.value,'');assert.equal(goal.value,'Resultado humano mais recente');r.cleanup();
});

test('inline health forms expose the explicit analysis action before typing without requesting data',async()=>{
 const r=boot();const main=r.w.document.querySelector('main')!;main.innerHTML='<form id="health-record-form"><select name="mood"><option value="bem">Bem</option></select></form>';await tick();assert.match(main.querySelector('button')!.textContent!,/Analisar este preenchimento/);assert.equal(r.calls.length,0);r.cleanup();
});

test('saved continuation failure is explicit and retry keeps the receipt identity without leaking across scopes',async t=>{
 clock(t);let failing=true;const r=boot({request:async body=>{r.calls.push(body);if(failing)throw Object.assign(new Error('Unavailable'),{code:'NETWORK'});return answer('form_assist',{message:'Estrutura suficiente neste momento.'});}}),ids:string[]=[];r.bridge.trackSubmission=(id:string)=>ids.push(id);const form=projectForm(r);form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));form.remove();r.w.document.querySelector('dialog')!.open=false;r.rows.push({kind:'project',id:'saved-project',scope:'pessoal',version:1,deleted:false,data:{name:'Nome normalizado'}});
 const changed=[{kind:'project',id:'saved-project',version:1,deleted:false}];r.w.dispatchEvent(new r.w.CustomEvent('gn:committed',{detail:{scope:'pessoal',operationId:'saved-operation',automatic:false,changed,interactions:[{id:ids[0],changed}]}}));await advance(t,0);assert.equal(r.calls.length,2);const popup=r.w.document.querySelector<HTMLElement>('.atena-journey')!;assert.equal(popup.hidden,false);assert.match(popup.textContent!,/Salvamento confirmado.*Não consegui analisar/);assert.ok(Array.from(popup.querySelectorAll('button')).some(b=>b.textContent==='Conferir próximo passo'));r.state.scope='profissional';r.refresh();assert.equal(popup.hidden,true);r.state.scope='pessoal';r.refresh();assert.equal(popup.hidden,false);assert.equal(r.calls.length,2);
 failing=false;Array.from(popup.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='Conferir próximo passo')!.click();await advance(t,11000);assert.equal(r.calls.length,3);assert.equal(r.calls[2].requestId,r.calls[0].requestId);assert.equal(r.calls[2].committedOperationId,'saved-operation');assert.match(popup.textContent!,/Estrutura suficiente/);r.cleanup();
});

test('an in-flight field answer survives saving and closing, reusing its next step without buying another call',async t=>{
 clock(t);let finish!:(answer:AssistanceResult)=>void;const r=boot({request:body=>{r.calls.push(body);return new Promise(resolve=>finish=resolve);}}),ids:string[]=[];r.bridge.trackSubmission=(id:string)=>ids.push(id);const form=projectForm(r);form.querySelector('[name=name]')!.dispatchEvent(new r.w.Event('input',{bubbles:true}));await advance(t,1400);assert.equal(r.calls.length,1);form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));form.remove();r.w.document.querySelector('dialog')!.open=false;r.rows.push({kind:'project',id:'saved-project',scope:'pessoal',version:1,deleted:false,data:{name:'Projeto sintético'}});const changed=[{kind:'project',id:'saved-project',version:1,deleted:false}];r.w.dispatchEvent(new r.w.CustomEvent('gn:committed',{detail:{scope:'pessoal',operationId:'saved-op',automatic:false,changed,interactions:[{id:ids[0],changed}]}}));assert.match(r.w.document.querySelector('.atena-journey')!.textContent!,/verificando o próximo passo/);
 finish(answer('form_assist',{nextSteps:[{id:'next',intent:'open_project',target:{kind:'current_form',id:r.calls[0].form.instanceId,version:null},label:'Revisar o projeto confirmado',reason:'Confira a estrutura salva.'}]}));await advance(t,500);await advance(t,500);assert.equal(r.calls.length,1);assert.match(r.w.document.querySelector('.atena-journey')!.textContent!,/Revisar o projeto confirmado/);assert.equal(r.navigations.length,0);r.cleanup();
});

test('focused background notice defers the journey without stealing focus, and becomes available after leaving',async t=>{
 clock(t);const r=boot(),form=projectForm(r);form.dispatchEvent(new r.w.Event('submit',{bubbles:true,cancelable:true}));form.remove();r.w.document.querySelector('dialog')!.open=false;const alert=r.w.document.createElement('section');alert.id='proactive-alert';alert.innerHTML='<button>Aviso anterior</button>';r.w.document.body.append(alert);alert.querySelector('button')!.focus();r.rows.push({kind:'project',id:'p',scope:'pessoal',version:1,deleted:false,data:{name:'Projeto sintético'}});r.w.dispatchEvent(new r.w.CustomEvent('gn:committed',{detail:{scope:'pessoal',operationId:'op',changed:[{kind:'project',id:'p',version:1,deleted:false}]}}));await advance(t,0);assert.equal(r.w.document.querySelector<HTMLElement>('.atena-journey')!.hidden,true);assert.equal(r.w.document.activeElement,alert.querySelector('button'));assert.equal(r.w.document.body.dataset.atenaJourneyVisible,'false');alert.querySelector('button')!.blur();await advance(t,0);assert.equal(r.w.document.querySelector<HTMLElement>('.atena-journey')!.hidden,false);assert.equal(r.w.document.body.dataset.atenaJourneyVisible,'true');r.cleanup();
});
