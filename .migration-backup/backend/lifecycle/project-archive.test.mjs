import test from 'node:test';
import assert from 'node:assert/strict';
import {planProjectArchive} from '../supabase/functions/_shared/project-archive.mjs';
import {prepareLifecycleCommand} from '../supabase/functions/_shared/validation.mjs';
import {generateStudyTasks} from '../supabase/functions/_shared/context.mjs';
import * as PlanningModule from '../supabase/functions/_shared/domains/planning.js';

const P = PlanningModule.default || globalThis.GNPlanningDomain;
const day = '2026-11-26';
const entity = (kind,id,data = {},scope = 'pessoal') => ({kind,id,scope,area:scope,version:3,deleted:false,data:{id,area:scope,...data}});
const project = (id = 'project-a',data = {}) => entity('project',id,{name:'Projeto de teste',goal:'Resultado de teste',criteria:'Evidência verificável',lifecycle:'ativo',...data});
const task = (id,data = {}) => entity('task',id,{title:'Tarefa de teste',project:'project-a',status:'a_fazer',done:false,priority:'normal',estimate:25,dueType:'prazo',date:'2026-12-10',checklist:[],...data});
const relation = (id,from,to = 'project-a',type = 'depends_on') => entity('project_relation',id,{from,to,type});
const plan = (rows,options = {}) => planProjectArchive(rows,{id:'project-a',scope:'pessoal',today:day,...options});
function apply(rows,changes) {
  return rows.map(row => { const c = changes.find(c => c.kind === row.kind && c.id === row.id); return !c ? structuredClone(row) : {...structuredClone(row),version:row.version+1,...(c.op === 'delete' ? {deleted:true} : {data:structuredClone(c.data)})}; });
}
const updated = (result,kind,id) => result.changes.find(c => c.kind === kind && c.id === id)?.data;

test('archives every task and subtask without inventing completion or changing facts',() => {
  const rows = [project(),task('parent',{checklist:[{id:'check-a',text:'Subtarefa',done:false,subtaskId:'child'}]}),task('child',{parentId:'parent'}),task('done',{status:'concluida',done:true,completedDate:'2026-11-20'}),task('cancelled',{status:'cancelada'}),task('unrelated',{project:'project-b',dependsOn:['parent']}),project('project-b'),entity('project_section','section-a',{project:'project-a',name:'Etapa'}),entity('milestone','milestone-a',{project:'project-a',title:'Marco',date:'2026-12-01',done:false})];
  const before = structuredClone(rows), result = plan(rows);
  assert.deepEqual(rows,before);
  assert.deepEqual(result.blockers,[]);
  assert.equal(result.changes.length,5);
  assert.deepEqual(updated(result,'project','project-a'),{...rows[0].data,archived:true});
  for (const id of ['parent','child','done','cancelled']) {
    const old = rows.find(r => r.id === id);
    assert.deepEqual(updated(result,'task',id),{...old.data,archived:true});
    assert.equal(result.changes.find(c => c.id === id).expectedVersion,3);
  }
  assert.equal(updated(result,'task','unrelated'),undefined);
  assert.ok(result.changes.every(c => !['milestone','project_section'].includes(c.kind)));
  const prepared = prepareLifecycleCommand(rows,{operationId:'archive-test',baseRevision:0,scope:'pessoal',changes:result.changes},{today:day,action:'archive',kind:'project',id:'project-a'});
  assert.equal(prepared.projected.find(r => r.id === 'child').data.status,'a_fazer');
});

test('preview lists only incoming dependencies and leaves missing choices for apply validation',() => {
  const rows = [project(),project('project-b'),project('project-c'),relation('incoming','project-b'),relation('outgoing','project-a','project-c'),relation('parent','project-a','project-c','parent_of'),relation('related','project-b','project-a','related_to')];
  const result = plan(rows);
  assert.deepEqual(result.dependents,[{relationId:'incoming',projectId:'project-b',name:'Projeto de teste',relationType:'depends_on'}]);
  assert.deepEqual(result.blockers,[]);
  assert.equal(result.changes.length,1);
});

test('each explicit choice affects only its relation and never archives another project',() => {
  const rows = [project(),project('project-b'),project('project-c'),relation('keep-link','project-b'),relation('remove-link','project-c')];
  const result = plan(rows,{decisions:[{relationId:'keep-link',choice:'keep'},{relationId:'remove-link',choice:'unlink'}]});
  assert.deepEqual(result.changes.filter(c => c.op === 'delete'),[{op:'delete',kind:'project_relation',id:'remove-link',expectedVersion:3}]);
  assert.equal(result.changes.filter(c => c.kind === 'project').length,1);
  assert.equal(result.changes.some(c => c.id === 'keep-link'),false);
  assert.ok(result.warnings.some(w => w.includes('continuam pendentes')));
});

test('rejects duplicate, foreign, malformed or unrecognized decisions',() => {
  const rows = [project(),project('project-b'),relation('link','project-b')];
  for (const decisions of [{link:'keep'},[{relationId:'foreign',choice:'unlink'}],[{relationId:'link',choice:'archive'}],[{relationId:'link',choice:'keep',projectId:'project-b'}],[{relationId:'link',choice:'keep'},{relationId:'link',choice:'unlink'}]]) assert.throws(() => plan(rows,{decisions}),e => e.code === 'INVALID_ARCHIVE_DECISION');
});

test('pauses linked generators and keeps recurrence dates, completed work and shared subjects',() => {
  const rows = [project(),project('project-b'),entity('study_subject','subject-a',{title:'Matéria de teste',projectIds:['project-a','project-b']}),entity('study_program','program-a',{title:'Prática',project:'project-a',subject:'subject-a',startDate:day,days:[4],minutes:25,time:'',status:'active',active:true}),entity('study_program','program-closed',{title:'Prática realizada',project:'project-a',subject:'subject-a',startDate:day,days:[4],minutes:25,status:'completed',active:false}),entity('followup','follow-a',{title:'Acompanhar fonte',project:'project-a',status:'active',intervalDays:3,nextCheckDate:day,expectedDate:'2026-12-01',activeTaskId:'check-a',history:[{date:'2026-11-23',task:'old-check',result:'checked'}]}),task('check-a',{followupId:'follow-a'}),entity('followup','follow-closed',{title:'Resolvido',project:'project-a',status:'resolved',intervalDays:3,nextCheckDate:day}),entity('finance_obligation','money-a',{projectIds:['project-a','project-b'],amountMinor:12345})];
  const result = plan(rows), after = apply(rows,result.changes);
  assert.equal(updated(result,'study_program','program-a').status,'paused');
  assert.equal(updated(result,'study_program','program-a').active,false);
  assert.equal(updated(result,'followup','follow-a').status,'paused');
  assert.equal(updated(result,'followup','follow-a').activeTaskId,null);
  assert.equal(updated(result,'followup','follow-a').nextCheckDate,day);
  assert.deepEqual(updated(result,'followup','follow-a').history,rows.find(r => r.id === 'follow-a').data.history);
  for (const id of ['subject-a','program-closed','follow-closed','money-a']) assert.equal(result.changes.some(c => c.id === id),false);
  const data = kind => after.filter(r => r.kind === kind).map(r => structuredClone(r.data));
  const study = generateStudyTasks({projects:data('project'),disciplines:data('study_subject'),studyPrograms:data('study_program'),tasks:data('task')},{today:day});
  assert.deepEqual(study.tasks,[]);
  const follows = P.runFollowups({tasks:data('task'),followups:data('followup')},day,{scope:'pessoal'});
  assert.deepEqual(follows.created,[]);
  // Restoring only the project must not silently restart either generator.
  const restored = data('project').map(p => ({...p,archived:false}));
  assert.deepEqual(generateStudyTasks({projects:restored,disciplines:data('study_subject'),studyPrograms:data('study_program'),tasks:data('task')},{today:day}).tasks,[]);
});

test('also pauses a generator linked through an archived task without assigning it another project',() => {
  const rows = [project(),task('check-a',{followupId:'follow-a'}),entity('followup','follow-a',{title:'Verificar',project:'',status:'active',intervalDays:5,nextCheckDate:day,activeTaskId:'check-a'})];
  const result = plan(rows);
  assert.equal(updated(result,'followup','follow-a').status,'paused');
  assert.equal(updated(result,'followup','follow-a').project,'');
});

test('dismisses only notices whose structured references touch the archived project',() => {
  const ref = {kind:'task',id:'task-a',version:3};
  const rows = [project(),task('task-a'),entity('notification','notice-project',{project:'project-a',title:'Aviso de teste'}),entity('notification','notice-task',{task:'task-a',automatic:true,title:'Prazo',read:false}),entity('notification','notice-insight',{insight:{primary:ref,references:[ref]},body:'Texto preservado'}),entity('notification','unrelated',{task:'other-task',body:'project-a somente no texto'}),entity('notification','foreign',{task:'task-a'},'profissional')];
  const result = plan(rows);
  for (const id of ['notice-project','notice-task','notice-insight']) {
    const d = updated(result,'notification',id);
    assert.equal(d.archived,true); assert.equal(d.dismissed,true); assert.equal(d.read,true); assert.equal(d.resolved,true);
  }
  assert.equal(updated(result,'notification','notice-insight').body,'Texto preservado');
  assert.equal(updated(result,'notification','unrelated'),undefined);
  assert.equal(updated(result,'notification','foreign'),undefined);
  assert.deepEqual(result.counts.find(c => c.kind === 'notification'),{kind:'notification',action:'archive',count:3});
});

test('active or paused unsaved focus sessions block the whole archive',() => {
  for (const running of [true,false]) {
    const result = plan([project(),task('task-a'),entity('active_focus','focus-a',{taskId:'task-a',running,accumulatedMs:60000})]);
    assert.equal(result.blockers.length,1);
    assert.match(result.blockers[0],/sessão de foco/);
    assert.equal(result.changes.some(c => c.kind === 'active_focus'),false);
  }
});

test('scope and malformed descendant boundaries never pull another project into the archive',() => {
  const foreign = entity('project','foreign',{name:'PRIVATE NAME',goal:'PRIVATE',lifecycle:'ativo'},'profissional');
  assert.throws(() => plan([foreign],{id:'foreign'}),e => e.code === 'NOT_FOUND' && !e.message.includes('PRIVATE'));
  assert.throws(() => plan([project(),task('parent'),task('child',{project:'project-b',parentId:'parent'})]),e => e.code === 'INVALID_REFERENCE');
  assert.throws(() => plan([project(),task('parent'),entity('task','foreign-child',{parentId:'parent'},'profissional')]),e => e.code === 'INVALID_REFERENCE');
  assert.throws(() => plan([project(),task('task-a',{followupId:'follow-b'}),entity('followup','follow-b',{project:'project-b',status:'active'})]),e => e.code === 'INVALID_REFERENCE');
});

test('missing and deleted targets fail without resurrecting tombstones',() => {
  assert.throws(() => plan([]),e => e.code === 'NOT_FOUND');
  assert.throws(() => plan([{...project(),deleted:true}]),e => e.code === 'NOT_FOUND');
  const result = plan([project(),{...task('deleted-task'),deleted:true}]);
  assert.equal(result.changes.length,1);
});

test('retry is a no-op and preview stays identical across time and entity ordering',() => {
  const rows = [project(),task('a-check',{followupId:'follow-a'}),task('z-check',{followupId:'follow-a',status:'concluida',done:true}),entity('followup','follow-a',{project:'project-a',status:'active',activeTaskId:'a-check'}),entity('notification','notice-a',{project:'project-a'})];
  const first = plan(rows,{now:'2026-11-26T09:00:00Z'});
  assert.deepEqual(first,plan([...rows].reverse(),{now:'2026-11-27T10:00:00Z',today:'2026-11-27'}));
  const second = plan(apply(rows,first.changes));
  assert.deepEqual(second.changes,[]);
  assert.deepEqual(second.counts,[]);
});

test('already completed projects and tasks retain their evidence when archived',() => {
  const p = project('project-a',{lifecycle:'concluido',completion:{evidence:'Resultado documentado',date:'2026-11-20'}});
  const result = plan([p,task('complete',{done:true,status:'concluida',completedDate:'2026-11-20'})]);
  assert.deepEqual(updated(result,'project','project-a'),{...p.data,archived:true});
  assert.equal(updated(result,'task','complete').status,'concluida');
});

test('refuses partial execution when the cascade exceeds the atomic command limit',() => {
  const rows = [project(),...Array.from({length:500},(_,i) => task('task-'+i))];
  const result = plan(rows);
  assert.equal(result.changes.length,501);
  assert.equal(result.blockers.length,1);
  assert.match(result.blockers[0],/operação atômica/);
  assert.equal(rows.some(r => r.data.archived),false);
});
