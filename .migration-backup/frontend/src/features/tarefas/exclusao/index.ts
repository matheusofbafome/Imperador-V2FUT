import {ApiFailure} from '../../../api';
import type {LifecycleTarget,LifecyclePreview,LifecycleRequest,LifecycleTransport} from './types';
type Bag=Record<string,any>;
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const labels:Record<string,string>={project:'Projetos',task:'Tarefas',project_section:'Etapas',milestone:'Marcos',project_relation:'Relações entre projetos',project_event:'Histórico do projeto',study_subject:'Matérias',study_log:'Sessões realizadas',study_program:'Programas de estudo',study_schedule:'Cronogramas',study_plan:'Práticas planejadas',study_review:'Revisões de estudo',study_material:'Materiais',followup:'Acompanhamentos',calendar_event:'Eventos',calendar_block:'Blocos de agenda',time_block:'Blocos de agenda',notification:'Avisos',source:'Fontes',routine:'Rotinas',routine_occurrence:'Ocorrências de rotina',finance_account:'Contas',finance_obligation:'Lançamentos financeiros',finance_series:'Séries financeiras',finance_transaction:'Movimentos financeiros',finance_operation:'Operações financeiras',day_context:'Contexto do dia'};
const effects:Record<string,string>={archive:'Arquivar',delete:'Remover do aplicativo',unlink:'Retirar vínculos',preserve:'Preservar',pause:'Pausar'};
const boundary=(value:string)=>value==='profissional'?'profissional':'pessoal';
function validPreview(p:LifecyclePreview,t:LifecycleTarget){
 if(t.action==='delete'&&p?.dependents?.length)return false;
 return !!p&&p.action===t.action&&p.kind===t.kind&&p.id===t.id&&p.scope===t.scope&&typeof p.title==='string'&&Number.isSafeInteger(p.baseRevision)&&p.baseRevision>=0&&Number.isSafeInteger(p.targetVersion)&&p.targetVersion>0&&/^[a-f0-9]{64}$/i.test(p.previewHash)&&Array.isArray(p.counts)&&p.counts.every(c=>typeof c.kind==='string'&&Object.hasOwn(effects,c.action)&&Number.isSafeInteger(c.count)&&c.count>=0)&&Array.isArray(p.dependents)&&p.dependents.every(d=>typeof d.relationId==='string'&&typeof d.projectId==='string'&&typeof d.name==='string'&&typeof d.relationType==='string')&&new Set(p.dependents.map(d=>d.relationId)).size===p.dependents.length&&Array.isArray(p.warnings)&&p.warnings.every(s=>typeof s==='string')&&Array.isArray(p.blockers)&&p.blockers.every(s=>typeof s==='string');
}
export function mountArchiveLifecycle(ctx:Bag,bridge:Bag,transport:LifecycleTransport,logoUrl=''){
 let target:LifecycleTarget|undefined,preview:LifecyclePreview|undefined,request:LifecycleRequest|undefined,error='',busy=false,uncertain=false,generation=0;
 const {state,projects,escape:safe,showDialog,closeDialog,button}=ctx;
 const matchesScope=()=>target?.scope===boundary(state.scope);
 const current=()=>target?.kind==='project'?projects.find((p:Bag)=>p.id===target?.id):state.tasks.find((t:Bag)=>t.id===target?.id);
 const archived=(row:Bag)=>!!(row?.archived||row?.archived_at);
 const visible=()=>!!document.querySelector('dialog[open] [data-lifecycle-dialog]');
 const notify=(s:string)=>ctx.notify(s);
 function recoveryNotice(){
  document.querySelector('[data-lifecycle-recovery]')?.remove();
  const main=document.getElementById('main')||document.querySelector('main');
  if(!main||!uncertain||!matchesScope())return;
  const banner=document.createElement('div');banner.dataset.lifecycleRecovery='';banner.className='notice';
  banner.innerHTML=`<p>Uma operação de arquivo ou exclusão aguarda confirmação. Confira o mesmo pedido para recuperar o resultado.</p>${button('Conferir operação pendente','lifecycle-recover')}`;main.prepend(banner);
 }
 function guard(){if(bridge.paused||state.demoState==='offline'){notify('Reconecte e aguarde a gravação atual antes de continuar.');return false;}if(state.activeFocus){notify('Conclua ou guarde a medição antes de alterar este projeto ou tarefa.');return false;}return true;}
 function body(){
  const isDelete=target?.action==='delete';
  const intro=isDelete?'Esta exclusão remove o item e os registros indicados abaixo do aplicativo. Não haverá restauração pela interface. Históricos preservados, recibos e backups não são apagados por esta ação.':'Arquivar este projeto também arquiva suas tarefas. Outros projetos conservam seus estados. Restaurar o projeto depois não restaura as tarefas automaticamente.';
  const counts=preview?.counts.filter(c=>c.count>0)||[];
  return `<div data-lifecycle-dialog><p><strong>${safe(preview?.title||'Revisando impacto…')}</strong></p><p>${intro}</p>${busy?'<p role="status">Consultando o impacto confirmado…</p>':''}${preview?`<table><caption>Impacto da operação</caption><thead><tr><th>Ação</th><th>Registros</th><th>Quantidade</th></tr></thead><tbody>${counts.map(c=>`<tr><td>${safe(effects[c.action])}</td><td>${safe(labels[c.kind]||'Outros registros vinculados')}</td><td>${c.count}</td></tr>`).join('')}</tbody></table>${preview.dependents.length?`<section><h3>${logoUrl?`<img src="${safe(logoUrl)}" alt="" width="24" height="24"> `:''}Atena · impacto nos projetos dependentes</h3><p>Esta revisão usa os vínculos salvos. Escolha o que fazer com cada dependência; nenhum projeto será concluído ou arquivado automaticamente.</p>${preview.dependents.map((d,i)=>`<fieldset><legend>${safe(d.name)}</legend><label class="checkbox-line"><input type="radio" name="lifecycle-relation-${i}" data-lifecycle-relation="${safe(d.relationId)}" value="keep"${request?.decisions.find(x=>x.relationId===d.relationId)?.choice==='keep'?' checked':''}${uncertain?' disabled':''}>Manter vínculo pendente com o projeto arquivado</label><label class="checkbox-line"><input type="radio" name="lifecycle-relation-${i}" data-lifecycle-relation="${safe(d.relationId)}" value="unlink"${request?.decisions.find(x=>x.relationId===d.relationId)?.choice==='unlink'?' checked':''}${uncertain?' disabled':''}>Desvincular; preservar o outro projeto</label></fieldset>`).join('')}</section>`:''}${preview.warnings.length?`<ul>${preview.warnings.map(w=>`<li>${safe(w)}</li>`).join('')}</ul>`:''}${preview.blockers.length?`<div role="alert"><p>A operação precisa aguardar:</p><ul>${preview.blockers.map(w=>`<li>${safe(w)}</li>`).join('')}</ul></div>`:''}`:''}<p data-lifecycle-error class="form-error" role="alert">${safe(error)}</p><div class="dialog-actions">${button('Fechar','close-dialog')}${!busy&&!preview&&!uncertain?button('Rever impacto','lifecycle-preview'):''}${!busy&&preview&&!preview.blockers.length?button(uncertain?'Conferir mesma operação':isDelete?'Confirmar exclusão':'Confirmar arquivamento','lifecycle-apply',true):''}</div></div>`;
 }
 function paint(){if(matchesScope())showDialog(target?.action==='delete'?'Excluir do aplicativo':'Arquivar projeto',body());}
 async function requestPreview(){
  if(!target||busy||uncertain||!matchesScope()||!guard())return;
  const row=current();if(!row||boundary(row.ambito||row.area)!==target.scope){notify('Registro indisponível neste contexto.');return;}
  if(target.action==='delete'&&!archived(row)){notify('Arquive o item antes de excluir.');return;}
  const token=++generation,wanted=clone(target);preview=undefined;request=undefined;error='';busy=true;paint();
  try{const p=await transport.preview(wanted);if(token!==generation||!matchesScope())return;if(!validPreview(p,wanted))throw Error('O servidor não retornou uma prévia válida.');preview=clone(p);}
  catch(cause){if(token===generation&&matchesScope())error=cause instanceof ApiFailure?cause.message:'Não foi possível revisar o impacto. Tente novamente.';}
  finally{if(token===generation){busy=false;if(visible()&&matchesScope())paint();}}
 }
 async function open(action:LifecycleTarget['action'],kind:LifecycleTarget['kind'],id:string){
  if(busy)return;
  if(uncertain&&request){if(request.scope!==boundary(state.scope)){notify('Confira a operação pendente no âmbito em que ela foi iniciada.');return;}if(request.kind!==kind||request.id!==id||request.action!==action){notify('Confira a operação pendente antes de iniciar outra.');paint();return;}paint();return;}
  if(!guard())return;target={action,kind,id,scope:boundary(state.scope)};await requestPreview();
 }
 async function apply(){
  if(!preview||!target||busy||!matchesScope()||preview.blockers.length||!guard())return;
  if(!uncertain){
   const decisions=preview.dependents.map(d=>({relationId:d.relationId,choice:[...document.querySelectorAll<HTMLInputElement>('[data-lifecycle-relation]')].find(input=>input.dataset.lifecycleRelation===d.relationId&&input.checked)?.value}));
   if(decisions.some(d=>d.choice!=='keep'&&d.choice!=='unlink')){error='Escolha manter pendente ou desvincular para cada projeto dependente.';const slot=document.querySelector('[data-lifecycle-error]');if(slot)slot.textContent=error;return;}
   request={...clone(target),baseRevision:preview.baseRevision,previewHash:preview.previewHash,targetVersion:preview.targetVersion,operationId:crypto.randomUUID(),decisions:decisions as LifecycleRequest['decisions']};
  }
  const submitted=clone(request!),token=generation;closeDialog();busy=true;error='';let started=false,received=false;
  try{
   const outcome=await bridge.runServerAction(async()=>{started=true;try{const result=await transport.apply(submitted);if(!result||result.operationId!==submitted.operationId||!Number.isSafeInteger(result.revision)||!Array.isArray(result.entities)||typeof result.replayed!=='boolean')throw new ApiFailure('NETWORK','A resposta não pôde ser confirmada.',0);received=true;uncertain=true;return result;}catch(cause){if(cause instanceof ApiFailure&&cause.code!=='NETWORK'&&cause.status<500){uncertain=false;error=cause.message;if(['STALE_VERSION','ARCHIVE_REQUIRED','INVALID_COMMAND','ACTIVE_FOCUS'].includes(cause.code)){preview=undefined;request=undefined;error+=' Reveja o impacto antes de tentar novamente.';}}else{uncertain=true;error='A resposta não foi confirmada. Confira a mesma operação antes de iniciar outra.';}throw cause;}},target.action==='delete'?'Exclusão confirmada. Os registros preservados continuam disponíveis.':'Projeto e tarefas arquivados. As escolhas sobre dependências foram preservadas.');
   if(outcome?.confirmed){uncertain=false;preview=undefined;request=undefined;target=undefined;return;}
   if(received){uncertain=true;error='O servidor recebeu a operação, mas a atualização não foi confirmada. Confira a mesma operação para recuperar o recibo.';}
   if(!started)error='Conclua a edição ou medição aberta e tente novamente. Nenhum pedido foi enviado.';
  }finally{if(token===generation){busy=false;recoveryNotice();if(matchesScope()&&!document.querySelector('dialog[open]'))paint();}}
 }
 ctx.actions['lifecycle-preview']=()=>void requestPreview();ctx.actions['lifecycle-apply']=()=>void apply();ctx.actions['lifecycle-recover']=()=>{if(uncertain&&matchesScope()&&!busy&&!document.querySelector('dialog[open]'))paint();};ctx.mutationActions.add('lifecycle-apply');
 ctx.renderHooks.push(()=>{if(target&&!matchesScope()){if(visible())closeDialog();if(!uncertain&&!busy){generation++;target=undefined;preview=undefined;request=undefined;}}recoveryNotice();});
 const plugin={open};ctx.plugins.lifecycle=plugin;return plugin;
}
