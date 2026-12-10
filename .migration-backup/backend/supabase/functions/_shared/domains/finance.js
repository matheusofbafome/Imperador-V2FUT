'use strict';
(function(root){
  const scopeOf=value=>value==='profissional'?'profissional':'pessoal';
  const currencyOf=value=>value.currency||'EUR';
  const accountTypes={checking:'Conta corrente',savings:'Poupança',payment:'Conta de pagamento',cash:'Dinheiro'};
  const validArea=area=>['pessoal','estudos','profissional'].includes(area);
  const clone=value=>JSON.parse(JSON.stringify(value));
  const stable=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  function projectIdsOf(record){
    const values=Array.isArray(record?.projectIds)?record.projectIds:record?.project?[record.project]:[];
    return [...new Set(values.filter(id=>typeof id==='string'&&id.trim()).map(id=>id.trim()))].sort();
  }
  function validateProjectLinks(projects,record,area){
    if(!validArea(area))throw new Error('Contexto financeiro inválido.');
    if(record.projectIds!==undefined&&!Array.isArray(record.projectIds))throw new Error('Os projetos precisam ser uma lista.');
    const projectIds=projectIdsOf(record);
    for(const id of projectIds){const p=projects.find(p=>p.id===id);if(!p)throw new Error('Projeto não encontrado.');if(scopeOf(p.area)!==scopeOf(area))throw new Error('Vincule somente projetos do mesmo espaço.');}
    return {projectIds,project:projectIds[0]||''};
  }
  function matchesProject(record,projectId){const ids=projectIdsOf(record);return !projectId||projectId==='none'?!projectId||ids.length===0:ids.includes(projectId);}
  function validDate(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const date=new Date(value+'T00:00:00Z');
    return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;
  }
  function money(value,{zero=false,signed=false}={}){
    const text=String(value).trim().replace(',','.');
    if(!(signed?/^-?\d+(?:\.\d{1,2})?$/:/^\d+(?:\.\d{1,2})?$/).test(text))throw new Error('Use até duas casas decimais.');
    const negative=text.startsWith('-'),[whole,fraction='']=text.replace('-','').split('.');
    const result=(Number(whole)*100+Number(fraction.padEnd(2,'0')))*(negative?-1:1);
    if(!Number.isSafeInteger(result)||(!signed&&result<0)||(!zero&&result===0))throw new Error('Informe um valor válido maior que zero.');
    return result;
  }
  function positiveCents(value){if(!Number.isSafeInteger(value)||value<=0)throw new Error('O valor deve ser um inteiro positivo em centavos.');return value;}
  function countOf(value){if(!Number.isInteger(value)||value<1||value>120)throw new Error('Escolha de 1 a 120 ocorrências.');return value;}
  function sum(values){return values.reduce((total,value)=>{const next=total+value;if(!Number.isSafeInteger(next))throw new Error('Total fora do limite de precisão.');return next;},0);}
  function splitInstallments(total,count){
    positiveCents(total);countOf(count);
    if(total<count)throw new Error('Cada parcela precisa ter ao menos um centavo.');
    const base=Math.floor(total/count),result=Array(count).fill(base);
    result[count-1]+=total-base*count;
    return result;
  }
  // Every occurrence uses the original day, so Jan 31 → Feb 28 → Mar 31.
  function monthlyDate(anchor,index){
    if(!validDate(anchor)||!Number.isInteger(index)||index<0||index>119)throw new Error('Data ou posição da ocorrência inválida.');
    const [year,month,day]=anchor.split('-').map(Number),targetMonth=year*12+month-1+index;
    const y=Math.floor(targetMonth/12),m=targetMonth%12;
    if(y<1000||y>9999)throw new Error('Data fora do intervalo permitido.');
    const lastDay=new Date(Date.UTC(y,m+1,0)).getUTCDate();
    return `${y}-${String(m+1).padStart(2,'0')}-${String(Math.min(day,lastDay)).padStart(2,'0')}`;
  }
  function categoryFor(finance,id,direction,area){
    const category=(finance.categories||[]).find(c=>c.id===id&&!c.archived);
    if(!category||category.direction!==direction||scopeOf(category.area)!==scopeOf(area))throw new Error('Escolha uma categoria da mesma natureza e espaço.');
    return category;
  }
  function validateCategory(finance,record){
    if(!validArea(record.area))throw new Error('Contexto financeiro inválido.');
    const name=String(record.name||'').trim();
    if(!name||name.length>60)throw new Error('A categoria precisa de um nome de até 60 caracteres.');
    if(!['pay','receive'].includes(record.direction))throw new Error('Selecione receita ou despesa.');
    const key=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
    if((finance.categories||[]).some(c=>c.id!==record.id&&scopeOf(c.area)===scopeOf(record.area)&&c.direction===record.direction&&c.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR')===key))throw new Error('Esta categoria já existe neste espaço.');
    const old=(finance.categories||[]).find(c=>c.id===record.id);
    const used=(finance.obligations||[]).some(o=>o.categoryId===record.id)||(finance.series||[]).some(s=>s.categoryId===record.id)||(finance.budgets||[]).some(b=>b.categoryId===record.id);
    if(old&&used&&(old.direction!==record.direction||scopeOf(old.area)!==scopeOf(record.area)))throw new Error('Categoria em uso pode ser renomeada; sua natureza e espaço são preservados.');
    return {...record,name,area:scopeOf(record.area)};
  }
  function validateAccount(finance,input,today){
    if(!validArea(input.area))throw new Error('Contexto financeiro inválido.');
    const old=finance.accounts.find(a=>a.id===input.id),name=String(input.name||'').trim(),bank=String(input.bank||'').trim(),nickname=String(input.nickname||'').trim();
    if(!input.id||!name||name.length>60)throw new Error('Informe um nome de conta de até 60 caracteres.');
    if(!accountTypes[input.type])throw new Error('Escolha o tipo de conta.');
    if((input.type!=='cash'&&!bank)||bank.length>60)throw new Error('Informe o banco ou instituição, até 60 caracteres.');
    if(nickname.length>40)throw new Error('O apelido pode ter até 40 caracteres.');
    if(!['EUR','BRL','USD'].includes(input.currency))throw new Error('Selecione uma moeda disponível.');
    if(!Number.isSafeInteger(input.openingCents))throw new Error('Saldo inicial inválido.');
    if(!validDate(today)||!validDate(input.openingDate)||input.openingDate>today)throw new Error('Use uma data de saldo inicial válida até hoje.');
    const area=scopeOf(input.area),used=finance.transactions.some(t=>t.from===input.id||t.to===input.id);
    if(old&&scopeOf(old.area)!==area)throw new Error('O espaço de uma conta não pode ser alterado.');
    if(old&&used&&(currencyOf(old)!==input.currency||old.openingCents!==input.openingCents||old.openingDate!==input.openingDate))throw new Error('Conta com histórico preserva moeda, saldo inicial e data de corte.');
    const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
    if(finance.accounts.some(a=>a.id!==input.id&&scopeOf(a.area)===area&&currencyOf(a)===input.currency&&normalize(a.bank)===normalize(bank)&&normalize(a.name)===normalize(name)))throw new Error('Já existe uma conta com esse nome, banco e moeda.');
    return {id:input.id,name,bank,nickname,type:input.type,area,currency:input.currency,openingCents:input.openingCents,openingDate:input.openingDate};
  }
  function seriesRecord(input){
    if(input.area!==undefined&&!validArea(input.area))throw new Error('Contexto financeiro inválido.');
    if(!input.id||typeof input.id!=='string'||input.id.length>100)throw new Error('Identificador da série inválido.');
    const title=String(input.title||'').trim();
    if(!title||title.length>140)throw new Error('Informe uma descrição de até 140 caracteres.');
    if(!['monthly','installments'].includes(input.mode))throw new Error('Tipo de série inválido.');
    if(!['pay','receive'].includes(input.direction))throw new Error('Natureza inválida.');
    positiveCents(input.amountCents);countOf(input.count);
    if(!validDate(input.startDate))throw new Error('Informe uma primeira data válida.');
    monthlyDate(input.startDate,input.count-1);
    if(!['EUR','USD','BRL'].includes(currencyOf(input)))throw new Error('Moeda não suportada nesta simulação.');
    if(input.mode==='monthly')sum(Array(input.count).fill(input.amountCents));
    else splitInstallments(input.amountCents,input.count);
    const projectIds=projectIdsOf(input);
    return {id:input.id,title,mode:input.mode,direction:input.direction,amountCents:input.amountCents,count:input.count,startDate:input.startDate,categoryId:input.categoryId,area:input.area||'pessoal',currency:currencyOf(input),projectIds,project:projectIds[0]||'',cancelledFrom:null};
  }
  const identityFields=['id','title','mode','direction','amountCents','count','startDate','categoryId','area','currency','project'];
  function occurrenceRows(series){
    const values=series.mode==='installments'?splitInstallments(series.amountCents,series.count):Array(countOf(series.count)).fill(positiveCents(series.amountCents));
    return values.map((amountCents,index)=>({id:`${series.id}:occ:${index+1}`,title:series.title,direction:series.direction,amountCents,dueDate:monthlyDate(series.startDate,index),area:series.area,currency:currencyOf(series),projectIds:projectIdsOf(series),project:projectIdsOf(series)[0]||'',categoryId:series.categoryId,seriesId:series.id,occurrenceIndex:index+1,occurrenceCount:series.count,archived:false}));
  }
  // Mutates only after validating every new row. Existing occurrences, including edits,
  // settlements and cancellations, are never overwritten by a repeated generation.
  function generateSeries(finance,input,projects=[]){
    const proposed=seriesRecord(input),old=(finance.series||[]).find(s=>s.id===proposed.id);
    validateProjectLinks(projects,proposed,proposed.area);
    if(old&&(identityFields.some(key=>old[key]!==proposed[key])||JSON.stringify(projectIdsOf(old))!==JSON.stringify(proposed.projectIds)))throw new Error('Identificador de série já usado por outra configuração.');
    const series=old||proposed;
    categoryFor(finance,series.categoryId,series.direction,series.area);
    const rows=occurrenceRows(series),pending=[];
    for(const row of rows){
      const existing=finance.obligations.find(o=>o.id===row.id);
      if(existing){if(existing.seriesId!==series.id||existing.occurrenceIndex!==row.occurrenceIndex)throw new Error('Identificador de ocorrência já utilizado.');continue;}
      if(series.cancelledFrom&&row.dueDate>=series.cancelledFrom)continue;
      pending.push(row);
    }
    if(!finance.series)finance.series=[];
    if(!old)finance.series.push(series);
    finance.obligations.push(...pending);
    return {series,created:pending,existing:rows.length-pending.length};
  }
  function updateSeriesProjects(finance,seriesId,record,projects){
    const series=(finance.series||[]).find(s=>s.id===seriesId);if(!series)throw new Error('Série não encontrada.');
    const links=validateProjectLinks(projects,record,series.area),rows=finance.obligations.filter(o=>o.seriesId===seriesId);
    if(rows.some(o=>scopeOf(o.area)!==scopeOf(series.area)))throw new Error('Ocorrência de outro espaço.');
    Object.assign(series,{project:links.project,projectIds:[...links.projectIds]});
    rows.forEach(o=>Object.assign(o,{project:links.project,projectIds:[...links.projectIds]}));
    return {series,count:rows.length};
  }
  function activeSettled(finance,id){return sum(finance.transactions.filter(t=>t.obligation===id&&!t.reversed).map(t=>t.cents));}
  function cancelSeries(finance,seriesId,fromDate,today){
    if(!validDate(fromDate)||!validDate(today)||fromDate<today)throw new Error('Escolha hoje ou uma data futura para cancelar.');
    const series=(finance.series||[]).find(s=>s.id===seriesId);if(!series)throw new Error('Série não encontrada.');
    const cutoff=series.cancelledFrom&&series.cancelledFrom<fromDate?series.cancelledFrom:fromDate;
    const canceled=[],preserved=[];
    for(const o of finance.obligations.filter(o=>o.seriesId===seriesId&&o.dueDate>=cutoff)){
      if(activeSettled(finance,o.id)>0){preserved.push(o.id);continue;}
      if(!o.archived){o.archived=true;o.cancelled=true;canceled.push(o.id);}
    }
    series.cancelledFrom=cutoff;
    return {canceled,preserved};
  }
  function transactionCurrency(finance,transaction){
    const account=finance.accounts.find(a=>a.id===(transaction.from||transaction.to));
    return account?currencyOf(account):'EUR';
  }
  function cashRows(finance,{area='pessoal',month='',categoryId='',accountId='',currency='',projectId=''}={}){
    const accounts=new Set(finance.accounts.filter(a=>scopeOf(a.area)===scopeOf(area)).map(a=>a.id));
    return finance.transactions.filter(t=>{
      const o=finance.obligations.find(o=>o.id===t.obligation);
      return (accounts.has(t.from)||accounts.has(t.to))&&(!month||t.date.startsWith(month))&&(!accountId||t.from===accountId||t.to===accountId)&&(!categoryId||o?.categoryId===categoryId)&&(!projectId||Boolean(o)&&matchesProject(o,projectId))&&(!currency||transactionCurrency(finance,t)===currency);
    });
  }
  function cashTotals(finance,filters){
    const totals={};
    for(const t of cashRows(finance,filters).filter(t=>!t.reversed&&t.kind!=='transfer')){
      const currency=transactionCurrency(finance,t),bucket=totals[currency]||(totals[currency]={income:0,expense:0,net:0});
      if(t.kind==='receipt')bucket.income=sum([bucket.income,t.cents]);
      else if(t.kind==='payment')bucket.expense=sum([bucket.expense,t.cents]);
      bucket.net=bucket.income-bucket.expense;
    }
    return totals;
  }
  function ledgerVersion(finance){return stable({accounts:finance.accounts,obligations:finance.obligations,transactions:finance.transactions,categories:finance.categories,series:finance.series});}
  function balance(finance,id){const a=finance.accounts.find(a=>a.id===id);if(!a)throw Error('Conta indisponível.');return sum([a.openingCents,...finance.transactions.filter(t=>!t.reversed).map(t=>(t.to===id?t.cents:0)-(t.from===id?t.cents:0))]);}
  function remaining(finance,o){const value=sum([o.amountCents,-activeSettled(finance,o.id)]);if(value<0)throw Error('As baixas excedem o título; revise o histórico.');return value;}
  function postMovement(finance,kind,input,{scope,today,id,version}={}){
    if(!validArea(scope)||!validDate(today)||typeof id!=='string'||!id||id.length>160)throw Error('Operação financeira inválida.');
    if(!['settle','transfer','reverse','cancel'].includes(kind))throw Error('Tipo de operação indisponível.');
    const request=stable({kind,input,scope:scopeOf(scope)}),old=(finance.operations||[]).find(o=>o.id===id);
    if(old){if(old.request!==request)throw Error('Identificador já utilizado por outra operação.');return old;}
    if(version!==ledgerVersion(finance))throw Error('O financeiro mudou. Reabra o formulário para preservar os registros atuais.');
    const next=clone(finance),same=record=>record&&validArea(record.area)&&scopeOf(record.area)===scopeOf(scope),account=key=>{const a=next.accounts.find(a=>a.id===key&&!a.archived);if(!same(a))throw Error('Conta indisponível neste contexto.');return a;};
    let transaction=null,targetId=null;
    if(kind==='settle'||kind==='transfer'){
      positiveCents(input.cents);if(!validDate(input.date)||input.date>today)throw Error('Registro realizado exige data efetiva válida até hoje.');
      if(next.transactions.some(t=>t.id===id))throw Error('Identificador de movimento já utilizado.');
      if(kind==='settle'){
        const o=next.obligations.find(o=>o.id===input.obligationId&&!o.archived);if(!same(o)||!['pay','receive'].includes(o.direction))throw Error('Lançamento indisponível neste contexto.');
        const a=account(input.accountId);if(currencyOf(a)!==currencyOf(o))throw Error('Conta e lançamento precisam usar a mesma moeda.');
        if(input.date<a.openingDate)throw Error('A baixa não pode anteceder o saldo inicial.');if(input.cents>remaining(next,o))throw Error('O valor excede o restante do lançamento.');
        transaction={id,kind:o.direction==='pay'?'payment':'receipt',obligation:o.id,title:o.title,from:o.direction==='pay'?a.id:null,to:o.direction==='receive'?a.id:null,cents:input.cents,date:input.date,currency:currencyOf(o),area:scopeOf(o.area),reversed:false};targetId=o.id;
      }else{
        const a=account(input.from),b=account(input.to);if(a.id===b.id||currencyOf(a)!==currencyOf(b))throw Error('Escolha contas distintas da mesma moeda.');
        if([a,b].some(a=>input.date<a.openingDate))throw Error('A transferência não pode anteceder os saldos iniciais.');
        transaction={id,kind:'transfer',obligation:null,title:'Transferência: '+a.name+' → '+b.name,from:a.id,to:b.id,cents:input.cents,date:input.date,currency:currencyOf(a),area:scopeOf(a.area),reversed:false};
      }
      next.transactions.push(transaction);
    }else if(kind==='reverse'){
      transaction=next.transactions.find(t=>t.id===input.transactionId);if(!transaction)throw Error('Movimento indisponível.');
      for(const accountId of [transaction.from,transaction.to].filter(Boolean)){const a=next.accounts.find(a=>a.id===accountId);if(!same(a))throw Error('Movimento indisponível neste contexto.');}
      if(transaction.reversed)throw Error('Este movimento já foi estornado.');
      const reason=String(input.reason||'').trim();if(!reason||reason.length>300)throw Error('Informe um motivo de até 300 caracteres para corrigir o registro.');
      Object.assign(transaction,{reversed:true,reversalId:id,reversalDate:today,reversalReason:reason});targetId=transaction.obligation;
    }else{
      const o=next.obligations.find(o=>o.id===input.obligationId);if(!same(o))throw Error('Lançamento indisponível neste contexto.');
      if(activeSettled(next,o.id)>0)throw Error('Lançamento com baixa ativa não pode ser cancelado.');o.archived=true;o.cancelled=true;targetId=o.id;
    }
    for(const a of next.accounts)balance(next,a.id);
    const receipt={id,kind,request,date:today,scope:scopeOf(scope),targetId,transactionId:transaction?.id||null};
    finance.transactions.splice(0,finance.transactions.length,...next.transactions);finance.obligations.splice(0,finance.obligations.length,...next.obligations);
    finance.operations=finance.operations||[];finance.operations.push(receipt);return receipt;
  }
  function validMonth(month){return typeof month==='string'&&/^\d{4}-\d{2}$/.test(month)&&validDate(month+'-01');}
  function budgetVersion(record){return stable(record);}
  function validateBudget(finance,input,scope){
    if(!validArea(scope)||!validMonth(input.month)||!['EUR','BRL','USD'].includes(input.currency))throw Error('Escolha período e moeda válidos.');
    if(typeof input.id!=='string'||!input.id||input.id.length>160||!Number.isSafeInteger(input.amountCents)||input.amountCents<0)throw Error('Orçamento inválido: informe valor não negativo em centavos.');
    const category=(finance.categories||[]).find(c=>c.id===input.categoryId&&!c.archived&&scopeOf(c.area)===scopeOf(scope));if(!category)throw Error('Escolha uma categoria deste contexto.');
    const record={id:input.id,month:input.month,currency:input.currency,categoryId:category.id,direction:category.direction,area:scopeOf(scope),amountCents:input.amountCents};
    if((finance.budgets||[]).some(b=>b.id!==record.id&&b.month===record.month&&b.currency===record.currency&&b.categoryId===record.categoryId&&scopeOf(b.area)===record.area))throw Error('Esta categoria já tem orçamento neste período e moeda. Edite o existente.');
    return record;
  }
  function saveBudget(finance,input,{scope,id,version}={}){
    if(typeof id!=='string'||!id)throw Error('Identificador de orçamento inválido.');
    const request=stable({input,scope:scopeOf(scope)}),repeat=(finance.budgetOperations||[]).find(o=>o.id===id);
    if(repeat){if(repeat.request!==request)throw Error('Esta operação de orçamento já foi usada.');return repeat;}
    const prior=(finance.budgets||[]).find(b=>b.id===input.id);
    if(prior&&(scopeOf(prior.area)!==scopeOf(scope)||version!==budgetVersion(prior))||!prior&&version!==undefined)throw Error('O orçamento mudou. Reabra o formulário.');
    const record=validateBudget(finance,input,scope),result={id,request,budgetId:record.id,before:prior?clone(prior):null,after:budgetVersion(record)};
    finance.budgets=finance.budgets||[];if(prior)Object.assign(prior,record);else finance.budgets.push(record);
    finance.budgetOperations=finance.budgetOperations||[];finance.budgetOperations.push(result);return result;
  }
  function budgetReport(finance,{scope='pessoal',month,currency='EUR'}={}){
    if(!validArea(scope)||!validMonth(month)||!['EUR','BRL','USD'].includes(currency))throw Error('Recorte do orçamento inválido.');
    const same=o=>scopeOf(o.area)===scopeOf(scope),categories=(finance.categories||[]).filter(same),budgets=(finance.budgets||[]).filter(b=>same(b)&&b.month===month&&b.currency===currency);
    const obligations=finance.obligations.filter(o=>same(o)&&!o.archived&&currencyOf(o)===currency&&o.dueDate?.startsWith(month));
    const movements=cashRows(finance,{area:scope,month,currency}).filter(t=>!t.reversed&&t.kind!=='transfer');
    const keys=new Set([...budgets.map(b=>b.categoryId),...obligations.map(o=>o.categoryId),...movements.map(t=>finance.obligations.find(o=>o.id===t.obligation)?.categoryId)]);
    return [...keys].map(categoryId=>{
      const category=categories.find(c=>c.id===categoryId),budget=budgets.find(b=>b.categoryId===categoryId),due=obligations.filter(o=>o.categoryId===categoryId),real=movements.filter(t=>finance.obligations.find(o=>o.id===t.obligation)?.categoryId===categoryId);
      const committedCents=sum(due.map(o=>remaining(finance,o))),realizedCents=sum(real.map(t=>t.cents)),forecastCents=sum([committedCents,realizedCents]);
      return {categoryId:categoryId||'',name:category?.name||'Sem categoria',direction:category?.direction||due[0]?.direction||'pay',budgetId:budget?.id||'',budgetCents:budget?.amountCents??null,committedCents,realizedCents,forecastCents,marginCents:budget?sum([budget.amountCents,-forecastCents]):null,obligationIds:due.map(o=>o.id),transactionIds:real.map(t=>t.id),currency};
    }).sort((a,b)=>a.direction.localeCompare(b.direction)||a.name.localeCompare(b.name));
  }
  function reviewFinance(finance,{scope='pessoal',today,month=today?.slice(0,7),currency='EUR'}={}){
    if(!validArea(scope)||!validDate(today))throw Error('Contexto ou dia inválido.');const issues=[];
    for(const o of finance.obligations.filter(o=>scopeOf(o.area)===scopeOf(scope)&&!o.archived&&remaining(finance,o)>0)){
      if(o.dueDate<today)issues.push({id:'late:'+o.id,kind:'overdue',targetId:o.id,title:o.title,reason:o.direction==='pay'?'Pagamento pendente com vencimento passado.':'Recebimento previsto ainda pendente.',currency:currencyOf(o),cents:remaining(finance,o)});
      if(!finance.accounts.some(a=>!a.archived&&scopeOf(a.area)===scopeOf(scope)&&currencyOf(a)===currencyOf(o)))issues.push({id:'account:'+o.id,kind:'account',targetId:o.id,title:o.title,reason:'Falta uma conta compatível para registrar a baixa.',currency:currencyOf(o),cents:remaining(finance,o)});
    }
    for(const row of budgetReport(finance,{scope,month,currency})){
      if(row.budgetCents===null&&row.forecastCents>0)issues.push({id:'budget:'+row.categoryId,kind:'budget',categoryId:row.categoryId,title:row.name,reason:'Categoria com movimento ou compromisso, sem orçamento definido.'});
      else if(row.direction==='pay'&&row.marginCents<0)issues.push({id:'over:'+row.categoryId,kind:'budget',categoryId:row.categoryId,title:row.name,reason:'Realizado e restante previsto ultrapassam o limite da categoria.',currency,cents:-row.marginCents});
    }
    return issues;
  }
  const api={scopeOf,currencyOf,accountTypes,projectIdsOf,validateProjectLinks,matchesProject,validDate,money,sum,splitInstallments,monthlyDate,categoryFor,validateCategory,validateAccount,seriesRecord,occurrenceRows,generateSeries,updateSeriesProjects,cancelSeries,activeSettled,transactionCurrency,cashRows,cashTotals,ledgerVersion,balance,remaining,postMovement,validMonth,budgetVersion,validateBudget,saveBudget,budgetReport,reviewFinance};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GNFinanceDomain=api;
})(typeof window!=='undefined'?window:globalThis);
