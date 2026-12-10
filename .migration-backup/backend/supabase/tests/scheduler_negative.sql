-- Execute as administrator. Synthetic fixtures and all changes roll back.
begin;
do $$
declare denied boolean; result jsonb; run uuid:='33333333-3333-4333-8333-333333333333';
begin
 if has_table_privilege('anon','gn_private.study_scheduler','SELECT') or has_table_privilege('authenticated','gn_private.study_scheduler','SELECT') then raise exception 'FAIL_SCHEDULER_TABLE_PUBLIC';end if;
 if has_function_privilege('anon','public.gn_scheduler_auth(text)','EXECUTE') or has_function_privilege('authenticated','public.gn_scheduler_claim(uuid)','EXECUTE') or has_function_privilege('authenticated','public.gn_scheduler_refresh(uuid)','EXECUTE') or has_function_privilege('authenticated','public.gn_scheduler_commit(uuid,text,text,bigint,jsonb,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.gn_scheduler_status()','EXECUTE') then raise exception 'FAIL_SCHEDULER_RPC_PUBLIC';end if;
 if has_function_privilege('service_role','gn_private.configure_study_scheduler(text)','EXECUTE') or has_function_privilege('service_role','gn_private.set_study_scheduler_enabled(boolean)','EXECUTE') then raise exception 'FAIL_SCHEDULER_ADMIN_EXPOSED';end if;
 execute 'set local role authenticated';denied:=false;
 begin perform public.gn_scheduler_claim(run);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL_AUTHENTICATED_CLAIM';end if;execute 'reset role';
 update gn_private.study_scheduler set enabled=false,token_hash=sha256(convert_to(repeat('a',64),'UTF8')),run_id=null,lease_until=null,last_started_at=null where singleton;
 execute 'set local role service_role';
 if public.gn_scheduler_auth(repeat('b',64)) or not public.gn_scheduler_auth(repeat('a',64)) then raise exception 'FAIL_TOKEN_COMPARISON';end if;
 result:=public.gn_scheduler_claim(run);if result->>'status'<>'paused' then raise exception 'FAIL_PAUSED_CLAIM';end if;
 denied:=false;begin perform public.gn_scheduler_refresh(run);exception when others then denied:=sqlerrm='LEASE_EXPIRED';end;
 if not denied then raise exception 'FAIL_UNCLAIMED_READ';end if;execute 'reset role';
 -- Do not create or replace an owner. Revocation tests are isolated by this transaction.
 update public.gn_allowed_owner set active=false;
 update gn_private.study_scheduler set enabled=true,last_started_at=null where singleton;
 execute 'set local role service_role';result:=public.gn_scheduler_claim(run);if result->>'status'<>'no_owner' or result ? 'snapshot' then raise exception 'FAIL_OWNERLESS_NOOP';end if;execute 'reset role';
end $$;
rollback;
