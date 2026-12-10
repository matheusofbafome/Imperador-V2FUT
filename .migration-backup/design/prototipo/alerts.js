'use strict';
window.GNAlertsInstall=function(ctx){
  const {state,TODAY,$,escape:safe,heading,button,render,navigate,notify,actions,inScope,taskFor}=ctx;
  const started=Date.now();let visibleId=null,audio=null,lastFingerprint='',lastScope=state.scope,lastReviewAt=0,testRequest=null,seq=0,centerDirty=false,renderPending=false,ticking=false;
  const seededContexts=new Set();
  state.alertPreferences={popups:true,silent:false,sound:false,urgentMinutes:60};
  state.dailyReview={date:TODAY,at:null,open:0,today:0,late:0,reason:'Inicialização'};
  // Presentation keys are session-local; closing or changing routes never schedules another occurrence.
  const presented=new Set();const host=document.createElement('aside');host.id='proactive-alert';host.hidden=true;document.body.append(host);
  const sourceVersion=t=>JSON.stringify([t.area,t.date||'',t.dueTime||'',t.dueType||'meta',t.followupId?t.plannedDate:'']);
  function records(){return state.notifications.filter(n=>n.automatic&&inScope(n));}
  function eligible(t){return !!t&&!t.done&&!t.archived&&!t.archived_at&&!['concluida','cancelada'].includes(t.status);}
  function dueMinutes(t){
    if(t.date!==TODAY||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.dueTime||''))return null;
    const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
    return Number(t.dueTime.slice(0,2))*60+Number(t.dueTime.slice(3))-Number(parts.find(p=>p.type==='hour').value)*60-Number(parts.find(p=>p.type==='minute').value);
  }
  function imminent(t){const minutes=dueMinutes(t);return t.dueType==='prazo'&&minutes!==null&&minutes>=0&&minutes<=state.alertPreferences.urgentMinutes;}
  function invalidate(n,reason){
    if(n.resolved)return false;
    n.resolved=true;n.read=true;n.invalidated=reason;centerDirty=true;return true;
  }
  function makeNotice(t,urgent=false,test=false){
    const source=sourceVersion(t),key=test?'test-'+(++seq):JSON.stringify([t.id,source,urgent?'urgent':'day']);
    // The synthetic day reminder must not replace an existing urgent/snoozed occurrence.
    if(!urgent&&!test){const prior=state.notifications.find(n=>n.automatic&&!n.test&&n.task===t.id&&n.sourceVersion===source);if(prior)return prior;}
    let n=state.notifications.find(n=>n.occurrenceKey===key);if(n)return n;
    if(urgent&&!test){
      const prior=state.notifications.find(n=>n.automatic&&!n.test&&!n.resolved&&n.task===t.id&&n.sourceVersion===source);
      if(prior){prior.urgent=true;prior.occurrenceKey=key;prior.title='URGENTE · prazo próximo';prior.reason='O prazo confirmado está dentro da janela de aviso.';prior.presentation++;if(!prior.dismissed)prior.read=false;centerDirty=true;return prior;}
    }
    const hard=t.dueType==='prazo';
    n={id:'alarm-'+(++seq),occurrenceKey:key,sourceVersion:source,task:t.id,area:t.area,route:'tarefas',icon:'bell',automatic:true,urgent,test,title:test?'Teste de aviso':urgent?'URGENTE · prazo próximo':hard?(t.date<TODAY?'Prazo vencido':'Prazo para hoje'):'Ação disponível',body:t.title,reason:test?'Teste do cenário demonstrativo; não indica vencimento real.':urgent?'O prazo confirmado está dentro da janela de aviso.':hard?'Esta tarefa continua aberta e tem prazo confirmado.':'Consulte o planejamento desta tarefa; isso não é um prazo confirmado.',time:'Agora',read:false,dismissed:false,resolved:false,createdAt:Date.now(),availableAt:Date.now(),presentation:0};
    state.notifications.push(n);centerDirty=true;return n;
  }
  function reconcile(){
    for(const n of state.notifications.filter(n=>n.automatic)){
      const t=taskFor(n.task);
      if(!eligible(t)){invalidate(n,t?'encerrado':'removido');continue;}
      if(n.sourceVersion!==sourceVersion(t)){invalidate(n,'alterado');continue;}
      if(n.resolved&&['encerrado','alterado'].includes(n.invalidated)){
        n.resolved=false;delete n.invalidated;
        if(!n.dismissed){n.read=false;n.presentation++;}
        centerDirty=true;
      }
      if(n.resolved)continue;
      if(n.body!==t.title){n.body=t.title;centerDirty=true;}
      if(!n.test&&n.urgent&&dueMinutes(t)<0){n.urgent=false;n.title='Prazo vencido';n.reason='O prazo confirmado passou e a tarefa continua aberta.';centerDirty=true;}
    }
  }
  function updateCount(){const count=$('notification-count');if(count)count.textContent=state.notifications.filter(n=>inScope(n)&&!n.read&&!n.dismissed&&!n.resolved).length;}
  function scheduleCenterRender(){
    if(!centerDirty||renderPending||state.route!=='notificacoes'||$('dialog')?.open)return;
    renderPending=true;setTimeout(()=>{renderPending=false;if(!centerDirty||state.route!=='notificacoes'||state.demoState!=='normal'||$('dialog')?.open||document.visibilityState!=='visible')return;centerDirty=false;render();},0);
  }
  function mutable(){if(state.demoState!=='offline')return true;notify('Sem conexão: consulte os avisos; volte a Normal para alterar.');return false;}
  function noticeForAction(el,mutation=false){
    if(mutation&&!mutable())return null;
    const n=state.notifications.find(n=>n.id===el?.dataset?.id),t=n&&taskFor(n.task);
    if(!n?.automatic||!inScope(n)||!t||!inScope(t)||n.area!==t.area){notify('Aviso indisponível neste contexto.');return null;}
    if(n.sourceVersion!==sourceVersion(t)){if(state.demoState!=='offline'){invalidate(n,'alterado');tick();}notify('O prazo ou contexto mudou. Abra a tarefa atual.');return null;}
    if(mutation&&(n.resolved||n.dismissed||!eligible(t))){tick();notify('Este aviso já não está ativo.');return null;}
    return n;
  }
  function review(reason){const tasks=state.tasks.filter(eligible);state.dailyReview={date:TODAY,at:Date.now(),open:tasks.filter(inScope).length,today:tasks.filter(t=>inScope(t)&&(t.date===TODAY||t.plannedDate===TODAY)).length,late:tasks.filter(t=>inScope(t)&&t.dueType==='prazo'&&t.date&&t.date<TODAY).length,reason};lastReviewAt=Date.now();}
  function closePopup(){visibleId=null;host.hidden=true;host.innerHTML='';}
  function beep(){if(!state.alertPreferences.sound||state.alertPreferences.silent)return;try{audio=audio||new (window.AudioContext||window.webkitAudioContext)();if(audio.state!=='running')return;const osc=audio.createOscillator(),gain=audio.createGain();osc.connect(gain);gain.connect(audio.destination);osc.frequency.value=740;gain.gain.setValueAtTime(.045,audio.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.35);osc.start();osc.stop(audio.currentTime+.36);}catch{state.alertPreferences.sound=false;}}
  function show(n){visibleId=n.id;presented.add(n.id+':'+n.presentation);host.className='proactive-alert'+(n.urgent?' urgent':'');host.setAttribute('role',n.urgent?'alert':'status');host.setAttribute('aria-live',n.urgent?'assertive':'polite');host.setAttribute('aria-label',n.title);host.innerHTML=`<div class="alarm-heading"><strong>${n.urgent?'⚠ ':''}${safe(n.title)}</strong><button data-action="alarm-close" aria-label="Recolher aviso">×</button></div><div class="alarm-body"><h2>${safe(n.body)}</h2><p>${safe(n.reason)}</p><div class="button-row">${button('Abrir tarefa','alarm-open',true,`data-id="${n.id}"`)}${button('Adiar 10 min','alarm-snooze',false,`data-id="${n.id}"`)}${button('Dispensar','alarm-dismiss',false,`data-id="${n.id}"`)}</div></div>`;host.hidden=false;beep();}
  function refreshVisible(n){
    host.className='proactive-alert'+(n.urgent?' urgent':'');
    host.setAttribute('role',n.urgent?'alert':'status');host.setAttribute('aria-live',n.urgent?'assertive':'polite');host.setAttribute('aria-label',n.title);
    for(const [selector,text] of [['.alarm-heading strong',(n.urgent?'⚠ ':'')+n.title],['.alarm-body h2',n.body],['.alarm-body p',n.reason]]){const node=host.querySelector(selector);if(node&&node.textContent!==text)node.textContent=text;}
  }
  function tick(){
    if(ticking)return;ticking=true;
    try{
      if(state.demoState!=='normal'){closePopup();updateCount();return;}
      if(document.visibilityState!=='visible')return;
      const now=Date.now(),fingerprint=JSON.stringify([state.scope,state.tasks.map(t=>[t.id,t.title,t.area,t.date,t.dueType,t.dueTime,t.done,t.status,t.archived,t.archived_at,t.priority,t.plannedDate]),state.studyLogs?.length||0,state.routineLogs?.length||0,state.wellness?.length||0,state.finance?.transactions?.length||0]);
      if(state.scope!==lastScope||(fingerprint!==lastFingerprint&&now-lastReviewAt>=3000)){lastScope=state.scope;lastFingerprint=fingerprint;review('Alteração de dados');}
      reconcile();
      const open=state.tasks.filter(t=>eligible(t)&&inScope(t)),context=state.scope==='profissional'?'profissional':'pessoal';
      if(now-started>=30000&&!seededContexts.has(context)){
        const t=open.filter(t=>t.dueType==='prazo'&&t.date===TODAY).sort((a,b)=>Number(b.priority==='alta')-Number(a.priority==='alta'))[0];
        if(t){seededContexts.add(context);if(!imminent(t))makeNotice(t);}
      }
      for(const t of open)if(imminent(t))makeNotice(t,true);
      if(testRequest&&now>=testRequest.at){
        const request=testRequest;testRequest=null;const t=taskFor(request.task);
        if(eligible(t)&&sourceVersion(t)===request.sourceVersion)makeNotice(t,true,true);else notify('Teste cancelado: a tarefa foi alterada ou encerrada.');
      }
      const current=state.notifications.find(n=>n.id===visibleId);
      if(visibleId&&(!current||current.resolved||current.dismissed||!inScope(current)||state.alertPreferences.silent||!state.alertPreferences.popups))closePopup();
      else if(current)refreshVisible(current);
      const ready=records().filter(n=>!n.dismissed&&!n.resolved&&n.availableAt<=now&&!presented.has(n.id+':'+n.presentation)).sort((a,b)=>Number(b.urgent)-Number(a.urgent)||a.createdAt-b.createdAt);
      // Escalate without replacing a control currently being operated by keyboard.
      if(visibleId&&current&&!current.urgent&&ready[0]?.urgent&&!host.contains(document.activeElement)&&!$('dialog')?.open)closePopup();
      if(!visibleId&&state.alertPreferences.popups&&!state.alertPreferences.silent&&!$('dialog')?.open&&ready[0])show(ready[0]);
      updateCount();scheduleCenterRender();
    }finally{ticking=false;}
  }
  function center(){const notes=state.notifications.filter(n=>inScope(n)&&(state.noteFilter==='todas'||state.noteFilter==='dispensadas'?state.noteFilter==='todas'||n.dismissed:!n.read&&!n.dismissed&&!n.resolved));return heading('Notificações','Prazo, motivo e próxima ação.',button('Marcar todas como lidas','read-notifications'))+`<div class="tabs">${[['pendentes','Não lidas'],['todas','Todas'],['dispensadas','Dispensadas']].map(([v,l])=>`<button class="tab${state.noteFilter===v?' active':''}" data-note-filter="${v}">${l}</button>`).join('')}</div><section class="panel">${notes.map(n=>`<article class="notification-row${n.urgent?' urgent-notice':''}"><div><h3>${safe(n.title)}${n.resolved?(n.invalidated==='encerrado'?' · Encerrado':' · Atualizado'):''}</h3><p>${safe(n.body)}</p>${n.automatic?`<small>${safe(n.reason)}${n.availableAt>Date.now()?' · Adiado':''}</small>`:''}<div class="button-row">${button('Abrir contexto',n.automatic?'alarm-open':'open-notification',false,`data-id="${n.id}"`)}${!n.dismissed&&!n.resolved?button('Dispensar',n.automatic?'alarm-dismiss':'dismiss-notification',false,`data-id="${n.id}"`):''}</div></div></article>`).join('')||'<div class="panel-body">Nenhum aviso por aqui.</div>'}</section>`;}
  function settings(){return ctx.corePages.configuracoes()+`<div class="settings-grid alert-settings"><section class="panel"><div class="panel-heading">Avisos que acompanham você</div><div class="panel-body"><label class="setting-row">Mostrar pop-ups no aplicativo<input id="alarm-popups" type="checkbox"${state.alertPreferences.popups?' checked':''}></label><label class="setting-row">Modo silencioso<input id="alarm-silent" type="checkbox"${state.alertPreferences.silent?' checked':''}></label><p class="small">O modo silencioso preserva os avisos na central. Adiar um aviso não muda o prazo da tarefa.</p><div class="button-row">${button(state.alertPreferences.sound?'Desativar som':'Ativar e testar som','alarm-sound')}${button('Testar alarme em 5 segundos','alarm-test')}</div><p class="small muted">O teste usa dados fictícios e permite mudar de módulo. Nesta demonstração, avisos só são verificados enquanto a página está visível.</p></div></section><section class="panel"><div class="panel-heading">Revisão do dia</div><div class="panel-body"><div class="flow-row"><span>Tarefas abertas neste contexto</span><strong>${state.dailyReview.open}</strong></div><div class="flow-row"><span>Com data para hoje</span><strong>${state.dailyReview.today}</strong></div><div class="flow-row"><span>Prazos vencidos</span><strong>${state.dailyReview.late}</strong></div><p class="small muted">Prévia por regras locais. A OpenAI ainda não está conectada. Na produção, a revisão usará eventos do aplicativo e fontes permitidas.</p>${button('Revisar agora','alarm-review')}</div></section></div>`;}
  Object.assign(actions,{
    'alarm-close':closePopup,
    'alarm-open':el=>{const n=noticeForAction(el);if(!n)return;if($('dialog')?.open){notify('Feche ou salve a edição atual antes de abrir outra tarefa.');return;}if(state.demoState!=='offline')n.read=true;closePopup();navigate('tarefas');ctx.taskDetail(n.task);},
    'alarm-snooze':el=>{const n=noticeForAction(el,true);if(!n)return;n.availableAt=Date.now()+600000;n.presentation++;n.read=true;closePopup();updateCount();notify('Lembrete adiado por 10 minutos. Prazo mantido.');if(state.route==='notificacoes')render();},
    'alarm-dismiss':el=>{const n=noticeForAction(el,true);if(!n)return;n.dismissed=true;n.read=true;if(visibleId===n.id)closePopup();render();},
    'alarm-test':()=>{if(!mutable())return;const t=state.tasks.find(t=>eligible(t)&&inScope(t)&&t.date===TODAY)||state.tasks.find(t=>eligible(t)&&inScope(t));if(!t){notify('Nenhuma tarefa aberta para testar.');return;}testRequest={at:Date.now()+5000,task:t.id,sourceVersion:sourceVersion(t)};notify(state.alertPreferences.silent||!state.alertPreferences.popups?'Teste em 5 segundos; será guardado na central.':'Alarme de teste em 5 segundos. Você pode abrir Estudos.');},
    'alarm-sound':async()=>{if(!mutable())return;if(state.alertPreferences.sound){state.alertPreferences.sound=false;render();return;}try{audio=audio||new (window.AudioContext||window.webkitAudioContext)();await audio.resume();if(state.demoState==='offline')return;state.alertPreferences.sound=audio.state==='running';beep();render();}catch{notify('Som indisponível neste navegador.');}},
    'alarm-review':()=>{if(!mutable())return;review('Revisão manual');render();notify('Revisão local atualizada.');}
  });
  for(const action of ['alarm-snooze','alarm-dismiss','alarm-test','alarm-sound','alarm-review'])ctx.mutationActions?.add(action);
  document.addEventListener('change',e=>{if(['alarm-popups','alarm-silent'].includes(e.target.id)&&!mutable()){e.target.checked=state.alertPreferences[e.target.id==='alarm-popups'?'popups':'silent'];return;}if(e.target.id==='alarm-popups'){state.alertPreferences.popups=e.target.checked;if(!e.target.checked)closePopup();}if(e.target.id==='alarm-silent'){state.alertPreferences.silent=e.target.checked;if(e.target.checked)closePopup();}});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&visibleId&&!$('dialog').open){closePopup();e.preventDefault();}});
  review('Abertura do dia');setInterval(tick,1000);document.addEventListener('visibilitychange',tick);
  function announceTask(id,{title,reason}={}){const task=taskFor(id);if(!task||!eligible(task)||state.demoState!=='normal')return;const notice=makeNotice(task);notice.title=title||'Nova ação disponível';notice.reason=reason||'Uma regra do aplicativo criou esta ação.';centerDirty=true;return notice;}
  return{pages:{notificacoes:center,configuracoes:settings},announceTask,onRender:tick,snapshot:()=>({alertPreferences:state.alertPreferences,dailyReview:state.dailyReview})};
};
