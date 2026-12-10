'use strict';
(function(root){
  const text=value=>String(value??'').trim();
  const copy=value=>JSON.parse(JSON.stringify(value));
  function createDomain(T,P){
    const scopeKey=scope=>{if(!['pessoal','estudos','profissional'].includes(scope))throw Error('Contexto inválido.');return P.scopeOf(scope);};
    const visible=(record,scope)=>P.sameScope(record,scope)&&(scope!=='estudos'||record.area==='estudos');
    const activeProject=p=>!p.archived&&!p.archived_at&&['ativo','planejado'].includes(p.lifecycle);
    function initialize(model){
      if(!model.taskAutomation)model.taskAutomation={policies:{pessoal:{mode:'preview',paused:false,maxPerDay:1},profissional:{mode:'preview',paused:false,maxPerDay:1}},proposals:[],jobs:[],history:[],signatures:{},lastRuns:{},diagnostics:{},sequence:0};
      return model.taskAutomation;
    }
    const mutable=model=>{if(model.demoState!=='normal')throw Error(model.demoState==='offline'?'Sem conexão. Reconecte para editar.':'Volte ao estado Normal para alterar.');};
    const stamp=store=>++store.sequence;
    const policy=(model,scope)=>initialize(model).policies[scopeKey(scope)];
    function optionsValid({scope,today,projects}){scopeKey(scope);if(!P.validDate(today)||!Array.isArray(projects))throw Error('Contexto de revisão indisponível.');}
    function projectBlocked(model,p,projects){return T.blockers(model,{id:'',title:'',area:p.area,project:p.id,status:'a_fazer',dependsOn:[]},projects).length>0;}
    function sourceFor(model,p,projects){
      if(!activeProject(p)||projectBlocked(model,p,projects))return null;
      if(model.tasks.some(t=>P.sameScope(t,p.area)&&t.project===p.id&&T.isOpen(t)))return null;
      const milestone=(model.milestones||[]).find(m=>m.project===p.id&&!m.done&&!m.archived&&!m.archived_at&&text(m.title));
      if(!milestone&&!text(p.goal))return null;
      const kind=milestone?'milestone':'project-result',id=milestone?.id||p.id,sourceText=text(milestone?.title||p.goal);
      const version=JSON.stringify({kind,id,project:p.id,projectName:p.name,area:p.area,lifecycle:p.lifecycle,text:sourceText,sourceDate:milestone?.date||'',done:milestone?.done||false});
      return {key:kind+':'+id,kind,id,version,sourceText,project:p.id,projectName:p.name,area:p.area,title:(milestone?'Preparar próximo passo do marco: '+milestone.title:'Definir próximo passo de '+p.name).slice(0,160),reason:milestone?'Este projeto ativo tem um marco registrado e nenhuma tarefa aberta.':'Este projeto ativo tem um resultado registrado e nenhuma tarefa aberta.'};
    }
    function fingerprint(model,{scope,today,projects}){
      const ps=projects.filter(p=>P.sameScope(p,scope)),ids=new Set(ps.map(p=>p.id));
      return JSON.stringify({scope,today,projects:ps.map(p=>[p.id,p.area,p.ambito,p.name,p.lifecycle,p.goal,p.archived,p.archived_at]),tasks:model.tasks.filter(t=>P.sameScope(t,scope)),milestones:(model.milestones||[]).filter(m=>ids.has(m.project)),relations:(model.relations||[]).filter(r=>ids.has(r.from)||ids.has(r.to))});
    }
    function diagnostics(model,{scope,today,projects}){
      const review=T.review(model,{scope,projects,today}),out=[];
      for(const t of review.inbox)out.push({id:'inbox:'+t.id,kind:'task',recordId:t.id,title:t.title,reason:'Entrada ainda não organizada.',area:t.area});
      for(const t of review.blocked)out.push({id:'blocked:'+t.id,kind:'task',recordId:t.id,title:t.title,reason:T.blockers(model,t,projects).map(b=>b.reason||b.title).join(' · '),area:t.area});
      for(const t of review.open){
        if(t.dueType==='prazo'&&t.date&&!t.plannedDate)out.push({id:'deadline:'+t.id,kind:'task',recordId:t.id,title:t.title,reason:'Prazo confirmado sem dia de execução. Planeje na tarefa; o prazo será preservado.',area:t.area});
        if(!Number.isInteger(t.estimate)||t.estimate<1)out.push({id:'estimate:'+t.id,kind:'task',recordId:t.id,title:t.title,reason:'Falta uma estimativa válida para avaliar capacidade.',area:t.area});
      }
      for(const p of projects.filter(p=>visible(p,scope)&&activeProject(p))){
        if(model.tasks.some(t=>P.sameScope(t,p.area)&&t.project===p.id&&T.isOpen(t)))continue;
        out.push({id:'project:'+p.id,kind:'project',recordId:p.id,title:p.name,area:p.area,reason:projectBlocked(model,p,projects)?'Sem tarefa aberta; há um pré-requisito de projeto pendente.':text(p.goal)||(model.milestones||[]).some(m=>m.project===p.id&&!m.done&&text(m.title))?'Sem tarefa aberta. Há uma fonte explícita para preparar o próximo passo.':'Sem tarefa aberta nem resultado/marco explícito. Revise a origem no espaço Projetos.'});
      }
      return out;
    }
    function review(model,options){
      mutable(model);optionsValid(options);const store=initialize(model),signature=fingerprint(model,options),view=options.scope;
      for(const proposal of store.proposals.filter(p=>visible(p,view)&&p.status==='applied')){
        if((model.taskBatches||[]).some(b=>b.id===proposal.batchId&&b.undone)){
          proposal.status='undone';
          store.history.push({id:'task-auto-history-'+stamp(store),kind:'undo',proposalId:proposal.id,scope:scopeKey(view),area:proposal.area,date:options.today,title:proposal.title,reason:'Criação desfeita em outra visão; a mesma fonte não será reaplicada.'});
        }
      }
      if(store.signatures[view]===signature)return store.jobs.findLast(j=>j.view===view)||null;
      const sources=options.projects.filter(p=>visible(p,view)).map(p=>sourceFor(model,p,options.projects)).filter(Boolean);
      for(const proposal of store.proposals.filter(p=>visible(p,view)&&p.status==='pending')){
        if(!sources.some(s=>s.key===proposal.source.key&&s.version===proposal.source.version)){proposal.status='obsolete';proposal.note='A origem mudou ou já existe uma tarefa aberta. Revise a situação atual.';}
      }
      for(const source of sources){
        if(store.proposals.some(p=>p.source.key===source.key&&p.source.version===source.version))continue;
        store.proposals.push({id:'task-auto-proposal-'+stamp(store),area:source.area,source,status:'pending',title:source.title,estimate:15,createdDate:options.today});
      }
      store.diagnostics[view]=diagnostics(model,options);store.signatures[view]=signature;
      const job={id:'task-auto-job-'+stamp(store),scope:scopeKey(view),view,date:options.today,at:Date.now(),diagnostics:store.diagnostics[view].length,pending:store.proposals.filter(p=>visible(p,view)&&p.status==='pending').length,created:0};store.jobs.push(job);return job;
    }
    function getProposal(model,id,scope){const proposal=initialize(model).proposals.find(p=>p.id===id&&visible(p,scope));if(!proposal)throw Error('Proposta indisponível neste contexto.');return proposal;}
    function automaticCount(model,scope,today){return initialize(model).history.filter(h=>h.kind==='apply'&&h.automatic&&h.scope===scopeKey(scope)&&h.date===today).length;}
    function apply(model,id,input,options){
      mutable(model);optionsValid(options);const store=initialize(model),proposal=getProposal(model,id,options.scope),rule=policy(model,options.scope);
      if(rule.paused)throw Error('A criação está pausada neste espaço.');
      const title=text(input.title),estimate=Number(input.estimate),request=JSON.stringify({title,estimate});
      if(proposal.status==='applied'){if(proposal.request!==request)throw Error('Esta proposta já foi aplicada com outro conteúdo.');return store.history.find(h=>h.kind==='apply'&&h.proposalId===id);}
      if(proposal.status!=='pending')throw Error('Esta proposta não está mais disponível. Faça uma nova revisão.');
      if(!title||title.length>160||!Number.isInteger(estimate)||estimate<1||estimate>480)throw Error('Informe título de até 160 caracteres e estimativa entre 1 e 480 min.');
      const project=options.projects.find(p=>p.id===proposal.source.project&&visible(p,options.scope)),source=project&&sourceFor(model,project,options.projects);
      if(!source||source.key!==proposal.source.key||source.version!==proposal.source.version)throw Error('A fonte mudou ou já existe uma tarefa aberta. Revise antes de aplicar.');
      if(model.tasks.some(t=>P.sameScope(t,options.scope)&&T.isOpen(t)&&P.normalize(t.title)===P.normalize(title)))throw Error('Já existe uma tarefa aberta com esse título. Abra a tarefa existente.');
      if(options.automatic){
        if(rule.mode!=='automatic')throw Error('Criação automática não autorizada neste espaço.');
        if(automaticCount(model,options.scope,options.today)>=rule.maxPerDay)throw Error('Limite diário de criação automática atingido.');
      }
      const data={title,description:'Fonte registrada: '+source.sourceText+'\n\n'+source.reason+' Texto-base por regra fixa; nenhuma interpretação por IA.',area:source.area,project:source.project,status:'a_fazer',priority:'nenhuma',estimate,date:'',dueTime:'',dueType:'meta',plannedDate:'',plannedTime:'',planningFlexible:false,scheduleLocked:false,origin:'Assistência local',source:{type:source.kind,id:source.id,version:source.version,reason:source.reason}};
      const batch=T.saveTask(model,data,{scope:options.scope,projects:options.projects,today:options.today,id:'task-auto-apply-'+proposal.id,reason:'Criar próxima ação a partir de fonte explícita'});
      const record={id:'task-auto-history-'+stamp(store),kind:'apply',proposalId:id,scope:scopeKey(options.scope),area:source.area,date:options.today,title,automatic:!!options.automatic,batchId:batch.id,taskId:batch.taskIds[0],reason:source.reason};
      store.history.push(record);Object.assign(proposal,{status:'applied',title,estimate,request,batchId:batch.id,taskId:record.taskId});return record;
    }
    function ignore(model,id,{scope,today}){
      mutable(model);scopeKey(scope);const store=initialize(model),proposal=getProposal(model,id,scope);if(proposal.status==='ignored')return proposal;
      if(proposal.status!=='pending')throw Error('Esta proposta não está mais pendente.');proposal.status='ignored';
      store.history.push({id:'task-auto-history-'+stamp(store),kind:'ignore',proposalId:id,scope:scopeKey(scope),area:proposal.area,date:today,title:proposal.title,reason:'Proposta dispensada por você.'});return proposal;
    }
    function undo(model,id,{scope,today,projects}){
      mutable(model);const store=initialize(model),proposal=getProposal(model,id,scope);if(proposal.status==='undone')return proposal;
      if(proposal.status!=='applied')throw Error('Esta proposta não tem uma criação ativa para desfazer.');
      T.undo(model,proposal.batchId,{scope,projects});proposal.status='undone';
      store.history.push({id:'task-auto-history-'+stamp(store),kind:'undo',proposalId:id,scope:scopeKey(scope),area:proposal.area,date:today,title:proposal.title,reason:'Criação desfeita. Esta mesma fonte não gerará outra tarefa automaticamente.'});return proposal;
    }
    function setPolicy(model,input,{scope}){
      mutable(model);const rule=policy(model,scope),maxPerDay=Number(input.maxPerDay);
      if(!['preview','automatic'].includes(input.mode)||typeof input.paused!=='boolean'||!Number.isInteger(maxPerDay)||maxPerDay<1||maxPerDay>3)throw Error('Escolha o modo e um limite entre 1 e 3 por dia.');
      Object.assign(rule,{mode:input.mode,paused:input.paused,maxPerDay});return rule;
    }
    function run(model,options){
      if(model.demoState!=='normal')return {job:null,created:[],changed:false};
      const store=initialize(model),before=store.jobs.length,job=review(model,options),rule=policy(model,options.scope),created=[];
      const deferred=new Set(options.deferProposalIds||[]),runSignature=store.signatures[options.scope]+JSON.stringify([rule,[...deferred].sort()]);
      if(store.lastRuns[options.scope]===runSignature)return {job,created,changed:store.jobs.length!==before};
      if(rule.mode==='automatic'&&!rule.paused){
        for(const proposal of store.proposals.filter(p=>visible(p,options.scope)&&p.status==='pending')){
          if(deferred.has(proposal.id))continue;
          if(automaticCount(model,options.scope,options.today)>=rule.maxPerDay)break;
          try{created.push(apply(model,proposal.id,{title:proposal.title,estimate:proposal.estimate},{...options,automatic:true}));}
          catch(error){proposal.note=error.message;}
        }
      }
      if(created.length){store.diagnostics[options.scope]=diagnostics(model,options);store.signatures[options.scope]=fingerprint(model,options);if(job){job.created+=created.length;job.pending=store.proposals.filter(p=>visible(p,options.scope)&&p.status==='pending').length;}}
      store.lastRuns[options.scope]=store.signatures[options.scope]+JSON.stringify([rule,[...deferred].sort()]);
      return {job,created,changed:store.jobs.length!==before||created.length>0};
    }
    return {initialize,visible,policy,review,apply,ignore,undo,setPolicy,run,automaticCount,diagnostics};
  }
  const api={createDomain};
  root.GNTaskAutomationLogic=api;
  if(!root.document)return;
  root.GNTaskAutomationInstall=function(ctx){
    const {state,projects,TODAY,$,escape:safe,button,heading,actions,mutationActions,notify,render,navigate}=ctx;
    const P=root.GNPlanningDomain,T=root.GNTasksDomain.createDomain(P),D=createDomain(T,P),drafts=new Map();D.initialize(state);
    const opts=()=>({scope:state.scope,today:TODAY,projects,deferProposalIds:[...drafts.keys()]}),store=()=>state.taskAutomation,scopeName=()=>P.scopeOf(state.scope)==='profissional'?'Profissional':'Pessoal · inclui Estudos';
    const selected=(a,b)=>a===b?' selected':'',disabled=()=>state.demoState==='offline'?' disabled':'';
    function summary(){const rule=D.policy(state,state.scope),pending=store().proposals.filter(p=>D.visible(p,state.scope)&&p.status==='pending').length,diagnostics=(store().diagnostics[state.scope]||[]).length,last=store().jobs.findLast(j=>j.view===state.scope);return {mode:rule.mode,paused:rule.paused,pending,diagnostics,applied:store().history.filter(h=>D.visible(h,state.scope)&&h.kind==='apply').length,lastRun:last?.date||null,label:!ctx.automationAllowed()?'Atena · novas automações suspensas':rule.paused?'Automações pausadas':pending?pending+' proposta(s) para revisar':diagnostics?diagnostics+' ponto(s) para revisar':'Regras e propostas revisáveis'};}
    function page(){
      const rule=D.policy(state,state.scope),data=summary(),pending=store().proposals.filter(p=>D.visible(p,state.scope)&&p.status==='pending'),issues=store().diagnostics[state.scope]||[],history=store().history.filter(h=>D.visible(h,state.scope)).slice(-12).reverse();
      return `<div class="button-row">${button('Revisar agora','task-auto-review')}</div><div class="notice"><strong>Regras locais · disponibilidade supervisionada pela Atena.</strong> Detectam condições objetivas e usam textos-base; não compreendem livremente o contexto. Prazos, prioridade e registros de outros espaços são preservados.</div><section class="panel"><div class="panel-heading">Política · ${safe(scopeName())}</div><div class="panel-body"><form id="task-auto-policy-form" data-scope="${safe(state.scope)}"><div class="form-grid"><label class="form-field">Criação de próximas ações<select name="mode"${disabled()}><option value="preview"${selected(rule.mode,'preview')}>Somente propor</option><option value="automatic"${selected(rule.mode,'automatic')}>Criar automaticamente</option></select></label><label class="form-field">Limite automático por dia<select name="maxPerDay"${disabled()}>${[1,2,3].map(n=>`<option value="${n}"${selected(rule.maxPerDay,n)}>${n} tarefa(s)</option>`).join('')}</select></label></div><label class="checkbox-line"><input type="checkbox" name="paused"${rule.paused?' checked':''}${disabled()}>Pausar criação neste espaço</label><p class="small muted">Só cria uma tarefa sem prazo, horário ou prioridade, quando há resultado/marco explícito e nenhuma tarefa aberta no projeto. Não edita o projeto. ${D.automaticCount(state,state.scope,TODAY)} / ${rule.maxPerDay} criações automáticas por dia. Desfazer não repõe o limite.</p><p class="form-error" id="task-auto-policy-error" role="alert"></p><button class="xp-button primary" type="submit"${disabled()}>Salvar política</button></form></div></section><section class="panel"><div class="panel-heading">Propostas (${pending.length})</div><div class="panel-body">${pending.map(p=>`<form id="task-auto-proposal-${safe(p.id)}" class="task-auto-proposal" data-proposal="${safe(p.id)}" data-scope="${safe(state.scope)}"><label class="form-field">Título editável<input name="title" value="${safe(drafts.get(p.id)?.title??p.title)}" required maxlength="160"${disabled()}></label><div class="flow-row"><span>Projeto: <button type="button" class="text-button" data-action="task-auto-project" data-id="${safe(p.source.project)}">${safe(p.source.projectName)}</button> · ${safe(p.area)}</span><label class="form-field">Estimativa (min)<input name="estimate" type="number" min="1" max="480" value="${safe(drafts.get(p.id)?.estimate??p.estimate)}" required${disabled()}></label></div><details><summary>Fonte e motivo</summary><p>${safe(p.source.sourceText)}</p><p class="small muted">${safe(p.source.reason)} Modelo fixo; edite o título para torná-lo específico.</p></details>${drafts.has(p.id)?'<p class="small">Rascunho em edição: aplique para criar esta tarefa.</p>':''}${p.note?`<p class="small">${safe(p.note)}</p>`:''}<p class="form-error" role="alert" data-task-auto-error></p><div class="button-row"><button type="submit" class="xp-button primary"${rule.paused||state.demoState==='offline'?' disabled':''}>Criar tarefa</button>${button('Dispensar','task-auto-ignore',false,`data-id="${safe(p.id)}"`)}</div></form>`).join('<hr>')||'<p class="small muted">Nenhuma proposta pendente. Sem fonte explícita, nenhuma ação é inventada.</p>'}</div></section><section class="panel"><div class="panel-heading">Pontos de revisão (${issues.length})</div><div class="panel-body">${issues.map(item=>`<div class="flow-row"><div><strong>${safe(item.title)}</strong><p class="small">${safe(item.reason)}</p></div>${button('Abrir origem',item.kind==='project'?'task-auto-project':'task-auto-task',false,`data-id="${safe(item.recordId)}"`)}</div>`).join('')||'<p class="small muted">Nenhum ponto identificado pelas regras desta revisão.</p>'}</div></section><section class="panel"><div class="panel-heading">Ações recentes</div><div class="panel-body">${history.map(item=>{const p=store().proposals.find(p=>p.id===item.proposalId);return `<div class="flow-row"><div><strong>${safe(item.title)}</strong><p class="small">${item.kind==='apply'?(item.automatic?'Criada automaticamente':'Criada após revisão'):item.kind==='ignore'?'Proposta dispensada':'Criação desfeita'} · ${safe(item.date)}</p></div><div class="button-row">${item.kind==='apply'&&p?.status==='applied'?button('Abrir tarefa','task-auto-task',false,`data-id="${safe(item.taskId)}"`)+button('Desfazer','task-auto-undo',false,`data-id="${safe(item.proposalId)}"`):''}</div></div>`;}).join('')||'<p class="small muted">Nenhuma ação na sua conta.</p>'}<p class="small muted">${data.lastRun?'Última revisão agrupada: '+safe(data.lastRun):'Revisão ainda não executada.'} Alterações são confirmadas pelo servidor.</p></div></section><div class="button-row">${button('Acompanhamentos','task-auto-followups')}${button('Política do Meu dia','task-auto-day')}</div>`;
    }
    function reportRun(result){if(result.created.length)notify(result.created.length+' próxima(s) ação(ões) criada(s) por regra local.');}
    function run(){const result=ctx.runAutomation(()=>D.run(state,opts()));if(result)reportRun(result);return result;}
    function guarded(fn){return element=>{try{fn(element);}catch(error){notify(error.message);}};}
    Object.assign(actions,{
      'task-auto-review':guarded(()=>{if(!ctx.automationAllowed()){notify(ctx.automationMessage());return;}run();render();}),
      'task-auto-ignore':guarded(el=>{D.ignore(state,el.dataset.id,opts());drafts.delete(el.dataset.id);render();notify('Proposta dispensada; não será recriada pela mesma fonte.');}),
      'task-auto-undo':guarded(el=>{D.undo(state,el.dataset.id,opts());render();notify('Criação desfeita; outras edições foram preservadas.');}),
      'task-auto-task':guarded(el=>{const task=state.tasks.find(t=>t.id===el.dataset.id&&D.visible(t,state.scope));if(!task)throw Error('Tarefa indisponível neste contexto.');ctx.taskDetail(task.id);}),
      'task-auto-project':guarded(el=>{const project=projects.find(p=>p.id===el.dataset.id&&D.visible(p,state.scope));if(!project)throw Error('Projeto indisponível neste contexto.');ctx.openProject(project.id);}),
      'task-auto-followups':()=>{if(ctx.plugins.tasksSystem?.openSection){ctx.plugins.tasksSystem.openSection('followups');return;}state.tasksSection='followups';state.taskView='followups';navigate('tarefas');},
      'task-auto-day':()=>{if(ctx.plugins.tasksSystem?.openDayContext){ctx.plugins.tasksSystem.openDayContext();return;}navigate('dashboard');const form=$('day-context-form');const details=form?.closest('details');if(details)details.open=true;form?.querySelector('textarea')?.focus();}
    });
    for(const name of ['task-auto-review','task-auto-ignore','task-auto-undo'])mutationActions.add(name);
    document.addEventListener('input',event=>{
      const form=event.target.closest?.('form[data-proposal]');if(!form||!form.id.startsWith('task-auto-proposal-')||state.demoState!=='normal'||form.dataset.scope!==state.scope)return;
      const fd=new FormData(form);drafts.set(form.dataset.proposal,{title:String(fd.get('title')||''),estimate:String(fd.get('estimate')||'')});
    });
    document.addEventListener('submit',event=>{
      const form=event.target;if(form.id!=='task-auto-policy-form'&&!form.id.startsWith('task-auto-proposal-'))return;event.preventDefault();
      try{
        if(form.dataset.scope!==state.scope)throw Error('Reabra a automação neste contexto.');const fd=new FormData(form);
        if(form.id==='task-auto-policy-form'){D.setPolicy(state,{mode:String(fd.get('mode')),maxPerDay:Number(fd.get('maxPerDay')),paused:fd.has('paused')},opts());render();notify('Política local salva para '+scopeName()+'.');}
        else {D.apply(state,form.dataset.proposal,{title:String(fd.get('title')||''),estimate:Number(fd.get('estimate'))},opts());drafts.delete(form.dataset.proposal);render();notify('Tarefa criada; fonte e motivo disponíveis no detalhe.');}
      }catch(error){const slot=form.id==='task-auto-policy-form'?$('task-auto-policy-error'):form.querySelector('[data-task-auto-error]');if(slot)slot.textContent=error.message;else notify(error.message);}
    });
    function beforeRender(){
      if(state.demoState!=='normal'||document.visibilityState!=='visible'||$('dialog')?.open||document.activeElement?.matches?.('input,textarea,select,[contenteditable="true"]'))return;
      run();
    }
    return {render:page,summary,beforeRender,domain:D,snapshot:()=>({taskAutomation:copy(store())})};
  };
})(typeof window==='undefined'?globalThis:window);
