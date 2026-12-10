import type {Entity,Scope} from '../../data/types';
import type {AssistanceRequest,AssistanceResult,FormRequest,NextStep,Proposal,Reference,Transport,HistoryJob,AssistanceHistory} from './types';
import {collectForm,definitions,definitionFor,formFingerprint,normalizeScope,controls,suggestionLabel,applySuggestion,canApply} from './forms';
import {navigateStep,verifiedTarget} from './navigation';

type Bag=Record<string,any>;
interface Message {speaker:'user'|'atena';text:string;}
interface Conversation {draft:string;messages:Message[];busy:boolean;restored:boolean;previousJobIds:string[];result:AssistanceResult|null;selected:Set<string>;applied:Reference[];retryAt?:number;appliedJobId?:string;pendingRequest?:AssistanceRequest;pendingApplication?:{jobId:string;selectedItemIds:string[]};}
interface FormSession {instanceId:string;scope:Scope;lastCall:number;busy:boolean;queued:boolean;timer?:ReturnType<typeof setTimeout>;fingerprint:string;result:AssistanceResult|null;status:HTMLElement;review:HTMLButtonElement;retryAt:number;rateRetries:number;retryKey:string;pendingRequest?:FormRequest;cache:Map<string,{request:FormRequest;result:AssistanceResult}>;dismissed:Set<string>;}
interface Journey {step?:NextStep;message?:string;busy?:boolean;retry?:()=>void;jobId:string|null;key:string;expiresAt:number;scope:Scope;}
interface Submission {id:string;form:HTMLFormElement;request:FormRequest|null;scope:Scope;kind:string;entityId:string|null;}
interface Continuation {key:string;saved:Submission;request:FormRequest;row:Reference;retries:number;retryAt:number;cancelled:boolean;paused:boolean;}
const wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const pending=new Set(['pending','queued','claimed','processing','validating']);
const planLabels:Record<string,string>={project:'Projeto',project_section:'Etapa',task:'Tarefa',study_subject:'Matéria'};
const emptyConversation=(restored=false):Conversation=>({draft:'',messages:[],busy:false,restored,previousJobIds:[],result:null,selected:new Set(),applied:[]});
const jobId=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const copy=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const textNode=(tag:string,text:string,className='')=>{const node=document.createElement(tag);node.textContent=text;if(className)node.className=className;return node;};
function button(text:string,run:()=>void,className='xp-button'){const node=textNode('button',text,className) as HTMLButtonElement;node.type='button';node.addEventListener('click',run);return node;}
function safeMessage(error:unknown){const code=(error as Bag)?.code;return code==='STALE_CONVERSATION'?'O contexto desta conversa mudou ou expirou. Escolha Nova conversa; sua mensagem continua visível para você retomar o assunto.':['BUDGET_BLOCKED','BUDGET_EXHAUSTED','AI_BUDGET_EXHAUSTED'].includes(code)?'O limite disponível deste mês foi alcançado. As novas automações estão suspensas.':code==='RATE_LIMITED'?'Já analisamos este contexto recentemente. Atena retomará após o intervalo indicado.':code==='ASSISTANCE_LIMIT'?'Este preenchimento ultrapassa o tamanho permitido para análise. Reduza o contexto; seus campos continuam disponíveis.':'Não consegui analisar agora. Você pode continuar e salvar manualmente.';}
function resultMessage(status:string){return ({rate_limited:'O limite de frequência desta análise foi atingido. Continue manualmente e tente mais tarde.',budget_blocked:'O orçamento disponível não permite outra análise agora. Seu trabalho continua disponível.',uncertain:'O consumo da última análise está aguardando confirmação. Novas automações estão suspensas.',unavailable:'Atena está indisponível neste contexto. Você pode continuar manualmente.',stale:'O contexto mudou durante a análise. Preservei as alterações mais recentes.',no_context:'Ainda falta contexto para uma sugestão útil.',no_suggestions:'Os campos atuais já estão adequados. Atena acompanha as próximas alterações.',failed:'Não consegui concluir esta análise. Nenhum registro foi criado.',cancelled:'Esta proposta foi dispensada.'} as Record<string,string>)[status]||'Não houve uma proposta válida para mostrar. Seu pedido não criou registros.';}

export function mountAssistance(ctx:Bag,bridge:Bag,transport:Transport,logoUrl:string){
 const scope=():Scope=>normalizeScope(ctx.state.scope);
 const confirmed=()=>bridge.readConfirmed?.()||{entities:[]};
 const entities=():Entity[]=>confirmed().entities;
 const sessions=new WeakMap<HTMLFormElement,FormSession>(),conversations:Record<Scope,Conversation>={pessoal:emptyConversation(),profissional:emptyConversation()};
 const applying=new WeakSet<HTMLFormElement>(),liveForms=new Set<HTMLFormElement>();
 let lastRequestAt=0,activeRequests=0;
 const muted=new Set<string>(),snoozed=new Map<string,number>();
 let displayedScope=scope(),journey:Journey|null=null,open=false,disposed=false;
 let historyJobs:HistoryJob[]=[],historyCheckedAt=0,historyRequest:Promise<boolean>|undefined;
 const submitted=new Map<string,Submission>(),seenCommits=new Set<string>(),continuations:Continuation[]=[];let processingContinuation=false;
 const host=document.createElement('aside');host.className='atena-host';host.setAttribute('aria-label','Atena');
 const journeyBox=document.createElement('section');journeyBox.className='atena-journey';journeyBox.hidden=true;journeyBox.setAttribute('aria-label','Próximo passo sugerido pela Atena');
 const panel=document.createElement('section');panel.className='atena-window';panel.id='atena-window';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-labelledby','atena-title');panel.setAttribute('aria-modal','false');
 const title=document.createElement('header');title.className='atena-title';
 const image=()=>{const img=document.createElement('img');img.src=logoUrl;img.alt='';img.draggable=false;return img;};
 title.append(image());const heading=textNode('strong','Atena');heading.id='atena-title';title.append(heading);
 const minimize=button('−',()=>setOpen(false),'');minimize.setAttribute('aria-label','Recolher Atena');title.append(minimize);
 const contextLabel=textNode('div','','atena-context');
 const messages=document.createElement('div');messages.className='atena-messages';messages.setAttribute('role','log');messages.setAttribute('aria-label','Conversa direcionada');messages.setAttribute('aria-live','polite');
 const compose=document.createElement('form');compose.className='atena-compose';compose.id='atena-conversation';
 const label=textNode('label','O que você quer conversar ou organizar?') as HTMLLabelElement;label.htmlFor='atena-request';
 const input=document.createElement('textarea');input.id='atena-request';input.name='request';input.maxLength=2000;input.rows=3;input.placeholder='Pergunte sobre seus dados ou descreva o próximo passo.';
 const composeButtons=document.createElement('div');composeButtons.className='button-row';
 const reset=button('Nova conversa',()=>{const c=conversations[scope()];if(c.busy)return;if(c.draft.trim()&&!window.confirm('Apagar o rascunho e iniciar outra conversa?'))return;conversations[scope()]=emptyConversation(true);renderConversation();input.focus();});
 const send=textNode('button','Enviar','xp-button primary') as HTMLButtonElement;send.type='submit';composeButtons.append(reset,send);compose.append(label,input,composeButtons);
 const status=textNode('p','','atena-status');status.setAttribute('role','status');
 panel.append(title,contextLabel,messages,compose,status);
 const launcher=button('',()=>setOpen(!open),'atena-launcher');launcher.append(image(),textNode('span','Atena'));launcher.setAttribute('aria-label','Abrir Atena');launcher.setAttribute('aria-controls','atena-window');launcher.setAttribute('aria-expanded','false');
 host.append(journeyBox,panel,launcher);document.body.append(host);

 function policyEnabled(current:Scope){const p=ctx.state.intelligence;return p?.enabled===true&&p.scopes?.[current]?.enabled===true;}
 function automationReady(current:Scope){const a=ctx.state.capabilities?.automationAvailability;return policyEnabled(current)&&a?.available===true&&a.scopes?.[current]?.available===true&&Date.parse(a.validUntil)>Date.now();}
 function manualAnalysisReady(current:Scope){const view=ctx.state.intelligenceStatus,p=ctx.state.intelligence;return p?.enabled===true&&(p.scopes?.[current]?.enabled===true||p.contextAccess==='all_app')&&view?.configured===true&&view.enabled===true&&!['budget_exhausted','budget_blocked','pricing_expired','uncertain','unconfigured','disabled'].includes(view.state);}
 function setOpen(value:boolean){open=value;panel.hidden=!value;launcher.setAttribute('aria-expanded',String(value));launcher.setAttribute('aria-label',value?'Recolher Atena':'Abrir Atena');if(value){renderConversation();input.focus({preventScroll:true});void refreshHistory();}else launcher.focus({preventScroll:true});refreshJourney();}
 function restoreConversations(history:AssistanceHistory){for(const current of ['pessoal','profissional'] as const){const c=conversations[current];if(c.restored)continue;const turns=history.conversations?.find(group=>group.scope===current)?.turns||[];c.previousJobIds=[...new Set(turns.filter(turn=>turn.contextUsable&&jobId(turn.jobId)).map(turn=>turn.jobId))].slice(-8);const restored:Message[]=[];for(const turn of turns.slice(-20)){if(typeof turn.request==='string'&&turn.request)restored.push({speaker:'user',text:turn.request});const response=[turn.message,...(turn.questions||[])].filter(value=>typeof value==='string'&&value).join('\n');if(response)restored.push({speaker:'atena',text:response});}c.messages=[...restored,...c.messages].slice(-40);c.restored=true;}}
 async function refreshHistory(force=false):Promise<boolean>{
  if(!transport.history){for(const c of Object.values(conversations))c.restored=true;return true;}
  if(historyRequest)return historyRequest;if(!force&&Date.now()-historyCheckedAt<30000)return true;
  historyRequest=(async()=>{try{const result=await transport.history!();if(disposed)return false;historyJobs=result.jobs;restoreConversations(result);historyCheckedAt=Date.now();if(open)renderConversation();return true;}catch{return false;}finally{historyRequest=undefined;}})();return historyRequest;
 }
 function addMessage(current:Scope,speaker:Message['speaker'],text:string){const c=conversations[current];c.messages.push({speaker,text});c.messages=c.messages.slice(-40);}
 function requestReferences():Reference[]{const current=scope();const id=ctx.state.project;return entities().filter(e=>e.kind==='project'&&e.id===id&&e.scope===current&&!e.deleted&&!e.data.archived&&ctx.state.route==='projetos').map(e=>({kind:e.kind,id:e.id,version:e.version}));}
 async function resolveResult(request:AssistanceRequest):Promise<AssistanceResult>{activeRequests++;lastRequestAt=Date.now();try{let result:AssistanceResult;try{result=await transport.request(request);}catch(error){if((error as Bag)?.code!=='NETWORK')throw error;result=await transport.request(request);}for(let i=0;i<20&&pending.has(result.status)&&result.jobId&&!disposed;i++){await wait(1500);result=await transport.result(result.jobId);}return result;}finally{activeRequests--;}}
 function showProposal(result:AssistanceResult):Proposal|null{const p=result.proposal;return p&&p.version===1&&Date.parse(p.expiresAt)>Date.now()&&Array.isArray(p.plan)&&Array.isArray(p.suggestions)&&Array.isArray(p.questions)&&Array.isArray(p.nextSteps)?p:null;}
 function scopeLabel(current:Scope){return `${current==='pessoal'?'Vida pessoal':'Trabalho profissional'} · ${ctx.state.intelligence?.contextAccess==='all_app'?'leitura dos dados deste âmbito no aplicativo':'contexto selecionado'} · criações sempre revisadas`;}
 function renderConversation(){
  const current=scope(),c=conversations[current];displayedScope=current;contextLabel.textContent=scopeLabel(current);input.value=c.draft;
  messages.replaceChildren();
  if(!c.messages.length)messages.append(textNode('p','Pergunte sobre seus dados ou conte o que deseja organizar. Posso analisar o contexto disponível e preparar próximos passos para você revisar.','atena-message'));
  for(const item of c.messages){const row=textNode('p','','atena-message');row.dataset.speaker=item.speaker;row.append(textNode('strong',item.speaker==='atena'?'Atena':'Você'),document.createTextNode(item.text));messages.append(row);}
  const proposal=c.result&&showProposal(c.result);
  if(c.pendingRequest&&!proposal&&!c.busy)messages.append(button('Consultar a mesma análise',()=>void resumeRequest(current)));
  if(proposal?.plan.length&&!c.applied.length){
   const box=document.createElement('section');box.className='atena-plan';box.append(textNode('h3','Confira antes de criar'));
   for(const item of proposal.plan){const row=document.createElement('div');row.className='atena-plan-item';const lbl=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=c.selected.has(item.id);check.disabled=!!c.pendingApplication;check.addEventListener('change',()=>{if(check.checked)c.selected.add(item.id);else c.selected.delete(item.id);});lbl.append(check,document.createTextNode(`${planLabels[item.kind]||'Item'} · ${item.name}`));row.append(lbl,textNode('small',item.reason));
    const details=[item.goal&&`Objetivo: ${item.goal}`,item.criteria&&`Critério: ${item.criteria}`,item.description].filter(Boolean).join('\n');if(details){const d=document.createElement('details');d.append(textNode('summary','Ver detalhes'),textNode('p',details));row.append(d);}box.append(row);
   }
   const buttons=document.createElement('div');buttons.className='button-row';if(!c.pendingApplication){const apply=button('Criar selecionados',()=>void applyPlan(current),'xp-button primary');apply.disabled=c.busy;buttons.append(apply,button('Dispensar',()=>{const id=c.result?.jobId;c.result=null;c.selected.clear();if(id)void transport.dismiss(id).catch(()=>{});renderConversation();}));}box.append(buttons);messages.append(box);
  }
  if(c.pendingApplication){messages.append(textNode('p','A confirmação deste plano está pendente. A seleção fica preservada até conferir a gravação.','atena-message'));const verify=button('Conferir gravação',()=>void applyPlan(current),'xp-button primary');verify.disabled=c.busy;messages.append(verify);}
  if(c.applied.length){const box=document.createElement('div');box.className='button-row';for(const ref of c.applied.filter(e=>['project','task','study_subject'].includes(e.kind)).slice(0,4)){const entity=entities().find(e=>e.kind===ref.kind&&e.id===ref.id&&e.scope===current&&!e.deleted);if(!entity)continue;box.append(button(`Abrir ${entity.data.name||entity.data.title||planLabels[ref.kind]}`,()=>{if(!canNavigate())return;if(ref.kind==='project')ctx.openProject(ref.id);else if(ref.kind==='task')ctx.taskDetail(ref.id);else ctx.plugins.learning?.openSubject(ref.id);setOpen(false);}));}messages.append(box);}
  if(c.appliedJobId&&transport.undo){const undo=button('Desfazer estas criações',()=>void undoPlan(current));undo.disabled=c.busy;messages.append(undo);}
  const history=historyJobs.filter(job=>job.scope===current&&job.id!==c.appliedJobId);
  if(history.length){const details=document.createElement('details');details.className='atena-plan';details.append(textNode('summary','Planos criados anteriormente'));for(const job of history){const row=document.createElement('section');row.className='atena-plan-item';const date=new Date(job.createdAt);const when=Number.isFinite(date.getTime())?date.toLocaleDateString('pt-BR'):'';row.append(textNode('p',`${job.created.length} registro(s) · ${job.status==='undone'?'Desfeito':job.status==='expired'?'Prazo de reversão encerrado':'Criado'}${when?' · '+when:''}`));for(const ref of job.created.filter(r=>r.kind==='project').slice(0,1)){const entity=entities().find(e=>e.id===ref.id&&e.kind===ref.kind&&e.scope===current&&!e.deleted);if(entity)row.append(button(`Abrir ${entity.data.name||'projeto'}`,()=>{if(canNavigate()){ctx.openProject(entity.id);setOpen(false);}}));}if(job.canUndo&&transport.undo){const undo=button('Desfazer plano',()=>void undoPlan(current,job.id));undo.disabled=c.busy;row.append(undo);}details.append(row);}messages.append(details);}
  send.disabled=c.busy||!!c.pendingApplication||!!c.pendingRequest||!manualAnalysisReady(current);reset.disabled=c.busy||!!c.pendingApplication;
  status.textContent=c.busy?'Atena está preparando a proposta…':manualAnalysisReady(current)?'Nada é criado antes da sua revisão. O consumo usa o mesmo limite mensal da Atena.':'A análise está indisponível neste contexto. Seu rascunho continua aqui.';
  messages.scrollTop=messages.scrollHeight;
 }
 input.addEventListener('input',()=>{conversations[displayedScope].draft=input.value;});
 compose.addEventListener('submit',event=>{event.preventDefault();void sendRequest();});
 panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();setOpen(false);}if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&event.target===input){event.preventDefault();if(!send.disabled)void sendRequest();}});
 async function sendRequest(){
  const current=scope(),c=conversations[current],message=input.value.trim();if(c.busy||c.pendingApplication||c.pendingRequest||!message||!manualAnalysisReady(current))return;
  if(message.length>2000){status.textContent='Escreva a mensagem em até 2.000 caracteres. O contexto anterior é recuperado separadamente.';return;}
  c.busy=true;renderConversation();
  if(!c.restored&&!await refreshHistory(true)){c.busy=false;if(!disposed&&scope()===current&&conversations[current]===c){renderConversation();status.textContent='Não consegui recuperar a conversa anterior. Sua mensagem foi preservada; tente enviar novamente ou escolha Nova conversa.';}return;}
  if(disposed||conversations[current]!==c||scope()!==current||c.draft.trim()!==message||!manualAnalysisReady(current)){c.busy=false;if(!disposed&&scope()===current)renderConversation();return;}
  c.draft='';c.result=null;c.applied=[];c.appliedJobId=undefined;addMessage(current,'user',message);
  const body:AssistanceRequest={purpose:'guided_plan',requestId:crypto.randomUUID(),scope:current,references:requestReferences(),request:message,previousJobIds:[...c.previousJobIds],allowedKinds:current==='profissional'?['project','project_section','task']:['project','project_section','task','study_subject']};
  c.pendingRequest=body;renderConversation();await resolveConversation(current,c,body);
 }
 async function resumeRequest(current:Scope){const c=conversations[current];if(c.busy||!c.pendingRequest||scope()!==current||!manualAnalysisReady(current))return;if((c.retryAt||0)>Date.now()){status.textContent=`Aguarde ${Math.ceil((c.retryAt!-Date.now())/1000)} segundos e consulte a mesma análise. Sua mensagem está preservada.`;return;}c.busy=true;renderConversation();await resolveConversation(current,c,c.pendingRequest);}
 async function resolveConversation(current:Scope,c:Conversation,body:AssistanceRequest){
  try{const result=await resolveResult(body);if(disposed||conversations[current]!==c)return;c.result=result;const proposal=showProposal(result);if(!pending.has(result.status)&&result.status!=='rate_limited')c.pendingRequest=undefined;c.retryAt=result.status==='rate_limited'?Date.now()+Math.max(1,Math.min(3600,result.retryAfterSeconds||10))*1000:undefined;if(jobId(result.jobId)&&result.proposal&&['ready','proposed','no_suggestions','noop','applied','undone'].includes(result.status))c.previousJobIds=[...new Set([...c.previousJobIds,result.jobId])].slice(-8);if(proposal){c.selected=new Set(proposal.plan.map(p=>p.id));addMessage(current,'atena',[proposal.message,...proposal.questions].filter(Boolean).join('\n'));if(proposal.nextSteps.length)offerJourney(proposal.nextSteps[0],result,current);}else addMessage(current,'atena',pending.has(result.status)?'A análise ainda está em andamento. Nenhum registro foi criado.':result.status==='rate_limited'?`Aguarde ${Math.ceil((c.retryAt!-Date.now())/1000)} segundos e consulte a mesma análise. Seu pedido foi preservado.`:resultMessage(result.status));}
  catch(error){if((error as Bag)?.code!=='NETWORK')c.pendingRequest=undefined;addMessage(current,'atena',safeMessage(error));}finally{c.busy=false;if(scope()===current&&conversations[current]===c)renderConversation();}
 }
 async function applyPlan(current:Scope){
  const c=conversations[current],result=c.result,p=result&&showProposal(result);if(c.busy||scope()!==current||!c.pendingApplication&&(!p||!result?.jobId||!c.selected.size))return;
  if(!canNavigate())return;const attempt=c.pendingApplication||{jobId:result!.jobId!,selectedItemIds:Array.from(c.selected)};c.pendingApplication=attempt;c.busy=true;renderConversation();let started=false,failure:unknown;
  const outcome=await bridge.runServerAction(async()=>{started=true;try{return await transport.apply(attempt.jobId,attempt.selectedItemIds);}catch(error){failure=error;throw error;}},'Estrutura criada. Os registros estão vinculados nos seus módulos.');
  c.busy=false;
  if(outcome?.confirmed){const receipt=outcome.result?.receipt;const created:Reference[]=outcome.result?.created||(receipt?.entities||outcome.result?.entities)?.filter((e:Entity)=>!e.deleted).map((e:Entity)=>({kind:e.kind,id:e.id,version:e.version}))||[];c.applied=created;c.appliedJobId=attempt.jobId;c.pendingApplication=undefined;c.result=null;addMessage(current,'atena',`Criação confirmada: ${created.length} registro(s). Você já pode abrir o resultado.`);}
  else{if(!started||failure&&(failure as Bag).code!=='NETWORK')c.pendingApplication=undefined;addMessage(current,'atena','Não confirmei a criação. Confira a conexão e tente novamente; o mesmo pedido não cria duplicatas.');}
  if(scope()===current)renderConversation();if(outcome?.confirmed)void refreshHistory(true);
 }
 async function undoPlan(current:Scope,jobId?:string){const c=conversations[current],id=jobId||c.appliedJobId;if(c.busy||!id||!transport.undo||scope()!==current||!canNavigate())return;c.busy=true;renderConversation();const outcome=await bridge.runServerAction(()=>transport.undo!(id),'Criações desfeitas. Edições posteriores continuam protegidas.');c.busy=false;if(outcome?.confirmed){if(c.appliedJobId===id){c.applied=[];c.appliedJobId=undefined;}const job=historyJobs.find(j=>j.id===id);if(job){job.status='undone';job.canUndo=false;}addMessage(current,'atena','As criações deste plano foram desfeitas.');void refreshHistory(true);}else addMessage(current,'atena','Não confirmei o desfazer. Uma alteração posterior pode impedir a reversão para proteger seu trabalho.');if(scope()===current)renderConversation();}
 function canNavigate(){const dialog=document.querySelector<HTMLDialogElement>('dialog[open]');if(dialog&&bridge.canCloseReadOnlyDialog?.(dialog)===true)ctx.closeDialog();if(bridge.hasProtectedWork||document.querySelector('dialog[open] form')){ctx.notify('Conclua ou cancele o formulário ou a medição atual antes de continuar.');return false;}return true;}
 function offerJourney(step:NextStep,result:AssistanceResult,current:Scope){
  if(step.target.kind==='current_form')return false;
  const key=`${current}:${step.intent}:${step.target.kind}:${step.target.id}:${step.target.version}`;if(muted.has(key)||(snoozed.get(key)||0)>Date.now())return false;
  if(!verifiedTarget(step.target,entities(),current))return false;
  journey={step,scope:current,key,jobId:result.jobId,expiresAt:Date.parse(result.proposal?.expiresAt||'')};refreshJourney();return true;
 }
 function journeyMessage(key:string,current:Scope,message:string,busy=false,retry?:()=>void){
  if(muted.has(key))return;journey={key,scope:current,message,busy,retry,jobId:null,expiresAt:Infinity};refreshJourney();
 }
 function refreshJourney(){
  const j=journey;if(j?.step&&(!verifiedTarget(j.step.target,entities(),j.scope)||Date.now()>=j.expiresAt)){j.step=undefined;j.message='O registro ou a proposta mudou. A próxima gravação permitirá uma nova revisão.';j.expiresAt=Infinity;}
  const activeDialog=document.querySelector('dialog[open]');const hidden=!j||j.scope!==scope()||!!document.querySelector('#proactive-alert')?.contains(document.activeElement)||(snoozed.get(j.key)||0)>Date.now()||muted.has(j.key);
  if(activeDialog){if(journeyBox.parentElement!==activeDialog)activeDialog.append(journeyBox);}else if(journeyBox.parentElement!==host)host.prepend(journeyBox);journeyBox.dataset.inDialog=String(!!activeDialog);journeyBox.hidden=hidden;if(document.body.dataset.atenaJourneyVisible!==String(!hidden)){document.body.dataset.atenaJourneyVisible=String(!hidden);window.dispatchEvent(new window.CustomEvent('gn:atena-journey',{detail:{visible:!hidden}}));}launcher.title=!hidden&&j?(j.busy?'Atena está analisando o próximo passo':j.step?'Atena tem um próximo passo para revisar':j.message||'Atena'):'Abrir Atena';
  launcher.dataset.journeyState=hidden?'idle':j?.busy?'pending':j?.step?'suggested':'complete';
  if(hidden||!j)return;journeyBox.replaceChildren();journeyBox.setAttribute('role','status');journeyBox.setAttribute('aria-live','polite');const mark=textNode('strong','Atena','atena-mark');mark.prepend(image());journeyBox.append(mark,textNode('p',j.step?.label||j.message||'Salvamento confirmado.'));
  if(j.step)journeyBox.append(textNode('p',j.step.reason,'atena-subtle'));if(activeDialog&&j.step)journeyBox.append(textNode('p','Conclua ou feche a janela atual antes de abrir esta etapa.','atena-subtle'));
  const buttons=document.createElement('div');buttons.className='button-row';
  if(j.step){const step=j.step;buttons.append(button('Abrir',()=>{if(!canNavigate())return;if(navigateStep(ctx,step,entities(),scope())){muted.add(j.key);journey=null;refreshJourney();}else{ctx.notify('Este próximo passo mudou. Abra o registro para conferir.');journey=null;refreshJourney();}},'xp-button primary'),button('Adiar',()=>{snoozed.set(j.key,Date.now()+30*60000);refreshJourney();}));}
  else if(j.retry)buttons.append(button('Conferir próximo passo',j.retry,'xp-button primary'));
  buttons.append(button('Dispensar',()=>{muted.add(j.key);for(const item of continuations)if(item.key===j.key)item.cancelled=true;journey=null;if(j.jobId)void transport.dismiss(j.jobId).catch(()=>{});refreshJourney();}));journeyBox.append(buttons);
 }
 function getSession(form:HTMLFormElement){
  let session=sessions.get(form);if(session)return session;
  const line=textNode('div','','atena-form-status');const review=button(reviewLabel(form),()=>{const domain=sensitiveDomain(form);if(domain)form.dataset.atenaConsent=`${scope()}:${domain}`;queueForm(form,session!,0,true);});
  line.append(image(),textNode('span','Atena acompanha o preenchimento e sugere melhorias após uma pausa.'),review);line.setAttribute('role','status');form.prepend(line);
  session={instanceId:crypto.randomUUID(),scope:scope(),lastCall:0,busy:false,queued:false,fingerprint:'',result:null,status:line,review,retryAt:0,rateRetries:0,retryKey:'',cache:new Map(),dismissed:new Set()};sessions.set(form,session);liveForms.add(form);return session;
 }
 function usable(form:HTMLFormElement){const dialog=form.closest('dialog');return !disposed&&form.isConnected&&(!dialog||dialog.open);}
 function sensitiveDomain(form:HTMLFormElement){const kind=definitionFor(form)?.kind;return kind?.startsWith('health_')&&kind!=='health_task'?'health':kind?.startsWith('finance_')?'finance':null;}
 function formContext(form:HTMLFormElement,current=scope()){const p=ctx.state.intelligence?.scopes?.[current],all=ctx.state.intelligence?.contextAccess==='all_app',local=form.dataset.atenaConsent;return {scope:current,entities:entities(),allowHealthContext:current==='pessoal'&&(all||p?.allowHealthContext===true||local===`${current}:health`),allowFinanceContext:all||p?.allowFinanceContext===true||local===`${current}:finance`};}
 function reviewLabel(form:HTMLFormElement){const domain=sensitiveDomain(form),context=formContext(form);return domain&&!(domain==='health'?context.allowHealthContext:context.allowFinanceContext)?'Analisar este preenchimento com Atena':'Revisar com Atena';}
 function collect(form:HTMLFormElement,session:FormSession){return collectForm(form,{...formContext(form,session.scope),instanceId:session.instanceId});}
 function semanticKey(request:FormRequest){const normalize=(v:unknown):unknown=>typeof v==='string'?v.trim().replace(/\s+/g,' '):Array.isArray(v)?v.map(normalize):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,value])=>[k,normalize(value)])):v;return JSON.stringify(normalize({scope:request.scope,form:request.form,references:request.references,requestedFields:request.requestedFields}));}
 function clearSuggestions(form:HTMLFormElement){form.querySelectorAll('[data-atena-suggestion]').forEach(e=>e.remove());}
 function setFormStatus(session:FormSession,message:string){const span=session.status.querySelector('span');if(span)span.textContent=message;}
 function queueForm(form:HTMLFormElement,session:FormSession,delay=800,manual=false){
  if(session.timer)clearTimeout(session.timer);session.timer=undefined;
  if(!usable(form)||scope()!==session.scope)return;
  if(manual)session.rateRetries=0;
  if(session.busy){session.queued=true;return;}
  session.timer=setTimeout(()=>{session.timer=undefined;void analyzeForm(form,session);},delay);
 }
 function retryDelay(value:Bag){const seconds=Number(value?.retryAfterSeconds);return Number.isFinite(seconds)&&seconds>0?Math.min(seconds,3600)*1000:11000;}
 function rateWait(form:HTMLFormElement,session:FormSession,value:Bag){
  const delay=retryDelay(value);session.retryAt=Date.now()+delay;session.review.textContent='Tentar novamente';
  setFormStatus(session,`Atena fará uma pausa de ${Math.ceil(delay/1000)} segundos entre análises. Seu preenchimento está preservado.`);
  if(session.rateRetries++<2){session.queued=true;}
 }
 function renderFormResult(form:HTMLFormElement,session:FormSession,result:AssistanceResult,signature:string){
  session.fingerprint=signature;session.result=result;const proposal=showProposal(result);clearSuggestions(form);
  if(!proposal){setFormStatus(session,pending.has(result.status)?'A análise ainda está em andamento. Consulte a mesma análise quando quiser.':resultMessage(result.status));return;}
  setFormStatus(session,[proposal.message,...proposal.questions].filter(Boolean).join(' ')||'Sugestões para você revisar.');
  for(const suggestion of proposal.suggestions){const currentRequest=collect(form,session);if(!currentRequest||session.dismissed.has(`${semanticKey(currentRequest)}:${suggestion.id}`))continue;const currentValue=currentRequest.form.fields[suggestion.field];const normalized=(v:unknown)=>JSON.stringify(typeof v==='string'?v.trim().replace(/\s+/g,' '):v);if(normalized(currentValue)===normalized(suggestion.value)||!canApply(form,suggestion,formContext(form)))continue;const card=document.createElement('section');card.className='atena-suggestion';card.dataset.atenaSuggestion=suggestion.id;const mark=textNode('strong',`Atena · ${suggestionLabel(form,suggestion)}`,'atena-mark');mark.prepend(image());card.append(mark,textNode('p',displaySuggestion(form,suggestion)),textNode('small',suggestion.reason));const buttons=document.createElement('div');buttons.className='button-row';
   const accept=(edit=false)=>{const fresh=collect(form,session);if(!fresh||scope()!==session.scope||formFingerprint(fresh)!==signature||Date.parse(proposal.expiresAt)<=Date.now()){clearSuggestions(form);setFormStatus(session,'O preenchimento mudou. Preservei sua edição; Atena pode analisar o novo contexto.');return;}applying.add(form);let accepted=false;try{accepted=applySuggestion(form,suggestion,formContext(form));}finally{applying.delete(form);}if(!accepted)return;clearSuggestions(form);const updated=collect(form,session);session.fingerprint=updated?formFingerprint(updated):'';if(updated){const remaining=proposal.suggestions.filter(item=>item.id!==suggestion.id&&item.field!==suggestion.field&&!session.dismissed.has(`${semanticKey(currentRequest)}:${item.id}`));const nextResult={...result,proposal:{...proposal,suggestions:remaining}};session.cache.set(semanticKey(updated),{request:updated,result:nextResult});renderFormResult(form,session,nextResult,session.fingerprint);}setFormStatus(session,'Sugestão colocada no campo. Confira as demais sugestões antes de salvar.');if(edit){const field=definitionFor(form)!.fields[suggestion.field];const target=controls(form,field.name||suggestion.field)[0];target?.closest('details')?.setAttribute('open','');target?.focus();}};
   buttons.append(button('Usar',()=>accept()),button('Editar no campo',()=>accept(true)),button('Dispensar',()=>{session.dismissed.add(`${semanticKey(currentRequest)}:${suggestion.id}`);card.remove();}));card.append(buttons);const field=definitionFor(form)!.fields[suggestion.field],target=controls(form,field.name||suggestion.field)[0];const hiddenDetails=target?.closest('details:not([open])');const anchor=hiddenDetails||target?.closest('fieldset')||target?.closest('label')||target;anchor?.after(card);
  }
 }
 async function analyzeForm(form:HTMLFormElement,session:FormSession){
  if(!usable(form)||session.scope!==scope())return;if(session.busy){session.queued=true;return;}
  let request=collect(form,session);if(!request){setFormStatus(session,sensitiveDomain(form)?'Você pode autorizar a análise somente deste preenchimento. Isso não inclui seu histórico nem altera os campos.':'Escreva o nome e o que deseja alcançar para Atena sugerir os próximos campos.');return;}
  const key=semanticKey(request),signature=formFingerprint(request);if(key!==session.retryKey){session.rateRetries=0;session.retryKey=key;}
  const cached=session.cache.get(key);if(cached&&(!cached.result.proposal||showProposal(cached.result))){renderFormResult(form,session,cached.result,signature);return;}
  const remaining=Math.max(0,session.retryAt-Date.now(),11000-(Date.now()-lastRequestAt));
  if(activeRequests||remaining){setFormStatus(session,'Atena aguarda a análise anterior e retomará este preenchimento automaticamente.');queueForm(form,session,Math.max(remaining,activeRequests?500:0));return;}
  session.busy=true;session.review.disabled=true;
  try{
   if(!automationReady(scope()))await bridge.refreshDiagnostics?.();
   if(!usable(form)||scope()!==session.scope)return;
   if(!automationReady(scope())){setFormStatus(session,'Atena está indisponível neste contexto. Você pode salvar manualmente.');return;}
   // Recollect after a diagnostic read; the human may have continued typing.
   const fresh=collect(form,session);if(!fresh||formFingerprint(fresh)!==signature){session.queued=true;return;}
   request=session.pendingRequest&&semanticKey(session.pendingRequest)===key?session.pendingRequest:request;
   session.pendingRequest=request;session.lastCall=Date.now();setFormStatus(session,'Atena está analisando este preenchimento…');
   const result=await resolveResult(request);const uncertain=pending.has(result.status)||result.status==='uncertain';if(!uncertain&&result.status!=='rate_limited')session.pendingRequest=undefined;
   if(showProposal(result)||['no_context','no_suggestions'].includes(result.status)){session.cache.set(key,{request,result});if(session.cache.size>20)session.cache.delete(session.cache.keys().next().value!);}
   const current=usable(form)&&scope()===session.scope?collect(form,session):null;if(!current||formFingerprint(current)!==signature){if(current)session.queued=true;return;}
   if(result.status==='rate_limited'){rateWait(form,session,result);return;}
   session.review.textContent=uncertain?'Conferir análise':reviewLabel(form);renderFormResult(form,session,result,signature);
  }catch(error){
   if(!['NETWORK','RATE_LIMITED'].includes((error as Bag)?.code))session.pendingRequest=undefined;
   if(usable(form)&&scope()===session.scope){if((error as Bag)?.code==='RATE_LIMITED')rateWait(form,session,error as Bag);else{session.review.textContent=session.pendingRequest?'Conferir análise':'Tentar novamente';setFormStatus(session,safeMessage(error));}}
  }finally{session.busy=false;session.review.disabled=false;if(session.queued){session.queued=false;queueForm(form,session,Math.max(800,session.retryAt-Date.now()));}}
 }
 function displaySuggestion(form:HTMLFormElement,suggestion:Proposal['suggestions'][number]){const field=definitionFor(form)?.fields[suggestion.field],values=Array.isArray(suggestion.value)?suggestion.value:[suggestion.value];if(!field?.kind)return values.join('\n');return values.map(id=>{const e=entities().find(e=>e.kind===field.kind&&e.id===id&&e.scope===scope());return e?.data.name||e?.data.title||'Sem vínculo';}).join(', ');}
 function fieldSession(event:Event){const target=event.target as HTMLElement,form=target?.closest?.('form') as HTMLFormElement|null;if(!form||!usable(form)||!definitions[form.id]||applying.has(form)||target.closest('[data-atena-suggestion],.atena-form-status'))return null;return {form,session:getSession(form)};}
 function onFieldEnd(event:Event){if((event.target as Element)?.closest?.('#proactive-alert'))queueMicrotask(refreshJourney);const found=fieldSession(event);if(found)queueForm(found.form,found.session);}
 function onInput(event:Event){const found=fieldSession(event);if(!found)return;const {form,session}=found;clearSuggestions(form);session.result=null;setFormStatus(session,'Sua edição foi preservada. Atena analisa após uma pausa no preenchimento.');queueForm(form,session,1400);}
 function onSubmit(event:Event){
  const form=event.target as HTMLFormElement,definition=definitionFor(form);if(!definition)return;const session=getSession(form);if(session.timer)clearTimeout(session.timer);session.queued=false;if(!form.checkValidity())return;
  const id=crypto.randomUUID(),request=collect(form,session);for(const [key,item]of submitted)if(item.form===form)submitted.delete(key);
  submitted.set(id,{id,form,request,scope:session.scope,kind:definition.kind,entityId:request?.form.entityId||form.dataset.id||null});if(submitted.size>32)submitted.delete(submitted.keys().next().value!);
  bridge.trackSubmission?.(id);
 }
 function onSubmitEnd(event:Event){for(const saved of submitted.values())if(saved.form===event.target)bridge.finishSubmission?.(saved.id);}
 function onClose(event:Event){const target=event.target as HTMLElement;for(const form of target.querySelectorAll?.('form')||[]){const session=sessions.get(form);if(session?.timer)clearTimeout(session.timer);if(session)session.queued=false;delete(form as HTMLFormElement).dataset.atenaConsent;}refreshJourney();}
 const committedKinds:Record<string,string[]>={health_task:['task'],study_session:['study_log'],study_schedule:['study_schedule','study_plan','active_focus'],finance_obligation:['finance_obligation','finance_series'],source_document:['source'],checklist:['task'],project_relation:['project_relation'],project_references:['project','source'],finance_settlement:['finance_operation','finance_transaction','finance_obligation'],finance_transfer:['finance_operation','finance_transaction'],postpone:['followup','routine_occurrence'],day_context:['day_context']};
 function selectCommitted(saved:Submission,changed:Bag[]){
  const kinds=committedKinds[saved.kind]||[saved.kind];const candidates=changed.flatMap(ref=>entities().filter(row=>row.scope===saved.scope&&row.kind===ref.kind&&row.id===ref.id&&row.version===ref.version&&!row.deleted&&!ref.deleted&&kinds.includes(row.kind)));
  return candidates.find(row=>row.id===saved.entityId)||candidates.sort((a,b)=>kinds.indexOf(a.kind)-kinds.indexOf(b.kind)||a.id.localeCompare(b.id))[0];
 }
 function onCommitted(event:Event){
  const detail=(event as CustomEvent).detail;if(!detail||!Array.isArray(detail.changed)||typeof detail.operationId!=='string'||detail.automatic===true||seenCommits.has(detail.operationId))return;
  seenCommits.add(detail.operationId);if(seenCommits.size>100)seenCommits.delete(seenCommits.values().next().value!);
  const matches:Array<{saved:Submission;changed:Bag[]}>=[];
  for(const link of detail.interactions||[]){const saved=submitted.get(link.id);if(saved&&saved.scope===detail.scope&&Array.isArray(link.changed))matches.push({saved,changed:link.changed});}
  // Compatibility for the isolated harness; production always provides receipt correlation.
  if(!bridge.trackSubmission&&!matches.length){const possible=[...submitted.values()].filter(saved=>saved.scope===detail.scope&&selectCommitted(saved,detail.changed));if(possible.length===1)matches.push({saved:possible[0],changed:detail.changed});}
  for(const {saved,changed}of matches){
   submitted.delete(saved.id);const key=`saved:${detail.operationId}:${saved.id}`,row=selectCommitted(saved,changed);if(!row)continue;
   journeyMessage(key,saved.scope,'Salvamento confirmado. Atena está verificando o próximo passo…',true);
   if(!saved.request){journeyMessage(key,saved.scope,'Salvamento confirmado. A análise deste domínio depende da sua autorização; nenhum campo foi alterado.');continue;}
   const request=copy(saved.request),definition=definitionFor(saved.form);request.requestId=crypto.randomUUID();request.trigger='saved';request.committedOperationId=detail.operationId;request.committedEntity={kind:row.kind,id:row.id,version:row.version};request.requestedFields=[];
   if(definition?.entityKind!==null&&row.kind===(definition?.entityKind||(saved.kind==='health_task'?'task':saved.kind))){request.form.entityId=row.id;request.form.entityVersion=row.version;}else{request.form.entityId=null;request.form.entityVersion=null;}
   request.references=request.references.flatMap(ref=>{const current=entities().find(e=>e.kind===ref.kind&&e.id===ref.id&&e.scope===saved.scope&&!e.deleted);return current?[{kind:current.kind,id:current.id,version:current.version}]:[];});
   if(!request.references.some(ref=>ref.kind===row.kind&&ref.id===row.id))request.references.unshift(request.committedEntity);request.references=request.references.slice(0,12);
   for(const old of continuations)if(old.saved.scope===saved.scope&&old.row.kind===row.kind&&old.row.id===row.id)old.cancelled=true;
   continuations.push({key,saved,request,row:request.committedEntity,retries:0,retryAt:0,cancelled:false,paused:false});
  }
  void processContinuations();
 }
 async function processContinuations(){
  if(processingContinuation||disposed)return;processingContinuation=true;
  try{while(!disposed){
   const work=continuations.find(item=>!item.cancelled&&!item.paused&&item.saved.scope===scope());if(!work)break;
   const {saved,request,key}=work,current=saved.scope;
   const finish=()=>{const index=continuations.indexOf(work);if(index>=0)continuations.splice(index,1);};
   const message=(text:string,busy=false,retry?:()=>void)=>{if(!journey||journey.key===key)journeyMessage(key,current,text,busy,retry);};
   if(!verifiedTarget(work.row,entities(),current)){message('Salvamento confirmado. O registro mudou depois; preservei a versão mais recente.');finish();continue;}
   if(!automationReady(current))await bridge.refreshDiagnostics?.();
   if(disposed||scope()!==current)break;
   if(!automationReady(current)){work.paused=true;message('Salvamento confirmado. Atena está indisponível agora; você pode continuar manualmente.',false,()=>{work.paused=false;work.retryAt=0;void processContinuations();});break;}
   const session=sessions.get(saved.form);if(session?.busy){await wait(500);continue;}
   const cached=saved.request&&session?.cache.get(semanticKey(saved.request)),prior=cached?.result||session?.result,priorProposal=prior&&showProposal(prior);
   if(prior&&priorProposal?.nextSteps.length&&(cached||session?.fingerprint===formFingerprint(saved.request!))){
    const next=copy(priorProposal.nextSteps[0]);if(next.target.kind==='current_form'&&next.target.id===saved.request!.form.instanceId)next.target=work.row;
    if((!journey||journey.key===key)&&offerJourney(next,prior,current)){finish();continue;}
   }
   const remaining=Math.max(0,work.retryAt-Date.now(),11000-(Date.now()-lastRequestAt));
   if(activeRequests||remaining){message('Salvamento confirmado. Atena aguarda a análise anterior para indicar o próximo passo…',true);await wait(Math.max(500,remaining));continue;}
   message('Salvamento confirmado. Atena está analisando o próximo passo…',true);
   try{
    const result=await resolveResult(request);if(work.cancelled){finish();continue;}
    if(scope()!==current){work.retryAt=Date.now();continue;}
    if(!verifiedTarget(work.row,entities(),current)){message('Salvamento confirmado. O registro mudou depois; preservei a versão mais recente.');finish();continue;}
    if(result.status==='rate_limited'&&work.retries++<2){work.retryAt=Date.now()+retryDelay(result);message('Salvamento confirmado. Atena retomará o próximo passo após o intervalo entre análises.',true);continue;}
    const proposal=showProposal(result),next=proposal?.nextSteps.find(step=>step.target.kind!=='current_form');
    if(next&&(!journey||journey.key===key)&&offerJourney(next,result,current)){finish();continue;}
    const resumable=pending.has(result.status)||result.status==='uncertain'||result.status==='rate_limited';
    message(proposal?[proposal.message,...proposal.questions].filter(Boolean).join(' ')||'Salvamento confirmado. Não há outra etapa necessária neste contexto.':`Salvamento confirmado. ${resultMessage(result.status)}`,false,resumable?()=>{work.paused=false;work.retries=0;work.retryAt=0;void processContinuations();}:undefined);
    if(resumable){work.paused=true;break;}finish();
   }catch(error){work.paused=true;message(`Salvamento confirmado. ${safeMessage(error)}`,false,()=>{work.paused=false;work.retryAt=0;void processContinuations();});break;}
  }}finally{processingContinuation=false;}
 }

 function discoverForms(){for(const form of liveForms)if(!form.isConnected){const session=sessions.get(form);if(session?.timer)clearTimeout(session.timer);liveForms.delete(form);}for(const form of document.querySelectorAll<HTMLFormElement>('form'))if(definitions[form.id]&&usable(form)&&!sessions.has(form))getSession(form);refreshJourney();}
 const observer=new MutationObserver(records=>{if(records.every(r=>host.contains(r.target)||journeyBox.contains(r.target)))return;discoverForms();});observer.observe(document.body,{childList:true,subtree:true});discoverForms();
 document.addEventListener('focusout',onFieldEnd);document.addEventListener('change',onFieldEnd);document.addEventListener('input',onInput);document.addEventListener('submit',onSubmit,true);document.addEventListener('submit',onSubmitEnd);document.addEventListener('close',onClose,true);window.addEventListener('gn:committed',onCommitted);
 const refresh=()=>{if(displayedScope!==scope()){for(const form of liveForms){const session=sessions.get(form);if(session?.scope!==scope()){clearSuggestions(form);if(session){if(session.timer)clearTimeout(session.timer);session.queued=false;setFormStatus(session,'Reabra este formulário no contexto correto para continuar com Atena.');}}}displayedScope=scope();renderConversation();void processContinuations();}else{contextLabel.textContent=scopeLabel(scope());send.disabled=conversations[scope()].busy||!!conversations[scope()].pendingApplication||!!conversations[scope()].pendingRequest||!manualAnalysisReady(scope());}refreshJourney();};ctx.renderHooks.push(refresh);
 const timer=setInterval(refresh,30000);
 return {open:()=>setOpen(true),refresh,dispose(){disposed=true;for(const form of liveForms){const session=sessions.get(form);if(session?.timer)clearTimeout(session.timer);}liveForms.clear();observer.disconnect();clearInterval(timer);document.removeEventListener('focusout',onFieldEnd);document.removeEventListener('change',onFieldEnd);document.removeEventListener('input',onInput);document.removeEventListener('submit',onSubmit,true);document.removeEventListener('submit',onSubmitEnd);document.removeEventListener('close',onClose,true);window.removeEventListener('gn:committed',onCommitted);journeyBox.remove();host.remove();delete document.body.dataset.atenaJourneyVisible;window.dispatchEvent(new window.CustomEvent('gn:atena-journey',{detail:{visible:false}}));}};
}
