// Shared deterministic rules. This file is copied byte-for-byte to frontend and Edge.
export const stable=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const copy=value=>JSON.parse(JSON.stringify(value));
const personal=x=>x&&x.area!=='profissional'&&x.ambito!=='profissional';
const archived=x=>!!(x?.archived||x?.archived_at||x?.deleted);
const open=t=>!!t&&!archived(t)&&!t.done&&!['concluida','cancelada'].includes(t.status);
const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
const nextDay=value=>new Date(Date.parse(value+'T12:00:00Z')+86400000).toISOString().slice(0,10);
const monthValid=value=>typeof value==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(value)&&Number(value.slice(0,4))>=1000;
const yearValid=value=>typeof value==='string'&&/^[1-9]\d{3}$/.test(value);
export function goalBoundary(project){
  if(!project)return null;
  const explicit=project.targetPrecision||'',present=[project.targetDate,project.targetMonth,project.targetYear].filter(Boolean);
  if(!present.length){if(explicit&&!['day','month','year'].includes(explicit))throw Error('Precisão de meta inválida.');return null;}
  if(present.length>1)throw Error('Escolha uma única precisão para a meta.');
  const precision=explicit||(project.targetMonth?'month':project.targetYear?'year':'day');
  if(precision==='day'&&validDate(project.targetDate)&&!project.targetMonth&&!project.targetYear)return{precision,value:project.targetDate,date:project.targetDate,label:project.targetDate};
  if(precision==='month'&&monthValid(project.targetMonth)&&!project.targetDate&&!project.targetYear){const [year,month]=project.targetMonth.split('-').map(Number),last=new Date(Date.UTC(year,month,0)).getUTCDate();return{precision,value:project.targetMonth,date:project.targetMonth+'-'+last,label:project.targetMonth+' (mês)'};}
  if(precision==='year'&&yearValid(String(project.targetYear))&&!project.targetDate&&!project.targetMonth)return{precision,value:String(project.targetYear),date:project.targetYear+'-12-31',label:project.targetYear+' (ano)'};
  throw Error('Meta inválida: use dia, mês/ano ou ano, sem combinar precisões.');
}
export function goalVersion(project){const goal=goalBoundary(project);return 'goal-v1:'+stable({projectId:project?.id||'',precision:goal?.precision||'',value:goal?.value||''});}
export function goalRecordVersion(record,{kind='task'}={}){return 'record-v1:'+stable({id:record?.id||'',kind,project:record?.project||'',date:kind==='task'||kind==='milestone'?record?.date||'':'',dueType:kind==='task'?record?.dueType||'meta':'',plannedDate:kind==='task'?record?.plannedDate||'':'',endDate:kind==='study_program'?record?.endDate||'':'',startDate:kind==='study_program'?record?.startDate||'':''});}
export const goalTaskVersion=task=>goalRecordVersion(task);
export function goalFingerprint(project,record,{kind='task'}={}){return stable({projectVersion:goalVersion(project),recordVersion:goalRecordVersion(record,{kind})});}
export function goalWarnings(project,record,{kind='task'}={}){
  const goal=goalBoundary(project);if(!goal||!record||archived(record))return[];
  const fields=kind==='task'?['date','plannedDate']:kind==='milestone'?['date']:kind==='study_program'?['endDate']:[];
  return fields.filter(field=>record[field]&&validDate(record[field])&&record[field]>goal.date).map(field=>({code:'OUTSIDE_PROJECT_GOAL',kind,id:record.id,projectId:project.id,field,value:record[field],boundary:goal.date,goalPrecision:goal.precision,goalValue:goal.value,fingerprint:goalFingerprint(project,record,{kind}),message:`${field==='plannedDate'?'O dia planejado':field==='endDate'?'O fim do programa':kind==='milestone'?'O marco':record.dueType==='prazo'?'O prazo':'A meta da tarefa'} (${record[field]}) ultrapassa a meta do projeto (${goal.label}). Revise ou registre uma exceção.`}));
}
export function confirmGoalException(project,record,{kind='task',reason,now=new Date().toISOString()}={}){
  if(typeof reason!=='string'||!reason.trim()||reason.trim().length>300)throw Error('Registre um motivo de até 300 caracteres para continuar fora da meta.');
  if(!Number.isFinite(Date.parse(now)))throw Error('Instante de confirmação inválido.');
  const recordVersion=goalRecordVersion(record,{kind});return{confirmed:true,kind,projectId:project.id,projectVersion:goalVersion(project),recordVersion,...(kind==='task'?{taskVersion:recordVersion}:{}),fingerprint:goalFingerprint(project,record,{kind}),reason:reason.trim(),confirmedAt:now};
}
export function hasGoalException(project,record,{kind='task'}={}){const e=record?.goalException;return !!e&&e.confirmed===true&&e.kind===kind&&e.projectId===project?.id&&e.projectVersion===goalVersion(project)&&e.recordVersion===goalRecordVersion(record,{kind})&&e.fingerprint===goalFingerprint(project,record,{kind})&&typeof e.reason==='string'&&e.reason.trim().length>0&&e.reason.length<=300&&Number.isFinite(Date.parse(e.confirmedAt));}
export function reviewProjectGoal(project,model,{today}={}){
  const goal=goalBoundary(project),issues=[];if(!goal)return issues;
  if(validDate(today)&&goal.date<today&&project.lifecycle!=='concluido'&&!archived(project))issues.push({code:'PROJECT_GOAL_PAST',kind:'project',id:project.id,projectId:project.id,message:'O período da meta terminou e o projeto continua aberto. Revise a meta e as próximas ações; isso não comprova inviabilidade.'});
  for(const [kind,collection]of[['task',model.tasks||[]],['milestone',model.milestones||[]],['study_program',model.studyPrograms||[]]])for(const r of collection.filter(x=>x.project===project.id&&!archived(x))){
    issues.push(...goalWarnings(project,r,{kind}).map(w=>({...w,acknowledged:hasGoalException(project,r,{kind})})));
    if(validDate(today)&&r.date&&r.date<today&&!r.done&&(kind!=='task'||open(r)))issues.push({code:'STEP_DATE_PAST',kind,id:r.id,projectId:project.id,field:'date',value:r.date,message:kind==='task'?(r.dueType==='prazo'?'O prazo registrado desta ação passou e ela continua aberta. Confira a situação e seu efeito no projeto.':'A meta desta ação passou. Confira o que ainda faz sentido planejar.'):'Uma data registrada passou e o item continua aberto. Confira a situação e seu efeito no projeto.'});
    if(kind==='task'&&open(r)&&validDate(today)&&validDate(r.plannedDate)&&r.plannedDate<today)issues.push({code:'EXECUTION_DATE_PAST',kind,id:r.id,projectId:project.id,field:'plannedDate',value:r.plannedDate,message:`O dia planejado para executar esta ação (${r.plannedDate}) passou e ela continua aberta. Revise a execução; isso não altera o prazo nem a meta do projeto.`});
  }
  return issues;
}
export function validateStudyProgram(program,model={}){
  if(!program||typeof program.id!=='string'||!program.id||program.id.length>130||!personal(program))throw Error('Programa de estudo pessoal inválido.');
  if(typeof program.title!=='string'||!program.title.trim()||program.title.length>160)throw Error('Dê um título ao programa de estudo.');
  if(!validDate(program.startDate)||program.endDate&&!validDate(program.endDate)||program.endDate&&program.endDate<program.startDate)throw Error('Confira início e fim do programa.');
  if(!Array.isArray(program.days)||!program.days.length||program.days.length>7||program.days.some(d=>!Number.isInteger(d)||d<0||d>6)||new Set(program.days).size!==program.days.length)throw Error('Escolha dias da semana sem repetição.');
  if(!Number.isInteger(program.minutes)||program.minutes<1||program.minutes>1440)throw Error('Informe minutos entre 1 e 1440.');
  if(program.time&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(program.time)||timeMinutes(program.time)+program.minutes>1440))throw Error('Horário de estudo inválido.');
  if(program.status&&!['active','paused','completed','cancelled'].includes(program.status))throw Error('Estado do programa inválido.');
  const subject=(model.disciplines||[]).find(s=>s.id===program.subject),project=(model.projects||[]).find(p=>p.id===program.project);
  if(!subject||!personal(subject)||!project||!personal(project))throw Error('Vincule matéria e projeto pessoais existentes.');
  if(program.section&&!(model.projectSections||[]).some(s=>s.id===program.section&&s.project===program.project))throw Error('A etapa precisa pertencer ao projeto.');
  const linked=Array.isArray(subject.projectIds)?subject.projectIds:subject.project?[subject.project]:[];if(linked.length&&!linked.includes(project.id))throw Error('A matéria precisa estar vinculada ao projeto do programa.');
  if(program.targetLevel!==undefined&&(typeof program.targetLevel!=='string'||program.targetLevel.length>120))throw Error('Objetivo de nível inválido.');
  return program;
}
export function studyProgramDates(program,from,{limit=14}={}){
  if(!validDate(from)||!validDate(program.startDate)||!Array.isArray(program.days)||!program.days.length||!Number.isInteger(limit)||limit<1||limit>120)throw Error('Período de estudo inválido.');
  const dates=[];let day=from>program.startDate?from:program.startDate;
  for(let i=0;i<Math.min(limit*7+7,850);i++,day=nextDay(day)){if(program.endDate&&day>program.endDate)break;if(program.days.includes(new Date(day+'T12:00:00Z').getUTCDay()))dates.push(day);if(dates.length>=limit)break;}
  return dates;
}
const timeMinutes=t=>{if(typeof t!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))return null;const[h,m]=t.split(':').map(Number);return h*60+m;};
export function studyReservations(model,day,{excludeProgramIds=[]}={}){
  if(!validDate(day))return[];const tasks=model.tasks||[];
  return(model.studyPrograms||[]).filter(p=>personal(p)&&!archived(p)&&p.active!==false&&(!p.status||p.status==='active')&&!excludeProgramIds.includes(p.id)&&p.time&&p.startDate<=day&&(!p.endDate||day<=p.endDate)&&p.days?.includes(new Date(day+'T12:00:00Z').getUTCDay())).filter(p=>!tasks.some(t=>t.studyProgramId===p.id&&t.studyOccurrenceDate===day)).map(p=>({kind:'study_program',id:p.id,title:p.title,start:timeMinutes(p.time),end:timeMinutes(p.time)+p.minutes,time:p.time,minutes:p.minutes,date:day,project:p.project,subject:p.subject,projected:true}));
}
export function studyScheduleWarnings(program,model,day){
  if(!program.time)return[];const start=timeMinutes(program.time),end=start+program.minutes,busy=[];
  const add=(kind,id,title,time,minutes)=>{const s=timeMinutes(time);if(s!==null&&minutes>0)busy.push({kind,id,title,start:s,end:s+minutes});};
  for(const t of model.tasks||[])if(personal(t)&&open(t)&&t.plannedDate===day&&t.studyProgramId!==program.id)add('task',t.id,t.title,t.plannedTime,t.estimate);
  for(const p of model.studyPlans||[])if(personal(p)&&!archived(p)&&!p.cancelled&&p.date===day&&p.studyProgramId!==program.id)add('study_plan',p.id,p.topic||'Estudo',p.time,p.minutes);
  for(const b of model.dayBlocks||[])if(personal(b)&&!archived(b)&&!b.cancelled&&b.date===day)add('day_block',b.id,b.title,b.time,b.minutes);
  for(const o of model.routineOccurrences||[])if(personal(o)&&!archived(o)&&!o.cancelled&&o.status!=='skipped'&&o.date===day){const h=(model.habits||[]).find(x=>x.id===o.habit);add('routine',o.id,h?.title||'Rotina',o.time,o.minutes??h?.minutes??10);}
  for(const h of model.habits||[])if(personal(h)&&!archived(h)&&h.active!==false&&h.days?.includes(new Date(day+'T12:00:00Z').getUTCDay())&&!(model.routineOccurrences||[]).some(o=>o.habit===h.id&&(o.originalDate||o.date)===day))add('routine',h.id,h.title,h.time,h.minutes||10);
  busy.push(...studyReservations(model,day,{excludeProgramIds:[program.id]}));
  return busy.filter(slot=>start<slot.end&&end>slot.start).map(slot=>({code:'STUDY_SCHEDULE_CONFLICT',programId:program.id,date:day,conflictKind:slot.kind,conflictId:slot.id,message:`O horário de ${program.title} coincide com ${slot.title}. A tarefa fica sem horário até você revisar.`}));
}
export function generateStudyTasks(model,{today,scope='pessoal',programIds,seedNext=false}={}){
  if(!validDate(today))throw Error('Dia de referência inválido.');const result={tasks:[],programUpdates:[],skipped:[],warnings:[]};if(scope!=='pessoal'&&scope!=='estudos')return result;
  const allTasks=[...(model.tasks||[])];
  for(const program of(model.studyPrograms||[]).filter(p=>!programIds||programIds.includes(p.id))){
    validateStudyProgram(program,model);if(archived(program)||program.active===false||program.status&&program.status!=='active'){result.skipped.push({programId:program.id,reason:'paused_or_closed'});continue;}
    const project=model.projects.find(p=>p.id===program.project),subject=model.disciplines.find(s=>s.id===program.subject);if(archived(project)||project.lifecycle==='concluido'||project.lifecycle==='pausado'||archived(subject)){result.skipped.push({programId:program.id,reason:'source_not_active'});continue;}
    const current=allTasks.find(t=>t.studyProgramId===program.id&&open(t));if(current){result.skipped.push({programId:program.id,reason:'open_task',taskId:current.id});continue;}
    const date=seedNext?studyProgramDates(program,today,{limit:1})[0]:today;
    if(!date||date<program.startDate||program.endDate&&date>program.endDate||!program.days.includes(new Date(date+'T12:00:00Z').getUTCDay())){result.skipped.push({programId:program.id,reason:'not_due'});continue;}
    if(program.lastGeneratedDate===date||allTasks.some(t=>t.studyProgramId===program.id&&t.studyOccurrenceDate===date)){result.skipped.push({programId:program.id,reason:'already_generated'});continue;}
    const task={id:program.id+':task:'+date,title:program.title,description:program.targetLevel?'Prática para a meta declarada: '+program.targetLevel+'. A tarefa não comprova domínio ou certificação.':'Prática planejada pelo programa de estudo.',area:'estudos',project:program.project,section:program.section||'',studySubjectId:program.subject,studyProgramId:program.id,studyOccurrenceDate:date,status:'a_fazer',priority:'nenhuma',date:'',dueType:'meta',dueTime:'',plannedDate:date,plannedTime:program.time||'',estimate:program.minutes,planningFlexible:false,done:false,dependsOn:[],labels:[],checklist:[],origin:'Programa de estudo',source:{type:'study_program',id:program.id,reason:'Ocorrência gradual nos dias escolhidos'}};
    const goalIssues=goalWarnings(project,task);if(goalIssues.length){if(program.endDate&&date<=program.endDate&&hasGoalException(project,program,{kind:'study_program'}))task.goalException=confirmGoalException(project,task,{reason:program.goalException.reason,now:program.goalException.confirmedAt});else{result.warnings.push(...goalIssues);if(!seedNext){result.skipped.push({programId:program.id,reason:'goal_exception_required'});continue;}}}
    const conflicts=studyScheduleWarnings(program,{...model,tasks:allTasks},date);if(conflicts.length){task.plannedTime='';result.warnings.push(...conflicts);}
    result.tasks.push(task);allTasks.push(task);result.programUpdates.push({id:program.id,activeTaskId:task.id,lastGeneratedDate:date});
  }
  return result;
}
