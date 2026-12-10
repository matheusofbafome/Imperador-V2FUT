import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {createEmptyState,snapshot,hydrate,diff,reconcileInPlace} from '../src/data/adapter';
import {createCoordinator} from '../src/coordinator';
import {ApiFailure} from '../src/api';
import type {Bootstrap,Command} from '../src/data/types';
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
function setup(){
 const dom=new JSDOM('<main></main>',{url:'https://synthetic.test',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window as any;
 Object.assign(globalThis,{window:w,document:w.document});Object.defineProperty(globalThis,'navigator',{value:w.navigator,configurable:true});w.setInterval=()=>0;
 const base=fileURLToPath(new URL('../src/runtime/',import.meta.url));for(const path of ['planning-domain.js','tasks/domain.js','tasks/automation.js'])w.eval(readFileSync(base+path,'utf8'));
 const state=createEmptyState('2030-04-05'),projects=[{id:'project-fixture',name:'Projeto sintético',area:'pessoal',lifecycle:'ativo',goal:'Preparar prática',sourceRefs:[]}];state.tasks.push({id:'atena:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:t1',title:'Prática sintética',area:'pessoal',project:'project-fixture',status:'a_fazer',estimate:25});
 const entities=snapshot(state,projects).map(e=>({...e,version:1,deleted:false,updatedAt:'2030-04-05T12:00:00Z'}));
 // Legacy snapshots copied the same global counter into both scopes.
 for(const row of entities.filter(e=>e.kind==='automation'))row.data.sequence=100;
 const now=Date.now(),initial:Bootstrap={schemaVersion:1,revision:1,serverTime:'2030-04-05T12:00:00Z',entities,capabilities:{private:true,openai:true,automationAvailability:{available:true,reason:'ready',checkedAt:new Date(now).toISOString(),validUntil:new Date(now+180000).toISOString(),lastConfirmedAt:new Date(now-1000).toISOString(),scopes:{pessoal:{available:true,reason:'ready'},profissional:{available:false,reason:'policy_disabled'}}}}};
 const restored=hydrate(initial,'2030-04-05'),domain=w.GNTaskAutomationLogic.createDomain(w.GNTasksDomain.createDomain(w.GNPlanningDomain),w.GNPlanningDomain);
 return {dom,w,...restored,initial,domain};
}

test('personal task review preserves the legacy professional watermark while allocating globally unique IDs',()=>{
 const r=setup(),before=snapshot(r.state,r.projects),versions=new Map(r.initial.entities.map(e=>[`${e.kind}:${e.id}`,e]));assert.equal(diff(r.initial.entities,before,versions).changes.length,0);
 r.domain.run(r.state,{scope:'pessoal',today:r.state._today,projects:r.projects});let after=snapshot(r.state,r.projects),changes=diff(before,after,versions).changes;
 assert.deepEqual(changes.map(e=>[e.kind,e.id]),[['automation','automation:pessoal']]);assert.equal(after.find(e=>e.id==='automation:profissional')!.data.sequence,100);assert.equal(after.find(e=>e.id==='automation:pessoal')!.data.sequence,101);
 const reloaded=hydrate({...r.initial,entities:after.map(e=>({...e,version:2,deleted:false,updatedAt:r.initial.serverTime}))},r.state._today);reconcileInPlace(r.state,r.projects,snapshot(reloaded.state,reloaded.projects));const personalJobs=structuredClone(r.state.taskAutomation.jobs);r.domain.run(r.state,{scope:'profissional',today:r.state._today,projects:r.projects});after=snapshot(r.state,r.projects);assert.equal(after.find(e=>e.id==='automation:pessoal')!.data.sequence,101);assert.equal(after.find(e=>e.id==='automation:profissional')!.data.sequence,102);assert.deepEqual(structuredClone(r.state.taskAutomation.jobs.slice(0,personalJobs.length)),personalJobs);assert.equal(new Set(r.state.taskAutomation.jobs.map((e:any)=>e.id)).size,r.state.taskAutomation.jobs.length);r.dom.window.close();
});

test('real automatic review after apply and undo sends no write to the disabled professional scope',async()=>{
 const r=setup(),sent:Command[]=[];let revision=1;
 const bridge=createCoordinator(r.initial,r.state,r.projects,{bootstrap:async()=>r.initial,execute:async c=>{sent.push(c);if(c.scope==='profissional')throw new ApiFailure('AUTOMATION_UNAVAILABLE','Âmbito profissional desligado',409);return {operationId:c.operationId,revision:++revision,replayed:false,entities:c.changes.map(ch=>({kind:ch.kind,id:ch.id,scope:c.scope,area:ch.data?.area||'pessoal',data:ch.data!,version:(ch.expectedVersion||0)+1,deleted:ch.op==='delete',updatedAt:new Date().toISOString()}))};}});
 bridge.attach({render(){},notify(){},context:{automationAllowed:()=>r.state.capabilities.automationAvailability.available&&r.state.capabilities.automationAvailability.scopes.pessoal.available}});await tick();
 const run=()=>bridge.runAutomation(()=>r.domain.run(r.state,{scope:'pessoal',today:r.state._today,projects:r.projects}));run();await tick();assert.equal(sent.length,1);assert.equal(sent[0].scope,'pessoal');assert.equal(sent[0].automation,true);assert.deepEqual(sent[0].changes.map(c=>c.id),['automation:pessoal']);
 r.state.tasks=[];bridge.check();await tick();run();await tick();assert.equal(sent.length,3);assert.ok(sent.every(c=>c.scope==='pessoal'));assert.deepEqual(sent[2].changes.map(c=>c.id),['automation:pessoal']);assert.equal(r.state.capabilities.automationAvailability.available,true);assert.equal(r.state.capabilities.automationAvailability.scopes.profissional.reason,'policy_disabled');assert.equal(r.state.taskAutomation._sequenceByScope.profissional,100);r.dom.window.close();
});

test('domain rejection stops the unchanged local batch without misreporting provider health or blocking manual saves',async()=>{
 const r=setup(),sent:Command[]=[];let revision=1;const bridge=createCoordinator(r.initial,r.state,r.projects,{bootstrap:async()=>r.initial,execute:async c=>{sent.push(c);if(c.automation)throw new ApiFailure('INVARIANT_VIOLATION','Revise o registro',422);return {operationId:c.operationId,revision:++revision,replayed:false,entities:c.changes.map(ch=>({kind:ch.kind,id:ch.id,scope:c.scope,area:ch.data?.area||'pessoal',data:ch.data!,version:(ch.expectedVersion||0)+1,deleted:false,updatedAt:new Date().toISOString()}))};}});bridge.attach({render(){},notify(){},context:{automationAllowed:()=>true}});await tick();
 const run=()=>bridge.runAutomation(()=>r.domain.run(r.state,{scope:'pessoal',today:r.state._today,projects:r.projects}));run();await tick();assert.equal(sent.length,1);assert.equal(r.state.capabilities.automationAvailability.available,true);assert.equal(r.state.capabilities.automationAvailability.scopes.pessoal.available,true);run();await tick();assert.equal(sent.length,1);assert.equal(bridge.paused,false);r.state.compact=true;bridge.check();await tick();assert.equal(sent.length,2);assert.equal(sent[1].automation,undefined);assert.equal(r.state.compact,true);run();await tick();assert.equal(sent.length,3);r.dom.window.close();
});
