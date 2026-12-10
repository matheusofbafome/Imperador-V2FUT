import * as PlanningModule from './domains/planning.js';
import {canonical,prepareCommand,requestHash,CommandError} from './validation.mjs';
import {goalWarnings} from './context.mjs';
import {buildStudyCommand,schedulerDay,SCHEDULER_LIMITS} from './study-scheduler.mjs';

const P=PlanningModule.default||globalThis.GNPlanningDomain;
const clone=value=>JSON.parse(JSON.stringify(value));
const same=(row,scope)=>row.scope===scope;
const key=row=>row.kind+':'+row.id;
const sourceVersion=t=>JSON.stringify([t.area,t.date||'',t.dueTime||'',t.dueType||'meta',t.followupId?t.plannedDate:'']);
export const CORE_LIMITS={targets:25,changes:80};
const fail=code=>{throw new CommandError(code,code,503);};

/** Builds one bounded scope batch from the complete owner graph. No browser clock or request data. */
export async function buildCoreCommand(snapshot,{scope='pessoal',cursor=''}={}){
  if(!snapshot||snapshot.schemaVersion!==1||!Array.isArray(snapshot.entities)||snapshot.entities.length>SCHEDULER_LIMITS.entities)fail('SCHEDULER_CAPACITY');
  if(!['pessoal','profissional'].includes(scope))fail('FORBIDDEN');
  const today=schedulerDay(snapshot),now=new Date(snapshot.serverTime).valueOf(),rows=snapshot.entities.filter(r=>!r.deleted),own=rows.filter(r=>same(r,scope));
  const preferences=rows.find(r=>r.kind==='runtime_preferences')?.data||{},timezone=preferences.timezone||'UTC';
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(now));
  const minute=P.timeMinutes(clock),window=preferences.alertPreferences?.urgentMinutes??60;
  const all=kind=>rows.filter(r=>r.kind===kind).map(r=>clone(r.data));
  const model={tasks:all('task'),projects:all('project'),followups:[],habits:all('routine'),routineOccurrences:all('routine_occurrence'),studyPlans:all('study_plan'),dayBlocks:all('day_block')};
  const projectArchived=data=>own.some(r=>r.kind==='project'&&r.id===data.project&&(r.data.archived||r.data.archived_at));
  const targets=own.filter(r=>r.kind==='followup'||r.kind==='routine'&&scope==='pessoal'&&r.data.active!==false&&!r.data.archived||r.kind==='task'&&P.openTask(r.data)&&!projectArchived(r.data)||r.kind==='notification'&&r.data.automatic&&!r.data.test).sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
  const changes=new Map(),notices=all('notification');let created=0,skipped=0;
  function put(kind,data){const prior=snapshot.entities.find(r=>r.kind===kind&&r.id===data.id);if(prior&&canonical(prior.data)===canonical(data)&&!prior.deleted)return;changes.set(kind+':'+data.id,{op:'put',kind,id:data.id,expectedVersion:prior?.version??null,data});}
  function dueMinutes(t){return t.date===today&&P.timeMinutes(t.dueTime)!==null?P.timeMinutes(t.dueTime)-minute:null;}
  function urgent(t){const remaining=dueMinutes(t);return t.dueType==='prazo'&&remaining!==null&&remaining>=0&&remaining<=Math.max(0,Math.min(1440,Number.isFinite(window)?window:60));}
  // Near deadlines get bounded priority; an already represented occurrence returns to normal rotation.
  const priority=targets.filter(r=>r.kind==='task'&&urgent(r.data)&&!notices.some(n=>n.automatic&&!n.test&&n.task===r.id&&n.sourceVersion===sourceVersion(r.data)&&n.urgent&&!n.resolved)).sort((a,b)=>dueMinutes(a.data)-dueMinutes(b.data)).slice(0,10);
  const priorityKeys=new Set(priority.map(key)),rotating=[...targets.filter(r=>key(r)>cursor),...targets.filter(r=>key(r)<=cursor)].filter(r=>!priorityKeys.has(key(r))).slice(0,CORE_LIMITS.targets-priority.length);
  const selected=[...priority,...rotating];
  async function notice(t,{followup=false}={}){
    const source=sourceVersion(t),isUrgent=urgent(t),occurrenceKey=JSON.stringify([t.id,source,isUrgent?'urgent':'day']);
    let n=notices.find(n=>!n.test&&n.automatic&&n.task===t.id&&n.sourceVersion===source);
    if(n){if(isUrgent&&!n.urgent&&!n.resolved){n.urgent=true;n.occurrenceKey=occurrenceKey;n.title='URGENTE · prazo próximo';n.reason='O prazo confirmado está dentro da janela de aviso.';n.presentation=(n.presentation||0)+1;if(!n.dismissed)n.read=false;put('notification',n);}return;}
    const hard=t.dueType==='prazo';
    n={id:'alarm-'+(await requestHash([t.id,source])).slice(0,40),occurrenceKey,sourceVersion:source,task:t.id,area:t.area,route:'tarefas',icon:'bell',automatic:true,urgent:isUrgent,test:false,title:isUrgent?'URGENTE · prazo próximo':followup?'Hora de acompanhar':t.date<today?'Prazo vencido':'Prazo para hoje',body:t.title,reason:isUrgent?'O prazo confirmado está dentro da janela de aviso.':followup?'Chegou o dia definido para esta verificação.':hard?'Esta tarefa continua aberta e tem prazo confirmado.':'Consulte o planejamento desta tarefa; isso não é um prazo confirmado.',time:'Agora',read:false,dismissed:false,resolved:false,createdAt:now,availableAt:now,presentation:0};
    // A tombstone or acknowledgement is never silently recreated.
    if(snapshot.entities.some(r=>r.kind==='notification'&&r.id===n.id))return;
    notices.push(n);put('notification',n);
  }
  async function diagnostic(record,code,body){
    const id='core-notice:'+(await requestHash([record.id,code,today])).slice(0,40);
    if(snapshot.entities.some(r=>r.kind==='notification'&&r.id===id)||changes.has('notification:'+id))return;
    put('notification',{id,area:record.area||scope,title:'Revise a próxima ocorrência',body,reason:code,route:record.days?'rotina':'tarefas',read:false,dismissed:false,resolved:false,automatic:false,origin:'Agendador determinístico',createdAt:now});
  }
  const selectedFollowups=selected.filter(r=>r.kind==='followup');
  model.followups=selectedFollowups.map(r=>clone(r.data));
  const policy=rows.find(r=>r.kind==='followup_policy'&&r.id==='followup_policy:pessoal')?.data||preferences.followupPolicy||{maxNew:3,capacityMinutes:180};
  if(!Number.isInteger(policy.maxNew)||policy.maxNew<0||policy.maxNew>10||!Number.isFinite(policy.capacityMinutes)||policy.capacityMinutes<0||policy.capacityMinutes>1440)fail('INVALID_FOLLOWUP_POLICY');
  const followups=P.runFollowups(model,today,{scope,maxNew:policy.maxNew,capacityMinutes:policy.capacityMinutes});
  for(const t of followups.created){
    const f=model.followups.find(f=>f.id===t.followupId),prior=selectedFollowups.find(r=>r.id===f.id),project=model.projects.find(p=>p.id===t.project);
    if(snapshot.entities.some(r=>r.kind==='task'&&r.id===t.id)||t.id.length>160||t.title.length>160||project&&goalWarnings(project,t,{kind:'task'}).length){
      model.followups[model.followups.indexOf(f)]=clone(prior.data);model.tasks=model.tasks.filter(row=>row!==t);skipped++;
      await diagnostic(f,'FOLLOWUP_REVIEW','Revise o acompanhamento e a meta do projeto antes de criar sua próxima verificação.');continue;
    }
    put('task',t);created++;await notice(t,{followup:true});
  }
  for(const f of model.followups)put('followup',f);
  for(const d of followups.deferred){const f=model.followups.find(f=>f.id===d.id);skipped++;await diagnostic(f,'FOLLOWUP_DEFERRED',d.reason);}
  for(const row of selected.filter(r=>r.kind==='routine')){
    const h=row.data,originalDate=today,id='living-occ-'+h.id+'@'+today;
    if(id.length>160){skipped++;await diagnostic(h,'ROUTINE_ID_LIMIT','A identidade desta regra precisa de revisão antes de gerar a ocorrência.');continue;}
    if(!Array.isArray(h.days)||!h.days.includes(new Date(today+'T12:00:00Z').getUTCDay()))continue;
    if(snapshot.entities.some(r=>r.kind==='routine_occurrence'&&(r.id===id||(r.data.habit||r.data.routine||r.data.habitId)===h.id&&(r.data.originalDate||r.data.date)===today)))continue;
    const occurrence={id,habit:h.id,originalDate,date:today,time:h.time||'',minutes:h.minutes||10,status:'pending',area:h.area||'pessoal',steps:(h.steps||[]).map(s=>({...s,done:false})),cancelled:false};
    const busy=P.busySlots(model,today,scope,[],{excludeHabits:[h.id]});
    if(occurrence.time&&P.slotsConflict(occurrence.time,occurrence.minutes,busy)){skipped++;await diagnostic(h,'ROUTINE_CONFLICT','A ocorrência de hoje aguarda revisão porque seu horário coincide com outra reserva.');continue;}
    model.routineOccurrences.push(occurrence);put('routine_occurrence',occurrence);created++;
  }
  for(const row of selected.filter(r=>r.kind==='notification')){
    const n=notices.find(n=>n.id===row.id),t=model.tasks.find(t=>t.id===n.task),before=canonical(n);
    if(!t||!P.openTask(t)||projectArchived(t)){if(!n.resolved){n.resolved=true;n.read=true;n.invalidated=t?'encerrado':'removido';}}
    else if(n.sourceVersion!==sourceVersion(t)){if(!n.resolved){n.resolved=true;n.read=true;n.invalidated='alterado';}}
    else{
      if(n.resolved&&['encerrado','alterado'].includes(n.invalidated)){n.resolved=false;delete n.invalidated;if(!n.dismissed){n.read=false;n.presentation=(n.presentation||0)+1;}}
      if(!n.resolved){n.body=t.title;if(n.urgent&&(t.date<today||dueMinutes(t)!==null&&dueMinutes(t)<0)){n.urgent=false;n.title='Prazo vencido';n.reason='O prazo confirmado passou e a tarefa continua aberta.';}}
    }
    if(canonical(n)!==before)put('notification',n);
  }
  for(const row of selected.filter(r=>r.kind==='task')){
    const t=row.data,f=rows.find(r=>r.kind==='followup'&&r.id===t.followupId)?.data;
    if(t.dueType==='prazo'&&P.validDate(t.date)&&t.date<=today)await notice(t);
    else if(f?.status==='active'&&P.validDate(t.plannedDate)&&t.plannedDate<=today)await notice(t,{followup:true});
  }
  const list=[...changes.values()].sort((a,b)=>(a.kind+':'+a.id).localeCompare(b.kind+':'+b.id));
  if(list.length>CORE_LIMITS.changes)fail('SCHEDULER_CAPACITY');
  const counts={inspected:selected.length,created,notifications:list.filter(c=>c.kind==='notification').length,skipped},nextCursor=rotating.at(-1)?key(rotating.at(-1)):cursor;
  if(!list.length)return{command:null,counts,cursor:nextCursor,today};
  const operationId='core:'+scope+':'+today+':r'+snapshot.revision+':'+(await requestHash(list)).slice(0,24);
  const command={operationId,baseRevision:snapshot.revision,scope,changes:list,finance:[],reason:'Acompanhamentos, rotina e avisos pelas regras vigentes'};
  return{command,prepared:prepareCommand(snapshot.entities,command,{today}),hash:await requestHash(command),counts,cursor:nextCursor,today};
}

/** The same lease protects three sequential commits; every next phase reloads the full graph. */
export async function runCoreScheduler(storage,{runId='',now=()=>Date.now()}={}){
  const started=now(),claim=await storage.claim(runId);if(claim.status!=='claimed')return{status:claim.status};
  let cursors;try{cursors=JSON.parse(claim.cursor||'{}');if(!cursors||Array.isArray(cursors)||typeof cursors!=='object')throw Error();}catch{cursors={study:claim.cursor||''};}
  let snapshot=claim.snapshot,committed=false,replayed=false;const counts={inspected:0,created:0,notifications:0,skipped:0};
  try{
    for(const phase of ['study','pessoal','profissional']){
      for(let attempt=0;attempt<SCHEDULER_LIMITS.attempts;attempt++){
        if(snapshot.automationAvailability?.scopes?.[phase==='study'?'pessoal':phase]?.available!==true)break;
        if(now()-started>SCHEDULER_LIMITS.timeoutMs)fail('SCHEDULER_TIMEOUT');
        const cursor=typeof cursors[phase]==='string'?cursors[phase]:'',plan=phase==='study'?await buildStudyCommand(snapshot,{cursor}):await buildCoreCommand(snapshot,{scope:phase,cursor});
        try{
          if(plan.command){
            let receipt;try{receipt=await storage.commit(runId,plan);}catch(error){if(error.code!=='NETWORK_UNCERTAIN')throw error;receipt=await storage.commit(runId,plan);}
            if(receipt?.operationId!==plan.command.operationId||!Number.isSafeInteger(receipt.revision))fail('INVALID_RECEIPT');
            committed=true;replayed||=!!receipt.replayed;snapshot=await storage.refresh(runId);
          }
          for(const name of Object.keys(counts))counts[name]+=plan.counts[name]||0;cursors[phase]=plan.cursor;break;
        }catch(error){if(error.code!=='STALE_VERSION'||attempt===SCHEDULER_LIMITS.attempts-1)throw error;snapshot=await storage.refresh(runId);}
      }
    }
    const status=committed?'success':'noop';await storage.finish(runId,status,counts,'',JSON.stringify(cursors));return{status,...counts,replayed};
  }catch(error){
    const safe=new Set(['AUTOMATION_UNAVAILABLE','STALE_VERSION','NETWORK_UNCERTAIN','SCHEDULER_TIMEOUT','SCHEDULER_CAPACITY','INVALID_TIMEZONE','INVALID_CLOCK','INVALID_RECEIPT','INVALID_FOLLOWUP_POLICY','FORBIDDEN','LEASE_EXPIRED','PROJECT_GOAL_WARNING','INVARIANT_VIOLATION']);
    const code=safe.has(error.code)?error.code:'SCHEDULER_FAILED';try{await storage.finish(runId,'failed',counts,code,JSON.stringify(cursors));}catch{}
    throw new CommandError(code,'Agendamento não concluído; a próxima execução pode retentar.',503);
  }
}
