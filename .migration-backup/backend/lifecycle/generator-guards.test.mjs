import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCommand,prepareLifecycleCommand} from '../supabase/functions/_shared/validation.mjs';

const today='2026-11-26';
const row=(kind,id,data={},scope='pessoal')=>({kind,id,scope,area:scope,version:1,deleted:false,data:{id,area:scope,...data}});
const project=(id='p',archived=true)=>row('project',id,{name:'Projeto fictício',goal:'Resultado verificável',lifecycle:'ativo',archived});
const subject=row('study_subject','subject',{name:'Matéria fictícia',projectIds:[]});
const make=(kind,extra={})=>row(kind,'generator',kind==='followup'?{title:'Acompanhar',project:'p',intervalDays:3,nextCheckDate:today,status:'paused',...extra}:{title:'Estudar',project:'p',subject:'subject',startDate:today,days:[4],minutes:25,status:'paused',active:false,...extra});
const put=(r,data=r.data)=>({op:'put',kind:r.kind,id:r.id,expectedVersion:r.version,data});
const command=changes=>({operationId:'guard-test',baseRevision:0,scope:'pessoal',changes});

for(const kind of ['study_program','followup']) {
  test(kind+': new, resumed and relinked generators cannot activate under an archived project',()=>{
    const paused=make(kind),active={...paused.data,status:'active',...(kind==='study_program'?{active:true}:{})};
    const rows=[project(),subject,paused];
    assert.throws(()=>prepareCommand(rows,command([put(paused,active)]),{today}),/Restaure o projeto antes de ativar/);
    assert.throws(()=>prepareCommand(rows.slice(0,2),command([{...put(paused,active),expectedVersion:null}]),{today}),/Restaure o projeto antes de ativar/);
    const other={...paused,data:{...active,project:'other'}};
    assert.throws(()=>prepareCommand([project(),project('other',false),subject,other],command([put(other,active)]),{today}),/Restaure o projeto antes de ativar/);
    // Resuming only the active flag also counts as activation for study programs.
    if(kind==='study_program') {
      const dormant=make(kind,{status:'active',active:false});
      assert.throws(()=>prepareCommand([project(),subject,dormant],command([put(dormant,{...dormant.data,active:true})]),{today}),/Restaure o projeto antes de ativar/);
    }
  });

  test(kind+': unchanged legacy active rows do not block independent work, and pausing stays allowed',()=>{
    const active=make(kind,{status:'active',...(kind==='study_program'?{active:true}:{})}),other=project('other',false),rows=[project(),other,subject,active];
    const result=prepareCommand(rows,command([put(other,{...other.data,name:'Nome revisto'})]),{today});
    assert.equal(result.projected.find(r=>r.id==='generator').data.status,'active');
    assert.doesNotThrow(()=>prepareCommand(rows,command([put(active,{...active.data,status:'paused',...(kind==='study_program'?{active:false}:{})})]),{today}));
    // Editing a stopped generator does not resume it.
    const paused=make(kind);
    assert.doesNotThrow(()=>prepareCommand([project(),subject,paused],command([put(paused,{...paused.data,title:'Título revisto'})]),{today}));
  });

  test(kind+': restoring the project allows an explicit resume, but archive must pause active generators',()=>{
    const p=project(),paused=make(kind),activeData={...paused.data,status:'active',...(kind==='study_program'?{active:true}:{})};
    const result=prepareCommand([p,subject,paused],command([put(p,{...p.data,archived:false}),put(paused,activeData)]),{today});
    assert.equal(result.projected.find(r=>r.id==='generator').data.status,'active');
    const live=project('p',false),active={...paused,data:activeData};
    assert.throws(()=>prepareLifecycleCommand([live,subject,active],command([put(live,{...live.data,archived:true})]),{today,action:'archive',kind:'project',id:'p'}),/Restaure o projeto antes de ativar/);
  });
}
