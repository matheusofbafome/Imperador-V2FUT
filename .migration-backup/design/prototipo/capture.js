'use strict';
(function(root){
  const scopeOf=value=>value==='profissional'?'profissional':'pessoal';
  const text=value=>String(value??'').trim();
  const projectActive=p=>p&&!p.archived&&p.lifecycle!=='arquivado';
  const stable=value=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
  function requireDate(value,D,label,optional=false){if((!value&&!optional)||(value&&!D.validDate(value)))throw Error(label+' inválida.');}
  function buildRecord(model,input,{projects,today,scope,D,F,L,P}){
    const kind=text(input.kind),id=text(input.id),title=text(input.title),area=text(input.area);
    if(!id||!['task','study','finance'].includes(kind))throw Error('Escolha um tipo de registro válido.');
    if(!title||title.length>140)throw Error('Escreva um título de até 140 caracteres.');
    if(!['pessoal','estudos','profissional'].includes(area)||scopeOf(area)!==scopeOf(scope))throw Error('O registro precisa pertencer ao espaço aberto.');
    if(input.scopeAtOpen!==undefined&&input.scopeAtOpen!==scope)throw Error('O espaço mudou. Feche a captura e abra novamente.');
    if(!D.validDate(today))throw Error('Data de referência indisponível.');
    const project=id=>{const p=projects.find(p=>p.id===id);if(!projectActive(p)||scopeOf(p.ambito||p.area)!==scopeOf(area))throw Error('Selecione um projeto ativo do mesmo espaço.');return p;};
    if(kind==='task'){
      const projectId=text(input.project),date=text(input.date),plannedDate=text(input.plannedDate),estimate=Number(input.estimate),priority=text(input.priority),dueType=text(input.dueType||'meta'),description=text(input.description);
      if(projectId)project(projectId);
      requireDate(date,D,'Data do prazo/meta',true);requireDate(plannedDate,D,'Data planejada',true);
      if(plannedDate&&plannedDate<today)throw Error('Planeje a nova tarefa para hoje ou uma data futura.');
      if(!['alta','normal','baixa'].includes(priority)||!['meta','prazo'].includes(dueType))throw Error('Selecione prioridade e tipo de data válidos.');
      if(dueType==='prazo'&&date&&plannedDate>date)throw Error('O dia planejado ultrapassa o prazo confirmado.');
      if(!Number.isInteger(estimate)||estimate<1||estimate>1440)throw Error('Estimativa entre 1 e 1440 minutos.');
      if(description.length>2000)throw Error('Use uma descrição de até 2000 caracteres.');
      if(input.planningFlexible&&!plannedDate)throw Error('Defina um dia planejado antes de permitir replanejamento.');
      const record={id,title,description,area,project:projectId,date,plannedDate,priority,dueType,estimate,dueTime:'',plannedTime:'',planningFlexible:input.planningFlexible===true,scheduleLocked:false,section:'',checklist:[],origin:'Captura rápida'};
      D.setTaskStatus(record,projectId?'a_fazer':'inbox');
      return {kind,record,collection:'tasks',route:'tarefas'};
    }
    if(kind==='study'){
      if(area!=='estudos'||scopeOf(scope)!=='pessoal')throw Error('Estudos pertencem ao espaço pessoal.');
      const subject=model.disciplines.find(s=>s.id===text(input.subject)&&!s.archived&&scopeOf(s.ambito||s.area)==='pessoal');
      if(!subject)throw Error('Escolha uma matéria ativa de Estudos.');
      const projectIds=L.projectIdsFor(subject);L.projectFields(projectIds,projects,subject.project);
      const date=text(input.date),time=text(input.time),minutes=Number(input.minutes);
      requireDate(date,D,'Data do estudo');if(date<today)throw Error('Planeje o estudo para hoje ou uma data futura.');
      if(!Number.isInteger(minutes)||minutes<5||minutes>240)throw Error('Duração entre 5 e 240 minutos.');
      const problem=P.slotsConflict(time,minutes,P.busySlots(model,date,'pessoal'));
      if(problem)throw Error(problem);
      return {kind,record:{id,subject:subject.id,topic:title,date,time,minutes,task:null},collection:'studyPlans',route:'estudos'};
    }
    const direction=text(input.direction),currency=text(input.currency),dueDate=text(input.date),categoryId=text(input.categoryId);
    if(!['pay','receive'].includes(direction))throw Error('Escolha pagar ou receber.');
    if(!['EUR','BRL','USD'].includes(currency))throw Error('Escolha a moeda do lançamento.');
    requireDate(dueDate,D,'Data de vencimento');F.categoryFor(model.finance,categoryId,direction,area);
    const links=F.validateProjectLinks(projects,{projectIds:input.projectIds},area);links.projectIds.forEach(project);
    const amountCents=F.money(input.amount);
    return {kind,record:{id,title,direction,currency,dueDate,categoryId,amountCents,area,...links,archived:false},collection:'obligations',route:'financas'};
  }
  function createService(model,environment){
    const requests=new Map();
    return {create(input){
      if(model.demoState==='offline')throw Error('Sem conexão. Volte ao estado Normal para criar registros.');
      const signature=stable(input),prior=requests.get(input.id);
      if(prior){if(prior.signature!==signature)throw Error('Esta captura já foi usada. Abra uma nova captura.');return {...prior.result,duplicate:true};}
      const env=typeof environment==='function'?environment():environment,result=buildRecord(model,input,env);
      const records=result.kind==='finance'?model.finance.obligations:model[result.collection];
      if(records.some(record=>record.id===result.record.id))throw Error('Identificador já utilizado. Abra uma nova captura.');
      records.push(result.record);requests.set(input.id,{signature,result});return {...result,duplicate:false};
    }};
  }
  function shouldShortcut(event,{activeElement,dialogOpen,hasFocus=true}={}){
    if(event.defaultPrevented||event.repeat||event.isComposing||event.altKey||event.shiftKey||!(event.ctrlKey||event.metaKey)||text(event.key).toLowerCase()!=='k'||dialogOpen||!hasFocus)return false;
    const editing=element=>!!element&&(['INPUT','TEXTAREA','SELECT'].includes(element.tagName)||element.isContentEditable||element.closest?.('[contenteditable="true"], [role="textbox"], [role="combobox"]'));
    return !editing(activeElement)&&!editing(event.target);
  }
  const logic={buildRecord,createService,shouldShortcut};
  if(typeof module!=='undefined'&&module.exports)module.exports=logic;
  root.GNCaptureLogic=logic;
  if(!root.document)return;
  root.GNCaptureInstall=function(ctx){
    const {state,projects,TODAY,$,escape:esc,button,showDialog,closeDialog,notify,navigate,actions,mutationActions}=ctx;
    const D=root.GNDomain,F=root.GNFinanceDomain,L=root.GNLearningLogic,P=root.GNPlanningDomain;
    const service=createService(state,()=>({projects,today:TODAY,scope:state.scope,D,F,L,P}));
    let sequence=0,openedScope='',requestId='',draft={};
    const scopeLabel=()=>scopeOf(state.scope)==='profissional'?'Profissional':'Pessoal';
    const options=(entries,value)=>entries.map(([id,name])=>`<option value="${esc(id)}"${id===value?' selected':''}>${esc(name)}</option>`).join('');
    const field=(label,name,value='',type='text',attrs='')=>`<label class="form-field">${label}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
    const select=(label,name,entries,value,attrs='')=>`<label class="form-field">${label}<select name="${name}" ${attrs}>${options(entries,value)}</select></label>`;
    const availableProjects=()=>projects.filter(p=>projectActive(p)&&scopeOf(p.ambito||p.area)===scopeOf(state.scope));
    const availableSubjects=()=>state.disciplines.filter(s=>!s.archived&&scopeOf(s.ambito||s.area)==='pessoal');
    function saveDraft(form){
      const fd=new FormData(form);for(const [name,value] of fd)if(name!=='financeProject')draft[name]=String(value);
      if(draft.kind==='finance')draft.financeProject=fd.getAll('financeProject').map(String);
      if(draft.kind==='task')draft.taskFlexible=fd.has('taskFlexible');
    }
    function fields(){
      const area=state.scope==='profissional'?'profissional':draft.area||state.scope;
      if(draft.kind==='task')return `<div class="form-grid">${select('Área','area',state.scope==='profissional'?[['profissional','Profissional']]:[['pessoal','Pessoal'],['estudos','Estudos']],area)}${select('Projeto (opcional)','taskProject',[['','Sem projeto · Inbox'],...availableProjects().map(p=>[p.id,p.name])],draft.taskProject||'')}${select('Prioridade','taskPriority',[['normal','Normal'],['alta','Alta'],['baixa','Baixa']],draft.taskPriority||'normal')}${field('Estimativa · minutos','taskEstimate',draft.taskEstimate||'15','number','required min="1" max="1440" step="1"')}${field('Dia planejado (opcional)','taskPlannedDate',draft.taskPlannedDate||'','date',`min="${TODAY}"`)}${field('Prazo/meta (opcional)','taskDate',draft.taskDate||'','date')}${select('Tipo de data','taskDueType',[['meta','Meta pessoal'],['prazo','Prazo confirmado']],draft.taskDueType||'meta')}</div><label class="checkbox-line"><input type="checkbox" name="taskFlexible"${draft.taskFlexible&&draft.taskPlannedDate?' checked':''}${draft.taskPlannedDate?'':' disabled'}>Permitir replanejamento do dia de execução</label><p class="capture-note">Opcional; exige dia planejado e preserva o prazo.</p><label class="form-field">Descrição (opcional)<textarea name="taskDescription" maxlength="2000">${esc(draft.taskDescription||'')}</textarea></label><p class="capture-note">Dia planejado não altera prazo. Sem projeto, a tarefa entra no Inbox.</p>`;
      if(draft.kind==='study'){
        const subject=availableSubjects().find(s=>s.id===draft.studySubject),ids=subject?L.projectIdsFor(subject):[];
        const projectNames=ids.map(id=>projects.find(p=>p.id===id)?.name||'Projeto indisponível').join(' · ');
        return `<p class="capture-note">Área: Estudos · espaço pessoal</p>${select('Matéria','studySubject',[['','Escolha uma matéria'],...availableSubjects().map(s=>[s.id,s.name])],draft.studySubject||'','required')}<p class="capture-note" id="capture-subject-projects">${subject?`Projetos da matéria: ${esc(projectNames||'Sem projeto')}`:'O horário usa os projetos vinculados à matéria, sem duplicar sessões.'}</p>${availableSubjects().length?'':'<p class="form-error">Cadastre uma matéria no módulo Estudos antes de planejar uma sessão.</p>'}<div class="form-grid">${field('Data','studyDate',draft.studyDate||TODAY,'date',`required min="${TODAY}"`)}${field('Horário','studyTime',draft.studyTime||'','time','required')}${field('Duração · minutos','studyMinutes',draft.studyMinutes||'30','number','required min="5" max="240" step="1"')}</div><p class="capture-note">Reserva um horário; não inicia cronômetro nem registra estudo realizado.</p>`;
      }
      const direction=draft.financeDirection||'pay',categories=state.finance.categories.filter(c=>!c.archived&&c.direction===direction&&scopeOf(c.area)===scopeOf(state.scope));
      return `<div class="form-grid">${select('Natureza','financeDirection',[['pay','Pagar · despesa'],['receive','Receber · receita']],direction)}${field('Valor','financeAmount',draft.financeAmount||'','text','required inputmode="decimal" placeholder="0,00"')}${select('Moeda','financeCurrency',[['','Escolha'],['EUR','EUR · euro'],['BRL','BRL · real'],['USD','USD · dólar']],draft.financeCurrency||'','required')}${field('Vencimento','financeDate',draft.financeDate||'','date','required')}${select('Categoria','financeCategory',[['','Escolha'],...categories.map(c=>[c.id,c.name])],draft.financeCategory||'','required')}</div><fieldset class="capture-projects"><legend>Projetos (opcional)</legend><p class="capture-note">Nenhum marcado: lançamento sem projeto.</p>${availableProjects().map(p=>`<label class="checkbox-line"><input type="checkbox" name="financeProject" value="${esc(p.id)}"${(draft.financeProject||[]).includes(p.id)?' checked':''}>${esc(p.name)}</label>`).join('')||'<p class="capture-note">Sem projetos ativos neste espaço.</p>'}</fieldset><p class="capture-note">Cria um lançamento avulso pendente. A conta é escolhida ao pagar ou receber; o caixa permanece igual. Fixos e parcelas ficam no módulo Finanças.</p>`;
    }
    function paintFields(){
      const region=$('capture-fields');if(!region)return;
      region.innerHTML=fields();$('capture-submit').textContent=draft.kind==='task'?'Criar tarefa':draft.kind==='study'?'Planejar estudo':'Criar lançamento';
      $('capture-error').textContent='';
    }
    function openCapture(kind='task'){
      if($('dialog').open)return false;
      if(state.demoState==='offline'){notify('Sem conexão. Volte ao estado Normal para criar registros.');return false;}
      if(kind==='study'&&scopeOf(state.scope)==='profissional'){notify('Estudos ficam no espaço pessoal.');return false;}
      if(!['task','study','finance'].includes(kind))kind='task';
      openedScope=state.scope;draft={kind,area:state.scope};
      const occupied=()=>[...state.tasks,...state.studyPlans,...state.finance.obligations].some(r=>r.id===requestId);
      do{requestId='capture-'+(++sequence);}while(occupied());
      showDialog('Captura rápida',`<form id="capture-form"><p class="capture-context">Espaço: <strong>${scopeLabel()}</strong> · somente nesta sessão</p>${select('O que deseja registrar?','kind',[['task','Tarefa'],...(scopeOf(state.scope)==='pessoal'?[['study','Estudo planejado']]:[]),['finance','Lançamento financeiro']],kind,'id="capture-type"')}${field('Título ou descrição breve','title','','text','required maxlength="140" placeholder="Uma ação ou registro fictício" autocomplete="off"')}<div id="capture-fields"></div><div id="capture-error" class="form-error" role="alert"></div><div class="dialog-actions">${button('Cancelar','close-dialog')}<button id="capture-submit" class="xp-button primary" type="submit">Criar</button></div></form>`);
      paintFields();$('capture-form').elements.title.focus();return true;
    }
    function inputFromDraft(){
      const common={id:requestId,kind:draft.kind,title:draft.title,scopeAtOpen:openedScope,area:draft.kind==='study'?'estudos':draft.kind==='finance'?openedScope:draft.area};
      if(draft.kind==='task')return {...common,project:draft.taskProject||'',date:draft.taskDate||'',plannedDate:draft.taskPlannedDate||'',planningFlexible:!!draft.taskFlexible&&!!draft.taskPlannedDate,estimate:draft.taskEstimate,priority:draft.taskPriority,dueType:draft.taskDueType,description:draft.taskDescription||''};
      if(draft.kind==='study')return {...common,subject:draft.studySubject,date:draft.studyDate,time:draft.studyTime,minutes:draft.studyMinutes};
      return {...common,direction:draft.financeDirection,amount:draft.financeAmount,currency:draft.financeCurrency,date:draft.financeDate,categoryId:draft.financeCategory,projectIds:draft.financeProject||[]};
    }
    function openResult(result){
      const record=result.record;
      if(result.kind==='task'){Object.assign(state,{taskView:'quadro',taskProjectFilter:'todos',taskWhenFilter:'todas',taskPriority:'todas',tasksTab:'abertas'});if(state.scope==='estudos'&&record.area==='pessoal')state.scope='pessoal';}
      if(result.kind==='study'){state.studyTab='plan';state.studyWeek=record.date;}
      if(result.kind==='finance'){state.financeTab=record.direction;Object.assign(state.finance2,{month:record.dueDate.slice(0,7),categoryId:'',accountId:'',projectId:'',currency:'',status:'active'});}
      closeDialog();navigate(result.route);
      notify(result.kind==='task'?'Tarefa criada.':result.kind==='study'?'Estudo planejado; tempo realizado permanece igual.':'Lançamento criado; caixa permanece igual.');
      if(result.kind==='task')ctx.taskDetail?.(record.id);
      else if(result.kind==='study')ctx.plugins.learning?.openStudyPlan(record.id);
      else ctx.plugins.finance?.openObligation(record.id);
    }
    actions['quick-capture']=element=>openCapture(element?.dataset?.kind||'task');mutationActions.add('quick-capture');
    document.addEventListener('change',event=>{
      const form=event.target.closest?.('#capture-form');if(!form)return;
      saveDraft(form);
      if(['kind','area','financeDirection','studySubject','taskPlannedDate'].includes(event.target.name)){
        const name=event.target.name;paintFields();form.elements[name]?.focus();
      }
    });
    document.addEventListener('submit',event=>{
      const form=event.target;if(form.id!=='capture-form')return;event.preventDefault();
      try{saveDraft(form);const result=service.create(inputFromDraft());if(!result.duplicate)openResult(result);}
      catch(error){const slot=$('capture-error');if(slot)slot.textContent=error.message;else notify(error.message);}
    });
    document.addEventListener('keydown',event=>{
      if(!shouldShortcut(event,{activeElement:document.activeElement,dialogOpen:$('dialog').open,hasFocus:document.hasFocus()}))return;
      event.preventDefault();openCapture();
    });
    return {openCapture};
  };
})(typeof window==='undefined'?globalThis:window);
