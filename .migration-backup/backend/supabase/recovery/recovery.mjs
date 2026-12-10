import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareCommand} from '../functions/_shared/validation.mjs';

export const TABLES=[
 ['public.gn_workspace',['revision']],['public.gn_entities',['version']],['public.gn_links',[]],['public.gn_operations',['base_revision']],['public.gn_financial_entries',['signed_cents']],
 ['gn_private.ai_buckets',[]],['gn_private.ai_jobs',['assistance_config_revision']],['gn_private.ai_daily',[]],['gn_private.ai_months',['spent_microusd','held_microusd','uncertain_microusd']],['gn_private.ai_reservations',['max_cost_microusd','actual_cost_microusd','config_revision']],['gn_private.ai_batches',['applied_revision']]
];
const uuid=x=>typeof x==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(x);
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const fail=code=>{throw Object.assign(Error(code),{code});};
const canonical=value=>JSON.stringify(value,(_,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const hash=value=>createHash('sha256').update(canonical(value)).digest('hex');
const names=TABLES.map(([table])=>table),quotedNames=names.map(n=>"'"+n+"'").join(',');
const timestamps={
 'public.gn_workspace':['updated_at'],'public.gn_entities':['updated_at'],'public.gn_operations':['created_at'],'public.gn_financial_entries':['reversed_at'],
 'gn_private.ai_buckets':['first_seen','available_at'],'gn_private.ai_jobs':['available_at','lease_until','created_at','updated_at','manual_requested_at','assistance_expires_at'],
 'gn_private.ai_reservations':['dispatched_at','created_at','settled_at','inference_observed_at'],'gn_private.ai_batches':['created_at']
};
const utc=value=>`to_char(${value} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
// Hash definitions, not OIDs, data, owner names, tokens or infrastructure configuration.
const schemaDefinition=`jsonb_build_object(
 'columns',(select jsonb_agg(jsonb_build_array(table_schema,table_name,column_name,data_type,is_nullable,column_default) order by table_schema,table_name,ordinal_position) from information_schema.columns where table_schema||'.'||table_name in (${quotedNames})),
 'constraints',(select jsonb_agg(jsonb_build_array(n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid)) order by n.nspname,c.relname,k.conname) from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where k.contype<>'n' and n.nspname||'.'||c.relname in (${quotedNames})),
 'indexes',(select jsonb_agg(jsonb_build_array(schemaname,tablename,indexname,indexdef) order by schemaname,tablename,indexname) from pg_indexes where schemaname||'.'||tablename in (${quotedNames})),
 'tableAccess',(select jsonb_agg(jsonb_build_array(table_schema,table_name,grantee,privilege_type,is_grantable) order by table_schema,table_name,grantee,privilege_type) from information_schema.role_table_grants where table_schema||'.'||table_name in (${quotedNames}) and grantee in ('anon','authenticated','service_role','PUBLIC')),
 'columnAccess',(select jsonb_agg(jsonb_build_array(table_schema,table_name,column_name,grantee,privilege_type,is_grantable) order by table_schema,table_name,column_name,grantee,privilege_type) from information_schema.column_privileges where table_schema||'.'||table_name in (${quotedNames}) and grantee in ('anon','authenticated','service_role','PUBLIC')),
 'policies',(select jsonb_agg(jsonb_build_array(schemaname,tablename,policyname,roles,cmd,qual,with_check) order by schemaname,tablename,policyname) from pg_policies where schemaname||'.'||tablename in (${quotedNames})),
 'rls',(select jsonb_agg(jsonb_build_array(n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity) order by n.nspname,c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname||'.'||c.relname in (${quotedNames})),
 'functions',(select jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),replace(p.prosrc,E'\\r\\n',E'\\n'),p.prosecdef,p.proconfig) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='gn_private' or n.nspname='public' and p.proname like 'gn_%'),
 'functionAccess',(select jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),r.name,has_function_privilege(r.name,p.oid,'EXECUTE')) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),r.name) from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join (values ('anon'),('authenticated'),('service_role')) r(name) where n.nspname='gn_private' or n.nspname='public' and p.proname like 'gn_%'),
 'triggers',(select jsonb_agg(jsonb_build_array(pg_get_triggerdef(t.oid),t.tgenabled) order by t.tgname) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname||'.'||c.relname in (${quotedNames}))
 )`;
const schemaExpression=`(select encode(sha256(convert_to((${schemaDefinition})::text,'UTF8')),'hex'))`;
/** Metadata only: identifies a mismatch category without returning definitions or application rows. */
export function schemaDiagnosticsSql(){return `select jsonb_build_object('schemaHash',${schemaExpression},'parts',(select jsonb_object_agg(key,encode(sha256(convert_to(value::text,'UTF8')),'hex')) from jsonb_each(${schemaDefinition})),'serverVersion',current_setting('server_version'),'encoding',current_setting('server_encoding'),'searchPath',current_setting('search_path'),'timezone',current_setting('TimeZone')) as diagnostics;`;}
export function schemaObjectDiagnosticsSql(){return `select jsonb_build_object(
 'constraints',(select jsonb_agg(jsonb_build_object('table',n.nspname||'.'||c.relname,'name',k.conname,'definition',pg_get_constraintdef(k.oid)) order by n.nspname,c.relname,k.conname) from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname||'.'||c.relname in (${quotedNames})),
 'functions',(select jsonb_agg(jsonb_build_object('name',n.nspname||'.'||p.proname,'args',pg_get_function_identity_arguments(p.oid),'bodyHash',encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'),'lfHash',encode(sha256(convert_to(replace(p.prosrc,E'\\r\\n',E'\\n'),'UTF8')),'hex'),'securityDefiner',p.prosecdef,'config',p.proconfig,'anon',has_function_privilege('anon',p.oid,'EXECUTE'),'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),'service',has_function_privilege('service_role',p.oid,'EXECUTE')) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='gn_private' or n.nspname='public' and p.proname like 'gn_%')
 ) as diagnostics;`;}
function rowsExpression(table,integers,owner){const fields=[...integers.map(k=>"'"+k+"',t."+k+'::text'),...(timestamps[table]||[]).map(k=>"'"+k+"',"+utc('t.'+k))],patches=fields.length?'||jsonb_build_object('+fields.join(',')+')':'';return `(select coalesce(jsonb_agg(row_data order by row_data::text),'[]'::jsonb) from (select to_jsonb(t)${patches} row_data from ${table} t where t.owner_id='${owner}'::uuid) rows)`;}
/** One SQL statement gives all tables the same MVCC snapshot. It never selects secrets. */
export function exportSql(owner){
 if(!uuid(owner))fail('INVALID_OWNER');
 owner=owner.toLowerCase();
 return `select jsonb_build_object('format','gn-private-export','version',1,'ownerId','${owner}','capturedAt',${utc('statement_timestamp()')},'schemaHash',${schemaExpression},'tables',jsonb_build_object(${TABLES.map(([table,integers])=>"'"+table+"',"+rowsExpression(table,integers,owner)).join(',')})) as export;`;
}
function safeNumbers(value){if(typeof value==='number'&&(!Number.isFinite(value)||Number.isInteger(value)&&!Number.isSafeInteger(value)))fail('UNSAFE_NUMBER');if(value&&typeof value==='object')for(const v of Object.values(value))safeNumbers(v);}
function checkSnapshot(snapshot){
 if(!object(snapshot)||Object.keys(snapshot).some(k=>!['format','version','ownerId','capturedAt','schemaHash','tables'].includes(k))||snapshot.format!=='gn-private-export'||snapshot.version!==1||!uuid(snapshot.ownerId)||!Number.isFinite(Date.parse(snapshot.capturedAt))||!/^[a-f\d]{64}$/.test(snapshot.schemaHash)||!object(snapshot.tables)||Object.keys(snapshot.tables).sort().join('|')!==[...names].sort().join('|'))fail('INVALID_EXPORT');
 safeNumbers(snapshot);
 for(const [name,integers] of TABLES){const rows=snapshot.tables[name];if(!Array.isArray(rows)||rows.length>250000)fail('INVALID_EXPORT_TABLE');for(const row of rows){if(!object(row)||row.owner_id!==snapshot.ownerId)fail('OWNER_MISMATCH');for(const key of integers)if(row[key]!==null&&(typeof row[key]!=='string'||! /^-?\d+$/.test(row[key])))fail('INVALID_BIGINT');}}
 if(Buffer.byteLength(JSON.stringify(snapshot),'utf8')>100*1024*1024)fail('EXPORT_TOO_LARGE');
}
function tableManifest(tables){return Object.fromEntries(names.map(name=>[name,{count:tables[name].length,sha256:hash([...tables[name]].sort((a,b)=>{const left=canonical(a),right=canonical(b);return left<right?-1:left>right?1:0;}))}]));}
export function sealExport(snapshot){checkSnapshot(snapshot);const payload=JSON.parse(JSON.stringify(snapshot)),manifest=tableManifest(payload.tables);return {format:'gn-private-backup',version:1,payload,manifest,sha256:hash({payload,manifest})};}
export function verifyBackup(backup){
 if(!object(backup)||Object.keys(backup).some(k=>!['format','version','payload','manifest','sha256'].includes(k))||backup.format!=='gn-private-backup'||backup.version!==1)fail('INVALID_BACKUP');checkSnapshot(backup.payload);
 if(canonical(tableManifest(backup.payload.tables))!==canonical(backup.manifest)||hash({payload:backup.payload,manifest:backup.manifest})!==backup.sha256)fail('BACKUP_HASH_MISMATCH');return backup.payload;
}
export async function capture(query,owner){return sealExport((await query(exportSql(owner))).rows[0].export);}
/** Parse only known result envelopes. Tool text is data; nothing is executed or printed. */
export function extractSqlExport(result){
 if(result?.isError)fail('SQL_EXPORT_FAILED');const candidates=[];
 function visit(value,depth=0){
  if(depth>8)fail('INVALID_EXPORT_RESULT');
  if(typeof value==='string'){
   try{const parsed=JSON.parse(value);visit(parsed,depth+1);return;}catch(error){if(error.code)throw error;}
   const wrapped=[...value.matchAll(/<(untrusted-data-[a-zA-Z0-9-]{1,100})>\s*([\[{][\s\S]*?)\s*<\/\1>/g)];
   for(const block of wrapped){let parsed;try{parsed=JSON.parse(block[2]);}catch{fail('INVALID_EXPORT_RESULT');}visit(parsed,depth+1);}return;
  }
  if(Array.isArray(value)){if(value.length!==1)fail('INVALID_EXPORT_RESULT');visit(value[0],depth+1);return;}
  if(!object(value))return;
  if(value.format==='gn-private-export'){checkSnapshot(value);candidates.push(value);return;}
  if(Object.hasOwn(value,'export')){visit(value.export,depth+1);return;}
  for(const key of ['rows','result','structuredContent'])if(Object.hasOwn(value,key))visit(value[key],depth+1);
  if(Array.isArray(value.content))for(const block of value.content)if(block?.type==='text'&&typeof block.text==='string')visit(block.text,depth+1);
 }
 visit(result);const unique=new Map(candidates.map(candidate=>[hash(candidate),candidate]));if(unique.size!==1)fail('INVALID_EXPORT_RESULT');return [...unique.values()][0];
}
export async function receiveSqlExport(result,{rawPath,backupPath}){
 const snapshot=extractSqlExport(result),backup=sealExport(snapshot);if(rawPath)await writePrivate(rawPath,snapshot);await writePrivate(backupPath,backup);return {saved:true,sha256:backup.sha256,tables:backup.manifest};
}
async function pausedAndEmpty(query,owner){
 const allowed=(await query('select user_id::text,active from public.gn_allowed_owner')).rows;
 if(allowed.length!==1||allowed[0].user_id!==owner||allowed[0].active!==false)fail('INACTIVE_OWNER_REQUIRED');
 for(const table of names)if((await query('select exists(select 1 from '+table+') occupied')).rows[0].occupied)fail('DESTINATION_NOT_EMPTY');
 const paused=(await query('select (select not enabled from gn_private.ai_config where singleton) ai,(select not enabled from gn_private.study_scheduler where singleton) deterministic,(select not enabled from gn_private.ai_scheduler where singleton) schedule')).rows[0];if(!paused.ai||!paused.deterministic||!paused.schedule)fail('AUTOMATION_MUST_BE_PAUSED');
 const cron=(await query("select to_regclass('cron.job')::text present")).rows[0].present;
 if(cron&&(await query("select exists(select 1 from cron.job where active and (jobname like 'gn-%' or command like '%/functions/v1/gn-%')) active")).rows[0].active)fail('CRON_MUST_BE_PAUSED');
}
/** Caller supplies a local/test administrator connection. No credentials or cloud URL are accepted. */
export async function restore(query,backup){
 const snapshot=verifyBackup(backup),owner=snapshot.ownerId;await query('begin isolation level serializable');
 try{
  await query('lock table public.gn_allowed_owner,'+names.join(',')+',gn_private.ai_config,gn_private.study_scheduler,gn_private.ai_scheduler in access exclusive mode');
  await pausedAndEmpty(query,owner);
  if((await query('select '+schemaExpression+' schema_hash')).rows[0].schema_hash!==snapshot.schemaHash)fail('SCHEMA_MISMATCH');
  await query("select set_config('gn.ai_suppress_events','on',true)");
  // Existing history can legitimately predate a later goal/rule edit. Restoring it is not a new action.
  // FKs, CHECKs and RLS remain enabled; this one application trigger is restored before validation.
  await query('alter table public.gn_entities disable trigger gn_context_entity_check');
  for(const table of names){
   const rows=snapshot.tables[table];if(!rows.length)continue;
   const columns=(await query('select attname from pg_attribute where attrelid=$1::regclass and attnum>0 and not attisdropped order by attnum',[table])).rows.map(row=>row.attname);
   if(rows.some(row=>Object.keys(row).sort().join('|')!==[...columns].sort().join('|')))fail('EXPORT_COLUMN_MISMATCH');
   const identifiers=columns.map(c=>'"'+c.replaceAll('"','""')+'"').join(',');
   await query('insert into '+table+'('+identifiers+') select '+identifiers+' from jsonb_populate_recordset(null::'+table+',$1::jsonb)',[JSON.stringify(rows)]);
  }
  await query('alter table public.gn_entities enable trigger gn_context_entity_check');
  await query('set constraints all immediate');
  const validationDay=(await query('select gn_private.ai_local_day($1)::text as local_date',[owner])).rows[0].local_date;
  await query('select gn_private.validate_projection($1,$2::date)',[owner,validationDay]);
  const restored=(await query(exportSql(owner))).rows[0].export;
  if(canonical(tableManifest(restored.tables))!==canonical(backup.manifest))fail('RESTORE_CONTENT_MISMATCH');
  if(restored.schemaHash!==snapshot.schemaHash)fail('RESTORE_SCHEMA_MISMATCH');
  const rows=restored.tables['public.gn_entities'].map(row=>({kind:row.kind,id:row.id,scope:row.scope,area:row.area,version:Number(row.version),data:row.data,deleted:row.deleted}));
  const id='recovery-check-'+crypto.randomUUID(),prepared=prepareCommand(rows,{operationId:id,baseRevision:0,scope:'pessoal',changes:[{op:'put',kind:'source',id,expectedVersion:null,data:{id,area:'pessoal',name:'Validação de restauração'}}],finance:[]},{today:validationDay});
  const actualLinks=restored.tables['public.gn_links'].map(row=>({fromKind:row.from_kind,fromId:row.from_id,toKind:row.to_kind,toId:row.to_id,type:row.relation,scope:row.scope}));
  if(canonical(prepared.links.map(canonical).sort())!==canonical(actualLinks.map(canonical).sort()))fail('LINKS_MISMATCH');
  await assertLedger(query,owner);
  await assertBudget(query,owner);
  await assertIsolation(query,owner);
  await query('commit');return {restored:true,ownerActive:false,automationEnabled:false,sha256:backup.sha256,tables:backup.manifest};
 }catch(error){await query('rollback');throw error;}
}
async function assertLedger(query,owner){
 // Check each expected leg, including reversals; aggregate equality alone could hide a missing transfer leg.
 const result=await query(`with expected as (
 select e.id transaction_id,'debit' leg,e.data->>'from' account_id,-(e.data->>'cents')::bigint signed_cents,e.data->>'currency' currency,(e.data->>'date')::date effective_date,coalesce((e.data->>'reversed')::boolean,false) reversed from public.gn_entities e where owner_id=$1 and kind='finance_transaction' and not deleted and coalesce(e.data->>'from','')<>''
 union all select e.id,'credit',e.data->>'to',(e.data->>'cents')::bigint,e.data->>'currency',(e.data->>'date')::date,coalesce((e.data->>'reversed')::boolean,false) from public.gn_entities e where owner_id=$1 and kind='finance_transaction' and not deleted and coalesce(e.data->>'to','')<>''
 ), actual as (select transaction_id,leg,account_id,signed_cents,currency,effective_date,reversed_at is not null reversed from public.gn_financial_entries where owner_id=$1)
 select exists((select * from expected except select * from actual) union all (select * from actual except select * from expected)) mismatch`,[owner]);
 if(result.rows[0].mismatch)fail('LEDGER_MISMATCH');
}
async function assertBudget(query,owner){
 const rows=await query(`select exists(select 1 from gn_private.ai_months m where owner_id=$1 and (held_microusd<>(select coalesce(sum(r.max_cost_microusd),0) from gn_private.ai_reservations r where r.owner_id=m.owner_id and r.month_utc=m.month_utc and r.state in('reserved','inflight','uncertain')) or uncertain_microusd<>(select coalesce(sum(r.max_cost_microusd),0) from gn_private.ai_reservations r where r.owner_id=m.owner_id and r.month_utc=m.month_utc and r.state='uncertain') or spent_microusd<(select coalesce(sum(r.actual_cost_microusd),0) from gn_private.ai_reservations r where r.owner_id=m.owner_id and r.month_utc=m.month_utc and r.state='settled'))) mismatch`,[owner]);
 if(rows.rows[0].mismatch)fail('BUDGET_MISMATCH');
}
async function assertIsolation(query,owner){
 for(const table of names){
  const rights=(await query("select has_any_column_privilege('anon',$1,'SELECT') anonymous_read,(has_table_privilege('authenticated',$1,'INSERT,UPDATE,DELETE') or has_any_column_privilege('authenticated',$1,'INSERT,UPDATE')) authenticated_write,has_any_column_privilege('authenticated',$1,'SELECT') authenticated_read",[table])).rows[0];
  if(rights.anonymous_read||rights.authenticated_write||table.startsWith('gn_private.')&&rights.authenticated_read)fail('RESTORE_ACCESS_UNSAFE');
 }
 for(const identity of [owner,owner==='00000000-0000-4000-8000-000000000001'?'00000000-0000-4000-8000-000000000002':'00000000-0000-4000-8000-000000000001','']){
  await query('set local role authenticated');await query("select set_config('request.jwt.claim.sub',$1,true)",[identity]);
  for(const table of names.filter(name=>name.startsWith('public.')))if((await query('select exists(select 1 from '+table+') visible')).rows[0].visible)fail('RESTORE_RLS_UNSAFE');
  await query('reset role');
 }
}
export async function writePrivate(file,value){
 const root=path.resolve(fileURLToPath(new URL('../../../private/',import.meta.url))),target=path.resolve(file);
 if(!target.startsWith(root+path.sep))fail('PRIVATE_OUTPUT_REQUIRED');await mkdir(path.dirname(target),{recursive:true});
 const actualRoot=await realpath(root),actualDir=await realpath(path.dirname(target));if(actualDir!==actualRoot&&!actualDir.startsWith(actualRoot+path.sep))fail('PRIVATE_OUTPUT_REQUIRED');
 await writeFile(target,typeof value==='string'?value:JSON.stringify(value,null,2)+'\n',{flag:'wx',encoding:'utf8',mode:0o600});
}
async function cli(){
 const [mode,...args]=process.argv.slice(2),flags=new Map();for(let i=0;i<args.length;i+=2)flags.set(args[i],args[i+1]);
 if(mode==='export-sql'){await writePrivate(flags.get('--out'),exportSql(flags.get('--owner')));console.log(JSON.stringify({prepared:true}));return;}
 if(mode==='schema-sql'){await writePrivate(flags.get('--out'),schemaDiagnosticsSql());console.log(JSON.stringify({prepared:true}));return;}
 const value=JSON.parse(await readFile(flags.get('--input'),'utf8'));
 if(mode==='receive'){console.log(JSON.stringify(await receiveSqlExport(value,{rawPath:flags.get('--raw-out'),backupPath:flags.get('--out')})));return;}
 if(mode==='seal'){await writePrivate(flags.get('--out'),sealExport(value));console.log(JSON.stringify({sealed:true}));return;}
 if(mode==='verify'){verifyBackup(value);console.log(JSON.stringify({valid:true,sha256:value.sha256,tables:value.manifest}));return;}
 fail('INVALID_MODE');
}
if(typeof process!=='undefined'&&process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))cli().catch(error=>{console.error(JSON.stringify({error:error.code||'RECOVERY_FAILED'}));process.exitCode=1;});
