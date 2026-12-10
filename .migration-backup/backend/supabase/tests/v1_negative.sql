-- Run as an administrator after migration + owner allowlist setup.
-- Transactional synthetic fixture only: ROLLBACK leaves no test data behind.
begin;
do $$
declare owner uuid; observed bigint; denied boolean;
begin
  select user_id into owner from public.gn_allowed_owner where active;
  if owner is null then
    owner:='11111111-1111-4111-8111-111111111111';
    insert into auth.users(id) values(owner) on conflict(id) do nothing;
    insert into public.gn_allowed_owner(user_id) values(owner);
  end if;
  if has_table_privilege('anon','public.gn_entities','SELECT') then raise exception 'FAIL_ANON_SELECT_GRANT';end if;
  if has_table_privilege('authenticated','public.gn_entities','INSERT') or has_table_privilege('authenticated','public.gn_entities','UPDATE') or has_table_privilege('authenticated','public.gn_entities','DELETE') or has_table_privilege('authenticated','public.gn_entities','TRUNCATE') then raise exception 'FAIL_DIRECT_WRITE_GRANT';end if;
  if has_function_privilege('authenticated','public.gn_commit(uuid,text,text,bigint,text,jsonb,jsonb,jsonb,text)','EXECUTE') or has_function_privilege('anon','public.gn_commit(uuid,text,text,bigint,text,jsonb,jsonb,jsonb,text)','EXECUTE') then raise exception 'FAIL_COMMIT_PUBLIC';end if;
  insert into public.gn_entities(owner_id,kind,id,scope,area,version,data) values(owner,'project','negative-test-project','pessoal','pessoal',1,'{"id":"negative-test-project","area":"pessoal","name":"Synthetic authorization test","goal":"No real data","lifecycle":"planejado"}');
  perform set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
  execute 'set local role authenticated';
  select count(*) into observed from public.gn_entities;
  if observed<>0 then raise exception 'FAIL_OTHER_USER_READ';end if;
  denied:=false;
  begin perform public.gn_bootstrap();exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL_OTHER_USER_BOOTSTRAP';end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',owner::text,true);
  execute 'set local role authenticated';
  select count(*) into observed from public.gn_entities where id='negative-test-project';
  if observed<>1 then raise exception 'FAIL_OWNER_READ';end if;
  execute 'reset role';
  update public.gn_allowed_owner set active=false where user_id=owner;
  execute 'set local role authenticated';
  select count(*) into observed from public.gn_entities;
  if observed<>0 then raise exception 'FAIL_REVOKED_OWNER_READ';end if;
  execute 'reset role';
end $$;
select 'PASS: anonymous/other owner/revocation/direct writes/RPC grants; synthetic fixture rolled back' as result;
rollback;
