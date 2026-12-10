'use strict';
(function(root){
  const scopeOf=x=>x==='profissional'?'profissional':'pessoal';
  const normalize=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  const validDate=x=>/^\d{4}-\d{2}-\d{2}$/.test(x||'')&&!Number.isNaN(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
  const addDays=(date,n)=>{if(!validDate(date)||!Number.isInteger(n))throw Error('Data inválida.');const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
  const timeMinutes=x=>/^([01]\d|2[0-3]):[0-5]\d$/.test(x||'')?Number(x.slice(0,2))*60+Number(x.slice(3)):null;
  const timeText=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  const openTask=t=>!t.done&&!t.archived&&!t.archived_at&&!['concluida','cancelada'].includes(t.status);
  const sameScope=(record,scope)=>!!record&&validArea(record.area)&&scopeOf(record.area)===scopeOf(scope)&&(!record.ambito||scopeOf(record.ambito)===scopeOf(scope));
  const taskVersion=t=>JSON.stringify(t);
  const validArea=area=>['pessoal','estudos','profissional'].includes(area);
  const cancelled=t=>!!t&&(!!t.archived||!!t.archived_at||['cancelada','cancelled','archived','arquivada'].includes(t.status));
  const completed=t=>!!t&&(t.done||t.status==='concluida');
  function classifyTaskDates(task,day,{time=''}={}){
    const active=!!task&&openTask(task),date=validDate(task?.date)?task.date:'',plannedDate=validDate(task?.plannedDate)?task.plannedDate:'';
    const deadlineDate=task?.dueType==='prazo'?date:'',metaDate=deadlineDate?'':date,clock=timeMinutes(time),limit=timeMinutes(task?.dueTime);
    const comparable=validDate(day),overdue=active&&comparable&&!!deadlineDate&&(deadlineDate<day||(deadlineDate===day&&clock!==null&&limit!==null&&clock>limit));
    return {deadlineDate,metaDate,plannedDate,overdue,needsReplan:active&&comparable&&!!plannedDate&&plannedDate<day,dueToday:active&&comparable&&deadlineDate===day,plannedToday:active&&comparable&&plannedDate===day,metaPast:active&&comparable&&!!metaDate&&metaDate<day};
  }
  function availabilityError({availableFrom='',availableTo=''}={}){
    if(typeof availableFrom!=='string'||typeof availableTo!=='string')return 'Informe horários válidos para a disponibilidade.';
    if(!availableFrom&&!availableTo)return '';
    const start=timeMinutes(availableFrom),end=timeMinutes(availableTo);
    return start===null||end===null||end<=start?'Defina uma janela de disponibilidade válida, com início antes do fim.':'';
  }
  function planningConstraint(task,day,time,minutes,availability={}){
    if(!validDate(day)||typeof time!=='string'||!Number.isInteger(minutes)||minutes<1||minutes>1440)return 'Dia, horário ou duração inválidos.';
    const windowError=availabilityError(availability);if(windowError)return windowError;
    const start=timeMinutes(time),end=start===null?null:start+minutes;
    if(time&&(start===null||end>1440))return 'Horário ou duração inválidos.';
    if(time&&availability.availableFrom&&(start<timeMinutes(availability.availableFrom)||end>timeMinutes(availability.availableTo)))return 'O bloco precisa caber inteiro na disponibilidade informada.';
    if(task?.dueType==='prazo'&&task.date){
      if(!validDate(task.date)||task.dueTime&&timeMinutes(task.dueTime)===null)return 'Revise a data e o horário do prazo confirmado.';
      if(day>task.date)return 'O dia planejado ultrapassa o prazo confirmado. Revise o prazo na origem.';
      if(day===task.date&&time&&task.dueTime&&end>timeMinutes(task.dueTime))return 'O bloco precisa terminar até o horário-limite do prazo confirmado.';
    }
    return '';
  }
  function validateFollowup(input,projects){
    if(typeof input.title!=='string'||!input.title.trim())throw Error('Dê um nome ao acompanhamento.');
    if(!Number.isInteger(input.intervalDays)||input.intervalDays<1||input.intervalDays>30)throw Error('Escolha um intervalo de 1 a 30 dias.');
    if(!validDate(input.nextCheckDate)||input.expectedDate&&!validDate(input.expectedDate))throw Error('Informe uma data válida.');
    if(!['pessoal','estudos','profissional'].includes(input.area))throw Error('Área inválida.');
    if(input.status&&!['active','paused','resolved'].includes(input.status))throw Error('Estado do acompanhamento inválido.');
    if(input.project&&!projects.some(p=>p.id===input.project&&sameScope(p,input.area)))throw Error('O projeto precisa pertencer ao mesmo contexto.');
    return {...input,title:input.title.trim(),source:String(input.source||'').trim(),status:input.status||'active'};
  }
  function finishCheck(model,id,day,result='checked'){
    const f=model.followups.find(f=>f.id===id);if(!f||!validDate(day))throw Error('Acompanhamento indisponível.');
    if(!['checked','resolved'].includes(result))throw Error('Resultado de verificação inválido.');
    if(!Number.isInteger(f.intervalDays)||f.intervalDays<1||f.intervalDays>30)throw Error('Intervalo de acompanhamento inválido.');
    const open=model.tasks.filter(t=>t.followupId===id&&sameScope(t,f.area)&&openTask(t));
    if(open.length>1)throw Error('Há mais de uma verificação aberta; resolva os registros antes de continuar.');
    const active=open[0],prior=(f.history||[]).find(h=>h.task===active?.id);
    if(!active&&((f.status==='resolved'&&result==='resolved')||(f.history||[]).some(h=>h.date===day&&h.result===result)))return f;
    if(result==='checked'&&(!active||f.status!=='active'))throw Error('Abra a próxima verificação antes de registrar o resultado.');
    const checkDate=prior?.date||day,nextDate=addDays(checkDate,f.intervalDays);
    if(active){active.done=true;active.status='concluida';active.completedDate=day;}
    f.history=f.history||[];
    if(active&&!prior)f.history.push({task:active.id,date:day,result});
    if(!active&&result==='resolved')f.history.push({task:null,date:day,result});
    f.activeTaskId=null;f.lastCheckedDate=checkDate;
    if(result==='resolved')f.status='resolved';else f.nextCheckDate=nextDate;
    return f;
  }
  function runFollowups(model,day,{scope='pessoal',maxNew=3,capacityMinutes=90}={}){
    if(!validDate(day)||!validArea(scope))throw Error('Dia ou contexto de revisão inválido.');
    if(!Number.isInteger(maxNew)||maxNew<0||!Number.isFinite(capacityMinutes)||capacityMinutes<0)throw Error('Capacidade inválida.');
    const created=[],deferred=[];
    const archivedProject=record=>(model.projects||[]).some(p=>p.id===record.project&&sameScope(p,record.area)&&(p.archived||p.archived_at||p.deleted));
    let used=model.tasks.filter(t=>sameScope(t,scope)&&t.plannedDate===day&&!cancelled(t)&&!archivedProject(t)).reduce((total,t)=>total+(Number.isFinite(t.estimate)&&t.estimate>0?t.estimate:0),0);
    let generatedToday=model.tasks.filter(t=>sameScope(t,scope)&&t.followupOccurrence&&(t.followupCreatedDate||t.plannedDate)===day).length;
    const candidates=model.followups.filter(f=>sameScope(f,scope)).sort((a,b)=>String(a.nextCheckDate||'').localeCompare(String(b.nextCheckDate||'')));
    for(const f of candidates){
      if(archivedProject(f)){if(f.status!=='resolved')f.status='paused';continue;}
      if(!validDate(f.nextCheckDate)||!Number.isInteger(f.intervalDays)||f.intervalDays<1||f.intervalDays>30){deferred.push({id:f.id,reason:'Revise a data e o intervalo do acompanhamento.'});continue;}
      if(f.archived||f.archived_at){if(f.status!=='resolved')f.status='paused';continue;}
      if(f.status==='resolved'){f.activeTaskId=null;continue;}
      const related=model.tasks.filter(t=>t.followupId===f.id&&sameScope(t,f.area)),open=related.filter(openTask);
      const previous=related.find(t=>t.id===f.activeTaskId)||related.at(-1);
      if(cancelled(previous)){
        if(f.pausedByTaskId!==previous.id){if(f.status!=='resolved')f.status='paused';f.pausedByTaskId=previous.id;f.activeTaskId=null;deferred.push({id:f.id,reason:'Verificação cancelada ou arquivada; acompanhamento pausado.'});continue;}
        if(f.status!=='active')continue;
      }
      if(open.length>1){f.status='paused';deferred.push({id:f.id,reason:'Mais de uma verificação foi reaberta; nenhuma nova tarefa foi criada.'});continue;}
      if(open.length){f.activeTaskId=open[0].id;continue;}
      if(f.status!=='active')continue;
      if(completed(previous)&&!cancelled(previous)){
        const prior=(f.history||[]).find(h=>h.task===previous.id),checked=prior?.date||previous.completedDate||day;
        if(!validDate(checked)||checked>day){deferred.push({id:f.id,reason:'Revise a data informada para a verificação concluída.'});continue;}
        if(!prior){f.history=f.history||[];f.history.push({task:previous.id,date:checked,result:'checked'});f.lastCheckedDate=checked;f.nextCheckDate=addDays(checked,f.intervalDays);}
        f.activeTaskId=null;
      }
      if(f.status!=='active'||f.nextCheckDate>day)continue;
      if(generatedToday>=maxNew||used+10>capacityMinutes){deferred.push({id:f.id,reason:'Aguardando espaço na capacidade diária definida.'});continue;}
      const occurrenceKey=f.id+':'+f.nextCheckDate;
      if(model.tasks.some(t=>t.followupOccurrence===occurrenceKey)){deferred.push({id:f.id,reason:'Esta ocorrência já foi criada; reveja seu estado.'});continue;}
      if(model.tasks.some(t=>t.id==='check-'+occurrenceKey)){deferred.push({id:f.id,reason:'Identidade da verificação já utilizada; reveja os registros.'});continue;}
      const t={id:'check-'+occurrenceKey,title:'Verificar: '+f.title,description:f.source||'Consultar a origem e registrar se houve novidade.',project:f.project||'',area:f.area,date:'',dueType:'meta',dueTime:'',plannedDate:day,plannedTime:'',priority:'normal',estimate:10,status:'a_fazer',done:false,origin:'Acompanhamento automático',checklist:[],section:'',followupId:f.id,followupOccurrence:occurrenceKey,followupCreatedDate:day,planningFlexible:true};
      model.tasks.push(t);f.activeTaskId=t.id;created.push(t);used+=10;generatedToday++;
    }
    return{created,deferred};
  }
  function slotsConflict(time,minutes,busy,ignoreId=''){
    const start=timeMinutes(time);if(start===null||!Number.isInteger(minutes)||minutes<1||start+minutes>1440)return 'Horário ou duração inválidos.';
    const found=busy.find(b=>b.id!==ignoreId&&start<b.end&&start+minutes>b.start);return found?'Conflito com '+found.title+'.':'';
  }
  function findSlot(minutes,busy,start,end){let m=timeMinutes(start),limit=timeMinutes(end);if(!Number.isInteger(minutes)||minutes<1||m===null||limit===null||limit<=m)return '';while(m+minutes<=limit){if(!slotsConflict(timeText(m),minutes,busy))return timeText(m);m+=5;}return '';}
  function routineReservations(model,day,scope,{excludeOccurrences=[],excludeHabits=[]}={}){
    if(!validDate(day)||!validArea(scope)||scopeOf(scope)!=='pessoal')return [];
    const personal=record=>!!record&&(!record.area||validArea(record.area)&&scopeOf(record.area)==='pessoal')&&(!record.ambito||record.ambito==='pessoal');
    const habits=(model.habits||[]).filter(personal),all=(model.routineOccurrences||[]).filter(o=>personal(o)&&(!o.habit||!(model.habits||[]).some(h=>h.id===o.habit&&!personal(h)))),result=[];
    for(const o of all){
      if(o.date!==day||o.cancelled||cancelled(o)||o.status==='skipped'||excludeOccurrences.includes(o.id))continue;
      const h=habits.find(h=>h.id===o.habit);result.push({...o,minutes:o.minutes??h?.minutes??10,title:h?.title||'Rotina',projected:false});
    }
    const weekday=new Date(day+'T12:00:00Z').getUTCDay();
    for(const h of habits){
      if(!h.id||h.active===false||h.cancelled||cancelled(h)||excludeHabits.includes(h.id)||!(h.days||[]).includes(weekday))continue;
      // A prior identity suppresses projection even after postponement, skipping or withdrawal.
      if(all.some(o=>o.habit===h.id&&(o.originalDate||o.date)===day))continue;
      result.push({id:'projection-'+h.id+'-'+day,habit:h.id,originalDate:day,date:day,time:h.time||'',minutes:h.minutes??10,title:h.title||'Rotina',area:'pessoal',status:'pending',projected:true});
    }
    return result;
  }
  function busySlots(model,day,scope,exclude=[],{excludePlans=[],excludeOccurrences=[],excludeHabits=[]}={}){
    const slots=[],push=(kind,id,title,time,minutes)=>{const start=timeMinutes(time);if(start!==null&&Number(minutes)>0)slots.push({kind,id,title,start,end:start+Number(minutes)});};
    (model.tasks||[]).filter(t=>sameScope(t,scope)&&openTask(t)&&t.plannedDate===day&&!exclude.includes(t.id)).forEach(t=>push('task',t.id,t.title,t.plannedTime,t.estimate));
    (model.dayBlocks||[]).filter(b=>sameScope(b,scope)&&b.date===day&&!b.cancelled&&!cancelled(b)).forEach(b=>push('block',b.id,b.title,b.time,b.minutes));
    if(scopeOf(scope)==='pessoal'){
      (model.studyPlans||[]).filter(p=>p.date===day&&!p.cancelled&&!cancelled(p)&&!excludePlans.includes(p.id)).forEach(p=>push('study',p.id,p.topic,p.time,p.minutes));
      routineReservations(model,day,scope,{excludeOccurrences,excludeHabits}).forEach(o=>push('routine',o.id,o.title,o.time,o.minutes));
    }
    return slots;
  }
  function parseDayText(text,model,{day,scope='pessoal',project='',availableFrom='',availableTo='',includeBacklog=false}={}){
    if(!validDate(day)||!validArea(scope))throw Error('Dia ou contexto inválido.');
    const availability={availableFrom,availableTo},windowError=availabilityError(availability);if(windowError)throw Error(windowError);
    const operations=[],pending=[],seen=new Set(),busy=busySlots(model,day,scope),tasks=model.tasks.filter(t=>sameScope(t,scope)&&openTask(t));
    const chunks=String(text).split(/\n|;|,(?!\d)|\.(?:\s+|$)|\s+e\s+(?=(?:depois\s+)?(?:eu\s+)?(?:tenho|preciso|vou|quero)\b)/i).map(s=>s.trim()).filter(Boolean);
    for(const source of chunks){
      let s=source.replace(/^(?:hoje\s*:?\s*|além das tarefas(?: que tenho)? (?:para|pra) concluir\s*)/i,'').trim();if(!s)continue;
      if(/\b(?:amanha|ontem|semana|mes que vem|segunda|terca|quarta|quinta|sexta|sabado|domingo|manha|tarde|noite|madrugada|talvez|se der|nao|possivelmente|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/.test(normalize(s))||/\b\d{1,4}[/-]\d{1,2}(?:[/-]\d{1,4})?\b|\bdia\s+\d/i.test(s)){pending.push({source,reason:'Data, condição ou negação precisa de revisão. O planejamento automático considera somente o dia selecionado.'});continue;}
      const range=s.match(/\b(?:das?|de)\s+(\d{1,2})(?:(?::|h)(\d{2}))?\s*h?\s*(?:[àa]s?|at[eé])\s+(\d{1,2})(?:(?::|h)(\d{2}))?\s*h?(?![\d:h])/i);
      const when=s.match(/(?:^|\s)(?:[àa]s|para\s+[àa]s)\s+(\d{1,2})(?:(?::|h)(\d{2}))?\s*h?(?![\d:h])/i);
      const duration=s.match(/(?:por|durante)\s+(\d+(?:[.,]\d+)?)\s*(minutos?|min|horas?|h)\b/i);
      let time=range?String(Number(range[1])).padStart(2,'0')+':'+(range[2]||'00'):when?String(Number(when[1])).padStart(2,'0')+':'+(when[2]||'00'):'';
      let minutes=duration?Number(duration[1].replace(',','.'))*(/^h/i.test(duration[2])?60:1):30;
      if(range)minutes=Number(range[3])*60+Number(range[4]||0)-(Number(range[1])*60+Number(range[2]||0));
      const rangeEnd=range?timeMinutes(String(Number(range[3])).padStart(2,'0')+':'+(range[4]||'00')):null;
      if(!Number.isInteger(minutes)||minutes<1||minutes>480||time&&timeMinutes(time)===null||range&&rangeEnd===null||time&&timeMinutes(time)+minutes>1440){pending.push({source,reason:'Horário ou duração fora do intervalo válido.'});continue;}
      const isBlock=/\b(?:indisponivel|ocupado|ocupada|compromisso|consulta|reuniao)\b/.test(normalize(s))&&!!time;
      let title=s.replace(/^(?:depois\s+)?(?:eu\s+)?(?:tenho que|tenho|preciso(?: de)?|vou|quero)\s+/i,'').replace(/^(?:mover|remarcar|reagendar|adiar|planejar)\s+/i,'');
      if(range)title=title.replace(range[0],' ');else if(when)title=title.replace(when[0],' ');if(duration)title=title.replace(duration[0],' ');title=title.replace(/^\s*(?:hoje|depois)\s*/i,'').replace(/\s+/g,' ').trim();
      if(/\b\d{1,2}(?::\d{2}|h(?:\d{2})?)|\b(?:por|durante|das?|de|para)\s+\d/i.test(title)){pending.push({source,reason:'O horário ou a duração não ficou claro. Use “às 14h30 por 30 minutos”.'});continue;}
      const key=normalize(title);if(!key)continue;if(seen.has(key)){pending.push({source,reason:'Ação repetida no texto; mantida uma única proposta.'});continue;}seen.add(key);
      const matches=tasks.filter(t=>normalize(t.title)===key);if(matches.length>1){pending.push({source,reason:'Há mais de uma tarefa com esse título. Escolha a tarefa manualmente.'});continue;}const existing=matches[0];
      if(existing&&!duration&&!range)minutes=Number.isInteger(existing.estimate)&&existing.estimate>0?existing.estimate:30;
      if(isBlock&&(model.dayBlocks||[]).some(b=>sameScope(b,scope)&&b.date===day&&b.time===time&&b.minutes===minutes&&normalize(b.title)===key)){pending.push({source,reason:'Esse compromisso já está registrado; não será duplicado.'});continue;}
      const actionable=/^(?:ir|comprar|estudar|revisar|ligar|enviar|organizar|resolver|fazer|conferir|buscar|levar|pagar|acompanhar|agendar|caminhar|terminar|visitar|preparar|ler|praticar)\b/i.test(title);
      if(!existing&&!isBlock&&!actionable){pending.push({source,reason:'Não ficou clara a ação. Reescreva com um verbo ou cadastre manualmente.'});continue;}
      if(existing&&time&&existing.plannedDate===day&&existing.plannedTime===time&&existing.estimate===minutes){pending.push({source,reason:'Essa tarefa já está nesse horário; nenhuma alteração é necessária.'});continue;}
      if(existing?.scheduleLocked&&time){pending.push({source,reason:'Esse horário está fixado. Edite a tarefa para liberá-lo.'});continue;}
      if(existing&&!time){pending.push({source,reason:'Essa tarefa já existe; nenhum registro foi duplicado.'});continue;}
      const kind=existing?'reschedule':isBlock?'block':'create',op={id:'op'+operations.length,kind,title,source,day,time,minutes,project:existing?existing.project:project,area:existing?.area||scope,taskId:existing?.id||'',version:existing?taskVersion(existing):'',selected:true,reason:existing?'Horário solicitado para a tarefa existente.':isBlock?'Compromisso informado no contexto do dia.':'Ação identificada no texto do dia.'};
      let availableBusy=busy.filter(b=>b.id!==existing?.id);
      if(time){const conflict=slotsConflict(time,minutes,availableBusy);if(conflict){op.selected=false;op.conflict=conflict;}}
      else if(availableFrom&&availableTo){op.time=findSlot(minutes,availableBusy,availableFrom,availableTo);op.reason+=op.time?' Horário sugerido na janela informada.':' Sem espaço na janela; tarefa sem horário.';}
      const constraint=planningConstraint(existing,day,op.time,minutes,availability);if(constraint){op.selected=false;op.conflict=constraint;}
      if(op.time&&op.selected){if(existing){const oldIndex=busy.findIndex(b=>b.id===existing.id);if(oldIndex>=0)busy.splice(oldIndex,1);}busy.push({id:op.id,title:op.title,start:timeMinutes(op.time),end:timeMinutes(op.time)+op.minutes});}
      operations.push(op);
    }
    if(includeBacklog&&availableFrom&&availableTo){
      for(const t of tasks.filter(t=>t.planningFlexible&&!t.scheduleLocked&&!t.plannedTime&&(!t.plannedDate||t.plannedDate===day)&&t.status!=='em_andamento'&&!operations.some(o=>o.taskId===t.id)).sort((a,b)=>Number(b.priority==='alta')-Number(a.priority==='alta'))){
        if(!Number.isInteger(t.estimate||30)||(t.estimate||30)<1||(t.estimate||30)>480)continue;
        const time=findSlot(t.estimate||30,busy,availableFrom,availableTo);if(!time)continue;
        const constraint=planningConstraint(t,day,time,t.estimate||30,availability);if(constraint){pending.push({source:t.title,reason:constraint});continue;}
        operations.push({id:'op'+operations.length,kind:'reschedule',title:t.title,source:'Fila flexível existente',day,time,minutes:t.estimate||30,project:t.project,area:t.area,taskId:t.id,version:taskVersion(t),selected:true,reason:'Tarefa flexível encaixada na disponibilidade informada.'});busy.push({id:t.id,title:t.title,start:timeMinutes(time),end:timeMinutes(time)+(t.estimate||30)});
      }
    }
    return{operations,pending,availableFrom,availableTo};
  }
  function applyPlan(model,draft,{scope='pessoal',projects=[],mode='preview'}={}){
    if(!draft||typeof draft.id!=='string'||!draft.id.trim()||!validDate(draft.day)||!Array.isArray(draft.operations)||!validArea(scope))throw Error('Prévia de planejamento inválida.');
    if(!['preview','create','plan'].includes(mode))throw Error('Modo de autonomia inválido.');
    const availability={availableFrom:draft.availableFrom??'',availableTo:draft.availableTo??''},windowError=availabilityError(availability);if(windowError)throw Error(windowError);
    const selected=draft.operations.filter(o=>o.selected&&(mode!=='create'||o.kind==='create'));
    if(!selected.length)throw Error('Selecione ao menos uma ação aplicável.');
    const request=JSON.stringify({day:draft.day,scope:scopeOf(scope),mode,...availability,operations:selected});
    const prior=(model.planBatches||[]).find(b=>b.id===draft.id);
    if(prior){if(prior.request!==request)throw Error('Identificador já utilizado por outro plano.');if(prior.undone)throw Error('Esse plano foi desfeito; prepare uma nova prévia.');return prior;}
    const tasks=JSON.parse(JSON.stringify(model.tasks)),blocks=JSON.parse(JSON.stringify(model.dayBlocks||[])),journal=[],opKeys=new Set(),operationIds=new Set(),targetIds=new Set();
    for(const op of selected){
      if(!sameScope({area:op.area},scope)||op.day!==draft.day||!validDate(op.day)||typeof op.title!=='string'||!op.title.trim()||typeof op.time!=='string')throw Error('Ação inválida neste contexto.');
      if(typeof op.id!=='string'||!op.id.trim()||operationIds.has(op.id))throw Error('Identidade de ação repetida ou inválida.');operationIds.add(op.id);
      if(op.project&&!projects.some(p=>p.id===op.project&&sameScope(p,scope)))throw Error('Projeto fora do contexto.');
      if(!Number.isInteger(op.minutes)||op.minutes<1||op.minutes>480)throw Error('Duração deve ficar entre 1 e 480 minutos.');
      if(!['create','reschedule','block'].includes(op.kind))throw Error('Tipo de ação inválido.');
      const target=op.kind==='reschedule'?tasks.find(t=>t.id===op.taskId):null;
      if(op.kind==='reschedule'&&(!target||!sameScope(target,scope)||!openTask(target)||target.scheduleLocked||taskVersion(target)!==op.version||targetIds.has(target.id)))throw Error('Uma tarefa mudou, pertence a outro contexto ou foi repetida; organize novamente.');
      if(target)targetIds.add(target.id);
      if(op.kind==='create'&&(tasks.some(t=>sameScope(t,scope)&&openTask(t)&&normalize(t.title)===normalize(op.title))||opKeys.has(normalize(op.title))))throw Error('Essa tarefa já existe. Organize o texto novamente.');
      opKeys.add(normalize(op.title));
      const newId=draft.id+'-'+op.id;if(op.kind!=='reschedule'&&(tasks.some(t=>t.id===newId)||blocks.some(b=>b.id===newId)))throw Error('Identidade de registro já utilizada.');
      if(op.kind==='block'&&blocks.some(b=>sameScope(b,scope)&&b.date===op.day&&b.time===op.time&&b.minutes===op.minutes&&normalize(b.title)===normalize(op.title)))throw Error('Esse compromisso já está registrado.');
      const busy=busySlots({...model,tasks,dayBlocks:blocks},op.day,scope,target?[target.id]:[]);
      const constraint=planningConstraint(target,op.day,op.time,op.minutes,availability);if(constraint)throw Error(constraint);
      if(op.time){const error=slotsConflict(op.time,op.minutes,busy);if(error)throw Error(error);}
      if(op.kind==='reschedule'){const before=JSON.parse(JSON.stringify(target));Object.assign(target,{plannedDate:op.day,plannedTime:op.time,estimate:op.minutes});journal.push({kind:'task',id:target.id,before,after:taskVersion(target)});}
      else if(op.kind==='create'){const t={id:draft.id+'-'+op.id,title:op.title.trim(),description:'Contexto do dia: '+op.source,project:op.project||'',area:op.area,date:'',dueTime:'',dueType:'meta',plannedDate:op.day,plannedTime:op.time,estimate:op.minutes,priority:'normal',status:'a_fazer',done:false,origin:'Contexto do dia',checklist:[],section:'',planningFlexible:true,dayPlanId:draft.id};tasks.push(t);journal.push({kind:'task',id:t.id,before:null,after:taskVersion(t)});}
      else {const b={id:draft.id+'-'+op.id,title:op.title.trim(),date:op.day,time:op.time,minutes:op.minutes,area:op.area,project:op.project||'',source:op.source};if(!op.time)throw Error('Compromissos precisam de horário.');blocks.push(b);journal.push({kind:'block',id:b.id,before:null,after:JSON.stringify(b)});}
    }
    const batch={id:draft.id,date:draft.day,scope:scopeOf(scope),journal,request,undone:false};model.tasks.splice(0,model.tasks.length,...tasks);model.dayBlocks=blocks;model.planBatches=model.planBatches||[];model.planBatches.push(batch);return batch;
  }
  function undoPlan(model,id){const b=(model.planBatches||[]).find(b=>b.id===id);if(!b)throw Error('Plano indisponível.');if(b.undone)return b;
    for(const j of b.journal){const current=(j.kind==='task'?model.tasks:model.dayBlocks).find(x=>x.id===j.id);if(JSON.stringify(current)!==j.after)throw Error('Um item foi alterado depois. Revise-o individualmente para preservar essa edição.');}
    const tasks=JSON.parse(JSON.stringify(model.tasks)),blocks=JSON.parse(JSON.stringify(model.dayBlocks||[])),projected={...model,tasks,dayBlocks:blocks};
    for(const j of [...b.journal].reverse()){const list=j.kind==='task'?tasks:blocks,index=list.findIndex(x=>x.id===j.id);if(j.before)list[index]=JSON.parse(JSON.stringify(j.before));else list.splice(index,1);}
    // Check the whole result, including records removed by this same undo, before mutating state.
    for(const j of b.journal.filter(j=>j.before)){
      const record=j.before,day=j.kind==='task'?record.plannedDate:record.date;
      if(!validDate(day)||!validArea(record.area))continue;
      const finalSlots=busySlots(projected,day,record.area),restored=finalSlots.find(s=>s.kind===j.kind&&s.id===j.id);
      if(!restored)continue;
      const priorSlots=busySlots(model,day,record.area),previous=priorSlots.find(s=>s.kind===j.kind&&s.id===j.id);
      if(previous&&previous.start===restored.start&&previous.end===restored.end)continue;
      for(const peer of finalSlots){
        if(peer.kind===j.kind&&peer.id===j.id)continue;
        const start=Math.max(restored.start,peer.start),end=Math.min(restored.end,peer.end);if(start>=end)continue;
        const priorPeer=priorSlots.find(s=>s.kind===peer.kind&&s.id===peer.id);
        if(previous&&priorPeer&&Math.max(previous.start,priorPeer.start)<=start&&Math.min(previous.end,priorPeer.end)>=end)continue;
        throw Error('Não é possível desfazer: o horário restaurado de '+record.title+' conflita com '+peer.title+'. Revise a agenda para preservar os registros atuais.');
      }
    }
    model.tasks.splice(0,model.tasks.length,...tasks);model.dayBlocks=blocks;b.undone=true;return b;
  }
  const api={scopeOf,normalize,validDate,addDays,timeMinutes,timeText,openTask,sameScope,taskVersion,classifyTaskDates,planningConstraint,validateFollowup,finishCheck,runFollowups,slotsConflict,findSlot,routineReservations,busySlots,parseDayText,applyPlan,undoPlan};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GNPlanningDomain=api;
})(typeof window!=='undefined'?window:globalThis);
