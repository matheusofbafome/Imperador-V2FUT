import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountAssistance} from '../src/features/assistencia';
import type {AssistanceResult,AssistanceHistory,ConversationTurn,Transport} from '../src/features/assistencia/types';
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const id=(n:number)=>`aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12,'0')}`;
const response=(n:number,message:string,questions:string[]=[],status='no_suggestions'):AssistanceResult=>({jobId:id(n),purpose:'guided_plan',status,requestHash:'synthetic',proposal:{version:1,purpose:'guided_plan',message,suggestions:[],nextSteps:[],plan:[],questions,expiresAt:new Date(Date.now()+300000).toISOString()},replayed:false});
const turn=(n:number,request:string|null,message:string,contextUsable=true):ConversationTurn=>({jobId:id(n),request,message,questions:[],createdAt:new Date().toISOString(),contextUsable});
function boot(overrides:Partial<Transport>={}){
 const dom=new JSDOM('<main></main>',{url:'https://fixture.test'}),w=dom.window;
 Object.assign(globalThis,{window:w,document:w.document,HTMLElement:w.HTMLElement,HTMLInputElement:w.HTMLInputElement,HTMLSelectElement:w.HTMLSelectElement,HTMLTextAreaElement:w.HTMLTextAreaElement,Event:w.Event,CustomEvent:w.CustomEvent,MutationObserver:w.MutationObserver});
 const calls:any[]=[],state:any={scope:'pessoal',route:'dashboard',intelligence:{enabled:true,scopes:{pessoal:{enabled:true},profissional:{enabled:false}}},intelligenceStatus:{configured:true,enabled:true,state:'ready'},capabilities:{automationAvailability:{available:true,validUntil:new Date(Date.now()+180000).toISOString(),scopes:{pessoal:{available:true},profissional:{available:false}}}}};
 const ctx:any={state,renderHooks:[],plugins:{},actions:{},notify(){}};
 const transport:Transport={request:async request=>{calls.push(request);return response(calls.length,'Resposta sintética.');},result:async()=>response(1,'Resposta'),apply:async()=>({status:'applied'}),dismiss:async()=>({status:'cancelled'}),history:async()=>({jobs:[],conversations:[]}),...overrides};
 const plugin=mountAssistance(ctx,{readConfirmed:()=>({entities:[]}),hasProtectedWork:false},transport,'/synthetic-logo.png');
 function type(text:string){const input=w.document.querySelector<HTMLTextAreaElement>('#atena-request')!;input.value=text;input.dispatchEvent(new w.Event('input',{bubbles:true}));}
 async function send(text:string){plugin.open();type(text);w.document.querySelector('form#atena-conversation')!.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();}
 function action(text:string){Array.from(w.document.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===text)!.click();}
 return {dom,w,ctx,state,calls,transport,plugin,type,send,action,refresh:()=>ctx.renderHooks.forEach((fn:()=>void)=>fn()),text:()=>w.document.querySelector('.atena-messages')!.textContent!,draft:()=>w.document.querySelector<HTMLTextAreaElement>('#atena-request')!.value,cleanup(){plugin.dispose();dom.window.close();}};
}
test('panorama → sim, com o que tem → esses dois sends confirmed turn IDs rather than losing or concatenating dialogue',async()=>{
 const r=boot();r.transport.request=async request=>{r.calls.push(structuredClone(request));return response(r.calls.length,['Posso analisar os projetos Jardim e Inglês.','Vou comparar esses dois projetos.','Jardim e Inglês: panorama do contexto confirmado.'][r.calls.length-1]);};
 try{await r.send('Faça um panorama do que tenho.');await r.send('sim, com o que tem');await r.send('esses dois');assert.deepEqual(r.calls.map(c=>c.previousJobIds),[[],[id(1)],[id(1),id(2)]]);assert.deepEqual(r.calls.map(c=>c.request),['Faça um panorama do que tenho.','sim, com o que tem','esses dois']);assert.ok(r.calls.every(c=>!('messages'in c)&&!('history'in c)));assert.match(r.text(),/Jardim e Inglês: panorama/);}finally{r.cleanup();}
});
test('reload restores analytical conversation without a created plan before sending an elliptical reply',async()=>{
 let resolve!:(h:AssistanceHistory)=>void;const r=boot({history:()=>new Promise(done=>resolve=done)});
 try{await r.send('esses dois');assert.equal(r.calls.length,0);assert.equal(r.draft(),'esses dois');resolve({jobs:[],conversations:[{scope:'pessoal',turns:[turn(1,'Faça um panorama.','Conheço Jardim e Inglês.'),turn(2,'sim, com o que tem','Vou comparar os dois.')]}]});await tick();assert.equal(r.calls[0].request,'esses dois');assert.deepEqual(r.calls[0].previousJobIds,[id(1),id(2)]);assert.match(r.text(),/Conheço Jardim e Inglês/);assert.match(r.text(),/sim, com o que tem/);assert.equal(r.w.localStorage.length,0);}finally{r.cleanup();}
});
test('typing during history recovery preserves the draft and does not send an older captured message',async()=>{
 let resolve!:(h:AssistanceHistory)=>void;const r=boot({history:()=>new Promise(done=>resolve=done)});
 try{await r.send('mensagem inicial');r.type('mensagem humana ainda sendo escrita');resolve({jobs:[],conversations:[{scope:'pessoal',turns:[turn(1,null,'Resposta antiga sem pedido legado.')]}]});await tick();assert.equal(r.calls.length,0);assert.equal(r.draft(),'mensagem humana ainda sendo escrita');assert.match(r.text(),/Resposta antiga sem pedido legado/);await r.send('mensagem humana ainda sendo escrita');assert.equal(r.calls[0].request,'mensagem humana ainda sendo escrita');assert.deepEqual(r.calls[0].previousJobIds,[id(1)]);}finally{r.cleanup();}
});
test('history failure preserves the draft and requires successful recovery or an explicit new conversation',async()=>{
 let failed=true;const r=boot({history:async()=>{if(failed)throw Error('read failed');return {jobs:[],conversations:[{scope:'pessoal',turns:[turn(1,'Pedido salvo','Resposta salva')]}]};}});
 try{await r.send('retome isso');assert.equal(r.calls.length,0);assert.equal(r.draft(),'retome isso');assert.match(r.w.document.querySelector('.atena-status')!.textContent!,/recuperar a conversa anterior/);failed=false;await r.send('retome isso');assert.deepEqual(r.calls[0].previousJobIds,[id(1)]);}finally{r.cleanup();}
});
test('new conversation remains separate even if a prior history request resolves afterwards',async()=>{
 let resolve!:(h:AssistanceHistory)=>void;const r=boot({history:()=>new Promise(done=>resolve=done)});
 try{r.plugin.open();r.action('Nova conversa');resolve({jobs:[],conversations:[{scope:'pessoal',turns:[turn(1,'PEDIDO_ANTIGO','RESPOSTA_ANTIGA')]}]});await tick();assert.doesNotMatch(r.text(),/ANTIGO|ANTIGA/);await r.send('Um novo assunto');assert.deepEqual(r.calls[0].previousJobIds,[]);}finally{r.cleanup();}
});
test('history stays scoped, skips unusable IDs and retains at most eight confirmed turns without rendering markup',async()=>{
 const turns=Array.from({length:11},(_,n)=>turn(n+1,`Pedido ${n}`,'<img src=x onerror=alert(1)>',n!==10));
 const r=boot({history:async()=>({jobs:[],conversations:[{scope:'pessoal',turns},{scope:'profissional',turns:[turn(20,'WORK_PRIVATE','WORK_RESPONSE')]}]})});
 try{r.plugin.open();await tick();assert.doesNotMatch(r.text(),/WORK_PRIVATE|WORK_RESPONSE/);assert.equal(r.w.document.querySelector('.atena-messages img'),null);await r.send('continue');assert.deepEqual(r.calls[0].previousJobIds,Array.from({length:8},(_,n)=>id(n+3)));r.state.scope='profissional';r.state.intelligence.contextAccess='all_app';r.refresh();assert.match(r.text(),/WORK_RESPONSE/);await r.send('prossiga no trabalho');assert.deepEqual(r.calls[1].previousJobIds,[id(20)]);assert.equal(r.calls[1].scope,'profissional');assert.equal(r.state.intelligence.scopes.profissional.enabled,false);}finally{r.cleanup();}
});
test('network retry preserves the conversation chain and failed attempts are never added as confirmed context',async()=>{
 const r=boot();let fail=false;const seen:any[]=[];r.transport.request=async request=>{seen.push(structuredClone(request));if(fail)throw {code:'NETWORK'};return response(seen.length,'Resposta confirmada');};
 try{await r.send('Panorama');fail=true;await r.send('esses dois');assert.equal(seen.length,3);assert.deepEqual(seen[1],seen[2]);assert.deepEqual(seen[1].previousJobIds,[id(1)]);fail=false;r.action('Consultar a mesma análise');await tick();assert.deepEqual(seen[3],seen[1]);await r.send('continue');assert.deepEqual(seen[4].previousJobIds,[id(1),id(4)]);}finally{r.cleanup();}
});
test('a frequency pause between turns preserves the exact message and chain until an explicit retry',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2030-04-05T12:00:00Z')});
 const r=boot();let limited=false;r.transport.request=async request=>{r.calls.push(structuredClone(request));return limited?{...response(2,''),jobId:null,proposal:null,status:'rate_limited',retryAfterSeconds:10}:response(r.calls.length,'Resposta válida');};
 try{await r.send('Panorama');limited=true;await r.send('sim, com o que tem');r.action('Consultar a mesma análise');await tick();assert.equal(r.calls.length,2);assert.match(r.w.document.querySelector('.atena-status')!.textContent!,/Aguarde 10 segundos/);limited=false;t.mock.timers.tick(10000);r.action('Consultar a mesma análise');await tick();assert.deepEqual(r.calls[2],r.calls[1]);assert.deepEqual(r.calls[2].previousJobIds,[id(1)]);assert.equal(r.calls[2].request,'sim, com o que tem');}finally{r.cleanup();}
});
test('revoked or expired context asks for a new conversation without silently resending old messages',async()=>{
 const r=boot();let stale=false;r.transport.request=async request=>{r.calls.push(structuredClone(request));if(stale)throw {code:'STALE_CONVERSATION'};return response(r.calls.length,'Panorama longo. '.repeat(145));};
 try{await r.send('Panorama');assert.match(r.text(),new RegExp('Panorama longo\\. '.repeat(100)));stale=true;await r.send('esses dois');assert.match(r.text(),/contexto desta conversa mudou ou expirou/);assert.equal(r.calls.length,2);r.action('Nova conversa');stale=false;await r.send('Analise o contexto atual');assert.deepEqual(r.calls[2].previousJobIds,[]);assert.equal(r.calls[2].request,'Analise o contexto atual');}finally{r.cleanup();}
});
