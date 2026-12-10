import {canonical,prepareCommand,validateCommand,CommandError} from '../validation.mjs';

export const SELECTION_LIMITS={entities:100,bytes:1048576};
const kinds=new Set(['source','project','task','milestone','project_section','project_relation']);
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const clone=x=>JSON.parse(JSON.stringify(x));
const key=row=>row.kind+':'+row.id;
const fail=code=>{throw new CommandError(code,code,422);};
export function safeSourcePath(value){
 if(typeof value!=='string'||!value||value.length>600||/^[\\/]|[:\u0000-\u001f\u007f]/.test(value))return false;
 return !value.split(/[\\/]/).some(part=>!part||/[. ]$/.test(part)||['.','..','.obsidian','.memory-bridge','10 trabalho profissional'].includes(part.toLocaleLowerCase('pt')));
}
/** Structural checks and a stable hash input do not depend on today's domain state. */
export function inspectSelection(selection){
 if(!object(selection)||Object.keys(selection).some(k=>!['schemaVersion','scope','entities','manifest'].includes(k))||selection.schemaVersion!==1||selection.scope!=='pessoal'||!Array.isArray(selection.entities)||!selection.entities.length||selection.entities.length>SELECTION_LIMITS.entities)fail('INVALID_SELECTION');
 if(new TextEncoder().encode(JSON.stringify(selection)).length>SELECTION_LIMITS.bytes)fail('SELECTION_TOO_LARGE');
 if(!object(selection.manifest)||selection.manifest.scope!=='pessoal'||!Array.isArray(selection.manifest.sources))fail('INVALID_MANIFEST');
 const seen=new Set();
 for(const row of selection.entities){
  if(!object(row)||Object.keys(row).some(k=>!['kind','id','scope','area','data'].includes(k))||!kinds.has(row.kind)||row.scope!=='pessoal'||!['pessoal','estudos'].includes(row.area)||!object(row.data)||row.data.area!==row.area||row.data.id!==row.id||seen.has(key(row)))fail('INVALID_SELECTION_ENTITY');
  seen.add(key(row));
 }
 const sources=selection.entities.filter(r=>r.kind==='source');
 if(sources.length!==selection.manifest.sources.length||new Set(selection.manifest.sources.map(s=>s?.id)).size!==sources.length)fail('SOURCE_MANIFEST_MISMATCH');
 const manifest=[];
 for(const entry of selection.manifest.sources){
  const source=object(entry)&&sources.find(r=>r.id===entry.id);
  if(!source||!safeSourcePath(entry.path)||entry.path!==source.data.source_path||!/^[a-f\d]{64}$/i.test(entry.sha256||'')||source.data.sha256!==entry.sha256)fail('SOURCE_MANIFEST_MISMATCH');
  manifest.push({id:entry.id,path:entry.path,sha256:entry.sha256});
 }
 const command={operationId:'validate-selection',baseRevision:0,scope:'pessoal',changes:selection.entities.map(r=>({op:'put',kind:r.kind,id:r.id,expectedVersion:null,data:clone(r.data)})),finance:[],reason:'Importação seletiva revisada'};
 validateCommand(command);
 const entities=clone(selection.entities).sort((a,b)=>key(a).localeCompare(key(b)));
 const fingerprint={schemaVersion:1,scope:'pessoal',entities:entities.map(({kind,id,scope,area,data})=>({kind,id,scope,area,data}))};
 return {entities,fingerprint,sources:manifest,command};
}
/** Portable domain validation shared by the Node CLI and authenticated Edge Function. */
export function validateSelectionData(selection,{today}={}){
 const inspected=inspectSelection(selection),validated=prepareCommand([],inspected.command,{today});
 return {...inspected,entities:validated.projected.sort((a,b)=>key(a).localeCompare(key(b))),links:validated.links.length,warnings:validated.warnings};
}
export function compareSelection(validated,snapshot){
 if(!object(snapshot)||snapshot.schemaVersion!==1||!Number.isSafeInteger(snapshot.revision)||snapshot.revision<0||!Array.isArray(snapshot.entities))fail('INVALID_BOOTSTRAP');
 const old=new Map(snapshot.entities.map(r=>[key(r),r]));if(old.size!==snapshot.entities.length)fail('INVALID_BOOTSTRAP');
 const missing=[],conflicts=[],records=[];
 for(const row of validated.entities){
  const prior=old.get(key(row));let state='unchanged';
  if(!prior){state='new';missing.push(row);}
  else if(prior.deleted||prior.scope!==row.scope||prior.area!==row.area||canonical(prior.data)!==canonical(row.data)){state='conflict';conflicts.push(key(row));}
  records.push({kind:row.kind,id:row.id,title:String(row.data.name||row.data.title||row.id).slice(0,200),state});
 }
 return {missing,conflicts,records};
}
export function importCommand(missing,revision,operationId){
 return {operationId,baseRevision:revision,scope:'pessoal',changes:missing.map(r=>({op:'put',kind:r.kind,id:r.id,expectedVersion:null,data:clone(r.data)})),finance:[],reason:'Importação seletiva revisada'};
}
