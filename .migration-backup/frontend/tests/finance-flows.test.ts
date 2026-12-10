import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {createEmptyState,snapshot,diff,reconcileInPlace} from '../src/data/adapter';
import {prepareCommand} from '../../backend/supabase/functions/_shared/validation.mjs';
import * as Context from '../src/domain/context.mjs';

const base=fileURLToPath(new URL('../src/runtime/',import.meta.url));
const source=(path:string)=>readFileSync(base+path,'utf8');
function boot(){
 const dom=new JSDOM('<body>'+source('shell.html')+'</body>',{url:'https://private.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window as any;w.scrollTo=()=>{};w.setInterval=()=>0;w.setTimeout=()=>0;w.GNProduction={timezone:'Europe/Paris'};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const scripts=['domain.js','finance-domain.js','planning-domain.js','tasks/domain.js','modules.js','learning.js','living.js','finance-v2.js','experience.js','planning.js','alerts.js','capture.js','daily.js','tasks/editor.js','tasks/automation.js','tasks/system.js','projects/system.js','finance/system.js','study/system.js','health/system.js','routine/system.js','knowledge/system.js','workspaces.js'];
 for(const path of scripts){w.eval(source(path));if(path==='planning-domain.js'){w.Context=Context;w.eval(source('context.js').replace(/^import[^\n]+\n/,''));}if(path==='study/system.js')w.eval(source('study/programs.js'));}
 w.eval(source('app.js').replace('export function mountRuntime','window.mountRuntime=function'));
 const state=createEmptyState('2030-04-05'),projects:any[]=[],messages:string[]=[];
 const bridge={paused:false,check(){},attach(){},notice(fn:()=>void){fn();},updatePassword(){}};
 const ctx=w.mountRuntime({state,projects,today:'2030-04-05',bridge,signOut:async()=>{}});
 ctx.notify=(message:string)=>messages.push(message);
 return {dom,w,state,projects,ctx,messages};
}

function input(w:any,form:HTMLFormElement,name:string,value:string){
 const el=form.elements.namedItem(name) as HTMLInputElement;el.value=value;el.dispatchEvent(new w.Event('input',{bubbles:true}));return el;
}
function toggle(w:any,form:HTMLFormElement,name:string,checked:boolean){
 const el=form.elements.namedItem(name) as HTMLInputElement;el.checked=checked;el.dispatchEvent(new w.Event('change',{bubbles:true}));
}
test('financial flags create an exact installment series while leaving cash untouched',()=>{
 const {dom,w,state,projects,ctx}=boot();
 state.finance.categories.push({id:'category-fixture',name:'Estudos',direction:'pay',area:'pessoal',archived:false});
 projects.push({id:'project-fixture',name:'Projeto de teste',area:'estudos'});
 ctx.navigate('financas');ctx.actions['finance2-new']();
 const form=dom.window.document.querySelector('#finance2-entry-form') as HTMLFormElement;
 assert.equal(form.querySelector<HTMLElement>('#finance2-recurrence-options')!.hidden,true);
 assert.equal(form.querySelector<HTMLElement>('#finance2-projects-options')!.hidden,true);
 input(w,form,'title','Material de teste');input(w,form,'category','category-fixture');input(w,form,'amount','10.01');input(w,form,'date','2031-01-31');
 toggle(w,form,'recurring',true);const mode=input(w,form,'mode','installments');mode.dispatchEvent(new w.Event('change',{bubbles:true}));input(w,form,'count','3');
 toggle(w,form,'linkProjects',true);(form.querySelector('[name=projectIds]') as HTMLInputElement).checked=true;
 assert.match(form.querySelector('#finance2-preview')!.textContent!,/3 parcelas/);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(state.finance.series.length,1);assert.equal(state.finance.obligations.length,3);
 assert.deepEqual(Array.from(state.finance.obligations,(o:any)=>o.dueDate),['2031-01-31','2031-02-28','2031-03-31']);
 assert.equal(state.finance.obligations.reduce((sum:number,o:any)=>sum+o.amountCents,0),1001);
 assert.ok(state.finance.obligations.every((o:any)=>o.projectIds.join(',')==='project-fixture'));
 assert.equal(state.finance.transactions.length,0);
 dom.window.close();
});
test('turning flags off saves one simple unlinked obligation despite previously selected fields',()=>{
 const {dom,w,state,projects,ctx}=boot();
 state.finance.categories.push({id:'category-fixture',name:'Categoria',direction:'pay',area:'pessoal',archived:false});
 projects.push({id:'project-fixture',name:'Projeto',area:'pessoal'});
 ctx.actions['finance2-new']();const form=dom.window.document.querySelector('#finance2-entry-form') as HTMLFormElement;
 input(w,form,'title','Avulso');input(w,form,'category','category-fixture');input(w,form,'amount','5.25');
 toggle(w,form,'recurring',true);input(w,form,'count','0');toggle(w,form,'recurring',false);
 toggle(w,form,'linkProjects',true);(form.querySelector('[name=projectIds]') as HTMLInputElement).checked=true;toggle(w,form,'linkProjects',false);
 assert.equal((form.elements.namedItem('count') as HTMLInputElement).disabled,true);
 form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal(state.finance.obligations.length,1);assert.equal(state.finance.series.length,0);assert.equal(state.finance.obligations[0].projectIds.length,0);
 dom.window.close();
});
test('account has a contextual workspace, preserves selection across spaces and can return to all accounts',()=>{
 const {dom,state,ctx}=boot();
 state.finance.accounts.push({id:'account-fixture',name:'Conta teste',nickname:'Minha conta',bank:'Banco fictício',type:'checking',currency:'EUR',openingCents:10000,openingDate:'2030-04-01',area:'pessoal'});
 ctx.navigate('financas');ctx.actions['finance2-account-statement']({dataset:{id:'account-fixture'}});
 assert.equal(state.financeTab,'account-statement');assert.match(dom.window.document.querySelector('#sidebar')!.textContent!,/Minha conta/);
 assert.equal(dom.window.document.querySelectorAll('#sidebar [data-action=workspace-module]').length,2);
 assert.equal(dom.window.document.querySelector('#finance2-account-filter'),null);
 assert.equal(dom.window.document.querySelector('#finance2-currency-filter'),null);
 ctx.actions['workspace-module']({dataset:{space:'finance',module:'account-profile'}});
 assert.equal(state.financeTab,'account-profile');assert.match(dom.window.document.querySelector('#main')!.textContent!,/Banco fictício/);
 ctx.actions['workspace-open']({dataset:{space:'tasks'}});ctx.actions['workspace-open']({dataset:{space:'finance'}});
 assert.equal(state.financeAccountId,'account-fixture');assert.equal(state.financeTab,'account-profile');
 ctx.actions['finance-system-accounts']();assert.equal(state.financeAccountId,'');assert.equal(state.financeTab,'accounts');assert.equal(dom.window.document.querySelectorAll('#sidebar [data-action=workspace-module]').length,8);
 assert.equal(state.finance.transactions.length,0);assert.equal(state.finance.accounts[0].openingCents,10000);
 dom.window.close();
});
