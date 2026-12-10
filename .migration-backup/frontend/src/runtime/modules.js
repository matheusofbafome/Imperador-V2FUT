'use strict';
window.GNInstall=function(ctx){
 const {state,projects,TODAY,inScope,scopedTasks,projectFor}=ctx;
 const D=window.GNFinanceDomain;
 const financeObligations=()=>state.finance.obligations.filter(o=>inScope(o)&&!o.archived);
  function allCalendarEvents(){
    const events=[];scopedTasks().filter(t=>!t.archived&&!t.archived_at&&t.status!=='cancelada').forEach(t=>{if(t.date)events.push({id:'taskdue:'+t.id,kind:'task',entity:t.id,date:t.date,time:'',title:t.title,tag:t.dueType==='prazo'?'Prazo confirmado':'Meta pessoal',icon:'task',done:t.done});if(t.plannedDate)events.push({id:'taskplan:'+t.id,kind:'task',entity:t.id,date:t.plannedDate,time:t.plannedTime||'',title:t.title,tag:t.plannedTime?'Execução':'Dia planejado',icon:'task',done:t.done});});
    state.milestones.filter(m=>inScope(projectFor(m.project))).forEach(m=>{if(m.date)events.push({id:'milestone:'+m.id,kind:'milestone',entity:m.id,date:m.date,time:'',title:m.title,tag:'Marco',icon:'folder',done:m.done});});
    financeObligations().forEach(o=>events.push({id:'obligation:'+o.id,kind:'obligation',entity:o.id,date:o.dueDate,time:'',title:o.title,tag:o.direction==='pay'?'A pagar':'A receber',icon:'money',done:D.remaining(state.finance,o)===0}));
    if(state.scope!=='profissional'){
      state.studyPlans.filter(p=>!p.cancelled).forEach(p=>events.push({id:'study:'+p.id,kind:'study',entity:p.id,date:p.date,time:p.time,minutes:p.minutes,title:p.topic,tag:'Estudo planejado',icon:'study',done:state.studyLogs.some(l=>l.plan===p.id)}));
      state.reviews.filter(r=>!r.archived&&!r.closed&&!r.done).forEach(r=>events.push({id:'review:'+r.id,kind:'review',entity:r.id,date:r.date,time:'',title:r.title,tag:'Revisão',icon:'book',done:false}));
      if(state.scope!=='estudos')state.routineOccurrences.filter(o=>!o.cancelled).forEach(o=>events.push({id:'routine:'+o.id,kind:'routine',entity:o.id,date:o.date,time:o.time,minutes:o.minutes??state.habits.find(h=>h.id===o.habit)?.minutes??10,title:state.habits.find(h=>h.id===o.habit)?.title||'Rotina',tag:o.status==='skipped'?'Rotina pulada':'Rotina',icon:'sun',done:o.status==='done'}));
    }
    return events;
  }
return {pages:{},renderSidebar:()=>{},newTask:()=>{},taskDetail:()=>{},toggleTask:()=>{},snapshot:()=>({calendarEvents:allCalendarEvents()})};
};
