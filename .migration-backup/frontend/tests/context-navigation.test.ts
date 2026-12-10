import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {createEmptyState} from '../src/data/adapter';
import * as Context from '../src/domain/context.mjs';

const base=fileURLToPath(new URL('../src/runtime/',import.meta.url));
const source=(path:string)=>readFileSync(base+path,'utf8');
function boot(){
  const dom=new JSDOM('<body>'+source('shell.html')+'</body>',{url:'https://private.test',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window as any;w.scrollTo=()=>{};w.setInterval=()=>0;w.setTimeout=()=>0;w.GNProduction={timezone:'Europe/Paris'};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  for(const path of ['domain.js','finance-domain.js','planning-domain.js','tasks/domain.js','modules.js','learning.js','living.js','finance-v2.js','experience.js','planning.js','alerts.js','capture.js','daily.js','tasks/editor.js','tasks/automation.js','tasks/system.js','projects/system.js','finance/system.js','study/system.js','health/system.js','routine/system.js','knowledge/system.js','workspaces.js']){
    w.eval(source(path));if(path==='planning-domain.js'){w.Context=Context;w.eval(source('context.js').replace(/^import[^\n]+\n/,''));}if(path==='study/system.js')w.eval(source('study/programs.js'));
  }
  w.eval(source('app.js').replace('export function mountRuntime','window.mountRuntime=function'));
  const state=createEmptyState('2030-04-05'),projects:any[]=[];
  const bridge={paused:false,check(){},attach(){},notice(fn:()=>void){fn();},updatePassword(){}};
  const ctx=w.mountRuntime({state,projects,today:'2030-04-05',bridge,signOut:async()=>{}});
  const go=(space:string,module:string)=>ctx.actions['workspace-module']({dataset:{space,module}});
  const field=(selector:string)=>dom.window.document.querySelector<HTMLInputElement>(selector)!;
  const submit=(id:string)=>dom.window.document.getElementById(id)!.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  return {dom,w,state,ctx,go,field,submit};
}
function subjects(state:any){state.disciplines.push(...['a','b'].map(id=>({id:'subject-'+id,name:'Matéria '+id.toUpperCase(),area:'estudos',projectIds:[],archived:false})));}

test('routine occurrence opened from History keeps its module, filter and focus through completion',()=>{
  const {dom,state,ctx,go,field}=boot();
  state.habits.push({id:'rule',title:'Sequência de teste',kind:'routine',area:'pessoal',active:false,days:[5],minutes:10,steps:[{id:'step',text:'Passo informado'}]});
  state.routineOccurrences.push({id:'occurrence',habit:'rule',area:'pessoal',originalDate:'2030-04-04',date:'2030-04-04',time:'',minutes:10,status:'pending',steps:[{id:'step',text:'Passo informado',done:false}]});
  state.routineLogs.push({id:'log',occurrence:'occurrence',habit:'rule',title:'Sequência de teste',date:'2030-04-05',status:'pending'});
  go('routine','history');state.routineHistoryFilter='today';ctx.render();
  const trigger=field('#main [data-action="living-open-occurrence"]');trigger.focus();trigger.click();
  assert.equal(state.routineTab,'history');assert.equal(state.routineHistoryFilter,'today');
  const step=field('#dialog [data-living-step]');assert.match(step.closest('label')!.textContent!,/Passo informado/);
  ctx.closeDialog();assert.equal(dom.window.document.activeElement,trigger);
  ctx.actions['living-occurrence-done']({dataset:{id:'occurrence'}});
  assert.equal(state.routineTab,'history');assert.equal(state.routineOccurrences[0].status,'pending');
  field('#dialog [data-living-step]').click();ctx.actions['living-occurrence-done']({dataset:{id:'occurrence'}});
  assert.equal(state.routineOccurrences[0].status,'done');assert.equal(state.routineTab,'history');
  assert.equal(field('#sidebar [data-module="history"]').getAttribute('aria-current'),'page');
  assert.equal(dom.window.document.querySelector('#main .tabs'),null);
  dom.window.close();
});

test('study creation inherits the selected active subject while explicit record context takes precedence',()=>{
  const {dom,state,ctx,go,field}=boot();subjects(state);go('study','materials');state.studySubjectFilter='subject-b';ctx.render();
  for(const [action,form] of [['study-material-edit','study-material-form'],['study-manual-session','study-session-form'],['learning-start','learning-start-form'],['learning-review-new','learning-review-form'],['learning-schedule','learning-schedule-form']]){
    ctx.actions[action]({dataset:{}});const select=field('#'+form+' [name="subject"]');
    assert.equal(select.value,'subject-b',action);assert.match(select.closest('label')!.textContent!,/Matéria/);ctx.closeDialog();
  }
  state.studyMaterials.push({id:'material-a',subject:'subject-a',title:'Material A',notes:'',reference:''});
  ctx.actions['study-material-edit']({dataset:{id:'material-a'}});assert.equal(field('#study-material-form [name="subject"]').value,'subject-a');ctx.closeDialog();
  state.studyLogs.push({id:'log-a',subject:'subject-a',date:'2030-04-04',durationSeconds:60,topic:'Tópico A'});
  ctx.actions['learning-review-new']({dataset:{log:'log-a'}});assert.equal(field('#learning-review-form [name="subject"]').value,'subject-a');ctx.closeDialog();
  state.disciplines[1].archived=true;ctx.actions['study-material-edit']({dataset:{}});assert.equal(field('#study-material-form [name="subject"]').value,'subject-a');
  dom.window.close();
});

test('material to review reveals the actual linked subject and open revision instead of hiding it',()=>{
  const {dom,state,ctx,go,field}=boot();subjects(state);state.studyMaterials.push({id:'material-b',subject:'subject-b',title:'Leitura B',notes:'',reference:''});
  go('study','materials');state.studySubjectFilter='subject-a';state.studyReviewFilter='closed';
  ctx.actions['study-material-open']({dataset:{id:'material-b'}});ctx.actions['study-material-review']({dataset:{id:'material-b'}});
  assert.equal(state.studyTab,'reviews');assert.equal(state.studySubjectFilter,'subject-b');assert.equal(state.studyReviewFilter,'open');
  assert.equal(state.reviews.length,1);assert.equal(state.reviews[0].material,'material-b');assert.match(field('#main').textContent!,/Leitura B/);
  assert.equal(field('#sidebar [data-module="reviews"]').getAttribute('aria-current'),'page');assert.equal(dom.window.document.querySelector('#main .tabs'),null);
  ctx.actions['workspace-open']({dataset:{space:'knowledge'}});ctx.actions['workspace-open']({dataset:{space:'study'}});
  assert.equal(state.studySubjectFilter,'subject-b');assert.equal(state.studyTab,'reviews');
  dom.window.close();
});

test('completed material session shows its actual subject despite a filter changed while the timer runs',()=>{
  const {dom,state,ctx,go,field,submit}=boot();subjects(state);state.studyMaterials.push({id:'material-b',subject:'subject-b',title:'Prática B',notes:'',reference:''});
  go('study','materials');state.studySubjectFilter='subject-a';ctx.actions['study-material-start']({dataset:{id:'material-b'}});
  assert.equal(state.studySubjectFilter,'subject-b');assert.equal(state.activeFocus.material,'material-b');
  state.studySubjectFilter='subject-a';state.activeFocus.running=false;state.activeFocus.accumulatedMs=65000;
  ctx.actions['learning-finish']({dataset:{}});submit('learning-finish-form');
  assert.equal(state.studyTab,'sessions');assert.equal(state.studySubjectFilter,'subject-b');assert.equal(state.studyLogs.length,1);
  assert.equal(state.studyLogs[0].subject,'subject-b');assert.equal(state.studyLogs[0].material,'material-b');assert.equal(state.studyLogs[0].durationSeconds,65);
  assert.match(field('#main').textContent!,/Prática B/);assert.equal(state.activeFocus,null);
  dom.window.close();
});

test('explicitly changing subject during creation shows the saved material, session and review in their current modules',()=>{
  const {dom,state,ctx,go,field,submit}=boot();subjects(state);go('study','materials');state.studySubjectFilter='subject-b';
  ctx.actions['study-material-edit']({dataset:{}});field('#study-material-form [name="subject"]').value='subject-a';field('#study-material-form [name="title"]').value='Fonte A';submit('study-material-form');
  assert.equal(state.studySubjectFilter,'subject-a');assert.match(field('#main').textContent!,/Fonte A/);
  go('study','sessions');state.studySubjectFilter='subject-a';ctx.actions['study-manual-session']({dataset:{}});
  field('#study-session-form [name="subject"]').value='subject-b';field('#study-session-form [name="topic"]').value='Prática informada B';field('#study-session-form [name="minutes"]').value='12';submit('study-session-form');
  assert.equal(state.studySubjectFilter,'subject-b');assert.equal(state.studyLogs[0].durationSeconds,720);assert.match(field('#main').textContent!,/Prática informada B/);
  state.studyReviewFilter='closed';ctx.actions['learning-review-new']({dataset:{}});field('#learning-review-form [name="subject"]').value='subject-a';field('#learning-review-form [name="title"]').value='Tópico A';submit('learning-review-form');
  assert.equal(state.studySubjectFilter,'subject-a');assert.equal(state.studyReviewFilter,'open');assert.match(field('#main').textContent!,/Tópico A/);
  dom.window.close();
});

test('knowledge modal keeps the source list context and health keeps an unsaved draft only in the same scope',()=>{
  const {dom,w,state,ctx,go,field}=boot();
  const source=ctx.plugins.knowledgeSystem.model.save({name:'Referência de teste',description:'Trecho sintético',area:'pessoal',kind:'reference'});
  go('knowledge','library');state.knowledgeQuery='Referência';ctx.render();ctx.plugins.knowledgeSystem.editor(source.id);
  assert.equal(state.knowledgeSection,'library');ctx.closeDialog();ctx.render();assert.equal(state.knowledgeQuery,'Referência');
  assert.equal(dom.window.document.querySelector('#main .tabs'),null);
  go('health','checkin');const note=field('#health-record-form [name="note"]');note.value='Rascunho de teste';note.dispatchEvent(new w.Event('input',{bubbles:true}));
  ctx.actions['workspace-open']({dataset:{space:'knowledge'}});ctx.actions['workspace-open']({dataset:{space:'health'}});
  assert.equal(state.healthTab,'checkin');assert.equal(field('#health-record-form [name="note"]').value,'Rascunho de teste');
  assert.equal(field('#sidebar [data-module="checkin"]').getAttribute('aria-current'),'page');assert.equal(dom.window.document.querySelector('#main .tabs'),null);
  state.scope='profissional';ctx.render();assert.doesNotMatch(field('#main').textContent!,/Rascunho de teste/);
  state.scope='pessoal';go('health','checkin');assert.equal(field('#health-record-form [name="note"]').value,'');assert.equal(state.wellness.length,0);
  dom.window.close();
});

test('scheduler goal notification opens the exact study program in its personal context and records reading',()=>{
  const {dom,state,ctx,field}=boot();subjects(state);
  ctx.projects.push({id:'study-project',name:'Projeto de teste',area:'estudos',goal:'Praticar'});
  for(const suffix of ['a','b'])state.studyPrograms.push({id:'program-'+suffix,title:'Programa '+suffix.toUpperCase(),subject:'subject-'+suffix,area:'estudos',project:'study-project',section:'',startDate:'2030-04-05',days:[5],minutes:25,status:'paused',active:false});
  state.notifications.push({id:'goal-notice',area:'estudos',title:'Rever meta',body:'Fonte sintética',route:'estudos',studyProgramId:'program-b',read:false});
  state.scope='estudos';ctx.navigate('notificacoes');ctx.actions['open-notification']({dataset:{id:'goal-notice'}});
  assert.equal(state.scope,'estudos');assert.equal(state.route,'estudos');assert.equal(state.studyTab,'overview');assert.equal(state.studySubjectFilter,'subject-b');
  assert.equal(state.notifications[0].read,true);assert.equal(field('#dialog-title').textContent,'Programa B');
  assert.equal(field('#dialog [data-action="study-program-edit"]').dataset.id,'program-b');assert.doesNotMatch(field('#dialog-body').textContent!,/indisponível/i);
  ctx.closeDialog();state.notifications[0].read=false;state.scope='profissional';ctx.navigate('notificacoes');ctx.actions['open-notification']({dataset:{id:'goal-notice'}});
  assert.equal(state.notifications[0].read,false);assert.equal(state.scope,'profissional');assert.equal((field('#dialog') as unknown as HTMLDialogElement).open,false);
  state.scope='pessoal';state.notifications[0].task='removed-task';ctx.actions['open-notification']({dataset:{id:'goal-notice'}});
  assert.equal(field('#dialog-title').textContent,'Programa B');assert.equal(state.notifications[0].read,true);
  dom.window.close();
});
