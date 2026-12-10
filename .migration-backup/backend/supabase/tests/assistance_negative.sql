-- Metadata and negative access checks only. No personal rows, secret or model call.
-- READ ONLY also prevents an unexpected missing guard from making any change.
begin read only;
do $$
declare item record;statement text;role_name text;denied boolean;visible_count bigint;
 calls text[]:=array[
  'select public.gn_ai_assist_begin(''00000000-0000-4000-8000-000000000001'',''00000000-0000-4000-8000-000000000002'',repeat(''a'',64),''00000000-0000-4000-8000-000000000003'',''guided_plan'',''pessoal'',''[]'',''{}'')',
  'select public.gn_ai_assist_finish(''00000000-0000-4000-8000-000000000001'',''00000000-0000-4000-8000-000000000002'',''00000000-0000-4000-8000-000000000003'',''failed'',null,null,'''')',
  'select public.gn_ai_assist_detail(''00000000-0000-4000-8000-000000000001'',''00000000-0000-4000-8000-000000000002'')',
  'select public.gn_ai_assist_apply(''00000000-0000-4000-8000-000000000001'',''00000000-0000-4000-8000-000000000002'',''synthetic'',repeat(''a'',64),0,''[]'',''[]'',''[]'',''[]'',1)',
  'select public.gn_ai_assist_dismiss(''00000000-0000-4000-8000-000000000001'',''00000000-0000-4000-8000-000000000002'')',
  'select public.gn_ai_assist_undo(''00000000-0000-4000-8000-000000000001'',''00000000-0000-4000-8000-000000000002'',''synthetic'',repeat(''a'',64),0,''[]'',''[]'')',
  'select public.gn_ai_assist_history(''00000000-0000-4000-8000-000000000001'')'
 ];
begin
 if exists(select 1 from public.gn_allowed_owner where user_id='00000000-0000-4000-8000-000000000001') then raise exception 'SYNTHETIC_ID_COLLISION';end if;
 select count(*) into visible_count from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in('gn_ai_assist_begin','gn_ai_assist_finish','gn_ai_assist_detail','gn_ai_assist_apply','gn_ai_assist_dismiss','gn_ai_assist_undo','gn_ai_assist_history');
 if visible_count<>7 then raise exception 'MISSING_ASSISTANCE_RPC';end if;
 for item in select p.oid,p.proname,p.prosecdef,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in('gn_ai_assist_begin','gn_ai_assist_finish','gn_ai_assist_detail','gn_ai_assist_apply','gn_ai_assist_dismiss','gn_ai_assist_undo','gn_ai_assist_history') loop
  if item.prosecdef or has_function_privilege('anon',item.oid,'EXECUTE') or has_function_privilege('authenticated',item.oid,'EXECUTE') or not has_function_privilege('service_role',item.oid,'EXECUTE') or not('search_path=""'=any(item.proconfig)) then raise exception 'ASSISTANCE_RPC_ACL';end if;
 end loop;
 foreach role_name in array array['anon','authenticated','service_role'] loop
  execute 'set local role '||quote_ident(role_name);
  foreach statement in array calls loop
   denied:=false;begin execute statement;exception when insufficient_privilege then denied:=true;end;
   if not denied then raise exception 'ASSISTANCE_ACCESS_NOT_DENIED';end if;
  end loop;
  execute 'reset role';
 end loop;
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 execute 'set local role authenticated';
 select count(*) into visible_count from public.gn_entities;if visible_count<>0 then raise exception 'OTHER_OWNER_ROWS_VISIBLE';end if;
 denied:=false;begin perform public.gn_bootstrap();exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'OTHER_OWNER_BOOTSTRAP_ALLOWED';end if;
 denied:=false;begin perform 1 from gn_private.ai_jobs;exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'PRIVATE_AI_ROWS_VISIBLE';end if;
 execute 'reset role';
end $$;
rollback;
select jsonb_build_object('assistanceRpcs',7,'rolesChecked',3,'negativeRpcCalls',21,'otherOwnerRowsVisible',0,'bootstrapDenied',true,'privateAiDenied',true,'readOnlyRollback',true) as verification;
