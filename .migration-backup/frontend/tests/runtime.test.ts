import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {createEmptyState,snapshot,diff,reconcileInPlace} from '../src/data/adapter';
import {prepareCommand} from '../../backend/supabase/functions/_shared/validation.mjs';
import * as Context from '../src/domain/context.mjs';
import {createCoordinator} from '../src/coordinator';
import {mountVisualChoices} from '../src/features/visual-choices';

const base=fileURLToPath(new URL('../src/runtime/',import.meta.url));
const source=(path:string)=>readFileSync(base+path,'utf8');
function automationDiagnostic(available=true,reason='ready'){const now=Date.now();return {available,reason,checkedAt:new Date(now).toISOString(),validUntil:new Date(now+180000).toISOString(),lastConfirmedAt:new Date(now-1000).toISOString(),scopes:{pessoal:{available,reason},profissional:{available:false,reason:'policy_disabled'}}};}

test('day planner separates local preview from current OpenAI configuration and stops dated generation during rollover',()=>{
 const {dom,state,ctx}=boot(),planning=ctx.plugins.planning;
 assert.match(planning.contextPanel(),/Estado da OpenAI ainda não verificado/);
 state.intelligenceStatus={configured:true,enabled:true,state:'ready',jobs:[]};state.intelligence={enabled:true,scopes:{pessoal:{enabled:true},profissional:{enabled:false}}};
 assert.match(planning.contextPanel(),/Atena pode orientar este preenchimento/);assert.match(planning.contextPanel(),/só é gravado e organizado ao salvar/);assert.doesNotMatch(planning.contextPanel(),/ainda não conectada/);
 state.intelligenceStatus.enabled=false;assert.match(planning.contextPanel(),/desativada neste contexto/);
 state.dayChangePending='2030-04-06';state.followups.push({id:'pending-followup',area:'pessoal',title:'Verificação sintética',source:'Referência',project:'',intervalDays:1,nextCheckDate:'2030-04-05',expectedDate:'',status:'active',history:[],activeTaskId:null});const before=JSON.stringify([state.tasks,state.followups]);planning.beforeRender();assert.equal(JSON.stringify([state.tasks,state.followups]),before);dom.window.close();
});
function boot(){
 const dom=new JSDOM('<body>'+source('shell.html')+'</body>',{url:'https://private.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window as any;w.scrollTo=()=>{};w.setInterval=()=>0;w.setTimeout=()=>0;w.GNProduction={timezone:'Europe/Paris'};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const scripts=['domain.js','finance-domain.js','planning-domain.js','tasks/domain.js','modules.js','learning.js','living.js','finance-v2.js','experience.js','planning.js','alerts.js','capture.js','daily.js','tasks/editor.js','tasks/automation.js','tasks/system.js','projects/system.js','finance/system.js','study/system.js','health/system.js','routine/system.js','knowledge/system.js','workspaces.js'];
 for(const path of scripts){w.eval(source(path));if(path==='planning-domain.js'){w.Context=Context;w.eval(source('context.js').replace(/^import[^\n]+\n/,''));}if(path==='study/system.js')w.eval(source('study/programs.js'));}
 w.eval(source('app.js').replace('export function mountRuntime','window.mountRuntime=function'));
 const state=createEmptyState('2030-04-05'),projects:any[]=[],messages:string[]=[];
 const bridge={paused:false,check(){},attach(){},notice(fn:()=>void){fn();},updatePassword(){}};
 const ctx=w.mountRuntime({state,projects,today:'2030-04-05',bridge,signOut:async()=>{}});
 ctx.notify=(message:string)=>messages.push(message);
 return {dom,w,state,projects,ctx,messages,bridge};
}
test('capture shortcut preserves a focused visual choice and remains available outside the form',()=>{
 const {dom,w,state,ctx}=boot();ctx.plugins.healthSystem.openSection('checkin');
 const plugin=mountVisualChoices(w.document.body),form=w.document.getElementById('health-record-form') as HTMLFormElement;
 try{
  const choice=form.querySelector<HTMLButtonElement>('[data-choice-value="Bem"]')!;choice.focus();
  for(const modifier of ['ctrlKey','metaKey']){const event=new w.KeyboardEvent('keydown',{key:'k',[modifier]:true,bubbles:true,cancelable:true});choice.dispatchEvent(event);assert.equal(w.document.getElementById('dialog').open,false);assert.equal(w.document.activeElement,choice);assert.equal(event.defaultPrevented,false);}
  assert.equal((form.elements.namedItem('mood') as HTMLSelectElement).value,'');assert.equal(state.wellness.length,0);
  const launcher=w.document.querySelector('[data-action="quick-capture"]');launcher.focus();
  const event=new w.KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true});launcher.dispatchEvent(event);
  assert.equal(event.defaultPrevented,true);assert.equal(w.document.getElementById('dialog').open,true);assert.ok(w.document.getElementById('capture-form'));
 }finally{plugin.dispose();dom.window.close();}
});

test('authenticated runtime starts empty and all seven spaces render without synthetic records',()=>{
 const {dom,state,projects,ctx}=boot();
 assert.equal(projects.length,0);assert.equal(state.tasks.length,0);assert.equal(state.disciplines.length,0);assert.equal(state.finance.accounts.length,0);assert.equal(state.finance.obligations.length,0);assert.equal(state.habits.length,0);assert.equal(state.sources.length,0);
 for(const route of ['dashboard','tarefas','projetos','calendario','estudos','financas','rotina','saude','conhecimento','notificacoes','configuracoes','acesso']){ctx.navigate(route);assert.ok(dom.window.document.getElementById('main')!.textContent!.trim());}
 assert.equal(dom.window.document.querySelectorAll('#workspace-taskbar [data-space]').length,7);
 assert.equal(dom.window.document.querySelector('#demo-state'),null);assert.equal(dom.window.document.querySelector('[data-action="alarm-test"]'),null);
 dom.window.close();
});
test('all empty module controls have registered actions, including calendar navigation',()=>{
 const {dom,state,ctx}=boot();const missing=new Set<string>();
 function inspect(){for(const node of dom.window.document.querySelectorAll<HTMLElement>('[data-action]'))if(!ctx.actions[node.dataset.action!]&&!node.hasAttribute('disabled'))missing.add(node.dataset.action!);}
 for(const [name,route] of [['tasksSystem','tarefas'],['projectsSystem','projetos'],['financeSystem','financas'],['studySystem','estudos'],['healthSystem','saude'],['routineSystem','rotina'],['knowledgeSystem','conhecimento']]){const descriptor=ctx.plugins[name].workspaceDescriptor;for(const item of descriptor.items){if(descriptor.field)state[descriptor.field]=item[0];ctx.navigate(route,false);inspect();}}
 ctx.navigate('calendario');inspect();dom.window.document.querySelector<HTMLElement>('[data-calendar-view="week"]')!.click();assert.equal(state.view,'week');ctx.actions['calendar-next']();assert.equal(state.calendarDate.toISOString().slice(0,10),'2030-04-12');ctx.actions['calendar-today']();assert.equal(state.calendarDate.toISOString().slice(0,10),'2030-04-05');ctx.navigate('configuracoes');inspect();assert.deepEqual([...missing],[]);dom.window.close();
});

test('notification tabs open read and dismissed notices through the real click handler',()=>{
 const {dom,state,ctx}=boot();
 state.notifications.push({id:'notice-read',area:'pessoal',title:'Aviso lido',body:'Contexto sintético',read:true,dismissed:false},{id:'notice-dismissed',area:'pessoal',title:'Aviso dispensado',body:'Contexto sintético',read:true,dismissed:true});
 ctx.navigate('notificacoes');const main=()=>dom.window.document.getElementById('main')!.textContent!;
 assert.doesNotMatch(main(),/Aviso lido|Aviso dispensado/);
 dom.window.document.querySelector<HTMLElement>('[data-note-filter="todas"]')!.click();assert.match(main(),/Aviso lido/);assert.match(main(),/Aviso dispensado/);
 dom.window.document.querySelector<HTMLElement>('[data-note-filter="dispensadas"]')!.click();assert.doesNotMatch(main(),/Aviso lido/);assert.match(main(),/Aviso dispensado/);
 assert.equal(state.notifications.length,2);assert.equal(state.notifications[0].read,true);dom.window.close();
});
test('current Tasks central renders optional inspiration only in its personal visible context',()=>{
 const {dom,state,ctx}=boot();
 ctx.navigate('dashboard');assert.equal(dom.window.document.querySelector<HTMLElement>('[data-reflection-card]')?.hidden,true);
 ctx.plugins.intelligence={hasReflection:()=>true,reflectionPanel:()=>'<p data-fixture-reflection>Trecho voluntário sintético</p>'};
 ctx.navigate('dashboard');assert.ok(dom.window.document.querySelector('[data-fixture-reflection]'));assert.equal(dom.window.document.querySelector<HTMLElement>('[data-reflection-card]')?.hidden,false);
 state.routineInspirationHidden=true;ctx.render();assert.equal(dom.window.document.querySelector('[data-fixture-reflection]'),null);
 state.routineInspirationHidden=false;state.scope='profissional';ctx.render();assert.equal(dom.window.document.querySelector('[data-fixture-reflection]'),null);
 dom.window.close();
});
test('daily review settings describe local rules without overriding current provider status',()=>{
 const {dom,state,ctx}=boot();state.intelligenceStatus={configured:true,enabled:true,state:'ready',jobs:[]};ctx.navigate('configuracoes');
 const sections=[...dom.window.document.querySelectorAll('section')],review=sections.find(s=>s.querySelector('.panel-heading')?.textContent==='Revisão do dia');assert.ok(review);assert.match(review.textContent!,/regras locais sobre as tarefas salvas/);assert.match(review.textContent!,/estado atual da OpenAI na seção Inteligência/);assert.doesNotMatch(review.textContent!,/ainda não está conectada|Na produção/);dom.window.close();
});

test('daily review refreshes imported task counts and separates personal from professional',()=>{
 const {dom,state,ctx}=boot();
 state.tasks.push({id:'personal-review',title:'Tarefa pessoal sintética',area:'pessoal',status:'a_fazer',date:'2030-04-05',dueType:'meta'},
  {id:'study-review',title:'Estudo sintético',area:'estudos',status:'a_fazer',date:'2030-04-04',dueType:'prazo'},
  {id:'work-review',title:'Tarefa profissional sintética',area:'profissional',status:'a_fazer',date:'2030-04-05',dueType:'prazo'});
 ctx.navigate('configuracoes');ctx.actions['alarm-review']();
 assert.equal(state.dailyReview.open,2);assert.equal(state.dailyReview.today,1);assert.equal(state.dailyReview.late,1);
 state.tasks[0].done=true;state.tasks[0].status='concluida';ctx.actions['alarm-review']();assert.equal(state.dailyReview.open,1);assert.equal(state.dailyReview.today,0);
 state.scope='profissional';ctx.actions['alarm-review']();assert.equal(state.dailyReview.open,1);assert.equal(state.dailyReview.today,1);assert.equal(state.dailyReview.late,0);
 dom.window.close();
});
test('task linked to a subject starts one timer and completing the task alone creates no study log',()=>{
 const {dom,state,projects,ctx}=boot();
 projects.push({id:'p-test',name:'Projeto sintético',area:'estudos',goal:'Fixture',lifecycle:'ativo'});
 state.disciplines.push({id:'s-test',name:'Matéria sintética',area:'estudos',projectIds:['p-test'],project:'p-test',archived:false});
 const D=ctx.plugins.taskEditor.domain;
 const b=D.saveTask(state,{title:'Praticar matéria',area:'estudos',project:'p-test',studySubjectId:'s-test',status:'a_fazer'},{scope:'pessoal',projects,today:'2030-04-05',id:'fixture-task'});
 const task=state.tasks.find((t:any)=>t.id===b.taskIds[0]);
 ctx.plugins.taskEditor.taskDetail(task.id);
 assert.match(dom.window.document.getElementById('dialog-body')!.textContent!,/Matéria vinculada/);
 ctx.actions['task-study-start']({dataset:{id:task.id}});
 assert.equal(state.activeFocus.subject,'s-test');assert.equal(state.activeFocus.taskId,task.id);assert.equal(state.studyLogs.length,0);
 ctx.actions['task-study-start']({dataset:{id:task.id}});assert.equal(state.studyLogs.length,0);
 D.changeTasks(state,[task.id],{status:'concluida'},{scope:'pessoal',projects,today:'2030-04-05',id:'fixture-complete',versions:{[task.id]:D.version(task)}});
 assert.equal(state.studyLogs.length,0);assert.equal(state.activeFocus.taskId,task.id);
 dom.window.close();
});
test('finishing study records real time once and optional linked task completion is explicit',()=>{
 const {dom,w,state,projects,ctx}=boot();
 state.disciplines.push({id:'subject-fixture',name:'Matéria',area:'estudos',projectIds:[],archived:false});
 const D=ctx.plugins.taskEditor.domain,b=D.saveTask(state,{title:'Sessão vinculada',area:'estudos',studySubjectId:'subject-fixture',status:'a_fazer'},{scope:'pessoal',projects,today:'2030-04-05',id:'fixture-linked'}),id=b.taskIds[0];
 ctx.actions['task-study-start']({dataset:{id}});state.activeFocus.accumulatedMs=65000;state.activeFocus.running=false;
 ctx.actions['learning-finish']({dataset:{}});
 const form=dom.window.document.getElementById('learning-finish-form') as HTMLFormElement;
 const complete=form.querySelector('[name=completeTask]') as HTMLInputElement;assert.equal(complete.checked,false);complete.checked=true;
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(state.studyLogs.length,1);assert.equal(state.studyLogs[0].durationSeconds,65);assert.equal(state.studyLogs[0].taskId,id);assert.equal(state.tasks.find((t:any)=>t.id===id).done,true);assert.equal(state.activeFocus,null);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(state.studyLogs.length,1);dom.window.close();
});
test('real backend validator accepts runtime preferences and a linked study completion transaction',()=>{
 const {dom,w,state,projects,ctx}=boot();let entities:any[]=[],revision=0;
 function commit(){const before=entities.filter(e=>!e.deleted),after=snapshot(state,projects),delta=diff(before,after,new Map(entities.map(e=>[`${e.kind}:${e.id}`,e]))),lookup=new Map([...before,...after].map(e=>[`${e.kind}:${e.id}`,e]));for(const scope of ['pessoal','profissional']){const changes=delta.changes.filter(c=>lookup.get(`${c.kind}:${c.id}`)?.scope===scope);if(!changes.length)continue;const command={operationId:'fixture-'+(++revision),baseRevision:revision-1,scope,changes,finance:[]};const result=prepareCommand(entities,command,{today:'2030-04-05'});const changed=new Set(result.changes.map((e:any)=>`${e.kind}:${e.id}`));entities=result.projected.map((e:any)=>({...e,version:changed.has(`${e.kind}:${e.id}`)?(e.version||0)+1:e.version,updatedAt:'2030-04-05T12:00:00Z'}));}reconcileInPlace(state,projects,entities.filter(e=>!e.deleted));}
 commit();
 const p=ctx.plugins.projectsSystem.model.save({name:'Projeto de teste',goal:'Resultado verificável',area:'estudos',criteria:'Conferir manualmente'});
 state.disciplines.push({id:'subject-fixture',name:'Matéria de teste',goal:'Prática',area:'estudos',projectIds:[p.id],project:p.id,archived:false});commit();
 const D=ctx.plugins.taskEditor.domain,b=D.saveTask(state,{title:'Praticar',area:'estudos',project:p.id,studySubjectId:'subject-fixture',status:'a_fazer'},{scope:'pessoal',projects,today:'2030-04-05',id:'fixture-backend-task'});commit();
 ctx.actions['task-study-start']({dataset:{id:b.taskIds[0]}});commit();state.activeFocus.accumulatedMs=72000;state.activeFocus.running=false;ctx.actions['learning-finish']({dataset:{}});
 const form=dom.window.document.getElementById('learning-finish-form') as HTMLFormElement;(form.querySelector('[name=completeTask]') as HTMLInputElement).checked=true;form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));commit();
 assert.equal(state.studyLogs[0].durationSeconds,72);assert.equal(state.tasks[0].done,true);assert.equal(entities.filter(e=>e.kind==='study_log'&&!e.deleted).length,1);assert.equal(entities.filter(e=>e.kind==='active_focus'&&!e.deleted).length,0);dom.window.close();
});
test('project context is retained across spaces and has one sidebar navigation',()=>{
 const {dom,state,ctx}=boot();const p=ctx.plugins.projectsSystem.model.save({name:'Projeto contextual',goal:'Resultado',area:'estudos',targetPrecision:'month',targetMonth:'2030-09'});
 ctx.plugins.projectsSystem.openProject(p.id,'tarefas');
 assert.match(dom.window.document.getElementById('sidebar')!.textContent!,/Projeto contextual/);assert.equal(dom.window.document.querySelector('#main .tabs'),null);
 ctx.actions['workspace-module']({dataset:{space:'projects',module:'marcos'}});assert.equal(state.project,p.id);assert.equal(state.projectTab,'marcos');
 ctx.actions['workspace-open']({dataset:{space:'study'}});ctx.actions['workspace-open']({dataset:{space:'projects'}});assert.equal(state.project,p.id);assert.equal(state.projectTab,'marcos');
 ctx.actions['project-list']();assert.equal(state.projectTab,'list');assert.doesNotMatch(dom.window.document.getElementById('sidebar')!.textContent!,/Projeto contextual/);dom.window.close();
});
test('progressive study flag creates one subject, one program and one daily task in its project stage',()=>{
 const {dom,w,state,projects,ctx}=boot(),p=ctx.plugins.projectsSystem.model.save({name:'Formação de teste',goal:'Preparar estudos',area:'estudos',targetPrecision:'month',targetMonth:'2030-09'}),section=ctx.plugins.projectsSystem.model.saveSection(p.id,'','Inglês B2');
 ctx.actions['xp-section-task']({dataset:{project:p.id,section:section.id}});
 const form=dom.window.document.getElementById('ts-task-form') as HTMLFormElement;
 const change=(name:string,value:any)=>{const el=form.elements.namedItem(name) as HTMLInputElement;if(el.type==='checkbox')el.checked=value;else el.value=value;el.dispatchEvent(new w.Event('change',{bubbles:true}));};
 assert.equal((form.elements.namedItem('status') as HTMLSelectElement).value,'a_fazer');assert.equal((form.querySelector('[data-task-panel="study"]') as HTMLElement).hidden,true);change('title','Praticar inglês');change('linkStudy',true);assert.equal((form.querySelector('[data-task-panel="study"]') as HTMLElement).hidden,false);change('studySubjectId','__new__');change('studySubjectName','Inglês');change('studyGoal','Conversar com autonomia');change('studyRepeat',true);change('studyTargetLevel','B2');change('studyMinutes','25');change('studyTime','17:00');change('studyEndDate','2030-09-30');
 (form.querySelector('[data-days="all"]') as HTMLElement).click();assert.equal(form.querySelectorAll('[name=studyDays]:checked').length,7);(form.querySelector('[data-days="weekdays"]') as HTMLElement).click();assert.equal(form.querySelectorAll('[name=studyDays]:checked').length,5);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(state.studyPrograms.length,1,dom.window.document.getElementById('task-editor-error')?.textContent||'');assert.equal(state.disciplines.length,1);assert.equal(state.tasks.length,1);assert.equal(state.studyPlans.length,0);assert.equal(state.studyLogs.length,0);
 const task=state.tasks[0],program=state.studyPrograms[0];assert.equal(task.project,p.id);assert.equal(task.section,section.id);assert.equal(task.studySubjectId,state.disciplines[0].id);assert.equal(task.studyProgramId,program.id);assert.equal(program.activeTaskId,task.id);assert.equal(task.plannedTime,'17:00');assert.equal(task.date,'');
 assert.equal(task.status,'a_fazer');const batch=state.taskBatches.find((b:any)=>b.taskIds.includes(task.id));assert.throws(()=>ctx.plugins.taskEditor.domain.undo(state,batch.id,{scope:'pessoal',projects}),/programa de estudo/);assert.equal(program.activeTaskId,task.id);assert.equal(state.tasks.length,1);
 ctx.closeDialog();ctx.render();ctx.render();assert.equal(state.tasks.length,1);ctx.navigate('estudos');assert.match(dom.window.document.getElementById('main')!.textContent!,/1 práticas disponíveis/);assert.doesNotMatch(dom.window.document.getElementById('main')!.textContent!,/O que vamos estudar\?|Sem sessão marcada/);assert.equal(dom.window.document.querySelector('.study-next-practice [data-action="task-study-start"]')?.getAttribute('data-id'),task.id);
 state.studyTab='plan';ctx.render();assert.equal(dom.window.document.querySelectorAll(`.learning-week [data-action="task-detail"][data-id="${task.id}"]`).length,1);assert.equal(state.studyPlans.length,0);
 const rows=snapshot(state,projects);let stored:any[]=[];for(const scope of ['pessoal','profissional']){const records=rows.filter(r=>r.scope===scope);const result=prepareCommand(stored,{operationId:'study-program-fixture-'+scope,baseRevision:0,scope,changes:records.map(r=>({op:'put',kind:r.kind,id:r.id,expectedVersion:null,data:r.data})),finance:[]},{today:'2030-04-05'});stored=result.projected;}
 assert.equal(stored.filter(e=>e.kind==='study_program').length,1);dom.window.close();
});

test('program generation exposes goal stops and unscheduled conflicts across repeated renders without creating study time',()=>{
 const {dom,state,projects,ctx}=boot(),p=ctx.plugins.projectsSystem.model.save({name:'Projeto para programas',goal:'Prática',area:'estudos',targetPrecision:'month',targetMonth:'2030-09'});
 state.capabilities={automationAvailability:automationDiagnostic()};
 state.disciplines.push({id:'subject-program',name:'Matéria de teste',area:'estudos',projectIds:[p.id],project:p.id});
 state.studyPrograms.push({id:'program-conflict',title:'Prática com conflito',subject:'subject-program',project:p.id,section:'',startDate:'2030-04-05',endDate:'2030-09-30',days:[5],minutes:25,time:'17:00',area:'estudos',status:'active',active:true});
 state.dayBlocks.push({id:'fixed-conflict',title:'Compromisso reservado',date:'2030-04-05',time:'17:00',minutes:60,scope:'pessoal',area:'pessoal'});
 ctx.navigate('estudos');assert.equal(state.tasks.length,1);assert.equal(state.tasks[0].plannedTime,'');assert.equal(state.studyLogs.length,0);assert.match(dom.window.document.getElementById('main')!.textContent!,/prática está sem horário/);ctx.render();assert.match(dom.window.document.getElementById('main')!.textContent!,/prática está sem horário/);assert.equal(state.tasks.length,1);
 const old=ctx.plugins.projectsSystem.model.save({name:'Meta encerrada',goal:'Revisar objetivo',area:'estudos',targetPrecision:'month',targetMonth:'2030-03'});state.disciplines[0].projectIds.push(old.id);
 state.studyPrograms.push({id:'program-goal-stop',title:'Prática precisa revisão',subject:'subject-program',project:old.id,section:'',startDate:'2030-04-05',endDate:'',days:[5],minutes:25,time:'',area:'estudos',status:'active',active:true});
 ctx.render();assert.equal(state.tasks.length,1);assert.match(dom.window.document.getElementById('main')!.textContent!,/próxima prática não foi criada/);assert.ok(ctx.plugins.studyPrograms.diagnostics().some((d:any)=>d.programId==='program-goal-stop'));
 state.scope='profissional';ctx.render();assert.equal(ctx.plugins.studyPrograms.diagnostics().length,0);assert.doesNotMatch(dom.window.document.getElementById('main')!.textContent!,/Prática precisa revisão/);dom.window.close();
});

test('automation diagnosis is fail-closed, scoped and expires without pausing manual editing',()=>{
 const {dom,state,ctx}=boot();assert.equal(ctx.automationAllowed(),false);
 for(const reason of ['unconfigured','disabled','missing_key','pricing_expired','budget_exhausted','uncertain_usage','unverified','provider_error','unavailable']){state.capabilities={automationAvailability:automationDiagnostic(false,reason)};assert.equal(ctx.automationAllowed(),false);}
 const diagnostic=automationDiagnostic();state.capabilities={automationAvailability:diagnostic};assert.equal(ctx.automationAllowed(),true);state.scope='estudos';assert.equal(ctx.automationAllowed(),true);state.scope='profissional';assert.equal(ctx.automationAllowed(),false);state.scope='pessoal';
 diagnostic.validUntil=new Date(Date.now()-1).toISOString();assert.equal(ctx.automationAllowed(),false);
 state.capabilities.automationAvailability=automationDiagnostic();state.dayChangePending='2030-04-06';assert.equal(ctx.automationAllowed(),false);delete state.dayChangePending;state.demoState='offline';assert.equal(ctx.automationAllowed(),false);state.demoState='normal';
 state.capabilities.automationAvailability=automationDiagnostic(false,'budget_exhausted');ctx.render();assert.match(dom.window.document.getElementById('automation-availability')!.textContent!,/Atena.*orçamento.*salvamento manual/);assert.notEqual(dom.window.document.getElementById('automation-availability')!.parentElement?.className,'workspace');
 ctx.plugins.taskEditor.editor();const form=dom.window.document.getElementById('ts-task-form') as HTMLFormElement;(form.elements.namedItem('title') as HTMLInputElement).value='Tarefa manual com Atena suspensa';form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));assert.ok(state.tasks.some((t:any)=>t.title==='Tarefa manual com Atena suspensa'));dom.window.close();
});

test('unavailable Atena prevents study, followup, routine and task generation while manual rules remain savable',()=>{
 const {dom,w,state,ctx}=boot(),p=ctx.plugins.projectsSystem.model.save({name:'Projeto sintético',goal:'Resultado definido',criteria:'Uma entrega',area:'estudos'});
 state.capabilities={automationAvailability:automationDiagnostic(false,'budget_exhausted')};
 state.disciplines.push({id:'gate-subject',name:'Matéria sintética',area:'estudos',projectIds:[p.id],project:p.id});state.studyPrograms.push({id:'gate-program',title:'Prática sintética',subject:'gate-subject',project:p.id,section:'',startDate:'2030-04-05',days:[5],minutes:25,time:'',area:'estudos',status:'active',active:true});
 state.followups.push({id:'gate-follow',title:'Acompanhar fonte',area:'pessoal',project:'',source:'Contexto sintético',intervalDays:2,nextCheckDate:'2030-04-05',expectedDate:'',status:'active',activeTaskId:null,history:[]});
 state.taskAutomation.policies.pessoal.mode='automatic';ctx.render();ctx.plugins.studyPrograms.beforeRender();ctx.plugins.planning.beforeRender();ctx.plugins.taskAutomation.beforeRender();ctx.actions['task-auto-review']();
 ctx.actions['living-rule-edit']({dataset:{kind:'habit'}});const form=dom.window.document.getElementById('living-rule-form') as HTMLFormElement;(form.elements.namedItem('title') as HTMLInputElement).value='Regra manual sintética';form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(state.habits.length,1);assert.equal(state.routineOccurrences.length,0);ctx.actions['living-generate']();
 assert.equal(state.tasks.length,0);assert.equal(state.notifications.length,0);assert.equal(state.taskAutomation.jobs.length,0);assert.equal(state.routineOccurrences.length,0);
 state.capabilities.automationAvailability=automationDiagnostic();ctx.render();assert.equal(state.tasks.filter((t:any)=>t.studyProgramId==='gate-program').length,1);assert.equal(state.tasks.filter((t:any)=>t.followupId==='gate-follow').length,1);assert.ok(state.routineOccurrences.length>0);const ids=state.tasks.map((t:any)=>t.id);ctx.render();ctx.render();assert.deepEqual(state.tasks.map((t:any)=>t.id),ids);assert.equal(state.studyLogs.length,0);dom.window.close();
});

test('existing alarms, manual occurrence completion and undo survive unavailable Atena; new alerts do not',()=>{
 const {dom,state,ctx}=boot();state.capabilities={automationAvailability:automationDiagnostic()};state.tasks.push({id:'gate-alert-task',title:'Tarefa existente',area:'pessoal',status:'a_fazer',date:'',dueType:'meta'});
 const notice=ctx.plugins.alerts.announceTask('gate-alert-task');assert.ok(notice);state.capabilities.automationAvailability=automationDiagnostic(false,'provider_error');ctx.plugins.alerts.onRender();assert.equal(dom.window.document.getElementById('proactive-alert')!.hidden,false);
 state.tasks.push({id:'gate-alert-new',title:'Outra tarefa',area:'pessoal',status:'a_fazer',date:'',dueType:'meta'});assert.equal(ctx.plugins.alerts.announceTask('gate-alert-new'),undefined);assert.equal(state.notifications.length,1);
 ctx.actions['alarm-dismiss']({dataset:{id:notice.id}});assert.equal(notice.dismissed,true);
 state.habits.push({id:'gate-habit',title:'Hábito existente',kind:'habit',area:'pessoal',days:[5],minutes:10,time:'',steps:[],active:true});state.routineOccurrences.push({id:'gate-occurrence',habit:'gate-habit',area:'pessoal',originalDate:'2030-04-05',date:'2030-04-05',time:'',minutes:10,status:'pending',steps:[],cancelled:false});
 ctx.actions['living-occurrence-done']({dataset:{id:'gate-occurrence'}});assert.equal(state.routineOccurrences[0].status,'done');dom.window.document.querySelector<HTMLButtonElement>('#toast [data-action="undo"]')!.click();assert.equal(state.routineOccurrences[0].status,'pending');assert.equal(state.routineOccurrences.length,1);dom.window.close();
});

test('day context saves manually and offers explicit preview instead of applying automation when Atena is unavailable',()=>{
 const {dom,state,ctx}=boot();state.capabilities={automationAvailability:automationDiagnostic(false,'budget_exhausted')};ctx.navigate('dashboard');const form=dom.window.document.getElementById('day-context-form') as HTMLFormElement;(form.elements.namedItem('text') as HTMLTextAreaElement).value='Preciso organizar a mochila.';(form.elements.namedItem('mode') as HTMLSelectElement).value='create';form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));assert.equal(state.dayInputs.pessoal.text,'Preciso organizar a mochila.');assert.equal(state.dayInputs.pessoal.mode,'create');assert.equal(state.tasks.length,0);assert.equal(state.planBatches.length,0);assert.ok(dom.window.document.getElementById('day-preview-form'));dom.window.close();
});

test('real runtime persists a manually saved rule before a separately flagged occurrence batch',async()=>{
 const {dom,w,state,projects,ctx,bridge}=boot(),sent:any[]=[];Object.defineProperty(globalThis,'navigator',{value:w.navigator,configurable:true});Object.assign(globalThis,{window:w,document:w.document});
 const capabilities={private:true,openai:true,automationAvailability:automationDiagnostic()},initial:any={schemaVersion:1,revision:1,serverTime:new Date().toISOString(),capabilities,entities:snapshot(state,projects).map(r=>({...r,version:1,deleted:false,updatedAt:new Date().toISOString()}))};let revision=1;
 const real=createCoordinator(initial,state,projects,{bootstrap:async()=>initial,execute:async command=>{sent.push(structuredClone(command));return {operationId:command.operationId,revision:++revision,replayed:false,entities:command.changes.map(c=>({kind:c.kind,id:c.id,scope:command.scope,area:c.data?.area||'pessoal',data:c.data||{},version:(c.expectedVersion||0)+1,deleted:c.op==='delete',updatedAt:new Date().toISOString()}))};}});
 Object.assign(bridge,{check:real.check,notice:real.notice,runAutomation:real.runAutomation});Object.defineProperty(bridge,'paused',{get:()=>real.paused});real.attach({render:ctx.render,notify:()=>{},context:ctx});const settle=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setTimeout(r,5));};await settle();sent.length=0;
 ctx.actions['living-rule-edit']({dataset:{kind:'habit'}});const form=w.document.getElementById('living-rule-form') as HTMLFormElement;(form.elements.namedItem('title') as HTMLInputElement).value='Regra com confirmação separada';form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();
 const manual=sent.find(c=>c.changes.some((r:any)=>r.kind==='routine')),generated=sent.find(c=>c.changes.some((r:any)=>r.kind==='routine_occurrence'));
 assert.ok(manual);assert.equal(manual.automation,undefined);assert.equal(manual.changes.some((r:any)=>r.kind==='routine_occurrence'),false);assert.ok(generated);assert.equal(generated.automation,true);assert.notEqual(manual.operationId,generated.operationId);assert.ok(state.routineOccurrences.length>0);
 state.capabilities.automationAvailability=automationDiagnostic(false,'budget_exhausted');sent.length=0;ctx.actions['living-occurrence-done']({dataset:{id:state.routineOccurrences[0].id}});await settle();assert.equal(state.routineOccurrences[0].status,'done');assert.ok(sent.length);assert.ok(sent.every(c=>c.automation===undefined));assert.equal(real.paused,false);dom.window.close();
});
test('date outside a monthly project goal stays uncommitted until explicit reason; month is not a fabricated day',()=>{
 const {dom,w,state,ctx}=boot(),p=ctx.plugins.projectsSystem.model.save({name:'Projeto com meta',goal:'Resultado',area:'pessoal',targetPrecision:'month',targetMonth:'2030-09'});assert.equal(p.targetDate,'');
 ctx.plugins.taskEditor.editor('',{project:p.id});const form=dom.window.document.getElementById('ts-task-form') as HTMLFormElement;
 (form.elements.namedItem('title') as HTMLInputElement).value='Ação após a meta';(form.elements.namedItem('plannedDate') as HTMLInputElement).value='2030-10-01';
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(state.tasks.length,0);assert.match(dom.window.document.getElementById('task-goal-warning')!.textContent!,/ultrapassa/);
 (form.elements.namedItem('goalReason') as HTMLInputElement).value='Esta ação é uma revisão posterior à entrega.';(form.elements.namedItem('goalAcknowledge') as HTMLInputElement).checked=true;form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(state.tasks.length,1);assert.equal(Context.hasGoalException(p,state.tasks[0]),true);ctx.closeDialog();ctx.plugins.projectsSystem.openProject(p.id);assert.match(dom.window.document.getElementById('main')!.textContent!,/Exceção confirmada/);dom.window.close();
});

test('milestone goal exception requires an explicit reason and is invalidated when the proposed date changes',()=>{
 const {dom,w,state,ctx}=boot(),p=ctx.plugins.projectsSystem.model.save({name:'Projeto com entrega',goal:'Entregar',area:'pessoal',targetPrecision:'month',targetMonth:'2030-09'});
 ctx.actions['projects-milestone']({dataset:{id:p.id}});const form=dom.window.document.getElementById('projects-milestone-form') as HTMLFormElement;
 const input=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;input('title').value='Entrega de teste';input('date').value='2030-10-01';input('date').dispatchEvent(new w.Event('input',{bubbles:true}));assert.match(dom.window.document.getElementById('project-goal-warning')!.textContent!,/ultrapassa/);assert.equal(state.milestones.length,0);
 input('goalReason').value='Revisão posterior';input('goalAcknowledge').checked=true;input('date').value='2030-11-01';input('date').dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(state.milestones.length,0);assert.equal(input('goalAcknowledge').checked,false);assert.equal(input('goalReason').value,'Revisão posterior');assert.equal(input('title').value,'Entrega de teste');
 input('goalReason').value='Entrega posterior aceita neste cenário';input('goalAcknowledge').checked=true;form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(state.milestones.length,1,dom.window.document.getElementById('projects-error')?.textContent||'');assert.equal(Context.hasGoalException(p,state.milestones[0],{kind:'milestone'}),true);dom.window.close();
});

test('task date and project changes warn before submit, preserve the draft and revoke only the old acknowledgment',()=>{
 const {dom,w,state,ctx}=boot(),p=ctx.plugins.projectsSystem.model.save({name:'Projeto setembro',goal:'Resultado',area:'pessoal',targetPrecision:'month',targetMonth:'2030-09'}),earlier=ctx.plugins.projectsSystem.model.save({name:'Projeto agosto',goal:'Resultado',area:'pessoal',targetPrecision:'month',targetMonth:'2030-08'});
 ctx.plugins.taskEditor.editor('',{project:p.id});const form=dom.window.document.getElementById('ts-task-form') as HTMLFormElement,field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;
 const edit=(name:string,value:string,type='input')=>{field(name).value=value;field(name).dispatchEvent(new w.Event(type,{bubbles:true}));};
 edit('title','Rascunho preservado');edit('description','Detalhe que permanece');edit('plannedDate','2030-10-01');assert.equal(state.tasks.length,0);assert.match(dom.window.document.getElementById('task-goal-warning')!.textContent!,/ultrapassa/);assert.equal(field('goalAcknowledge').checked,false);
 edit('goalReason','Ação posterior prevista');field('goalAcknowledge').checked=true;edit('plannedDate','2030-10-01','change');assert.equal(field('goalAcknowledge').checked,true);
 edit('project',earlier.id,'change');assert.equal(field('goalAcknowledge').checked,false);assert.equal(field('goalReason').value,'Ação posterior prevista');assert.equal(field('title').value,'Rascunho preservado');assert.equal(field('description').value,'Detalhe que permanece');
 edit('plannedDate','2030-07-01');assert.equal(dom.window.document.getElementById('task-goal-warning')!.textContent,'');assert.equal(state.tasks.length,0);
 edit('date','2030-10-15');assert.match(dom.window.document.getElementById('task-goal-warning')!.textContent!,/ultrapassa/);assert.equal(field('goalReason').value,'Ação posterior prevista');assert.equal(field('goalAcknowledge').checked,false);
 field('goalAcknowledge').checked=true;form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(state.tasks.length,1);assert.equal(Context.hasGoalException(earlier,state.tasks[0]),true);dom.window.close();
});

test('program end date warns immediately both during progressive creation and editing, without committing or losing the reason',()=>{
 const {dom,w,state,ctx}=boot(),p=ctx.plugins.projectsSystem.model.save({name:'Estudo até setembro',goal:'Aprender',area:'estudos',targetPrecision:'month',targetMonth:'2030-09'});
 ctx.plugins.taskEditor.editor('',{project:p.id});let form=dom.window.document.getElementById('ts-task-form') as HTMLFormElement;
 const field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;
 for(const name of ['linkStudy','studyRepeat']){field(name).checked=true;field(name).dispatchEvent(new w.Event('change',{bubbles:true}));}
 field('studyEndDate').value='2030-10-31';field('studyEndDate').dispatchEvent(new w.Event('input',{bubbles:true}));assert.match(dom.window.document.getElementById('task-goal-warning')!.textContent!,/ultrapassa/);assert.equal(state.studyPrograms.length,0);assert.equal(state.tasks.length,0);ctx.closeDialog();
 state.disciplines.push({id:'subject-goal-preview',name:'Matéria',area:'estudos',projectIds:[p.id],project:p.id});state.studyPrograms.push({id:'program-goal-preview',title:'Programa preservado',subject:'subject-goal-preview',project:p.id,section:'',startDate:'2030-04-05',endDate:'2030-09-30',days:[5],minutes:25,time:'',area:'estudos',status:'paused',active:false});
 ctx.actions['study-program-edit']({dataset:{id:'program-goal-preview'}});form=dom.window.document.getElementById('study-program-form') as HTMLFormElement;
 field('endDate').value='2030-10-31';field('endDate').dispatchEvent(new w.Event('input',{bubbles:true}));assert.match(dom.window.document.getElementById('study-program-goal')!.textContent!,/ultrapassa/);assert.equal(state.studyPrograms[0].endDate,'2030-09-30');
 field('goalReason').value='Extensão consciente';field('goalAcknowledge').checked=true;field('endDate').value='2030-11-30';field('endDate').dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(field('goalAcknowledge').checked,false);assert.equal(field('goalReason').value,'Extensão consciente');assert.equal(field('title').value,'Programa preservado');
 field('goalAcknowledge').checked=true;form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(state.studyPrograms[0].endDate,'2030-11-30');assert.equal(Context.hasGoalException(p,state.studyPrograms[0],{kind:'study_program'}),true);assert.equal(state.tasks.length,0);dom.window.close();
});
