import type {Entity,Scope} from '../../data/types';
import type {NextStep,Reference} from './types';
import {normalizeScope,controls} from './forms';
type Bag=Record<string,any>;
const intents:Record<string,readonly string[]>={open_project:['project'],create_section:['project'],create_task:['project','project_section','study_subject'],link_study_subject:['task','project'],open_studies:['study_subject'],add_reference:['project','task','study_subject'],open_routine:['routine'],open_source:['source'],categorize_obligation:['finance_obligation'],edit_project:['project'],create_milestone:['project'],review_project_relations:['project'],create_study_schedule:['study_subject'],add_study_material:['study_subject'],schedule_study_review:['study_subject','study_log','study_material'],open_task:['task'],review_checklist:['task'],review_followup:['followup'],review_day_plan:['day_context'],open_finance_account:['finance_account'],review_finance_budget:['finance_budget','finance_category','finance_account','finance_obligation','finance_operation','finance_transaction'],create_finance_obligation:['finance_account','finance_category','finance_budget'],open_finance_obligation:['finance_obligation'],review_routine:['routine','routine_occurrence'],open_health_history:['health_checkin','health_factor'],create_health_checkin:['health_factor'],review_source_document:['source'],link_source_project:['source']};
const available=(e:Entity,scope:Scope)=>e.scope===scope&&!e.deleted&&!e.data.archived&&!e.data.archived_at&&e.data.lifecycle!=='arquivado';
export function verifiedTarget(target:Reference,entities:Entity[],scope:Scope):Entity|undefined{if(!target||typeof target.id!=='string'||!target.id||!Number.isSafeInteger(target.version)||Number(target.version)<1)return;return entities.find(e=>e.kind===target.kind&&e.id===target.id&&e.version===target.version&&available(e,scope));}
const change=(element:Element)=>element.dispatchEvent(new element.ownerDocument.defaultView!.Event('change',{bubbles:true}));
function studyLink(form:HTMLFormElement|null,id?:string):boolean{
 if(!form)return false;
 const link=controls(form,'linkStudy').find(e=>e.tagName==='INPUT'&&(e as HTMLInputElement).type==='checkbox') as HTMLInputElement|undefined;
 const select=controls(form,'studySubjectId').find(e=>e.tagName==='SELECT') as HTMLSelectElement|undefined;
 if(!link||!select||link.matches(':disabled')||select.matches(':disabled'))return false;
 if(id&&!Array.from(select.options).some(o=>o.value===id&&!o.disabled&&!(o.parentElement?.tagName==='OPTGROUP'&&(o.parentElement as HTMLOptGroupElement).disabled)))return false;
 link.checked=true;change(link);if(id){select.value=id;change(select);}select.focus();return true;
}
export function navigateStep(ctx:Bag,step:NextStep,entities:Entity[],scope:Scope):boolean{
 if(normalizeScope(ctx.state?.scope||'pessoal')!==scope||ctx.state?.activeFocus||ctx.plugins?.planning?.hasUnsavedDraft?.()||document.querySelector('dialog[open] form'))return false;
 const target=verifiedTarget(step?.target,entities,scope);if(!target||!intents[step.intent]?.includes(target.kind))return false;
 if(scope==='profissional'&&(/^study_|^health_|^routine/.test(target.kind)||step.intent==='link_study_subject'))return false;
 const act=(action:string,id=target.id,extra:Bag={})=>{if(typeof ctx.actions?.[action]!=='function')return false;const el=document.createElement('button');Object.assign(el.dataset,{id,...extra});ctx.actions[action](el);return true;};
 const nav=(route:string)=>{if(typeof ctx.navigate!=='function')return false;ctx.navigate(route);return true;};
 const selectField=(formId:string,name:string,value:string)=>{const form=document.getElementById(formId) as HTMLFormElement|null,control=form&&controls(form,name).find(e=>e.tagName==='SELECT'&&!e.matches(':disabled')) as HTMLSelectElement|undefined;if(!control||!Array.from(control.options).some(o=>o.value===value&&!o.disabled))return false;control.value=value;change(control);return true;};
 if(step.intent==='edit_project')return act('deep-edit-project');
 if(step.intent==='create_milestone')return act('projects-milestone');
 if(step.intent==='review_project_relations'){if(typeof ctx.openProject!=='function')return false;ctx.openProject(target.id,'dependencias');return true;}
 if(['open_task','review_checklist'].includes(step.intent)){if(typeof ctx.taskDetail!=='function')return false;ctx.taskDetail(target.id);return true;}
 if(step.intent==='review_followup')return act('follow-detail');
 if(step.intent==='review_day_plan'){if(typeof ctx.plugins?.tasksSystem?.openDayContext!=='function')return false;ctx.plugins.tasksSystem.openDayContext();return true;}
 if(step.intent==='create_study_schedule'){if(!act('learning-schedule',''))return false;return selectField('learning-schedule-form','subject',target.id);}
 if(step.intent==='add_study_material'){if(!act('study-material-edit',''))return false;return selectField('study-material-form','subject',target.id);}
 if(step.intent==='schedule_study_review'){
  const subject=target.kind==='study_subject'?target:entities.find(e=>e.kind==='study_subject'&&e.id===target.data.subject&&available(e,scope));if(!subject)return false;
  if(!act('learning-review-new','',target.kind==='study_log'?{log:target.id}:{}))return false;return selectField('learning-review-form','subject',subject.id);
 }
 if(step.intent==='open_finance_account'){if(!nav('financas'))return false;return act('finance2-account-statement');}
 if(step.intent==='open_finance_obligation'){if(!nav('financas'))return false;return act('finance2-detail');}
 if(step.intent==='review_finance_budget'){
  if(target.kind==='finance_budget')ctx.state.financePlanning={...ctx.state.financePlanning,scope,month:target.data.month,currency:target.data.currency};
  ctx.state.financeTab='planning';return nav('financas');
 }
 if(step.intent==='create_finance_obligation'){
  if(!act('finance2-new',''))return false;const category=target.kind==='finance_category'?target:target.kind==='finance_budget'?entities.find(e=>e.kind==='finance_category'&&e.id===target.data.categoryId&&available(e,scope)):undefined;
  if(category){selectField('finance2-entry-form','direction',String(category.data.direction||''));selectField('finance2-entry-form','category',category.id);}return true;
 }
 if(step.intent==='review_routine')return target.kind==='routine_occurrence'?act('living-open-occurrence'):act('living-rule-edit',target.id,{kind:target.data.kind==='habit'?'habit':'routine'});
 if(step.intent==='open_health_history'){ctx.state.healthTab='history';if(target.kind==='health_checkin'&&target.data.date)ctx.state.healthQuery={from:target.data.date,to:target.data.date,mood:'',factor:''};return nav('saude');}
 if(step.intent==='create_health_checkin'){if(!nav('saude'))return false;return act('health-new','');}
 if(step.intent==='review_source_document')return target.data.kind==='document'&&act('knowledge-document');
 if(step.intent==='link_source_project')return act('knowledge-edit');
 if(step.intent==='open_project'&&target.kind==='project'){if(typeof ctx.openProject!=='function')return false;ctx.openProject(target.id);return true;}
 if(step.intent==='create_section'&&target.kind==='project')return act('projects-section');
 if(step.intent==='create_task'){
  if(target.kind==='project_section'&&!entities.some(e=>e.kind==='project'&&e.id===target.data.project&&available(e,scope)))return false;
  const options=target.kind==='project'?{project:target.id}:target.kind==='project_section'?{project:target.data.project,section:target.id}:{studySubjectId:target.id};
  if(typeof ctx.plugins?.taskEditor?.editor!=='function')return false;
  ctx.plugins.taskEditor.editor('',options);
  return target.kind!=='study_subject'||studyLink(document.getElementById('ts-task-form') as HTMLFormElement|null,target.id);
 }
 if(step.intent==='link_study_subject'){
  if(target.kind==='task'){if(!act('ts-edit'))return false;return studyLink(document.getElementById('ts-task-form') as HTMLFormElement|null);}
  if(target.kind==='project'){
   if(!act('learning-subject',''))return false;
   const form=document.getElementById('learning-subject-form') as HTMLFormElement|null,input=form&&controls(form,'projectIds').find(e=>e.value===target.id&&!e.matches(':disabled')) as HTMLInputElement|undefined;if(!input)return false;input.checked=true;change(input);return true;
  }
 }
 if(step.intent==='open_studies'&&target.kind==='study_subject'){if(typeof ctx.plugins?.learning?.openSubject!=='function')return false;ctx.plugins.learning.openSubject(target.id);return true;}
 if(step.intent==='open_routine'&&target.kind==='routine')return act('living-rule-edit',target.id,{kind:target.data.kind==='habit'?'habit':'routine'});
 if(step.intent==='open_source'&&target.kind==='source')return act('source-detail');
 if(step.intent==='categorize_obligation'&&target.kind==='finance_obligation')return act('finance2-edit');
 if(step.intent==='add_reference'){
  if(target.kind==='project')return act('projects-references');
  if(typeof ctx.navigate!=='function')return false;ctx.navigate('conhecimento');return true;
 }
 return false;
}
