-- Replay of an already-claimed assistance request is pending, never a new dispatch.
-- Preserve request aliases, leases, costs, existing grants and all other behavior.

create or replace function public.gn_ai_assist_begin(p_owner_id uuid,p_request_id uuid,p_request_hash text,p_run_id uuid,p_purpose text,p_scope text,p_source_refs jsonb,p_metadata jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;r gn_private.ai_reservations%rowtype;a jsonb;v jsonb;hash text;cfg gn_private.ai_config%rowtype;ref jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 if p_request_id is null or p_run_id is null or p_scope is null or p_scope not in('pessoal','profissional') or p_purpose is null or p_purpose not in('form_assist','guided_plan') or p_request_hash is null or p_request_hash !~ '^[0-9a-f]{64}$'
 or jsonb_typeof(p_source_refs) is distinct from 'array' or jsonb_array_length(p_source_refs)>24 or jsonb_typeof(p_metadata) is distinct from 'object' or length(p_metadata::text)>2000
 or exists(select 1 from jsonb_object_keys(p_metadata)k where k not in('formInstanceId','formKind','trigger','committedOperationId','baseRevision','entityId','entityVersion')) then raise exception 'INVALID_REQUEST';end if;
 if coalesce(p_metadata->>'baseRevision','')!~ '^\d+$' then raise exception 'INVALID_REQUEST';end if;
 insert into public.gn_workspace(owner_id) values(p_owner_id) on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner_id for update;
 select * into j from gn_private.ai_jobs where owner_id=p_owner_id and (manual_request_id=p_request_id or assistance_request_ids ? p_request_id::text) for update;
 if found then
  if j.assistance_hash is distinct from p_request_hash or j.scope<>p_scope or j.purpose<>p_purpose then raise exception 'IDEMPOTENCY_CONFLICT';end if;
 else
  select * into j from gn_private.ai_jobs where owner_id=p_owner_id and scope=p_scope and purpose=p_purpose and assistance_hash=p_request_hash and assistance_expires_at>now() and gn_private.assistance_config_matches(id) order by created_at desc limit 1 for update;
 end if;
 if j.id is not null then
  if not(j.assistance_request_ids ? p_request_id::text) then
   if jsonb_array_length(j.assistance_request_ids)>=100 then return jsonb_build_object('status','rate_limited','requestHash',p_request_hash);end if;
   update gn_private.ai_jobs set assistance_request_ids=assistance_request_ids||jsonb_build_array(p_request_id::text) where id=j.id;
  end if;
  if j.status in('claimed','processing','validating') and j.lease_until<=now() then
   for r in select * from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight') loop perform public.gn_ai_settle(r.id,case when r.state='reserved' then 'not_sent' else 'uncertain' end);end loop;
   update gn_private.ai_jobs set status=case when exists(select 1 from gn_private.ai_reservations where job_id=j.id and state='uncertain') then 'uncertain' else 'failed' end,run_id=null,lease_until=null where id=j.id;
  end if;
  v:=public.gn_ai_assist_detail(p_owner_id,j.id);return jsonb_build_object('status',case when v->>'status'='claimed' then 'pending' else v->>'status' end,'requestHash',p_request_hash,'job',jsonb_build_object('id',j.id,'ownerId',p_owner_id,'purpose',p_purpose,'scope',p_scope),'context',v->'context','proposal',v->'proposal','replayed',true);
 end if;
 a:=gn_private.automation_state(p_owner_id);
 if gn_private.ai_policy(p_owner_id,p_scope)->>'enabled' is distinct from 'true' or (p_purpose='form_assist' and a#>>array['scopes',p_scope,'available'] is distinct from 'true') or (p_purpose='guided_plan' and a->>'manualEvaluationAllowed' is distinct from 'true') then return jsonb_build_object('status',case when a->>'reason'='budget_exhausted' then 'budget_blocked' else 'disabled' end,'requestHash',p_request_hash);end if;
 if exists(select 1 from gn_private.ai_jobs where owner_id=p_owner_id and scope=p_scope and purpose=p_purpose and (created_at>clock_timestamp()-interval '10 seconds' or status in('claimed','processing','validating') and lease_until>now())) then return jsonb_build_object('status','rate_limited','requestHash',p_request_hash);end if;
 if (select count(*) from gn_private.ai_jobs where owner_id=p_owner_id and purpose<>'background' and created_at>=(gn_private.ai_local_day(p_owner_id)::timestamp at time zone coalesce((select data->>'timezone' from public.gn_entities where owner_id=p_owner_id and kind='runtime_preferences' and not deleted),'UTC')))>=20 or (p_purpose='form_assist' and (select count(*) from gn_private.ai_jobs where owner_id=p_owner_id and purpose='form_assist' and assistance_metadata->>'formInstanceId'=p_metadata->>'formInstanceId')>=3) then return jsonb_build_object('status','rate_limited','requestHash',p_request_hash);end if;
 if (p_metadata->>'baseRevision')::bigint<>(select revision from public.gn_workspace where owner_id=p_owner_id) then raise exception 'STALE_CONTEXT';end if;
 if p_metadata->>'trigger'='saved' and not exists(select 1 from public.gn_operations o cross join lateral jsonb_array_elements(o.result->'entities')e where o.owner_id=p_owner_id and o.operation_id=p_metadata->>'committedOperationId' and e->>'kind'=case when p_metadata->>'formKind'='health_task' then 'task' else p_metadata->>'formKind' end and e->>'id'=p_metadata->>'entityId' and e->>'version'=p_metadata->>'entityVersion' and (o.result->>'revision')::bigint<=(p_metadata->>'baseRevision')::bigint) then raise exception 'STALE_CONTEXT';end if;
 for ref in select value from jsonb_array_elements(p_source_refs) loop
  if jsonb_typeof(ref) is distinct from 'object' or exists(select 1 from jsonb_object_keys(ref)k where k not in('kind','id','version')) or coalesce(ref->>'version','')!~ '^\d+$' or not exists(select 1 from public.gn_entities e where e.owner_id=p_owner_id and e.scope=p_scope and not e.deleted and e.kind=ref->>'kind' and e.id=ref->>'id' and e.version=(ref->>'version')::bigint and gn_private.ai_allowed(e.kind,e.id,gn_private.ai_policy(p_owner_id,p_scope))) then raise exception 'STALE_REFERENCE';end if;
 end loop;
 hash:=gn_private.ai_context_hash(p_owner_id,p_scope);select * into cfg from gn_private.ai_config where singleton;
 insert into gn_private.ai_jobs(owner_id,scope,context_hash,trigger_type,source_refs,status,run_id,lease_until,attempts,manual_request_id,manual_requested_at,purpose,assistance_hash,assistance_metadata,assistance_expires_at,assistance_config_revision,assistance_request_ids)
 values(p_owner_id,p_scope,hash,'event',p_source_refs,'claimed',p_run_id,clock_timestamp()+interval '150 seconds',1,p_request_id,clock_timestamp(),p_purpose,p_request_hash,p_metadata,clock_timestamp()+interval '5 minutes',cfg.revision,jsonb_build_array(p_request_id::text)) returning * into j;
 return jsonb_build_object('status','claimed','requestHash',p_request_hash,'job',jsonb_build_object('id',j.id,'ownerId',p_owner_id,'purpose',p_purpose,'scope',p_scope),'config',cfg.settings);
end $$;
