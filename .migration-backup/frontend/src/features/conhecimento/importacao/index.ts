import {ApiFailure,previewImport,applyImport} from '../../../api';
import type {ImportSelection,ImportPreview,ImportRequest,ImportResult} from './types';
type Bag=Record<string,any>;
const MAX_BYTES=1024*1024;
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const record=(v:unknown):v is Bag=>!!v&&typeof v==='object'&&!Array.isArray(v);
const kindLabels:Record<string,string>={source:'Fonte',project:'Projeto',task:'Tarefa',milestone:'Marco',project_section:'Etapa',project_relation:'Vínculo de projetos'};
const stateLabels={new:'Novo',unchanged:'Já existe · preservar',conflict:'Conflito · não sobrescrever'};

/** Reduce the envelope only. Domain data remains unchanged for authoritative validation. */
export function minimizeSelection(value:unknown):ImportSelection{
 if(!record(value)||value.schemaVersion!==1||value.scope!=='pessoal'||!Array.isArray(value.entities)||value.entities.length<1||value.entities.length>100||!record(value.manifest)||value.manifest.scope!=='pessoal'||!Array.isArray(value.manifest.sources))throw Error('Escolha uma seleção pessoal preparada, com até 100 registros.');
 if(value.entities.some((e:unknown)=>!record(e)||e.scope!=='pessoal'||e.area==='profissional'||!record(e.data)||e.data.area==='profissional'))throw Error('A seleção precisa conter somente registros pessoais.');
 const sources=value.manifest.sources.map((s:unknown)=>{if(!record(s)||typeof s.id!=='string'||typeof s.path!=='string'||typeof s.sha256!=='string')throw Error('O manifesto de fontes está incompleto.');return {id:s.id,path:s.path,sha256:s.sha256};});
 return clone({schemaVersion:1,scope:'pessoal',entities:value.entities,manifest:{scope:'pessoal',sources}});
}
function validPreview(value:unknown):value is ImportPreview{
 if(!record(value)||value.schemaVersion!==1||!/^[a-f0-9]{64}$/i.test(value.selectionHash)||!Number.isSafeInteger(value.baseRevision)||value.baseRevision<0||typeof value.canApply!=='boolean'||!record(value.summary)||!Array.isArray(value.records)||!Array.isArray(value.sources)||!Array.isArray(value.warnings))return false;
 if(['selected','create','unchanged','conflicts','links','warnings'].some(k=>!Number.isSafeInteger(value.summary[k])||value.summary[k]<0)||value.records.length>100||value.sources.length>100)return false;
 if(value.summary.selected!==value.records.length||value.summary.selected!==value.summary.create+value.summary.unchanged+value.summary.conflicts||value.summary.warnings!==value.warnings.length)return false;
 if(!['prepared_not_imported','already_present','conflict'].includes(value.status)||value.canApply!==(value.status==='prepared_not_imported'&&value.summary.create>0&&value.summary.conflicts===0))return false;
 return value.records.every((r:unknown)=>record(r)&&typeof r.id==='string'&&typeof r.kind==='string'&&typeof r.title==='string'&&['new','unchanged','conflict'].includes(r.state))&&value.sources.every((s:unknown)=>record(s)&&typeof s.path==='string'&&typeof s.sha256==='string')&&value.warnings.every((w:unknown)=>record(w)&&typeof w.message==='string'&&typeof w.code==='string');
}
export function mountKnowledgeImport(ctx:Bag,bridge:Bag,transport={preview:previewImport,apply:applyImport}){
 const {state,escape:safe,button,showDialog,closeDialog,render}=ctx;
 let selection:ImportSelection|undefined,preview:ImportPreview|undefined,filename='',error='',busy=false,uncertain=false,completed=false,generation=0;
 const personal=()=>state.scope!=='profissional';
 function clear(){generation++;selection=undefined;preview=undefined;filename='';error='';busy=false;uncertain=false;completed=false;}
 function message(text:string){error=text;render();}
 function guard(){if(!personal())return false;if(bridge.paused||state.demoState==='offline'){message('Aguarde a conexão e a gravação atual.');return false;}return true;}
 async function readFile(file:File){
  if(!personal()||busy)return;
  if(uncertain){message('Confira a importação pendente antes de escolher outra seleção.');return;}
  clear();const current=generation;busy=true;render();
  try{
   if(file.size>MAX_BYTES)throw Error('O arquivo deve ter no máximo 1 MiB.');
   const text=await file.text();if(new TextEncoder().encode(text).byteLength>MAX_BYTES)throw Error('O arquivo deve ter no máximo 1 MiB.');
   let parsed:unknown;try{parsed=JSON.parse(text.replace(/^\uFEFF/,''));}catch{throw Error('O arquivo precisa ser um JSON válido de seleção preparada.');}
   const selected=minimizeSelection(parsed);
   if(current!==generation||!personal())return;
   selection=selected;filename=file.name;
  }catch(cause){if(current===generation&&personal())error=cause instanceof Error?cause.message:'Não foi possível ler a seleção.';}
  finally{if(current===generation){busy=false;render();}}
 }
 async function requestPreview(){
  if(!selection||busy||uncertain||!guard())return;
  const current=generation,selected=clone(selection);busy=true;preview=undefined;error='';completed=false;render();
  try{
   const result=await transport.preview(selected);if(current!==generation||!personal())return;
   if(!validPreview(result))throw Error('O servidor não retornou uma prévia válida. Nenhuma importação foi aplicada.');
   preview=clone(result);
  }catch(cause){if(current===generation&&personal())error=cause instanceof ApiFailure?cause.message:cause instanceof Error?cause.message:'A prévia não pôde ser confirmada.';}
  finally{if(current===generation){busy=false;render();}}
 }
 function previewBody(){
  if(!preview)return '';
  const counts=preview.summary;
  return `<p>${counts.selected} registros · ${counts.create} novos · ${counts.unchanged} já existentes · ${counts.conflicts} conflitos.</p><table><caption>Registros selecionados</caption><thead><tr><th>Tipo</th><th>Registro</th><th>Resultado</th></tr></thead><tbody>${preview.records.map(r=>`<tr><td>${safe(kindLabels[r.kind]||r.kind)}</td><td>${safe(r.title)}</td><td>${safe(stateLabels[r.state])}</td></tr>`).join('')}</tbody></table>${preview.warnings.length?`<ul>${preview.warnings.map(w=>`<li>${safe(w.message)}</li>`).join('')}</ul>`:''}<details><summary>Origem declarada das fontes</summary>${preview.sources.map(s=>`<p>${safe(s.path)}<br><code>${safe(s.sha256)}</code></p>`).join('')||'<p>Sem fontes declaradas.</p>'}</details><p class="small muted">Os hashes são os declarados no manifesto. Este navegador não verifica os arquivos físicos do cofre. A importação não autoriza envio dessas fontes à OpenAI.</p>`;
 }
 function openPreview(){
  if(!preview||!personal()||busy)return;
  showDialog('Revisar seleção privada',previewBody()+`<div class="dialog-actions">${button('Fechar','close-dialog')}${preview.canApply&&!preview.summary.conflicts&&!completed?button(uncertain?'Conferir importação':'Aplicar seleção','knowledge-import-apply',true):''}</div>`);
 }
 async function applySelection(){
  if(!selection||!preview||busy||completed||!preview.canApply||preview.summary.conflicts||!guard())return;
  const current=generation,request:ImportRequest={selection:clone(selection),selectionHash:preview.selectionHash,baseRevision:preview.baseRevision};
  closeDialog();busy=true;error='';
  try{
   await bridge.runServerAction(async()=>{
    try{
     const result:ImportResult=await transport.apply(request);
     if(!result||!['imported','already_present'].includes(result.status)||typeof result.operationId!=='string'||!Number.isSafeInteger(result.revision)||!Array.isArray(result.entities))throw new ApiFailure('NETWORK','A resposta da importação não pôde ser confirmada. Confira a mesma operação.',0);
     // The coordinator still needs a fresh bootstrap before announcing success.
     // If that read fails, keep this exact request available for receipt recovery.
     if(current===generation){uncertain=true;error='O lote foi recebido. Aguarde a atualização dos módulos ou confira a mesma importação após reconectar.';}
     return result;
    }catch(cause){
     if(current===generation){
      if(!(cause instanceof ApiFailure)||cause.code==='NETWORK'||cause.status>=500){uncertain=true;error='A resposta não foi confirmada. Após reconectar, confira a mesma importação; a seleção e o ID do lote serão preservados.';}
      else if(cause instanceof ApiFailure&&cause.status===409){preview=undefined;uncertain=false;error='Os dados mudaram ou há conflito. Gere uma nova prévia; nenhuma versão humana será sobrescrita.';}
      else {uncertain=false;error=cause.message;}
     }
     throw cause;
    }
   },(result:ImportResult)=>{
    if(current===generation){uncertain=false;completed=true;error='';}
    return result.status==='already_present'?'A seleção já está presente. Nenhum registro foi duplicado.':'Seleção importada. Os registros confirmados estão disponíveis nos módulos relacionados.';
   });
  }finally{if(current===generation){busy=false;render();}}
 }
 function panel(){
  if(!personal())return ctx.heading('Importação','A seleção preparada está disponível somente no contexto pessoal.');
  return ctx.heading('Importação','Seleção privada do Obsidian, revisada antes da gravação.')+`<section class="panel"><div class="panel-body"><label class="form-field">Seleção preparada (.json · até 1 MiB)<input id="knowledge-import-file" type="file" accept=".json,application/json"${busy||uncertain?' disabled':''}></label>${filename?`<p>Arquivo selecionado: ${safe(filename)}</p>`:''}<p class="small muted">Somente o arquivo escolhido será enviado ao backend privado. O cofre e sua configuração permanecem no computador.</p><p role="status" aria-live="polite">${busy?'Processando…':completed?'Importação confirmada.':preview?.status==='already_present'?'Seleção já presente; nenhum registro será criado.':''}</p><p class="form-error" role="alert">${safe(error)}</p><div class="button-row">${button('Gerar prévia','knowledge-import-preview',false,!selection||busy||uncertain?'disabled':'')}${preview?button('Ver prévia','knowledge-import-open',false,busy?'disabled':''):''}${uncertain?button('Conferir importação','knowledge-import-apply',true,busy?'disabled':''):''}</div>${preview?previewBody():''}</div></section>`;
 }
 ctx.actions['knowledge-import-preview']=()=>void requestPreview();ctx.actions['knowledge-import-open']=openPreview;ctx.actions['knowledge-import-apply']=()=>void applySelection();ctx.mutationActions.add('knowledge-import-apply');
 document.addEventListener('change',event=>{const input=event.target as HTMLInputElement;if(input.id==='knowledge-import-file'&&input.files?.[0])void readFile(input.files[0]);});
 ctx.renderHooks.push(()=>{if(!personal()&&(selection||preview||filename||busy)){clear();if(document.querySelector('#dialog[open] [data-action="knowledge-import-apply"]'))closeDialog();}});
 const plugin={panel};ctx.plugins.knowledgeImport=plugin;return plugin;
}
