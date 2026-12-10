import * as Context from '../domain/context.mjs';
window.GNContext=Context;
// One form presentation for all project-goal checks. Preview never mutates records.
window.GNGoalFeedback=function({form,slot,records,escape:safe,title='Estas datas ultrapassam a meta'}){
  const pending=records.flatMap(item=>{
    const warnings=Context.goalWarnings(item.project,item.record,{kind:item.kind});
    return warnings.length&&!Context.hasGoalException(item.project,item.record,{kind:item.kind})?[{...item,warnings}]:[];
  });
  const reason=form.elements.namedItem('goalReason')?.value??form.dataset.goalReason??'';
  form.dataset.goalReason=reason;
  if(!pending.length){slot.replaceChildren();delete form.dataset.goalFingerprint;return {pending,acknowledged:false,reason};}
  const fingerprint=JSON.stringify(pending.map(item=>Context.goalFingerprint(item.project,item.record,{kind:item.kind})));
  const unchanged=form.dataset.goalFingerprint===fingerprint&&!!slot.querySelector('[name=goalAcknowledge]');
  const acknowledged=unchanged&&!!form.elements.namedItem('goalAcknowledge')?.checked;
  if(!unchanged){
    form.dataset.goalFingerprint=fingerprint;
    slot.innerHTML=`<section class="ts-goal-confirm" role="alert"><h3>${safe(title)}</h3>${pending.flatMap(item=>item.warnings).map(w=>`<p>${safe(w.message)}</p>`).join('')}<label class="form-field">Motivo para manter a exceção<textarea name="goalReason" maxlength="300" rows="2">${safe(reason)}</textarea></label><label class="checkbox-line"><input name="goalAcknowledge" type="checkbox">Manter estas datas como exceção</label><p class="small muted">Ajuste as datas ou confirme a exceção antes de salvar. Alterar a data ou a meta exige confirmar novamente.</p></section>`;
  }
  return {pending,acknowledged,reason};
};
const planner=window.GNPlanningDomain,baseBusy=planner.busySlots;
planner.busySlots=function(model,day,scope,excludeTaskIds=[],options={}){
  const slots=baseBusy(model,day,scope,excludeTaskIds,options);
  return scope==='profissional'?slots:[...slots,...Context.studyReservations(model,day,{excludeProgramIds:options.excludeProgramIds||[]})];
};
