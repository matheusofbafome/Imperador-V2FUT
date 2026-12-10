-- ATENA: observed inference availability gates new automatic work only.
-- No provider call, token, Cron activation, budget reset or job deletion.
alter table gn_private.ai_reservations add column inference_state text check(inference_state in('confirmed','failed'));
alter table gn_private.ai_reservations add column inference_code text;
alter table gn_private.ai_reservations add column inference_observed_at timestamptz;
alter table gn_private.ai_jobs add column manual_request_id uuid;
alter table gn_private.ai_jobs add column manual_requested_at timestamptz;
alter table gn_private.ai_jobs drop constraint ai_jobs_owner_id_scope_context_hash_key;
create unique index ai_jobs_auto_context on gn_private.ai_jobs(owner_id,scope,context_hash) where manual_request_id is null;
create unique index ai_jobs_manual_request on gn_private.ai_jobs(owner_id,manual_request_id) where manual_request_id is not null;

-- Existing evaluated jobs supply evidence without another paid request.
update gn_private.ai_reservations r set inference_state=case when r.outcome='completed' and not r.review_required and r.usage is not null and r.provider_response_id is not null and j.result ?& array['context','proposal','plan'] then 'confirmed' else 'failed' end,
 inference_code=case when r.outcome='completed' and not r.review_required and r.usage is not null and r.provider_response_id is not null and j.result ?& array['context','proposal','plan'] then null else 'AI_PRIOR_FAILURE' end,inference_observed_at=r.settled_at
from gn_private.ai_jobs j where j.id=r.job_id and r.state='settled' and j.result is not null and r.settled_at is not null;

create function gn_private.automation_state(p_owner uuid,p_reserved_allowance bigint default 0) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare c gn_private.ai_config%rowtype;b gn_private.ai_months%rowtype;r gn_private.ai_reservations%rowtype;reason text:='ready';s text;scoped jsonb:='{}';p jsonb;bound bigint:=0;rate numeric;manual boolean;confirmed_at timestamptz;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into c from gn_private.ai_config where singleton;
 select * into b from gn_private.ai_months where owner_id=p_owner and month_utc=date_trunc('month',now() at time zone 'UTC')::date;
 if not(c.settings ? 'model') then reason:='unconfigured';
 elsif not c.enabled then reason:='disabled';
 elsif (c.settings->>'pricingExpiresAt')::timestamptz<=now() then reason:='pricing_expired';
 else
  select max(value::text::numeric) into rate from jsonb_each(c.settings->'prices') where key<>'output';
  bound:=ceil((c.settings->>'maxInputTokens')::bigint*rate+(c.settings->>'maxOutputTokens')::bigint*(c.settings#>>'{prices,output}')::numeric)::bigint;
  if bound is null or bound<=0 then reason:='unconfigured';
  elsif coalesce(b.spent_microusd,0)+coalesce(b.held_microusd,0)-greatest(coalesce(p_reserved_allowance,0),0)+bound>13500000 then reason:='budget_exhausted';
  elsif exists(select 1 from gn_private.ai_reservations where owner_id=p_owner and state='uncertain') then reason:='uncertain_usage';end if;
 end if;
 manual:=reason='ready';
 select max(inference_observed_at) into confirmed_at from gn_private.ai_reservations where owner_id=p_owner and pricing=c.settings and inference_state='confirmed';
 if reason='ready' then
  select * into r from gn_private.ai_reservations where owner_id=p_owner and pricing=c.settings and state='settled' order by dispatched_at desc nulls last,created_at desc,id desc limit 1;
  if not found or r.inference_state is null then reason:='unverified';elsif r.inference_state<>'confirmed' then reason:='provider_error';end if;
 end if;
 foreach s in array array['pessoal','profissional'] loop
  p:=gn_private.ai_policy(p_owner,s);
  scoped:=scoped||jsonb_build_object(s,jsonb_build_object('available',reason='ready' and p->>'enabled'='true','reason',case when p->>'enabled'<>'true' then 'policy_disabled' else reason end));
 end loop;
 return jsonb_build_object('available',reason='ready','reason',reason,'checkedAt',now(),'validUntil',now()+interval '180 seconds','lastConfirmedAt',confirmed_at,'manualEvaluationAllowed',manual,'scopes',scoped);
end $$;

create function public.gn_automation_availability(p_owner_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$select gn_private.automation_state(p_owner_id)$$;

create function public.gn_ai_record_inference(p_reservation_id uuid,p_confirmed boolean,p_code text default '') returns boolean language plpgsql security invoker set search_path='' as $$
declare r gn_private.ai_reservations%rowtype;wanted text;
begin
 select * into r from gn_private.ai_reservations where id=p_reservation_id for update;
 if not found or p_confirmed is null or coalesce(length(p_code),0)>64 or coalesce(p_code,'') !~ '^[A-Z0-9_]*$' then raise exception 'AI_INVALID_OBSERVATION';end if;
 if p_confirmed and (r.state<>'settled' or r.outcome<>'completed' or r.usage is null or r.provider_response_id is null or r.review_required) then raise exception 'AI_UNCONFIRMED_USAGE';end if;
 if not p_confirmed and r.state not in('settled','uncertain') then raise exception 'AI_UNCONFIRMED_USAGE';end if;
 wanted:=case when p_confirmed then 'confirmed' else 'failed' end;
 if r.inference_state is not null then if r.inference_state<>wanted or coalesce(r.inference_code,'')<>coalesce(p_code,'') then raise exception 'AI_OBSERVATION_CONFLICT';end if;return true;end if;
 update gn_private.ai_reservations set inference_state=wanted,inference_code=nullif(p_code,''),inference_observed_at=clock_timestamp() where id=r.id;return true;
end $$;

create function gn_private.require_automation(p_owner uuid,p_scope text) returns void language plpgsql security invoker set search_path='' as $$
declare availability jsonb;
begin
 if p_scope not in('pessoal','profissional') then raise exception 'FORBIDDEN' using errcode='42501';end if;
 insert into public.gn_workspace(owner_id) values(p_owner) on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner for update;
 insert into gn_private.ai_months(owner_id,month_utc) values(p_owner,date_trunc('month',now() at time zone 'UTC')::date) on conflict do nothing;
 perform 1 from gn_private.ai_months where owner_id=p_owner and month_utc=date_trunc('month',now() at time zone 'UTC')::date for update;
 availability:=gn_private.automation_state(p_owner);
 if availability#>>array['scopes',p_scope,'available'] is distinct from 'true' then raise exception 'AUTOMATION_UNAVAILABLE';end if;
end $$;

create function public.gn_commit_automatic(p_owner uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_scope text,p_changes jsonb,p_links jsonb,p_finance jsonb default '[]',p_reason text default '') returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.gn_operations where owner_id=p_owner and operation_id=p_operation_id) then return public.gn_commit(p_owner,p_operation_id,p_request_hash,p_base_revision,p_scope,p_changes,p_links,p_finance,p_reason);end if;
 perform gn_private.require_automation(p_owner,p_scope);
 return public.gn_commit(p_owner,p_operation_id,p_request_hash,p_base_revision,p_scope,p_changes,p_links,p_finance,p_reason);
end $$;

create or replace function public.gn_ai_review_request(p_owner_id uuid,p_scope text,p_request_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;availability jsonb;hash text;
begin
 if p_scope not in('pessoal','profissional') or p_request_id is null or not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 insert into public.gn_workspace(owner_id)values(p_owner_id)on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner_id for update;
 select * into j from gn_private.ai_jobs where owner_id=p_owner_id and manual_request_id=p_request_id;
 if found then if j.scope<>p_scope then raise exception 'AI_IDEMPOTENCY_CONFLICT';end if;return jsonb_build_object('id',j.id,'status',j.status,'replayed',true);end if;
 availability:=gn_private.automation_state(p_owner_id);
 if availability->>'manualEvaluationAllowed'<>'true' or gn_private.ai_policy(p_owner_id,p_scope)->>'enabled'<>'true' then return jsonb_build_object('status',case when availability->>'reason'='budget_exhausted' then 'budget_blocked' else 'disabled' end);end if;
 hash:=gn_private.ai_context_hash(p_owner_id,p_scope);
 -- One explicit evaluation at a time; no retry or new reservation for uncertain work.
 select * into j from gn_private.ai_jobs where owner_id=p_owner_id and scope=p_scope and manual_request_id is not null and (status in('pending','claimed','processing','validating','uncertain') or created_at>now()-interval '60 seconds') order by created_at desc limit 1;
 if found then return jsonb_build_object('id',j.id,'status',j.status,'replayed',true);end if;
 insert into gn_private.ai_jobs(owner_id,scope,context_hash,trigger_type,manual_request_id,manual_requested_at)values(p_owner_id,p_scope,hash,'event',p_request_id,now())returning * into j;
 return jsonb_build_object('id',j.id,'status',j.status,'replayed',false);
end $$;

create or replace function public.gn_ai_tick() returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid; s text; hash text; jid uuid; policy jsonb; created integer:=0; due boolean; day date; refs jsonb;
begin
 if not exists(select 1 from gn_private.ai_config where singleton and enabled and (settings->>'pricingExpiresAt')::timestamptz>now()) then return '{"status":"disabled","created":0}'::jsonb;end if;
 select user_id into uid from public.gn_allowed_owner where active;if uid is null then return '{"status":"no_owner","created":0}'::jsonb;end if;
 day:=gn_private.ai_local_day(uid);
 foreach s in array array['pessoal','profissional'] loop
  policy:=gn_private.ai_policy(uid,s);if policy->>'enabled'<>'true' or gn_private.automation_state(uid)#>>array['scopes',s,'available'] is distinct from 'true' then continue;end if;
  select source_refs into refs from gn_private.ai_buckets where owner_id=uid and scope=s and available_at<=now();due:=found;
  if not due and exists(select 1 from gn_private.ai_daily where owner_id=uid and scope=s and local_date=day) then continue;end if;
  hash:=gn_private.ai_context_hash(uid,s);
  select coalesce(jsonb_agg(x),'[]'::jsonb) into refs from jsonb_array_elements(coalesce(refs,'[]'::jsonb)) x where gn_private.ai_allowed(x->>'kind',x->>'id',policy);
  update gn_private.ai_jobs set status='cancelled',updated_at=now() where owner_id=uid and scope=s and manual_request_id is null and context_hash<>hash and status in('pending','budget_blocked');
  insert into gn_private.ai_jobs(owner_id,scope,context_hash,trigger_type,source_refs) values(uid,s,hash,case when due then 'event' else 'daily' end,coalesce(refs,'[]')) on conflict(owner_id,scope,context_hash) where manual_request_id is null do nothing returning id into jid;
  if found then created:=created+1;else select id into jid from gn_private.ai_jobs where owner_id=uid and scope=s and manual_request_id is null and context_hash=hash;end if;
  insert into gn_private.ai_daily(owner_id,scope,local_date,job_id) values(uid,s,day,jid) on conflict do nothing;
  if due then delete from gn_private.ai_buckets where owner_id=uid and scope=s and available_at<=now();end if;
 end loop;
 return jsonb_build_object('status','ready','created',created);
end $$;

create or replace function public.gn_ai_claim(p_run_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; r gn_private.ai_reservations%rowtype; cfg gn_private.ai_config%rowtype;
begin
 if p_run_id is null then raise exception 'AI_INVALID_RUN';end if;
 select * into cfg from gn_private.ai_config where singleton;if not cfg.enabled then return '{"status":"disabled"}'::jsonb;end if;
 if (cfg.settings->>'pricingExpiresAt')::timestamptz<=now() then return '{"status":"pricing_expired"}'::jsonb;end if;
 -- Expired dispatched work remains charged/uncertain and is NEVER reprocessed automatically.
 for j in select * from gn_private.ai_jobs where status in('claimed','processing','validating') and lease_until<now() for update skip locked loop
  for r in select * from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight') for update loop
   if r.state='inflight' then update gn_private.ai_reservations set state='uncertain' where id=r.id;update gn_private.ai_months set uncertain_microusd=uncertain_microusd+r.max_cost_microusd where owner_id=r.owner_id and month_utc=r.month_utc;
   else update gn_private.ai_reservations set state='released',outcome='not_sent',settled_at=now() where id=r.id;update gn_private.ai_months set held_microusd=held_microusd-r.max_cost_microusd where owner_id=r.owner_id and month_utc=r.month_utc;end if;
  end loop;
  update gn_private.ai_jobs set status=case when exists(select 1 from gn_private.ai_reservations where job_id=j.id and state='uncertain') then 'uncertain' when exists(select 1 from gn_private.ai_reservations where job_id=j.id and state='settled') then case when j.result is not null then 'proposed' else 'failed' end when j.attempts>=(cfg.settings->>'maxAttempts')::int then 'failed' else 'pending' end,run_id=null,lease_until=null,available_at=now()+interval '60 seconds',updated_at=now() where id=j.id;
 end loop;
 for j in select q.* from gn_private.ai_jobs q join public.gn_allowed_owner a on a.user_id=q.owner_id and a.active where q.status in('pending','budget_blocked') and q.available_at<=now() order by (q.manual_request_id is not null) desc,q.created_at limit 20 for update of q skip locked loop
  if gn_private.ai_policy(j.owner_id,j.scope)->>'enabled'<>'true' or j.context_hash<>gn_private.ai_context_hash(j.owner_id,j.scope) then update gn_private.ai_jobs set status='cancelled',updated_at=now() where id=j.id;continue;end if;
  if j.manual_request_id is null then
   if gn_private.automation_state(j.owner_id)#>>array['scopes',j.scope,'available'] is distinct from 'true' then continue;end if;
  elsif gn_private.automation_state(j.owner_id)->>'manualEvaluationAllowed' is distinct from 'true' then continue;end if;
  if j.attempts>=(cfg.settings->>'maxAttempts')::int then update gn_private.ai_jobs set status='failed' where id=j.id;continue;end if;
  update gn_private.ai_jobs set status='claimed',run_id=p_run_id,lease_until=now()+interval '150 seconds',attempts=attempts+1,updated_at=now() where id=j.id;
  return jsonb_build_object('status','claimed','job',jsonb_build_object('id',j.id,'ownerId',j.owner_id,'scope',j.scope,'contextHash',j.context_hash,'sourceRefs',j.source_refs,'triggerType',j.trigger_type,'manual',j.manual_request_id is not null),'policy',gn_private.ai_policy(j.owner_id,j.scope),'config',cfg.settings,'configRevision',cfg.revision);
 end loop;
 return '{"status":"empty"}'::jsonb;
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
 if (j.manual_request_id is null and gn_private.automation_state(j.owner_id)#>>array['scopes',j.scope,'available'] is distinct from 'true') or (j.manual_request_id is not null and gn_private.automation_state(j.owner_id)->>'manualEvaluationAllowed' is distinct from 'true') then raise exception 'AUTOMATION_UNAVAILABLE';end if;
 if b.spent_microusd+b.held_microusd+p_max_cost_microusd>13500000 then
  update gn_private.ai_jobs set status='budget_blocked',run_id=null,lease_until=null,attempts=greatest(0,attempts-1),available_at=(month+interval '1 month')::timestamp at time zone 'UTC',updated_at=now() where id=j.id;
  return jsonb_build_object('status','budget_blocked','remainingMicrousd',greatest(0,13500000-b.spent_microusd-b.held_microusd));
 end if;
 insert into gn_private.ai_reservations(id,job_id,owner_id,month_utc,state,max_cost_microusd,input_tokens,config_revision,pricing) values(p_request_id,j.id,j.owner_id,month,'reserved',p_max_cost_microusd,p_input_tokens,c.revision,c.settings);
 update gn_private.ai_months set held_microusd=held_microusd+p_max_cost_microusd where owner_id=j.owner_id and month_utc=month;
 return jsonb_build_object('status','reserved','reservationId',p_request_id,'maxCostMicrousd',p_max_cost_microusd,'model',c.settings->>'model','maxOutputTokens',c.settings->'maxOutputTokens','config',c.settings,'replayed',false);
end $$;

create or replace function public.gn_ai_begin_dispatch(p_reservation_id uuid,p_run_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r gn_private.ai_reservations%rowtype; j gn_private.ai_jobs%rowtype;
begin
 select * into r from gn_private.ai_reservations where id=p_reservation_id;if not found then raise exception 'AI_RESERVATION_MISSING';end if;
 j:=gn_private.ai_job_guard(r.job_id,p_run_id);
 select * into r from gn_private.ai_reservations where id=p_reservation_id for update;
 if r.state<>'reserved' then return jsonb_build_object('authorized',false,'status',r.state);end if;
 if r.month_utc<>date_trunc('month',now() at time zone 'UTC')::date then
  perform public.gn_ai_settle(r.id,'not_sent');
  update gn_private.ai_jobs set status='pending',available_at=now(),run_id=null,lease_until=null,updated_at=now() where id=j.id;
  return '{"authorized":false,"status":"month_changed"}'::jsonb;
 end if;
 if r.config_revision<>(select revision from gn_private.ai_config where singleton) then raise exception 'AI_CONFIG_CHANGED';end if;
 perform 1 from gn_private.ai_months where owner_id=r.owner_id and month_utc=r.month_utc for update;
 if (j.manual_request_id is null and gn_private.automation_state(j.owner_id,r.max_cost_microusd)#>>array['scopes',j.scope,'available'] is distinct from 'true') or (j.manual_request_id is not null and gn_private.automation_state(j.owner_id,r.max_cost_microusd)->>'manualEvaluationAllowed' is distinct from 'true') then
  perform public.gn_ai_settle(r.id,'not_sent');return '{"authorized":false,"status":"blocked"}'::jsonb;
 end if;
 update gn_private.ai_reservations set state='inflight',dispatched_at=clock_timestamp() where id=r.id;
 update gn_private.ai_jobs set status='processing',updated_at=now() where id=j.id;
 return jsonb_build_object('authorized',true,'reservationId',r.id,'model',r.pricing->>'model','maxOutputTokens',r.pricing->'maxOutputTokens');
end $$;

create or replace function public.gn_ai_commit(p_job_id uuid,p_owner_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb,p_journal jsonb default null,p_reviewed boolean default false) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; b gn_private.ai_batches%rowtype; policy jsonb; c jsonb; old public.gn_entities%rowtype; journal jsonb:='[]'; supplied jsonb; result jsonb; day date; used integer; maximum integer; mode text; rev bigint;
begin
 select * into j from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id for update;if not found then raise exception 'AI_JOB_UNAVAILABLE';end if;
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into b from gn_private.ai_batches where job_id=j.id;
 if found then if b.operation_id<>p_operation_id or b.request_hash<>p_request_hash then raise exception 'AI_IDEMPOTENCY_CONFLICT';end if;select o.result||'{"replayed":true}'::jsonb into result from public.gn_operations o where owner_id=p_owner_id and operation_id=p_operation_id;return result;end if;
 if not p_reviewed then
  if j.manual_request_id is not null then raise exception 'AI_POLICY_REQUIRES_REVIEW';end if;
  perform gn_private.require_automation(p_owner_id,j.scope);
 end if;
 if j.status not in('validating','proposed') or j.created_at<now()-interval '30 days' or exists(select 1 from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight','uncertain')) then raise exception 'AI_JOB_NOT_APPLICABLE';end if;
 policy:=gn_private.ai_policy(p_owner_id,j.scope);mode:=policy->>'mode';
 if not p_reviewed and (policy->>'enabled'<>'true' or mode='preview' or not exists(select 1 from gn_private.ai_config where singleton and enabled)) then raise exception 'AI_POLICY_REQUIRES_REVIEW';end if;
 if j.context_hash<>gn_private.ai_context_hash(p_owner_id,j.scope) then raise exception 'AI_CONTEXT_CHANGED';end if;
 if p_reviewed is null or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)<1 then raise exception 'AI_INVALID_ACTIONS';end if;
 maximum:=coalesce((select (settings->>'maxActionsPerRun')::int from gn_private.ai_config where singleton),1);
 if jsonb_array_length(p_changes)>maximum then raise exception 'AI_ACTION_LIMIT';end if;
 -- Serialize the daily action allowance with the same owner's workspace row as all commits.
 insert into public.gn_workspace(owner_id) values(p_owner_id) on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner_id for update;
 day:=gn_private.ai_local_day(p_owner_id);select coalesce(sum(action_count),0) into used from gn_private.ai_batches where owner_id=p_owner_id and scope=j.scope and local_date=day;
 if used+jsonb_array_length(p_changes)>(policy->>'maxActionsPerDay')::int then raise exception 'AI_DAILY_ACTION_LIMIT';end if;
 for c in select value from jsonb_array_elements(p_changes) order by value->>'kind',value->>'id' loop
  if c->>'kind' not in('task','day_block') or c->>'scope'<>j.scope or coalesce((c->>'deleted')::boolean,false) then raise exception 'AI_FORBIDDEN_ACTION';end if;
  select * into old from public.gn_entities where owner_id=p_owner_id and kind=c->>'kind' and id=c->>'id';
  if old.id is null then
   if c->>'kind'='task' and (coalesce(c#>>'{data,date}','')<>'' or coalesce(c#>>'{data,dueTime}','')<>'' or coalesce(c#>>'{data,dueType}','meta')<>'meta' or c#>>'{data,status}' not in('inbox','a_fazer')) then raise exception 'AI_FORBIDDEN_TASK';end if;
   if not p_reviewed and mode='create' and (c->>'kind'='day_block' or coalesce(c#>>'{data,plannedDate}','')<>'' or coalesce(c#>>'{data,plannedTime}','')<>'') then raise exception 'AI_PLAN_NOT_ALLOWED';end if;
   if c->>'kind'='day_block' and (coalesce(c#>>'{data,fixed}','false')='true' or coalesce(c#>>'{data,protected}','false')='true') then raise exception 'AI_FIXED_BLOCK_FORBIDDEN';end if;
   rev:=1;
  else
   if c->>'kind'<>'task' or (not p_reviewed and mode<>'plan') or old.deleted or coalesce(old.data->>'planningFlexible','false')<>'true' or coalesce(old.data->>'scheduleLocked','false')='true' or old.data->>'status' not in('inbox','a_fazer','em_andamento') or coalesce(old.data->>'archived','false')='true' or old.data-array['plannedDate','plannedTime','intelligenceLastAction'] is distinct from (c->'data')-array['plannedDate','plannedTime','intelligenceLastAction'] then raise exception 'AI_PROTECTED_TASK';end if;
   if (c->'data') ? 'intelligenceLastAction' and (c#>>'{data,intelligenceLastAction,operationId}' is distinct from p_operation_id or coalesce(length(c#>>'{data,intelligenceLastAction,actionId}'),0) not between 1 and 160 or coalesce(length(c#>>'{data,intelligenceLastAction,reason}'),0)>500 or length((c#>'{data,intelligenceLastAction}')::text)>4096) then raise exception 'AI_INVALID_PROVENANCE';end if;
   rev:=old.version+1;
  end if;
  journal:=journal||jsonb_build_array(jsonb_build_object('kind',c->>'kind','id',c->>'id','before',case when old.id is null then null else old.data end,'after',c->'data','afterVersion',rev));
 end loop;
 if p_journal is not null then select jsonb_agg(x-'beforeVersion' order by x->>'kind',x->>'id') into supplied from jsonb_array_elements(p_journal) x;if supplied is distinct from journal then raise exception 'AI_JOURNAL_MISMATCH';end if;end if;
 perform set_config('gn.ai_suppress_events','on',true);
 result:=public.gn_commit(p_owner_id,p_operation_id,p_request_hash,p_base_revision,j.scope,p_changes,p_links,'[]','Ação interna de IA validada');
 perform set_config('gn.ai_suppress_events','off',true);
 insert into gn_private.ai_batches(job_id,owner_id,scope,operation_id,request_hash,journal,applied_revision,local_date,action_count) values(j.id,p_owner_id,j.scope,p_operation_id,p_request_hash,journal,(result->>'revision')::bigint,day,jsonb_array_length(p_changes));
 update gn_private.ai_jobs set status='applied',run_id=null,lease_until=null,updated_at=now() where id=j.id;
 return result||jsonb_build_object('journal',journal,'jobId',j.id);
end $$;

create or replace function public.gn_scheduler_claim(p_run_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s gn_private.study_scheduler%rowtype; uid uuid; availability jsonb;
begin
 if p_run_id is null then raise exception 'INVALID_RUN';end if;
 select * into s from gn_private.study_scheduler where singleton for update;
 if not s.enabled or s.token_hash is null then return jsonb_build_object('status','paused');end if;
 if s.lease_until>clock_timestamp() then return jsonb_build_object('status','busy');end if;
 -- A leaked trigger token cannot make domain work run more frequently than once a minute.
 if s.last_started_at>clock_timestamp()-interval '1 minute' then return jsonb_build_object('status','throttled');end if;
 select user_id into uid from public.gn_allowed_owner where active;
 if uid is null then
  update gn_private.study_scheduler set last_started_at=clock_timestamp(),last_finished_at=clock_timestamp(),last_status='no_owner',last_error_code=null,run_id=null,run_owner=null,lease_until=null where singleton;
  return jsonb_build_object('status','no_owner');
 end if;
 availability:=gn_private.automation_state(uid);
 if availability#>>'{scopes,pessoal,available}' is distinct from 'true' and availability#>>'{scopes,profissional,available}' is distinct from 'true' then return jsonb_build_object('status','blocked','reason',availability->>'reason');end if;
 update gn_private.study_scheduler set run_id=p_run_id,run_owner=uid,lease_until=clock_timestamp()+interval '90 seconds',last_started_at=clock_timestamp(),last_status='running',last_error_code=null where singleton;
 return jsonb_build_object('status','claimed','cursor',s.cursor_id,'snapshot',gn_private.study_scheduler_snapshot()||jsonb_build_object('automationAvailability',availability));
end $$;

create or replace function public.gn_scheduler_refresh(p_run_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid;begin uid:=gn_private.require_study_lease(p_run_id);return gn_private.study_scheduler_snapshot()||jsonb_build_object('automationAvailability',gn_private.automation_state(uid));end $$;

create or replace function public.gn_scheduler_commit(p_run_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid; selected_scope text; c jsonb; prior jsonb;
begin
 uid:=gn_private.require_study_lease(p_run_id);
 if jsonb_typeof(p_changes) is distinct from 'array' then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
 if jsonb_array_length(p_changes) not between 1 and 80 then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
 selected_scope:=p_changes->0->>'scope';
 if selected_scope is null or selected_scope not in ('pessoal','profissional') then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
 if exists(select 1 from public.gn_operations where owner_id=uid and operation_id=p_operation_id) then return public.gn_commit(uid,p_operation_id,p_request_hash,p_base_revision,selected_scope,p_changes,p_links,'[]','Agendamento automático');end if;
 perform gn_private.require_automation(uid,selected_scope);
 for c in select value from jsonb_array_elements(p_changes) loop
  if c->>'kind' is null or c->>'kind' not in ('task','study_program','followup','routine_occurrence','notification')
   or c->>'scope' is distinct from selected_scope or coalesce((c->>'deleted')::boolean,false)
   or jsonb_typeof(c->'data') is distinct from 'object' then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
  if c->>'kind' in ('study_program','routine_occurrence') and selected_scope<>'pessoal' then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
  if c->>'kind'='task' then
   if c->'expectedVersion' is distinct from 'null'::jsonb or c->'data'->>'status' is distinct from 'a_fazer' or coalesce((c->'data'->>'done')::boolean,false)
    or coalesce(c->'data'->>'date','')<>'' or coalesce(c->'data'->>'dueType','meta')<>'meta'
    or not (coalesce(c->'data'->>'followupId','')<>'' and c->>'id'='check-'||(c->'data'->>'followupOccurrence')
      or coalesce(c->'data'->>'studyProgramId','')<>'' and selected_scope='pessoal') then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
  elsif c->>'kind'='followup' then
   select e.data into prior from public.gn_entities e where e.owner_id=uid and e.kind='followup' and e.id=c->>'id' and not e.deleted and e.scope=selected_scope;
   if prior is null or ((c->'data')-array['activeTaskId','status','pausedByTaskId','history','lastCheckedDate','nextCheckDate']) is distinct from (prior-array['activeTaskId','status','pausedByTaskId','history','lastCheckedDate','nextCheckDate']) then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
  elsif c->>'kind'='routine_occurrence' then
   if c->'expectedVersion' is distinct from 'null'::jsonb or c->'data'->>'status' is distinct from 'pending' or coalesce((c->'data'->>'cancelled')::boolean,false)
    or c->'data'->>'date' is distinct from c->'data'->>'originalDate'
    or c->>'id' is distinct from 'living-occ-'||(c->'data'->>'habit')||'@'||(c->'data'->>'originalDate')
    or exists(select 1 from jsonb_array_elements(coalesce(c->'data'->'steps','[]'::jsonb)) step where coalesce((step->>'done')::boolean,false)) then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
  elsif c->>'kind'='notification' then
   if not (coalesce((c->'data'->>'automatic')::boolean,false) and coalesce(c->'data'->>'task','')<>''
      or c->>'id' like 'study-notice:%' or c->>'id' like 'core-notice:%') then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
  end if;
 end loop;
 return public.gn_commit(uid,p_operation_id,p_request_hash,p_base_revision,selected_scope,p_changes,p_links,'[]'::jsonb,'Ocorrências e avisos pelas regras determinísticas vigentes');
end $$;

revoke all on function gn_private.automation_state(uuid,bigint),gn_private.require_automation(uuid,text) from public,anon,authenticated;
grant execute on function gn_private.automation_state(uuid,bigint),gn_private.require_automation(uuid,text) to service_role;
revoke all on function public.gn_automation_availability(uuid),public.gn_ai_record_inference(uuid,boolean,text),public.gn_commit_automatic(uuid,text,text,bigint,text,jsonb,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.gn_automation_availability(uuid),public.gn_ai_record_inference(uuid,boolean,text),public.gn_commit_automatic(uuid,text,text,bigint,text,jsonb,jsonb,jsonb,text) to service_role;
