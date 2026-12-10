'use strict';
(function(root){
  const statuses={inbox:'Inbox',a_fazer:'A fazer',em_andamento:'Em andamento',aguardando:'Aguardando',concluida:'Concluídas'};
  const scopeOf=value=>value==='profissional'?'profissional':'pessoal';
  const currencyOf=value=>value.currency||'EUR';
  function validDate(date){if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;const parsed=new Date(date+'T00:00:00Z');return !Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===date;}
  function effectiveDate(date,today){if(!validDate(date))throw new Error('Informe uma data civil válida.');if(!validDate(today))throw new Error('Data de referência ausente ou inválida.');if(date>today)throw new Error('Data futura é previsão; um movimento realizado não pode estar no futuro.');}
  function setTaskStatus(task,status){if(!statuses[status])throw new Error('Estado de tarefa inválido.');task.status=status;task.done=status==='concluida';return task;}
  function parseCents(value){const normalized=String(value).trim().replace(',','.');if(!/^\d+(?:\.\d{1,2})?$/.test(normalized))throw new Error('Informe um valor positivo com até duas casas decimais.');const [whole,fraction='']=normalized.split('.');const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));if(!Number.isSafeInteger(cents)||cents<=0)throw new Error('O valor deve ser maior que zero.');return cents;}
  function validateRelation(projects,relations,from,to,type){
    if(!['depends_on','related_to'].includes(type))throw new Error('Tipo de relação inválido.');
    const a=projects.find(p=>p.id===from),b=projects.find(p=>p.id===to);if(!a||!b)throw new Error('Selecione projetos existentes.');
    if(from===to)throw new Error('Um projeto não pode depender de si mesmo.');if(scopeOf(a.area)!==scopeOf(b.area))throw new Error('Não vincule projetos pessoais a profissionais.');
    if(relations.some(r=>r.type===type&&(r.from===from&&r.to===to||type==='related_to'&&r.from===to&&r.to===from)))throw new Error('Esta relação já existe.');
    if(type==='depends_on'){const seen=new Set();const reaches=node=>{if(node===from)return true;if(seen.has(node))return false;seen.add(node);return relations.filter(r=>r.type==='depends_on'&&r.from===node).some(r=>reaches(r.to));};if(reaches(to))throw new Error('Esta dependência criaria um ciclo.');}
    return true;
  }
  function accountBalance(finance,id){const a=finance.accounts.find(a=>a.id===id);if(!a)throw new Error('Conta não encontrada.');return a.openingCents+finance.transactions.filter(t=>!t.reversed).reduce((sum,t)=>sum+(t.to===id?t.cents:0)-(t.from===id?t.cents:0),0);}
  function settledCents(finance,id){return finance.transactions.filter(t=>!t.reversed&&t.obligation===id).reduce((sum,t)=>sum+t.cents,0);}
  function remainingCents(finance,o){return Math.max(0,o.amountCents-settledCents(finance,o.id));}
  function settle(finance,{id,obligationId,accountId,cents,date,today}){
    const prior=finance.transactions.find(t=>t.id===id);if(prior){if(prior.kind==='transfer'||prior.obligation!==obligationId||prior.cents!==cents||prior.date!==date||(prior.from||prior.to)!==accountId)throw new Error('Identificador já usado por outro registro.');return prior;}
    const o=finance.obligations.find(o=>o.id===obligationId&&!o.archived),a=finance.accounts.find(a=>a.id===accountId);if(!o||!a)throw new Error('Obrigação ou conta não encontrada.');
    if(scopeOf(o.area)!==scopeOf(a.area))throw new Error('Conta e obrigação precisam pertencer ao mesmo âmbito.');
    if(currencyOf(o)!==currencyOf(a))throw new Error('O núcleo não converte moedas; use uma conta da mesma moeda.');
    if(!Number.isSafeInteger(cents)||cents<=0||cents>remainingCents(finance,o))throw new Error('A baixa deve ser positiva e não superar o valor pendente.');
    effectiveDate(date,today);
    const t={id,kind:o.direction==='pay'?'payment':'receipt',obligation:o.id,title:o.title,from:o.direction==='pay'?a.id:null,to:o.direction==='receive'?a.id:null,cents,date,reversed:false};finance.transactions.push(t);return t;
  }
  function transfer(finance,{id,from,to,cents,date,today}){
    const prior=finance.transactions.find(t=>t.id===id);if(prior){if(prior.kind!=='transfer'||prior.from!==from||prior.to!==to||prior.cents!==cents||prior.date!==date)throw new Error('Identificador já usado por outro registro.');return prior;}
    const a=finance.accounts.find(a=>a.id===from),b=finance.accounts.find(a=>a.id===to);if(!a||!b||from===to)throw new Error('Escolha contas distintas.');
    if(scopeOf(a.area)!==scopeOf(b.area))throw new Error('A transferência não pode misturar âmbitos.');if(!Number.isSafeInteger(cents)||cents<=0)throw new Error('Informe valor positivo.');
    if(currencyOf(a)!==currencyOf(b))throw new Error('Transferência entre moedas distintas não está habilitada.');effectiveDate(date,today);
    const t={id,kind:'transfer',obligation:null,title:`Transferência: ${a.name} → ${b.name}`,from,to,cents,date,reversed:false};finance.transactions.push(t);return t;
  }
  function reverse(finance,id){const t=finance.transactions.find(t=>t.id===id);if(!t)throw new Error('Registro não encontrado.');t.reversed=true;return t;}
  const api={statuses,scopeOf,setTaskStatus,parseCents,validDate,validateRelation,accountBalance,settledCents,remainingCents,settle,transfer,reverse};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.GNDomain=api;
})(typeof window!=='undefined'?window:globalThis);
