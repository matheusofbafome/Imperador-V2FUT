-- Authorized monthly ceiling: USD 15; admission USD 13.50 plus USD 1.50 margin.
-- Preserve all recorded spending, holds, uncertain reservations and disabled/enabled states.
-- No token/model/price/per-request configuration, credentials or Cron changes.

create or replace function gn_private.configure_ai(p_settings jsonb,p_enabled boolean default false) returns jsonb language plpgsql security invoker set search_path='' as $$
declare price numeric;
begin
 if p_settings is null or jsonb_typeof(p_settings)<>'object' or p_enabled is null then raise exception 'INVALID_AI_CONFIG';end if;
 if exists(select 1 from unnest(array['model','pricingSource','pricingVerifiedAt','pricingExpiresAt']) k where jsonb_typeof(p_settings->k) is distinct from 'string') or jsonb_typeof(p_settings->'prices') is distinct from 'object' or exists(select 1 from unnest(array['maxInputTokens','maxOutputTokens','maxActionsPerRun','maxAttempts','maxRequestBytes','maxResponseBytes','timeoutMs']) k where jsonb_typeof(p_settings->k) is distinct from 'number' or p_settings->>k !~ '^\d+$') then raise exception 'INVALID_AI_CONFIG';end if;
 if jsonb_typeof(p_settings)<>'object' or exists(select 1 from jsonb_object_keys(p_settings) k where k not in('model','provider','prices','pricingSource','pricingVerifiedAt','pricingExpiresAt','maxInputTokens','maxOutputTokens','maxActionsPerRun','maxAttempts','maxRequestBytes','maxResponseBytes','timeoutMs','reasoningEffort')) or (p_settings ? 'provider' and p_settings->>'provider'<>'openai') then raise exception 'INVALID_AI_CONFIG_FIELD';end if;
 if jsonb_typeof(p_settings)<>'object' or length(coalesce(p_settings->>'model','')) not between 1 and 100 or p_settings->>'pricingSource' !~ '^https://' or (p_settings->>'pricingVerifiedAt')::timestamptz>now() or (p_settings->>'pricingExpiresAt')::timestamptz<=now() or (p_settings->>'pricingExpiresAt')::timestamptz>(p_settings->>'pricingVerifiedAt')::timestamptz+interval '32 days' then raise exception 'INVALID_AI_CONFIG';end if;
 if (p_settings->>'maxInputTokens')::int not between 1 and 200000 or (p_settings->>'maxOutputTokens')::int not between 1 and 32000 or (p_settings->>'maxActionsPerRun')::int not between 1 and 5 or (p_settings->>'maxAttempts')::int not between 1 and 3 or (p_settings->>'maxRequestBytes')::int not between 1000 and 2000000 or (p_settings->>'maxResponseBytes')::int not between 1000 and 262144 or (p_settings->>'timeoutMs')::int not between 1000 and 120000 then raise exception 'INVALID_AI_LIMIT';end if;
 if not(p_settings ?& array['model','prices','pricingSource','pricingVerifiedAt','pricingExpiresAt','maxInputTokens','maxOutputTokens','maxActionsPerRun','maxAttempts','maxRequestBytes','maxResponseBytes','timeoutMs']) or not(p_settings->'prices' ?& array['input','output','cachedInput']) then raise exception 'MISSING_AI_CONFIG';end if;
 if exists(select 1 from jsonb_each(p_settings->'prices') where key not in('input','output','cachedInput','cacheWrite30m','cacheWrite12h') or jsonb_typeof(value)<>'number') then raise exception 'INVALID_AI_PRICE';end if;
 for price in select value::text::numeric from jsonb_each(p_settings->'prices') loop if price<0 or price>1000000 then raise exception 'INVALID_AI_PRICE';end if;end loop;
 if (p_settings#>>'{prices,input}')::numeric<=0 or (p_settings#>>'{prices,output}')::numeric<=0 then raise exception 'INVALID_AI_PRICE';end if;
 update gn_private.ai_config set settings=p_settings,enabled=p_enabled,revision=revision+1,updated_at=now() where singleton;
 return jsonb_build_object('configured',true,'enabled',p_enabled,'admissionMicrousd',13500000,'monthlyCeilingMicrousd',15000000);
end $$;

create or replace function public.gn_ai_reserve(p_job_id uuid,p_run_id uuid,p_request_id uuid,p_input_tokens integer,p_max_cost_microusd bigint) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; c gn_private.ai_config%rowtype; r gn_private.ai_reservations%rowtype; b gn_private.ai_months%rowtype; month date:=date_trunc('month',now() at time zone 'UTC')::date; bound bigint; rate numeric;
begin
 j:=gn_private.ai_job_guard(p_job_id,p_run_id);select * into c from gn_private.ai_config where singleton;
 select * into r from gn_private.ai_reservations where id=p_request_id for update;
 if found then
  if r.job_id<>p_job_id or r.input_tokens<>p_input_tokens or r.max_cost_microusd<>p_max_cost_microusd then raise exception 'AI_IDEMPOTENCY_CONFLICT';end if;
  return jsonb_build_object('status',r.state,'reservationId',r.id,'maxCostMicrousd',r.max_cost_microusd,'model',r.pricing->>'model','config',r.pricing,'replayed',true);
 end if;
 if j.status<>'claimed' or exists(select 1 from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight','uncertain','settled')) then raise exception 'AI_REQUEST_ALREADY_RESERVED';end if;
 if p_request_id is null or p_input_tokens is null or p_input_tokens not between 1 and (c.settings->>'maxInputTokens')::int or p_max_cost_microusd is null or p_max_cost_microusd not between 1 and 13500000 then raise exception 'AI_INVALID_BOUND';end if;
 select max(value::text::numeric) into rate from jsonb_each(c.settings->'prices') where key in('input','cachedInput','cacheWrite30m','cacheWrite12h');
 -- USD/million * token count is numerically equal to microUSD for the call.
 bound:=ceil(rate*p_input_tokens+(c.settings#>>'{prices,output}')::numeric*(c.settings->>'maxOutputTokens')::int)::bigint;
 if p_max_cost_microusd<bound then raise exception 'AI_UNDERRESERVED';end if;
 insert into gn_private.ai_months(owner_id,month_utc) values(j.owner_id,month) on conflict do nothing;
 select * into b from gn_private.ai_months where owner_id=j.owner_id and month_utc=month for update;
 if b.spent_microusd+b.held_microusd+p_max_cost_microusd>13500000 then
  update gn_private.ai_jobs set status='budget_blocked',run_id=null,lease_until=null,attempts=greatest(0,attempts-1),available_at=(month+interval '1 month')::timestamp at time zone 'UTC',updated_at=now() where id=j.id;
  return jsonb_build_object('status','budget_blocked','remainingMicrousd',greatest(0,13500000-b.spent_microusd-b.held_microusd));
 end if;
 insert into gn_private.ai_reservations(id,job_id,owner_id,month_utc,state,max_cost_microusd,input_tokens,config_revision,pricing) values(p_request_id,j.id,j.owner_id,month,'reserved',p_max_cost_microusd,p_input_tokens,c.revision,c.settings);
 update gn_private.ai_months set held_microusd=held_microusd+p_max_cost_microusd where owner_id=j.owner_id and month_utc=month;
 return jsonb_build_object('status','reserved','reservationId',p_request_id,'maxCostMicrousd',p_max_cost_microusd,'model',c.settings->>'model','maxOutputTokens',c.settings->'maxOutputTokens','config',c.settings,'replayed',false);
end $$;

create or replace function public.gn_ai_settle(p_reservation_id uuid,p_outcome text,p_usage jsonb default null,p_actual_cost_microusd bigint default null,p_provider_response_id text default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r gn_private.ai_reservations%rowtype; j gn_private.ai_jobs%rowtype; signature text; lower_bound bigint; v numeric; was_uncertain boolean;
begin
 select * into r from gn_private.ai_reservations where id=p_reservation_id;if not found then raise exception 'AI_RESERVATION_MISSING';end if;
 select * into j from gn_private.ai_jobs where id=r.job_id for update;
 select * into r from gn_private.ai_reservations where id=p_reservation_id for update;
 if p_outcome is null or p_outcome not in('completed','failed','uncertain','not_sent') then raise exception 'AI_INVALID_OUTCOME';end if;
 signature:=encode(sha256(convert_to(jsonb_build_array(p_outcome,p_usage,p_actual_cost_microusd,p_provider_response_id)::text,'UTF8')),'hex');
 if r.state in('settled','released') then if r.settlement_hash is distinct from signature then raise exception 'AI_SETTLEMENT_CONFLICT';end if;return jsonb_build_object('status',r.state,'replayed',true,'actualCostMicrousd',r.actual_cost_microusd,'reviewRequired',r.review_required);end if;
 perform 1 from gn_private.ai_months where owner_id=r.owner_id and month_utc=r.month_utc for update;
 if p_outcome='uncertain' then
  if r.state not in('inflight','uncertain') then raise exception 'AI_NOT_DISPATCHED';end if;
  if r.state='inflight' then update gn_private.ai_months set uncertain_microusd=uncertain_microusd+r.max_cost_microusd where owner_id=r.owner_id and month_utc=r.month_utc;end if;
  update gn_private.ai_reservations set state='uncertain',outcome='uncertain' where id=r.id;
  update gn_private.ai_jobs set status='uncertain',run_id=null,lease_until=null,updated_at=now() where id=j.id;
  return jsonb_build_object('status','uncertain','heldMicrousd',r.max_cost_microusd);
 end if;
 if p_outcome='not_sent' then
  if r.state<>'reserved' or p_actual_cost_microusd is not null or p_usage is not null or p_provider_response_id is not null then raise exception 'AI_CANNOT_RELEASE_DISPATCHED';end if;
  update gn_private.ai_months set held_microusd=held_microusd-r.max_cost_microusd where owner_id=r.owner_id and month_utc=r.month_utc;
  update gn_private.ai_reservations set state='released',outcome=p_outcome,settlement_hash=signature,actual_cost_microusd=0,settled_at=now() where id=r.id;
  update gn_private.ai_jobs set status='failed',run_id=null,lease_until=null,updated_at=now() where id=j.id;
  return '{"status":"released","actualCostMicrousd":0,"replayed":false}'::jsonb;
 end if;
 if r.state not in('inflight','uncertain') or p_actual_cost_microusd is null or p_actual_cost_microusd<0 or p_actual_cost_microusd>1000000000 or jsonb_typeof(p_usage) is distinct from 'object' or length(p_usage::text)>1000 or not(p_usage ?& array['inputTokens','outputTokens','cachedInputTokens','cacheWriteTokens','cacheWrite30mTokens','cacheWrite12hTokens','totalTokens']) or coalesce(length(p_provider_response_id),0) not between 1 and 200 then raise exception 'AI_INVALID_USAGE';end if;
 if exists(select 1 from jsonb_each(p_usage) where key not in('inputTokens','outputTokens','cachedInputTokens','cacheWriteTokens','cacheWrite30mTokens','cacheWrite12hTokens','reasoningTokens','totalTokens') or (not(key='reasoningTokens' and value='null'::jsonb) and (jsonb_typeof(value)<>'number' or value::text !~ '^\d{1,8}$'))) then raise exception 'AI_INVALID_USAGE';end if;
 if (p_usage->>'cachedInputTokens')::bigint+(p_usage->>'cacheWriteTokens')::bigint>(p_usage->>'inputTokens')::bigint or (p_usage->>'cacheWrite30mTokens')::bigint+(p_usage->>'cacheWrite12hTokens')::bigint<>(p_usage->>'cacheWriteTokens')::bigint or (p_usage->>'inputTokens')::bigint+(p_usage->>'outputTokens')::bigint<>(p_usage->>'totalTokens')::bigint or coalesce((p_usage->>'reasoningTokens')::bigint,0)>(p_usage->>'outputTokens')::bigint or ((p_usage->>'cacheWrite30mTokens')::bigint>0 and not(r.pricing->'prices' ? 'cacheWrite30m')) or ((p_usage->>'cacheWrite12hTokens')::bigint>0 and not(r.pricing->'prices' ? 'cacheWrite12h')) then raise exception 'AI_INVALID_USAGE';end if;
 lower_bound:=ceil(((p_usage->>'inputTokens')::bigint-(p_usage->>'cachedInputTokens')::bigint-(p_usage->>'cacheWriteTokens')::bigint)*(r.pricing#>>'{prices,input}')::numeric+(p_usage->>'cachedInputTokens')::bigint*(r.pricing#>>'{prices,cachedInput}')::numeric+(p_usage->>'cacheWrite30mTokens')::bigint*coalesce((r.pricing#>>'{prices,cacheWrite30m}')::numeric,0)+(p_usage->>'cacheWrite12hTokens')::bigint*coalesce((r.pricing#>>'{prices,cacheWrite12h}')::numeric,0)+(r.pricing#>>'{prices,output}')::numeric*(p_usage->>'outputTokens')::bigint)::bigint;
 if p_actual_cost_microusd<lower_bound then raise exception 'AI_COST_UNDERREPORTED';end if;
 was_uncertain:=r.state='uncertain';
 update gn_private.ai_months set held_microusd=held_microusd-r.max_cost_microusd,uncertain_microusd=uncertain_microusd-case when was_uncertain then r.max_cost_microusd else 0 end,spent_microusd=spent_microusd+p_actual_cost_microusd where owner_id=r.owner_id and month_utc=r.month_utc;
 update gn_private.ai_reservations set state='settled',actual_cost_microusd=p_actual_cost_microusd,provider_response_id=p_provider_response_id,usage=p_usage,outcome=p_outcome,settlement_hash=signature,review_required=was_uncertain or p_actual_cost_microusd>r.max_cost_microusd,settled_at=now() where id=r.id;
 update gn_private.ai_jobs set status=case when p_outcome='failed' then 'failed' when was_uncertain then 'proposed' else 'validating' end,updated_at=now() where id=j.id;
 if p_actual_cost_microusd>r.max_cost_microusd or exists(select 1 from gn_private.ai_months where owner_id=r.owner_id and month_utc=r.month_utc and spent_microusd+held_microusd>15000000) then update gn_private.ai_config set enabled=false,revision=revision+1,updated_at=now() where singleton;end if;
 return jsonb_build_object('status','settled','actualCostMicrousd',p_actual_cost_microusd,'replayed',false,'reviewRequired',was_uncertain or p_actual_cost_microusd>r.max_cost_microusd);
end $$;

create or replace function public.gn_ai_status(p_owner_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c gn_private.ai_config%rowtype; b gn_private.ai_months%rowtype; jobs jsonb; month date:=date_trunc('month',now() at time zone 'UTC')::date;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into c from gn_private.ai_config where singleton;select * into b from gn_private.ai_months where owner_id=p_owner_id and month_utc=month;
 select coalesce(jsonb_agg(x order by created desc),'[]'::jsonb) into jobs from (select j.created_at created,jsonb_build_object('id',j.id,'scope',j.scope,'status',j.status,'createdAt',j.created_at,'summary',left(coalesce(j.result#>>'{proposal,summary}',j.result->>'summary',''),500),'actions',coalesce((select jsonb_agg(jsonb_build_object('id',a->>'id','type',a->>'type','title',a->>'title','reason',a->>'reason','taskId',a->>'taskId','projectId',a->>'projectId','plannedDate',a->>'plannedDate','plannedTime',a->>'plannedTime','priority',a->>'priority')) from jsonb_array_elements(coalesce(j.result#>'{proposal,actions}','[]'::jsonb)) a),'[]'::jsonb),'canApply',j.status='proposed' and j.result is not null and j.created_at>now()-interval '30 days','canUndo',coalesce(batch.status='applied' and batch.created_at>now()-interval '30 days',false)) x from gn_private.ai_jobs j left join gn_private.ai_batches batch on batch.job_id=j.id where j.owner_id=p_owner_id order by j.created_at desc limit 20) q;
 return jsonb_build_object('configured',c.settings ? 'model','enabled',c.enabled,'state',case when not(c.settings ? 'model') then 'unconfigured' when not c.enabled then 'disabled' when (c.settings->>'pricingExpiresAt')::timestamptz<=now() then 'pricing_expired' else 'ready' end,'month',to_char(month,'YYYY-MM'),'spentMicrousd',coalesce(b.spent_microusd,0),'reservedMicrousd',coalesce(b.held_microusd,0),'uncertainMicrousd',coalesce(b.uncertain_microusd,0),'admissionLimitMicrousd',13500000,'hardLimitMicrousd',15000000,'jobs',jobs);
end $$;

revoke all on function gn_private.configure_ai(jsonb,boolean) from public,anon,authenticated,service_role;
revoke all on function public.gn_ai_reserve(uuid,uuid,uuid,integer,bigint),public.gn_ai_settle(uuid,text,jsonb,bigint,text),public.gn_ai_status(uuid) from public,anon,authenticated;
grant execute on function public.gn_ai_reserve(uuid,uuid,uuid,integer,bigint),public.gn_ai_settle(uuid,text,jsonb,bigint,text),public.gn_ai_status(uuid) to service_role;

-- The higher allowance may make old budget-only work eligible again. Claim still
-- rechecks owner, context, policy, prices and attempt limits before dispatch.
-- Never reopen a job with a reservation that may already have reached OpenAI.
update gn_private.ai_jobs j
set status='pending',available_at=now(),run_id=null,lease_until=null,updated_at=now()
where j.status='budget_blocked'
  and exists(select 1 from public.gn_allowed_owner a where a.user_id=j.owner_id and a.active)
  and not exists(select 1 from gn_private.ai_reservations r where r.job_id=j.id and r.state in('reserved','inflight','uncertain','settled'))
  and coalesce((select m.spent_microusd+m.held_microusd from gn_private.ai_months m where m.owner_id=j.owner_id and m.month_utc=date_trunc('month',now() at time zone 'UTC')::date),0)<13500000;
