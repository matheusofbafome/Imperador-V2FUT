import test from 'node:test';
import assert from 'node:assert/strict';
import {createIntelligenceGateway,normalizeIntelligenceStatus} from '../supabase/functions/_shared/intelligence/http.mjs';
import {buildContext,planProposal} from './context-actions.mjs';
import {defaultIntelligencePolicy} from '../supabase/functions/_shared/intelligence/policy.mjs';

const ownerId='11111111-1111-4111-8111-111111111111',otherOwner='22222222-2222-4222-8222-222222222222',jobId='33333333-3333-4333-8333-333333333333',requestId='44444444-4444-4444-8444-444444444444',day='2030-04-05';
const clone=x=>JSON.parse(JSON.stringify(x));
const ref=(kind,id)=>({kind,id,version:1});
const row=(kind,id,data,scope='pessoal')=>({kind,id,scope,area:scope,version:1,data:{id,area:scope,...data},deleted:false});
const action=patch=>({id:'a1',type:'create_task',reason:'Preparar próxima ação.',references:[ref('project','project-a')],taskId:null,priority:null,title:'Conferir referência',projectId:'project-a',sectionId:null,studySubjectId:null,plannedDate:null,plannedTime:null,dateEvidence:null,timeEvidence:null,...patch});
function harness(actions=[action()]){
 const calls=[],policy=defaultIntelligencePolicy();policy.enabled=true;policy.scopes.pessoal.mode='preview';policy.scopes.pessoal.maxActionsPerDay=5;
 let snapshot={ownerId,revision:1,actionsUsedToday:0,serverTime:day+'T12:00:00Z',entities:[row('runtime_preferences','prefs',{intelligence:policy,timezone:'Europe/Paris'}),row('project','project-a',{name:'Projeto de teste',goal:'Resultado',criteria:'Critério',lifecycle:'ativo'}),row('task','task-a',{title:'Tarefa existente',project:'project-a',status:'a_fazer',priority:'alta',date:'',dueType:'meta',plannedDate:'',plannedTime:'',estimate:25,planningFlexible:true,dependsOn:[],checklist:[]}),row('project','work-project',{name:'Projeto profissional reservado',goal:'Resultado',lifecycle:'ativo'},'profissional'),row('task','work-task',{title:'Tarefa profissional',project:'work-project',status:'a_fazer',priority:'normal'},'profissional'),row('health_checkin','health-private',{date:day,notes:'HEALTH_RECORD_NOT_PUBLIC'})]};
 const context=buildContext(snapshot,{ownerId,scope:'pessoal',today:day,trigger:{type:'daily',date:day,refs:[]}});
 const job={id:jobId,ownerId,scope:'pessoal',status:'proposed',result:{context,proposal:{version:1,actions},summary:'Revisão disponível',privatePrompt:'PROMPT_NOT_PUBLIC'},journal:[],batch:null,createdAt:day+'T10:00:00Z',expiresAt:'2030-05-05T10:00:00Z'};
 let loseApply=false,loseUndo=false,wrongOwner=false,storedReceipt=null,beforeSnapshot=null;
 const status=()=>({configured:true,enabled:true,state:'ready',month:'2030-04',spentMicrousd:123,reservedMicrousd:20,admissionLimitMicrousd:13500000,hardLimitMicrousd:15000000,privateConfig:'SECRET_NOT_PUBLIC',jobs:[{contextCurrent:true,...job,actions:clone(job.result.proposal.actions),summary:job.result.summary,canApply:job.status==='proposed',canUndo:job.status==='applied'}]});
 const rpc=async(name,args)=>{
  calls.push({name,args:clone(args)});assert.equal(args.p_owner_id,ownerId);
  if(name==='gn_ai_status')return status();
  if(name==='gn_ai_detail')return clone({...job,ownerId:wrongOwner?otherOwner:ownerId});
  if(name==='gn_ai_validation_snapshot'){const hook=beforeSnapshot;beforeSnapshot=null;if(hook)await hook();return clone(snapshot);}
  if(name==='gn_ai_review_request')return {id:job.id,status:job.status,replayed:calls.filter(c=>c.name===name).length>1,prompt:'SECRET_NOT_PUBLIC'};
  if(name==='gn_ai_dismiss'){job.status='cancelled';return {status:'cancelled',journal:'SECRET_NOT_PUBLIC'};}
  if(name==='gn_ai_commit'){
   assert.equal(args.p_reviewed,true);assert.ok(args.p_links.some(link=>link.fromId==='work-task'&&link.toId==='work-project'),'complete validation snapshot must preserve unrelated authorized links');
   if(job.batch){assert.equal(args.p_operation_id,job.batch.operationId);assert.equal(args.p_request_hash,job.batch.requestHash);return {...storedReceipt,replayed:true};}
   assert.equal(args.p_base_revision,snapshot.revision);for(const change of args.p_changes){assert.equal(change.scope,'pessoal');assert.equal(change.deleted,false);const old=snapshot.entities.find(r=>r.kind===change.kind&&r.id===change.id);assert.equal(change.expectedVersion,old?.version??null);if(old){old.data=clone(change.data);old.version++;}else snapshot.entities.push({...clone(change),version:1,deleted:false});}
   snapshot.revision++;snapshot.actionsUsedToday+=args.p_changes.length;job.status='applied';job.journal=clone(args.p_journal);job.batch={operationId:args.p_operation_id,requestHash:args.p_request_hash,status:'applied',appliedRevision:snapshot.revision,undoOperationId:null,undoHash:null};storedReceipt={revision:snapshot.revision,journal:job.journal,entities:clone(snapshot.entities)};
   if(loseApply){loseApply=false;throw Error('Connection lost after commit; PRIVATE_SQL_NOT_PUBLIC');}return storedReceipt;
  }
  if(name==='gn_ai_undo'){
   for(const change of args.p_changes){const old=snapshot.entities.find(r=>r.kind===change.kind&&r.id===change.id);assert.equal(change.expectedVersion,old.version);old.data=clone(change.data);old.deleted=change.deleted;old.version++;}snapshot.revision++;job.status='undone';job.batch.status='undone';job.batch.undoOperationId=args.p_operation_id;job.batch.undoHash=args.p_request_hash;if(loseUndo){loseUndo=false;throw Error('Connection lost after undo');}return {revision:snapshot.revision,entities:clone(snapshot.entities)};
  }
  throw Error('Unexpected RPC '+name);
 };
 const gateway=createIntelligenceGateway({rpc,today:s=>{assert.ok(s.entities.some(e=>e.id==='health-private'));return day;}});
 return {gateway,job,calls,get snapshot(){return snapshot;},set snapshot(value){snapshot=value;},loseApply:()=>{loseApply=true;},loseUndo:()=>{loseUndo=true;},wrongOwner:()=>{wrongOwner=true;},beforeSnapshot:hook=>{beforeSnapshot=hook;}};
}
const rejects=(fn,code)=>assert.rejects(fn,error=>error.code===code);

test('reflection-only job remains proposed, cannot apply tasks, and public view rechecks consent/version/day',async()=>{
 const a=action({type:'select_reflection',title:null,projectId:null,references:[ref('source','phrase-source')]}),h=harness([a]);
 h.snapshot.entities[0].data.intelligence.scopes.pessoal.allowedSourceIds=['phrase-source'];
 h.snapshot.entities.push(row('source','phrase-source',{name:'Trecho sintético',description:'Retome um passo quando desejar.',reflectionEligible:true,reflectionType:'authorial',reference:'Autoria sintética'}));
 const context=buildContext(h.snapshot,{ownerId,scope:'pessoal',today:day,trigger:{type:'daily',date:day,refs:[]}}),proposal={version:1,actions:[a]};
 h.job.result={context,proposal,plan:planProposal(proposal,context,h.snapshot,{ownerId,scope:'pessoal',today:day,operationId:'reflection-test'})};
 let status=await h.gateway.status(ownerId);assert.equal(status.jobs[0].status,'proposed');assert.equal(status.jobs[0].canApply,false);assert.equal(status.reflection.text,'Retome um passo quando desejar.');assert.equal(status.reflection.sourceId,'phrase-source');assert.equal(status.jobs[0].actions[0].reason,'Trecho escolhido entre suas fontes autorizadas.');
 h.snapshot.entities[0].data.intelligence.scopes.pessoal.allowedSourceIds=[];status=await h.gateway.status(ownerId);assert.equal(status.reflection,null);
 h.snapshot.entities[0].data.intelligence.scopes.pessoal.allowedSourceIds=['phrase-source'];h.snapshot.entities.find(r=>r.id==='phrase-source').version++;assert.equal((await h.gateway.status(ownerId)).reflection,null);
 h.snapshot.entities.find(r=>r.id==='phrase-source').version--;h.job.result.context.input.today='2030-04-04';assert.equal((await h.gateway.status(ownerId)).reflection,null);
 assert.equal(h.calls.some(c=>c.name==='gn_ai_commit'),false);
});

test('public status exactly follows IntelligenceView and strips private job, prompt, guard, journal and account fields',async()=>{
 const h=harness(),status=await h.gateway.status(ownerId),wire=JSON.stringify(status);
 assert.deepEqual(Object.keys(status).sort(),['configured','enabled','state','month','spentMicrousd','reservedMicrousd','admissionLimitMicrousd','hardLimitMicrousd','jobs','reflection'].sort());assert.equal(status.jobs[0].canApply,true);assert.equal(status.jobs[0].canUndo,false);assert.doesNotMatch(wire,/PROMPT_NOT_PUBLIC|SECRET_NOT_PUBLIC|HEALTH_RECORD_NOT_PUBLIC|contextHash|ownerId|journal|references|privatePrompt|guard/);assert.equal(status.jobs[0].actions[0].reason,'Preparar próxima ação.');
});
test('priority remains a suggestion: public apply is disabled and direct apply performs no write',async()=>{
 const h=harness([action({type:'suggest_priority',taskId:'task-a',title:null,projectId:null,priority:'baixa',references:[ref('task','task-a')]})]);const view=await h.gateway.status(ownerId);assert.equal(view.jobs[0].canApply,false);assert.equal(view.jobs[0].actions[0].priority,'baixa');await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']}),'NO_MUTABLE_ACTIONS');assert.equal(h.snapshot.entities.find(r=>r.id==='task-a').data.priority,'alta');assert.equal(h.calls.some(c=>c.name==='gn_ai_commit'),false);
});
test('stale semantic context is not advertised as applicable and tells the user to reanalyze without another inference',async()=>{
 const h=harness();h.job.contextCurrent=false;const view=await h.gateway.status(ownerId),job=view.jobs[0];assert.equal(job.status,'proposed');assert.equal(job.canApply,false);assert.match(job.summary,/desatualizada.*Reavaliar contexto/);assert.equal(job.actions.length,1);assert.equal(job.actions[0].reason,'Preparar próxima ação.');assert.deepEqual(h.calls.map(c=>c.name),['gn_ai_status']);assert.doesNotMatch(JSON.stringify(view),/contextCurrent|contextHash|ownerId|guard/);
 const withoutGuard=normalizeIntelligenceStatus({...view,jobs:[{...job,canApply:true}]});assert.equal(withoutGuard.jobs[0].canApply,false);
 const current=normalizeIntelligenceStatus({...view,jobs:[{...job,contextCurrent:true,canApply:true,summary:'Proposta atual'}]});assert.equal(current.jobs[0].canApply,true);assert.equal(current.jobs[0].summary,'Proposta atual');
});
test('owner is separate from client input and mismatched private details never reach the snapshot or mutation RPC',async()=>{
 const h=harness();await rejects(()=>h.gateway.status(''),'UNAUTHORIZED');await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1'],ownerId:otherOwner}),'INVALID_REQUEST');assert.equal(h.calls.length,0);h.wrongOwner();await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']}),'NOT_FOUND');assert.deepEqual(h.calls.map(c=>c.name),['gn_ai_detail']);
});
test('application requires nonempty unique explicit selection and a proposed job',async()=>{
 const h=harness();for(const selectedActionIds of [undefined,[],['a1','a1']])await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds}),'INVALID_SELECTION');await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['missing']}),'INVALID_SELECTION');h.job.status='processing';await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']}),'JOB_NOT_APPLICABLE');assert.equal(h.calls.some(c=>c.name==='gn_ai_commit'),false);
});
test('selected preview action is validated against the complete owner snapshot and committed with full links and journal',async()=>{
 const h=harness([action(),action({id:'a2',title:'Segunda proposta'})]),result=await h.gateway.apply(ownerId,{jobId,selectedActionIds:['a2']});assert.equal(result.status,'applied');assert.equal(result.replayed,false);assert.equal(h.snapshot.entities.filter(r=>r.kind==='task'&&r.data.title==='Segunda proposta').length,1);assert.equal(h.snapshot.entities.some(r=>r.data.title==='Conferir referência'),false);const call=h.calls.find(c=>c.name==='gn_ai_commit');assert.equal(call.args.p_changes.length,1);assert.equal(call.args.p_journal[0].before,null);assert.match(call.args.p_operation_id,/^ai-review:/);assert.doesNotMatch(JSON.stringify(result),/journal|entities|source|guard|HEALTH/);
});
test('lost apply response replays by job and selection before rebuilding a stale command; different selection cannot reuse it',async()=>{
 const h=harness([action(),action({id:'a2',title:'Segunda proposta'})]);h.loseApply();await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']}),'SERVER_ERROR');const result=await h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']});assert.equal(result.replayed,true);assert.equal(h.calls.filter(c=>c.name==='gn_ai_commit').length,1);assert.equal(h.calls.filter(c=>c.name==='gn_ai_validation_snapshot').length,1);await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['a2']}),'IDEMPOTENCY_CONFLICT');
});
test('selection order has a stable operation identity and duplicate concurrent application does not duplicate tasks',async()=>{
 const h=harness([action(),action({id:'a2',title:'Outra ação'})]);const [a,b]=await Promise.all([h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1','a2']}),h.gateway.apply(ownerId,{jobId,selectedActionIds:['a2','a1']})]);assert.equal(a.operationId,b.operationId);assert.equal(h.snapshot.entities.filter(r=>r.kind==='task'&&r.id.startsWith('ai:')).length,2);assert.equal(h.snapshot.revision,2);
});
test('human edits and current daily limits prevent application without a partial commit',async()=>{
 const h=harness();h.snapshot.entities.find(r=>r.id==='project-a').version++;await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']}),'STALE_REFERENCE');assert.equal(h.calls.some(c=>c.name==='gn_ai_commit'),false);
 const limited=harness();limited.snapshot.actionsUsedToday=5;await rejects(()=>limited.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']}),'ACTION_LIMIT');assert.equal(limited.calls.some(c=>c.name==='gn_ai_commit'),false);
});
test('undo uses the authoritative journal and a complete snapshot, and lost undo responses replay safely',async()=>{
 const h=harness();await h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']});const created=h.job.journal[0].id;h.loseUndo();await rejects(()=>h.gateway.undo(ownerId,{jobId}),'SERVER_ERROR');const replay=await h.gateway.undo(ownerId,{jobId});assert.equal(replay.status,'undone');assert.equal(replay.replayed,true);assert.equal(h.snapshot.entities.find(r=>r.id===created).deleted,true);assert.equal(h.calls.filter(c=>c.name==='gn_ai_undo').length,1);assert.equal(h.snapshot.entities.find(r=>r.id==='work-task').deleted,false);
});
test('undo refuses later human edits and new references rather than deleting their work',async()=>{
 const h=harness();await h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']});const target=h.snapshot.entities.find(r=>r.id===h.job.journal[0].id);target.version++;target.data.title='Edição humana';await rejects(()=>h.gateway.undo(ownerId,{jobId}),'UNDO_CONFLICT');assert.equal(h.calls.some(c=>c.name==='gn_ai_undo'),false);
});
test('review only enqueues using an explicit request identity and dismissal is replayable without actions',async()=>{
 const h=harness();const first=await h.gateway.review(ownerId,{scope:'pessoal',requestId}),second=await h.gateway.review(ownerId,{scope:'pessoal',requestId});assert.equal(first.jobId,second.jobId);assert.equal(second.replayed,true);assert.equal(h.calls.some(c=>c.name==='gn_ai_commit'),false);assert.equal(h.calls[0].args.p_request_id,requestId);await h.gateway.dismiss(ownerId,{jobId});const replay=await h.gateway.dismiss(ownerId,{jobId});assert.equal(replay.replayed,true);assert.equal(h.calls.filter(c=>c.name==='gn_ai_dismiss').length,1);
});
test('RPC errors are mapped to fixed public messages without SQL or private payloads',async()=>{
 const gateway=createIntelligenceGateway({rpc:async()=>{throw Error('AI_CONTEXT_CHANGED private_sql secret_content');},today:()=>day});await assert.rejects(()=>gateway.status(ownerId),error=>error.code==='STALE_CONTEXT'&&error.status===409&&!/private_sql|secret_content/.test(error.message));assert.throws(()=>normalizeIntelligenceStatus({month:'2030-04',jobs:[]}),error=>error.code==='SERVER_ERROR');
});

test('a concurrent commit between detail and snapshot is recognized as the same reviewed operation',async()=>{
 const h=harness();h.beforeSnapshot(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']}));const result=await h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']});assert.equal(result.replayed,true);assert.equal(result.status,'applied');assert.equal(h.calls.filter(c=>c.name==='gn_ai_commit').length,1);
});
test('a concurrent undo between detail and snapshot is recognized without treating it as a human conflict',async()=>{
 const h=harness();await h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']});h.beforeSnapshot(()=>h.gateway.undo(ownerId,{jobId}));const result=await h.gateway.undo(ownerId,{jobId});assert.equal(result.replayed,true);assert.equal(result.status,'undone');assert.equal(h.calls.filter(c=>c.name==='gn_ai_undo').length,1);
});
test('a substituted scope or owner snapshot cannot apply a proposal from a different context',async()=>{
 const h=harness();h.job.scope='profissional';await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']}),'STALE_CONTEXT');assert.equal(h.calls.some(c=>c.name==='gn_ai_commit'),false);h.job.scope='pessoal';h.snapshot.ownerId=otherOwner;await rejects(()=>h.gateway.apply(ownerId,{jobId,selectedActionIds:['a1']}),'FORBIDDEN');
});
test('malformed public action collections and unknown priority values never enable application',async()=>{
 const h=harness([action({type:'suggest_priority',priority:'inventada'})]);const view=await h.gateway.status(ownerId);assert.equal(view.jobs[0].actions[0].priority,null);assert.equal(view.jobs[0].canApply,false);const raw={...view,jobs:[{...view.jobs[0],status:'proposed',canApply:true,actions:null}]};assert.equal(normalizeIntelligenceStatus(raw).jobs[0].canApply,false);
});
