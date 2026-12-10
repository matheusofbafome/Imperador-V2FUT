'use strict';
(function(root){
  function install(ctx){
    const {state,projects,TODAY,escape:safe,heading,button,showDialog,closeDialog,render,notify,actions,mutationActions}=ctx;
    const F=root.GNFinanceDomain,finance=state.finance,base=ctx.plugins?.finance;
    if(!base?.renderModule)throw Error('Carregue os editores financeiros antes do subsistema.');
    finance.budgets=finance.budgets||[];finance.budgetOperations=finance.budgetOperations||[];
    let sequence=1,draft=null;
    const names={overview:'Visão geral',pay:'Pagar',receive:'Receber',accounts:'Contas',cash:'Caixa',series:'Fixos e parcelas',categories:'Categorias',planning:'Planejamento'};
    const scope=()=>F.scopeOf(state.scope),same=r=>F.scopeOf(r.area)===scope();
    const amount=(cents,currency='EUR')=>new Intl.NumberFormat('pt-BR',{style:'currency',currency}).format(cents/100);
    const date=value=>value?value.split('-').reverse().join('/'):'Sem data';
    const uid=prefix=>{let id;do{id='finance-system-'+prefix+'-'+crypto.randomUUID();}while((finance.budgets||[]).some(b=>b.id===id)||(finance.budgetOperations||[]).some(b=>b.id===id));return id;};
    function preferences(){
      if(!state.financePlanning||state.financePlanning.scope!==scope())state.financePlanning={scope:scope(),month:TODAY.slice(0,7),currency:'EUR'};
      return state.financePlanning;
    }
    const available=()=>{if(state.demoState==='offline'){notify('Consulta apenas. Volte a Normal para editar.');return false;}return true;};
    const report=()=>F.budgetReport(finance,{scope:state.scope,...preferences()});
    function periodControls(){const p=preferences();return `<div class="filters fs-period"><label>Período <input id="finance-system-month" type="month" value="${safe(p.month)}"></label><label>Moeda <select id="finance-system-currency">${['EUR','BRL','USD'].map(c=>`<option${p.currency===c?' selected':''}>${c}</option>`).join('')}</select></label><span class="small muted">Realizado pela data da baixa · previsto pelo vencimento</span></div>`;}
    function stat(label,value,hint=''){return `<article class="fs-stat"><small>${label}</small><strong>${amount(value,preferences().currency)}</strong>${hint?`<span>${hint}</span>`:''}</article>`;}
    function titleList(rows){return `<div class="fs-title-list">${rows.map(o=>`<div class="fs-line"><div>${button(safe(o.title),'finance2-detail',false,`data-id="${safe(o.id)}"`)}<small>${o.direction==='pay'?'A pagar':'A receber'} · ${date(o.dueDate)}</small></div><strong>${amount(F.remaining(finance,o),o.currency)}</strong></div>`).join('')||'<p class="fs-empty">Nenhum compromisso neste recorte.</p>'}</div>`;}
    function reviewPanel(limit=100){
      const p=preferences(),issues=F.reviewFinance(finance,{scope:state.scope,today:TODAY,month:p.month,currency:p.currency});
      return `<section class="panel fs-review"><div class="panel-heading">Revisão · ${issues.length} ${issues.length===1?'ponto':'pontos'}</div><div class="panel-body">${issues.slice(0,limit).map(i=>`<div class="fs-line"><div><strong>${safe(i.title)}</strong><p>${safe(i.reason)}</p></div>${button('Revisar',i.kind==='budget'?'finance-system-budget':'finance2-detail',false,`data-${i.kind==='budget'?'category':'id'}="${safe(i.categoryId||i.targetId)}"`)}</div>`).join('')||'<p class="fs-empty">Nenhuma pendência detectada por estas regras.</p>'}${issues.length>limit?button('Ver revisão completa','finance-system-planning'):''}<details class="fs-explain"><summary>Como esta revisão funciona</summary><p>Regras locais verificam vencidos, contas compatíveis e orçamento do período. Não é IA conectada, conciliação ou autorização para pagar.</p></details></div></section>`;
    }
    function overview(){
      const p=preferences(),rows=finance.obligations.filter(o=>same(o)&&!o.archived&&o.currency===p.currency&&o.dueDate?.startsWith(p.month)&&F.remaining(finance,o)>0),cash=F.sum(finance.accounts.filter(a=>same(a)&&a.currency===p.currency).map(a=>F.balance(finance,a.id))),pay=F.sum(rows.filter(o=>o.direction==='pay').map(o=>F.remaining(finance,o))),receive=F.sum(rows.filter(o=>o.direction==='receive').map(o=>F.remaining(finance,o)));
      const totals=F.cashTotals(finance,{area:state.scope,month:p.month,currency:p.currency})[p.currency]||{income:0,expense:0};
      return periodControls()+`<div class="fs-stats">${stat('Saldo registrado',cash,'Todas as datas · contas desta moeda')}${stat('A pagar no período',pay)}${stat('A receber no período',receive)}</div><div class="fs-columns"><section class="panel"><div class="panel-heading">Compromissos do período</div><div class="panel-body">${titleList(rows.sort((a,b)=>a.dueDate.localeCompare(b.dueDate)).slice(0,6))}</div></section><section class="panel"><div class="panel-heading">Caixa realizado · ${safe(p.month)}</div><div class="panel-body fs-realized">${stat('Recebido',totals.income)}${stat('Pago',totals.expense)}${button('Abrir caixa','finance-system-cash')}</div></section></div>`+reviewPanel(4);
    }
    function budgetTable(direction){
      const rows=report().filter(r=>r.direction===direction),p=preferences();
      return `<section class="panel"><div class="panel-heading">${direction==='pay'?'Limites de despesas':'Metas de receitas'}</div><div class="table-scroll"><table class="finance-table fs-budget-table"><thead><tr><th>Categoria</th><th>${direction==='pay'?'Limite':'Meta'}</th><th>Realizado</th><th>Comprometido</th><th>Projeção</th><th>${direction==='pay'?'Margem':'Falta para meta'}</th><th></th></tr></thead><tbody>${rows.map(r=>`<tr><td>${safe(r.name)}</td><td>${r.budgetCents===null?'<span class="muted">Não definido</span>':amount(r.budgetCents,p.currency)}</td><td>${amount(r.realizedCents,p.currency)}</td><td>${amount(r.committedCents,p.currency)}</td><td>${amount(r.forecastCents,p.currency)}</td><td>${r.marginCents===null?'—':`<span class="${direction==='pay'&&r.marginCents<0?'fs-over':''}">${amount(direction==='receive'?Math.max(0,r.marginCents):r.marginCents,p.currency)}${direction==='pay'&&r.marginCents<0?' · excede':''}</span>`}</td><td><div class="button-row">${button(r.budgetId?'Editar':'Definir','finance-system-budget',false,`data-id="${safe(r.budgetId)}" data-category="${safe(r.categoryId)}"`)}${button('Origem','finance-system-budget-origin',false,`data-category="${safe(r.categoryId)}"`)}</div></td></tr>`).join('')||'<tr><td colspan="7" class="fs-empty">Nenhum orçamento ou movimento nesta natureza.</td></tr>'}</tbody></table></div></section>`;
    }
    function planning(){
      const p=preferences();
      return periodControls()+`<p class="fs-caption">O limite/meta não cria lançamento nem altera caixa.</p>`+budgetTable('pay')+budgetTable('receive')+`<details class="panel fs-explain"><summary>Entender os valores</summary><p>Realizado: baixas ativas no mês pela data efetiva. Comprometido: restante dos títulos não cancelados com vencimento no mês. Projeção = realizado + comprometido. Uma baixa parcial entra uma vez em cada parcela correspondente. Transferências, estornos e saldo inicial ficam fora de receitas/despesas.</p><p>Orçamento por categoria, mês e moeda, sem rateio por projeto. Vínculos a vários projetos não multiplicam valores. Cenários de custos plurianuais e conversão cambial ainda são desenho.</p></details>`+reviewPanel();
    }
    function accountContext(){const a=finance.accounts.find(a=>a.id===state.financeAccountId&&same(a));return a&&['account-statement','account-profile'].includes(state.financeTab)?{title:a.nickname||a.name,subtitle:[a.bank||'Dinheiro',a.currency].join(' · '),backAction:'finance-system-accounts',backLabel:'Todas as contas',items:[['account-statement','Extrato','financas','money','financeTab'],['account-profile','Dados da conta','financas','money','financeTab']],activeKey:state.financeTab}:null;}
    function page(){
      const context=accountContext();if(context)return `<div class="finance-system finance2">${heading(state.financeTab==='account-profile'?'Dados da conta':'Extrato',context.title+' · '+context.subtitle)}${base.renderModule(state.financeTab)}</div>`;
      const tab=Object.hasOwn(names,state.financeTab)?state.financeTab:'overview',primary=tab==='planning'?button('Definir orçamento','finance-system-budget',true):['overview','pay','receive'].includes(tab)?button('Novo lançamento','finance2-new',true):'';
      const body=tab==='overview'?overview():tab==='planning'?planning():base.renderModule(tab);
      return `<div class="finance-system finance2">${heading(names[tab],'Financeiro · '+(scope()==='profissional'?'Profissional':'Pessoal'),primary)}${body}</div>`;
    }
    function budgetForm(id='',categoryId=''){
      if(!available())return;const p=preferences(),old=(finance.budgets||[]).find(b=>b.id===id&&same(b));if(id&&!old){notify('Orçamento indisponível neste contexto.');return;}
      const record=old||{id:uid('budget'),month:p.month,currency:p.currency,categoryId,amountCents:null},categories=finance.categories.filter(c=>same(c)&&!c.archived);
      draft={id:uid('save'),scope:state.scope,version:old?F.budgetVersion(old):undefined,record};
      const field=(label,name,value,type='text',extra='')=>`<label class="form-field">${label}<input name="${name}" type="${type}" value="${safe(value)}" ${extra}></label>`;
      showDialog(old?'Editar orçamento':'Definir orçamento',`<form id="finance-system-budget-form" data-operation="${safe(draft.id)}"><div class="form-grid">${field('Mês','month',record.month,'month','required')}<label class="form-field">Moeda<select name="currency">${['EUR','BRL','USD'].map(c=>`<option${record.currency===c?' selected':''}>${c}</option>`).join('')}</select></label></div><label class="form-field">Categoria<select name="category" required><option value="">Escolha</option>${categories.map(c=>`<option value="${safe(c.id)}"${c.id===record.categoryId?' selected':''}>${c.direction==='pay'?'Despesa':'Receita'} · ${safe(c.name)}</option>`).join('')}</select></label>${field('Limite de despesa / meta de receita','amount',record.amountCents===null?'':(record.amountCents/100).toFixed(2),'text','required inputmode="decimal"')}<div id="finance-system-preview" class="finance2-preview" aria-live="polite">Preencha os campos para conferir a prévia.</div><p id="finance-system-error" class="form-error" role="alert"></p><div class="dialog-actions">${button('Cancelar','close-dialog')}<button type="submit" class="xp-button primary">Salvar orçamento</button></div></form>`);
      previewBudget(document.getElementById('finance-system-budget-form'));
    }
    function budgetInput(form){const fd=new FormData(form);return {id:draft.record.id,month:String(fd.get('month')||''),currency:String(fd.get('currency')||''),categoryId:String(fd.get('category')||''),amountCents:F.money(fd.get('amount'),{zero:true})};}
    function previewBudget(form){
      if(!form||!draft)return;const output=document.getElementById('finance-system-preview');if(!output)return;
      try{const input=budgetInput(form),valid=F.validateBudget(finance,input,state.scope),r=F.budgetReport(finance,{scope:state.scope,month:valid.month,currency:valid.currency}).find(r=>r.categoryId===valid.categoryId)||{realizedCents:0,committedCents:0,forecastCents:0};output.innerHTML=`<strong>Prévia · ${valid.direction==='pay'?'limite':'meta'} ${amount(valid.amountCents,valid.currency)}</strong><p>Realizado ${amount(r.realizedCents,valid.currency)} · comprometido ${amount(r.committedCents,valid.currency)}</p><p>Projeção ${amount(r.forecastCents,valid.currency)} · diferença ${amount(F.sum([valid.amountCents,-r.forecastCents]),valid.currency)}</p><small>Salvar altera somente o orçamento.</small>`;}catch(error){output.textContent=error.message;}
    }
    Object.assign(actions,{
      'finance-system-accounts':()=>{state.financeAccountId='';state.financeTab='accounts';Object.assign(state.finance2,{accountId:'',categoryId:'',projectId:'',currency:''});render();},
      'finance-system-budget':el=>{const p=preferences(),id=el.dataset.id||(finance.budgets||[]).find(b=>same(b)&&b.categoryId===el.dataset.category&&b.month===p.month&&b.currency===p.currency)?.id||'';budgetForm(id,el.dataset.category||'');},
      'finance-system-planning':()=>{state.financeTab='planning';render();},
      'finance-system-cash':()=>{state.financeAccountId='';const p=preferences();Object.assign(state.finance2,{month:p.month,currency:p.currency,categoryId:'',accountId:'',projectId:''});state.financeTab='cash';render();},
      'finance-system-budget-origin':el=>{const p=preferences(),r=report().find(r=>r.categoryId===el.dataset.category);if(!r)return;const obligations=finance.obligations.filter(o=>r.obligationIds.includes(o.id)),transactions=finance.transactions.filter(t=>r.transactionIds.includes(t.id));showDialog('Origem · '+r.name,`<div class="finance-system"><h3>Compromissos pelo vencimento</h3>${titleList(obligations)}<h3>Baixas pela data efetiva</h3>${transactions.map(t=>`<div class="fs-line"><div>${button(safe(t.title),'finance2-detail',false,`data-id="${safe(t.obligation)}"`)}<small>${date(t.date)} · ${safe(t.id)}</small></div><strong>${amount(t.cents,p.currency)}</strong></div>`).join('')||'<p class="fs-empty">Nenhuma baixa no período.</p>'}<div class="dialog-actions">${button('Fechar','close-dialog')}</div></div>`);}
    });
    mutationActions.add('finance-system-budget');
    document.addEventListener('change',event=>{const el=event.target;if(el.id==='finance-system-month'||el.id==='finance-system-currency'){const p=preferences();if(el.id.endsWith('month')){if(!F.validMonth(el.value)){notify('Escolha um mês válido.');return;}p.month=el.value;}else if(['EUR','BRL','USD'].includes(el.value))p.currency=el.value;render();}if(el.form?.id==='finance-system-budget-form')previewBudget(el.form);});
    document.addEventListener('input',event=>{if(event.target.form?.id==='finance-system-budget-form')previewBudget(event.target.form);});
    document.addEventListener('submit',event=>{
      const form=event.target;if(form.id!=='finance-system-budget-form')return;event.preventDefault();if(!available())return;
      try{if(!draft||draft.scope!==state.scope||draft.id!==form.dataset.operation)throw Error('Reabra o orçamento neste contexto.');const input=budgetInput(form);F.saveBudget(finance,input,{scope:state.scope,id:draft.id,version:draft.version});Object.assign(preferences(),{month:input.month,currency:input.currency});draft=null;state.financeTab='planning';closeDialog();render();notify('Orçamento salvo. Caixa e lançamentos preservados.');}catch(error){const target=document.getElementById('finance-system-error');if(target)target.textContent=error.message;else notify(error.message);}
    });
    return {pages:{financas:page},openObligation:base.openObligation,workspaceDescriptor:{context:accountContext,field:'financeTab',items:Object.entries(names).map(([id,label])=>[id,label,'financas','money']),keys:['financeTab','finance2','financePlanning','financeAccountId'],defaults:{financeAccountId:'',financeTab:'overview',financePlanning:{scope:scope(),month:TODAY.slice(0,7),currency:'EUR'}}},snapshot:()=>({financePlanning:preferences(),budgets:finance.budgets.filter(same),review:F.reviewFinance(finance,{scope:state.scope,today:TODAY,...preferences()})})};
  }
  root.GNFinanceSystemInstall=install;
})(typeof window!=='undefined'?window:globalThis);
