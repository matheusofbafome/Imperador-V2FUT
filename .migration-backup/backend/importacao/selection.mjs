import {createHash} from 'node:crypto';
import {readFile,realpath,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {canonical,prepareCommand,validateCommand} from '../supabase/functions/_shared/validation.mjs';
import {validateSelectionData,compareSelection,importCommand,safeSourcePath} from '../supabase/functions/_shared/importacao/selection.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const key=row=>row.kind+':'+row.id;
const error=(code)=>Object.assign(new Error(code),{code});
const emptyBootstrap=()=>({schemaVersion:1,revision:0,entities:[]});
const safeRelative=safeSourcePath;

/** Only the selected personal project sources and actionable records are accepted. */
export function validateSelection(selection,{today}={}){
  const validated=validateSelectionData(selection,{today}),entities=validated.entities,selectionHash=sha(canonical(validated.fingerprint));
  return {entities,selectionHash,links:validated.links.length,warnings:validated.warnings};
}

/** Reimport is create-only: identical records are skipped, human edits are conflicts. */
export function planImport(selection,bootstrap=emptyBootstrap(),{today}={}){
  const validated=validateSelection(selection,{today});
  const {missing,conflicts}=compareSelection(validated,bootstrap);
  if(conflicts.length)throw Object.assign(error('IMPORT_CONFLICT'),{conflictCount:conflicts.length});
  const command=missing.length?importCommand(missing,bootstrap.revision,'import-'+validated.selectionHash.slice(0,48)+'-r'+bootstrap.revision):null;
  const result=command?prepareCommand(bootstrap.entities,command,{today}):null;
  return {schemaVersion:1,selectionHash:validated.selectionHash,command,summary:{selected:validated.entities.length,create:missing.length,unchanged:validated.entities.length-missing.length,links:result?.links.length??validated.links,warnings:result?.warnings.length??0},status:command?'prepared_not_imported':'already_present'};
}

/** Hash verification reads only the exact files already listed in the selection. */
export async function verifySelectedSources(selection,vault){
  if(!vault)throw error('VAULT_PATH_REQUIRED');
  const root=await realpath(vault);let checked=0;
  for(const source of selection.manifest.sources){
    if(!safeRelative(source.path))throw error('INVALID_SOURCE_PATH');
    const resolved=await realpath(path.resolve(root,source.path));
    const relative=path.relative(root,resolved);
    if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw error('INVALID_SOURCE_PATH');
    if(sha(await readFile(resolved))!==source.sha256.toLowerCase())throw error('SOURCE_CHANGED');
    checked++;
  }
  return {checked,matching:true};
}

function requirePrivate(file){
  const absolute=path.resolve(file),parts=absolute.split(path.sep);
  if(!parts.includes('private')||parts.includes('frontend')||parts.includes('dist'))throw error('PRIVATE_OUTPUT_REQUIRED');
  return absolute;
}
async function readJson(file){return JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''));}
async function writePrivate(file,data,{exclusive=false}={}){
  const absolute=requirePrivate(file);await mkdir(path.dirname(absolute),{recursive:true});
  await writeFile(absolute,JSON.stringify(data,null,2)+'\n',{encoding:'utf8',flag:exclusive?'wx':'w',mode:0o600});
}
function credentialRole(value){try{return JSON.parse(Buffer.from(value.split('.')[1],'base64url').toString()).role;}catch{return null;}}
export function apiClient({url,publishable,accessToken,fetchImpl=fetch}){
  let parsed;try{parsed=new URL(url);}catch{throw error('INVALID_API_URL');}
  if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash||parsed.pathname!=='/')throw error('INVALID_API_URL');
  if(!publishable||!(publishable.startsWith('sb_publishable_')||credentialRole(publishable)==='anon')||credentialRole(accessToken)!=='authenticated')throw error('OWNER_SESSION_REQUIRED');
  const endpoint=parsed.origin+'/functions/v1/gn-api';
  async function request(route,command){
    let response;try{response=await fetchImpl(endpoint+route,{method:command?'POST':'GET',headers:{apikey:publishable,Authorization:'Bearer '+accessToken,...(command?{'Content-Type':'application/json'}:{})},...(command?{body:JSON.stringify(command)}:{}),signal:AbortSignal.timeout(30000)});}catch{throw error('NETWORK_RESULT_UNCERTAIN');}
    let body;try{body=await response.json();}catch{throw error('INVALID_API_RESPONSE');}
    if(!response.ok)throw Object.assign(error(typeof body?.error?.code==='string'?body.error.code:typeof body?.code==='string'?body.code:'API_REJECTED'),{status:response.status});
    return body;
  }
  return {bootstrap:()=>request('/bootstrap'),execute:command=>request('/command',command)};
}

export async function runImport({selection,bootstrap,today,vault,client,journalPath,resume=false}){
  const checked=validateSelection(selection,{today});
  const sources=await verifySelectedSources(selection,vault);
  const verifyReceipt=(receipt,command)=>{if(receipt?.operationId!==command.operationId||!Number.isSafeInteger(receipt.revision)||receipt.revision<=command.baseRevision||!Array.isArray(receipt.entities))throw error('INVALID_RECEIPT');};
  if(resume){
    const journal=await readJson(requirePrivate(journalPath));
    if(journal.selectionHash!==checked.selectionHash||journal.commandHash!==sha(canonical(journal.command))||!journal.command)throw error('JOURNAL_MISMATCH');
    validateCommand(journal.command);
    if(journal.command.scope!=='pessoal'||journal.command.finance.length||journal.command.operationId!=='import-'+checked.selectionHash.slice(0,48)+'-r'+journal.command.baseRevision||journal.command.changes.some(c=>c.op!=='put'||c.expectedVersion!==null||!checked.entities.some(r=>key(r)===key(c)&&canonical(r.data)===canonical(c.data))))throw error('JOURNAL_MISMATCH');
    // Same command, including its original CAS revision, reaches the receipt check first.
    const receipt=await client.execute(journal.command);
    verifyReceipt(receipt,journal.command);
    await writePrivate(journalPath,{...journal,status:'imported',receipt:{operationId:receipt.operationId,revision:receipt.revision,replayed:!!receipt.replayed}});
    return {status:'imported',replayed:!!receipt.replayed,revision:receipt.revision,sources:sources.checked};
  }
  const current=bootstrap||await client.bootstrap(),plan=planImport(selection,current,{today});
  if(!plan.command)return client?{...plan.summary,status:plan.status,sources:sources.checked}:{...plan,sources};
  if(!client)return {...plan,sources};
  if(!journalPath)throw error('PRIVATE_JOURNAL_REQUIRED');
  const journal={...plan,commandHash:sha(canonical(plan.command)),sources,status:'prepared_not_imported'};
  await writePrivate(journalPath,journal,{exclusive:true});
  const receipt=await client.execute(plan.command);
  verifyReceipt(receipt,plan.command);
  await writePrivate(journalPath,{...journal,status:'imported',receipt:{operationId:receipt.operationId,revision:receipt.revision,replayed:!!receipt.replayed}});
  return {...plan.summary,status:'imported',replayed:!!receipt.replayed,revision:receipt.revision,sources:sources.checked};
}

async function cli(){
  const args=process.argv.slice(2),flags=new Map();
  for(let i=0;i<args.length;i++){const name=args[i];if(!name.startsWith('--'))throw error('INVALID_ARGUMENT');flags.set(name,['--apply','--resume'].includes(name)?true:args[++i]);}
  if(!flags.get('--selection'))throw error('SELECTION_REQUIRED');
  const selection=await readJson(flags.get('--selection'));
  const today=flags.get('--today')||new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const apply=flags.has('--apply')||flags.has('--resume');
  if(apply){
    const client=apiClient({url:process.env.GN_IMPORT_SUPABASE_URL,publishable:process.env.GN_IMPORT_PUBLISHABLE_KEY,accessToken:process.env.GN_IMPORT_ACCESS_TOKEN});
    const result=await runImport({selection,today,vault:flags.get('--vault'),client,journalPath:flags.get('--journal'),resume:flags.has('--resume')});
    console.log(JSON.stringify(result));return;
  }
  const bootstrap=flags.has('--bootstrap')?await readJson(flags.get('--bootstrap')):emptyBootstrap();
  const result=await runImport({selection,bootstrap,today,vault:flags.get('--vault')});
  if(flags.has('--out'))await writePrivate(flags.get('--out'),result);
  console.log(JSON.stringify({status:result.status,summary:result.summary,sources:result.sources,selectionHash:result.selectionHash}));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))cli().catch(e=>{console.error(JSON.stringify({error:e.code||'IMPORT_FAILED',...(e.conflictCount?{conflicts:e.conflictCount}:{})}));process.exitCode=1;});
