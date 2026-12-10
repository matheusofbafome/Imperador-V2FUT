import { bootstrap, executeCommand, supabase, ApiFailure } from './api';
import { snapshot, diff, reconcileInPlace, hydrate } from './data/adapter';
import type { Bootstrap, Entity, Command, Receipt, Scope } from './data/types';
type Bag=Record<string,any>;
type Runtime={render:()=>void;refreshStatus?:()=>void;notify:(message:string,undo?:()=>void)=>void;context:Bag};
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
const keyOf=(e:{kind:string;id:string})=>`${e.kind}:${e.id}`;
const measurementChange=(c:Command)=>c.changes.some(e=>e.kind==='active_focus'||e.kind==='study_log'&&e.data?.source==='timer');
// This is an admission check, not a replacement for prepareCommand on the server.
// Traverse saved references conservatively; arbitrary prose is never executed.
function canRebaseMeasurement(command:Command,before:Map<string,Entity>,fresh:Bootstrap){
 if(command.scope!=='pessoal'||command.finance?.length||!measurementChange(command))return false;
 const next=new Map(fresh.entities.map(e=>[keyOf(e),e]));
 const same=(key:string)=>{const a=before.get(key),b=next.get(key);return (!a&&!b)||!!a&&!!b&&a.version===b.version&&a.deleted===b.deleted&&a.scope===b.scope&&a.area===b.area;};
 if(command.changes.some(c=>!same(keyOf(c))||(next.get(keyOf(c))?.version??null)!==c.expectedVersion))return false;
 const focuses=[...new Set([...before.values(),...next.values()].filter(e=>e.kind==='active_focus'&&!e.deleted).map(keyOf))];
 if(focuses.some(key=>!same(key)))return false;
 const byId=new Map<string,Set<string>>();
 for(const entity of [...before.values(),...next.values()]){if(!byId.has(entity.id))byId.set(entity.id,new Set());byId.get(entity.id)!.add(keyOf(entity));}
 const seen=new Set<string>(),queue:string[]=[];
 const collect=(v:unknown):void=>{if(typeof v==='string'){for(const key of byId.get(v)||[])if(!seen.has(key))queue.push(key);}else if(v&&typeof v==='object')for(const value of Object.values(v))collect(value);};
 for(const change of command.changes){collect(change.data);collect(before.get(keyOf(change))?.data);}
 while(queue.length){
  const key=queue.pop()!;if(seen.has(key))continue;seen.add(key);if(!same(key))return false;collect(before.get(key)?.data);
  // Prerequisites live in separate rows. Include their target projects transitively.
  if(key.startsWith('project:'))for(const relation of [...before.values(),...next.values()].filter(e=>e.kind==='project_relation'&&!e.deleted&&(key===`project:${e.data.from}`||key===`project:${e.data.to}`))){if(!same(keyOf(relation)))return false;collect(relation.data);}
 }
 // A finished copy of this exact measurement cannot be finalized a second time.
 const measured=[...before.values()].filter(e=>e.kind==='active_focus'&&!e.deleted).map(e=>e.data);
 if(fresh.entities.some(e=>e.kind==='study_log'&&!e.deleted&&!before.has(keyOf(e))&&e.data.source==='timer'&&measured.some(f=>f.startedAt!=null&&f.startedAt===e.data.startedAt&&f.subject===e.data.subject)))return false;
 return true;
}
export function createCoordinator(initial:Bootstrap,state:Bag,projects:Bag[],transport={execute:executeCommand,bootstrap}){
 let revision=initial.revision,versions=new Map<string,Entity>(initial.entities.map(e=>[`${e.kind}:${e.id}`,e]));
 let confirmed=initial.entities.filter(e=>!e.deleted).map(({id,kind,scope,area,data})=>({id,kind,scope,area,data:clone(data)}));
 let runtime:Runtime|undefined,ready=false,busy=false,scheduled=false,offline=!navigator.onLine,restoring=false;
 let refreshing=false,lastRefresh=0,activityVersion=0,dayChangePending='';
 type DiagnosticResult='updated'|'unchanged'|'deferred'|'unavailable';
 let diagnosticsInFlight:Promise<DiagnosticResult>|undefined,lastDiagnosticsAttempt=-Infinity;
 let diagnosticsNeeded=false;
 const rejectedAutomaticRevisions=new Map<Scope,number>();
 // A focus loaded from another page has no usable monotonic-clock origin here.
 // Pause its local view without turning hydration into a remote timer edit.
 const focusViews=new Map<string,{version:number;data:Bag}>();
 type Recovery={focus:Bag|null;logs:Bag[];draft:Record<string,string>;seconds:number;reason:string;command?:Command;exportRequested?:boolean};
 let recovery:Recovery|undefined;
 const dirtyForms=new Set<HTMLFormElement>();
 const announcedCommits=new Set<string>();
 const submissions=new Map<string,{scope:Scope;keys:Set<string>;before?:Map<string,string>}>();
 function trackSubmission(id:string){
  if(!id||!ready||busy||restoring)return;
  try{const before=new Map(snapshot(state,projects).map(row=>[keyOf(row),JSON.stringify(row)]));submissions.set(id,{scope:state.scope==='profissional'?'profissional':'pessoal',keys:new Set(),before});if(submissions.size>32)submissions.delete(submissions.keys().next().value!);}catch{/* No valid local snapshot means no save correlation. */}
 }
 function bindSubmission(id:string,after:ReturnType<typeof snapshot>,finished=false){
  const submission=submissions.get(id);if(!submission?.before)return;
  const next=new Map(after.map(row=>[keyOf(row),JSON.stringify(row)]));
  const keys=new Set([...submission.before.keys(),...next.keys()].filter(key=>submission.before!.get(key)!==next.get(key)));
  if(!keys.size){if(finished)submissions.delete(id);return;}
  for(const [old,value]of submissions)if(old!==id&&!value.before&&[...value.keys].some(key=>keys.has(key)))submissions.delete(old);
  submission.keys=keys;delete submission.before;
 }
 function finishSubmission(id:string){try{bindSubmission(id,snapshot(state,projects),true);}catch{submissions.delete(id);}}
 // Native events may run microtasks between capture and later DOM listeners.
 // Bind at the actual flush, after the domain mutation and before sending CAS;
 // an early check with no delta keeps the candidate until the final submit listener.

 let automaticPending=false;
 const scheduleInterval=window.setInterval.bind(window);
 state.capabilities=clone(initial.capabilities);
 state.intelligenceStatus=initial.intelligence?clone(initial.intelligence):undefined;
 let notices:Array<()=>void>=[];
 const status=(label:string)=>{const node=document.getElementById('save-status');if(node)node.textContent=label;};
 const setOffline=(value:boolean)=>{offline=value;state.demoState=value?'offline':'normal';status(value?'Sem conexão · consulta':'Conectado');};
 async function send(command:Command):Promise<Receipt>{
  const attempt=async()=>{const receipt=await transport.execute(command);if(!receipt||receipt.operationId!==command.operationId||!Number.isSafeInteger(receipt.revision)||receipt.revision<command.baseRevision||!Array.isArray(receipt.entities))throw new ApiFailure('NETWORK','A resposta da gravação não pôde ser confirmada.',0);return receipt;};
  try{return await attempt();}catch(error){if(error instanceof ApiFailure&&error.code==='NETWORK'&&navigator.onLine)return attempt();throw error;}
 }
 function rebuildConfirmed(){confirmed=[...versions.values()].filter(e=>!e.deleted).map(({id,kind,scope,area,data,version})=>({id,kind,scope,area,data:clone(focusViews.get(`${kind}:${id}`)?.version===version?focusViews.get(`${kind}:${id}`)!.data:data)}));const acknowledged=runtime?.context.plugins?.planning?.confirmDayContexts?.(confirmed)||[];for(const form of dirtyForms)if(form.id==='day-context-form'&&acknowledged.includes(form.dataset.scope))dirtyForms.delete(form);}
 function accept(receipt:Receipt,scope:Scope,automatic=false){
  revision=Math.max(revision,receipt.revision);for(const entity of receipt.entities){const key=keyOf(entity);if(!versions.has(key)||versions.get(key)!.version<=entity.version)versions.set(key,entity);}rebuildConfirmed();
  if(!announcedCommits.has(receipt.operationId)){
   announcedCommits.add(receipt.operationId);
   const changed=receipt.entities.map(({kind,id,version,deleted})=>({kind,id,version,deleted}));
   const interactions:Array<{id:string;changed:typeof changed}>=[];
   if(!automatic)for(const [id,submission]of submissions){const own=changed.filter(row=>submission.keys.has(keyOf(row)));if(submission.scope===scope&&own.length){interactions.push({id,changed:own});submissions.delete(id);}}
   window.dispatchEvent(new window.CustomEvent('gn:committed',{detail:{operationId:receipt.operationId,revision:receipt.revision,replayed:receipt.replayed,scope,automatic,interactions,changed}}));
  }
 }
 function adoptFresh(fresh:Bootstrap){revision=fresh.revision;versions=new Map(fresh.entities.map(e=>[keyOf(e),e]));rebuildConfirmed();state.capabilities=clone(fresh.capabilities);state.intelligenceStatus=fresh.intelligence?clone(fresh.intelligence):undefined;}
 function acceptFresh(fresh:Bootstrap){if(fresh.revision<revision)throw new ApiFailure('STALE_VERSION','A leitura recebida é anterior à gravação confirmada.',409);adoptFresh(fresh);const restored=hydrate(fresh,state._today),rows=snapshot(restored.state,restored.projects);for(const row of rows.filter(e=>e.kind==='active_focus'))focusViews.set(keyOf(row),{version:versions.get(keyOf(row))!.version,data:clone(row.data)});rebuildConfirmed();restoring=true;reconcileInPlace(state,projects,confirmed);restoring=false;}
 function pauseConfirmedView(){acceptFresh({schemaVersion:1,revision,serverTime:new Date().toISOString(),entities:[...versions.values()],capabilities:state.capabilities,intelligence:state.intelligenceStatus});}
 function captureMeasurement(command:Pick<Command,'changes'>|undefined,reason:string):Recovery|undefined{
  const logs=(command?.changes||[]).filter(c=>c.op==='put'&&c.kind==='study_log'&&c.data?.source==='timer').map(c=>clone(c.data!));
  const original=state.activeFocus||[...versions.values()].find(e=>e.kind==='active_focus'&&!e.deleted)?.data;
  if(!original&&!logs.length)return;
  const focus=original?clone(original):null;
  if(focus){focus.accumulatedMs=Math.max(0,Number(focus.accumulatedMs)||0)+(focus.running&&Number.isFinite(focus.segmentStartedAt)?Math.max(0,performance.now()-focus.segmentStartedAt):0);focus.running=false;focus.segmentStartedAt=null;}
  const draft:Record<string,string>={};
  const form=document.getElementById('learning-finish-form');
  for(const input of form?.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('[name]')||[]){if(input instanceof window.HTMLInputElement&&['checkbox','radio'].includes(input.type)){if(input.checked)draft[input.name]=input.value;}else draft[input.name]=input.value;}
  const seconds=logs.length?logs.reduce((n,l)=>n+Number(l.durationSeconds||Math.round((l.minutes||0)*60)),0):Math.floor((focus?.accumulatedMs||0)/1000);
  return {focus,logs,draft,seconds,reason};
 }
 function recoveryBanner(){
  document.getElementById('measurement-recovery')?.remove();
  if(!recovery||state.scope==='profissional')return;
  const node=document.createElement('section');node.id='measurement-recovery';node.className='panel';node.setAttribute('aria-label','Medição preservada');
  const text=document.createElement('p');text.textContent='Há uma medição preservada para revisão nesta janela.';
  const button=document.createElement('button');button.type='button';button.className='xp-button';button.dataset.action='measurement-recovery-open';button.textContent='Revisar medição';
  node.append(text,button);document.getElementById('main')?.prepend(node);
 }
 function showRecovery(){
  if(!recovery||state.scope==='profissional')return;
  const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
  const row=recovery.logs[0]||recovery.focus||{},topic=recovery.draft.topic??row.topic??'',note=recovery.draft.note??row.note??'';
  runtime?.context.showDialog?.('Medição preservada',`<p>${Math.floor(recovery.seconds/60)} min ${recovery.seconds%60} s medidos · cronômetro pausado.</p><p>${esc(recovery.reason)}</p><label class="form-field">Tópico<input readonly value="${esc(topic)}"></label><label class="form-field">Nota<textarea readonly>${esc(note)}</textarea></label><p class="small muted">Este rascunho fica somente nesta janela. Não fecha a sessão atual nem cria um novo registro. Conserve-o até revisar; recarregar ou fechar a página o apaga.</p>${recovery.exportRequested?'<p role="status">Download solicitado. Confira que a cópia foi salva antes de dispensar. O arquivo não lança uma sessão no sistema.</p>':''}<div class="dialog-actions"><button type="button" class="xp-button" data-action="measurement-recovery-export">Baixar cópia da medição</button>${recovery.command?'<button type="button" class="xp-button primary" data-action="measurement-recovery-retry">Conferir gravação</button>':recovery.exportRequested?'<button type="button" class="xp-button" data-action="measurement-recovery-dismiss">Confirmei a cópia; dispensar recuperação</button>':''}<button type="button" class="xp-button" data-action="close-dialog">Manter para revisar</button></div>`);
 }
 function exportRecovery(){
  if(!recovery||busy||state.scope==='profissional')return;
  let url:string|undefined;
  try{
   const payload={format:'gerenciador-neural-measurement-recovery-v1',exportedAt:new Date().toISOString(),scope:'pessoal',timezone:state.timezone||'Europe/Paris',originalLocalDate:recovery.focus?.originDate||recovery.logs[0]?.date||state._today,exportCreatesSession:false,writeConfirmation:recovery.command?'uncertain':'requires_review',operation:recovery.command?{id:recovery.command.operationId,baseRevision:recovery.command.baseRevision}:null,measurement:{focus:clone(recovery.focus),logs:clone(recovery.logs),draft:clone(recovery.draft),durationSeconds:recovery.seconds,reason:recovery.reason}};
   url=window.URL.createObjectURL(new window.Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
   const link=document.createElement('a');link.href=url;link.dataset.measurementRecoveryDownload='true';link.download=`gerenciador-neural-medicao-${state._today}.json`;document.body.append(link);try{link.click();}finally{link.remove();}
   recovery.exportRequested=true;showRecovery();
  }catch{runtime?.notify('Não foi possível iniciar o download. A medição continua preservada nesta janela.');}
  finally{if(url){const released=url;window.setTimeout(()=>window.URL.revokeObjectURL(released),1000);}}
 }
 function dismissRecovery(){
  if(!recovery||busy||recovery.command||!recovery.exportRequested||state.scope==='profissional')return;
  recovery=undefined;runtime?.context.closeDialog?.();runtime?.render();recoveryBanner();runtime?.notify('Recuperação dispensada após sua confirmação da cópia. Nenhuma sessão foi lançada por esta ação.');
 }
 async function retryMeasurement(){
  if(!recovery?.command||busy||!navigator.onLine)return;
  const command=recovery.command;busy=true;activityVersion++;document.documentElement.setAttribute('data-saving','true');
  try{accept(await send(command),command.scope,command.automation===true);const captured=recovery;pauseConfirmedView();recovery=captured.focus&&state.activeFocus?.id===captured.focus.id&&Number(state.activeFocus.accumulatedMs)<Number(captured.focus.accumulatedMs)?{...captured,command:undefined,reason:'A gravação foi confirmada. Este rascunho conserva o tempo medido depois do último ponto salvo para revisão.'}:undefined;setOffline(false);runtime?.context.closeDialog?.();runtime?.notify('Gravação confirmada, sem duplicar a sessão.');}
  catch(error){if(error instanceof ApiFailure&&error.code==='NETWORK'){setOffline(true);runtime?.notify('A confirmação segue pendente. A medição continua preservada.');}else{if(recovery){recovery.command=undefined;recovery.reason='A gravação foi recusada. Revise a sessão atual e esta medição antes de registrar novamente.';}try{acceptFresh(await transport.bootstrap());setOffline(false);}catch{setOffline(true);}showRecovery();}}
  finally{busy=false;document.documentElement.removeAttribute('data-saving');runtime?.render();recoveryBanner();}
 }
 async function flush(){
  scheduled=false;if(!ready||busy||restoring||recovery?.command)return;
  const automatic=automaticPending;automaticPending=false;
  let after,delta;try{after=snapshot(state,projects);delta=diff(confirmed,after,versions);}catch{notices=[];restoring=true;reconcileInPlace(state,projects,confirmed);runtime?.render();restoring=false;runtime?.notify('Não foi possível preparar esta alteração. Seus dados confirmados foram restaurados.');return;}
  for(const [id,submission]of submissions)if(submission.before)bindSubmission(id,after);
  if(!delta.changes.length&&!delta.finance.length){notices.splice(0).forEach(fn=>fn());return;}
  if(offline){const measured=delta.changes.some(c=>c.kind==='active_focus'||c.kind==='study_log'&&c.data?.source==='timer')?captureMeasurement(delta,'Sem conexão. Esta medição não foi salva; revise-a depois de reconectar.'):undefined;if(measured){recovery=measured;pauseConfirmedView();recoveryBanner();}else{restoring=true;reconcileInPlace(state,projects,confirmed);restoring=false;}notices=[];runtime?.notify('Sem conexão. A alteração não foi salva.');return;}
  busy=true;activityVersion++;status('Salvando…');document.documentElement.setAttribute('data-saving','true');
  let pendingCommand:Command|undefined;
  try{
   const map=new Map([...confirmed,...after].map(e=>[`${e.kind}:${e.id}`,e]));
   for(const scope of ['pessoal','profissional'] as const){
    const changes=delta.changes.filter(change=>map.get(`${change.kind}:${change.id}`)?.scope===scope);
    const finance=delta.finance.filter(intent=>{const tx=(state.finance.transactions||[]).find((x:Bag)=>x.id===intent.id||x.id===intent.input.transactionId);const obligation=(state.finance.obligations||[]).find((x:Bag)=>x.id===intent.input.obligationId||x.id===tx?.obligationId);const account=(state.finance.accounts||[]).find((x:Bag)=>x.id===intent.input.accountId||x.id===intent.input.from||x.id===tx?.accountId||x.id===tx?.from);return ((tx?.area||obligation?.area||account?.area)==='profissional'?'profissional':'pessoal')===scope;});
    if(!changes.length&&!finance.length)continue;
    const command:Command={operationId:crypto.randomUUID(),baseRevision:revision,scope,changes,finance,reason:automatic?'Automação interna pela interface privada':'Alteração pela interface privada',...(automatic?{automation:true}:{})};
    pendingCommand=command;
    try{accept(await send(command),command.scope,command.automation===true);}
    catch(error){
     if(!(error instanceof ApiFailure)||error.code!=='STALE_VERSION')throw error;
     const baseline=new Map(versions),fresh=await transport.bootstrap();
     const compatible=fresh.revision>=revision&&canRebaseMeasurement(command,baseline,fresh);
     if(fresh.revision>=revision)adoptFresh(fresh);
     if(!compatible)throw error;
     // A new base is a different payload. Never reuse the old receipt identity.
     pendingCommand={...command,operationId:`${command.operationId}:r${fresh.revision}`,baseRevision:fresh.revision};
     accept(await send(pendingCommand),pendingCommand.scope,pendingCommand.automation===true);
    }
    pendingCommand=undefined;
   }
   restoring=true;reconcileInPlace(state,projects,confirmed);restoring=false;status('Salvo');notices.splice(0).forEach(fn=>fn());
  }catch(error){
   notices=[];
   if(pendingCommand)for(const [id,submission]of submissions)if(pendingCommand.changes.some(row=>submission.keys.has(keyOf(row))))submissions.delete(id);
   if(automatic&&pendingCommand){
    if(error instanceof ApiFailure&&error.code==='AUTOMATION_UNAVAILABLE'){
     const scoped=state.capabilities?.automationAvailability?.scopes?.[pendingCommand.scope];
     if(scoped?.available){scoped.available=false;scoped.reason='unavailable';}
     diagnosticsNeeded=true;
    }else if(!(error instanceof ApiFailure&&error.code==='NETWORK')){
     // A rejected domain change is not evidence that the provider is down.
     // Avoid retrying this unchanged local scope on every render.
     rejectedAutomaticRevisions.set(pendingCommand.scope,revision);
    }
   }
   const captured=captureMeasurement(pendingCommand,'A sessão ou uma referência mudou. Revise esta medição antes de registrá-la novamente.');
   if(captured){recovery=captured;if(error instanceof ApiFailure&&error.code==='NETWORK'&&pendingCommand&&measurementChange(pendingCommand)){recovery.command=clone(pendingCommand);recovery.reason='A resposta não chegou. Confira a gravação original antes de criar outro registro.';}}
   if(captured)pauseConfirmedView();else{restoring=true;reconcileInPlace(state,projects,confirmed);restoring=false;}
   if(error instanceof ApiFailure&&[401,403].includes(error.status)){await supabase!.auth.signOut({scope:'local'});location.replace(location.pathname);return;}
   if(error instanceof ApiFailure&&error.code==='STALE_VERSION'){
    try{acceptFresh(await transport.bootstrap());}catch{setOffline(true);}
    runtime?.notify(captured?'A medição foi preservada para revisão. A sessão atual foi carregada.':'O registro mudou em outra sessão. Os dados atuais foram carregados; revise antes de salvar novamente.');
   }else{setOffline(error instanceof ApiFailure&&error.code==='NETWORK');status('Alteração não confirmada');runtime?.notify(error instanceof ApiFailure?error.message:'O servidor recusou a alteração. Seus dados confirmados foram preservados.');}
  }finally{busy=false;document.documentElement.removeAttribute('data-saving');if(!hasDraft())runtime?.render();recoveryBanner();if(recovery&&!hasDraft())showRecovery();}
 }
 function check(){if(!ready||scheduled||busy||restoring)return;scheduled=true;queueMicrotask(()=>void flush());}
 function hasDraft(){
  const emptyConversation=(form:HTMLFormElement|null)=>form?.id==='atena-conversation'&&!form.querySelector<HTMLTextAreaElement>('textarea')?.value.trim();
  for(const form of dirtyForms){const dialog=form.closest('dialog');if(!form.isConnected||dialog&&!dialog.open||emptyConversation(form))dirtyForms.delete(form);}
  const active=document.activeElement,closedDialog=active?.closest('dialog');
  return !!runtime?.context.plugins?.planning?.hasUnsavedDraft?.()||!!document.querySelector('dialog[open]')||dirtyForms.size>0||!!active?.closest('input,textarea,select,[contenteditable="true"],.vn-choice[role="radio"]')&&!(closedDialog&&!closedDialog.open)&&!emptyConversation(active?.closest('form')||null);
 }
 function hasLocalChanges(){try{const delta=diff(confirmed,snapshot(state,projects),versions);return !!(delta.changes.length||delta.finance.length);}catch{return true;}}
 const hasProtectedWork=()=>hasDraft()||!!state.activeFocus||!!recovery||hasLocalChanges();
 const visibleOnline=()=>navigator.onLine&&document.visibilityState!=='hidden';
 // Incoming background work must not replace an unfinished form or an active timer.
 async function refresh():Promise<'updated'|'unchanged'|'deferred'|'unavailable'>{
  if(!ready||busy||scheduled||restoring||refreshing||dayChangePending&&!offline||recovery?.command||!visibleOnline()||(!offline&&hasProtectedWork()))return 'deferred';
  const startedVersion=activityVersion;
  refreshing=true;
  try{
   const fresh=await transport.bootstrap();
   if(startedVersion!==activityVersion||busy||scheduled||restoring||!visibleOnline())return 'deferred';
   const wasOffline=offline;
   if(fresh.revision<revision)return 'deferred';
   // A successful read can release offline mode without replacing an open draft.
   // Its stale versions remain intact; the server will still validate any later edit.
   setOffline(false);
   // Reconnection may verify transport during rollover, but cannot adopt data
   // or repaint the old-day runtime. The explicit safe update still owns that.
   if(dayChangePending)return 'deferred';
   if(hasProtectedWork())return 'deferred';
   state.capabilities=clone(fresh.capabilities);state.intelligenceStatus=fresh.intelligence?clone(fresh.intelligence):undefined;lastRefresh=Date.now();lastDiagnosticsAttempt=lastRefresh;diagnosticsNeeded=false;runtime?.refreshStatus?.();
   if(fresh.revision===revision){if(wasOffline)runtime?.render();return 'unchanged';}
   acceptFresh(fresh);runtime?.render();return 'updated';
  }catch(error){
   if(error instanceof ApiFailure&&[401,403].includes(error.status)){await supabase?.auth.signOut({scope:'local'});location.replace(location.pathname);return 'unavailable';}
   if(error instanceof ApiFailure&&error.code==='NETWORK'&&startedVersion===activityVersion&&!busy&&!scheduled&&!restoring){setOffline(true);if(document.visibilityState!=='hidden'&&!hasProtectedWork())runtime?.render();}
   return 'unavailable';
  }finally{refreshing=false;}
 }
 // Refresh availability while a form is being edited. The entity snapshot and
 // its versions stay untouched; the next manual save still uses its original CAS.
 function refreshDiagnostics():Promise<DiagnosticResult>{
  if(diagnosticsInFlight)return diagnosticsInFlight;
  if(!ready||!visibleOnline()||Date.now()-lastDiagnosticsAttempt<30000)return Promise.resolve('deferred');
  lastDiagnosticsAttempt=Date.now();
  diagnosticsInFlight=Promise.resolve().then(async():Promise<DiagnosticResult>=>{
   try{
    const fresh=await transport.bootstrap();
    if(!visibleOnline()||!Number.isSafeInteger(fresh.revision)||fresh.revision<revision)return 'deferred';
    const currentAt=Date.parse(state.capabilities?.automationAvailability?.checkedAt||''),incomingAt=Date.parse(fresh.capabilities?.automationAvailability?.checkedAt||'');
    if(Number.isFinite(currentAt)&&Number.isFinite(incomingAt)&&incomingAt<currentAt)return 'deferred';
    const changed=JSON.stringify(state.capabilities)!==JSON.stringify(fresh.capabilities)||JSON.stringify(state.intelligenceStatus)!==JSON.stringify(fresh.intelligence);
    state.capabilities=clone(fresh.capabilities);state.intelligenceStatus=fresh.intelligence?clone(fresh.intelligence):undefined;diagnosticsNeeded=false;
    runtime?.refreshStatus?.();return changed?'updated':'unchanged';
   }catch(error){
    if(error instanceof ApiFailure&&[401,403].includes(error.status)){await supabase?.auth.signOut({scope:'local'});location.replace(location.pathname);}
    return 'unavailable';
   }
  }).finally(()=>{diagnosticsInFlight=undefined;});
  return diagnosticsInFlight;
 }
 function requestDiagnostics(){
  if(!ready||refreshing||!visibleOnline())return;
  const until=Date.parse(state.capabilities?.automationAvailability?.validUntil||'');
  // Renew before the 180-second lease expires, even when entity refresh is
  // deferred for a draft, conversation, measurement or rollover. No inference.
  const pendingAnalysis=state.intelligenceStatus?.jobs?.some((job:Bag)=>['pending','queued','claimed','processing','validating'].includes(job.status));
  // A queued review can finish before the availability lease expires. Read its
  // status on the existing 30-second timer without replacing any edited form.
  if(pendingAnalysis||diagnosticsNeeded||!Number.isFinite(until)||until-Date.now()<=60000)void refreshDiagnostics();
 }
 function requestRefresh(){if(Date.now()-lastRefresh>=30000)void refresh();requestDiagnostics();}
 const bridge={
  get paused(){return busy||offline||restoring||!ready||!!recovery?.command||!!dayChangePending;},
  get hasProtectedWork(){return busy||scheduled||restoring||hasProtectedWork();},
  trackSubmission,
  finishSubmission,
  canCloseReadOnlyDialog(dialog:HTMLDialogElement){
   // Only the task detail's empty, untouched inline checklist is a read view.
   // An explicit next-step click may leave it; any other draft stays protected.
   hasDraft();const forms=[...dialog.querySelectorAll<HTMLFormElement>('form')];
   return dialog.open&&forms.length===1&&forms[0].id==='ts-check-form'&&!forms[0].querySelector<HTMLInputElement>('input[name="text"]')?.value.trim()&&!dirtyForms.has(forms[0])&&![...dirtyForms].some(form=>form.isConnected)&&!busy&&!scheduled&&!restoring&&!state.activeFocus&&!recovery&&!runtime?.context.plugins?.planning?.hasUnsavedDraft?.()&&!hasLocalChanges();
  },
  readConfirmed(){return clone({revision,entities:[...versions.values()],capabilities:state.capabilities,intelligence:state.intelligenceStatus});},
  runAutomation<T>(fn:()=>T):T|undefined{const currentScope=state.scope==='profissional'?'profissional':'pessoal';if(!ready||busy||offline||restoring||dayChangePending||hasProtectedWork()||rejectedAutomaticRevisions.get(currentScope)===revision||runtime?.context.automationAllowed?.()!==true)return;try{return fn();}finally{if(hasLocalChanges()){automaticPending=true;check();}}},
  requestDayChange(date:string){if(date===state._today||!/^\d{4}-\d{2}-\d{2}$/.test(date))return;if(dayChangePending!==date){dayChangePending=date;state.dayChangePending=date;activityVersion++;}},
  canReloadForDayChange(){return !!dayChangePending&&ready&&!offline&&!busy&&!scheduled&&!restoring&&!refreshing&&!hasProtectedWork();},
  check,
  refresh,
  refreshDiagnostics,
  async runServerAction<T>(action:()=>Promise<T>,message:string|((result:T)=>string)):Promise<{confirmed:true;result:T}|{confirmed:false}>{
   if(!ready||busy||offline||restoring||scheduled||dayChangePending||hasProtectedWork()){runtime?.notify(dayChangePending?'Atualize para o novo dia depois de concluir a edição ou medição preservada.':'Conclua a edição ou sessão aberta antes de aplicar esta ação.');return {confirmed:false};}
   busy=true;activityVersion++;status('Salvando…');document.documentElement.setAttribute('data-saving','true');
   try{
    const result=await action(),confirmation=result&&typeof result==='object'?result as Bag:undefined;
    const receiptRevisions=[confirmation?.revision,confirmation?.receipt?.revision].filter(value=>value!==undefined);
    if(receiptRevisions.some(value=>!Number.isSafeInteger(value)||value<0))throw new ApiFailure('NETWORK','A revisão da operação não pôde ser confirmada.',0);
    const requiredRevision=Math.max(revision,...receiptRevisions),fresh=await transport.bootstrap();
    if(!Number.isSafeInteger(fresh.revision)||fresh.revision<requiredRevision)throw new ApiFailure('STALE_VERSION','A atualização recebida ainda não confirma esta operação. Confira novamente o mesmo pedido.',409);
    acceptFresh(fresh);setOffline(false);runtime?.notify(typeof message==='function'?message(result):message);return {confirmed:true,result};
   }
   catch(error){if(error instanceof ApiFailure&&[401,403].includes(error.status)){await supabase?.auth.signOut({scope:'local'});location.replace(location.pathname);return {confirmed:false};}if(error instanceof ApiFailure&&error.code==='NETWORK')setOffline(true);else status('Alteração não aplicada');runtime?.notify(error instanceof ApiFailure?error.message:'A ação não foi confirmada. Atualize para conferir o resultado.');return {confirmed:false};}
   finally{busy=false;document.documentElement.removeAttribute('data-saving');runtime?.render();}
  },
  notice(fn:()=>void){notices.push(fn);check();},
  attach(value:Runtime){runtime=value;ready=true;lastRefresh=Date.now();setOffline(!navigator.onLine);if(runtime.context.actions){runtime.context.actions['measurement-recovery-open']=showRecovery;runtime.context.actions['measurement-recovery-retry']=()=>void retryMeasurement();runtime.context.actions['measurement-recovery-export']=exportRecovery;runtime.context.actions['measurement-recovery-dismiss']=dismissRecovery;}runtime.context.renderHooks?.push(recoveryBanner);check();},
  async updatePassword(form:HTMLFormElement,close:()=>void){const data=new FormData(form),password=String(data.get('password'));const slot=form.querySelector('.form-error')!;if(password.length<12||password!==data.get('confirm')){slot.textContent='Use pelo menos 12 caracteres e repita a mesma senha.';return;}const button=form.querySelector('button[type=submit],button.primary') as HTMLButtonElement;button.disabled=true;const {error}=await supabase!.auth.updateUser({password});form.reset();button.disabled=false;if(error){slot.textContent='Não foi possível alterar a senha. Entre novamente e tente outra vez.';}else{close();runtime?.notify('Senha alterada.');}}
 };
 // Stop additional edits until this transaction is acknowledged. No local success before the receipt.
 for(const event of ['click','submit','change','keydown'])document.addEventListener(event,e=>{if(!busy&&!recovery?.command)return;const target=e.target as Element;if(target?.closest?.('[data-action="sign-out"]'))return;if(!busy&&target?.closest?.('[data-action="measurement-recovery-open"],[data-action="measurement-recovery-retry"],[data-action="measurement-recovery-export"],[data-measurement-recovery-download],[data-action="close-dialog"]'))return;if(event==='keydown'&&['Tab','Escape'].includes((e as KeyboardEvent).key))return;e.preventDefault();e.stopImmediatePropagation();},true);
 for(const event of ['input','change'])document.addEventListener(event,e=>{const form=(e.target as Element)?.closest?.('form');if(form)dirtyForms.add(form);});
 window.addEventListener('offline',()=>{activityVersion++;setOffline(true);if(document.visibilityState!=='hidden'&&!hasProtectedWork())runtime?.render();});
 window.addEventListener('online',()=>{activityVersion++;lastRefresh=0;requestRefresh();});
 window.addEventListener('focus',requestRefresh);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')requestRefresh();});
 document.addEventListener('close',requestRefresh,true);
 scheduleInterval(requestRefresh,120000);
 scheduleInterval(requestDiagnostics,30000);
 return bridge;
}
