import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {buildCoreCommand,runCoreScheduler} from '../supabase/functions/_shared/core-scheduler.mjs';
import {buildStudyCommand} from '../supabase/functions/_shared/study-scheduler.mjs';

const day='2026-11-26';
const row=(kind,id,data={},scope='pessoal')=>({kind,id,scope,area:scope,version:1,deleted:false,data:{id,area:scope,...data}});
const project=(id,archived=false)=>row('project',id,{name:'Projeto fictício '+id,goal:'Resultado verificável',lifecycle:'ativo',archived});
const follow=(id,project,extra={})=>row('followup',id,{title:'Verificar fonte',project,status:'active',intervalDays:3,nextCheckDate:day,history:[],...extra});
const program=(id,project)=>row('study_program',id,{title:'Praticar matéria',project,subject:'subject',startDate:day,days:[4],minutes:25,status:'active',active:true,lastGeneratedDate:'2026-11-19'});
const state=rows=>({schemaVersion:1,revision:5,serverTime:day+'T12:00:00Z',entities:rows,automationAvailability:{scopes:{pessoal:{available:true},profissional:{available:true}}}});
function apply(snapshot,plan){snapshot.entities=plan.prepared.projected.map(r=>({...r,version:r.version+(plan.prepared.changes.some(c=>c.kind===r.kind&&c.id===r.id)?1:0)}));snapshot.revision++;return {operationId:plan.command.operationId,revision:snapshot.revision};}

test('all three planning copies pause archived-project followups without spending capacity or repeating notices',async()=>{
  for(const path of ['../supabase/functions/_shared/domains/planning.js','../../frontend/src/runtime/planning-domain.js','../../design/prototipo/planning-domain.js']){
    const context={};runInNewContext(await readFile(new URL(path,import.meta.url),'utf8'),context);
    const p=context.GNPlanningDomain,model={projects:[project('closed',true).data,project('open').data],tasks:[{id:'legacy-task',area:'pessoal',project:'closed',status:'a_fazer',plannedDate:day,estimate:180}],followups:[follow('closed-follow','closed',{history:[{task:'old',date:'2026-11-20',result:'checked'}]}).data,follow('open-follow','open').data]};
    const history=JSON.stringify(model.followups[0].history),result=p.runFollowups(model,day,{scope:'pessoal',capacityMinutes:20,maxNew:3});
    assert.equal(result.created.length,1,path);assert.equal(result.created[0].project,'open');assert.equal(result.deferred.length,0);
    assert.equal(model.followups[0].status,'paused');assert.equal(JSON.stringify(model.followups[0].history),history);assert.equal(model.followups[0].nextCheckDate,day);
    const again=p.runFollowups(model,day,{scope:'pessoal',capacityMinutes:20,maxNew:3});assert.equal(again.created.length,0);assert.equal(again.deferred.length,0);
  }
});

test('core batch repairs legacy followup and closes notices while an independent project still advances',async()=>{
  const task=row('task','old-task',{title:'Ação anterior',project:'closed',status:'a_fazer',done:false,priority:'normal',date:day,dueType:'prazo',plannedDate:day,estimate:180});
  const note=row('notification','alarm-old',{task:'old-task',automatic:true,read:false,resolved:false,title:'Aviso',sourceVersion:JSON.stringify(['pessoal',day,'','prazo',''])});
  const s=state([project('closed',true),project('open'),task,note,follow('closed-follow','closed',{history:[{task:'earlier',date:'2026-11-20',result:'checked'}]}),follow('open-follow','open')]);
  const first=await buildCoreCommand(s),updates=first.command.changes;
  assert.equal(updates.find(c=>c.id==='closed-follow').data.status,'paused');
  assert.deepEqual(updates.find(c=>c.id==='closed-follow').data.history,s.entities.find(r=>r.id==='closed-follow').data.history);
  assert.equal(updates.find(c=>c.id==='alarm-old').data.resolved,true);
  assert.deepEqual(updates.filter(c=>c.kind==='task').map(c=>c.data.project),['open']);
  assert.equal(updates.some(c=>c.kind==='notification'&&c.expectedVersion===null&&c.data.task==='old-task'),false);
  assert.equal(updates.some(c=>c.id.startsWith('core-notice:')),false);
  apply(s,first);assert.equal((await buildCoreCommand(s)).command,null);
});

test('study batch pauses archived-project programs without warnings, while keeping independent occurrence generation',async()=>{
  const s=state([project('closed',true),project('open'),row('study_subject','subject',{name:'Matéria',projectIds:['closed','open']}),program('closed-program','closed'),program('open-program','open')]);
  const first=await buildStudyCommand(s),closed=first.command.changes.find(c=>c.id==='closed-program');
  assert.equal(closed.data.status,'paused');assert.equal(closed.data.active,false);assert.equal(closed.data.lastGeneratedDate,'2026-11-19');
  assert.deepEqual(first.command.changes.filter(c=>c.kind==='task').map(c=>c.data.project),['open']);
  assert.equal(first.counts.notifications,0);
  apply(s,first);assert.equal((await buildStudyCommand(s)).command,null);
});

test('complete core run repairs once, retains per-scope availability and never loops on archived projects',async()=>{
  const work=row('followup','work',{title:'Verificar trabalho',intervalDays:3,nextCheckDate:day,status:'active'},'profissional');
  const s=state([project('closed',true),project('open'),row('study_subject','subject',{name:'Matéria',projectIds:['closed','open']}),program('closed-program','closed'),program('open-program','open'),follow('closed-follow','closed'),follow('open-follow','open'),work]);
  s.automationAvailability.scopes.profissional.available=false;
  let writes=0;const storage={claim:async()=>({status:'claimed',snapshot:structuredClone(s)}),refresh:async()=>structuredClone(s),commit:async(_run,plan)=>{writes++;assert.equal(plan.command.scope,'pessoal');return apply(s,plan);},finish:async()=>true};
  const first=await runCoreScheduler(storage,{runId:'legacy-run'});assert.equal(first.status,'success');assert.equal(first.created,2);
  const savedWrites=writes;assert.equal((await runCoreScheduler(storage,{runId:'legacy-rerun'})).status,'noop');assert.equal(writes,savedWrites);
  assert.equal(s.entities.find(r=>r.id==='work').data.status,'active');
});
