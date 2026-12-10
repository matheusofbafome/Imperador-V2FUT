import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {planDeletion,createLifecycleGateway} from '../supabase/functions/_shared/lifecycle.mjs';
import {prepareCommand,prepareLifecycleCommand,canonical} from '../supabase/functions/_shared/validation.mjs';
import {PGlite} from '../../private/backend-test-deps/node_modules/@electric-sql/pglite/dist/index.js';

const owner='11111111-1111-4111-8111-111111111111',today='2026-11-26';
const row=(kind,id,data={},scope='pessoal')=>({kind,id,scope,area:scope,version:1,deleted:false,data:{id,area:scope,...data}});
const project=(id='p',extra={})=>row('project',id,{name:'Projeto fictício '+id,goal:'Resultado verificável',lifecycle:'ativo',...extra});
const task=(id='t',extra={})=>row('task',id,{title:'Ação fictícia '+id,project:'p',status:'a_fazer',done:false,priority:'normal',estimate:25,date:'',dueType:'meta',...extra});
const base=()=>[project('p',{archived:true}),project('other'),task('t',{archived:true}),task('child',{archived:true,parentId:'t'}),task('external',{project:'other',dependsOn:['t']}),row('project_section','section',{name:'Etapa',project:'p'}),row('milestone','m',{title:'Marco',project:'p'}),row('project_relation','rel',{from:'other',to:'p',type:'depends_on'}),row('study_subject','subject',{name:'Matéria',projectIds:['p','other']}),row('source','source',{name:'Fonte',projectIds:['p','other']}),row('notification','notice',{task:'t',read:false}),row('runtime_preferences','runtime_preferences:pessoal',{focusTaskByScope:{pessoal:'t',profissional:null}})];
function deletion(rows,kind='project',id='p',scope='pessoal') {
 const plan=planDeletion(rows,{kind,id,scope});
 const command={operationId:'delete-fixture',scope,baseRevision:0,changes:plan.changes};
 return {...prepareLifecycleCommand(rows,command,{today,action:'delete',kind,id}),plan};
}
test('project deletion removes owned records and unlinks shared entities without touching other projects',()=>{
 const before=base(),out=deletion(before),active=out.projected.filter(r=>!r.deleted);
 assert.ok(['p','t','child','section','m','rel','notice'].every(id=>!active.some(r=>r.id===id)));
 assert.equal(canonical(active.find(r=>r.id==='other')),canonical(before.find(r=>r.id==='other')));
 assert.deepEqual(active.find(r=>r.id==='subject').data.projectIds,['other']);
 assert.deepEqual(active.find(r=>r.id==='source').data.projectIds,['other']);
 assert.deepEqual(active.find(r=>r.id==='external').data.dependsOn,[]);
 assert.equal(active.find(r=>r.kind==='runtime_preferences').data.focusTaskByScope.pessoal,null);
 assert.ok(out.links.every(l=>!['p','t','child','section','m','rel'].includes(l.toId)));
 assert.equal(before.find(r=>r.id==='p').deleted,false);
});
test('deleting a subtask removes its checklist link without inventing a completion',()=>{
 const rows=[project(),task('parent',{checklist:[{id:'check',text:'Item',done:false,subtaskId:'child'}]}),task('child',{archived:true,parentId:'parent'})];
 const out=deletion(rows,'task','child');assert.deepEqual(out.projected.find(r=>r.id==='parent').data.checklist,[{id:'check',text:'Item',done:false}]);
});
test('archive and scope preconditions cannot be bypassed',()=>{
 assert.throws(()=>planDeletion([project()],{kind:'project',id:'p',scope:'pessoal'}),e=>e.code==='ARCHIVE_REQUIRED');
 assert.throws(()=>planDeletion(base(),{kind:'project',id:'p',scope:'profissional'}),e=>e.code==='NOT_FOUND');
 const p=project();assert.throws(()=>prepareCommand([p],{operationId:'archive',baseRevision:0,scope:'pessoal',changes:[{op:'put',kind:'project',id:'p',expectedVersion:1,data:{...p.data,archived:true}}]},{today}),/prévia de arquivamento/);
});
test('focus blocks preview and recurring generators are paused when their task is deleted',()=>{
 const f=row('followup','follow',{title:'Acompanhamento',intervalDays:3,nextCheckDate:today,status:'active',activeTaskId:'t'});
 const rows=[project(),task('t',{archived:true,followupId:'follow'}),f,row('active_focus','timer',{subject:'subject',taskId:'t'})];
 assert.match(planDeletion(rows,{kind:'task',id:'t',scope:'pessoal'}).blockers[0],/cronômetro/);
 const out=deletion(rows.slice(0,3),'task','t');assert.equal(out.projected.find(r=>r.id==='follow').data.status,'paused');assert.equal(out.projected.find(r=>r.id==='follow').data.activeTaskId,null);
});
test('historical session stays exact after deleting its task; new sessions cannot target a tombstone',()=>{
 const log=row('study_log','log',{subject:'subject',taskId:'t',date:today,durationSeconds:1500,minutes:25});
 const rows=[project('p',{archived:true}),row('study_subject','subject',{name:'S',projectIds:['p']}),task('t',{archived:true,studySubjectId:'subject'}),log,row('project_event','event',{project:'p',type:'created'})];
 const out=deletion(rows);assert.equal(canonical(out.projected.find(r=>r.id==='log')),canonical(log));
 assert.ok(out.projected.some(r=>r.id==='event'&&!r.deleted));assert.ok(!out.links.some(r=>r.fromId==='log'&&r.toKind==='task'));
 const command={operationId:'fake-log',scope:'pessoal',baseRevision:0,changes:[{op:'put',kind:'study_log',id:'new-log',expectedVersion:null,data:{...log.data,id:'new-log'}}]};
 assert.throws(()=>prepareCommand(out.projected,command,{today}),/mesma matéria/);
 const tomb=out.projected.find(r=>r.id==='t');assert.throws(()=>prepareCommand(out.projected,{...command,changes:[{op:'put',kind:'task',id:'t',expectedVersion:tomb.version,data:tomb.data}]},{today}),/excluído/);
});
test('restoring a project does not restore tasks; restoring a task requires its project first',()=>{
 const rows=[project('p',{archived:true}),task('t',{archived:true})],cmd={operationId:'restore',scope:'pessoal',baseRevision:0,changes:[{op:'put',kind:'task',id:'t',expectedVersion:1,data:{...rows[1].data,archived:false}}]};
 assert.throws(()=>prepareCommand(rows,cmd,{today}),/Restaure o projeto/);
 const out=prepareCommand(rows,{...cmd,changes:[{op:'put',kind:'project',id:'p',expectedVersion:1,data:{...rows[0].data,archived:false}}]},{today});assert.equal(out.projected.find(r=>r.id==='t').data.archived,true);
});
function rig(rows=base()) {
 let state={ownerId:owner,revision:7,entities:rows,serverTime:today+'T12:00:00Z'}, commits=0;const receipts=new Map();
 const gateway=createLifecycleGateway({snapshot:async()=>structuredClone(state),prior:async(_owner,id)=>receipts.get(id),today:()=>today,commit:async(_owner,c,hash,p)=>{commits++;state={...state,revision:state.revision+1,entities:p.projected};const result={operationId:c.operationId,revision:state.revision,entities:p.changes,replayed:false};receipts.set(c.operationId,{request_hash:hash,result});return result;}});
 return {gateway,commits:()=>commits,change:()=>{state.revision++;}};
}
const request={action:'delete',kind:'project',id:'p',scope:'pessoal'};
const applyBody=(preview,extra={})=>({...request,baseRevision:preview.baseRevision,targetVersion:preview.targetVersion,previewHash:preview.previewHash,operationId:'delete-fixture',decisions:[],...extra});
test('preview makes no writes, confirmation replays safely after target removal',async()=>{
 const r=rig(),p=await r.gateway.preview(owner,request);assert.equal(r.commits(),0);const body=applyBody(p),a=await r.gateway.apply(owner,body),b=await r.gateway.apply(owner,body);assert.equal(a.revision,b.revision);assert.equal(b.replayed,true);assert.equal(r.commits(),1);
 await assert.rejects(()=>r.gateway.apply(owner,{...body,id:'other'}),e=>e.code==='IDEMPOTENCY_CONFLICT');
});
test('stale previews, missing consent, foreign owner, injected changes and active timer cannot commit',async()=>{
 const r=rig(),p=await r.gateway.preview(owner,request);r.change();await assert.rejects(()=>r.gateway.apply(owner,applyBody(p)),e=>e.code==='STALE_VERSION');assert.equal(r.commits(),0);
 await assert.rejects(()=>r.gateway.preview('22222222-2222-4222-8222-222222222222',request),e=>e.code==='FORBIDDEN');
 await assert.rejects(()=>r.gateway.preview(owner,{...request,changes:[]}),e=>e.code==='INVALID_COMMAND');
 const focus=rig([...base(),row('active_focus','timer',{taskId:'t'})]),fp=await focus.gateway.preview(owner,request);await assert.rejects(()=>focus.gateway.apply(owner,applyBody(fp)),e=>e.code==='ACTIVE_FOCUS');assert.equal(focus.commits(),0);
});
test('archive asks for each dependent relation, keeps or removes only the selected link',async()=>{
 const rows=base().map(r=>r.kind==='project'&&r.id==='p'?{...r,data:{...r.data,archived:false}}:r);
 const r=rig(rows),body={...request,action:'archive'},p=await r.gateway.preview(owner,body);assert.equal(p.dependents.length,1);assert.equal(p.blockers.length,0);
 await assert.rejects(()=>r.gateway.apply(owner,{...applyBody(p),action:'archive'}),e=>e.code==='INVALID_COMMAND');
 const out=await r.gateway.apply(owner,{...applyBody(p),action:'archive',decisions:[{relationId:'rel',choice:'unlink'}]});assert.ok(out.entities.some(c=>c.id==='rel'&&c.deleted));assert.ok(!out.entities.some(c=>c.id==='other'));
});
test('Postgres commits cascade atomically while financial values and realized history stay exact',async()=>{
 const db=new PGlite();try {
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,service_role;grant execute on function auth.uid()to authenticated,service_role;insert into auth.users values('${owner}');`);
 for(const file of ['20261124173823_neural_v1.sql','20261124180517_goals_study_programs.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
 await db.query('insert into public.gn_allowed_owner(user_id)values($1)',[owner]);
 const rows=[...base(),row('finance_category','cat',{name:'Categoria',direction:'pay'}),row('finance_account','account',{name:'Conta',bank:'Banco fictício',nickname:'Conta',type:'checking',currency:'EUR',openingCents:20000,openingDate:'2026-01-01'}),row('finance_obligation','bill',{title:'Despesa',direction:'pay',amountCents:5000,currency:'EUR',dueDate:today,categoryId:'cat',projectIds:['p','other']}),row('study_log','log',{subject:'subject',taskId:'t',date:today,durationSeconds:1200}),row('project_event','event',{project:'p',type:'created'})];
 async function commit(base,id,p,finance=[]){return(await db.query('select public.gn_commit($1,$2,$3,$4,$5,$6,$7,$8,$9)result',[owner,id,'a'.repeat(64),base,'pessoal',JSON.stringify(p.changes),JSON.stringify(p.links),JSON.stringify(finance),'Teste fictício'])).rows[0].result;}
 const seed=prepareCommand([],{operationId:'seed',baseRevision:0,scope:'pessoal',changes:rows.map(r=>({op:'put',kind:r.kind,id:r.id,expectedVersion:null,data:r.data}))},{today});
 await db.exec('set role service_role');await commit(0,'seed',seed);
 const intent={type:'settle',id:'payment',input:{obligationId:'bill',accountId:'account',cents:1500,date:today}},paid=prepareCommand(rows,{operationId:'pay',baseRevision:1,scope:'pessoal',changes:[],finance:[intent]},{today});await commit(1,'pay',paid,[intent]);
 const out=deletion(paid.projected);const result=await commit(2,'delete',out);assert.equal(result.revision,3);assert.equal((await commit(2,'delete',out)).replayed,true);
 assert.equal((await db.query("select data->>'cents' cents from public.gn_entities where kind='finance_transaction' and id='payment'")).rows[0].cents,'1500');
 assert.equal((await db.query("select sum(signed_cents)::text amount from public.gn_financial_entries")).rows[0].amount,'-1500');
 assert.deepEqual((await db.query("select data->'projectIds' ids from public.gn_entities where id='bill'")).rows[0].ids,['other']);
 assert.equal((await db.query("select data->>'durationSeconds' seconds from public.gn_entities where id='log' and not deleted")).rows[0].seconds,'1200');
 await assert.rejects(()=>commit(2,'stale-delete',out),/STALE_VERSION/);
 } finally {await db.close();}
});
