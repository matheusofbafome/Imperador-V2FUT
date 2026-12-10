import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {createEmptyState,hydrate,snapshot} from '../src/data/adapter';
const source=readFileSync(new URL('../src/runtime/alerts.js',import.meta.url),'utf8');
const day='2030-04-05',start=Date.parse(day+'T10:00:00Z');
const notice=(patch:Record<string,any>={})=>({id:'notice-a',area:'pessoal',origin:'Atena',automatic:false,urgent:false,title:'Conferir a próxima etapa',body:'Uma orientação sintética.',reason:'Uma orientação sintética.',read:false,dismissed:false,resolved:false,createdAt:start-1000,availableAt:start-1000,insight:{version:1,primary:{kind:'project',id:'project-a',version:1},references:[{kind:'project',id:'project-a',version:1}]},...patch});
function boot(notifications:any[],at=start){
 const dom=new JSDOM('<body><span id="notification-count"></span><dialog id="dialog"></dialog></body>',{runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;let now=at,persists=0;
 w.Date.now=()=>now;w.setInterval=(()=>0) as any;w.eval(source);
 const state:any={...createEmptyState(day),notifications},ctx:any={state,TODAY:day,$:(id:string)=>w.document.getElementById(id),escape:(v:any)=>String(v??''),heading:()=>'',button:(label:string,action:string,_p:boolean,extra='')=>`<button data-action="${action}" ${extra}>${label}</button>`,render(){},navigate(){},notify(){},actions:{},inScope:(n:any)=>(n.area==='profissional'?'profissional':'pessoal')===state.scope,taskFor:(id:string)=>state.tasks.find((t:any)=>t.id===id),automationAllowed:()=>false,mutationActions:new Set(),plugins:{insights:{available:(n:any)=>!n.unavailable,open:(n:any)=>{n.read=true;return true;},persist:()=>{persists++;}}}};
 const alerts=(w as any).GNAlertsInstall(ctx),host=w.document.getElementById('proactive-alert') as HTMLElement;
 return{dom,w,state,ctx,alerts,host,get persists(){return persists;},tick(ms=0){now+=ms;alerts.onRender();},saved(){const entities=snapshot(state,[]).map(e=>({...e,version:1,deleted:false,updatedAt:new Date(now).toISOString()}));return hydrate({schemaVersion:1,revision:1,serverTime:new Date(now).toISOString(),entities,capabilities:{} as any},day).state.notifications;},close:()=>dom.window.close()};
}
test('presentation receipt survives serialization and reload without marking the notice read',()=>{
 const r=boot([notice()]);r.tick();assert.equal(r.host.hidden,false);assert.equal(r.state.notifications[0].read,false);assert.equal(r.state.notifications[0].lastPresentedVersion,0);assert.equal(r.persists,1);r.ctx.actions['alarm-close']();r.state.route='financas';r.tick();assert.equal(r.host.hidden,true);
 const again=boot(r.saved());again.tick();assert.equal(again.host.hidden,true);assert.equal(again.state.notifications[0].read,false);r.close();again.close();
});
test('explicit snooze permits exactly one new presentation at its persisted time, then dismissal wins',()=>{
 const r=boot([notice()]);r.tick();r.ctx.actions['alarm-snooze']({dataset:{id:'notice-a'}});assert.equal(r.state.notifications[0].presentation,1);assert.equal(r.state.notifications[0].lastPresentedVersion,0);assert.equal(r.state.notifications[0].insight.primary.id,'project-a');
 const next=boot(r.saved());next.tick(599999);assert.equal(next.host.hidden,true);next.tick(1);assert.equal(next.host.hidden,false);assert.equal(next.state.notifications[0].lastPresentedVersion,1);
 const after=boot(next.saved(),start+600001);after.tick();assert.equal(after.host.hidden,true);next.ctx.actions['alarm-dismiss']({dataset:{id:'notice-a'}});const dismissed=boot(next.saved(),start+1200000);dismissed.tick();assert.equal(dismissed.host.hidden,true);for(const x of[r,next,after,dismissed])x.close();
});
test('legacy read notices do not replay; a future legacy snooze still matures once',()=>{
 const r=boot([notice({read:true}),notice({id:'old-dismissed',read:true,dismissed:true}),notice({id:'pending-snooze',read:true,presentation:2,availableAt:start+500})]);r.tick();assert.equal(r.host.hidden,true);assert.equal(r.state.notifications[0].lastPresentedVersion,0);assert.equal(r.state.notifications[2].lastPresentedVersion,1);r.tick(500);assert.equal(r.host.hidden,false);assert.equal(r.state.notifications[2].lastPresentedVersion,2);r.close();
});
test('central does not duplicate a reason and marking visible notices read does not touch hidden permission or scope',()=>{
 const r=boot([notice(),notice({id:'other-scope',area:'profissional'}),notice({id:'revoked-source',unavailable:true})]);r.state.noteFilter='todas';const html=r.alerts.pages.notificacoes();assert.equal(html.split('Uma orientação sintética.').length-1,1);r.ctx.actions['read-notifications']();assert.equal(r.state.notifications[0].read,true);assert.equal(r.state.notifications[1].read,false);assert.equal(r.state.notifications[2].read,false);r.tick();assert.equal(r.host.hidden,true);r.close();
});
test('unavailable source, concurrent dismissal and current draft suppress presentation without moving focus',()=>{
 const r=boot([notice()]);const input=r.w.document.createElement('input');r.w.document.body.append(input);input.value='Rascunho preservado';input.focus();r.tick();assert.equal(r.w.document.activeElement,input);r.state.notifications[0].unavailable=true;r.tick();assert.equal(r.host.hidden,true);assert.equal(input.value,'Rascunho preservado');r.close();
});
