import {readFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {restore,verifyBackup,writePrivate,schemaDiagnosticsSql,schemaObjectDiagnosticsSql} from './recovery.mjs';

/** Local-only, in-memory PostgreSQL rehearsal. No remote connection string is accepted. */
async function localDatabase(){
 const {PGlite}=await import(new URL('../../../private/backend-test-deps/node_modules/@electric-sql/pglite/dist/index.js',import.meta.url));
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,service_role;grant execute on function auth.uid() to authenticated,service_role;alter default privileges in schema public grant execute on functions to service_role;`);
  const migrationDirectory=new URL('../migrations/',import.meta.url),files=(await readdir(migrationDirectory)).filter(name=>/^\d+_.+\.sql$/.test(name)&&name!=='20261124184342_scheduler_extensions.sql').sort();
  for(const file of files)await db.exec(await readFile(new URL(file,migrationDirectory),'utf8'));
  return {db,files};
 }catch(error){await db.close();throw error;}
}
export async function localSchemaDiagnostics(){const {db,files}=await localDatabase();try{return {...(await db.query(schemaDiagnosticsSql())).rows[0].diagnostics,migrations:files};}finally{await db.close();}}
export async function localSchemaObjects(){const {db}=await localDatabase();try{return (await db.query(schemaObjectDiagnosticsSql())).rows[0].diagnostics;}finally{await db.close();}}
export async function rehearse(backup){
 const payload=verifyBackup(backup),{db,files}=await localDatabase();
 try{
  // Auth fixture contains only the stable UUID; no password, email or token is restored.
  await db.query('insert into auth.users(id) values($1)',[payload.ownerId]);
  await db.query('insert into public.gn_allowed_owner(user_id,active) values($1,false)',[payload.ownerId]);
  const result=await restore(db.query.bind(db),backup);
  return {...result,mode:'local-in-memory',migrations:files,checks:['schema','hashes','counts','links','financial-legs','ai-budget-retained','rls-deny','owner-inactive','automation-paused']};
 }finally{await db.close();}
}
async function cli(){
 const args=process.argv.slice(2),flags=new Map();for(let i=0;i<args.length;i+=2)flags.set(args[i],args[i+1]);
 if(flags.get('--schema-out')){const report=await localSchemaDiagnostics();await writePrivate(flags.get('--schema-out'),report);console.log(JSON.stringify(report));return;}
 if(!flags.get('--input')||!flags.get('--out'))throw Object.assign(Error('INPUT_OUTPUT_REQUIRED'),{code:'INPUT_OUTPUT_REQUIRED'});
 const report=await rehearse(JSON.parse(await readFile(flags.get('--input'),'utf8')));await writePrivate(flags.get('--out'),report);
 console.log(JSON.stringify({restored:report.restored,mode:report.mode,tables:Object.keys(report.tables).length,sha256:report.sha256}));
}
if(typeof process!=='undefined'&&process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))cli().catch(error=>{console.error(JSON.stringify({error:error.code||'REHEARSAL_FAILED'}));process.exitCode=1;});
