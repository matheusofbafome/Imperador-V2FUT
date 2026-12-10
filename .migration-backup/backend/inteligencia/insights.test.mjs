import test from 'node:test';
import assert from 'node:assert/strict';
import {buildContext,planProposal,buildUndoCommand} from './context-actions.mjs';
import {defaultIntelligencePolicy,validateIntelligencePolicy} from '../supabase/functions/_shared/intelligence/policy.mjs';
import {prepareCommand} from '../supabase/functions/_shared/validation.mjs';
const ownerId='synthetic-owner',scope='pessoal',today='2030-04-05';
const row=(kind,id,data={},area=scope)=>({kind,id,version:1,scope:area==='profissional'?'profissional':'pessoal',area,deleted:false,data:{id,area,...data}});
function fixture(){const p=defaultIntelligencePolicy();p.enabled=true;p.scopes.pessoal.enabled=true;p.scopes.pessoal.allowedSourceIds=['source-a'];return {ownerId,revision:1,serverTime:today+'T10:00:00Z',entities:[row('runtime_preferences','prefs',{intelligence:p}),row('project','project-a',{name:'Projeto sintético',goal:'Entregar resultado',criteria:'Critério',lifecycle:'ativo'}),row('task','task-a',{title:'Ação sintética',project:'project-a',status:'a_fazer',priority:'normal',done:false}),row('study_subject','subject-a',{name:'Matéria sintética',projectIds:['project-a']}),row('routine','routine-a',{title:'Rotina sintética',kind:'routine',active:true,days:[5],minutes:10,steps:[{id:'step-a',text:'Preparar material'}]}),row('source','source-a',{name:'Fonte sintética',description:'Referência autorizada.'}),row('health_checkin','health-a',{date:today,mood:'Bem',energy:3,sleep:7,note:'Observação voluntária sintética',factors:[]}),row('finance_category','category-a',{name:'Categoria sintética',direction:'pay'}),row('finance_account','account-a',{name:'Conta sintética',bank:'Instituição sintética',type:'checking',currency:'EUR',openingCents:100000,openingDate:today}),row('finance_obligation','bill-a',{title:'Título sintético',direction:'pay',currency:'EUR',amountCents:10000,dueDate:today,categoryId:'category-a',projectIds:['project-a']})]};}
const policy=s=>s.entities[0].data.intelligence.scopes.pessoal;
const options={ownerId,scope,today,trigger:{type:'daily',date:today,refs:[]}};
const ref=(kind,id,version=1)=>({kind,id,version});
const action=(kind='project',id='project-a',patch={})=>({id:'insight1',type:'publish_insight',title:'Conferir próximo passo',reason:'Revise a origem e escolha a próxima ação útil.',references:[ref(kind,id)],taskId:null,priority:null,projectId:null,sectionId:null,studySubjectId:null,plannedDate:null,plannedTime:null,dateEvidence:null,timeEvidence:null,...patch});
const proposal=(...actions)=>({version:1,actions});
const plan=(s,p,extra={},context=buildContext(s,options))=>planProposal(p,context,s,{...options,operationId:'synthetic-job',...extra});
function apply(s,p){const result=prepareCommand(s.entities,p.command,{today}),changed=new Set(result.changes.map(r=>r.kind+':'+r.id));return {...s,revision:s.revision+1,entities:result.projected.map(r=>({...r,version:r.version+(changed.has(r.kind+':'+r.id)?1:0)}))};}
test('history permissions default denied, are independently opt-in, and health cannot cross into professional scope',()=>{
 const s=fixture();let c=buildContext(s,options);assert.equal(c.input.records.some(r=>r.kind.startsWith('health_')||r.kind.startsWith('finance_')),false);
 policy(s).allowHealthContext=true;c=buildContext(s,options);assert.equal(c.input.records.find(r=>r.id==='health-a').facts.sleep,7);assert.equal(c.input.records.some(r=>r.kind.startsWith('finance_')),false);
 s.entities[0].data.intelligence.scopes.profissional.allowHealthContext=true;assert.throws(()=>validateIntelligencePolicy(s.entities[0].data.intelligence));
});
test('context covers seven subsystems with selected history and routine steps without inventing completed work',()=>{
 const s=fixture();Object.assign(policy(s),{allowHealthContext:true,allowFinanceContext:true});const c=buildContext(s,options);
 assert.deepEqual(c.input.coverage.filter(r=>r.included>0).map(r=>r.subsystem).sort(),['tasks','projects','study','finance','routine','health','knowledge'].sort());
 assert.equal(c.input.records.find(r=>r.id==='routine-a').facts.steps[0].text,'Preparar material');assert.equal(c.input.records.find(r=>r.id==='routine-a').facts.steps[0].done,undefined);
});
test('financial derivation uses exact ledger once per entity, preserving transfers, reversals and overlapping projects',()=>{
 const s=fixture();policy(s).allowFinanceContext=true;s.entities.push(row('project','project-b',{name:'Outro projeto',goal:'Resultado',lifecycle:'ativo'}),row('finance_account','account-b',{name:'Outra conta',type:'checking',currency:'EUR',openingCents:0,openingDate:today}),row('finance_transaction','payment-a',{kind:'payment',obligation:'bill-a',from:'account-a',cents:2500,date:today,reversed:false}),row('finance_transaction','transfer-a',{kind:'transfer',from:'account-a',to:'account-b',cents:1000,date:today,reversed:false}),row('finance_transaction','reversed-payment',{kind:'payment',obligation:'bill-a',from:'account-a',cents:500,date:today,reversed:true}));s.entities.find(r=>r.id==='bill-a').data.projectIds.push('project-b');delete s.entities.find(r=>r.id==='bill-a').data.id;delete s.entities.find(r=>r.id==='account-a').data.id;
 const c=buildContext(s,options),facts=id=>c.input.records.find(r=>r.id===id).facts.derived;
 assert.equal(facts('bill-a').remainingCents,7500);assert.equal(facts('bill-a').settledCents,2500);assert.equal(facts('account-a').balanceCents,96500);assert.equal(facts('account-b').balanceCents,1000);
 const altered=structuredClone(s);altered.entities.find(r=>r.id==='payment-a').version++;assert.throws(()=>plan(altered,proposal(action('finance_obligation','bill-a')),{},c),{code:'STALE_CONTEXT'});
});
test('advisory notification is allowed in Preview after mutation quota exhaustion and carries exact typed origin',()=>{
 const s=fixture(),c=buildContext(s,{...options,actionsUsedToday:3});const p=plan(s,proposal(action()),{actionsUsedToday:3},c);
 assert.equal(p.command.changes.length,1);const n=p.command.changes[0];assert.equal(n.kind,'notification');assert.equal(n.data.urgent,false);assert.equal(n.data.route,'projetos');assert.deepEqual(n.data.insight.primary,ref('project','project-a'));assert.equal(p.journal.length,1);
 assert.equal(s.entities.some(r=>r.kind==='notification'),false);
});
test('health and finance retain contextual advice while separating voluntary interpretation from exact ledger facts',()=>{
 const s=fixture();Object.assign(policy(s),{allowHealthContext:true,allowFinanceContext:true});
 const health=plan(s,proposal(action('health_checkin','health-a',{title:'Organizar a próxima atividade',reason:'Considere uma atividade compatível com a energia que você relatou.'}))).command.changes[0].data;
 assert.match(health.body,/energia que você relatou/);assert.match(health.body,/não é uma avaliação clínica/);assert.equal(health.insight.subsystem,'health');
 const money=plan(s,proposal(action('finance_obligation','bill-a',{title:'Conferir próxima obrigação',reason:'Compare este vencimento com as próximas entradas registradas.'}))).command.changes[0].data;
 assert.match(money.body,/Compare este vencimento/);assert.match(money.body,/Valores calculados pelo sistema/);assert.match(money.body,/EUR 100\.00/);assert.equal(money.insight.subsystem,'finance');
});
test('same evidence is deduplicated across jobs, including dismissed or undone notices',()=>{
 const s=fixture(),p=plan(s,proposal(action())),saved=apply(s,p);for(const patch of [{},{dismissed:true},{deleted:true}]){const existing=saved.entities.find(r=>r.kind==='notification');if(patch.deleted)existing.deleted=true;else Object.assign(existing.data,patch);const again=plan(saved,proposal(action()),{operationId:'different-job'});assert.equal(again.command,null);assert.equal(again.skipped[0].code,'EXISTING_INSIGHT');}
});
test('notice quota is independent, capped at eight, and does not charge the mutation allowance',()=>{
 const s=fixture();assert.equal(plan(s,proposal(action()),{insightsUsedToday:7,actionsUsedToday:3}).command.changes.length,1);const exhausted=plan(s,proposal(action()),{insightsUsedToday:8});assert.equal(exhausted.command,null);assert.equal(exhausted.skipped[0].code,'INSIGHT_DAILY_LIMIT');
});
test('an explicit snooze suppresses another notice for the same origin even when its version or supporting references change',()=>{
 const s=fixture(),p=plan(s,proposal(action())),saved=apply(s,p),n=saved.entities.find(r=>r.kind==='notification');n.data.availableAt=Date.parse(today+'T10:10:00Z');n.data.read=true;n.data.presentation=1;saved.entities.find(r=>r.id==='project-a').version=2;
 const next=action('project','project-a',{references:[ref('project','project-a',2),ref('study_subject','subject-a')]});const held=plan(saved,proposal(next),{operationId:'another-analysis'});assert.equal(held.command,null);assert.equal(held.skipped[0].code,'SNOOZED_INSIGHT');
 saved.serverTime=today+'T10:11:00Z';assert.equal(plan(saved,proposal(next),{operationId:'later-analysis'}).command.changes.length,1);
});
test('presentation receipts alone do not block undo, but human interaction still does',()=>{
 const s=fixture(),p=plan(s,proposal(action())),saved=apply(s,p),n=saved.entities.find(r=>r.kind==='notification');n.data.lastPresentedVersion=0;n.data.lastPresentedAt=Date.parse(today+'T10:01:00Z');n.version++;
 const undo=buildUndoCommand(saved,p,{ownerId,scope,today,operationId:'undo-visible'});assert.equal(undo.changes[0].expectedVersion,n.version);
 for(const patch of [{read:true},{dismissed:true},{presentation:1,availableAt:Date.parse(today+'T10:20:00Z')},{body:'Edição humana'}]){const edited=structuredClone(saved);Object.assign(edited.entities.find(r=>r.id===n.id).data,patch);assert.throws(()=>buildUndoCommand(edited,p,{ownerId,scope,today,operationId:'undo-changed'}),{code:'UNDO_CONFLICT'});}
});
test('mixed notice and operational preview stays reviewable atomically rather than finalizing part of the job',()=>{
 const s=fixture(),task=action('project','project-a',{id:'task1',type:'create_task',title:'Outra ação interna',projectId:'project-a'}),p=plan(s,proposal(action(),task));assert.equal(p.command,null);assert.equal(p.suggestions.length,2);
 assert.equal(plan(s,proposal(action(),task),{reviewed:true,selectedActionIds:['insight1','task1']}).command.changes.length,2);
});
test('notification undo preserves later human reading, postponement or edits and source revocation blocks new notices',()=>{
 const s=fixture(),p=plan(s,proposal(action())),saved=apply(s,p);assert.equal(buildUndoCommand(saved,p,{ownerId,scope,today,operationId:'undo-job'}).changes[0].kind,'notification');
 saved.entities.find(r=>r.kind==='notification').data.read=true;assert.throws(()=>buildUndoCommand(saved,p,{ownerId,scope,today,operationId:'undo-job'}),{code:'UNDO_CONFLICT'});
 const context=buildContext(s,options);policy(s).allowedSourceIds=[];assert.throws(()=>plan(s,proposal(action('source','source-a')),{},context),{code:'STALE_POLICY'});
});
