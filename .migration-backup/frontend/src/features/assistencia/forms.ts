import type {Entity,Scope} from '../../data/types';
import type {FormRequest,Reference,Suggestion} from './types';

interface Field {name?:string;label:string;kind?:string;multiple?:boolean;lines?:boolean;inputOnly?:boolean;boolean?:boolean;sensitive?:'finance'|'health';split?:boolean;selectedLabels?:boolean;dataValue?:string;}
interface Definition {kind:string;entityKind?:string|null;parentKind?:string;guidanceOnly?:boolean;sensitive?:'finance'|'health';fields:Record<string,Field>;}
export const definitions:Record<string,Definition>={
 'ts-task-form':{kind:'task',fields:{title:{label:'Título'},description:{label:'Descrição'},project:{label:'Projeto',kind:'project'},section:{label:'Etapa',kind:'project_section'},studySubjectId:{label:'Matéria',kind:'study_subject'}}},
 'projects-editor-form':{kind:'project',fields:{name:{label:'Nome'},goal:{label:'Resultado esperado'},criteria:{label:'Critério de conclusão'},description:{label:'Contexto e regras'}}},
 'projects-section-form':{kind:'project_section',fields:{name:{label:'Nome da etapa'},project:{label:'Projeto',kind:'project',inputOnly:true}}},
 'learning-subject-form':{kind:'study_subject',fields:{name:{label:'Nome'},goal:{label:'Objetivo'},projectIds:{label:'Projetos',kind:'project',multiple:true}}},
 'study-material-form':{kind:'study_material',fields:{title:{label:'Título'},notes:{label:'Anotação'},subject:{label:'Matéria',kind:'study_subject'}}},
 'learning-review-form':{kind:'study_review',fields:{title:{label:'Tópico'},subject:{label:'Matéria',kind:'study_subject'}}},
 'finance2-entry-form':{kind:'finance_obligation',fields:{title:{label:'Descrição'},direction:{label:'Natureza',inputOnly:true},categoryId:{name:'category',label:'Categoria',kind:'finance_category'},projectIds:{label:'Projetos',kind:'project',multiple:true}}},
 'living-rule-form':{kind:'routine',fields:{title:{label:'Nome'},description:{label:'Lembrete'},kind:{label:'Tipo',inputOnly:true},steps:{label:'Passos',lines:true}}},
 'knowledge-editor-form':{kind:'source',fields:{name:{label:'Título'},description:{label:'Descrição'},projectIds:{name:'projects',label:'Projetos',kind:'project',multiple:true}}}
};
const fact=(label:string,extra:Partial<Field>={}):Field=>({label,inputOnly:true,...extra});
const money=(label:string,extra:Partial<Field>={}):Field=>fact(label,{sensitive:'finance',...extra});
Object.assign(definitions,{
 'follow-edit-form':{kind:'followup',fields:{title:{label:'Assunto'},source:fact('Origem'),project:fact('Projeto',{kind:'project'}),intervalDays:fact('Intervalo'),nextCheckDate:fact('Próxima verificação'),expectedDate:fact('Data esperada')}},
 'projects-relation-form':{kind:'project_relation',entityKind:null,parentKind:'project',guidanceOnly:true,fields:{from:fact('Projeto de origem',{kind:'project'}),to:fact('Projeto de destino',{kind:'project'}),type:fact('Tipo de relação')}},
 'projects-references-form':{kind:'project_references',entityKind:null,parentKind:'project',guidanceOnly:true,fields:{project:fact('Projeto',{kind:'project'}),sourceIds:fact('Fontes selecionadas',{name:'sources',kind:'source',multiple:true,dataValue:'sourceId'})}},
 'projects-milestone-form':{kind:'milestone',fields:{title:{label:'Entrega'},criteria:{label:'Critério'},project:fact('Projeto',{kind:'project'}),date:fact('Data'),evidence:fact('Evidência'),done:fact('Concluído',{boolean:true})}},
 'ts-check-form':{kind:'checklist',entityKind:null,parentKind:'task',fields:{text:{label:'Passo'},task:fact('Tarefa',{kind:'task'})}},
 'study-program-form':{kind:'study_program',fields:{title:{label:'Prática'},targetLevel:fact('Objetivo de nível'),minutes:fact('Minutos'),time:fact('Horário'),startDate:fact('Início'),endDate:fact('Fim'),days:fact('Dias',{multiple:true})}},
 'learning-schedule-form':{kind:'study_schedule',fields:{topic:{label:'Tópico'},subject:fact('Matéria',{kind:'study_subject'}),day:fact('Dias',{multiple:true}),time:fact('Horário'),minutes:fact('Duração'),startDate:fact('Primeiro dia'),endDate:fact('Último dia')}},
 'learning-start-form':{kind:'study_schedule',entityKind:null,fields:{topic:{label:'Tópico'},subject:fact('Matéria',{kind:'study_subject'})}},
 'study-session-form':{kind:'study_session',entityKind:'study_log',guidanceOnly:true,fields:{topic:fact('Tópico'),subject:fact('Matéria',{kind:'study_subject'}),date:fact('Dia realizado'),minutes:fact('Minutos realizados')}},
 'learning-finish-form':{kind:'study_session',entityKind:null,guidanceOnly:true,fields:{topic:fact('Tópico realizado'),note:fact('Nota')}},
 'finance2-account-form':{kind:'finance_account',fields:{name:{label:'Nome'},nickname:{label:'Apelido'},bank:money('Instituição'),type:money('Tipo'),currency:money('Moeda'),opening:money('Saldo declarado'),date:money('Data do saldo')}},
 'finance2-category-form':{kind:'finance_category',fields:{name:{label:'Nome'},direction:fact('Natureza')}},
 'finance-system-budget-form':{kind:'finance_budget',guidanceOnly:true,sensitive:'finance',fields:{category:fact('Categoria',{kind:'finance_category'}),currency:fact('Moeda'),month:fact('Mês'),amount:fact('Limite declarado')}},
 'finance2-settle-form':{kind:'finance_settlement',entityKind:null,parentKind:'finance_obligation',guidanceOnly:true,sensitive:'finance',fields:{obligation:fact('Lançamento',{kind:'finance_obligation'}),account:fact('Conta',{kind:'finance_account'}),amount:fact('Valor declarado'),date:fact('Data efetiva')}},
 'finance2-transfer-form':{kind:'finance_transfer',entityKind:null,guidanceOnly:true,sensitive:'finance',fields:{from:fact('Conta de origem',{kind:'finance_account'}),to:fact('Conta de destino',{kind:'finance_account'}),amount:fact('Valor declarado'),date:fact('Data efetiva')}},
 'health-record-form':{kind:'health_checkin',guidanceOnly:true,sensitive:'health',fields:{mood:fact('Humor relatado'),energy:fact('Energia relatada'),sleep:fact('Sono relatado'),factors:fact('Fatores relatados',{name:'factor',multiple:true,selectedLabels:true}),date:fact('Data'),note:fact('Nota pessoal')}},
 'health-factor-form':{kind:'health_factor',guidanceOnly:true,sensitive:'health',fields:{name:fact('Fator relatado')}},
 'knowledge-document-form':{kind:'source_document',entityKind:null,parentKind:'source',guidanceOnly:true,fields:{source:fact('Fonte',{kind:'source'}),documentState:fact('Estado declarado'),evidence:fact('Evidência declarada'),validUntil:fact('Validade declarada')}},
 'day-context-form':{kind:'day_context',entityKind:null,guidanceOnly:true,fields:{text:fact('Contexto informado'),availableFrom:fact('Disponível a partir de'),availableTo:fact('Disponível até'),project:fact('Projeto',{kind:'project'}),mode:fact('Autonomia'),maxActions:fact('Limite'),includeBacklog:fact('Incluir tarefas flexíveis',{boolean:true})}},
 'living-postpone-form':{kind:'postpone',entityKind:null,parentKind:'routine_occurrence',guidanceOnly:true,fields:{date:fact('Novo dia'),time:fact('Horário'),originKind:fact('Tipo de origem'),originId:fact('Origem')}},
 'follow-postpone-form':{kind:'postpone',entityKind:null,parentKind:'followup',guidanceOnly:true,fields:{date:fact('Nova verificação'),originKind:fact('Tipo de origem'),originId:fact('Origem')}},
 'capture-form':{kind:'task',fields:{title:{label:'Título'}}}
} satisfies Record<string,Definition>);
Object.assign(definitions['ts-task-form'].fields,{date:fact('Prazo/meta'),plannedDate:fact('Dia planejado'),estimate:fact('Estimativa'),plannedTime:fact('Horário planejado'),priority:fact('Prioridade'),status:fact('Estado'),dueType:fact('Tipo de data'),dueTime:fact('Horário limite'),planningFlexible:fact('Planejamento flexível',{boolean:true}),waitingReason:fact('Motivo de espera'),labels:fact('Etiquetas',{split:true,multiple:true}),dependsOn:fact('Dependências',{multiple:true}),studyGoal:{label:'Objetivo de aprendizagem'},studyTargetLevel:fact('Nível ou resultado declarado'),studyDays:fact('Dias de estudo',{multiple:true}),studyMinutes:fact('Minutos por prática'),studyStartDate:fact('Início informado'),studyEndDate:fact('Fim informado'),studyTime:fact('Horário informado')});
Object.assign(definitions['projects-editor-form'].fields,{lifecycle:fact('Estado'),targetDate:fact('Meta'),targetMonth:fact('Mês da meta'),targetYear:fact('Ano da meta'),goalPrecision:fact('Precisão da meta',{name:'targetPrecision'})});
Object.assign(definitions['finance2-entry-form'].fields,{amount:money('Valor declarado'),currency:money('Moeda'),date:money('Vencimento'),mode:fact('Recorrência'),count:fact('Quantidade')});
Object.assign(definitions['living-rule-form'].fields,{minutes:fact('Duração'),weekdays:fact('Dias',{name:'day',multiple:true}),time:fact('Horário')});
Object.assign(definitions['learning-review-form'].fields,{date:fact('Data')});
Object.assign(definitions['study-material-form'].fields,{reference:fact('Referência')});
export function definitionFor(form:HTMLFormElement):Definition|undefined{
 if(form.id!=='capture-form')return definitions[form.id];
 const kind=controls(form,'kind')[0]?.value;
 if(kind==='finance')return {kind:'finance_obligation',fields:{title:{label:'Descrição'},direction:fact('Natureza',{name:'financeDirection'}),amount:money('Valor',{name:'financeAmount'}),currency:money('Moeda',{name:'financeCurrency'}),date:money('Vencimento',{name:'financeDate'}),categoryId:{label:'Categoria',name:'financeCategory',kind:'finance_category'},projectIds:{label:'Projetos',name:'financeProject',kind:'project',multiple:true}}};
 if(kind==='study')return {kind:'study_schedule',entityKind:null,fields:{topic:{label:'Tópico',name:'title'},subject:fact('Matéria',{name:'studySubject',kind:'study_subject'}),date:fact('Data',{name:'studyDate'}),time:fact('Horário',{name:'studyTime'}),minutes:fact('Duração',{name:'studyMinutes'})}};
 return {kind:'task',fields:{title:{label:'Título'},description:{label:'Descrição',name:'taskDescription'},project:{label:'Projeto',name:'taskProject',kind:'project'},estimate:fact('Estimativa',{name:'taskEstimate'}),date:fact('Prazo/meta',{name:'taskDate'}),plannedDate:fact('Dia planejado',{name:'taskPlannedDate'})}};
}

export const normalizeScope=(value:string):Scope=>value==='profissional'?'profissional':'pessoal';
export const fingerprint=(value:unknown)=>JSON.stringify(value);
export function controls(form:HTMLFormElement,name:string):Array<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>{return Array.from(form.elements).filter((e):e is HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement=>['INPUT','SELECT','TEXTAREA'].includes(e.tagName)&&(e as HTMLInputElement).name===name);}
type Control=ReturnType<typeof controls>[number];
type FormContext={scope:Scope;entities:Entity[];allowHealthContext?:boolean;allowFinanceContext?:boolean};
const isSelect=(e:Control):e is HTMLSelectElement=>e.tagName==='SELECT';
const isCheck=(e:Control):e is HTMLInputElement=>e.tagName==='INPUT'&&['checkbox','radio'].includes((e as HTMLInputElement).type);
const disabled=(e:Element)=>e.matches(':disabled');
const editable=(e:Control)=>!disabled(e)&&!('readOnly'in e&&e.readOnly)&&!(e.tagName==='INPUT'&&(e as HTMLInputElement).type==='hidden');
const available=(e:Entity,scope:Scope)=>e.scope===scope&&!e.deleted&&!e.data.archived&&!e.data.archived_at&&e.data.lifecycle!=='arquivado';
const optionEnabled=(e:HTMLOptionElement)=>!e.disabled&&!(e.parentElement?.tagName==='OPTGROUP'&&(e.parentElement as HTMLOptGroupElement).disabled);
const options=(e:Control)=>isSelect(e)?Array.from(e.options).filter(optionEnabled).map(o=>o.value):[e.value];
const enabledLink=(form:HTMLFormElement,name:string)=>controls(form,name).some(e=>isCheck(e)?e.checked:!!e.value);
function healthTask(form:HTMLFormElement,context?:FormContext){return form.id==='ts-task-form'&&(controls(form,'area')[0]?.value==='saude'||form.dataset.area==='saude'||context?.entities.some(e=>e.kind==='task'&&e.id===form.dataset.id&&e.scope===context.scope&&(e.area==='saude'||e.data.area==='saude')));}
function value(form:HTMLFormElement,name:string,field:Field):string|string[]|undefined{
 if(form.id==='ts-task-form'&&['studyGoal','studyTargetLevel','studyDays','studyMinutes','studyStartDate','studyEndDate','studyTime'].includes(name)&&(!enabledLink(form,'linkStudy')||name!=='studyGoal'&&!enabledLink(form,'studyRepeat')))return undefined;
 if(form.id==='living-rule-form'&&name==='kind')return ['habit','routine'].includes(form.dataset.kind||'')?form.dataset.kind:undefined;
 const inputs=controls(form,field.name||name).filter(e=>field.inputOnly||!disabled(e));
 if(!inputs.length){const definition=definitionFor(form);if(name==='project'&&form.dataset.project)return form.dataset.project;if(definition?.parentKind&&form.dataset.id){if(name==='originKind')return definition.parentKind;if(['task','obligation','source','originId','project','from'].includes(name))return form.dataset.id;}return undefined;}
 if(field.boolean)return inputs.some(e=>isCheck(e)?e.checked:e.value==='true')?'true':'false';
 if(form.id==='finance2-entry-form'&&name==='projectIds'&&!enabledLink(form,'linkProjects'))return [];
 if(form.id==='ts-task-form'&&name==='studySubjectId'&&!enabledLink(form,'linkStudy'))return '';
 if(field.dataValue)return inputs.filter(e=>isCheck(e)&&e.checked).map(e=>e.dataset[field.dataValue!]).filter((value):value is string=>!!value);
 if(field.selectedLabels)return [...new Set(inputs.flatMap(e=>isCheck(e)?(e.checked?[e.closest('label')?.textContent?.trim()||e.value]:[]):isSelect(e)?Array.from(e.selectedOptions).filter(optionEnabled).map(o=>o.textContent?.trim()||o.value):[]))];
 if(field.split)return [...new Set(inputs[0].value.split(',').map(s=>s.trim()).filter(Boolean))];
 if(field.multiple)return [...new Set(inputs.flatMap(e=>isSelect(e)?Array.from(e.selectedOptions).filter(optionEnabled).map(o=>o.value):isCheck(e)?(e.checked?[e.value]:[]):[e.value]).filter(Boolean))];
 if(field.lines){const lines=inputs[0].value.split('\n').map(s=>s.trim()).filter(Boolean);return lines.length<=6&&lines.every(s=>s.length<=160)&&new Set(lines).size===lines.length?lines:undefined;}
 return isCheck(inputs[0])?inputs.find(e=>isCheck(e)&&e.checked)?.value||'':inputs[0].value;
}
export function collectForm(form:HTMLFormElement,{scope,entities,instanceId,trigger='field_completed',allowHealthContext=false,allowFinanceContext=false}:FormContext&{instanceId:string;trigger?:FormRequest['trigger']}):FormRequest|null{
 let definition=definitionFor(form);if(!definition||!form.isConnected||form.dataset.scope&&form.dataset.scope!==scope)return null;
 if(definition.sensitive==='health'&&!allowHealthContext||definition.sensitive==='finance'&&!allowFinanceContext)return null;
 if(healthTask(form,{scope,entities}))definition={kind:'health_task',fields:{title:definition.fields.title}};
 if(scope==='profissional'&&['health_task','health_checkin','health_factor','study_subject','study_material','study_review','study_program','study_schedule','study_session','routine'].includes(definition.kind))return null;
 const entityKind=definition.entityKind!==undefined?definition.entityKind:definition.kind==='health_task'?'task':definition.kind,entityId=entityKind?form.dataset.id||null:null,known=entities.find(e=>e.id===entityId&&e.kind===entityKind);
 if(known&&!available(known,scope)||form.dataset.existing==='true'&&!known)return null;
 const row=known&&available(known,scope)?known:undefined;
 const fields:Record<string,string|string[]>={},references:Reference[]=[],requestedFields:string[]=[];
 for(const [name,field]of Object.entries(definition.fields)){
  if(field.sensitive==='finance'&&!allowFinanceContext||field.sensitive==='health'&&!allowHealthContext)continue;
  let v=value(form,name,field);if(v===undefined)continue;
  if(field.kind){const rows=(Array.isArray(v)?v:[v]).flatMap(id=>entities.filter(e=>e.id===id&&e.kind===field.kind&&available(e,scope)));v=field.multiple?rows.map(e=>e.id):rows[0]?.id||'';for(const linked of rows)if(!references.some(r=>r.kind===linked.kind&&r.id===linked.id))references.push({kind:linked.kind,id:linked.id,version:linked.version});}
  fields[name]=v;
  if(!field.inputOnly&&controls(form,field.name||name).some(editable))requestedFields.push(name);
 }
 const useful=Object.entries(fields).some(([name,v])=>!definition!.fields[name].kind&&(Array.isArray(v)?v.length>0:typeof v==='string'&&v.trim().length>=(definition!.guidanceOnly?1:4)));
 if(!requestedFields.length&&!definition.guidanceOnly||!useful&&!(definition.guidanceOnly&&references.length))return null;
 if(definition.parentKind&&form.dataset.id){const parent=entities.find(e=>e.id===form.dataset.id&&e.kind===definition!.parentKind&&available(e,scope));if(!parent)return null;if(!references.some(r=>r.kind===parent.kind&&r.id===parent.id))references.unshift({kind:parent.kind,id:parent.id,version:parent.version});}
 if(row&&!references.some(r=>r.kind===row.kind&&r.id===row.id))references.unshift({kind:row.kind,id:row.id,version:row.version});
 if(references.length>12)return null;
 return {purpose:'form_assist',requestId:crypto.randomUUID(),scope,references,trigger,form:{kind:definition.kind,instanceId,entityId:row?.id||null,entityVersion:row?.version||null,fields},requestedFields};
}
export function formFingerprint(request:FormRequest){return fingerprint({scope:request.scope,form:request.form,references:request.references,requestedFields:request.requestedFields});}
export function isCurrentFormResponse(form:HTMLFormElement,request:FormRequest,context:FormContext&{instanceId?:string;expiresAt?:string;now?:number}):boolean{
 if(context.scope!==request.scope||context.instanceId&&context.instanceId!==request.form.instanceId||context.expiresAt!==undefined&&!(Date.parse(context.expiresAt)>(context.now??Date.now())))return false;
 const fresh=collectForm(form,{...context,instanceId:context.instanceId||request.form.instanceId,trigger:request.trigger});
 return !!fresh&&formFingerprint(fresh)===formFingerprint(request);
}
export function suggestionLabel(form:HTMLFormElement,suggestion:Suggestion){return definitionFor(form)?.fields[suggestion.field]?.label||suggestion.field;}
export function canApply(form:HTMLFormElement,suggestion:Suggestion,context?:FormContext):boolean{
 const field=definitionFor(form)?.fields[suggestion.field];if(!form.isConnected||!field||field.inputOnly||healthTask(form,context)&&suggestion.field!=='title'||context&&form.dataset.scope&&form.dataset.scope!==context.scope)return false;
 if(form.id==='ts-task-form'&&suggestion.field==='studyGoal'&&!enabledLink(form,'linkStudy'))return false;
 if(field.lines&&value(form,suggestion.field,field)===undefined)return false;
 if(!!(field.multiple||field.lines)!==Array.isArray(suggestion.value))return false;
 const inputs=controls(form,field.name||suggestion.field).filter(editable);if(!inputs.length)return false;
 const values=Array.isArray(suggestion.value)?suggestion.value:[suggestion.value];
 if(values.some(v=>typeof v!=='string')||new Set(values).size!==values.length)return false;
 if(context&&suggestion.references.some(ref=>ref.kind!=='current_form'&&!context.entities.some(e=>e.id===ref.id&&e.kind===ref.kind&&e.version===ref.version&&available(e,context.scope))))return false;
 if(field.kind){
  const allowed=new Set(inputs.flatMap(options));
  if(!values.every(v=>v!=='__new__'&&allowed.has(v))||inputs.some(e=>e.required)&&!values.some(Boolean))return false;
  if(context&&values.some(id=>id&&!context.entities.some(e=>e.id===id&&e.kind===field.kind&&available(e,context.scope))))return false;
  const flag=form.id==='finance2-entry-form'&&suggestion.field==='projectIds'?'linkProjects':form.id==='ts-task-form'&&suggestion.field==='studySubjectId'?'linkStudy':null;
  return !flag||values.every(v=>!v)||enabledLink(form,flag)||controls(form,flag).some(editable);
 }
 const text=field.lines?values.join('\n'):suggestion.value;
 return (!field.lines||values.length<=6&&values.every(v=>v.length<=160))&&typeof text==='string'&&inputs.every(e=>(!e.required||!!text.trim())&&(isSelect(e)?options(e).includes(text):e.maxLength<0||text.length<=e.maxLength));
}
function changed(e:Control){const EventType=e.ownerDocument.defaultView!.Event;e.dispatchEvent(new EventType('input',{bubbles:true}));e.dispatchEvent(new EventType('change',{bubbles:true}));}
export function applySuggestion(form:HTMLFormElement,suggestion:Suggestion,context?:FormContext):boolean{
 if(!canApply(form,suggestion,context))return false;
 const field=definitionFor(form)!.fields[suggestion.field],inputs=controls(form,field.name||suggestion.field).filter(editable),values=Array.isArray(suggestion.value)?suggestion.value:[suggestion.value];
 const flag=form.id==='finance2-entry-form'&&suggestion.field==='projectIds'?'linkProjects':form.id==='ts-task-form'&&suggestion.field==='studySubjectId'?'linkStudy':null;
 if(flag&&values.some(Boolean)&&!enabledLink(form,flag)){const input=controls(form,flag).find(editable) as HTMLInputElement;input.checked=true;changed(input);}
 for(const e of inputs){if(isSelect(e)&&e.multiple){for(const o of e.options)if(optionEnabled(o))o.selected=values.includes(o.value);}else if(isCheck(e))e.checked=values.includes(e.value);else e.value=field.lines?values.join('\n'):values[0]||'';changed(e);}
 return true;
}


/** Every generated form must be assisted or have an explicit non-generative role. */
export const formExclusions:Record<string,string>={
 'login-form':'Credenciais de acesso.', 'verify-form':'Código de autenticação.', 'production-password':'Senha e confirmação.', 'atena-conversation':'Conversa usa seu próprio contrato guided_plan.',
 'intelligence-policy':'Permissões e autonomia são escolhas humanas.', 'task-auto-policy-form':'Permissões e limites são escolhas humanas.', 'task-auto-proposal-*':'Revisão de proposta já produzida, sem recursão de análises.',
 'daily-end-form':'Seleção e capacidade para prévia determinística do próximo dia.', 'daily-preview-form':'Aceite de alterações já calculadas.', 'day-preview-form':'Aceite de operações do contexto do dia.',
 'projects-complete-form':'Evidência e confirmação de conclusão humana.', 'projects-reopen-form':'Confirmação de reabertura.', 'projects-archive-form':'Confirmação de arquivamento.', 'projects-remove-section-form':'Confirmação e destino antes de remover etapa.',
 'projects-filter-form':'Busca e filtros locais.', 'ts-view-form':'Nome de um filtro salvo, sem novos dados de execução.', 'ts-bulk-form':'Seleção e confirmação de alteração em lote.',
 'finance2-cancel-series-form':'Confirmação de cancelamento.', 'finance2-reverse-form':'Motivo factual de estorno e confirmação financeira.', 'finance2-series-projects-form':'Seleção manual de vínculos da série financeira.',
 'health-filter-form':'Filtro local de relatos.', 'health-preferences-form':'Privacidade e lembretes escolhidos pelo dono.', 'health-export-form':'Exportação local escolhida pelo dono.',
 'knowledge-filter-form':'Busca e filtros locais.', 'knowledge-import-apply-form':'Revisão de importação determinística.', 'knowledge-review-form':'Marcação explícita de revisão.', 'knowledge-archive-form':'Confirmação de arquivo.',
 'xp-project-form':'Editor legado substituído pelo sistema Projetos.', 'xp-task-form':'Editor legado substituído pelo sistema Tarefas.', 'xp-section-form':'Editor legado substituído pelo sistema Projetos.', 'xp-milestone-form':'Editor legado substituído pelo sistema Projetos.', 'xp-source-form':'Editor legado substituído pelo sistema Conhecimento.',
 'living-health-form':'Registro legado substituído pelo sistema Saúde.', 'living-factor-form':'Editor legado substituído pelo sistema Saúde.'
};
