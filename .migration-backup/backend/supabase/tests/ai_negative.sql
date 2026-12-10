-- Administrator-only check. No owner, secret, provider call or durable change is created.
begin;
do $$
declare p record; denied boolean; result jsonb;
begin
 for p in select c.oid,c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='gn_private' and c.relkind='r' and c.relname like 'ai_%' loop
  if not p.relrowsecurity or has_table_privilege('anon',p.oid,'SELECT') or has_table_privilege('authenticated',p.oid,'SELECT') or has_table_privilege('authenticated',p.oid,'INSERT,UPDATE,DELETE') then raise exception 'FAIL_AI_TABLE_ACL: %',p.relname;end if;
 end loop;
 for p in select f.oid,f.proname from pg_proc f join pg_namespace n on n.oid=f.pronamespace where n.nspname='public' and f.proname like 'gn_ai_%' loop
  if has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or not has_function_privilege('service_role',p.oid,'EXECUTE') then raise exception 'FAIL_AI_RPC_ACL: %',p.proname;end if;
 end loop;
 if has_function_privilege('service_role','gn_private.configure_ai(jsonb,boolean)','EXECUTE') or has_function_privilege('service_role','gn_private.configure_ai_scheduler(text)','EXECUTE') or has_function_privilege('service_role','gn_private.set_ai_scheduler_enabled(boolean)','EXECUTE') then raise exception 'FAIL_AI_ADMIN_EXPOSED';end if;
 execute 'set local role anon';denied:=false;
 begin perform public.gn_ai_tick();exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL_AI_ANON_EXECUTE';end if;execute 'reset role';
 execute 'set local role authenticated';denied:=false;
 begin perform 1 from gn_private.ai_jobs;exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL_AI_AUTHENTICATED_READ';end if;execute 'reset role';
 update gn_private.ai_config set enabled=false;
 execute 'set local role service_role';result:=public.gn_ai_tick();
 if result->>'status'<>'disabled' or (result->>'created')::int<>0 then raise exception 'FAIL_AI_DISABLED';end if;
 denied:=false;begin perform gn_private.configure_ai('{}',true);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL_AI_SERVICE_CONFIG';end if;execute 'reset role';
 -- Temporarily revoke any existing owner; ROLLBACK restores the exact previous state.
 update public.gn_allowed_owner set active=false;
 update gn_private.ai_config set enabled=true,settings=jsonb_build_object('pricingExpiresAt',now()+interval '1 day');
 execute 'set local role service_role';result:=public.gn_ai_tick();
 if result->>'status'<>'no_owner' or (result->>'created')::int<>0 then raise exception 'FAIL_AI_OWNERLESS';end if;execute 'reset role';
end $$;
rollback;
