'use strict';
(function(root){
  const spaces=[
    {id:'tasks',label:'Tarefas',icon:'task',route:'dashboard',items:[['central','Central','dashboard','home'],['inbox','Entrada','tarefas','document','tasksSection','inbox'],['execution','Execução','tarefas','task','tasksSection','execution'],['calendar','Agenda','calendario','calendar'],['followups','Acompanhamentos','tarefas','document','tasksSection','followups'],['review','Revisão','tarefas','folder','tasksSection','review'],['automation','Automação','tarefas','gear','tasksSection','automation']]},
    {id:'projects',label:'Projetos',icon:'folder',route:'projetos',field:'projectTab',items:[['list','Portfólio'],['resumo','Resumo'],['tarefas','Plano de ação'],['marcos','Marcos'],['dependencias','Dependências'],['fontes','Referências']]},
    {id:'finance',label:'Financeiro',icon:'money',route:'financas',field:'financeTab',items:[['overview','Visão geral'],['pay','Pagar'],['receive','Receber'],['accounts','Contas'],['cash','Caixa'],['series','Fixos e parcelas'],['categories','Categorias'],['planning','Planejamento']]},
    {id:'study',label:'Estudos',icon:'study',route:'estudos',field:'studyTab',items:[['overview','Hoje'],['disciplines','Matérias'],['plan','Cronograma'],['sessions','Histórico'],['reviews','Revisões']]},
    {id:'health',label:'Saúde',icon:'heart',route:'saude',field:'healthTab',items:[['checkin','Check-in'],['history','Histórico'],['factors','Fatores']]},
    {id:'routine',label:'Rotina',icon:'sun',route:'rotina',field:'routineTab',items:[['today','Hoje'],['habits','Hábitos'],['routines','Rotinas'],['history','Histórico'],['inspiration','Inspiração']]},
    {id:'knowledge',label:'Conhecimento',icon:'document',route:'conhecimento',items:[['sources','Fontes e documentos','conhecimento','document']]}
  ];
  const globals=['notificacoes','configuracoes','acesso'];
  const keys={tasks:['tasksSection','tasksFilters','tasksViewId','tasksReviewGroup','taskView','taskQuick','taskPriority','taskProjectFilter','taskWhenFilter','view','calendarDate','selectedDate','calendarKinds'],projects:['project','projectTab','projectFilter'],finance:['financeTab','finance2'],study:['studyTab','studyWeek'],health:['healthTab','healthFilter'],routine:['routineTab'],knowledge:['noteFilter']};
  const areaFor=route=>spaces.find(space=>space.id==='tasks'?['dashboard','tarefas','calendario'].includes(route):space.route===route)?.id||null;
  const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
  function createNavigation(state,{today=new Date().toISOString().slice(0,10),projects=[],tasksDescriptor={},descriptors={}}={}){
    const definitions={tasks:tasksDescriptor,...descriptors};
    const configuredSpaces=spaces.map(space=>{const d=definitions[space.id]||{};return {...space,...(d.field?{field:d.field}:{}),items:(d.items||space.items).map(item=>Array.isArray(item)?item:[item.id,item.label,item.route,item.icon,item.field,item.value])};});
    const viewKeys=Object.fromEntries(spaces.map(space=>[space.id,[...new Set([...keys[space.id],...(definitions[space.id]?.keys||[])])]]));
    const contexts=new Map();let observedScope=state.scope;
    const bucket=()=>{if(!contexts.has(state.scope))contexts.set(state.scope,{active:'tasks',views:{}});return contexts.get(state.scope);};
    const scopeOf=area=>area==='profissional'?'profissional':'pessoal';
    const allowed=record=>record&&scopeOf(record.area)===scopeOf(state.scope)&&(state.scope!=='estudos'||record.area==='estudos');
    function defaults(id,preferredRoute){
      const space=configuredSpaces.find(s=>s.id===id),route=areaFor(preferredRoute)===id?preferredRoute:space.route;
      const values={tasks:{tasksSection:'execution',tasksFilters:{query:'',project:'all',priority:'all',status:'all',date:'all',records:'active'},tasksViewId:'',tasksReviewGroup:'overdue',taskView:'quadro',taskQuick:'all',taskPriority:'todas',taskProjectFilter:'todos',taskWhenFilter:'todas',view:'month',calendarDate:today+'T12:00:00.000Z',selectedDate:today,calendarKinds:['task','milestone','study','review','obligation','routine','block'],...(tasksDescriptor.defaults||{})},projects:{project:projects.find(allowed)?.id||'',projectTab:'list',projectFilter:'active'},finance:{financeTab:'overview',finance2:{month:today.slice(0,7),categoryId:'',accountId:'',projectId:'',currency:'',status:'active',scope:scopeOf(state.scope)}},study:{studyTab:'overview',studyWeek:today},health:{healthTab:'checkin',healthFilter:''},routine:{routineTab:'today'},knowledge:{noteFilter:'pendentes'}}[id];
      return {route,values:{...values,...clone(definitions[id]?.defaults||{})}};
    }
    function capture(id){
      const values={};for(const key of viewKeys[id])if(state[key]!==undefined)values[key]=key==='calendarDate'?state[key].toISOString():clone(state[key]);
      return {route:state.route,values};
    }
    function apply(view,id){
      if(areaFor(view.route)!==id)throw Error('Visão indisponível neste espaço.');
      for(const key of viewKeys[id])if(key in view.values)state[key]=key==='calendarDate'?new Date(view.values[key]):clone(view.values[key]);
      if(id==='projects'){
        if(!projects.some(p=>p.id===state.project&&allowed(p))){state.project=projects.find(allowed)?.id||'';if(state.projectTab!=='review')state.projectTab='list';}
      }
      if(id==='tasks'){
        if(!['todos','none',''].includes(state.taskProjectFilter)&&!projects.some(p=>p.id===state.taskProjectFilter&&allowed(p)))state.taskProjectFilter='todos';
        if(state.tasksFilters?.project&&!['all','none'].includes(state.tasksFilters.project)&&!projects.some(p=>p.id===state.tasksFilters.project&&allowed(p)))state.tasksFilters.project='all';
      }
      state.route=view.route;
    }
    function observe(){
      const b=bucket(),id=areaFor(state.route);
      if(observedScope!==state.scope){
        observedScope=state.scope;state.healthEditId=null;state.reviewOpen=null;
        if(id)apply(b.views[id]||defaults(id,state.route),id);
      }
      const current=areaFor(state.route);if(current){b.active=current;b.views[current]=capture(current);}
      return {active:b.active,current,global:globals.includes(state.route)};
    }
    function activate(id){
      if(!configuredSpaces.some(s=>s.id===id))throw Error('Espaço indisponível.');
      observe();const b=bucket();apply(b.views[id]||defaults(id),id);b.active=id;observe();return state.route;
    }
    function openModule(spaceId,itemId){
      const space=configuredSpaces.find(s=>s.id===spaceId),item=(definitions[spaceId]?.context?.(state)?.items||space?.items||[]).find(i=>i[0]===itemId);if(!item)throw Error('Módulo indisponível neste espaço.');
      // Validate the destination before activation changes route, view memory or filters.
      if(spaceId==='projects'&&!['list','review'].includes(itemId)&&!projects.some(allowed))throw Error('Abra um projeto do contexto atual primeiro.');
      if(bucket().active!==spaceId||areaFor(state.route)!==spaceId)activate(spaceId);else observe();
      state.route=item[2]||space.route;
      const field=item[4]||space.field;if(field)state[field]=item[5]||item[0];
      observe();return state.route;
    }
    function selected(space,item){
      const contextual=definitions[space.id]?.context?.(state);if(contextual?.activeKey)return contextual.activeKey===item[0]&&areaFor(state.route)===space.id;
      if(state.route!==(item[2]||space.route))return false;
      const field=item[4]||space.field;if(!field)return true;
      return state[field]===(item[5]||item[0]);
    }
    return {observe,activate,openModule,selected,spaces:configuredSpaces,context:space=>definitions[space.id]?.context?.(state)||null,visibleItems:space=>definitions[space.id]?.context?.(state)?.items||(definitions[space.id]?.visibleItems?definitions[space.id].visibleItems(state,space.items):space.id==='projects'&&state.projectTab==='list'?space.items.filter(item=>item[0]==='list'):space.items),snapshot:()=>({scope:state.scope,...observe(),views:clone(bucket().views)})};
  }
  function install(ctx){
    const {state,projects,TODAY,$,escape:safe,icon,actions,navigate,notify}=ctx;
    const descriptors=Object.fromEntries([['tasks','tasksSystem'],['projects','projectsSystem'],['finance','financeSystem'],['study','studySystem'],['health','healthSystem'],['routine','routineSystem'],['knowledge','knowledgeSystem']].map(([id,name])=>[id,ctx.plugins?.[name]?.workspaceDescriptor]).filter(([,d])=>d));
    const navigation=createNavigation(state,{today:TODAY,projects,descriptors}),configuredSpaces=navigation.spaces;let taskbarReady=false,lastActive='',sidebarHTML='',startHTML='';
    const moduleButton=(space,item,location='sidebar')=>`<button type="button" class="nav-item${navigation.selected(space,item)?' active':''}" data-action="workspace-module" data-space="${space.id}" data-module="${item[0]}"${navigation.selected(space,item)?' aria-current="page"':''}>${icon(item[3]||space.icon)}<span>${safe(item[1])}</span></button>`;
    const spaceButton=space=>`<button type="button" class="nav-item" data-action="workspace-open" data-space="${space.id}">${icon(space.icon)}<span>${safe(space.label)}</span></button>`;
    const globalButton=(route,label,ic)=>`<button type="button" class="nav-item${state.route===route?' active':''}" data-action="workspace-global" data-route-target="${route}"${state.route===route?' aria-current="page"':''}>${icon(ic)}<span>${label}</span></button>`;
    function renderSidebar(){
      ctx.plugins?.tasksSystem?.syncNavigation?.();
      const current=navigation.observe(),space=configuredSpaces.find(s=>s.id===current.active),modules=navigation.visibleItems(space).map(item=>moduleButton(space,item)).join('');
      const context=navigation.context(space),contextHeader=context?`<div class="workspace-context"><button type="button" class="workspace-context-back" data-action="${safe(context.backAction)}" ${Object.entries(context.backData||{}).map(([key,value])=>`data-${key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())}="${safe(value)}"`).join(' ')}>← ${safe(context.backLabel||'Voltar')}</button><strong>${safe(context.title)}</strong>${context.subtitle?`<small>${safe(context.subtitle)}</small>`:''}</div>`:'';
      const normal=contextHeader+`<section class="nav-group workspace-modules"><div class="nav-heading">${safe(context?'Neste '+(space.id==='projects'?'projeto':'contexto'):space.label)}<span>⌃</span></div><div class="nav-items">${modules}</div></section>`;
      const globalNav=`<section class="nav-group workspace-modules"><div class="nav-heading">Sistema<span>⌃</span></div><div class="nav-items">${globalButton('notificacoes','Notificações','bell')}${globalButton('configuracoes','Configurações','gear')}${state.route==='acesso'?globalButton('acesso','Acesso e recuperação','lock'):''}</div></section><button type="button" class="workspace-return" data-action="workspace-open" data-space="${space.id}">← Voltar a ${safe(space.label)}</button>`;
      const html=(current.global?globalNav:normal)+`<div class="sidebar-foot">${icon('lock')}Contexto ${state.scope==='profissional'?'profissional':state.scope==='estudos'?'pessoal · estudos':'pessoal'}</div>`;
      if(sidebarHTML!==html){$('sidebar').innerHTML=html;sidebarHTML=html;}$('sidebar').setAttribute('aria-label',current.global?'Navegação do sistema':'Módulos de '+space.label);
      const menu=`<div class="start-menu-header"><div class="start-avatar">${icon(space.icon)}</div>Gerenciador Neural</div><div class="workspace-start-scroll"><section class="workspace-start-section"><h2>${safe(context?.title||space.label)}</h2>${contextHeader}<div class="workspace-start-modules">${modules}</div></section><section class="workspace-start-section"><h2>Espaços</h2><div class="workspace-start-spaces">${configuredSpaces.map(spaceButton).join('')}</div></section><section class="workspace-start-section workspace-start-globals"><h2>Sistema</h2>${globalButton('notificacoes','Notificações','bell')}${globalButton('configuracoes','Configurações','gear')}</section></div><div class="start-menu-footer">Um sistema · registros interligados</div>`;
      if(startHTML!==menu){$('start-menu').innerHTML=menu;startHTML=menu;}
    }
    function restore(){
      if(actions.restore)actions.restore();else{$('app-window').hidden=false;$('desktop-launch').hidden=true;}
    }
    function canNavigate(){if($('dialog')?.open){notify('Feche o detalhe aberto para trocar de espaço.');return false;}return true;}
    function visit(change){
      if(!canNavigate())return;
      try{const before=state.route,route=change();if(before!==route)state.previous.push(before);restore();navigate(route,false);}catch(error){notify(error.message);}
    }
    Object.assign(actions,{
      'workspace-open':el=>visit(()=>navigation.activate(el.dataset.space)),
      'workspace-module':el=>visit(()=>navigation.openModule(el.dataset.space,el.dataset.module)),
      'workspace-global':el=>visit(()=>{navigation.observe();const route=el.dataset.routeTarget;if(!globals.includes(route))throw Error('Visão do sistema indisponível.');return route;})
    });
    function reveal(button){
      const bar=$('workspace-taskbar');if(!bar||!button)return;
      const left=button.offsetLeft-bar.offsetLeft,right=left+button.offsetWidth;
      if(left<bar.scrollLeft)bar.scrollLeft=left;else if(right>bar.scrollLeft+bar.clientWidth)bar.scrollLeft=right-bar.clientWidth;
    }
    function updateTaskbar(){
      const bar=$('workspace-taskbar');if(!bar)return;const current=navigation.observe(),minimized=!!$('app-window')?.hidden;
      if(!taskbarReady){bar.innerHTML=configuredSpaces.map(space=>`<button type="button" class="workspace-taskbar-button" data-action="workspace-open" data-space="${space.id}" aria-pressed="false" aria-label="Abrir ${safe(space.label)}">${icon(space.icon)}<span>${safe(space.label)}</span></button>`).join('');taskbarReady=true;}
      for(const button of bar.querySelectorAll('[data-space]')){
        const active=button.dataset.space===current.active;button.classList.toggle('active',active&&!minimized);button.classList.toggle('is-background',active&&current.global);
        button.setAttribute('aria-pressed',String(active&&!minimized));if(active&&current.current&&!minimized)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
        if(active&&lastActive!==current.active)reveal(button);
      }
      lastActive=current.active;
    }
    function onRender(){
      updateTaskbar();const tray=document.querySelector('.tray');
      if(tray&&!$('workspace-settings')){const btn=document.createElement('button');btn.id='workspace-settings';btn.className='tray-bell workspace-settings';btn.type='button';btn.dataset.action='workspace-global';btn.dataset.routeTarget='configuracoes';btn.setAttribute('aria-label','Abrir configurações');btn.innerHTML=icon('gear');tray.insertBefore(btn,tray.lastElementChild);}
    }
    for(const action of ['minimize','restore']){
      const original=actions[action];if(!original)continue;actions[action]=el=>{original(el);updateTaskbar();if(action==='minimize')$('desktop-launch')?.querySelector('button')?.focus();else $('main')?.focus({preventScroll:true});};
    }
    document.addEventListener('keydown',event=>{
      if(!event.target.closest?.('#workspace-taskbar')||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      const buttons=[...$('workspace-taskbar').querySelectorAll('[data-space]')],index=buttons.indexOf(event.target);if(index<0)return;
      const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
      event.preventDefault();buttons[next].focus({preventScroll:true});reveal(buttons[next]);
    });
    document.body.classList.add('workspace-mode');
    return {renderSidebar,onRender,navigation,snapshot:()=>({workspaceNavigation:navigation.snapshot()})};
  }
  root.GNWorkspacesInstall=install;
})(typeof window!=='undefined'?window:globalThis);
