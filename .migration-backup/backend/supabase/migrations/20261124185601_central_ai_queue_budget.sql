-- Central OpenAI queue and budget. No model, secret or paid call is configured here.
alter table public.gn_entities add constraint gn_runtime_preferences_singleton check(kind<>'runtime_preferences' or (id='runtime_preferences:pessoal' and scope='pessoal'));
create table gn_private.ai_config(singleton boolean primary key default true check(singleton),enabled boolean not null default false,revision bigint not null default 0,settings jsonb not null default '{}',updated_at timestamptz not null default now());
insert into gn_private.ai_config(singleton) values(true);
create table gn_private.ai_buckets(owner_id uuid not null references public.gn_allowed_owner(user_id),scope text not null check(scope in('pessoal','profissional')),first_seen timestamptz not null,available_at timestamptz not null,source_refs jsonb not null default '[]',primary key(owner_id,scope));
create table gn_private.ai_jobs(id uuid primary key default gen_random_uuid(),owner_id uuid not null references public.gn_allowed_owner(user_id),scope text not null check(scope in('pessoal','profissional')),context_hash text not null check(context_hash~'^[0-9a-f]{64}$'),trigger_type text not null check(trigger_type in('event','daily')),source_refs jsonb not null default '[]',status text not null default 'pending' check(status in('pending','claimed','processing','validating','proposed','applied','undone','noop','budget_blocked','uncertain','failed','cancelled')),available_at timestamptz not null default now(),run_id uuid,lease_until timestamptz,attempts integer not null default 0,result jsonb,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(owner_id,scope,context_hash));
create index ai_jobs_claim on gn_private.ai_jobs(status,available_at,created_at);
create table gn_private.ai_daily(owner_id uuid not null references public.gn_allowed_owner(user_id),scope text not null,local_date date not null,job_id uuid references gn_private.ai_jobs(id),primary key(owner_id,scope,local_date));
create table gn_private.ai_months(owner_id uuid not null references public.gn_allowed_owner(user_id),month_utc date not null,spent_microusd bigint not null default 0 check(spent_microusd>=0),held_microusd bigint not null default 0 check(held_microusd>=0),uncertain_microusd bigint not null default 0 check(uncertain_microusd>=0 and uncertain_microusd<=held_microusd),primary key(owner_id,month_utc));
create table gn_private.ai_reservations(id uuid primary key,job_id uuid not null references gn_private.ai_jobs(id),owner_id uuid not null,month_utc date not null,state text not null check(state in('reserved','inflight','uncertain','settled','released')),max_cost_microusd bigint not null check(max_cost_microusd>0),actual_cost_microusd bigint,input_tokens integer not null,config_revision bigint not null,pricing jsonb not null,provider_response_id text,usage jsonb,outcome text,settlement_hash text,review_required boolean not null default false,dispatched_at timestamptz,created_at timestamptz not null default now(),settled_at timestamptz,foreign key(owner_id,month_utc) references gn_private.ai_months(owner_id,month_utc));
create unique index ai_provider_receipt on gn_private.ai_reservations(owner_id,provider_response_id) where provider_response_id is not null;
create table gn_private.ai_batches(job_id uuid primary key references gn_private.ai_jobs(id),owner_id uuid not null,scope text not null,operation_id text not null,request_hash text not null,journal jsonb not null,applied_revision bigint not null,local_date date not null,action_count integer not null,status text not null default 'applied' check(status in('applied','undone','expired')),undo_operation_id text,undo_hash text,created_at timestamptz not null default now());
alter table gn_private.ai_config enable row level security;
alter table gn_private.ai_buckets enable row level security;
alter table gn_private.ai_jobs enable row level security;
alter table gn_private.ai_daily enable row level security;
alter table gn_private.ai_months enable row level security;
alter table gn_private.ai_reservations enable row level security;
alter table gn_private.ai_batches enable row level security;
revoke all on gn_private.ai_config,gn_private.ai_buckets,gn_private.ai_jobs,gn_private.ai_daily,gn_private.ai_months,gn_private.ai_reservations,gn_private.ai_batches from public,anon,authenticated;
grant select,insert,update,delete on gn_private.ai_buckets,gn_private.ai_jobs,gn_private.ai_daily,gn_private.ai_months,gn_private.ai_reservations,gn_private.ai_batches to service_role;
grant select,update on gn_private.ai_config to service_role;

create function gn_private.ai_policy(p_owner uuid,p_scope text) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce((select jsonb_build_object('enabled',coalesce(data#>>'{intelligence,enabled}','false')='true' and coalesce(data#>>array['intelligence','scopes',p_scope,'enabled'],'false')='true','mode',coalesce(data#>>array['intelligence','scopes',p_scope,'mode'],'preview'),'maxActionsPerDay',coalesce(data#>array['intelligence','scopes',p_scope,'maxActionsPerDay'],'1'::jsonb),'allowedSourceIds',coalesce(data#>array['intelligence','scopes',p_scope,'allowedSourceIds'],'[]'::jsonb),'allowFinanceContext',coalesce(data#>>array['intelligence','scopes',p_scope,'allowFinanceContext'],'false')='true') from public.gn_entities where owner_id=p_owner and kind='runtime_preferences' and not deleted limit 1),'{"enabled":false,"mode":"preview","maxActionsPerDay":1,"allowedSourceIds":[],"allowFinanceContext":false}'::jsonb)
$$;
create function gn_private.ai_semantic(k text,d jsonb) returns jsonb language sql immutable set search_path='' as $$
 select case
 when k='runtime_preferences' then jsonb_build_object('intelligence',d->'intelligence','timezone',d->'timezone')
 when k in ('task','project','project_section','project_relation','milestone','followup','day_context','day_block','study_subject','study_program','study_plan','study_schedule','study_log','study_review','study_review_log','study_material','routine','routine_occurrence','routine_log','source','finance_account','finance_category','finance_series','finance_obligation','finance_transaction','finance_budget') then d-array['icon','color','colour','subtitle','rank','read','dismissed','updatedAt','revision','sourceUpdatedAt']
 else null end
$$;
create function gn_private.ai_allowed(k text,id text,policy jsonb) returns boolean language sql immutable set search_path='' as $$
 select case when k='source' then coalesce(policy->'allowedSourceIds','[]'::jsonb) ? id when k like 'finance_%' then coalesce(policy->>'allowFinanceContext','false')='true' else k not like 'health_%' end
$$;
create function gn_private.ai_context_hash(p_owner uuid,p_scope text) returns text language sql stable security invoker set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_object('policy',gn_private.ai_policy(p_owner,p_scope),'localDay',(now() at time zone coalesce((select p.data->>'timezone' from public.gn_entities p where p.owner_id=p_owner and p.kind='runtime_preferences' and not p.deleted limit 1),'UTC'))::date,'model',(select settings->>'model' from gn_private.ai_config where singleton),'entities',coalesce((select jsonb_agg(jsonb_build_array(kind,id,gn_private.ai_semantic(kind,data)) order by kind,id) from public.gn_entities where owner_id=p_owner and scope=p_scope and not deleted and gn_private.ai_semantic(kind,data) is not null and (kind<>'day_context' or data->>'date'=(now() at time zone coalesce((select p.data->>'timezone' from public.gn_entities p where p.owner_id=p_owner and p.kind='runtime_preferences' and not p.deleted limit 1),'UTC'))::date::text) and gn_private.ai_allowed(kind,id,gn_private.ai_policy(p_owner,p_scope))),'[]'::jsonb))::text,'UTF8')),'hex')
$$;
create function gn_private.ai_local_day(p_owner uuid) returns date language sql stable security invoker set search_path='' as $$
 select (now() at time zone coalesce((select data->>'timezone' from public.gn_entities where owner_id=p_owner and kind='runtime_preferences' and not deleted limit 1),'UTC'))::date
$$;
create function gn_private.ai_after_entity() returns trigger language plpgsql security invoker set search_path='' as $$
declare prior jsonb; current_semantic jsonb; refs jsonb; s text;
begin
 if current_setting('gn.ai_suppress_events',true)='on' then return new;end if;
 current_semantic:=case when new.deleted then null else gn_private.ai_semantic(new.kind,new.data) end;
 if tg_op='UPDATE' then prior:=case when old.deleted then null else gn_private.ai_semantic(old.kind,old.data) end;end if;
 if prior is not distinct from current_semantic or new.kind like 'health_%' then return new;end if;
 refs:=jsonb_build_array(jsonb_build_object('kind',new.kind,'id',new.id,'version',new.version));
 foreach s in array case when new.kind='runtime_preferences' then array['pessoal','profissional'] else array[new.scope] end loop
 insert into gn_private.ai_buckets(owner_id,scope,first_seen,available_at,source_refs) values(new.owner_id,s,now(),now()+interval '60 seconds',refs)
 on conflict(owner_id,scope) do update set available_at=least(now()+interval '60 seconds',gn_private.ai_buckets.first_seen+interval '5 minutes'),source_refs=case when jsonb_array_length(gn_private.ai_buckets.source_refs)<100 then (select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(gn_private.ai_buckets.source_refs) x where x->>'kind'<>new.kind or x->>'id'<>new.id)||refs else gn_private.ai_buckets.source_refs end;
 end loop;
 return new;
end $$;
create trigger gn_ai_persisted_event after insert or update on public.gn_entities for each row execute function gn_private.ai_after_entity();

create function gn_private.configure_ai(p_settings jsonb,p_enabled boolean default false) returns jsonb language plpgsql security invoker set search_path='' as $$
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
 return jsonb_build_object('configured',true,'enabled',p_enabled,'admissionMicrousd',9000000,'monthlyCeilingMicrousd',10000000);
end $$;

create function public.gn_ai_tick() returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid; s text; hash text; jid uuid; policy jsonb; created integer:=0; due boolean; day date; refs jsonb;
begin
 if not exists(select 1 from gn_private.ai_config where singleton and enabled and (settings->>'pricingExpiresAt')::timestamptz>now()) then return '{"status":"disabled","created":0}'::jsonb;end if;
 select user_id into uid from public.gn_allowed_owner where active;if uid is null then return '{"status":"no_owner","created":0}'::jsonb;end if;
 day:=gn_private.ai_local_day(uid);
 foreach s in array array['pessoal','profissional'] loop
  policy:=gn_private.ai_policy(uid,s);if policy->>'enabled'<>'true' then continue;end if;
  select source_refs into refs from gn_private.ai_buckets where owner_id=uid and scope=s and available_at<=now();due:=found;
  if not due and exists(select 1 from gn_private.ai_daily where owner_id=uid and scope=s and local_date=day) then continue;end if;
  hash:=gn_private.ai_context_hash(uid,s);
  select coalesce(jsonb_agg(x),'[]'::jsonb) into refs from jsonb_array_elements(coalesce(refs,'[]'::jsonb)) x where gn_private.ai_allowed(x->>'kind',x->>'id',policy);
  update gn_private.ai_jobs set status='cancelled',updated_at=now() where owner_id=uid and scope=s and context_hash<>hash and status in('pending','budget_blocked');
  insert into gn_private.ai_jobs(owner_id,scope,context_hash,trigger_type,source_refs) values(uid,s,hash,case when due then 'event' else 'daily' end,coalesce(refs,'[]')) on conflict(owner_id,scope,context_hash) do nothing returning id into jid;
  if found then created:=created+1;else select id into jid from gn_private.ai_jobs where owner_id=uid and scope=s and context_hash=hash;end if;
  insert into gn_private.ai_daily(owner_id,scope,local_date,job_id) values(uid,s,day,jid) on conflict do nothing;
  if due then delete from gn_private.ai_buckets where owner_id=uid and scope=s and available_at<=now();end if;
 end loop;
 return jsonb_build_object('status','ready','created',created);
end $$;

create function gn_private.ai_job_guard(p_job uuid,p_run uuid,p_check_context boolean default true) returns gn_private.ai_jobs language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;
begin
 select * into j from gn_private.ai_jobs where id=p_job for update;
 if not found or j.run_id is distinct from p_run or j.lease_until<=now() or j.lease_until is null then raise exception 'AI_LEASE_EXPIRED';end if;
 if not exists(select 1 from public.gn_allowed_owner where user_id=j.owner_id and active) or not exists(select 1 from gn_private.ai_config where singleton and enabled and (settings->>'pricingExpiresAt')::timestamptz>now()) or gn_private.ai_policy(j.owner_id,j.scope)->>'enabled'<>'true' then raise exception 'AI_DISABLED';end if;
 if p_check_context and j.context_hash<>gn_private.ai_context_hash(j.owner_id,j.scope) then raise exception 'AI_CONTEXT_CHANGED';end if;
 return j;
end $$;

create function public.gn_ai_claim(p_run_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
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
 for j in select q.* from gn_private.ai_jobs q join public.gn_allowed_owner a on a.user_id=q.owner_id and a.active where q.status in('pending','budget_blocked') and q.available_at<=now() order by q.created_at limit 20 for update of q skip locked loop
  if gn_private.ai_policy(j.owner_id,j.scope)->>'enabled'<>'true' or j.context_hash<>gn_private.ai_context_hash(j.owner_id,j.scope) then update gn_private.ai_jobs set status='cancelled',updated_at=now() where id=j.id;continue;end if;
  if j.attempts>=(cfg.settings->>'maxAttempts')::int then update gn_private.ai_jobs set status='failed' where id=j.id;continue;end if;
  update gn_private.ai_jobs set status='claimed',run_id=p_run_id,lease_until=now()+interval '150 seconds',attempts=attempts+1,updated_at=now() where id=j.id;
  return jsonb_build_object('status','claimed','job',jsonb_build_object('id',j.id,'ownerId',j.owner_id,'scope',j.scope,'contextHash',j.context_hash,'sourceRefs',j.source_refs,'triggerType',j.trigger_type),'policy',gn_private.ai_policy(j.owner_id,j.scope),'config',cfg.settings,'configRevision',cfg.revision);
 end loop;
 return '{"status":"empty"}'::jsonb;
end $$;

create function public.gn_ai_context(p_job_id uuid,p_run_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; result jsonb;
begin
 j:=gn_private.ai_job_guard(p_job_id,p_run_id);
 select jsonb_build_object('ownerId',j.owner_id,'scope',j.scope,'contextHash',j.context_hash,'schemaVersion',1,'revision',coalesce((select revision from public.gn_workspace where owner_id=j.owner_id),0),'policyVersion',(select version from public.gn_entities where owner_id=j.owner_id and kind='runtime_preferences' and not deleted limit 1),'serverTime',now(),'entities',coalesce(jsonb_agg(jsonb_build_object('kind',e.kind,'id',e.id,'scope',e.scope,'area',e.area,'version',e.version,'data',case when e.kind='runtime_preferences' then jsonb_build_object('id',e.id,'area',e.area,'timezone',e.data->'timezone','intelligence',jsonb_build_object('enabled',e.data#>'{intelligence,enabled}','scopes',jsonb_build_object(j.scope,e.data#>array['intelligence','scopes',j.scope]))) else e.data end,'deleted',false)),'[]'::jsonb)) into result from public.gn_entities e where e.owner_id=j.owner_id and e.scope=j.scope and not e.deleted and gn_private.ai_semantic(e.kind,e.data) is not null and (e.kind<>'day_context' or e.data->>'date'=gn_private.ai_local_day(j.owner_id)::text) and gn_private.ai_allowed(e.kind,e.id,gn_private.ai_policy(j.owner_id,j.scope));
 return result;
end $$;

create function public.gn_ai_reserve(p_job_id uuid,p_run_id uuid,p_request_id uuid,p_input_tokens integer,p_max_cost_microusd bigint) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; c gn_private.ai_config%rowtype; r gn_private.ai_reservations%rowtype; b gn_private.ai_months%rowtype; month date:=date_trunc('month',now() at time zone 'UTC')::date; bound bigint; rate numeric;
begin
 j:=gn_private.ai_job_guard(p_job_id,p_run_id);select * into c from gn_private.ai_config where singleton;
 select * into r from gn_private.ai_reservations where id=p_request_id for update;
 if found then
  if r.job_id<>p_job_id or r.input_tokens<>p_input_tokens or r.max_cost_microusd<>p_max_cost_microusd then raise exception 'AI_IDEMPOTENCY_CONFLICT';end if;
  return jsonb_build_object('status',r.state,'reservationId',r.id,'maxCostMicrousd',r.max_cost_microusd,'model',r.pricing->>'model','config',r.pricing,'replayed',true);
 end if;
 if j.status<>'claimed' or exists(select 1 from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight','uncertain','settled')) then raise exception 'AI_REQUEST_ALREADY_RESERVED';end if;
 if p_request_id is null or p_input_tokens is null or p_input_tokens not between 1 and (c.settings->>'maxInputTokens')::int or p_max_cost_microusd is null or p_max_cost_microusd not between 1 and 9000000 then raise exception 'AI_INVALID_BOUND';end if;
 select max(value::text::numeric) into rate from jsonb_each(c.settings->'prices') where key in('input','cachedInput','cacheWrite30m','cacheWrite12h');
 -- USD/million * token count is numerically equal to microUSD for the call.
 bound:=ceil(rate*p_input_tokens+(c.settings#>>'{prices,output}')::numeric*(c.settings->>'maxOutputTokens')::int)::bigint;
 if p_max_cost_microusd<bound then raise exception 'AI_UNDERRESERVED';end if;
 insert into gn_private.ai_months(owner_id,month_utc) values(j.owner_id,month) on conflict do nothing;
 select * into b from gn_private.ai_months where owner_id=j.owner_id and month_utc=month for update;
 if b.spent_microusd+b.held_microusd+p_max_cost_microusd>9000000 then
  update gn_private.ai_jobs set status='budget_blocked',run_id=null,lease_until=null,attempts=greatest(0,attempts-1),available_at=(month+interval '1 month')::timestamp at time zone 'UTC',updated_at=now() where id=j.id;
  return jsonb_build_object('status','budget_blocked','remainingMicrousd',greatest(0,9000000-b.spent_microusd-b.held_microusd));
 end if;
 insert into gn_private.ai_reservations(id,job_id,owner_id,month_utc,state,max_cost_microusd,input_tokens,config_revision,pricing) values(p_request_id,j.id,j.owner_id,month,'reserved',p_max_cost_microusd,p_input_tokens,c.revision,c.settings);
 update gn_private.ai_months set held_microusd=held_microusd+p_max_cost_microusd where owner_id=j.owner_id and month_utc=month;
 return jsonb_build_object('status','reserved','reservationId',p_request_id,'maxCostMicrousd',p_max_cost_microusd,'model',c.settings->>'model','maxOutputTokens',c.settings->'maxOutputTokens','config',c.settings,'replayed',false);
end $$;

create function public.gn_ai_begin_dispatch(p_reservation_id uuid,p_run_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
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
 update gn_private.ai_reservations set state='inflight',dispatched_at=now() where id=r.id;
 update gn_private.ai_jobs set status='processing',updated_at=now() where id=j.id;
 return jsonb_build_object('authorized',true,'reservationId',r.id,'model',r.pricing->>'model','maxOutputTokens',r.pricing->'maxOutputTokens');
end $$;

create function public.gn_ai_settle(p_reservation_id uuid,p_outcome text,p_usage jsonb default null,p_actual_cost_microusd bigint default null,p_provider_response_id text default null) returns jsonb language plpgsql security invoker set search_path='' as $$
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
 if p_actual_cost_microusd>r.max_cost_microusd or exists(select 1 from gn_private.ai_months where owner_id=r.owner_id and month_utc=r.month_utc and spent_microusd+held_microusd>10000000) then update gn_private.ai_config set enabled=false,revision=revision+1,updated_at=now() where singleton;end if;
 return jsonb_build_object('status','settled','actualCostMicrousd',p_actual_cost_microusd,'replayed',false,'reviewRequired',was_uncertain or p_actual_cost_microusd>r.max_cost_microusd);
end $$;

create function public.gn_ai_finish(p_job_id uuid,p_run_id uuid,p_status text,p_result jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;
begin
 select * into j from gn_private.ai_jobs where id=p_job_id for update;
 if not found or j.run_id is distinct from p_run_id or j.status in('uncertain','applied','undone') then raise exception 'AI_JOB_UNAVAILABLE';end if;
 if p_status is null or p_status not in('proposed','noop','failed') or jsonb_typeof(p_result) is distinct from 'object' or length(p_result::text)>65536 or exists(select 1 from jsonb_object_keys(p_result) k where k not in('context','proposal','plan','summary','actions','sourceRefs','warnings','reason')) then raise exception 'AI_INVALID_RESULT';end if;
 if p_result ? 'proposal' and (jsonb_typeof(p_result->'proposal')<>'object' or (p_result->'proposal' ? 'actions' and (jsonb_typeof(p_result#>'{proposal,actions}')<>'array' or jsonb_array_length(p_result#>'{proposal,actions}')>20))) then raise exception 'AI_INVALID_RESULT';end if;
 if exists(select 1 from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight','uncertain')) then raise exception 'AI_USAGE_UNSETTLED';end if;
 update gn_private.ai_jobs set status=p_status,result=p_result,run_id=null,lease_until=null,updated_at=now() where id=j.id;
 return jsonb_build_object('status',p_status,'jobId',j.id);
end $$;

create function public.gn_ai_commit(p_job_id uuid,p_owner_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb,p_journal jsonb default null,p_reviewed boolean default false) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; b gn_private.ai_batches%rowtype; policy jsonb; c jsonb; old public.gn_entities%rowtype; journal jsonb:='[]'; supplied jsonb; result jsonb; day date; used integer; maximum integer; mode text; rev bigint;
begin
 select * into j from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id for update;if not found then raise exception 'AI_JOB_UNAVAILABLE';end if;
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into b from gn_private.ai_batches where job_id=j.id;
 if found then if b.operation_id<>p_operation_id or b.request_hash<>p_request_hash then raise exception 'AI_IDEMPOTENCY_CONFLICT';end if;select o.result||'{"replayed":true}'::jsonb into result from public.gn_operations o where owner_id=p_owner_id and operation_id=p_operation_id;return result;end if;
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

create function public.gn_ai_validation_snapshot(p_owner_id uuid,p_job_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) or not exists(select 1 from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select jsonb_build_object('ownerId',p_owner_id,'schemaVersion',1,'revision',coalesce((select revision from public.gn_workspace where owner_id=p_owner_id),0),'actionsUsedToday',coalesce((select sum(b.action_count) from gn_private.ai_batches b join gn_private.ai_jobs j on j.id=p_job_id where b.owner_id=p_owner_id and b.scope=j.scope and b.local_date=gn_private.ai_local_day(p_owner_id)),0),'serverTime',now(),'entities',coalesce(jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'scope',e.scope,'area',e.area,'version',e.version,'data',e.data,'deleted',e.deleted,'updatedAt',e.updated_at)),'[]'::jsonb)) into result from public.gn_entities e where e.owner_id=p_owner_id;
 return result;
end $$;

create function public.gn_ai_undo(p_job_id uuid,p_owner_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; b gn_private.ai_batches%rowtype; entry jsonb; c jsonb; old public.gn_entities%rowtype; result jsonb;
begin
 select * into j from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id for update;
 if not found or not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into b from gn_private.ai_batches where job_id=j.id for update;
 if not found or b.status='expired' or b.created_at<now()-interval '30 days' then raise exception 'AI_UNDO_EXPIRED';end if;
 if b.status='undone' then if b.undo_operation_id<>p_operation_id or b.undo_hash<>p_request_hash then raise exception 'AI_IDEMPOTENCY_CONFLICT';end if;select o.result||'{"replayed":true}'::jsonb into result from public.gn_operations o where owner_id=p_owner_id and operation_id=p_operation_id;return result;end if;
 if jsonb_array_length(p_changes)<>jsonb_array_length(b.journal) then raise exception 'AI_UNDO_MISMATCH';end if;
 for entry in select value from jsonb_array_elements(b.journal) loop
  select * into old from public.gn_entities where owner_id=p_owner_id and kind=entry->>'kind' and id=entry->>'id';
  if old.deleted or old.version<>(entry->>'afterVersion')::bigint or old.data is distinct from entry->'after' then raise exception 'AI_UNDO_CHANGED';end if;
  select value into c from jsonb_array_elements(p_changes) where value->>'kind'=entry->>'kind' and value->>'id'=entry->>'id';
  if c is null or c->>'scope'<>j.scope or (c->>'expectedVersion')::bigint<>old.version then raise exception 'AI_UNDO_MISMATCH';end if;
  if entry->'before'='null'::jsonb then
   if coalesce((c->>'deleted')::boolean,false)<>true or exists(select 1 from public.gn_links l where l.owner_id=p_owner_id and l.to_kind=old.kind and l.to_id=old.id and not exists(select 1 from jsonb_array_elements(b.journal) z where z->>'kind'=l.from_kind and z->>'id'=l.from_id)) then raise exception 'AI_UNDO_REFERENCED';end if;
  elsif coalesce((c->>'deleted')::boolean,false) or c->'data' is distinct from entry->'before' then raise exception 'AI_UNDO_MISMATCH';end if;
 end loop;
 perform set_config('gn.ai_suppress_events','on',true);
 result:=public.gn_commit(p_owner_id,p_operation_id,p_request_hash,p_base_revision,j.scope,p_changes,p_links,'[]','Desfazer ação interna de IA');
 perform set_config('gn.ai_suppress_events','off',true);
 update gn_private.ai_batches set status='undone',undo_operation_id=p_operation_id,undo_hash=p_request_hash where job_id=j.id;
 update gn_private.ai_jobs set status='undone',updated_at=now() where id=j.id;
 return result;
end $$;

create function public.gn_ai_detail(p_owner_id uuid,p_job_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select jsonb_build_object('id',j.id,'ownerId',j.owner_id,'scope',j.scope,'contextHash',j.context_hash,'status',j.status,'result',j.result,'journal',coalesce(b.journal,'[]'::jsonb),'batch',case when b.job_id is null then null else jsonb_build_object('operationId',b.operation_id,'requestHash',b.request_hash,'undoOperationId',b.undo_operation_id,'undoHash',b.undo_hash,'status',b.status,'appliedRevision',b.applied_revision) end,'createdAt',j.created_at,'expiresAt',j.created_at+interval '30 days') into result from gn_private.ai_jobs j left join gn_private.ai_batches b on b.job_id=j.id where j.id=p_job_id and j.owner_id=p_owner_id;
 if result is null then raise exception 'AI_JOB_UNAVAILABLE';end if;return result;
end $$;

create function public.gn_ai_status(p_owner_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c gn_private.ai_config%rowtype; b gn_private.ai_months%rowtype; jobs jsonb; month date:=date_trunc('month',now() at time zone 'UTC')::date;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into c from gn_private.ai_config where singleton;select * into b from gn_private.ai_months where owner_id=p_owner_id and month_utc=month;
 select coalesce(jsonb_agg(x order by created desc),'[]'::jsonb) into jobs from (select j.created_at created,jsonb_build_object('id',j.id,'scope',j.scope,'status',j.status,'createdAt',j.created_at,'summary',left(coalesce(j.result#>>'{proposal,summary}',j.result->>'summary',''),500),'actions',coalesce((select jsonb_agg(jsonb_build_object('id',a->>'id','type',a->>'type','title',a->>'title','reason',a->>'reason','taskId',a->>'taskId','projectId',a->>'projectId','plannedDate',a->>'plannedDate','plannedTime',a->>'plannedTime','priority',a->>'priority')) from jsonb_array_elements(coalesce(j.result#>'{proposal,actions}','[]'::jsonb)) a),'[]'::jsonb),'canApply',j.status='proposed' and j.result is not null and j.created_at>now()-interval '30 days','canUndo',coalesce(batch.status='applied' and batch.created_at>now()-interval '30 days',false)) x from gn_private.ai_jobs j left join gn_private.ai_batches batch on batch.job_id=j.id where j.owner_id=p_owner_id order by j.created_at desc limit 20) q;
 return jsonb_build_object('configured',c.settings ? 'model','enabled',c.enabled,'state',case when not(c.settings ? 'model') then 'unconfigured' when not c.enabled then 'disabled' when (c.settings->>'pricingExpiresAt')::timestamptz<=now() then 'pricing_expired' else 'ready' end,'month',to_char(month,'YYYY-MM'),'spentMicrousd',coalesce(b.spent_microusd,0),'reservedMicrousd',coalesce(b.held_microusd,0),'uncertainMicrousd',coalesce(b.uncertain_microusd,0),'admissionLimitMicrousd',9000000,'hardLimitMicrousd',10000000,'jobs',jobs);
end $$;

create function public.gn_ai_review_request(p_owner_id uuid,p_scope text,p_request_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if p_scope not in('pessoal','profissional') or p_request_id is null or not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 insert into gn_private.ai_buckets(owner_id,scope,first_seen,available_at,source_refs) values(p_owner_id,p_scope,now(),now(),'[]') on conflict(owner_id,scope) do update set available_at=now();
 perform public.gn_ai_tick();
 select jsonb_build_object('id',id,'status',status,'replayed',created_at<now()) into result from gn_private.ai_jobs where owner_id=p_owner_id and scope=p_scope and context_hash=gn_private.ai_context_hash(p_owner_id,p_scope);
 return coalesce(result,'{"status":"disabled"}'::jsonb);
end $$;
create function public.gn_ai_dismiss(p_owner_id uuid,p_job_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 update gn_private.ai_jobs set status='cancelled',updated_at=now() where id=p_job_id and owner_id=p_owner_id and status in('proposed','pending','budget_blocked','noop','failed') and not exists(select 1 from gn_private.ai_reservations r where r.job_id=p_job_id and r.state in('reserved','inflight','uncertain'));
 if not found then raise exception 'AI_JOB_NOT_DISMISSIBLE';end if;return '{"status":"cancelled"}'::jsonb;
end $$;

create function public.gn_ai_prune() returns jsonb language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 update gn_private.ai_jobs j set result=null,source_refs='[]' where j.created_at<now()-interval '30 days' and j.status in('proposed','applied','undone','noop','failed','cancelled') and (j.result is not null or j.source_refs<>'[]'::jsonb) and not exists(select 1 from gn_private.ai_reservations r where r.job_id=j.id and r.state in('reserved','inflight','uncertain'));get diagnostics n=row_count;
 update gn_private.ai_batches set journal='[]',status='expired' where created_at<now()-interval '30 days' and status<>'expired';
 delete from gn_private.ai_daily where local_date<(now() at time zone 'UTC')::date-32;
 return jsonb_build_object('pruned',n);
end $$;

do $$ declare p record;begin
 for p in select n.nspname,proc.proname,pg_get_function_identity_arguments(proc.oid) args from pg_proc proc join pg_namespace n on n.oid=proc.pronamespace where (n.nspname='public' and proc.proname like 'gn_ai_%') or (n.nspname='gn_private' and proc.proname like 'ai_%') loop
  execute format('revoke all on function %I.%I(%s) from public,anon,authenticated',p.nspname,p.proname,p.args);
  execute format('grant execute on function %I.%I(%s) to service_role',p.nspname,p.proname,p.args);
 end loop;
end $$;
revoke all on function gn_private.configure_ai(jsonb,boolean) from public,anon,authenticated,service_role;
