'use strict';
(function(root){
  const statuses={inbox:'Inbox',a_fazer:'A fazer',em_andamento:'Em andamento',aguardando:'Aguardando',concluida:'Concluída',cancelada:'Cancelada'};
  const priorities=['urgente','alta','normal','baixa','nenhuma'];
  const areas=['pessoal','estudos','profissional'];
  const fields=new Set(['id','title','description','area','project','section','status','priority','date','dueType','dueTime','plannedDate','plannedTime','estimate','planningFlexible','parentId','dependsOn','labels','waitingReason','archived','checklist','origin','source','done','scheduleLocked','studySubjectId','subject','studyProgramId','studyOccurrenceDate','goalException']);
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const copy=x=>JSON.parse(JSON.stringify(x));
  const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  const boundary=x=>x==='profissional'?'profissional':'pessoal';
  function fail(code,message){const e=new Error(message);e.code=code;throw e;}
  function text(value,name,max,empty=true){if(typeof value!=='string'||value.length>max||!empty&&!value.trim())fail('INVALID_FIELD',name+' inválido.');return value.trim();}
  function identifier(value){return typeof value==='string'&&value.length>0&&value.length<=160&&!/[\u0000-\u001f]/.test(value);}
  function createDomain(P){
    if(!P||!P.planningConstraint||!P.busySlots)throw Error('O domínio de planejamento precisa ser carregado primeiro.');
    const registries=new WeakMap();
    const version=t=>P.taskVersion(t);
    const isOpen=t=>!!t&&P.openTask(t);
    const sameBoundary=(a,b)=>!!a&&!!b&&areas.includes(a.area)&&areas.includes(b.area)&&boundary(a.area)===boundary(b.area)&&(!a.ambito||a.ambito===boundary(a.area))&&(!b.ambito||b.ambito===boundary(b.area));
    const visible=(t,scope)=>!!t&&areas.includes(scope)&&areas.includes(t.area)&&boundary(t.area)===boundary(scope)&&(!t.ambito||t.ambito===boundary(scope))&&(scope!=='estudos'||t.area==='estudos');
    const done=t=>!!t&&(t.status==='concluida'||(!t.status&&t.done===true));
    const archived=t=>!!(t.archived||t.archived_at);
    function ensure(model){
      if(!model||typeof model!=='object')fail('INVALID_MODEL','Estado de tarefas indisponível.');
      for(const key of ['tasks','taskBatches']){if(model[key]===undefined)model[key]=[];else if(!Array.isArray(model[key]))fail('INVALID_MODEL','Coleção de tarefas inválida.');}
      return model;
    }
    function blockers(model,task,projects=[]){
      if(!task)return [];
      const result=[];
      for(const id of new Set(task.dependsOn||[])){
        const dep=(model.tasks||[]).find(t=>t.id===id);
        if(!dep||!sameBoundary(task,dep)||!done(dep))result.push({kind:'task',id,title:dep&&sameBoundary(task,dep)?dep.title:'Dependência indisponível',reason:!dep?'A tarefa de referência não está disponível.':!sameBoundary(task,dep)?'Dependência fora do contexto.':'Conclua a tarefa anterior.'});
      }
      for(const relation of model.relations||[]){
        if(relation.type!=='depends_on'||relation.from!==task.project)continue;
        const dep=projects.find(p=>p.id===relation.to);
        if(!dep||!sameBoundary(task,dep)||archived(dep)||dep.lifecycle!=='concluido')result.push({kind:'project',id:relation.to,title:dep&&sameBoundary(task,dep)?dep.name:'Projeto de referência indisponível',reason:dep&&archived(dep)?'Dependência pendente: o projeto de referência está arquivado.':'O projeto depende de um resultado ainda não concluído.'});
      }
      if(task.status==='aguardando')result.push({kind:'waiting',id:task.id,title:'Aguardando',reason:task.waitingReason||'Defina a próxima ação ou registre o que está aguardando.'});
      return result;
    }
    function preflight(model,options){
      if(model?.demoState==='offline')fail('OFFLINE','Sem conexão. Volte ao estado Normal para alterar tarefas.');
      if(!model||!Array.isArray(model.tasks))fail('INVALID_MODEL','Estado de tarefas indisponível.');
      if(!areas.includes(options.scope)||!P.validDate(options.today))fail('INVALID_CONTEXT','Contexto ou dia de referência inválido.');
      if(!identifier(options.id))fail('INVALID_ID','Identificador da operação inválido.');
      const ids=new Set();for(const t of model.tasks){if(!identifier(t.id)||ids.has(t.id))fail('DUPLICATE_ID','Há tarefas com identidade inválida ou repetida.');ids.add(t.id);}
      if(!Array.isArray(options.projects))fail('INVALID_CONTEXT','Referências de projetos indisponíveis.');
    }
    function existing(model,id,scope,expected){
      const t=model.tasks.find(t=>t.id===id);
      if(!t||!visible(t,scope))fail('NOT_FOUND','A tarefa não está disponível neste contexto.');
      if(typeof expected!=='string'||version(t)!==expected)fail('STALE_VERSION','Esta tarefa mudou. Reabra o editor para preservar a alteração mais recente.');
      return t;
    }
    function strings(value,name,max=30){
      if(!Array.isArray(value)||value.length>max||value.some(v=>!identifier(v)))fail('INVALID_FIELD',name+' inválidas.');
      return [...new Set(value)];
    }
    function labels(value){
      if(!Array.isArray(value)||value.length>20)fail('INVALID_FIELD','Use até 20 etiquetas.');
      return [...new Set(value.map(v=>text(v,'Etiqueta',40,false).normalize('NFKC').replace(/\s+/g,' ').toLocaleLowerCase('pt-BR')))];
    }
    function checklist(value,prior){
      if(!Array.isArray(value)||value.length>100)fail('INVALID_FIELD','Checklist inválido.');
      const seen=new Set();
      const result=value.map(item=>{
        if(!item||!identifier(item.id)||seen.has(item.id)||typeof item.done!=='boolean')fail('INVALID_FIELD','Item de checklist inválido ou repetido.');
        seen.add(item.id);const record={id:item.id,text:text(item.text,'Texto do checklist',300,false),done:item.done};
        if(item.subtaskId){if(!identifier(item.subtaskId))fail('INVALID_FIELD','Subtarefa do checklist inválida.');record.subtaskId=item.subtaskId;}
        return record;
      });
      for(const item of prior?.checklist||[]){
        if(!item.subtaskId)continue;
        const next=result.find(x=>x.id===item.id);
        if(!next||next.subtaskId!==item.subtaskId)fail('LINK_PROTECTED','O item convertido mantém o vínculo com sua subtarefa. Abra a subtarefa para alterá-la.');
        if(next.done!==item.done)fail('LINK_PROTECTED','Conclua ou reabra a subtarefa pelo próprio registro.');
      }
      return result;
    }
    function shape(input,prior,options,{conversion=false}={}){
      if(!input||typeof input!=='object'||Array.isArray(input))fail('INVALID_FIELD','Dados de tarefa inválidos.');
      for(const k of Object.keys(input))if(!fields.has(k))fail('INVALID_FIELD','Campo não permitido no editor: '+k+'.');
      const raw={...prior,...input};
      const t={...prior,id:raw.id,studySubjectId:raw.studySubjectId??raw.subject??'',studyProgramId:raw.studyProgramId||'',studyOccurrenceDate:raw.studyOccurrenceDate||'',...(raw.goalException?{goalException:copy(raw.goalException)}:{}),title:text(raw.title,'Título',160,false),description:text(raw.description??'','Descrição',4000),area:raw.area??options.scope,project:raw.project??'',section:raw.section??'',status:raw.status||(raw.done?'concluida':raw.project?'a_fazer':'inbox'),priority:raw.priority??'normal',date:raw.date??'',dueType:raw.dueType??'meta',dueTime:raw.dueTime??'',plannedDate:raw.plannedDate??'',plannedTime:raw.plannedTime??'',estimate:raw.estimate??30,planningFlexible:raw.planningFlexible??false,parentId:raw.parentId??'',dependsOn:strings(raw.dependsOn??[],'Dependências'),labels:labels(raw.labels??[]),waitingReason:text(raw.waitingReason??'','Motivo da espera',1000),archived:raw.archived??!!raw.archived_at,checklist:checklist(raw.checklist??[],conversion?null:prior)};
      if(!identifier(t.id)||!visible(t,options.scope)||prior&&boundary(t.area)!==boundary(prior.area))fail('INVALID_CONTEXT','A tarefa precisa permanecer no mesmo contexto.');
      if(!own(statuses,t.status)||!priorities.includes(t.priority)||!['meta','prazo'].includes(t.dueType))fail('INVALID_FIELD','Estado, prioridade ou natureza da data inválidos.');
      if(typeof t.archived!=='boolean'||typeof t.planningFlexible!=='boolean')fail('INVALID_FIELD','Preferência de tarefa inválida.');
      for(const key of ['project','section','parentId','studySubjectId'])if(typeof t[key]!=='string'||t[key]&&!identifier(t[key]))fail('INVALID_FIELD','Vínculo da tarefa inválido.');
      if(!Number.isInteger(t.estimate)||t.estimate<1||t.estimate>1440)fail('INVALID_FIELD','Estimativa entre 1 e 1440 minutos.');
      for(const key of ['date','plannedDate'])if(typeof t[key]!=='string'||t[key]&&!P.validDate(t[key]))fail('INVALID_DATE','Informe uma data civil válida.');
      for(const [time,date] of [['dueTime','date'],['plannedTime','plannedDate']])if(typeof t[time]!=='string'||t[time]&&(P.timeMinutes(t[time])===null||!t[date]))fail('INVALID_DATE','O horário precisa de uma data válida.');
      if(t.planningFlexible&&!t.plannedDate)fail('INVALID_DATE','Defina um dia planejado antes de permitir replanejamento.');
      t.done=t.status==='concluida';t.scheduleLocked=!!t.plannedTime&&!t.planningFlexible;
      if(t.done&&!done(prior||{}))t.completedDate=options.today;
      if(!t.done)delete t.completedDate;
      if(own(input,'archived')&&!input.archived)delete t.archived_at;
      if(prior){
        if(own(input,'origin')&&stable(input.origin)!==stable(prior.origin)||own(input,'source')&&stable(input.source)!==stable(prior.source))fail('SOURCE_PROTECTED','A origem da tarefa é preservada. Registre contexto adicional na descrição.');
      }else{
        t.origin=text(input.origin??'Criada por você','Origem',300);
        if(own(input,'source')){if(typeof input.source!=='string'&&(input.source===null||typeof input.source!=='object'||Array.isArray(input.source)))fail('INVALID_FIELD','Fonte inválida.');if(stable(input.source).length>6000)fail('INVALID_FIELD','Fonte muito extensa.');t.source=copy(input.source);}
      }
      return t;
    }
    function checkProject(model,t,prior,projects){
      if(t.project){
        const p=projects.find(p=>p.id===t.project);
        if(!p||!sameBoundary(t,p))fail('INVALID_PROJECT','Selecione um projeto existente do mesmo contexto.');
        if((!prior||prior.project!==t.project)&&(p.archived||p.lifecycle==='arquivado'))fail('INVALID_PROJECT','Este projeto foi arquivado. Escolha outro projeto.');
      }
      if(t.section&&!(model.projectSections||[]).some(s=>s.id===t.section&&s.project===t.project))fail('INVALID_PROJECT','A seção precisa pertencer ao projeto escolhido.');
    }
    function checkGraph(model,touched,projects,{priorTasks=[]}={}){
      const byId=new Map(model.tasks.map(t=>[t.id,t]));
      const changed=new Set(touched.map(t=>t.id));
      // Validate touched records and their direct incoming relationships, without rewriting legacy data.
      const related=model.tasks.filter(t=>changed.has(t.id)||changed.has(t.parentId)||(t.dependsOn||[]).some(id=>changed.has(id))||(t.checklist||[]).some(i=>changed.has(i.subtaskId)));
      for(const t of related){
        if(t.parentId){const p=byId.get(t.parentId);if(!p||p.id===t.id||p.parentId||!sameBoundary(t,p))fail('INVALID_PARENT','Subtarefas têm um único nível e pertencem ao mesmo contexto do pai.');if(t.project!==p.project)fail('INVALID_PARENT','A tarefa principal e suas subtarefas precisam manter o mesmo projeto.');}
        for(const id of t.dependsOn||[]){const d=byId.get(id);if(!d||d.id===t.id||!sameBoundary(t,d))fail('INVALID_DEPENDENCY','Escolha dependências existentes, distintas e do mesmo contexto.');}
        for(const item of t.checklist||[]){if(!item.subtaskId)continue;const child=byId.get(item.subtaskId);if(!child||child.parentId!==t.id)fail('LINK_PROTECTED','O vínculo entre checklist e subtarefa precisa ser preservado.');}
      }
      const visiting=new Set(),visited=new Set();
      function walk(id){if(visiting.has(id))fail('DEPENDENCY_CYCLE','Esta dependência criaria um ciclo entre tarefas.');if(visited.has(id))return;visiting.add(id);for(const dep of byId.get(id)?.dependsOn||[])walk(dep);visiting.delete(id);visited.add(id);}
      for(const t of touched)walk(t.id);
      for(const t of touched){
        const prior=priorTasks.find(p=>p.id===t.id);
        checkProject(model,t,prior,projects);
        if(t.parentId&&t.parentId!==prior?.parentId&&!isOpen(byId.get(t.parentId)))fail('INVALID_PARENT','Vincule a subtarefa a uma tarefa principal aberta.');
        const started=t.status==='em_andamento'&&prior?.status!==t.status;
        const completed=t.status==='concluida'&&(!done(prior||{})||stable(t.dependsOn||[])!==stable(prior?.dependsOn||[])||t.project!==prior?.project);
        if((started||completed)&&blockers(model,t,projects).some(b=>b.kind!=='waiting'))fail('BLOCKED_TASK','Resolva as dependências antes de começar ou concluir esta tarefa.');
        if(completed){
          if(model.tasks.some(c=>c.parentId===t.id&&isOpen(c)))fail('OPEN_CHILDREN','Revise as subtarefas abertas antes de concluir a tarefa principal.');
          if((t.checklist||[]).some(i=>!i.subtaskId&&!i.done))fail('OPEN_CHECKLIST','Conclua ou revise os itens pendentes do checklist primeiro.');
        }
        if(isOpen(t)&&(!prior||!isOpen(prior))&&t.parentId&&done(byId.get(t.parentId)))fail('CLOSED_PARENT','Reabra a tarefa principal antes de reabrir ou criar uma subtarefa.');
        if(t.followupId&&isOpen(t)){
          const f=(model.followups||[]).find(f=>f.id===t.followupId);
          if(!f||!sameBoundary(t,f))fail('INVALID_FOLLOWUP','Acompanhamento indisponível neste contexto.');
          if(model.tasks.filter(x=>x.followupId===t.followupId&&isOpen(x)).length>1)fail('FOLLOWUP_OPEN','Este acompanhamento já tem uma verificação aberta. Abra a tarefa existente.');
        }
      }
    }
    function checkSchedule(before,after,changed,{undo=false}={}){
      for(const t of changed){
        const prior=before.tasks.find(x=>x.id===t.id),keys=['plannedDate','plannedTime','estimate','date','dueType','dueTime'];
        const changedPlan=!prior||keys.some(k=>(prior[k]??'')!==(t[k]??''))||isOpen(t)&&!isOpen(prior);
        if(!changedPlan||!isOpen(t)||!t.plannedDate)continue;
        const problem=P.planningConstraint(t,t.plannedDate,t.plannedTime||'',t.estimate);
        if(problem)fail('INVALID_PLAN',problem);
        const final=P.busySlots(after,t.plannedDate,t.area),slot=final.find(s=>s.kind==='task'&&s.id===t.id);
        if(!slot)continue;
        const old=P.busySlots(before,t.plannedDate,t.area),previous=old.find(s=>s.kind==='task'&&s.id===t.id);
        for(const peer of final){
          if(peer.kind==='task'&&peer.id===t.id)continue;
          // A linked study reservation is the same planned occurrence, not a second obligation.
          if(peer.kind==='study'&&(after.studyPlans||[]).some(s=>s.id===peer.id&&s.task===t.id)&&peer.start===slot.start&&peer.end===slot.end)continue;
          const start=Math.max(slot.start,peer.start),end=Math.min(slot.end,peer.end);if(start>=end)continue;
          const oldPeer=old.find(s=>s.kind===peer.kind&&s.id===peer.id);
          if(previous&&oldPeer&&Math.max(previous.start,oldPeer.start)<=start&&Math.min(previous.end,oldPeer.end)>=end)continue;
          fail('SCHEDULE_CONFLICT',(undo?'Não é possível desfazer: o horário restaurado':'O horário planejado')+' conflita com '+peer.title+'. Revise a agenda.');
        }
      }
    }
    function requestFor(kind,payload,options){return stable({kind,payload,scope:options.scope,today:options.today,version:options.version,versions:options.versions});}
    function replay(model,id,request){const b=(model.taskBatches||[]).find(b=>b.id===id);if(!b)return null;if(b.request!==request||b.undone)fail('IDEMPOTENCY_CONFLICT','Esta operação já foi usada. Revise a ação antes de tentar novamente.');return b;}
    function commit(model,next,ids,request,options,reason){
      const touched=ids.map(id=>next.tasks.find(t=>t.id===id));
      checkGraph(next,touched,options.projects,{priorTasks:model.tasks});checkSchedule(model,next,touched);
      const journal=touched.map(t=>({kind:'task',id:t.id,before:model.tasks.find(x=>x.id===t.id)?copy(model.tasks.find(x=>x.id===t.id)):null,after:version(t)}));
      const references=Object.fromEntries(ids.map(id=>[id,referenceVersion(model,id)]));
      const batch={id:options.id,scope:boundary(options.scope),viewScope:options.scope,date:options.today,taskIds:[...ids],journal,references,request,reason:options.reason||reason,undone:false};
      model.tasks.splice(0,model.tasks.length,...next.tasks);if(!model.taskBatches)model.taskBatches=[];model.taskBatches.push(batch);registries.set(model,options.projects);return batch;
    }
    function saveTask(model,input,options={}){
      preflight(model,options);if(!input||typeof input!=='object'||Array.isArray(input))fail('INVALID_FIELD','Dados de tarefa inválidos.');const request=requestFor('save',input,options),repeated=replay(model,options.id,request);if(repeated)return repeated;
      const id=input.id||options.id+'-task',prior=model.tasks.find(t=>t.id===id);
      if(prior)existing(model,id,options.scope,options.version);else if(options.version!==undefined)fail('NOT_FOUND','A tarefa editada não existe mais. Reabra o editor.');
      const t=shape({...input,id},prior,options),tasks=model.tasks.map(x=>x.id===id?t:x);if(!prior)tasks.push(t);
      return commit(model,{...model,tasks},[id],request,options,prior?'Tarefa editada':'Tarefa criada');
    }
    function changeTasks(model,ids,patch,options={}){
      preflight(model,options);
      if(!Array.isArray(ids)||!ids.length||ids.length>100||new Set(ids).size!==ids.length||ids.some(id=>!identifier(id)))fail('INVALID_SELECTION','Selecione tarefas distintas para alterar.');
      if(!patch||typeof patch!=='object'||Array.isArray(patch)||own(patch,'id'))fail('INVALID_FIELD','Alteração em lote inválida.');
      const request=requestFor('change',{ids,patch},options),repeated=replay(model,options.id,request);if(repeated)return repeated;
      const updates=new Map(ids.map(id=>{const prior=existing(model,id,options.scope,options.versions?.[id]);return [id,shape({...patch,id},prior,options)];}));
      return commit(model,{...model,tasks:model.tasks.map(t=>updates.get(t.id)||t)},ids,request,options,ids.length===1?'Tarefa atualizada':ids.length+' tarefas atualizadas');
    }
    function createSubtask(model,parentId,input,options={}){
      preflight(model,options);if(!input||typeof input!=='object'||Array.isArray(input))fail('INVALID_FIELD','Dados de subtarefa inválidos.');const request=requestFor('subtask',{parentId,input},options),repeated=replay(model,options.id,request);if(repeated)return repeated;
      const parent=existing(model,parentId,options.scope,options.version);
      if(parent.parentId||!isOpen(parent))fail('INVALID_PARENT','Crie subtarefas em uma tarefa principal aberta.');
      const id=input.id||options.id+'-task';if(model.tasks.some(t=>t.id===id))fail('DUPLICATE_ID','Este identificador de tarefa já está em uso.');
      const child=shape({area:parent.area,project:parent.project,section:parent.section||'',...input,id,parentId},null,options);
      return commit(model,{...model,tasks:[...model.tasks,child]},[id],request,options,'Subtarefa criada');
    }
    function convertChecklist(model,parentId,itemId,options={}){
      preflight(model,options);const request=requestFor('convert',{parentId,itemId},options),repeated=replay(model,options.id,request);if(repeated)return repeated;
      const parent=existing(model,parentId,options.scope,options.version),item=(parent.checklist||[]).find(i=>i.id===itemId);
      if(!item||item.subtaskId||parent.parentId||!isOpen(parent))fail('INVALID_CONVERSION','Escolha um item ainda não convertido de uma tarefa principal aberta.');
      const id=options.id+'-task';if(model.tasks.some(t=>t.id===id))fail('DUPLICATE_ID','Este identificador de tarefa já está em uso.');
      const child=shape({id,title:item.text,area:parent.area,project:parent.project,section:parent.section||'',parentId,status:item.done?'concluida':'a_fazer',origin:'Checklist convertido',source:{type:'checklist',taskId:parentId,itemId}},null,options);
      const updated=shape({id:parentId,checklist:parent.checklist.map(i=>i.id===itemId?{...i,subtaskId:id}:i)},parent,options,{conversion:true});
      return commit(model,{...model,tasks:[...model.tasks.map(t=>t.id===parentId?updated:t),child]},[parentId,id],request,options,'Item convertido em subtarefa');
    }
    function referenceVersion(model,id){
      const result=[];
      for(const f of model.followups||[])if(f.activeTaskId===id||(f.history||[]).some(h=>h.task===id||h.taskId===id)||model.tasks.some(t=>t.id===id&&t.followupId===f.id))result.push({collection:'followups',record:f});
      for(const key of ['studyPrograms','studyLogs','studyPlans','studySessions','sessions','reviews','studyReviews','routineOccurrences','dayBlocks','milestones']){
        for(const item of model[key]||[])if(item.activeTaskId===id||item.task===id||item.taskId===id||item.sourceTaskId===id||Array.isArray(item.taskIds)&&item.taskIds.includes(id))result.push({collection:key,record:item});
      }
      return stable(result.sort((a,b)=>(a.collection+':'+a.record.id).localeCompare(b.collection+':'+b.record.id)));
    }
    function linkedState(t){return stable({status:t.status||(t.done?'concluida':t.project?'a_fazer':'inbox'),archived:archived(t),plannedDate:t.plannedDate||'',plannedTime:t.plannedTime||'',estimate:t.estimate??30,project:t.project||'',area:t.area});}
    function undo(model,id,{scope,projects}={}){
      if(model?.demoState==='offline')fail('OFFLINE','Sem conexão. Volte ao estado Normal para desfazer.');
      const batch=(model.taskBatches||[]).find(b=>b.id===id);
      if(!batch||!areas.includes(scope)||batch.scope!==boundary(scope))fail('NOT_FOUND','A operação não está disponível neste contexto.');
      if(batch.undone)return batch;
      for(const j of batch.journal){
        const current=model.tasks.find(t=>t.id===j.id);if(!current||!visible(current,scope))fail('NOT_FOUND','Uma tarefa não está disponível neste contexto.');if(version(current)!==j.after)fail('STALE_VERSION','Uma tarefa foi alterada depois. Revise-a individualmente para preservar essa edição.');
        if(current.studyProgramId&&j.before?.studyProgramId!==current.studyProgramId)fail('REFERENCED_TASK','Esta prática pertence a um programa de estudo. Pause o programa ou cancele a tarefa, preservando o vínculo e o histórico.');
        const changesLinkedState=j.before&&linkedState(j.before)!==linkedState(current);
        if(changesLinkedState&&batch.references&&referenceVersion(model,j.id)!==batch.references[j.id])fail('REFERENCED_TASK','Um registro vinculado mudou depois. Revise a tarefa individualmente para preservar esse vínculo.');
      }
      const tasks=model.tasks.map(copy);
      for(const j of [...batch.journal].reverse()){const index=tasks.findIndex(t=>t.id===j.id);if(j.before)tasks[index]=copy(j.before);else tasks.splice(index,1);}
      for(const j of batch.journal.filter(j=>!j.before)){
        if(referenceVersion(model,j.id)!=='[]'||tasks.some(t=>t.parentId===j.id||(t.dependsOn||[]).includes(j.id)||(t.checklist||[]).some(i=>i.subtaskId===j.id)))fail('REFERENCED_TASK','A tarefa recebeu um vínculo posterior. Revise o vínculo antes de desfazer sua criação.');
      }
      const next={...model,tasks},restored=batch.journal.filter(j=>j.before).map(j=>tasks.find(t=>t.id===j.id));
      checkGraph(next,restored,projects||registries.get(model)||model.projects||[],{priorTasks:model.tasks});checkSchedule(model,next,restored,{undo:true});
      model.tasks.splice(0,model.tasks.length,...tasks);batch.undone=true;return batch;
    }
    function review(model,{scope,today,projects=[]}={}){
      if(!areas.includes(scope)||!P.validDate(today))fail('INVALID_CONTEXT','Contexto ou dia de referência inválido.');
      const all=(model.tasks||[]).filter(t=>visible(t,scope)),active=all.filter(t=>!archived(t)),open=active.filter(isOpen);
      return {inbox:open.filter(t=>t.status==='inbox'),overdue:open.filter(t=>P.classifyTaskDates(t,today).overdue),replan:open.filter(t=>P.classifyTaskDates(t,today).needsReplan),waiting:open.filter(t=>t.status==='aguardando'),blocked:open.filter(t=>blockers(model,t,projects).some(b=>b.kind!=='waiting')),unscheduled:open.filter(t=>!t.plannedDate),open,completed:active.filter(done),cancelled:active.filter(t=>t.status==='cancelada'),archived:all.filter(archived)};
    }
    return {statuses,priorities,ensure,version,visible,isOpen,blockers,saveTask,changeTasks,createSubtask,convertChecklist,undo,review};
  }
  const api={createDomain};
  root.GNTasksDomain=api;
})(typeof window!=='undefined'?window:globalThis);
