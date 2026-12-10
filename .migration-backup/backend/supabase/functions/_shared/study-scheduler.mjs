import {generateStudyTasks,goalVersion,goalRecordVersion} from './context.mjs';
import {canonical,prepareCommand,requestHash,CommandError} from './validation.mjs';

export const SCHEDULER_LIMITS={programs:20,entities:5000,attempts:3,timeoutMs:40000};
const clone=value=>JSON.parse(JSON.stringify(value));
const fail=code=>{throw new CommandError(code,code,503);};
export function schedulerDay(snapshot){
  const preference=snapshot.entities.find(e=>e.kind==='runtime_preferences'&&!e.deleted);
  const timezone=preference?.data.timezone||'UTC',instant=new Date(snapshot.serverTime);
  if(!Number.isFinite(instant.valueOf()))fail('INVALID_CLOCK');
  try{return new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(instant);}catch{fail('INVALID_TIMEZONE');}
}
export async function buildStudyCommand(snapshot,{cursor=''}={}){
  if(!snapshot||snapshot.schemaVersion!==1||!Array.isArray(snapshot.entities)||snapshot.entities.length>SCHEDULER_LIMITS.entities)fail('SCHEDULER_CAPACITY');
  const today=schedulerDay(snapshot),rows=snapshot.entities.filter(e=>!e.deleted),byKind=kind=>rows.filter(e=>e.kind===kind).map(e=>clone(e.data));
  const model={projects:byKind('project'),tasks:byKind('task'),disciplines:byKind('study_subject'),projectSections:byKind('project_section'),studyPrograms:byKind('study_program'),studyPlans:byKind('study_plan'),dayBlocks:byKind('day_block'),routineOccurrences:byKind('routine_occurrence'),habits:byKind('routine')};
  const eligible=model.studyPrograms.filter(p=>p.area!=='profissional'&&!p.archived&&!p.archived_at&&p.active!==false&&(!p.status||p.status==='active')).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const ordered=[...eligible.filter(p=>p.id>cursor),...eligible.filter(p=>p.id<=cursor)],selected=ordered.slice(0,SCHEDULER_LIMITS.programs);
  const paused=selected.filter(p=>model.projects.some(project=>project.id===p.project&&(project.archived||project.archived_at)));
  const pausedIds=new Set(paused.map(p=>p.id));
  const result=generateStudyTasks(model,{today,scope:'pessoal',programIds:selected.filter(p=>!pausedIds.has(p.id)).map(p=>p.id)}),changes=[];
  // Repair only the selected legacy generators. No warning or history is created
  // for an intentional project archive; independent programs continue normally.
  for(const program of paused){const prior=rows.find(r=>r.kind==='study_program'&&r.id===program.id);changes.push({op:'put',kind:prior.kind,id:prior.id,expectedVersion:prior.version,data:{...clone(prior.data),status:'paused',active:false}});}
  for(const task of result.tasks)changes.push({op:'put',kind:'task',id:task.id,expectedVersion:null,data:task});
  for(const update of result.programUpdates){const prior=rows.find(r=>r.kind==='study_program'&&r.id===update.id);changes.push({op:'put',kind:prior.kind,id:prior.id,expectedVersion:prior.version,data:{...clone(prior.data),...update}});}
  const notices=new Set(rows.filter(r=>r.kind==='notification').map(r=>r.id));let notifications=0;
  for(const warning of result.warnings){
    const program=model.studyPrograms.find(p=>p.id===warning.programId||warning.id?.startsWith(p.id+':task:'));
    if(!program)continue;
    const project=model.projects.find(p=>p.id===program.project);
    const signature=warning.code==='OUTSIDE_PROJECT_GOAL'?{code:warning.code,program:program.id,goal:goalVersion(project),record:goalRecordVersion(program,{kind:'study_program'})}:{code:warning.code,program:program.id,date:today};
    const id='study-notice:'+((await requestHash(signature)).slice(0,40));
    if(notices.has(id))continue;notices.add(id);
    const task=result.tasks.find(t=>t.studyProgramId===program.id);
    const data={id,area:'estudos',title:warning.code==='OUTSIDE_PROJECT_GOAL'?'Revise a meta do programa de estudo':'Revise o horário da prática',body:warning.code==='OUTSIDE_PROJECT_GOAL'?`A próxima prática de ${program.title} ficaria após a meta. Revise o período ou confirme uma exceção no programa.`:`A prática de ${program.title} foi criada sem horário porque há outra reserva. Abra a tarefa para escolher um horário.`,route:'estudos',project:program.project,studyProgramId:program.id,...(task?{task:task.id}:{}),read:false,dismissed:false,resolved:false,automatic:false,origin:'Agendador determinístico',reason:warning.code,createdAt:snapshot.serverTime};
    changes.push({op:'put',kind:'notification',id,expectedVersion:null,data});notifications++;
  }
  const counts={inspected:selected.length,created:result.tasks.length,notifications,skipped:result.skipped.length+paused.length},nextCursor=selected.at(-1)?.id||'';
  if(!changes.length)return{command:null,counts,cursor:nextCursor,today};
  changes.sort((a,b)=>(a.kind+':'+a.id).localeCompare(b.kind+':'+b.id));
  const operationId='study:'+today+':r'+snapshot.revision+':'+(await requestHash(changes)).slice(0,24);
  const command={operationId,baseRevision:snapshot.revision,scope:'pessoal',changes,finance:[],reason:'Próxima prática gerada pelas regras do programa'};
  const prepared=prepareCommand(snapshot.entities,command,{today});
  return{command,prepared,hash:await requestHash(command),counts,cursor:nextCursor,today};
}

/** Storage supplies service-only RPCs. No owner/date/operations come from the request. */
export async function runStudyScheduler(storage,{runId='',now=()=>Date.now()}={}){
  const started=now(),claim=await storage.claim(runId);
  if(claim.status!=='claimed')return{status:claim.status};
  let snapshot=claim.snapshot,counts={inspected:0,created:0,notifications:0,skipped:0},cursor=claim.cursor||'';
  try{
    for(let attempt=0;attempt<SCHEDULER_LIMITS.attempts;attempt++){
      if(now()-started>SCHEDULER_LIMITS.timeoutMs)fail('SCHEDULER_TIMEOUT');
      const plan=await buildStudyCommand(snapshot,{cursor:claim.cursor||''});counts=plan.counts;cursor=plan.cursor;
      if(!plan.command){await storage.finish(runId,'noop',counts,'',cursor);return{status:'noop',...counts};}
      try{
        let receipt;
        try{receipt=await storage.commit(runId,plan);}catch(error){if(error.code!=='NETWORK_UNCERTAIN')throw error;receipt=await storage.commit(runId,plan);}
        if(receipt?.operationId!==plan.command.operationId||!Number.isSafeInteger(receipt.revision))fail('INVALID_RECEIPT');
        await storage.finish(runId,'success',counts,'',cursor);return{status:'success',...counts,replayed:!!receipt.replayed};
      }catch(error){
        if(error.code!=='STALE_VERSION'||attempt===SCHEDULER_LIMITS.attempts-1)throw error;
        snapshot=await storage.refresh(runId);
      }
    }
  }catch(error){
    const allowed=new Set(['STALE_VERSION','NETWORK_UNCERTAIN','SCHEDULER_TIMEOUT','SCHEDULER_CAPACITY','INVALID_TIMEZONE','INVALID_CLOCK','INVALID_RECEIPT','FORBIDDEN','LEASE_EXPIRED','PROJECT_GOAL_WARNING','INVARIANT_VIOLATION']);
    const code=allowed.has(error.code)?error.code:'SCHEDULER_FAILED';
    try{await storage.finish(runId,'failed',counts,code,cursor);}catch{/* Lease expiry and the next cron recover an unreachable finish. */}
    throw new CommandError(code,'Agendamento não concluído; a próxima execução pode retentar.',503);
  }
}
