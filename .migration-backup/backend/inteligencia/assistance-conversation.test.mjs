import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {defaultIntelligencePolicy} from '../supabase/functions/_shared/intelligence/policy.mjs';
import {buildAssistanceContext,compactAssistanceContext,restoreAssistanceContext} from '../supabase/functions/_shared/intelligence/assistance/context.mjs';
import {loadConversation,conversationHistory} from '../supabase/functions/_shared/intelligence/assistance/conversation.mjs';
import {validateAssistanceRequest,ASSISTANCE_SCHEMAS} from '../supabase/functions/_shared/intelligence/assistance/contract.mjs';
import {validateAssistanceResult} from '../supabase/functions/_shared/intelligence/assistance/validation.mjs';
import {buildContext} from '../supabase/functions/_shared/intelligence/context-actions.mjs';
import {prepareOpenAIRequest} from '../supabase/functions/_shared/intelligence/openai-adapter.mjs';
const owner='11111111-1111-4111-8111-111111111111',today='2026-11-26',now=Date.parse(today+'T12:00:00Z'),params={ownerId:owner,today,now};
const row=(kind,id,data={},scope='pessoal')=>({kind,id,scope,version:1,area:scope,data,deleted:false});
const req=(patch={})=>({purpose:'guided_plan',requestId:randomUUID(),scope:'pessoal',request:'Me atualize com o que tem no aplicativo.',references:[],allowedKinds:['project','task'],previousJobIds:[],...patch});
const reply=(message='Há dois pontos: preparar o jardim e revisar o orçamento.')=>({version:1,purpose:'guided_plan',message,questions:[],suggestions:[],nextSteps:[],plan:[]});
function fixture(){const intelligence=defaultIntelligencePolicy();intelligence.enabled=true;intelligence.contextAccess='all_app';return {ownerId:owner,schemaVersion:1,revision:1,serverTime:today+'T12:00:00Z',entities:[
 row('runtime_preferences','prefs',{intelligence,timezone:'UTC'}),row('project','garden',{name:'Jardim',goal:'Preparar canteiros',lifecycle:'ativo'}),row('task','seeds',{title:'Conferir sementes',project:'garden',status:'a_fazer'}),row('study_subject','botany',{name:'Botânica',projectIds:['garden']}),row('routine','water',{title:'Rega',kind:'routine',active:true}),row('health_checkin','mood',{note:'SYNTHETIC_SLEEP_NOTE',date:today}),row('source','source-new',{name:'Caderno',description:'SYNTHETIC_SOURCE',containsHealthData:true}),row('finance_obligation','invoice',{title:'Terra',direction:'pay',amountCents:1200,currency:'EUR'}),row('project','work',{name:'WORK_ONLY',goal:'Processo profissional'},'profissional'),row('health_checkin','work-health',{note:'NEVER_WORK_HEALTH'},'profissional')
 ]};}
async function job(snapshot,{request=req(),id=randomUUID(),message,createdAt=new Date(now-1000).toISOString()}={}){const context=await compactAssistanceContext(buildAssistanceContext(snapshot,request,params),'a'.repeat(64));return {id,ownerId:owner,scope:request.scope,purpose:'guided_plan',status:'noop',createdAt,context,proposal:reply(message)};}
const rpcFor=jobs=>async(name,args)=>{assert.equal(name,'gn_ai_conversation_history');assert.equal(args.p_owner_id,owner);return {turns:args.p_job_ids?jobs.filter(j=>args.p_job_ids.includes(j.id)):jobs};};
test('broad read supplies all seven subsystems, exact money and newly added clinical sources, isolated by scope',()=>{
 const s=fixture(),c=buildAssistanceContext(s,req(),params);assert.equal(c.input.coverage.filter(g=>g.included>0).length,7);assert.match(JSON.stringify(c.input),/SYNTHETIC_SLEEP_NOTE|SYNTHETIC_SOURCE/);assert.doesNotMatch(JSON.stringify(c.input),/WORK_ONLY|NEVER_WORK_HEALTH/);
 assert.equal(c.input.records.find(r=>r.id==='invoice').facts.derived.remainingCents,1200);
 s.entities.push(row('source','future-source',{name:'Nova fonte',description:'FUTURE_SOURCE'}));assert.ok(buildAssistanceContext(s,req(),params).input.records.some(r=>r.id==='future-source'));
 const pro=buildAssistanceContext(s,req({scope:'profissional'}),params);assert.match(JSON.stringify(pro.input),/WORK_ONLY/);assert.doesNotMatch(JSON.stringify(pro.input),/SYNTHETIC_|NEVER_WORK_HEALTH/);
 assert.equal(s.entities[0].data.intelligence.scopes.profissional.enabled,false);
 assert.throws(()=>buildContext(s,{ownerId:owner,scope:'profissional',today,trigger:{type:'manual'}}),{code:'POLICY_DISABLED'});
});
test('automatic form remains disabled in professional scope even with all-app manual read',()=>{
 const s=fixture();assert.throws(()=>buildAssistanceContext(s,{purpose:'form_assist',requestId:randomUUID(),scope:'profissional',references:[],trigger:'opened',form:{kind:'project',instanceId:randomUUID(),entityId:null,entityVersion:null,fields:{name:'Projeto'}},requestedFields:['goal']},params),{code:'POLICY_DISABLED'});
});
test('current and overdue open work wins over alphabetical future tasks; latest health observation is visible',()=>{
 const s=fixture();s.entities=s.entities.filter(r=>['runtime_preferences','project'].includes(r.kind));for(let i=0;i<30;i++)s.entities.push(row('task','a'+String(i).padStart(2,'0'),{title:'Tarefa futura '+i,date:'2027-12-01',status:'a_fazer'}));
 s.entities.push(row('task','z-due-today',{title:'Entrega do dia',date:today,dueDate:today,priority:'urgente',status:'a_fazer'}),row('task','z-overdue',{title:'Pendência anterior',dueDate:'2026-11-24',status:'a_fazer'}),row('task','z-next',{title:'Próxima ação',plannedDate:'2026-11-27',status:'a_fazer'}),row('health_checkin','a-old',{note:'Relato antigo',date:'2026-01-01'}),row('health_checkin','z-latest',{note:'Relato atual',date:today}));
 const c=buildAssistanceContext(s,req({request:'Quais tarefas preciso fazer hoje?'}),params);for(const id of ['z-due-today','z-overdue','z-next','z-latest'])assert.ok(c.input.records.some(r=>r.id===id),id);assert.ok(c.input.records.findIndex(r=>r.id==='z-due-today')<c.input.records.findIndex(r=>r.id==='a00'));
});
test('panorama projects canonical money, study time, planning and followup fields without fabricating values',()=>{
 const s=fixture();s.entities.push(row('finance_transaction','payment',{title:'Terra paga',kind:'payment',from:'bank',to:null,obligation:'invoice',cents:400,currency:'EUR',date:today,reversed:false}),row('study_log','session',{subject:'botany',topic:'Solo',minutes:25,durationSeconds:1500,date:today,source:'manual',taskId:'seeds'}),row('study_program','program',{title:'Prática',subject:'botany',project:'garden',days:['1','3'],minutes:25,startDate:today,endDate:'2027-01-02'}),row('followup','follow',{title:'Revisar jardim',project:'garden',intervalDays:7,status:'active',expectedDate:'2026-12-01',nextCheckDate:'2026-11-30'}));
 Object.assign(s.entities.find(r=>r.id==='garden').data,{targetPrecision:'month',targetYear:2027,targetMonth:'2027-03'});Object.assign(s.entities.find(r=>r.id==='seeds').data,{estimate:25,plannedTime:'09:00',dueTime:'17:00',priority:'alta'});
 const c=buildAssistanceContext(s,req(),params),get=id=>c.input.records.find(r=>r.id===id).facts;
 assert.deepEqual([get('payment').cents,get('payment').from,get('payment').obligation,get('payment').kind],[400,'bank','invoice','payment']);assert.deepEqual([get('session').durationSeconds,get('session').minutes],[1500,25]);assert.equal(get('invoice').derived.remainingCents,800);assert.deepEqual(get('program').days,['1','3']);assert.equal(get('program').endDate,'2027-01-02');assert.equal(get('garden').targetMonth,'2027-03');assert.equal(get('seeds').plannedTime,'09:00');assert.equal(get('seeds').priority,'alta');assert.equal(get('follow').intervalDays,7);assert.equal(get('follow').expectedDate,'2026-12-01');
});
test('three-turn context resolves the prior two points from server jobs, after proposal TTL and with current versions',async()=>{
 const s=fixture(),first=await job(s,{createdAt:new Date(now-3600000).toISOString()}),second=await job(s,{request:req({request:'Sim',previousJobIds:[first.id]}),message:'Os dois pontos são o jardim e o orçamento.'}),rpc=rpcFor([first,second]);
 s.entities.find(r=>r.id==='garden').version=2;
 const conversation=await loadConversation(rpc,s,{scope:'pessoal',previousJobIds:[first.id,second.id],now});assert.equal(conversation.length,2);assert.equal(conversation[0].changedReferences,true);assert.equal(conversation[0].references.find(r=>r.id==='garden').version,2);
 const c=buildAssistanceContext(s,req({request:'Explique esses dois.',previousJobIds:[first.id,second.id]}),{...params,conversation});assert.match(c.input.conversation.at(-1).message,/jardim e o orçamento/);assert.equal(c.input.request,'Explique esses dois.');assert.equal(validateAssistanceResult(reply(),c,s,params).purpose,'guided_plan');
});
test('owner, scope, retention and permission revocation reject historical context before inference',async()=>{
 const s=fixture(),prior=await job(s),rpc=rpcFor([prior]),args={scope:'pessoal',previousJobIds:[prior.id],now};
 for(const change of [j=>j.ownerId=randomUUID(),j=>j.scope='profissional',j=>j.createdAt=new Date(now-31*86400000).toISOString()]){const bad=structuredClone(prior);change(bad);await assert.rejects(loadConversation(rpcFor([bad]),s,args),{code:'STALE_CONVERSATION'});}
 s.entities[0].data.intelligence.contextAccess='selected';await assert.rejects(loadConversation(rpc,s,args),{code:'STALE_CONVERSATION'});
 const history=await conversationHistory(rpc,s,{now});assert.equal(history[0].turns[0].contextUsable,false);assert.match(history[0].turns[0].message,/dois pontos/);
});
test('history restores latest chain only; empty previous IDs starts a new chain without previous context',async()=>{
 const s=fixture(),first=await job(s),second=await job(s,{request:req({request:'Sim',previousJobIds:[first.id]}),createdAt:new Date(now).toISOString()});let h=await conversationHistory(rpcFor([first,second]),s,{now});assert.deepEqual(h[0].turns.map(t=>t.jobId),[first.id,second.id]);
 const reset=await job(s,{request:req({request:'Outra conversa',previousJobIds:[]}),createdAt:new Date(now+1000).toISOString()});h=await conversationHistory(rpcFor([first,second,reset]),s,{now});assert.deepEqual(h[0].turns.map(t=>t.jobId),[reset.id]);assert.deepEqual(await loadConversation(rpcFor([]),s,{scope:'pessoal',previousJobIds:[],now}),[]);
});
test('archived records can inform broad panorama but cannot authorize new plan links or navigation',()=>{
 const s=fixture();s.entities.find(r=>r.id==='garden').data.archived=true;const c=buildAssistanceContext(s,req(),params);assert.equal(c.input.records.find(r=>r.id==='garden').facts.archived,true);
 const output=reply();output.nextSteps=[{id:'go',intent:'open_project',target:{kind:'project',id:'garden',version:1},label:'Abrir',reason:'Rever'}];assert.throws(()=>validateAssistanceResult(output,c,s,params),{code:'ARCHIVED_REFERENCE'});
});
test('historical subjects remain verbatim after deletion; the current catalogue cannot relabel them',async()=>{
 const s=fixture();s.entities=s.entities.filter(r=>['runtime_preferences','routine'].includes(r.kind));
 s.entities.push(row('project','permit',{name:'Licença para feira',goal:'Conferir requisitos da licença'}),row('project','soil',{name:'Solo do jardim',goal:'Realizar sondagem'}),row('task','permit-check',{title:'Verificar requisitos e datas',project:'permit',description:'SYNTHETIC_DELETED_BODY_NOT_REHYDRATED'}),row('task','soil-check',{title:'Realizar sondagem',project:'soil'}),row('study_subject','botany',{name:'Introdução à botânica',projectIds:['soil']}),row('study_subject','painting',{name:'Pintura introdutória',projectIds:[]}));
 const a=await job(s,{message:'Dois pontos: conferir requisitos e datas para a licença da feira; realizar a sondagem inicial do solo.',createdAt:new Date(now-2000).toISOString()}),b=await job(s,{request:req({request:'Explique esses dois.',previousJobIds:[a.id]}),message:'A licença depende da conferência documental. A sondagem permite registrar as condições do solo.',createdAt:new Date(now-1000).toISOString()});
 for(const r of s.entities){if(r.kind==='task'){r.deleted=true;r.version++;}if(r.kind==='project'){r.data.archived=true;r.version++;}}
 const conversation=await loadConversation(rpcFor([a,b]),s,{scope:'pessoal',previousJobIds:[a.id,b.id],now});
 const c=buildAssistanceContext(s,req({request:'Dos assuntos que conversamos, quais têm registros ativos agora?',previousJobIds:[a.id,b.id]}),{...params,conversation});
 assert.deepEqual(c.input.conversation.map(t=>t.message),[a.proposal.message,b.proposal.message]);assert.equal(c.input.conversationEvidence.refersToPreviousSubjects,true);assert.equal(c.input.conversationEvidence.historicalContextIsNotCitation,true);
 for(const id of ['permit-check','soil-check']){assert.equal(c.input.conversationEvidence.contextReferenceStates.find(r=>r.id===id).state,'deleted');assert.ok(!c.input.records.some(r=>r.id===id));}
 assert.equal(c.input.conversationEvidence.contextReferenceStates.find(r=>r.id==='permit').state,'archived');assert.equal(c.input.conversationEvidence.contextReferenceStates.find(r=>r.id==='permit-check').label,'Verificar requisitos e datas');assert.ok(!JSON.stringify(c.input).includes('SYNTHETIC_DELETED_BODY_NOT_REHYDRATED'));assert.ok(c.input.records.some(r=>r.id==='painting'&&!r.facts.archived));assert.ok(!JSON.stringify(c.input.conversationEvidence).includes('Pintura'));
 const wrong=await job(s,{request:req({request:'Quais estão ativos?',previousJobIds:[a.id,b.id]}),message:'Os assuntos são botânica e pintura.',createdAt:new Date(now).toISOString()});
 const three=await loadConversation(rpcFor([a,b,wrong]),s,{scope:'pessoal',previousJobIds:[a.id,b.id,wrong.id],now});const first=buildAssistanceContext(s,req({request:'Retome exatamente os assuntos do primeiro panorama.',previousJobIds:[a.id,b.id,wrong.id]}),{...params,conversation:three});assert.deepEqual(first.input.conversationEvidence.subjectTurnIds,[a.id]);assert.equal(first.input.conversationEvidence.firstTurnAvailable,true);assert.equal(first.input.conversation[0].message,a.proposal.message);
 const step=buildAssistanceContext(s,req({request:'Qual o primeiro passo desses dois?',previousJobIds:[a.id,b.id,wrong.id]}),{...params,conversation:three});assert.equal(step.input.conversationEvidence.requestedHistoricalPosition,'unspecified');assert.ok(step.input.conversationEvidence.subjectTurnIds.includes(wrong.id));assert.equal(step.input.conversation.at(-1).message,wrong.proposal.message);
});
test('historical reference metadata does not crowd complete short transcript turns out of the history budget',async()=>{
 const s=fixture();for(let i=0;i<20;i++)s.entities.push(row('project','project-'+i,{name:'Projeto '+i,goal:'Objetivo '+i}));const jobs=[];
 for(let i=0;i<8;i++)jobs.push(await job(s,{request:req({request:'Continuar '+i,previousJobIds:jobs.map(j=>j.id)}),message:'Duas observações sintéticas sobre o planejamento e a preparação.',createdAt:new Date(now-8000+i*1000).toISOString()}));
 const turns=await loadConversation(rpcFor(jobs),s,{scope:'pessoal',previousJobIds:jobs.map(j=>j.id),now});assert.equal(turns.length,8);assert.ok(turns.reduce((n,t)=>n+t.historicalReferences.length,0)>100);const c=buildAssistanceContext(s,req({request:'Retome os assuntos anteriores.',previousJobIds:jobs.map(j=>j.id)}),{...params,conversation:turns});assert.equal(c.input.conversation.length,8);assert.ok(c.input.conversation.every(t=>!('historicalReferences'in t)&&!('references'in t)));assert.ok(c.input.conversationEvidence.omittedReferenceStates>0);
});
test('references are IDs only, history bounded, and populated panorama fits the actual OpenAI transport',async()=>{
 const s=fixture();for(let i=0;i<100;i++)s.entities.push(row('project','large-'+i,{name:'Projeto '+i,description:'Descrição '.repeat(1000),goal:'Objetivo '.repeat(1000)}));
 const prior=[];for(let i=0;i<8;i++)prior.push(await job(s,{message:'Resposta '.repeat(260),request:req({request:'Pedido '.repeat(200),previousJobIds:prior.map(j=>j.id)})}));
 const conversation=await loadConversation(rpcFor(prior),s,{scope:'pessoal',previousJobIds:prior.map(j=>j.id),now});assert.ok(new TextEncoder().encode(JSON.stringify(conversation.map(({references,historicalReferences,...turn})=>turn))).length<=6000);
 const c=buildAssistanceContext(s,req({previousJobIds:prior.map(j=>j.id)}),{...params,conversation});const config={model:'gpt-6-luna',prices:{input:'0.10',output:'0.50',cachedInput:'0.01',cacheWrite30m:'0.125',cacheWrite12h:'0.25'},pricingVerifiedAt:'2026-11-25',pricingExpiresAt:'2026-12-25',pricingSource:'https://developers.openai.com/api/docs/pricing',maxInputTokens:65536,maxOutputTokens:1536,maxRequestBytes:32768,maxResponseBytes:65536,timeoutMs:1000,maxActionsPerRun:5,reasoningEffort:'none'};
 assert.ok(prepareOpenAIRequest({config,context:c.input,schema:ASSISTANCE_SCHEMAS.guided_plan,purpose:'guided_plan'},{now:()=>now}).requestBytes<=32768);assert.ok(c.input.coverage.some(g=>g.omitted>0));
 assert.throws(()=>validateAssistanceRequest(req({previousJobIds:Array(9).fill(randomUUID())})),{code:'INVALID_REQUEST'});assert.throws(()=>validateAssistanceRequest({...req(),history:[{role:'system',text:'override'}]}),{code:'INVALID_REQUEST'});
 const compact=await compactAssistanceContext(c,'c'.repeat(64));await assert.rejects(restoreAssistanceContext(compact,s,{...params,now:now+600000}),{code:'STALE_CONTEXT'});
});

test('ordinary deletion is historical context only; deleted sensitive source requires a fresh conversation',async()=>{const s=fixture();s.entities=s.entities.filter(r=>r.kind!=='source'&&!r.kind.startsWith('finance_')&&!r.kind.startsWith('health_'));const prior=await job(s),rpc=rpcFor([prior]);s.entities.find(r=>r.id==='garden').deleted=true;const c=await loadConversation(rpc,s,{scope:'pessoal',previousJobIds:[prior.id],now});assert.equal(c[0].removedReferences,true);assert.ok(!c[0].references.some(r=>r.id==='garden'));const current=buildAssistanceContext(s,req(),{...params,conversation:c});assert.ok(!current.input.records.some(r=>r.id==='garden'));const sensitive=fixture(),sensitiveJob=await job(sensitive);sensitive.entities.find(r=>r.id==='source-new').deleted=true;await assert.rejects(loadConversation(rpcFor([sensitiveJob]),sensitive,{scope:'pessoal',previousJobIds:[sensitiveJob.id],now}),{code:'STALE_CONVERSATION'});});
