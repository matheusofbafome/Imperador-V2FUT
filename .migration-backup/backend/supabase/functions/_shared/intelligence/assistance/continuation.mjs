import {FORM_KIND,FORM_COMMIT_KINDS} from './form-fields.mjs';
import {assertRef,canonical,fail,TARGET_INTENTS,PERSONAL_INTENTS} from './contract.mjs';

export const refOf=row=>({kind:row.kind,id:row.id,version:row.version});
const active=row=>row&&!row.deleted&&!row.data.archived&&!row.data.archived_at&&row.data.lifecycle!=='arquivado';
const same=(a,b)=>a?.kind===b?.kind&&a?.id===b?.id;
const linked=(row,project)=>row.data.project===project||(row.data.projectIds||[]).includes(project);
const tokens=value=>new Set(String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z]{5,}/g)||[]);
const related=(a,b)=>[...tokens(a)].filter(t=>tokens(b).has(t)).length>=2;

/** Identity/relationship validation only. The SQL admission separately proves the receipt. */
export function committedRecord(snapshot,request){
 if(request.purpose!=='form_assist'||request.trigger!=='saved')return null;
 const form=request.form,fields=form.fields,ref=request.committedEntity||{kind:FORM_KIND[form.kind],id:form.entityId,version:form.entityVersion};assertRef(ref);
 if(!FORM_COMMIT_KINDS[form.kind]?.includes(ref.kind))fail('INVALID_REFERENCE');
 const row=snapshot.entities.find(r=>same(r,ref)&&r.scope===request.scope&&active(r)&&r.version===ref.version);if(!row)fail('STALE_REFERENCE');
 if(form.entityId&&FORM_KIND[form.kind]===ref.kind&&(row.id!==form.entityId||row.version!==form.entityVersion))fail('INVALID_REFERENCE');
 const exact=(value,wanted)=>!!wanted&&value===wanted;
 const transaction=()=>row.kind==='finance_transaction'?row:snapshot.entities.find(r=>r.kind==='finance_transaction'&&r.id===row.data.transactionId&&r.scope===request.scope&&active(r));
 let valid=true;
 if(form.kind==='checklist')valid=exact(row.id,fields.task);
 else if(form.kind==='project_relation')valid=exact(row.data.from,fields.from)&&exact(row.data.to,fields.to)&&exact(row.data.type,fields.type);
 else if(form.kind==='project_references')valid=row.kind==='project'?exact(row.id,fields.project):(fields.sourceIds||[]).includes(row.id)&&linked(row,fields.project);
 else if(form.kind==='source_document')valid=exact(row.id,fields.source);
 else if(form.kind==='day_context')valid=row.id==='day_context:'+request.scope;
 else if(form.kind==='postpone')valid=exact(row.id,fields.originId)&&exact(row.kind,fields.originKind);
 else if(form.kind==='study_schedule'&&row.kind!=='study_schedule')valid=exact(row.data.subject,fields.subject);
 else if(form.kind==='finance_settlement'){
  if(row.kind==='finance_obligation')valid=exact(row.id,fields.obligation);
  else {const tx=transaction();valid=!!tx&&exact(tx.data.obligation,fields.obligation)&&[tx.data.from,tx.data.to].includes(fields.account)&&(row.kind!=='finance_operation'||row.data.kind==='settle');}
 }else if(form.kind==='finance_transfer'){const tx=transaction();valid=!!tx&&tx.data.kind==='transfer'&&exact(tx.data.from,fields.from)&&exact(tx.data.to,fields.to)&&(row.kind!=='finance_operation'||row.data.kind==='transfer');}
 if(!valid)fail('INVALID_REFERENCE');return row;
}

/** Bounded next-step candidates from current structure; no factual content or arbitrary URL. */
export function buildContinuationOptions(snapshot,committed,form,scope,policy){
 if(!committed)return [];
 const rows=snapshot.entities.filter(r=>r.scope===scope&&active(r)),find=(kind,id)=>rows.find(r=>r.kind===kind&&r.id===id),options=[];
 const add=(intent,row,label,reason)=>{if(!row||!TARGET_INTENTS[intent]?.includes(row.kind)||scope==='profissional'&&PERSONAL_INTENTS.has(intent)||options.some(x=>x.intent===intent&&same(x.target,row)))return;if(row.kind==='source'&&(row.data.containsHealthData===true||['health','medical'].includes(row.data.sensitivity)))return;options.push({intent,target:refOf(row),label,reason,structural:['edit_project','create_section','create_task','create_study_schedule','review_routine'].includes(intent)});};
 const has=(kind,predicate)=>rows.some(r=>r.kind===kind&&predicate(r));
 const projectSteps=p=>{
  if(!p||p.data.lifecycle==='concluido')return;
  if(!String(p.data.goal||'').trim()||!String(p.data.criteria||'').trim())add('edit_project',p,'Definir o resultado e a conclusão','O projeto ainda tem resultado ou critério de conclusão em aberto.');
  const sections=rows.filter(r=>r.kind==='project_section'&&r.data.project===p.id),tasks=rows.filter(r=>r.kind==='task'&&r.data.project===p.id);
  if(!sections.length)add('create_section',p,'Definir a primeira etapa','Ainda não há etapas neste projeto.');
  const empty=sections.find(s=>!tasks.some(t=>t.data.section===s.id));if(empty)add('create_task',empty,'Criar uma ação para esta etapa','Esta etapa ainda não possui uma tarefa.');else if(!tasks.length)add('create_task',p,'Definir a primeira ação','Ainda não há tarefas neste projeto.');
  if((p.data.targetDate||p.data.targetMonth||p.data.targetYear)&&!has('milestone',m=>m.data.project===p.id))add('create_milestone',p,'Definir um marco verificável','O projeto tem uma meta declarada e ainda não possui marco. A data do marco será escolhida por você.');
  if(!(p.data.sourceRefs||[]).length&&!has('source',s=>linked(s,p.id))&&rows.some(r=>r.kind==='source'&&policy.allowedSourceIds.includes(r.id)&&related(p.data.name+' '+p.data.goal,r.data.name)))add('add_reference',p,'Organizar as referências','Há uma fonte autorizada com tema relacionado; vincule somente se ela for útil ao projeto.');
  if(!has('project_relation',r=>r.data.from===p.id||r.data.to===p.id)&&rows.some(r=>r.kind==='project'&&r.id!==p.id&&r.data.lifecycle!=='concluido'&&related(p.data.name+' '+p.data.goal,r.data.name+' '+r.data.goal)))add('review_project_relations',p,'Revisar relações entre projetos','Há outro projeto com tema semelhante; confira se existe relação real antes de vincular.');
 };
 const subjectSteps=s=>{
  if(!s)return;
  if(!has('study_schedule',r=>r.data.subject===s.id)&&!has('study_program',r=>r.data.subject===s.id))add('create_study_schedule',s,'Planejar uma prática de estudo','Esta matéria ainda não possui cronograma ou programa de prática.');
  if(!has('study_material',r=>r.data.subject===s.id))add('add_study_material',s,'Organizar um material','Esta matéria ainda não possui material vinculado.');
 };
 const r=committed,d=r.data;
 if(r.kind==='project')projectSteps(r);
 else if(['project_section','milestone'].includes(r.kind))projectSteps(find('project',d.project));
 else if(r.kind==='project_relation')projectSteps(find('project',d.from));
 else if(r.kind==='task'){
  if(d.studySubjectId)subjectSteps(find('study_subject',d.studySubjectId));
  if(!d.done&&!['concluida','cancelada'].includes(d.status)&&!String(d.description||'').trim())add('open_task',r,'Conferir os detalhes da ação','A tarefa está salva e sua descrição ainda está vazia; complete-a somente se ajudar a executar.');
  if(d.project)projectSteps(find('project',d.project));
 }else if(r.kind==='study_subject')subjectSteps(r);
 else if(['study_schedule','study_program','study_plan','study_material','study_log','study_review'].includes(r.kind)){
  const subject=find('study_subject',d.subject);if(r.kind==='study_log'&&!has('study_review',x=>x.data.session===r.id))add('schedule_study_review',r,'Planejar uma revisão','Esta sessão ainda não possui revisão vinculada; escolha o momento conforme sua necessidade.');
  subjectSteps(subject);
 }else if(r.kind==='followup'){if(!d.project)add('review_followup',r,'Conferir o acompanhamento','O acompanhamento está salvo; confira se precisa de um vínculo de projeto.');}
 else if(r.kind==='day_context')add('review_day_plan',r,'Conferir o plano do dia','O contexto do dia foi salvo; revise o plano antes de aplicar qualquer ação.');
 else if(r.kind.startsWith('finance_')){
  // With history disabled, use only the confirmed form/receipt identities, never balances or other records.
  if(r.kind==='finance_account'&&policy.allowFinanceContext&&!has('finance_obligation',x=>x.data.accountId===r.id))add('create_finance_obligation',r,'Organizar um compromisso','A conta está salva; registre um compromisso apenas se houver algo a pagar ou receber.');
  else if(r.kind==='finance_category'&&policy.allowFinanceContext&&!has('finance_budget',x=>x.data.categoryId===r.id))add('review_finance_budget',r,'Revisar o orçamento da categoria','Esta categoria ainda não possui orçamento. Valores e período serão escolhidos por você.');
  else if(['finance_transaction','finance_operation'].includes(r.kind)){
   const obligation=find('finance_obligation',d.obligation||d.targetId);if(obligation)add('open_finance_obligation',obligation,'Conferir o lançamento','A operação foi confirmada. Confira o lançamento associado sem repetir a baixa.');
   else {const account=find('finance_account',form.fields.from);if(account)add('open_finance_account',account,'Conferir a conta de origem','A operação foi confirmada. Consulte a conta sem repetir a transferência.');}
  }
 }else if(r.kind==='routine'){if(!d.steps?.length&&d.kind==='routine')add('review_routine',r,'Detalhar os passos da rotina','A sequência ainda não possui passos; acrescente os que fizerem sentido.');}
 else if(r.kind==='health_factor')add('create_health_checkin',r,'Usar o fator em um registro','O fator está salvo e pode ser escolhido em um registro voluntário, se você quiser.');
 else if(r.kind==='source'){
  if(!Array.isArray(d.projectIds)||!d.projectIds.length)add('link_source_project',r,'Vincular a um projeto','A fonte está salva e ainda não está vinculada a um projeto; o vínculo é opcional.');
  if(d.kind==='document'&&!String(d.documentEvidence||'').trim())add('review_source_document',r,'Conferir o estado documental','O documento não possui evidência declarada. Não presuma envio ou aprovação.');
 }
 return options.slice(0,8);
}
export const optionMetadata=options=>options.map(({intent,target})=>({intent,target}));
export const sameOption=(step,option)=>step.intent===option.intent&&canonical(step.target)===canonical(option.target);
/** Only after a validated, paid model response; never a fallback for errors or unavailability. */
export function completeContinuation(proposal,context){
 if(context.input.assistanceMode!=='continuation'||proposal.nextSteps.length||proposal.questions.length)return proposal;
 const option=context.input.continuationOptions.find(x=>x.structural);
 if(!option)return proposal;
 return {...proposal,message:'Pela estrutura salva, este é um próximo passo possível.',nextSteps:[{id:'continuar',intent:option.intent,target:option.target,label:option.label,reason:option.reason}]};
}
export const continuationState=(context,proposal)=>context.input.assistanceMode==='continuation'?(proposal.nextSteps.length?'next_step':proposal.questions.length?'question':'sufficient'):undefined;
