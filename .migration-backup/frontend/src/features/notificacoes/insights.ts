import type {Entity,Scope} from '../../data/types';

type Bag=Record<string,any>;
type Ref={kind:string;id:string;version:number};
const scopeOf=(value:string):Scope=>value==='profissional'?'profissional':'pessoal';
const routes:Record<string,string>={tasks:'tarefas',projects:'projetos',study:'estudos',finance:'financas',routine:'rotina',health:'saude',knowledge:'conhecimento'};
export function insightTarget(notice:Bag,entities:Entity[],scope:Scope,policy:Bag):Entity|undefined{
 const insight=notice?.insight;
 if(insight?.version!==1||notice.origin!=='Atena'||scopeOf(notice.area)!==scope||!routes[insight.subsystem])return;
 const settings=policy?.scopes?.[scope],all=policy?.contextAccess==='all_app';
 if(!policy?.enabled||!settings?.enabled||insight.subsystem==='finance'&&!all&&!settings.allowFinanceContext||insight.subsystem==='health'&&scope!=='pessoal')return;
 const refs:Ref[]=insight.references;
 if(!Array.isArray(refs)||!refs.length||!insight.primary||!refs.some(r=>r.kind===insight.primary.kind&&r.id===insight.primary.id&&r.version===insight.primary.version))return;
 const find=(r:Ref)=>entities.find(e=>e.kind===r.kind&&e.id===r.id&&e.version===r.version&&e.scope===scope&&!e.deleted&&!e.data.archived&&!e.data.archived_at&&e.data.lifecycle!=='arquivado'&&!(e.kind==='source'&&(e.data.containsHealthData===true||['health','medical'].includes(e.data.sensitivity))&&!(all&&scope==='pessoal')));
 if(refs.some(r=>!find(r)||r.kind.startsWith('finance_')&&!all&&!settings.allowFinanceContext||r.kind.startsWith('health_')&&(scope!=='pessoal'||!all&&!settings.allowHealthContext)||r.kind==='source'&&!all&&!settings.allowedSourceIds?.includes(r.id)))return;
 return find(insight.primary);
}

export function mountInsights(ctx:Bag,bridge:Bag,logoUrl=''){
 const confirmed=()=>bridge.readConfirmed?.()?.entities||[];
 const target=(n:Bag)=>{const entities=confirmed();const saved=entities.find((e:Entity)=>e.kind==='runtime_preferences'&&e.scope==='pessoal'&&!e.deleted)?.data.intelligence;return insightTarget(n,entities,scopeOf(ctx.state.scope),saved||ctx.state.intelligence);};
 function open(n:Bag){
  const row=target(n);if(!row){ctx.notify('Este aviso precisa ser atualizado ou sua fonte não está autorizada.');return false;}
  if(bridge.hasProtectedWork||document.querySelector('dialog[open]')||ctx.state.activeFocus||ctx.plugins?.planning?.hasUnsavedDraft?.()){ctx.notify('Salve ou feche a edição atual antes de abrir a origem.');return false;}
  const {state,plugins}=ctx,route=routes[n.insight.subsystem],d=row.data;
  const call=(fn:any,...args:any[])=>typeof fn==='function'&&fn(...args)!==false;
  const act=(name:string,extra:Bag={})=>{const el=document.createElement('button');Object.assign(el.dataset,{id:row.id,...extra});return call(ctx.actions[name],el);};
  const parent=(kind:string,id:string)=>confirmed().find((e:Entity)=>e.kind===kind&&e.id===id&&e.scope===row.scope&&!e.deleted&&!e.data.archived&&!e.data.archived_at&&e.data.lifecycle!=='arquivado');
  let opened=true;
  if(row.kind==='project'){opened=call(ctx.openProject,row.id);}
  else if(['project_section','milestone'].includes(row.kind)&&d.project){opened=!!parent('project',d.project)&&call(ctx.openProject,d.project,row.kind==='milestone'?'marcos':'tarefas');}
  else if(row.kind==='project_relation'){opened=!!parent('project',d.from)&&call(ctx.openProject,d.from,'dependencias');}
  else if(row.kind==='followup'){opened=act('follow-detail');}
  else if(row.kind==='day_context'){opened=call(plugins.tasksSystem?.openDayContext);}
  else if(row.kind==='task'){ctx.navigate('tarefas');ctx.taskDetail(row.id);}
  else if(row.kind==='study_subject'){ctx.navigate('estudos');plugins.learning?.openSubject(row.id);}
  else if(row.kind==='study_program'){ctx.navigate('estudos');plugins.studyPrograms?.openProgram(row.id);}
  else if(row.kind==='study_material'){state.studyTab='materials';ctx.navigate('estudos');act('study-material-open');}
  else if(row.kind==='study_review'){ctx.navigate('estudos');plugins.learning?.openReview(row.id);}
  else if(row.kind.startsWith('study_')){state.studySubjectFilter=d.subject||'';state.studyTab=row.kind==='study_log'?'sessions':'plan';ctx.navigate('estudos');}
  else if(row.kind==='finance_obligation'){ctx.navigate('financas');plugins.finance?.openObligation(row.id);}
  else if(row.kind.startsWith('finance_')){
   state.financeAccountId=row.kind==='finance_account'?row.id:'';
   state.financeTab=row.kind==='finance_account'?'account-statement':row.kind==='finance_budget'?'planning':row.kind==='finance_series'?(d.direction==='receive'?'receive':'pay'):'categories';
   if(row.kind==='finance_budget')state.financePlanning={...state.financePlanning,scope:state.scope,month:d.month,currency:d.currency};
   ctx.navigate('financas');
  }
  else if(row.kind==='routine_occurrence'){ctx.navigate('rotina');plugins.living?.openOccurrence(row.id);}
  else if(row.kind==='routine'){ctx.navigate('rotina');opened=act('living-rule-edit',{kind:d.kind==='habit'?'habit':'routine'});}
  else if(row.kind.startsWith('health_')){state.healthTab=row.kind==='health_factor'?'factors':'history';if(d.date)state.healthQuery={from:d.date,to:d.date,mood:'',factor:''};ctx.navigate('saude');}
  else if(row.kind==='source'){ctx.navigate('conhecimento');opened=call(plugins.knowledgeSystem?.openSource,row.id);}
  else ctx.navigate(route);
  if(!opened){ctx.notify('A origem deste aviso não está disponível para abrir agora.');return false;}
  n.read=true;bridge.check?.();return true;
 }
 const previous=ctx.actions['open-notification'];
 ctx.actions['open-notification']=(el:HTMLElement)=>{const n=ctx.state.notifications.find((n:Bag)=>n.id===el.dataset.id);if(n?.insight)return open(n);return previous?.(el);};
 const plugin={logoUrl,available:(n:Bag)=>!!target(n),open,persist:()=>bridge.check?.()};ctx.plugins.insights=plugin;return plugin;
}
