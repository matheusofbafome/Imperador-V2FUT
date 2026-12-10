'use strict';
(function(root){
  function install(ctx){
    const {state,projects,TODAY,$,escape:safe,button,showDialog,closeDialog,render,notify,actions,mutationActions,daysLabel}=ctx;
    const P=root.GNPlanningDomain, TD=root.GNTasksDomain.createDomain(P);
    TD.ensure(state);
    let sequence=1,draft=null;
    const nextId=()=>`tasks-edit-${sequence++}`;
    const statuses={inbox:'Entrada',a_fazer:'A fazer',em_andamento:'Em andamento',aguardando:'Aguardando',concluida:'Concluída',cancelada:'Cancelada'};
    const priorities={urgente:'Urgente',alta:'Alta',normal:'Normal',baixa:'Baixa',nenhuma:'Sem prioridade'};
    const visible=t=>t&&TD.visible(t,state.scope);
    const archived=t=>!!(t.archived||t.archived_at);
    const task=id=>state.tasks.find(t=>t.id===id&&visible(t));
    const project=id=>projects.find(p=>p.id===id&&P.sameScope(p,state.scope));
    const mutable=()=>{if(state.demoState==='offline'){notify('Sem conexão: consulta apenas nesta simulação.');return false;}return true;};
    const field=(label,name,value='',type='text',attrs='')=>`<label class="form-field">${label}<input name="${name}" type="${type}" value="${safe(value)}" ${attrs}></label>`;
    const select=(label,name,items,value)=>`<label class="form-field">${label}<select name="${name}">${items.map(([id,label])=>`<option value="${safe(id)}"${id===value?' selected':''}>${safe(label)}</option>`).join('')}</select></label>`;
    const error=message=>{const target=$('task-editor-error');if(target)target.textContent=message;else notify(message);};
    const dates=t=>[t.date?`${t.dueType==='prazo'?'Prazo confirmado':'Meta pessoal'}: ${daysLabel(t.date)}${t.dueTime?' · '+t.dueTime:''}`:'Sem prazo',t.plannedDate?`Execução: ${daysLabel(t.plannedDate)}${t.plannedTime?' · '+t.plannedTime:''}`:'Ainda sem dia planejado'];
    function history(t){
      const batches=(state.taskBatches||[]).filter(b=>b.taskIds.includes(t.id)&&b.scope===P.scopeOf(state.scope)).slice(-4).reverse();
      return `<details class="ts-detail-section"><summary>Alterações e origem</summary><p class="small">${safe(t.origin||'Criada por você')}</p>${t.source?`<p class="small muted">${safe(typeof t.source==='string'?t.source:t.source.reason||t.source.type||'Fonte vinculada')}</p>`:''}${batches.map(b=>`<div class="ts-history-line"><span>${safe(b.reason||'Alteração de tarefa')} ${b.undone?'· desfeita':''}</span>${!b.undone?button('Desfazer','ts-undo',false,`data-id="${safe(b.id)}"`):''}</div>`).join('')||'<p class="small muted">Sem alterações registradas neste editor.</p>'}</details>`;
    }
    function taskDetail(id){
      const t=task(id);if(!t){notify('Tarefa indisponível neste contexto.');return;}
      const parent=task(t.parentId),children=state.tasks.filter(c=>c.parentId===id&&visible(c));
      const blockers=TD.blockers(state,t,projects),checks=t.checklist||[],timing=P.classifyTaskDates(t,TODAY),p=project(t.project);
      const followup=(state.followups||[]).find(f=>f.id===t.followupId&&P.sameScope(f,state.scope));
      const followControls=followup?`<section class="ts-detail-section"><h3>Acompanhamento</h3><p>${safe(followup.title)} · próxima verificação ${safe(followup.nextCheckDate)}</p><div class="button-row">${TD.isOpen(t)&&followup.status==='active'?button('Verifiquei · sem novidade','follow-check',false,`data-id="${safe(followup.id)}"`):''}${button('Ver acompanhamento','follow-detail',false,`data-id="${safe(followup.id)}"`)}</div><p class="small muted">Concluir esta verificação não resolve o assunto automaticamente.</p></section>`:'';
      showDialog(t.title,`<div class="tasks-system ts-task-detail"><div class="button-row"><span class="badge">${safe(statuses[t.status]||'Entrada')}</span><span class="badge neutral">${safe(priorities[t.priority]||'Sem prioridade')}</span>${archived(t)?'<span class="badge neutral">Arquivada</span>':''}${timing.overdue?'<span class="badge danger">Prazo vencido</span>':''}${timing.needsReplan?'<span class="badge neutral">Replanejar</span>':''}</div>
        ${parent?`<p class="small">Subtarefa de ${button(safe(parent.title),'task-detail',false,`data-id="${safe(parent.id)}"`)}</p>`:''}
        <p class="inline-detail">${safe(t.description||'Sem descrição adicional.')}</p>
        <dl class="detail-facts"><dt>Projeto vinculado</dt><dd>${p?button(safe(p.name),'ts-open-project',false,`data-id="${safe(p.id)}"`):'Sem projeto'}</dd><dt>Datas</dt><dd>${dates(t).map(safe).join('<br>')}</dd><dt>Estimativa</dt><dd>${Number(t.estimate)||0} min</dd><dt>Planejamento</dt><dd>${t.planningFlexible?'Flexível, dentro dos limites escolhidos':'Preservar decisões de horário'}</dd><dt>Etiquetas</dt><dd>${(t.labels||[]).map(safe).join(' · ')||'Nenhuma'}</dd></dl>
        ${t.status==='aguardando'?`<p class="ts-notice">Aguardando: ${safe(t.waitingReason||'Motivo ainda não informado.')}</p>`:''}
        ${blockers.length?`<section class="ts-detail-section"><h3>Dependências em aberto</h3>${blockers.map(b=>`<p>${safe(b.reason||b.title)} ${button('Abrir',b.kind==='project'?'ts-open-project':'task-detail',false,`data-id="${safe(b.id)}"`)}</p>`).join('')}</section>`:''}
        <section class="ts-detail-section"><h3>Checklist · ${checks.filter(c=>c.done&&!c.subtaskId).length}/${checks.filter(c=>!c.subtaskId).length}</h3>${checks.map(c=>`<div class="ts-check-line">${c.subtaskId?`${button(safe(c.text),'task-detail',false,`data-id="${safe(c.subtaskId)}"`)}<small>Convertida em subtarefa</small>`:`<label class="checkbox-line"><input type="checkbox" data-ts-check="${safe(c.id)}" data-task="${safe(t.id)}"${c.done?' checked':''}${archived(t)?' disabled':''}>${safe(c.text)}</label>${!t.parentId?button('Virar subtarefa','ts-convert-check',false,`data-id="${safe(t.id)}" data-check="${safe(c.id)}"`):''}${button('Remover','ts-remove-check',false,`data-id="${safe(t.id)}" data-check="${safe(c.id)}" aria-label="Remover item ${safe(c.text)}"`)}`}</div>`).join('')||'<p class="small muted">Nenhum item.</p>'}${!archived(t)?`<form id="ts-check-form" data-id="${safe(t.id)}" class="inline-entry"><input name="text" required maxlength="160" aria-label="Novo item de checklist" placeholder="Pequeno passo sem prazo próprio"><button type="submit" class="xp-button">Adicionar item</button></form>`:''}</section>
        ${!t.parentId?`<section class="ts-detail-section"><div class="section-title"><h3>Subtarefas · ${children.filter(c=>c.done).length}/${children.length}</h3>${!archived(t)?button('+ Subtarefa','ts-new-child',false,`data-id="${safe(t.id)}"`):''}</div>${children.map(c=>`<div class="ts-child-line">${button(safe(c.title),'task-detail',false,`data-id="${safe(c.id)}"`)}<span class="badge neutral">${safe(statuses[c.status]||'Entrada')}${c.archived?' · arquivada':''}</span></div>`).join('')||'<p class="small muted">Ações com identidade, prazo e estado próprios.</p>'}</section>`:''}
        ${followControls}${history(t)}<p id="task-editor-error" role="alert" class="form-error"></p><div class="dialog-actions">${button('Editar','ts-edit',false,`data-id="${safe(t.id)}"`)}${button(archived(t)?'Restaurar':'Arquivar','ts-archive',false,`data-id="${safe(t.id)}"`)}${t.status!=='cancelada'&&!t.done?button('Cancelar tarefa','ts-cancel',false,`data-id="${safe(t.id)}"`):''}${!archived(t)?button(t.done||t.status==='cancelada'?'Reabrir':'Concluir tarefa','ts-toggle',true,`data-id="${safe(t.id)}"`):''}</div></div>`);
    }
    function editor(id='',options={}){
      if(!mutable())return;
      const old=id?task(id):null,parent=options.parentId?task(options.parentId):null;
      if(id&&!old||options.parentId&&!parent){notify('Tarefa indisponível neste contexto.');return;}
      const area=old?.area||parent?.area||project(options.project)?.area||state.scope;
      const base={title:'',description:'',area,project:parent?.project||options.project||'',status:'inbox',priority:'normal',estimate:15,date:'',dueType:'meta',dueTime:'',plannedDate:options.plannedDate||'',plannedTime:'',planningFlexible:false,section:options.section||'',labels:[],dependsOn:[],waitingReason:'',...old};
      const choices=projects.filter(p=>P.sameScope(p,area)&&p.lifecycle!=='arquivado');
      draft={id:old?.id||'',batchId:nextId(),scope:state.scope,version:old?TD.version(old):null,parentId:parent?.id||'',parentVersion:parent?TD.version(parent):null,base};
      const selectedDependencies=new Set(base.dependsOn||[]);
      const candidates=state.tasks.filter(t=>t.id!==id&&((visible(t)&&!archived(t))||(selectedDependencies.has(t.id)&&P.sameScope(t,state.scope))));
      for(const depId of selectedDependencies)if(!candidates.some(t=>t.id===depId))candidates.push({id:depId,title:'Dependência indisponível',status:'',unavailable:true});
      showDialog(old?'Editar tarefa':parent?'Nova subtarefa':'Nova tarefa',`<form id="ts-task-form" class="tasks-system" data-batch="${safe(draft.batchId)}">
        ${field('O que precisa ser feito?','title',base.title,'text','required maxlength="160" autofocus')}
        <div class="form-grid">${select('Estado','status',Object.entries(statuses),base.status)}${select('Prioridade','priority',Object.entries(priorities),base.priority)}</div>
        <details class="ts-detail-section"${old?' open':''}><summary>Contexto e organização</summary><div class="form-grid">${select('Área','area',state.scope==='profissional'?[['profissional','Profissional']]:[['pessoal','Pessoal'],['estudos','Estudos']],base.area)}${select('Projeto vinculado','project',[['','Sem projeto'],...choices.map(p=>[p.id,p.name])],base.project)}</div><p class="small muted">Objetivos e marcos são administrados no sistema de Projetos.</p>${field('Etiquetas · separadas por vírgula','labels',(base.labels||[]).join(', '),'text','maxlength="240"')}${field('Motivo da espera','waitingReason',base.waitingReason||'','text','maxlength="240"')}<label class="form-field">Descrição<textarea name="description" rows="3" maxlength="4000">${safe(base.description)}</textarea></label></details>
        <details class="ts-detail-section"${base.plannedDate||base.date?' open':''}><summary>Prazo e planejamento</summary><div class="form-grid">${field('Prazo ou meta','date',base.date,'date')}${select('Natureza da data','dueType',[['meta','Meta pessoal'],['prazo','Prazo confirmado']],base.dueType)}${field('Hora-limite do prazo','dueTime',base.dueTime,'time')}${field('Dia de execução','plannedDate',base.plannedDate,'date')}${field('Horário de execução','plannedTime',base.plannedTime,'time')}${field('Estimativa · minutos','estimate',base.estimate,'number','min="1" max="1440" required')}</div><label class="checkbox-line"><input name="planningFlexible" type="checkbox"${base.planningFlexible?' checked':''}>Permitir replanejamento de execução</label><p class="small muted">Prazo, meta e execução são campos diferentes. Horários ocupados e prazos confirmados são protegidos.</p></details>
        <details class="ts-detail-section"><summary>Dependências e etapa</summary><label class="form-field">Concluir antes desta tarefa<select name="dependsOn" multiple size="4">${candidates.map(t=>`<option value="${safe(t.id)}"${(base.dependsOn||[]).includes(t.id)?' selected':''}>${safe(t.title)}${archived(t)?' · arquivada':''} · ${safe(statuses[t.status]||'Revisar referência')}</option>`).join('')}</select></label><p class="small muted">Seleção múltipla: Ctrl/Cmd no computador. Sem seleção significa tarefa independente.</p><label class="form-field">Etapa do projeto<select name="section"><option value="">Sem etapa</option>${(state.projectSections||[]).filter(s=>s.project===base.project).map(s=>`<option value="${safe(s.id)}"${base.section===s.id?' selected':''}>${safe(s.name)}</option>`).join('')}</select></label>${parent?`<p class="small">Subtarefa de ${safe(parent.title)}. Área e projeto devem permanecer compatíveis com o pai.</p>`:''}</details>
        <p id="task-editor-error" role="alert" class="form-error"></p><div class="dialog-actions">${button('Cancelar edição','close-dialog')}<button type="submit" class="xp-button primary">${old?'Salvar alterações':'Criar tarefa'}</button></div></form>`);
    }
    function success(batch,message,detailId=''){
      render();if(detailId)taskDetail(detailId);
      notify(message,()=>{try{TD.undo(state,batch.id,{scope:state.scope,projects});closeDialog();render();notify('Alteração desfeita.');}catch(e){notify(e.message);}});
    }
    function patch(id,changes,reason='Alteração de tarefa',keepDetail=false){
      if(!mutable())return;
      const t=task(id);if(!t)throw Error('Tarefa indisponível neste contexto.');
      const batch=TD.changeTasks(state,[id],changes,{scope:state.scope,projects,today:TODAY,id:nextId(),versions:{[id]:TD.version(t)},reason});
      success(batch,reason,keepDetail?id:'');return batch;
    }
    function toggleTask(id){try{const t=task(id);if(!t)return;patch(id,{status:t.done||t.status==='cancelada'?'a_fazer':'concluida'},t.done||t.status==='cancelada'?'Tarefa reaberta.':'Tarefa concluída.',!!$('dialog')?.open);}catch(e){error(e.message);}}
    function checklistChange(id,change){
      const t=task(id);if(!t)throw Error('Tarefa indisponível.');
      const checks=JSON.parse(JSON.stringify(t.checklist||[]));change(checks);patch(id,{checklist:checks},'Checklist atualizado.',true);
    }
    Object.assign(actions,{
      'ts-edit':el=>editor(el.dataset.id),
      'deep-edit-task':el=>editor(el.dataset.id),
      'ts-toggle':el=>toggleTask(el.dataset.id),
      'dialog-toggle-task':el=>toggleTask(el.dataset.id),
      'toggle-task':el=>toggleTask(el.dataset.id),
      'ts-new-child':el=>editor('',{parentId:el.dataset.id}),
      'ts-open-project':el=>{const p=project(el.dataset.id);if(!p)return;closeDialog();ctx.openProject(p.id);},
      'ts-archive':el=>{try{const t=task(el.dataset.id);if(!t)return;patch(t.id,{archived:!archived(t)},archived(t)?'Tarefa restaurada.':'Tarefa arquivada.',true);}catch(e){error(e.message);}},
      'ts-cancel':el=>{const t=task(el.dataset.id);if(!t)return;showDialog('Cancelar tarefa',`<div class="tasks-system"><p class="inline-detail">Cancelar “${safe(t.title)}” registra que esta ação não será executada. Subtarefas, projeto e compromissos vinculados permanecem intactos.</p><p id="task-editor-error" class="form-error" role="alert"></p><div class="dialog-actions">${button('Voltar','task-detail',false,`data-id="${safe(t.id)}"`)}${button('Confirmar cancelamento','ts-confirm-cancel',true,`data-id="${safe(t.id)}"`)}</div></div>`);},
      'ts-confirm-cancel':el=>{try{patch(el.dataset.id,{status:'cancelada'},'Tarefa cancelada.',true);}catch(e){error(e.message);}},
      'ts-remove-check':el=>{try{checklistChange(el.dataset.id,checks=>{const i=checks.findIndex(c=>c.id===el.dataset.check);if(i<0||checks[i].subtaskId)throw Error('Este item não pode ser removido aqui.');checks.splice(i,1);});}catch(e){error(e.message);}},
      'ts-convert-check':el=>{if(!mutable())return;try{const t=task(el.dataset.id);if(!t)return;const batch=TD.convertChecklist(state,t.id,el.dataset.check,{scope:state.scope,projects,today:TODAY,id:nextId(),version:TD.version(t)});success(batch,'Item vinculado a uma subtarefa, sem duplicar obrigação.',t.id);}catch(e){error(e.message);}},
      'ts-undo':el=>{if(!mutable())return;try{TD.undo(state,el.dataset.id,{scope:state.scope,projects});closeDialog();render();notify('Alteração desfeita; edições posteriores preservadas.');}catch(e){error(e.message);}},
      'xp-section-task':el=>editor('',{project:el.dataset.project,section:el.dataset.section}),
      'xp-day-task':el=>editor('',{plannedDate:el.dataset.date}),
      'xp-focus-task':el=>{try{const t=task(el.dataset.id);if(!t)return;const complete=state.focusTask===t.id&&t.status==='em_andamento';const batch=patch(t.id,{status:complete?'concluida':'em_andamento'},complete?'Tarefa concluída.':'Tarefa em execução.');if(batch){state.focusTask=complete?null:t.id;render();}}catch(e){error(e.message);}}
    });
    for(const name of ['ts-edit','deep-edit-task','ts-toggle','dialog-toggle-task','ts-new-child','ts-archive','ts-cancel','ts-confirm-cancel','ts-remove-check','ts-convert-check','ts-undo','xp-section-task','xp-day-task'])mutationActions.add(name);
    document.addEventListener('change',event=>{
      const target=event.target;
      if(target.dataset?.tsCheck){if(!mutable()){target.checked=!target.checked;return;}try{checklistChange(target.dataset.task,checks=>{const c=checks.find(c=>c.id===target.dataset.tsCheck);if(!c||c.subtaskId)throw Error('Item indisponível.');c.done=target.checked;});}catch(e){target.checked=!target.checked;error(e.message);}}
      if(target.form?.id==='ts-task-form'&&target.name==='project'){
        const select=target.form.elements.section;
        select.innerHTML='<option value="">Sem etapa</option>'+(state.projectSections||[]).filter(s=>s.project===target.value).map(s=>`<option value="${safe(s.id)}">${safe(s.name)}</option>`).join('');
      }
    });
    document.addEventListener('submit',event=>{
      const form=event.target;if(!['ts-task-form','ts-check-form'].includes(form.id))return;event.preventDefault();if(!mutable())return;
      try{
        const values=new FormData(form),str=name=>String(values.get(name)||'').trim();
        if(form.id==='ts-check-form'){const title=str('text');if(!title)throw Error('Escreva o pequeno passo.');checklistChange(form.dataset.id,checks=>checks.push({id:'check-'+nextId(),text:title,done:false}));return;}
        if(!draft||draft.batchId!==form.dataset.batch||draft.scope!==state.scope)throw Error('Reabra o editor neste contexto.');
        const input={id:draft.id||undefined,title:str('title'),description:str('description'),area:str('area'),project:str('project'),section:str('section'),status:str('status'),priority:str('priority'),date:str('date'),dueType:str('dueType'),dueTime:str('dueTime'),plannedDate:str('plannedDate'),plannedTime:str('plannedTime'),estimate:Number(str('estimate')),planningFlexible:values.has('planningFlexible'),labels:str('labels').split(',').map(x=>x.trim()).filter(Boolean),dependsOn:values.getAll('dependsOn').map(String),waitingReason:str('waitingReason')};
        const options={scope:state.scope,projects,today:TODAY,id:draft.batchId,version:draft.version??undefined};
        const batch=draft.parentId?TD.createSubtask(state,draft.parentId,input,{...options,version:draft.parentVersion}):TD.saveTask(state,input,options);
        const savedId=draft.id||batch.taskIds.find(id=>id!==draft.parentId);draft=null;closeDialog();success(batch,'Tarefa salva no mesmo registro de todas as visões.',savedId);
      }catch(e){error(e.message);}
    });
    const newTask=(projectId='')=>editor('',{project:projectId});
    return {taskDetail,newTask,toggleTask,editor,patch,domain:TD,statuses,priorities,snapshot:()=>({taskBatches:state.taskBatches})};
  }
  root.GNTaskEditorInstall=install;
})(typeof window!=='undefined'?window:globalThis);
