'use strict';
(function(root){
  function createDomain(P){
    const clone=value=>JSON.parse(JSON.stringify(value));
    const visible=(record,scope)=>P.sameScope(record,scope)&&(scope!=='estudos'||record.area==='estudos');
    const pendingToday=(task,today)=>P.openTask(task)&&((task.plannedDate&&task.plannedDate<=today)||(!task.plannedDate&&task.date&&task.date<=today));
    function blocked(model,task,projects){
      return (model.relations||[]).some(r=>r.from===task.project&&r.type==='depends_on'&&projects.find(p=>p.id===r.to)?.lifecycle!=='concluido');
    }
    function unavailable(model,task,{today,scope,projects=[]}){
      if(!task||!visible(task,scope)||!pendingToday(task,today))return 'Esta tarefa não é uma pendência deste dia e contexto.';
      if(task.scheduleLocked)return 'Horário protegido.';
      if(!task.planningFlexible)return 'Permita planejamento flexível no detalhe da tarefa.';
      if(task.status==='em_andamento')return 'Em andamento: conclua ou devolva a A fazer primeiro.';
      if(task.status==='aguardando'||blocked(model,task,projects))return 'Aguardando uma resposta ou pré-requisito.';
      if(task.followupId&&(model.followups||[]).find(f=>f.id===task.followupId)?.status!=='active')return 'Acompanhamento pausado ou encerrado.';
      if((model.studyPlans||[]).some(p=>p.task===task.id&&p.date===task.plannedDate&&!p.cancelled))return 'Há uma sessão de estudo marcada para esta tarefa.';
      return '';
    }
    function candidates(model,options){return model.tasks.filter(t=>visible(t,options.scope)&&pendingToday(t,options.today)).map(task=>({task,reason:unavailable(model,task,options)}));}
    function dayLoad(model,day,scope){
      const loads=new Map();
      const minutes=value=>Number.isFinite(Number(value))&&Number(value)>0?Number(value):0;
      for(const t of model.tasks.filter(t=>P.sameScope(t,scope)&&t.plannedDate===day&&!t.archived&&!t.archived_at&&!['cancelada','cancelled'].includes(t.status)))loads.set('task:'+t.id,minutes(t.estimate));
      for(const b of (model.dayBlocks||[]).filter(b=>P.sameScope(b,scope)&&b.date===day&&!b.cancelled))loads.set('block:'+b.id,minutes(b.minutes));
      if(P.scopeOf(scope)==='pessoal'){
        const linked=new Map();
        for(const p of (model.studyPlans||[]).filter(p=>p.date===day&&!p.cancelled)){
          if(p.task)linked.set(p.task,(linked.get(p.task)||0)+minutes(p.minutes));else loads.set('study:'+p.id,minutes(p.minutes));
        }
        for(const [taskId,total] of linked)loads.set('task:'+taskId,Math.max(loads.get('task:'+taskId)||0,total));
        for(const o of P.routineReservations(model,day,scope))loads.set('routine:'+o.id,minutes(o.minutes));
      }
      return [...loads.values()].reduce((sum,value)=>sum+value,0);
    }
    function validateOptions(options){
      if(!P.validDate(options.today)||!P.validDate(options.day)||options.day<=options.today)throw Error('Escolha uma data posterior ao dia que está encerrando.');
      if(!['pessoal','estudos','profissional'].includes(options.scope))throw Error('Contexto inválido.');
      if(P.timeMinutes(options.availableFrom)===null||P.timeMinutes(options.availableTo)===null||P.timeMinutes(options.availableTo)<=P.timeMinutes(options.availableFrom))throw Error('Informe uma janela válida, com início antes do fim.');
      if(!Number.isInteger(options.capacityMinutes)||options.capacityMinutes<1||options.capacityMinutes>1440)throw Error('Informe um limite diário entre 1 e 1440 minutos.');
      if(typeof options.id!=='string'||!options.id)throw Error('Identidade da prévia inválida.');
    }
    function preview(model,options){
      validateOptions(options);
      if(!Array.isArray(options.ids)||!options.ids.length||new Set(options.ids).size!==options.ids.length)throw Error('Selecione ao menos uma pendência, sem repetir itens.');
      const {today,day,scope,projects=[],availableFrom,availableTo,capacityMinutes}=options;
      const selected=options.ids.map(id=>{const task=model.tasks.find(t=>t.id===id),reason=unavailable(model,task,options);if(reason)throw Error(reason);return task;});
      const draft={id:options.id,day,today,scope,availableFrom,availableTo,capacityMinutes,operations:[],pending:[]};
      const projected=clone(model);
      for(const task of selected){
        const minutes=task.estimate;
        if(!Number.isInteger(minutes)||minutes<1||minutes>480){draft.pending.push({id:task.id,title:task.title,reason:'Defina uma estimativa entre 1 e 480 minutos no detalhe.'});continue;}
        const busy=P.busySlots(projected,day,scope,[task.id]),time=P.findSlot(minutes,busy,availableFrom,availableTo);
        if(!time){draft.pending.push({id:task.id,title:task.title,reason:'Não cabe na janela livre informada.'});continue;}
        const constraint=P.planningConstraint(task,day,time,minutes,{availableFrom,availableTo});
        if(constraint){draft.pending.push({id:task.id,title:task.title,reason:constraint});continue;}
        if(task.plannedDate===day&&task.plannedTime===time){draft.pending.push({id:task.id,title:task.title,reason:'A tarefa já está nesse horário.'});continue;}
        const op={id:'move-'+task.id,kind:'reschedule',taskId:task.id,version:P.taskVersion(task),title:task.title,day,time,minutes,project:task.project||'',area:task.area,selected:true,source:'Encerramento do dia',reason:'Planejamento flexível escolhido por você; prazo preservado.'};
        const proposed=clone(projected),target=proposed.tasks.find(t=>t.id===task.id);Object.assign(target,{plannedDate:day,plannedTime:time,estimate:minutes});
        if(dayLoad(proposed,day,scope)>capacityMinutes){draft.pending.push({id:task.id,title:task.title,reason:'O total previsto no dia ultrapassa o limite informado.'});continue;}
        projected.tasks=proposed.tasks;draft.operations.push(op);
      }
      draft.plannedMinutes=dayLoad(projected,day,scope);
      if(draft.operations.length)P.applyPlan(clone(model),draft,{scope,projects});
      return draft;
    }
    function apply(model,draft,{scope,projects=[]}={}){
      if(model.demoState==='offline')throw Error('Consulta apenas nesta simulação; volte a Normal para editar.');
      if(!draft||draft.scope!==scope)throw Error('Reabra o encerramento no mesmo contexto.');
      const prior=(model.planBatches||[]).find(b=>b.id===draft.id);
      if(prior)return P.applyPlan(model,draft,{scope,projects});
      validateOptions(draft);
      for(const op of draft.operations.filter(o=>o.selected)){
        const task=model.tasks.find(t=>t.id===op.taskId),reason=unavailable(model,task,{today:draft.today,scope,projects});
        if(reason)throw Error(reason);
        if(op.kind!=='reschedule'||op.minutes!==task.estimate)throw Error('Reabra a prévia: a tarefa ou sua estimativa mudou.');
      }
      const projected=clone(model);P.applyPlan(projected,draft,{scope,projects});
      if(dayLoad(projected,draft.day,scope)>draft.capacityMinutes)throw Error('A capacidade do dia mudou. Gere uma nova prévia.');
      return P.applyPlan(model,draft,{scope,projects});
    }
    function undo(model,id,{scope,ownerScope}={}){
      if(model.demoState==='offline')throw Error('Consulta apenas nesta simulação; volte a Normal para editar.');
      if(scope!==ownerScope)throw Error('Volte ao contexto em que este lote foi aplicado.');
      const batch=(model.planBatches||[]).find(b=>b.id===id&&b.scope===P.scopeOf(scope));
      if(!batch)throw Error('Lote indisponível neste contexto.');
      return P.undoPlan(model,id);
    }
    return {visible,pendingToday,blocked,unavailable,candidates,dayLoad,preview,apply,undo};
  }
  function install(ctx){
    const {state,projects,TODAY,$,escape:safe,button,showDialog,closeDialog,notify,render,navigate,actions,mutationActions,daysLabel}=ctx;
    const P=root.GNPlanningDomain,D=createDomain(P),views=new Map();let sequence=0;
    const view=()=>{if(!views.has(state.scope))views.set(state.scope,{ids:[],day:'',availableFrom:'',availableTo:'',capacityMinutes:state.followupPolicy?.capacityMinutes||180,draft:null,lastBatchId:''});return views.get(state.scope);};
    const options=()=>({today:TODAY,scope:state.scope,projects});
    const editable=()=>{if(state.demoState!=='offline')return true;notify('Consulta apenas nesta simulação; volte a Normal para editar.');return false;};
    const field=(label,name,value,type,extra='')=>`<label class="form-field">${label}<input name="${name}" value="${safe(value)}" type="${type}" ${extra}></label>`;
    const footer=(label,action='close-dialog')=>`<p id="daily-error" class="form-error" role="alert"></p><div class="dialog-actions">${button('Voltar',action)}${label?`<button type="submit" class="xp-button primary">${label}</button>`:''}</div>`;
    const taskLine=t=>`<button class="daily-line" data-action="daily-open-task" data-id="${safe(t.id)}"><span>${safe(t.title)}</span><small>${t.date?`${t.dueType==='prazo'?'Prazo':'Meta'}: ${safe(daysLabel(t.date))}${t.dueTime?' · '+safe(t.dueTime):''}`:'Sem prazo'}${t.plannedDate?' · Fazer: '+safe(daysLabel(t.plannedDate)):''}</small></button>`;
    function openStart(){
      const tasks=state.tasks.filter(t=>D.visible(t,state.scope)&&P.openTask(t)),limit=P.addDays(TODAY,7);
      const deadlines=tasks.filter(t=>t.dueType==='prazo'&&t.date&&t.date<=limit).sort((a,b)=>a.date.localeCompare(b.date));
      const ready=tasks.filter(t=>t.status!=='aguardando'&&!D.blocked(state,t,projects)).sort((a,b)=>Number(b.id===state.focusTask)-Number(a.id===state.focusTask)||Number(b.plannedDate===TODAY)-Number(a.plannedDate===TODAY)||(({urgente:0,alta:1,normal:2,baixa:3,nenhuma:4}[a.priority]??4)-({urgente:0,alta:1,normal:2,baixa:3,nenhuma:4}[b.priority]??4))||(a.date||'9999').localeCompare(b.date||'9999')).slice(0,3);
      const events=(ctx.plugins.experience?.calendarEvents?.()||[]).filter(e=>e.date===TODAY&&e.time&&!e.done&&!e.id.startsWith('taskdue:')).sort((a,b)=>a.time.localeCompare(b.time));
      showDialog('Começar o dia',`<div class="daily-start"><p class="daily-intro">${safe(daysLabel(TODAY))} · escolha uma próxima ação, no seu ritmo.</p><section class="daily-section"><h3>Prazos que merecem atenção</h3>${deadlines.slice(0,3).map(taskLine).join('')||'<p class="small muted">Nenhum prazo confirmado até os próximos sete dias.</p>'}${deadlines.length>3?`<p class="small">Há outros ${deadlines.length-3} prazos neste recorte. ${button('Ver tarefas','daily-tasks')}</p>`:''}</section><section class="daily-section"><h3>Até três próximas ações</h3>${ready.map(taskLine).join('')||'<p class="small muted">Nenhuma ação disponível neste contexto.</p>'}</section><section class="daily-section"><h3>Agenda de hoje</h3>${events.slice(0,4).map(e=>`<button class="daily-line" data-action="daily-open-event" data-id="${safe(e.id)}"><span>${safe(e.time)} · ${safe(e.title)}</span><small>${safe(e.tag||'Agenda')}</small></button>`).join('')||'<p class="small muted">Sem blocos com horário para hoje.</p>'}${events.length>4?'<p class="small muted">Mais horários no calendário.</p>':''}</section><div class="dialog-actions">${button('Fechar','close-dialog')}${button('Ver agenda','daily-agenda')}${button('Como será meu dia?','daily-context',true)}</div></div>`);
    }
    function openEnd(){
      const v=view(),rows=D.candidates(state,options()),eligible=rows.filter(r=>!r.reason);
      showDialog('Encerrar o dia',`<form id="daily-end-form" data-scope="${safe(state.scope)}"><p class="daily-intro">Escolha o que pode mudar de dia. Prazos e compromissos fixos serão preservados.</p><div class="daily-selection">${rows.map(({task,reason})=>`<div class="daily-pending${reason?' daily-unavailable':''}"><label><input type="checkbox" name="task" value="${safe(task.id)}"${v.ids.includes(task.id)?' checked':''}${reason?' disabled':''}><span><strong>${safe(task.title)}</strong><small>${reason?safe(reason):`${task.estimate} min · planejada: ${safe(daysLabel(task.plannedDate))}`}</small>${task.date?`<small>${task.dueType==='prazo'?'Prazo preservado':'Meta preservada'}: ${safe(daysLabel(task.date))}${task.dueTime?' · '+safe(task.dueTime):''}</small>`:''}</span></label>${button('Abrir','daily-open-task',false,`data-id="${safe(task.id)}"`)}</div>`).join('')||'<p class="small muted">Nenhuma pendência deste dia. Você pode encerrar sem reagendar nada.</p>'}</div>${eligible.length?`<div class="form-grid daily-fields">${field('Planejar para','day',v.day,'date',`required min="${P.addDays(TODAY,1)}"`)}${field('Livre a partir de','availableFrom',v.availableFrom,'time','required')}${field('Até','availableTo',v.availableTo,'time','required')}${field('Limite total do dia (min)','capacityMinutes',v.capacityMinutes,'number','required min="1" max="1440"')}</div><p class="small muted">O limite considera tarefas, estudos, rotinas e compromissos previstos no dia.</p>${footer('Ver prévia')}`:`<div class="dialog-actions">${button('Fechar','close-dialog')}${button('Ver tarefas','daily-tasks')}</div>`}</form>`);
    }
    function showPreview(){
      const draft=view().draft;if(!draft)return;
      showDialog('Revisar o próximo dia',`<form id="daily-preview-form" data-id="${safe(draft.id)}" data-scope="${safe(draft.scope)}"><p class="daily-intro">${safe(daysLabel(draft.day))} · janela ${safe(draft.availableFrom)}–${safe(draft.availableTo)}</p><div class="daily-preview">${draft.operations.map(op=>{const task=state.tasks.find(t=>t.id===op.taskId);return `<article class="daily-change"><strong>${safe(op.title)}</strong><span>${safe(daysLabel(task?.plannedDate))}${task?.plannedTime?' · '+safe(task.plannedTime):''} → ${safe(daysLabel(op.day))} · ${safe(op.time)} (${op.minutes} min)</span><small>${task?.date?`${task.dueType==='prazo'?'Prazo':'Meta'} preservado: ${safe(daysLabel(task.date))}${task.dueTime?' · '+safe(task.dueTime):''}`:'Continua sem prazo.'}</small></article>`;}).join('')||'<p class="small muted">Nenhuma alteração cabe nas condições escolhidas.</p>'}</div>${draft.pending.length?`<section class="daily-section daily-pending-summary"><h3>Continuam pendentes (${draft.pending.length})</h3>${draft.pending.map(p=>`<p><strong>${safe(p.title)}</strong><br>${safe(p.reason)}</p>`).join('')}</section>`:''}<p class="small">Total previsto: ${draft.plannedMinutes} / ${draft.capacityMinutes} min. Nenhuma tarefa foi movida ainda.</p>${footer(draft.operations.length?'Aplicar '+draft.operations.length+' ajuste(s)':'','daily-end')}</form>`);
    }
    function showResult(batch){
      showDialog('Planejamento atualizado',`<p class="daily-intro">${batch.journal.length} tarefa(s) replanejada(s). Os prazos continuam iguais.</p>${batch.journal.map(j=>state.tasks.find(t=>t.id===j.id)).filter(Boolean).map(taskLine).join('')}<div class="dialog-actions">${button('Fechar','close-dialog')}${button('Desfazer lote','daily-undo',false,`data-id="${safe(batch.id)}" data-scope="${safe(state.scope)}"`)}</div>`);
    }
    function undo(id,ownerScope){
      if(!editable())return;try{D.undo(state,id,{scope:state.scope,ownerScope});closeDialog();render();notify('Planejamento anterior restaurado; prazos preservados.');}catch(error){notify(error.message);}
    }
    Object.assign(actions,{
      'daily-start':openStart,'daily-end':openEnd,
      'daily-open-task':el=>{const t=state.tasks.find(t=>t.id===el.dataset.id&&D.visible(t,state.scope));if(!t){notify('Tarefa indisponível neste contexto.');return;}closeDialog();ctx.taskDetail(t.id);},
      'daily-open-event':el=>{const event=ctx.plugins.experience?.calendarEvents?.().find(e=>e.id===el.dataset.id);if(event)ctx.plugins.experience.openCalendarEvent(event.id);},
      'daily-context':()=>{closeDialog();if(ctx.plugins.tasksSystem?.openDayContext){ctx.plugins.tasksSystem.openDayContext();return;}navigate('dashboard');const form=$('day-context-form'),details=form?.closest('details');if(details)details.open=true;form?.querySelector('textarea')?.focus();},
      'daily-tasks':()=>{closeDialog();navigate('tarefas');},
      'daily-agenda':()=>{closeDialog();state.calendarDate=new Date(TODAY+'T12:00:00Z');state.view='week';navigate('calendario');},
      'daily-undo':el=>undo(el.dataset.id,el.dataset.scope),
      'daily-last':()=>{const batch=(state.planBatches||[]).find(b=>b.id===view().lastBatchId&&!b.undone);if(batch)showResult(batch);}
    });
    mutationActions.add('daily-undo');
    document.addEventListener('submit',event=>{
      const form=event.target;if(!['daily-end-form','daily-preview-form'].includes(form.id))return;event.preventDefault();
      if(!editable())return;
      try{
        if(form.dataset.scope!==state.scope)throw Error('Reabra o encerramento neste contexto.');
        const v=view();
        if(form.id==='daily-end-form'){
          const data=new FormData(form);Object.assign(v,{ids:data.getAll('task').map(String),day:String(data.get('day')||''),availableFrom:String(data.get('availableFrom')||''),availableTo:String(data.get('availableTo')||''),capacityMinutes:Number(data.get('capacityMinutes'))});
          v.draft=D.preview(state,{...v,...options(),id:'daily-'+(++sequence)});showPreview();
        }else{
          if(!v.draft||v.draft.id!==form.dataset.id)throw Error('Reabra a prévia antes de aplicar.');
          const batch=D.apply(state,v.draft,{scope:state.scope,projects});v.lastBatchId=batch.id;closeDialog();render();showResult(batch);
        }
      }catch(error){if($('daily-error'))$('daily-error').textContent=error.message;else notify(error.message);}
    });
    function onRender(){
      if(state.route!=='dashboard'||state.search||!['normal','offline'].includes(state.demoState))return;
      const page=$('main')?.querySelector('.page-content');if(!page||$('daily-strip'))return;
      const batch=(state.planBatches||[]).find(b=>b.id===view().lastBatchId&&!b.undone),strip=document.createElement('section');strip.id='daily-strip';strip.className='daily-strip';strip.setAttribute('aria-label','Abertura e encerramento opcionais do dia');strip.innerHTML=`<span>Seu ritmo</span><div>${button('Começar dia','daily-start')}${button('Encerrar dia','daily-end')}${batch?button('Ver último ajuste','daily-last'):''}</div>`;
      const heading=page.querySelector('.page-heading');if(heading)heading.insertAdjacentElement('afterend',strip);else page.prepend(strip);
    }
    return {onRender,openStart,openEnd,domain:D,snapshot:()=>({dailyPreview:view().draft,dailyLastBatchId:view().lastBatchId})};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={createDomain};else root.GNDailyInstall=install;
})(typeof window!=='undefined'?window:globalThis);
