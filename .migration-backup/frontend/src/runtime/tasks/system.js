'use strict';
(function(root){
  const filterDefaults={query:'',project:'all',priority:'all',status:'all',date:'all',records:'active'};
  const sectionNames={central:'Central',inbox:'Entrada',execution:'Execução',calendar:'Agenda',followups:'Acompanhamentos',review:'Revisão',automation:'Automação'};
  const sections=[['central','Central','dashboard','home'],['inbox','Entrada','tarefas','document','tasksSection','inbox'],['execution','Execução','tarefas','task','tasksSection','execution'],['calendar','Agenda','calendario','calendar'],['followups','Acompanhamentos','tarefas','document','tasksSection','followups'],['review','Revisão','tarefas','folder','tasksSection','review'],['automation','Automação','tarefas','gear','tasksSection','automation']];
  const priorities={urgente:'Urgente',alta:'Alta',normal:'Normal',baixa:'Baixa',nenhuma:'Sem prioridade'};
  const statuses={inbox:'Entrada',a_fazer:'A fazer',em_andamento:'Em andamento',aguardando:'Aguardando',concluida:'Concluídas',cancelada:'Canceladas'};
  const reviewNames={overdue:'Prazo vencido',replan:'Replanejar',noProject:'Sem projeto',unscheduled:'Sem planejamento',waiting:'Aguardando',blocked:'Bloqueadas',completed:'Concluídas',cancelled:'Canceladas',archived:'Arquivadas'};
  const clone=value=>JSON.parse(JSON.stringify(value));
  function install(ctx){
    const {state,projects,TODAY,$,escape:safe,icon,button,heading,render,navigate,showDialog,closeDialog,notify,actions,mutationActions,projectFor,daysLabel}=ctx;
    const P=root.GNPlanningDomain,TD=root.GNTasksDomain.createDomain(P),experience=ctx.plugins.experience,planning=ctx.plugins.planning;
    TD.ensure(state);state.tasksSection=state.tasksSection||'execution';state.tasksFilters={...filterDefaults,...state.tasksFilters};state.taskSavedViews=state.taskSavedViews||[];state.tasksViewId=state.tasksViewId||'';state.tasksReviewGroup=state.tasksReviewGroup||'overdue';
    let serial=0,selection=new Set(),selectionKey='',lastFilterSignature='',bulkDraft=null;const lastBatches=new Map();
    const uid=prefix=>`${prefix}-${crypto.randomUUID()}`;
    const visible=t=>TD.visible(t,state.scope),all=()=>state.tasks.filter(visible),dates=t=>P.classifyTaskDates(t,TODAY),blockers=t=>TD.blockers(state,t,projects);
    const contextualProject=id=>{const p=projectFor(id);return p&&visible(p)?p:null;};
    const isArchived=t=>!!(t.archived||t.archived_at),isCancelled=t=>t.status==='cancelada';
    const editable=()=>{if(state.demoState!=='offline')return true;notify('Sem conexão. Reconecte para editar.');return false;};
    const currentSection=()=>state.route==='dashboard'?'central':state.route==='calendario'?'calendar':state.tasksSection;
    function syncNavigation(){
      if(state.taskView==='followups'){state.tasksSection='followups';state.taskView='quadro';}
      if(!['inbox','execution','followups','review','automation'].includes(state.tasksSection))state.tasksSection='execution';
      if(!['quadro','lista'].includes(state.taskView))state.taskView='quadro';
      state.tasksFilters={...filterDefaults,...state.tasksFilters};
    }
    const report=()=>{const r=TD.review(state,{scope:state.scope,today:TODAY,projects});return {...r,noProject:r.open.filter(t=>!t.project)};};
    const ranked=rows=>[...rows].sort((a,b)=>{
      const score=t=>{const d=dates(t);return (TD.isOpen(t)?0:100)+(d.overdue?0:d.dueToday?10:d.plannedToday?20:d.needsReplan?30:40)+({urgente:0,alta:1,normal:2,baixa:3,nenhuma:4}[t.priority]??2);};
      return score(a)-score(b)||(a.date||a.plannedDate||'9999').localeCompare(b.date||b.plannedDate||'9999')||a.id.localeCompare(b.id);
    });
    function filterRows(rows,filters=state.tasksFilters){
      const query=P.normalize(filters.query);
      return ranked(rows.filter(t=>{
        if(filters.records==='active'&&(isArchived(t)||isCancelled(t)))return false;
        if(filters.records==='archived'&&!isArchived(t))return false;
        if(filters.records==='cancelled'&&(!isCancelled(t)||isArchived(t)))return false;
        if(filters.priority!=='all'&&t.priority!==filters.priority)return false;
        if(filters.status!=='all'&&t.status!==filters.status)return false;
        if(filters.project!=='all'&&(filters.project==='none'?!!t.project:t.project!==filters.project))return false;
        const d=dates(t);if(filters.date==='today'&&!(d.plannedToday||d.dueToday))return false;if(filters.date==='overdue'&&!d.overdue)return false;if(filters.date==='replan'&&!d.needsReplan)return false;if(filters.date==='unscheduled'&&(!TD.isOpen(t)||t.plannedDate))return false;
        return !query||P.normalize([t.title,t.description,...(t.labels||[])].join(' ')).includes(query);
      }));
    }
    function rowsFor(section=currentSection()){
      if(section==='inbox')return ranked(report().inbox);
      if(section==='review')return ranked(report()[state.tasksReviewGroup]||[]);
      return filterRows(all());
    }
    function reconcileSelection(){
      const key=state.scope+'|'+currentSection()+'|'+(currentSection()==='review'?state.tasksReviewGroup:''),signature=JSON.stringify(state.tasksFilters);
      if(key!==selectionKey||signature!==lastFilterSignature){selection.clear();selectionKey=key;lastFilterSignature=signature;}
      const ids=new Set(rowsFor().map(t=>t.id));selection=new Set([...selection].filter(id=>ids.has(id)));
    }
    const field=(label,name,value='',type='text',extra='')=>`<label class="form-field">${label}<input name="${name}" type="${type}" value="${safe(value)}" ${extra}></label>`;
    const select=(label,name,items,value,extra='')=>`<label class="form-field">${label}<select name="${name}" ${extra}>${items.map(([id,text])=>`<option value="${safe(id)}"${id===value?' selected':''}>${safe(text)}</option>`).join('')}</select></label>`;
    const formFooter=label=>`<p id="ts-error" class="form-error" role="alert"></p><div class="dialog-actions">${button('Cancelar','close-dialog')}<button type="submit" class="xp-button primary">${label}</button></div>`;
    const primary=()=>button('+ Nova tarefa','ts-new',true);
    const shell=(section,body)=>`<div class="tasks-system" data-tasks-section="${section}">${body}</div>`;
    function dateLines(t){const d=dates(t);return `<span class="ts-date-line${d.overdue?' has-risk':''}">${d.deadlineDate?`Prazo: ${safe(daysLabel(d.deadlineDate))}${t.dueTime?' · '+safe(t.dueTime):''}`:d.metaDate?'Meta: '+safe(daysLabel(d.metaDate)):'Sem prazo'}</span><span class="ts-date-line">${t.plannedDate?'Fazer: '+safe(daysLabel(t.plannedDate))+(t.plannedTime?' · '+safe(t.plannedTime):''):'Sem planejamento'}</span>`;}
    function badges(t){const d=dates(t),b=blockers(t);return `${d.overdue?'<span class="badge danger">Prazo vencido</span>':''}${d.needsReplan?'<span class="badge neutral">Replanejar</span>':''}${b.length?`<button type="button" class="badge ts-badge-button" data-action="ts-open" data-id="${safe(t.id)}">${b.length} bloqueio(s)</button>`:''}${isArchived(t)?'<span class="badge neutral">Arquivada</span>':''}${isCancelled(t)?'<span class="badge neutral">Cancelada</span>':''}`;}
    const selectionBox=t=>`<input class="ts-select-task" type="checkbox" data-ts-select="${safe(t.id)}" aria-label="Selecionar ${safe(t.title)}"${selection.has(t.id)?' checked':''}>`;
    const taskLink=t=>`<button type="button" class="task-title" data-action="ts-open" data-id="${safe(t.id)}">${safe(t.title)}</button>`;
    function statusSelect(t){return `<label class="ts-status-label">Mover para<select data-ts-status="${safe(t.id)}" aria-label="Mover ${safe(t.title)} para"${isArchived(t)?' disabled':''}>${Object.entries(statuses).map(([id,label])=>`<option value="${id}"${t.status===id?' selected':''}>${label}</option>`).join('')}</select></label>`;}
    function row(t,{compact=false,triage=false}={}){
      const project=contextualProject(t.project),origin=t.origin||'Criada por você';
      return `<article class="ts-task-line${t.done?' is-complete':''}">${compact?'':selectionBox(t)}<div class="ts-task-copy">${taskLink(t)}<div class="ts-task-context">${project?`<button type="button" data-action="project" data-id="${safe(project.id)}">${safe(project.name)}</button>`:'Sem projeto'} · ${t.estimate?`${t.estimate} min`:'Estimativa a definir'}${(t.parentTaskId||t.parent_task_id||t.parentId)?' · Subtarefa':''}</div><div class="ts-task-badges">${badges(t)}</div>${!compact?`<small class="ts-origin">${safe(origin)}</small>`:''}</div><div class="ts-row-dates">${dateLines(t)}</div><div class="ts-row-actions">${compact?button('Abrir','ts-open',false,`data-id="${safe(t.id)}"`):triage?`${button('Organizar','ts-edit',false,`data-id="${safe(t.id)}"`)}${button('A fazer','ts-state',true,`data-id="${safe(t.id)}" data-status="a_fazer"`)}`:isArchived(t)?button('Restaurar','ts-restore',false,`data-id="${safe(t.id)}"`):statusSelect(t)}</div></article>`;
    }
    function card(t){return `<article class="ts-card${t.done?' is-complete':''}"><div class="ts-card-top">${selectionBox(t)}<span class="ts-priority ts-priority-${safe(t.priority||'normal')}">${safe(priorities[t.priority]||'Normal')}</span></div>${taskLink(t)}<p class="ts-task-context">${safe(contextualProject(t.project)?.name||'Sem projeto')}</p>${dateLines(t)}<div class="ts-task-badges">${badges(t)}</div>${t.checklist?.length?`<div class="ts-check-count">☑ ${t.checklist.filter(c=>c.done).length}/${t.checklist.length} passos</div>`:''}${isArchived(t)?button('Restaurar','ts-restore',false,`data-id="${safe(t.id)}"`):statusSelect(t)}</article>`;}
    const noRows=text=>`<div class="ts-empty">${icon('task','large-icon')}<p>${text}</p>${button('Nova tarefa','ts-new')}</div>`;
    function bulkBar(rows){const saved=lastBatches.get(state.scope);return `<div class="ts-selection-bar"><label><input type="checkbox" data-ts-select-all${rows.length&&selection.size===rows.length?' checked':''}${rows.length?'':' disabled'}> Selecionar visíveis</label><span>${selection.size} selecionada(s)</span><div>${button('Alterar seleção','ts-bulk',selection.size>0,selection.size?'':'disabled')}${selection.size?button('Limpar','ts-clear-selection'):''}${saved&&!saved.undone?button('Desfazer última ação','ts-batch-undo',false,`data-id="${safe(saved.id)}" data-scope="${safe(state.scope)}"`):''}</div></div>`;}
    function central(){
      const r=report(),open=ranked(r.open),ready=open.filter(t=>t.status!=='inbox'&&t.status!=='aguardando'&&!blockers(t).length),focus=ready.find(t=>t.id===state.focusTask)||ready[0],today=open.filter(t=>dates(t).plannedToday||dates(t).dueToday),deadlines=open.filter(t=>dates(t).deadlineDate).sort((a,b)=>a.date.localeCompare(b.date)).slice(0,4);
      const agenda=(experience.calendarEvents()||[]).filter(e=>e.date===TODAY&&e.time&&!e.done&&['task','block','milestone'].includes(e.kind)).sort((a,b)=>a.time.localeCompare(b.time));
      return shell('central',heading('Central de tarefas','Clareza para escolher o próximo passo.',primary())+`<div class="ts-attention" aria-label="Atenção às tarefas">${[['inbox',r.inbox.length,'na Entrada'],['today',today.length,'para hoje'],['overdue',r.overdue.length,'prazos vencidos'],['replan',r.replan.length,'para replanejar']].map(([key,count,label])=>`<button type="button" data-action="ts-shortcut" data-value="${key}"${key==='overdue'&&count?' class="has-risk"':''}><strong>${count}</strong><span>${label}</span></button>`).join('')}</div><div class="ts-central-grid"><div><section class="ts-focus"><div class="ts-panel-caption">${icon('task')}Próxima ação</div>${focus?`<h2>${safe(focus.title)}</h2><p>${safe(contextualProject(focus.project)?.name||'Sem projeto')} · ${focus.estimate||'—'} min</p>${dateLines(focus)}<div class="button-row">${button(focus.status==='em_andamento'?'Concluir':'Começar','ts-state',true,`data-id="${safe(focus.id)}" data-status="${focus.status==='em_andamento'?'concluida':'em_andamento'}"`)}${button('Ver detalhes','ts-open',false,`data-id="${safe(focus.id)}"`)}</div>`:`<h2>Nenhuma ação pronta para começar.</h2><p>Organize a Entrada ou confira os bloqueios.</p>${button('Abrir Entrada','ts-section',true,'data-value="inbox"')}`}</section><section class="ts-panel"><div class="ts-panel-caption">Hoje${button('Ver execução','ts-shortcut',false,'data-value="today"')}</div>${today.slice(0,5).map(t=>row(t,{compact:true})).join('')||'<p class="ts-panel-empty">Nenhuma tarefa planejada ou com prazo para hoje.</p>'}</section>${planning.contextPanel?planning.contextPanel():''}</div><aside><section class="ts-panel"><div class="ts-panel-caption">Prazos confirmados${button('Revisar','ts-section',false,'data-value="review"')}</div>${deadlines.map(t=>`<button class="ts-deadline${dates(t).overdue?' has-risk':''}" data-action="ts-open" data-id="${safe(t.id)}"><strong>${safe(daysLabel(t.date))}${t.dueTime?' · '+safe(t.dueTime):''}</strong><span>${safe(t.title)}</span></button>`).join('')||'<p class="ts-panel-empty">Nenhum prazo confirmado em aberto.</p>'}</section><section class="ts-panel"><div class="ts-panel-caption">Agenda das tarefas${button('Abrir','ts-section',false,'data-value="calendar"')}</div>${agenda.slice(0,4).map(e=>`<button type="button" class="ts-agenda-line" data-action="xp-calendar-open" data-id="${safe(e.id)}"><strong>${safe(e.time)}</strong><span>${safe(e.title)}</span></button>`).join('')||'<p class="ts-panel-empty">Sem horários reservados para tarefas.</p>'}</section><section class="ts-panel ts-route-panel"><button type="button" data-action="ts-review-group" data-value="blocked">${icon('lock')}<span><strong>${r.blocked.length} bloqueada(s)</strong><small>Veja os pré-requisitos.</small></span></button><button type="button" data-action="ts-section" data-value="automation">${icon('gear')}<span><strong>Automações</strong><small>${safe(ctx.plugins.taskAutomation?.summary?.().label||'Regras e propostas revisáveis')}</small></span></button></section>${state.scope!=='profissional'&&!state.routineInspirationHidden&&!state.hidePhrase?`<section class="ts-panel" data-reflection-card${ctx.plugins.intelligence?.hasReflection?.()?'':' hidden'}><div class="ts-panel-caption">Uma reflexão para hoje</div>${ctx.plugins.intelligence?.reflectionPanel?.(true)||'<div data-reflection-slot="compact"></div>'}</section>`:''}</aside></div>`);
    }
    function inbox(){const rows=rowsFor('inbox');reconcileSelection();return shell('inbox',heading('Entrada','Capture primeiro. Organize quando fizer sentido.',primary())+`<div class="ts-inbox-intro"><div>${icon('document','large-icon')}<span><strong>${rows.length} tarefa(s) para organizar</strong><small>Projeto e data continuam opcionais. A fazer torna a ação pronta para execução.</small></span></div>${button('Captura rápida','quick-capture')}</div>${bulkBar(rows)}<section class="ts-panel ts-task-list">${rows.map(t=>row(t,{triage:true})).join('')||noRows('Sua Entrada está organizada.')}</section>`);}
    function filters(){
      const f=state.tasksFilters,views=state.taskSavedViews.filter(v=>v.scope===state.scope);
      return `<div class="ts-viewbar"><div class="segmented">${button('Quadro','ts-layout',state.taskView==='quadro','data-value="quadro"')}${button('Lista','ts-layout',state.taskView==='lista','data-value="lista"')}</div><label class="ts-saved-view">Vista<select data-ts-view aria-label="Vista salva"><option value="">Atual</option>${views.map(v=>`<option value="${safe(v.id)}"${v.id===state.tasksViewId?' selected':''}>${safe(v.name)}</option>`).join('')}</select></label>${button('Salvar vista','ts-save-view')}${state.tasksViewId?button('Remover vista','ts-delete-view'):''}</div><div class="ts-filterbar"><label class="ts-search">${icon('search')}<input id="ts-query" type="search" data-ts-filter="query" value="${safe(f.query)}" placeholder="Buscar nesta vista" aria-label="Buscar nesta vista"></label>${select('Prioridade','priority', [['all','Todas'],...Object.entries(priorities)],f.priority,'data-ts-filter="priority"')}${select('Projeto','project',[['all','Todos'],['none','Sem projeto'],...projects.filter(p=>TD.visible(p,state.scope)).map(p=>[p.id,p.name])],f.project,'data-ts-filter="project"')}${select('Estado','status',[['all','Todos'],...Object.entries(statuses)],f.status,'data-ts-filter="status"')}${select('Quando','date',[['all','Qualquer data'],['today','Hoje'],['overdue','Prazo vencido'],['replan','Replanejar'],['unscheduled','Sem planejamento']],f.date,'data-ts-filter="date"')}${select('Registros','records',[['active','Ativos'],['archived','Arquivados'],['cancelled','Cancelados'],['all','Todos']],f.records,'data-ts-filter="records"')}${button('Limpar','ts-clear-filters')}</div>`;
    }
    function execution(){
      const rows=rowsFor('execution');reconcileSelection();const cols=Object.entries(statuses).filter(([id])=>id!=='cancelada'||rows.some(t=>t.status===id));
      return shell('execution',heading('Execução','O mesmo trabalho, em quadro ou lista.',primary())+filters()+bulkBar(rows)+(state.taskView==='quadro'?`<div class="ts-board-scroll" tabindex="0" role="region" aria-label="Quadro de execução"><div class="ts-board" style="--ts-columns:${cols.length}">${cols.map(([status,label])=>{const tasks=rows.filter(t=>t.status===status);return `<section class="ts-column"><h2><span>${label}</span><b>${tasks.length}</b></h2><div>${tasks.map(card).join('')||'<p class="ts-column-empty">Nenhuma tarefa.</p>'}</div></section>`;}).join('')}</div></div>`:`<section class="ts-panel ts-task-list">${rows.map(t=>row(t)).join('')||noRows('Nenhuma tarefa corresponde aos filtros.')}</section>`));
    }
    function review(){
      const r=report();if(!reviewNames[state.tasksReviewGroup])state.tasksReviewGroup='overdue';const rows=rowsFor('review');reconcileSelection();
      return shell('review',heading('Revisão','Encontre o que precisa de decisão, sem criar outra lista.',button('Encerrar dia','daily-end',true))+`<div class="ts-review-layout"><nav class="ts-review-groups" aria-label="Grupos de revisão">${Object.entries(reviewNames).map(([id,label])=>`<button type="button" data-action="ts-review-group" data-value="${id}" class="${state.tasksReviewGroup===id?'active':''}" aria-pressed="${state.tasksReviewGroup===id}"><span>${label}</span><b>${(r[id]||[]).length}</b></button>`).join('')}</nav><div class="ts-review-body"><div class="ts-review-heading"><h2>${reviewNames[state.tasksReviewGroup]}</h2><span>${rows.length} registro(s)</span></div>${state.tasksReviewGroup==='blocked'?'<p class="ts-review-note">Abra a tarefa para consultar sua dependência e a origem do bloqueio.</p>':state.tasksReviewGroup==='replan'?'<p class="ts-review-note">Dia planejado passou. O prazo continua separado e preservado.</p>':''}${bulkBar(rows)}<section class="ts-panel ts-task-list">${rows.map(t=>row(t)).join('')||'<p class="ts-panel-empty">Nenhum registro neste grupo.</p>'}</section></div></div>`);
    }
    function automation(){return shell('automation',heading('Automação','Regras locais, propostas e ações que você pode desfazer.')+(ctx.plugins.taskAutomation?.render?.()||'<p class="ts-panel-empty">Motor de automação indisponível sem conexão.</p>'));}
    function tasksPage(){syncNavigation();return ({inbox,execution,followups:()=>shell('followups',planning.followupsPage()),review,automation}[state.tasksSection]||execution)();}
    function agenda(){return shell('calendar',experience.pages.calendario());}
    function go(section){
      if(!sectionNames[section])return;selection.clear();
      if(section==='central'){navigate('dashboard');return;}if(section==='calendar'){navigate('calendario');return;}
      state.tasksSection=section;navigate('tarefas');
    }
    function openDayContext(){navigate('dashboard');const form=$('day-context-form'),details=form?.closest('details');if(details)details.open=true;form?.querySelector('textarea')?.focus();}
    function rememberBatch(batch){lastBatches.set(state.scope,{id:batch.id,undone:false});render();const scope=state.scope;notify(`${batch.taskIds.length} tarefa(s) atualizada(s).`,()=>undo(batch.id,scope));}
    function undo(id,scope){if(!editable())return;if(scope!==state.scope){notify('Volte ao contexto desta alteração para desfazer.');return;}try{TD.undo(state,id,{scope,projects});const last=lastBatches.get(scope);if(last?.id===id)last.undone=true;selection.clear();render();notify('Alteração desfeita.');}catch(error){notify(error.message);}}
    function change(ids,patch,prepared){
      if(!editable())return;
      const values=prepared||{scope:state.scope,projects,today:TODAY,id:uid('task-change'),versions:Object.fromEntries(ids.map(id=>{const t=state.tasks.find(t=>t.id===id&&visible(t));if(!t)throw Error('Tarefa indisponível neste contexto.');return [id,TD.version(t)];}))};
      if(values.scope!==state.scope)throw Error('Reabra a alteração no contexto atual.');
      const batch=TD.changeTasks(state,ids,patch,values);selection.clear();rememberBatch(batch);return batch;
    }
    function bulkEditor(){
      reconcileSelection();const ids=[...selection];if(!ids.length){notify('Selecione as tarefas que deseja alterar.');return;}
      bulkDraft={ids,scope:state.scope,projects,today:TODAY,id:uid('task-batch'),versions:Object.fromEntries(ids.map(id=>[id,TD.version(state.tasks.find(t=>t.id===id))]))};
      showDialog('Alterar tarefas selecionadas',`<form id="ts-bulk-form" data-id="${bulkDraft.id}"><p class="ts-dialog-intro">${ids.length} tarefa(s). O lote preserva os prazos e pode ser desfeito.</p>${select('O que deseja alterar?','kind',[['status','Estado de execução'],['priority','Prioridade'],['project','Projeto'],['plan','Dia planejado'],['archive','Arquivar'],['restore','Restaurar arquivadas'],['cancel','Cancelar']],'status','id="ts-bulk-kind"')}<div data-ts-bulk-fields="status">${select('Mover para','status',Object.entries(statuses).filter(([key])=>key!=='cancelada'),'a_fazer')}</div><div data-ts-bulk-fields="priority" hidden>${select('Prioridade','priority',Object.entries(priorities),'normal')}</div><div data-ts-bulk-fields="project" hidden>${select('Projeto','project',[['','Sem projeto'],...projects.filter(p=>TD.visible(p,state.scope)).map(p=>[p.id,p.name])],'')}</div><div data-ts-bulk-fields="plan" hidden>${field('Novo dia de execução','plannedDate','','date')}<p class="small muted">Horários existentes são preservados. Compromissos protegidos e conflitos serão recusados.</p></div><p class="small muted">Arquivar ou cancelar não apaga o registro nem conclui a tarefa.</p>${formFooter('Aplicar ao lote')}</form>`);
    }
    Object.assign(actions,{
      'ts-new':()=>ctx.newTask(),
      'ts-open':el=>{const t=state.tasks.find(t=>t.id===el.dataset.id&&visible(t));if(t)ctx.taskDetail(t.id);},
      'ts-edit':el=>{const t=state.tasks.find(t=>t.id===el.dataset.id&&visible(t));if(t)ctx.plugins.taskEditor?.editor?.(t.id);},
      'ts-section':el=>go(el.dataset.value),
      'ts-review-group':el=>{if(!reviewNames[el.dataset.value])return;state.tasksReviewGroup=el.dataset.value;go('review');},
      'ts-shortcut':el=>{const value=el.dataset.value;if(value==='inbox'){go('inbox');return;}if(value==='overdue'||value==='replan'){state.tasksReviewGroup=value;go('review');return;}state.tasksFilters={...filterDefaults,date:'today'};state.tasksViewId='';go('execution');},
      'ts-layout':el=>{if(!['quadro','lista'].includes(el.dataset.value))return;state.taskView=el.dataset.value;render();},
      'ts-clear-filters':()=>{state.tasksFilters={...filterDefaults};state.tasksViewId='';selection.clear();render();},
      'ts-clear-selection':()=>{selection.clear();render();},
      'ts-bulk':bulkEditor,
      'ts-state':el=>change([el.dataset.id],{status:el.dataset.status}),
      'ts-restore':el=>{const t=state.tasks.find(t=>t.id===el.dataset.id&&visible(t));if(t)change([t.id],isArchived(t)?{archived:false}:{status:'a_fazer'});},
      'ts-batch-undo':el=>undo(el.dataset.id,el.dataset.scope),
      'ts-save-view':()=>showDialog('Salvar vista na sua conta',`<form id="ts-view-form" data-scope="${safe(state.scope)}">${field('Nome da vista','name','','text','required maxlength="50"')}<p class="small muted">Guarda filtros e Quadro/Lista neste contexto. Não cria cópias de tarefas.</p>${formFooter('Salvar vista')}</form>`),
      'ts-delete-view':()=>{state.taskSavedViews=state.taskSavedViews.filter(v=>!(v.id===state.tasksViewId&&v.scope===state.scope));state.tasksViewId='';render();notify('Vista removida; tarefas preservadas.');}
    });
    for(const action of ['ts-new','ts-edit','ts-bulk','ts-state','ts-restore','ts-batch-undo']){mutationActions.add(action);const original=actions[action];actions[action]=el=>{if(!editable())return;try{return original(el);}catch(error){notify(error.message);}};}
    actions['xp-task-view']=el=>{if(el.dataset.value==='followups'){go('followups');return;}state.taskView=el.dataset.value==='lista'?'lista':'quadro';go('execution');};
    actions['xp-quick-task']=el=>{state.tasksFilters={...filterDefaults,date:({today:'today',late:'overdue',replan:'replan'})[el.dataset.value]||'all'};state.tasksViewId='';go('execution');};
    document.addEventListener('input',event=>{
      if(event.target.id!=='ts-query')return;const el=event.target,position=el.selectionStart;state.tasksFilters.query=el.value;state.tasksViewId='';selection.clear();render();const input=$('ts-query');input?.focus({preventScroll:true});try{input?.setSelectionRange(position,position);}catch(_){}
    });
    document.addEventListener('change',event=>{
      const el=event.target;
      try{
        if(el.dataset.tsFilter&&el.dataset.tsFilter!=='query'){state.tasksFilters[el.dataset.tsFilter]=el.value;state.tasksViewId='';selection.clear();render();}
        if(el.dataset.tsSelect){if(el.checked)selection.add(el.dataset.tsSelect);else selection.delete(el.dataset.tsSelect);render();}
        if(el.hasAttribute('data-ts-select-all')){selection=el.checked?new Set(rowsFor().map(t=>t.id)):new Set();render();}
        if(el.dataset.tsStatus){if(!editable()){render();return;}change([el.dataset.tsStatus],{status:el.value});}
        if(el.hasAttribute('data-ts-view')){const view=state.taskSavedViews.find(v=>v.id===el.value&&v.scope===state.scope);if(view){state.tasksFilters=clone(view.filters);state.taskView=view.layout;state.tasksViewId=view.id;}else state.tasksViewId='';selection.clear();render();}
        if(el.id==='ts-bulk-kind')document.querySelectorAll('[data-ts-bulk-fields]').forEach(node=>node.hidden=node.dataset.tsBulkFields!==el.value);
      }catch(error){notify(error.message);if(el.dataset.tsStatus)render();}
    });
    document.addEventListener('submit',event=>{
      const form=event.target;if(!['ts-bulk-form','ts-view-form'].includes(form.id))return;event.preventDefault();const data=new FormData(form),str=name=>String(data.get(name)||'').trim();
      try{
        if(form.id==='ts-view-form'){
          if(form.dataset.scope!==state.scope)throw Error('Reabra a vista neste contexto.');const name=str('name');if(!name)throw Error('Dê um nome à vista.');if(state.taskSavedViews.some(v=>v.scope===state.scope&&P.normalize(v.name)===P.normalize(name)))throw Error('Já existe uma vista com esse nome neste contexto.');
          const view={id:uid('task-view'),scope:state.scope,name,filters:clone(state.tasksFilters),layout:state.taskView};state.taskSavedViews.push(view);state.tasksViewId=view.id;closeDialog();render();notify('Vista salva na sua conta.');return;
        }
        if(!editable())return;if(!bulkDraft||bulkDraft.id!==form.dataset.id||bulkDraft.scope!==state.scope)throw Error('Reabra a seleção neste contexto.');
        const kind=str('kind'),patch=kind==='status'?{status:str('status')}:kind==='priority'?{priority:str('priority')}:kind==='project'?{project:str('project'),section:''}:kind==='plan'?{plannedDate:str('plannedDate')}:kind==='archive'?{archived:true}:kind==='restore'?{archived:false}:kind==='cancel'?{status:'cancelada'}:null;
        if(!patch)throw Error('Escolha a alteração do lote.');if(kind==='plan'&&!P.validDate(patch.plannedDate))throw Error('Informe um dia válido para planejar.');
        const batch=change(bulkDraft.ids,patch,bulkDraft);if(batch){bulkDraft=null;closeDialog();}
      }catch(error){if($('ts-error'))$('ts-error').textContent=error.message;else notify(error.message);}
    });
    function onRender(){
      if(!['dashboard','tarefas','calendario'].includes(state.route))return;
      const section=currentSection();if($('window-title'))$('window-title').textContent='Tarefas — '+(sectionNames[section]||'Central');
    }
    return {pages:{dashboard:central,tarefas:tasksPage,calendario:agenda},onRender,syncNavigation,openDayContext,openSection:go,workspaceDescriptor:{items:sections,keys:['tasksSection','tasksFilters','tasksViewId','tasksReviewGroup'],defaults:{tasksSection:'execution',tasksFilters:{...filterDefaults},tasksViewId:'',tasksReviewGroup:'overdue'}},snapshot:()=>({tasksSection:state.tasksSection,tasksFilters:state.tasksFilters,taskSavedViews:state.taskSavedViews.filter(v=>v.scope===state.scope),taskSelection:[...selection]}),query:filterRows};
  }
  root.GNTasksSystemInstall=install;
})(typeof window!=='undefined'?window:globalThis);
