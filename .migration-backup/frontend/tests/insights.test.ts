import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {insightTarget,mountInsights} from '../src/features/notificacoes/insights';
import type {Entity} from '../src/data/types';
const row=(kind='project',id='p1',data={}):Entity=>({kind,id,data,area:'pessoal',scope:'pessoal',version:2,deleted:false,updatedAt:'2030-01-01'});
const policy=()=>({enabled:true,scopes:{pessoal:{enabled:true,allowedSourceIds:[],allowFinanceContext:false,allowHealthContext:false}}});
function notice(entity:Entity,subsystem='projects'){const primary={kind:entity.kind,id:entity.id,version:entity.version};return {id:'n1',origin:'Atena',area:'pessoal',title:'Atena · próximo passo',read:false,insight:{version:1,subsystem,primary,references:[primary]}};}
test('insight requires current authorized references and never crosses scope',()=>{
 const e=row(),n=notice(e),p=policy();assert.equal(insightTarget(n,[e],'pessoal',p),e);
 assert.equal(insightTarget(n,[{...e,version:3}],'pessoal',p),undefined);
 assert.equal(insightTarget(n,[e],'profissional',p),undefined);
 assert.equal(insightTarget({...n,insight:{...n.insight,primary:{kind:'project',id:'other',version:2}}},[e],'pessoal',p),undefined);
 for(const patch of [{deleted:true},{data:{archived:true}},{data:{lifecycle:'arquivado'}}])assert.equal(insightTarget(n,[{...e,...patch}],'pessoal',p),undefined);
});
test('a related origin opens its exact module and missing or archived parents never mark the notice read',()=>{
 const dom=new JSDOM('<body></body>');Object.assign(globalThis,{document:dom.window.document});const project=row('project','p1'),relation=row('project_relation','rel',{from:'p1',to:'p2'}),follow=row('followup','follow'),day=row('day_context','day_context:pessoal'),opened:any[]=[];
 const ctx:any={state:{scope:'pessoal',intelligence:policy(),notifications:[]},plugins:{tasksSystem:{openDayContext:()=>opened.push(['day'])}},actions:{'follow-detail':(el:any)=>opened.push(['follow',el.dataset.id])},openProject:(...args:any[])=>opened.push(args),notify(){}};const entities=[project,relation,follow,day],plugin=mountInsights(ctx,{readConfirmed:()=>({entities}),check(){}});
 assert.equal(plugin.open(notice(relation)),true);assert.deepEqual(opened[0],['p1','dependencias']);assert.equal(plugin.open(notice(follow,'tasks')),true);assert.deepEqual(opened[1],['follow','follow']);assert.equal(plugin.open(notice(day,'tasks')),true);assert.deepEqual(opened[2],['day']);project.data.archived=true;const invalid=notice(relation);assert.equal(plugin.open(invalid),false);assert.equal(invalid.read,false);dom.window.close();
});
test('financial, health and knowledge notices disappear when permission is withdrawn',()=>{
 for(const [kind,subsystem,flag]of [['finance_obligation','finance','allowFinanceContext'],['health_record','health','allowHealthContext']] as const){const e=row(kind),n=notice(e,subsystem),p=policy();assert.equal(insightTarget(n,[e],'pessoal',p),undefined);p.scopes.pessoal[flag]=true;assert.equal(insightTarget(n,[e],'pessoal',p),e);p.scopes.pessoal[flag]=false;assert.equal(insightTarget(n,[e],'pessoal',p),undefined);}
 const e=row('source'),n=notice(e,'knowledge'),p=policy();assert.equal(insightTarget(n,[e],'pessoal',p),undefined);
 const care=row('task','care',{area:'saude'});assert.equal(insightTarget(notice(care,'health'),[care],'pessoal',p),care);
});

test('complete app reading authorizes current-scope notices but revocation restores selective restrictions',()=>{
 const p={...policy(),contextAccess:'all_app'};
 for(const [kind,subsystem,data] of [['finance_obligation','finance',{}],['health_checkin','health',{}],['source','knowledge',{}],['source','knowledge',{sensitivity:'medical'}]] as const){
  const e=row(kind,kind,data),n=notice(e,subsystem);assert.equal(insightTarget(n,[e],'pessoal',p),e);
  assert.equal(insightTarget(n,[{...e,scope:'profissional',area:'profissional'}],'pessoal',p),undefined);
  assert.equal(insightTarget(n,[{...e,version:e.version+1}],'pessoal',p),undefined);
  assert.equal(insightTarget(n,[e],'pessoal',{...p,contextAccess:'selected'}),undefined);
  assert.equal(insightTarget(n,[e],'pessoal',{...p,enabled:false}),undefined);
 }
 const work={...row('finance_obligation'),scope:'profissional' as const,area:'profissional'},n={...notice(work,'finance'),area:'profissional'};
 assert.equal(insightTarget(n,[work],'profissional',{...p,scopes:{...p.scopes,profissional:{...p.scopes.pessoal,enabled:false}}}),undefined);
});
test('opening a project insight uses its exact entity and preserves active edits',()=>{
 const dom=new JSDOM('<body></body>');Object.assign(globalThis,{document:dom.window.document});
 const e=row(),n=notice(e),opened:string[]=[],messages:string[]=[],ctx:any={state:{scope:'pessoal',intelligence:policy(),notifications:[n]},plugins:{},actions:{},openProject:(id:string)=>opened.push(id),notify:(m:string)=>messages.push(m)};
 const bridge={hasProtectedWork:true,readConfirmed:()=>({entities:[e]}),check(){}};const plugin=mountInsights(ctx,bridge);
 assert.equal(plugin.open(n),false);assert.equal(n.read,false);assert.deepEqual(opened,[]);
 bridge.hasProtectedWork=false;assert.equal(plugin.open(n),true);assert.deepEqual(opened,['p1']);assert.equal(n.read,true);
 e.version++;assert.equal(plugin.open(n),false);assert.equal(opened.length,1);dom.window.close();
});

test('financial insight opens the cited account or budget period instead of another workspace context',()=>{
 const dom=new JSDOM('<body></body>');Object.assign(globalThis,{document:dom.window.document});
 const account=row('finance_account','account-2'),budget=row('finance_budget','budget-2',{month:'2030-03',currency:'EUR'}),p=policy();p.scopes.pessoal.allowFinanceContext=true;
 const ctx:any={state:{scope:'pessoal',intelligence:p,notifications:[],financePlanning:{month:'2030-01',currency:'USD'}},plugins:{},actions:{},notify(){},navigate(route:string){assert.equal(route,'financas');}};
 const plugin=mountInsights(ctx,{readConfirmed:()=>({entities:[account,budget]}),check(){}});
 assert.equal(plugin.open(notice(account,'finance')),true);assert.equal(ctx.state.financeTab,'account-statement');assert.equal(ctx.state.financeAccountId,'account-2');
 assert.equal(plugin.open(notice(budget,'finance')),true);assert.equal(ctx.state.financeTab,'planning');assert.equal(ctx.state.financePlanning.month,'2030-03');assert.equal(ctx.state.financePlanning.currency,'EUR');dom.window.close();
});

test('consultative notices share popup, snooze and dismissal without pretending to be task deadlines',()=>{
 const dom=new JSDOM('<span id="notification-count"></span><dialog id="dialog"></dialog>',{runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window;w.setInterval=(()=>0) as any;
 w.eval(readFileSync(new URL('../src/runtime/alerts.js',import.meta.url),'utf8'));
 const n:any={...notice(row()),automatic:false,urgent:false,body:'Defina um critério verificável.',reason:'O projeto ainda não tem critério.',createdAt:Date.now(),availableAt:Date.now()},state:any={scope:'pessoal',route:'projetos',demoState:'normal',tasks:[],notifications:[n],alertPreferences:{popups:true,silent:false,sound:false,urgentMinutes:60}};let opened=0;
 const ctx:any={state,TODAY:'2030-01-01',$:(id:string)=>w.document.getElementById(id),escape:(x:any)=>String(x??''),heading:()=>'',button:(label:string,action:string,_primary:boolean,extra:string)=>`<button data-action="${action}" ${extra}>${label}</button>`,render(){},navigate(){},notify(){},actions:{},inScope:()=>true,taskFor:()=>undefined,automationAllowed:()=>false,mutationActions:new Set(),plugins:{insights:{available:()=>true,open:()=>{opened++;return true;},logoUrl:'/logo.png'}}};
 const plugin=(w as any).GNAlertsInstall(ctx);w.document.body.dataset.atenaJourneyVisible='true';plugin.onRender();const host=w.document.getElementById('proactive-alert')!;assert.equal(host.hidden,true);assert.equal(n.read,false);
 w.document.body.dataset.atenaJourneyVisible='false';w.document.dispatchEvent(new w.Event('gn:atena-journey'));assert.equal(host.hidden,false);assert.match(host.textContent!,/Abrir origem/);assert.equal(n.resolved,undefined);assert.equal(host.querySelector('img')?.getAttribute('alt'),'Atena');
 w.document.body.dataset.atenaJourneyVisible='true';w.document.dispatchEvent(new w.Event('gn:atena-journey'));assert.equal(host.hidden,true);w.document.body.dataset.atenaJourneyVisible='false';w.document.dispatchEvent(new w.Event('gn:atena-journey'));assert.equal(host.hidden,false);
 ctx.actions['alarm-open']({dataset:{id:'n1'}});assert.equal(opened,1);assert.equal(host.hidden,true);plugin.onRender();assert.equal(host.hidden,true);
 ctx.actions['alarm-snooze']({dataset:{id:'n1'}});assert.ok(n.availableAt>Date.now());assert.equal(n.insight.primary.id,'p1');assert.equal(n.presentation,1);
 ctx.actions['alarm-dismiss']({dataset:{id:'n1'}});assert.equal(n.dismissed,true);assert.equal(n.read,true);dom.window.close();
});
