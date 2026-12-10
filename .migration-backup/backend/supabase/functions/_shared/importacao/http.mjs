import {prepareCommand,requestHash,CommandError} from '../validation.mjs';
import {inspectSelection,validateSelectionData,compareSelection,importCommand} from './selection.mjs';
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const messages={INVALID_REQUEST:'Revise os campos enviados.',INVALID_SELECTION:'Selecione um pacote pessoal preparado para importação.',SELECTION_TOO_LARGE:'A seleção excede o limite de 1 MiB.',INVALID_MANIFEST:'O manifesto de origem está incompleto.',INVALID_SELECTION_ENTITY:'A seleção contém um registro ou âmbito não permitido.',SOURCE_MANIFEST_MISMATCH:'As fontes não correspondem ao manifesto declarado.',INVALID_REFERENCE:'Um vínculo da seleção está ausente ou incompatível.',PROJECT_GOAL_WARNING:'Há datas fora da meta do projeto. Revise a seleção antes de importar.',IMPORT_CONFLICT:'Um registro já foi alterado, arquivado ou removido. A importação preservou a versão atual.',STALE_VERSION:'Os dados mudaram depois da prévia. Revise a seleção novamente.',SELECTION_CHANGED:'O arquivo mudou depois da prévia. Revise a seleção novamente.',IDEMPOTENCY_CONFLICT:'Este identificador já foi usado com outro conteúdo.',FORBIDDEN:'Acesso não autorizado.',INVALID_ENTITY:'A seleção contém um campo inválido.',INVARIANT_VIOLATION:'A seleção não respeita os vínculos, datas ou regras atuais.',SERVER_ERROR:'Não foi possível confirmar a importação. Retente a mesma seleção para conferir o recibo.'};
function fail(code){throw new CommandError(code,messages[code]||messages.SERVER_ERROR,['STALE_VERSION','IMPORT_CONFLICT','SELECTION_CHANGED','IDEMPOTENCY_CONFLICT'].includes(code)?409:code==='FORBIDDEN'?403:code==='SERVER_ERROR'?503:422);}
function bodyOnly(body,keys){if(!object(body)||Object.keys(body).some(k=>!keys.includes(k)))fail('INVALID_REQUEST');}
const ownerOK=id=>typeof id==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id);
export function createImportGateway({snapshot,prior,commit,today}){
 const safe=fn=>async(...args)=>{try{return await fn(...args);}catch(error){if(error instanceof CommandError&&messages[error.code])fail(error.code);if(messages[error?.code])fail(error.code);fail('SERVER_ERROR');}};
 async function current(owner){if(!ownerOK(owner))fail('FORBIDDEN');const value=await snapshot(owner);if(value?.ownerId!==owner)fail('FORBIDDEN');return value;}
 async function checked(selection,state){const data=validateSelectionData(selection,{today:today(state)});return {...data,selectionHash:await requestHash(data.fingerprint)};}
 return {
  preview:safe(async(owner,body)=>{
   bodyOnly(body,['selection']);const state=await current(owner),valid=await checked(body.selection,state),comparison=compareSelection(valid,state);
   // Validate against the whole workspace, since commit replaces its complete link projection.
   const prepared=!comparison.conflicts.length&&comparison.missing.length?prepareCommand(state.entities,importCommand(comparison.missing,state.revision,'preview-selection'),{today:today(state)}):null;
   const warnings=(prepared?.warnings||valid.warnings||[]).map(w=>({code:String(w.code||'REVIEW_REQUIRED'),message:'Revise as datas e os vínculos indicados na seleção.'}));
   const status=comparison.conflicts.length?'conflict':comparison.missing.length?'prepared_not_imported':'already_present';
   return {schemaVersion:1,selectionHash:valid.selectionHash,baseRevision:state.revision,status,summary:{selected:valid.entities.length,create:comparison.missing.length,unchanged:valid.entities.length-comparison.missing.length-comparison.conflicts.length,conflicts:comparison.conflicts.length,links:valid.links,warnings:warnings.length},records:comparison.records,sources:valid.sources,warnings,canApply:status==='prepared_not_imported'};
  }),
  apply:safe(async(owner,body)=>{
   bodyOnly(body,['selection','selectionHash','baseRevision']);if(!ownerOK(owner))fail('FORBIDDEN');
   if(!Number.isSafeInteger(body.baseRevision)||body.baseRevision<0||typeof body.selectionHash!=='string'||!/^[a-f\d]{64}$/.test(body.selectionHash))fail('INVALID_REQUEST');
   const inspected=inspectSelection(body.selection),selectionHash=await requestHash(inspected.fingerprint);if(selectionHash!==body.selectionHash)fail('SELECTION_CHANGED');
   const operationId='selection-import:'+selectionHash.slice(0,48)+':r'+body.baseRevision;
   const hash=await requestHash({type:'selection-import',version:1,scope:'pessoal',selectionHash,baseRevision:body.baseRevision});
   // Replay precedes workspace/version/conflict checks; a lost HTTP response is safe to repeat.
   const previous=await prior(owner,operationId);
   if(previous){if(previous.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT');if(previous.result?.operationId!==operationId||!Number.isSafeInteger(previous.result.revision)||!Array.isArray(previous.result.entities))fail('SERVER_ERROR');return{...previous.result,status:'imported',replayed:true};}
   const state=await current(owner);
   if(state.revision!==body.baseRevision)fail('STALE_VERSION');
   const valid=validateSelectionData(body.selection,{today:today(state)});
   const comparison=compareSelection(valid,state);if(comparison.conflicts.length)fail('IMPORT_CONFLICT');
   if(!comparison.missing.length)return{status:'already_present',operationId,revision:state.revision,entities:[],replayed:false};
   const command=importCommand(comparison.missing,state.revision,operationId),prepared=prepareCommand(state.entities,command,{today:today(state)});
   const receipt=await commit(owner,command,hash,prepared);
   if(receipt?.operationId!==operationId||!Number.isSafeInteger(receipt.revision)||receipt.revision<=state.revision||!Array.isArray(receipt.entities))fail('SERVER_ERROR');
   return{...receipt,status:'imported'};
  })
 };
}
