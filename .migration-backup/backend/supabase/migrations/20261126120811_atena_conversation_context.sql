-- Atena: durable authenticated conversation and explicit all-app read consent.
-- Manual additive migration: Supabase CLI execution was blocked by host policy.
-- No policy activation, autonomous-write expansion, budget change or external call.

create or replace function gn_private.ai_policy(p_owner uuid,p_scope text) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce((select jsonb_build_object(
 'enabled',coalesce(data#>>'{intelligence,enabled}','false')='true' and coalesce(data#>>array['intelligence','scopes',p_scope,'enabled'],'false')='true',
 'manualEnabled',coalesce(data#>>'{intelligence,enabled}','false')='true' and (coalesce(data#>>array['intelligence','scopes',p_scope,'enabled'],'false')='true' or coalesce(data#>>'{intelligence,contextAccess}','selected')='all_app'),
 'contextAccess',case when coalesce(data#>>'{intelligence,contextAccess}','selected')='all_app' then 'all_app' else 'selected' end,
 'mode',coalesce(data#>>array['intelligence','scopes',p_scope,'mode'],'preview'),
 'maxActionsPerDay',coalesce(data#>array['intelligence','scopes',p_scope,'maxActionsPerDay'],'1'::jsonb),
 'allowedSourceIds',coalesce(data#>array['intelligence','scopes',p_scope,'allowedSourceIds'],'[]'::jsonb),
 'allowFinanceContext',(coalesce(data#>>'{intelligence,contextAccess}','selected')='all_app' or coalesce(data#>>array['intelligence','scopes',p_scope,'allowFinanceContext'],'false')='true'),
 'allowHealthContext',p_scope='pessoal' and (coalesce(data#>>'{intelligence,contextAccess}','selected')='all_app' or coalesce(data#>>'{intelligence,scopes,pessoal,allowHealthContext}','false')='true'))
 from public.gn_entities where owner_id=p_owner and kind='runtime_preferences' and not deleted limit 1),
 '{"enabled":false,"manualEnabled":false,"contextAccess":"selected","mode":"preview","maxActionsPerDay":1,"allowedSourceIds":[],"allowFinanceContext":false,"allowHealthContext":false}'::jsonb)
$$;

create or replace function gn_private.ai_allowed(k text,id text,policy jsonb) returns boolean language sql immutable set search_path='' as $$
 select case when k='source' then coalesce(policy->>'contextAccess','selected')='all_app' or coalesce(policy->'allowedSourceIds','[]'::jsonb) ? id
 when k like 'finance_%' then coalesce(policy->>'allowFinanceContext','false')='true'
 when k in('health_checkin','health_factor') then coalesce(policy->>'allowHealthContext','false')='true'
 else k not like 'health_%' end
$$;

create or replace function gn_private.ai_conversation_ids(p_ids jsonb) returns boolean language sql immutable security invoker set search_path='' as $$
 select case when jsonb_typeof(p_ids)='array' then jsonb_array_length(p_ids)<=8
 and not exists(select 1 from jsonb_array_elements(p_ids) v where jsonb_typeof(v) is distinct from 'string' or v#>>'{}' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
 and (select count(distinct lower(value)) from jsonb_array_elements_text(p_ids))=jsonb_array_length(p_ids)
 else false end
$$;

create or replace function public.gn_ai_assist_begin(p_owner_id uuid,p_request_id uuid,p_request_hash text,p_run_id uuid,p_purpose text,p_scope text,p_source_refs jsonb,p_metadata jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;r gn_private.ai_reservations%rowtype;a jsonb;v jsonb;hash text;cfg gn_private.ai_config%rowtype;ref jsonb;retry_at timestamptz;recent_count integer;committed jsonb;allowed_kinds text[];
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 if p_request_id is null or p_run_id is null or p_scope is null or p_scope not in('pessoal','profissional') or p_purpose is null or p_purpose not in('form_assist','guided_plan') or p_request_hash is null or p_request_hash !~ '^[0-9a-f]{64}$'
 or jsonb_typeof(p_source_refs) is distinct from 'array' or jsonb_array_length(p_source_refs)>24 or jsonb_typeof(p_metadata) is distinct from 'object' or length(p_metadata::text)>6000
 or exists(select 1 from jsonb_object_keys(p_metadata)k where k not in('formInstanceId','formKind','trigger','committedOperationId','baseRevision','entityId','entityVersion','formReferences','committedEntity','previousJobIds')) then raise exception 'INVALID_REQUEST';end if;
 if coalesce(p_metadata->>'baseRevision','')!~ '^\d+$' then raise exception 'INVALID_REQUEST';end if;
 if p_metadata ? 'previousJobIds' and (p_purpose<>'guided_plan' or not gn_private.ai_conversation_ids(p_metadata->'previousJobIds')) then raise exception 'INVALID_REQUEST';end if;
 committed:=nullif(p_metadata->'committedEntity','null'::jsonb);
 if committed is not null and (p_purpose<>'form_assist' or p_metadata->>'trigger' is distinct from 'saved' or jsonb_typeof(committed) is distinct from 'object'
 or exists(select 1 from jsonb_object_keys(committed)k where k not in('kind','id','version')) or not(committed ?& array['kind','id','version'])
 or jsonb_typeof(committed->'kind') is distinct from 'string' or jsonb_typeof(committed->'id') is distinct from 'string'
 or committed->>'id' !~ '^[A-Za-z0-9][A-Za-z0-9_:.@/-]{0,159}$' or position('..' in committed->>'id')>0
 or jsonb_typeof(committed->'version') is distinct from 'number' or coalesce(committed->>'version','')!~ '^[1-9][0-9]{0,15}$' or (committed->>'version')::numeric>9007199254740991) then raise exception 'INVALID_REQUEST';end if;

 insert into public.gn_workspace(owner_id) values(p_owner_id) on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner_id for update;
 select * into j from gn_private.ai_jobs where owner_id=p_owner_id and (manual_request_id=p_request_id or assistance_request_ids ? p_request_id::text) for update;
 if found then
  if j.assistance_hash is distinct from p_request_hash or j.scope<>p_scope or j.purpose<>p_purpose then raise exception 'IDEMPOTENCY_CONFLICT';end if;
 else
  select * into j from gn_private.ai_jobs where owner_id=p_owner_id and scope=p_scope and purpose=p_purpose and assistance_hash=p_request_hash and assistance_expires_at>now() and gn_private.assistance_config_matches(id) order by created_at desc limit 1 for update;
 end if;
 if j.id is not null then
  if not(j.assistance_request_ids ? p_request_id::text) then
   if jsonb_array_length(j.assistance_request_ids)>=100 then return jsonb_build_object('status','rate_limited','requestHash',p_request_hash,'rateLimitReason','cache_alias_limit','retryAfterSeconds',greatest(1,ceil(extract(epoch from j.assistance_expires_at-clock_timestamp()))::integer));end if;
   update gn_private.ai_jobs set assistance_request_ids=assistance_request_ids||jsonb_build_array(p_request_id::text) where id=j.id;
  end if;
  if j.status in('claimed','processing','validating') and j.lease_until<=now() then
   for r in select * from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight') loop perform public.gn_ai_settle(r.id,case when r.state='reserved' then 'not_sent' else 'uncertain' end);end loop;
   update gn_private.ai_jobs set status=case when exists(select 1 from gn_private.ai_reservations where job_id=j.id and state='uncertain') then 'uncertain' else 'failed' end,run_id=null,lease_until=null where id=j.id;
  end if;
  v:=public.gn_ai_assist_detail(p_owner_id,j.id);return jsonb_build_object('status',case when v->>'status'='claimed' then 'pending' else v->>'status' end,'requestHash',p_request_hash,'job',jsonb_build_object('id',j.id,'ownerId',p_owner_id,'purpose',p_purpose,'scope',p_scope),'context',v->'context','proposal',v->'proposal','replayed',true);
 end if;
 a:=gn_private.automation_state(p_owner_id);
 if gn_private.ai_policy(p_owner_id,p_scope)->>(case when p_purpose='guided_plan' then 'manualEnabled' else 'enabled' end) is distinct from 'true' or (p_purpose='form_assist' and a#>>array['scopes',p_scope,'available'] is distinct from 'true') or (p_purpose='guided_plan' and a->>'manualEvaluationAllowed' is distinct from 'true') then return jsonb_build_object('status',case when a->>'reason'='budget_exhausted' then 'budget_blocked' else 'disabled' end,'requestHash',p_request_hash);end if;
 -- Workspace lock above serializes admission across both purposes and scopes.
 -- No lifetime form quota or calendar-day quota: the budget remains authoritative.
 select max(lease_until) into retry_at from gn_private.ai_jobs where owner_id=p_owner_id and purpose<>'background' and status in('claimed','processing','validating') and lease_until>clock_timestamp();
 if retry_at is not null then return jsonb_build_object('status','rate_limited','requestHash',p_request_hash,'rateLimitReason','in_progress','retryAfterSeconds',greatest(1,ceil(extract(epoch from retry_at-clock_timestamp()))::integer));end if;
 select max(created_at)+interval '10 seconds' into retry_at from gn_private.ai_jobs where owner_id=p_owner_id and purpose<>'background' and created_at>clock_timestamp()-interval '10 seconds';
 if retry_at>clock_timestamp() then return jsonb_build_object('status','rate_limited','requestHash',p_request_hash,'rateLimitReason','cooldown','retryAfterSeconds',greatest(1,ceil(extract(epoch from retry_at-clock_timestamp()))::integer));end if;
 -- Only real dispatches consume the rolling anti-loop allowance. Cache aliases,
 -- unsent failures and released preflight reservations do not consume a slot.
 select count(*),min(dispatched_at)+interval '1 hour' into recent_count,retry_at from (
  select reservation_row.dispatched_at from gn_private.ai_reservations reservation_row join gn_private.ai_jobs q on q.id=reservation_row.job_id
  where reservation_row.owner_id=p_owner_id and q.purpose<>'background' and reservation_row.dispatched_at>clock_timestamp()-interval '1 hour'
  order by reservation_row.dispatched_at desc limit 60
 ) recent;
 if recent_count>=60 then return jsonb_build_object('status','rate_limited','requestHash',p_request_hash,'rateLimitReason','hourly_limit','retryAfterSeconds',greatest(1,ceil(extract(epoch from retry_at-clock_timestamp()))::integer));end if;
 -- Form references validate only identity/version of declared inputs. They do
 -- not authorize or expose historical financial/health content to the provider.
 if jsonb_typeof(coalesce(p_metadata->'formReferences','[]'::jsonb)) is distinct from 'array' or jsonb_array_length(coalesce(p_metadata->'formReferences','[]'::jsonb))>12 or p_purpose<>'form_assist' and coalesce(p_metadata->'formReferences','[]'::jsonb)<>'[]'::jsonb then raise exception 'INVALID_REQUEST';end if;
 for ref in select value from jsonb_array_elements(coalesce(p_metadata->'formReferences','[]'::jsonb)) loop
  if jsonb_typeof(ref) is distinct from 'object' or exists(select 1 from jsonb_object_keys(ref)k where k not in('kind','id','version')) or (ref->>'kind' not in('finance_account','finance_category','finance_obligation','finance_budget','health_checkin','health_factor','source','routine_occurrence','followup') and ref is distinct from committed) or coalesce(ref->>'version','')!~ '^\d+$' or not exists(select 1 from public.gn_entities e where e.owner_id=p_owner_id and e.scope=p_scope and not e.deleted and e.kind=ref->>'kind' and e.id=ref->>'id' and e.version=(ref->>'version')::bigint and (e.kind<>'source' or coalesce(e.data->>'containsHealthData','false')<>'true' and coalesce(e.data->>'sensitivity','') not in('health','medical'))) then raise exception 'STALE_REFERENCE';end if;
 end loop;
 if (p_metadata->>'baseRevision')::bigint<>(select revision from public.gn_workspace where owner_id=p_owner_id) then raise exception 'STALE_CONTEXT';end if;
 if p_metadata->>'trigger'='saved' then
  if p_purpose<>'form_assist' then raise exception 'INVALID_REQUEST';end if;
  if committed is null then committed:=jsonb_build_object('kind',case p_metadata->>'formKind' when 'health_task' then 'task' when 'study_session' then 'study_log' else p_metadata->>'formKind' end,'id',p_metadata->>'entityId','version',p_metadata->'entityVersion');end if;
  allowed_kinds:=case p_metadata->>'formKind'
   when 'health_task' then array['task'] when 'study_session' then array['study_log'] when 'project_references' then array['project','source'] when 'checklist' then array['task']
   when 'study_schedule' then array['study_schedule','study_plan','active_focus'] when 'finance_obligation' then array['finance_obligation','finance_series']
   when 'finance_settlement' then array['finance_operation','finance_transaction','finance_obligation'] when 'finance_transfer' then array['finance_operation','finance_transaction']
   when 'source_document' then array['source'] when 'postpone' then array['followup','routine_occurrence']
   when 'task' then array['task'] when 'project' then array['project'] when 'project_section' then array['project_section'] when 'project_relation' then array['project_relation']
   when 'followup' then array['followup'] when 'milestone' then array['milestone'] when 'study_subject' then array['study_subject'] when 'study_material' then array['study_material']
   when 'study_review' then array['study_review'] when 'study_program' then array['study_program'] when 'finance_account' then array['finance_account'] when 'finance_category' then array['finance_category']
   when 'finance_budget' then array['finance_budget'] when 'routine' then array['routine'] when 'health_checkin' then array['health_checkin'] when 'health_factor' then array['health_factor']
   when 'source' then array['source'] when 'day_context' then array['day_context'] else array[]::text[] end;
  if committed->>'kind' is null or not(committed->>'kind'=any(allowed_kinds)) or not exists(
   select 1 from public.gn_operations o cross join lateral jsonb_array_elements(o.result->'entities')receipt_row
   join public.gn_entities current_row on current_row.owner_id=o.owner_id and current_row.kind=receipt_row->>'kind' and current_row.id=receipt_row->>'id'
   where o.owner_id=p_owner_id and o.operation_id=p_metadata->>'committedOperationId' and current_row.scope=p_scope and not current_row.deleted
   and receipt_row->>'scope'=p_scope and coalesce(receipt_row->>'deleted','false')='false'
   and receipt_row->>'kind'=committed->>'kind' and receipt_row->>'id'=committed->>'id' and receipt_row->>'version'=committed->>'version'
   and current_row.version::text=committed->>'version' and (o.result->>'revision')::bigint<=(p_metadata->>'baseRevision')::bigint
  ) then raise exception 'STALE_CONTEXT';end if;
 end if;
 for ref in select value from jsonb_array_elements(p_source_refs) loop
  if jsonb_typeof(ref) is distinct from 'object' or exists(select 1 from jsonb_object_keys(ref)k where k not in('kind','id','version')) or coalesce(ref->>'version','')!~ '^\d+$' or not exists(select 1 from public.gn_entities e where e.owner_id=p_owner_id and e.scope=p_scope and not e.deleted and e.kind=ref->>'kind' and e.id=ref->>'id' and e.version=(ref->>'version')::bigint and gn_private.ai_allowed(e.kind,e.id,gn_private.ai_policy(p_owner_id,p_scope))) then raise exception 'STALE_REFERENCE';end if;
 end loop;
 hash:=gn_private.ai_context_hash(p_owner_id,p_scope);select * into cfg from gn_private.ai_config where singleton;
 insert into gn_private.ai_jobs(owner_id,scope,context_hash,trigger_type,source_refs,status,run_id,lease_until,attempts,manual_request_id,manual_requested_at,purpose,assistance_hash,assistance_metadata,assistance_expires_at,assistance_config_revision,assistance_request_ids)
 values(p_owner_id,p_scope,hash,'event',p_source_refs,'claimed',p_run_id,clock_timestamp()+interval '150 seconds',1,p_request_id,clock_timestamp(),p_purpose,p_request_hash,p_metadata,clock_timestamp()+interval '5 minutes',cfg.revision,jsonb_build_array(p_request_id::text)) returning * into j;
 return jsonb_build_object('status','claimed','requestHash',p_request_hash,'job',jsonb_build_object('id',j.id,'ownerId',p_owner_id,'purpose',p_purpose,'scope',p_scope),'config',cfg.settings);
end $$;

create or replace function gn_private.ai_job_guard(p_job uuid,p_run uuid,p_check_context boolean default true) returns gn_private.ai_jobs language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;
begin
 select * into j from gn_private.ai_jobs where id=p_job for update;
 if not found or j.run_id is distinct from p_run or j.lease_until<=now() or j.lease_until is null then raise exception 'AI_LEASE_EXPIRED';end if;
 if not exists(select 1 from public.gn_allowed_owner where user_id=j.owner_id and active) or not exists(select 1 from gn_private.ai_config where singleton and enabled and (settings->>'pricingExpiresAt')::timestamptz>now()) or gn_private.ai_policy(j.owner_id,j.scope)->>(case when j.purpose='guided_plan' then 'manualEnabled' else 'enabled' end) is distinct from 'true' then raise exception 'AI_DISABLED';end if;
 if j.purpose<>'background' and j.assistance_expires_at<=now() then raise exception 'AI_CONTEXT_CHANGED';end if;
 if p_check_context and j.context_hash<>gn_private.ai_context_hash(j.owner_id,j.scope) then raise exception 'AI_CONTEXT_CHANGED';end if;
 return j;
end $$;

create or replace function public.gn_ai_assist_apply(p_owner_id uuid,p_job_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_selected_item_ids jsonb,p_changes jsonb,p_links jsonb,p_journal jsonb,p_action_count integer) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;b gn_private.ai_batches%rowtype;n jsonb;c jsonb;ref jsonb;wanted jsonb;v_journal jsonb:='[]';result jsonb;selection text;expected_operation text;project text;section text;subject text;area text;entity_id text;kind text;selected_id text;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 -- All reviewed operations acquire workspace before job, matching begin/replay.
 insert into public.gn_workspace(owner_id)values(p_owner_id)on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner_id for update;
 select * into j from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id and purpose='guided_plan' for update;if not found then raise exception 'REVIEW_REQUIRED';end if;
 select * into b from gn_private.ai_batches where job_id=j.id;
 if found then
  if b.status='undone' then raise exception 'REVIEW_REQUIRED';end if;
  if b.operation_id is distinct from p_operation_id or b.request_hash is distinct from p_request_hash then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  select o.result||'{"replayed":true}'::jsonb into result from public.gn_operations o where o.owner_id=p_owner_id and o.operation_id=p_operation_id;return result;
 end if;
 if jsonb_typeof(p_selected_item_ids) is distinct from 'array' or p_action_count is null or p_action_count not between 1 and 8 or jsonb_array_length(p_selected_item_ids)<>p_action_count or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)<>p_action_count or (select count(distinct value) from jsonb_array_elements_text(p_selected_item_ids))<>p_action_count or exists(select 1 from jsonb_array_elements_text(p_selected_item_ids) i where i !~ '^[A-Za-z][A-Za-z0-9_-]{0,29}$') then raise exception 'INVALID_SELECTION';end if;
 select '['||string_agg(to_jsonb(i)::text,',' order by i)||']' into selection from jsonb_array_elements_text(p_selected_item_ids)i;
 expected_operation:='atena-review:'||j.id::text||':'||left(encode(sha256(convert_to(selection,'UTF8')),'hex'),20);
 if p_operation_id is distinct from expected_operation then raise exception 'IDEMPOTENCY_CONFLICT';end if;
 if j.status<>'proposed' or j.assistance_expires_at<=now() or not gn_private.assistance_config_matches(j.id) or j.result is null or exists(select 1 from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight','uncertain')) then raise exception 'REVIEW_REQUIRED';end if;
 if j.context_hash<>gn_private.ai_context_hash(p_owner_id,j.scope) or gn_private.ai_policy(p_owner_id,j.scope)->>'manualEnabled' is distinct from 'true' then raise exception 'STALE_CONTEXT';end if;
 if j.result#>>'{context,today}' is distinct from gn_private.ai_local_day(p_owner_id)::text or (j.result#>>'{context,guard,expiresAt}')::numeric<=extract(epoch from clock_timestamp())*1000 then raise exception 'STALE_CONTEXT';end if;
 for ref in select value from jsonb_array_elements(j.source_refs) loop
  if not exists(select 1 from public.gn_entities e where e.owner_id=p_owner_id and e.scope=j.scope and e.kind=ref->>'kind' and e.id=ref->>'id' and e.version=(ref->>'version')::bigint and not e.deleted and gn_private.ai_allowed(e.kind,e.id,gn_private.ai_policy(p_owner_id,j.scope))) then raise exception 'STALE_REFERENCE';end if;
 end loop;
 for selected_id in select value from jsonb_array_elements_text(p_selected_item_ids) order by value loop
  select value into n from jsonb_array_elements(j.result#>'{proposal,plan}') where value->>'id'=selected_id;
  if not found then raise exception 'INVALID_SELECTION';end if;kind:=n->>'kind';
  if kind not in('project','project_section','task','study_subject') or not(j.result#>'{context,allowedKinds}' ? kind) or kind='study_subject' and j.scope<>'pessoal' then raise exception 'FORBIDDEN_ACTION';end if;
  entity_id:='atena:'||j.id::text||':'||selected_id;
  select value into c from jsonb_array_elements(p_changes) where value->>'id'=entity_id and value->>'kind'=kind;
  if not found or c->'expectedVersion' is distinct from 'null'::jsonb or c->>'scope' is distinct from j.scope or coalesce((c->>'deleted')::boolean,false) or exists(select 1 from public.gn_entities where owner_id=p_owner_id and id=entity_id) then raise exception 'FORBIDDEN_ACTION';end if;
  project:=gn_private.assistance_resolve(j.id,n->'project','project',p_selected_item_ids);section:=gn_private.assistance_resolve(j.id,n->'section','project_section',p_selected_item_ids);subject:=gn_private.assistance_resolve(j.id,n->'subject','study_subject',p_selected_item_ids);
  area:=case when j.scope='profissional' then 'profissional' when kind='study_subject' then 'estudos' else 'pessoal' end;
  wanted:=jsonb_build_object('id',entity_id,'area',area,'atena',jsonb_build_object('jobId',j.id,'proposalId',selected_id,'reviewed',true));
  if kind='project' then wanted:=wanted||jsonb_build_object('name',n->>'name','goal',n->>'goal','criteria',coalesce(n->>'criteria',''),'description',coalesce(n->>'description',''),'lifecycle','planejado');
  elsif kind='project_section' then wanted:=wanted||jsonb_build_object('name',n->>'name','project',project);
  elsif kind='study_subject' then wanted:=wanted||jsonb_build_object('name',n->>'name','goal',coalesce(n->>'goal',''),'projectIds',case when project='' then '[]'::jsonb else jsonb_build_array(project) end);
  else wanted:=wanted||jsonb_build_object('title',n->>'name','description',coalesce(n->>'description',''),'status',case when project='' then 'inbox' else 'a_fazer' end,'priority','normal','prioritySource','atena','done',false,'project',project,'section',section,'studySubjectId',subject,'date','','dueType','meta','plannedDate','','plannedTime','','dependsOn','[]'::jsonb,'checklist','[]'::jsonb);end if;
  if c->'data' is distinct from wanted or c->>'area' is distinct from area then raise exception 'FORBIDDEN_ACTION';end if;
  v_journal:=v_journal||jsonb_build_array(jsonb_build_object('kind',kind,'id',entity_id,'before',null,'after',wanted,'afterVersion',1));
 end loop;
 perform set_config('gn.ai_suppress_events','on',true);
 result:=public.gn_commit(p_owner_id,p_operation_id,p_request_hash,p_base_revision,j.scope,p_changes,p_links,'[]','Plano da Atena revisado pelo proprietário.');
 perform set_config('gn.ai_suppress_events','off',true);
 -- Explicit reviewed work has its own eight-item cap; it does not consume autonomous daily actions.
 insert into gn_private.ai_batches(job_id,owner_id,scope,operation_id,request_hash,journal,applied_revision,local_date,action_count)values(j.id,p_owner_id,j.scope,p_operation_id,p_request_hash,v_journal,(result->>'revision')::bigint,gn_private.ai_local_day(p_owner_id),0);
 update gn_private.ai_jobs set status='applied',updated_at=now() where id=j.id;
 return result||jsonb_build_object('jobId',j.id);
end $$;

create or replace function public.gn_ai_assist_finish(p_owner_id uuid,p_job_id uuid,p_run_id uuid,p_status text,p_context jsonb,p_proposal jsonb,p_code text default '') returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;value jsonb;option_row jsonb;target_ref jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into j from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id and purpose<>'background' for update;
 if not found or p_status is null or p_status not in('proposed','noop','failed') or coalesce(p_code,'')!~ '^[A-Z0-9_]{0,64}$' then raise exception 'INVALID_REQUEST';end if;
 value:=case when p_status='failed' then jsonb_build_object('reason',p_code) else jsonb_build_object('context',p_context,'proposal',p_proposal) end;
 if j.status=p_status and j.result=value then return jsonb_build_object('status',j.status,'replayed',true);end if;
 if j.run_id is distinct from p_run_id or j.lease_until<=now() or j.status not in('claimed','processing','validating') or exists(select 1 from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight','uncertain')) then raise exception 'AI_JOB_UNAVAILABLE';end if;
 if p_status<>'failed' then
  if j.assistance_expires_at<=now() or jsonb_typeof(p_context) is distinct from 'object' or jsonb_typeof(p_proposal) is distinct from 'object' or length(value::text)>48000 or p_proposal->>'purpose' is distinct from j.purpose or not exists(select 1 from gn_private.ai_reservations where job_id=j.id and state='settled' and inference_state='confirmed' and not review_required) then raise exception 'INVALID_PROPOSAL';end if;
  if exists(select 1 from jsonb_object_keys(p_context)k where k not in('version','purpose','scope','today','form','requestedFields','allowedKinds','guard','conversation')) or p_context->>'version' is distinct from '1' or p_context->>'purpose' is distinct from j.purpose or p_context->>'scope' is distinct from j.scope or p_context#>>'{guard,ownerId}' is distinct from p_owner_id::text or p_context#>'{guard,refs}' is distinct from j.source_refs or exists(select 1 from jsonb_object_keys(p_context->'guard')k where k not in('ownerId','revision','expiresAt','policyHash','requestHash','inputHash','refs','formRefs','committedEntity','continuationOptions')) or coalesce(p_context#>>'{guard,policyHash}','')!~ '^[0-9a-f]{64}$' or coalesce(p_context#>>'{guard,requestHash}','')!~ '^[0-9a-f]{64}$' or coalesce(p_context#>>'{guard,inputHash}','')!~ '^[0-9a-f]{64}$' then raise exception 'INVALID_CONTEXT';end if;
  if p_context->'form'<>'null'::jsonb and (exists(select 1 from jsonb_object_keys(p_context->'form')k where k not in('kind','instanceId','entityId','entityVersion','metadata')) or exists(select 1 from jsonb_object_keys(p_context#>'{form,metadata}')k where k not in('project','section','studySubjectId','projectIds','subject','categoryId','direction','kind','task','category','obligation','account','from','to','source','originKind','originId','type','sourceIds'))) then raise exception 'INVALID_CONTEXT';end if;
  -- Only directed conversation retains a bounded request, never arbitrary form fields.
  if p_context ? 'conversation' then
   if j.purpose<>'guided_plan' or jsonb_typeof(p_context->'conversation') is distinct from 'object'
   or not(p_context->'conversation' ?& array['request','previousJobIds','accessHash'])
   or exists(select 1 from jsonb_object_keys(p_context->'conversation')k where k not in('request','previousJobIds','accessHash'))
   or jsonb_typeof(p_context#>'{conversation,request}') is distinct from 'string' or length(p_context#>>'{conversation,request}')>2000
   or not gn_private.ai_conversation_ids(p_context#>'{conversation,previousJobIds}')
   or p_context#>'{conversation,previousJobIds}' is distinct from coalesce(j.assistance_metadata->'previousJobIds','[]'::jsonb)
   or jsonb_typeof(p_context#>'{conversation,accessHash}') is distinct from 'string' or coalesce(p_context#>>'{conversation,accessHash}','')!~ '^[0-9a-f]{64}$'
   then raise exception 'INVALID_CONTEXT';end if;
  end if;
  if coalesce(p_context#>'{guard,formRefs}','[]'::jsonb) is distinct from coalesce(j.assistance_metadata->'formReferences','[]'::jsonb) then raise exception 'INVALID_CONTEXT';end if;
  if nullif(p_context#>'{guard,committedEntity}','null'::jsonb) is distinct from nullif(j.assistance_metadata->'committedEntity','null'::jsonb) then raise exception 'INVALID_CONTEXT';end if;
  if jsonb_typeof(coalesce(p_context#>'{guard,continuationOptions}','[]'::jsonb)) is distinct from 'array' or jsonb_array_length(coalesce(p_context#>'{guard,continuationOptions}','[]'::jsonb))>8 then raise exception 'INVALID_CONTEXT';end if;
  for option_row in select jsonb_array_elements(coalesce(p_context#>'{guard,continuationOptions}','[]'::jsonb)) loop
   target_ref:=option_row->'target';
   if jsonb_typeof(option_row) is distinct from 'object' or not(option_row ?& array['intent','target']) or exists(select 1 from jsonb_object_keys(option_row)k where k not in('intent','target'))
   or jsonb_typeof(option_row->'intent') is distinct from 'string' or not exists(select 1 from jsonb_each('{"open_project":["project"],"create_section":["project"],"create_task":["project","project_section","study_subject"],"link_study_subject":["task","project"],"open_studies":["study_subject"],"add_reference":["project","task","study_subject"],"open_routine":["routine"],"open_source":["source"],"categorize_obligation":["finance_obligation"],"edit_project":["project"],"create_milestone":["project"],"review_project_relations":["project"],"create_study_schedule":["study_subject"],"add_study_material":["study_subject"],"schedule_study_review":["study_subject","study_log","study_material"],"open_task":["task"],"review_checklist":["task"],"review_followup":["followup"],"review_day_plan":["day_context"],"open_finance_account":["finance_account"],"review_finance_budget":["finance_budget","finance_category","finance_account","finance_obligation","finance_operation","finance_transaction"],"create_finance_obligation":["finance_account","finance_category","finance_budget"],"open_finance_obligation":["finance_obligation"],"review_routine":["routine","routine_occurrence"],"open_health_history":["health_checkin","health_factor"],"create_health_checkin":["health_factor"],"review_source_document":["source"],"link_source_project":["source"]}'::jsonb) allowed where allowed.key=option_row->>'intent' and allowed.value ? (target_ref->>'kind'))
   or jsonb_typeof(target_ref) is distinct from 'object' or not(target_ref ?& array['kind','id','version']) or exists(select 1 from jsonb_object_keys(target_ref)k where k not in('kind','id','version'))
   or jsonb_typeof(target_ref->'version') is distinct from 'number' or coalesce(target_ref->>'version','')!~ '^[1-9][0-9]{0,15}$'
   or not exists(select 1 from public.gn_entities e where e.owner_id=p_owner_id and e.scope=j.scope and not e.deleted and e.kind=target_ref->>'kind' and e.id=target_ref->>'id' and e.version::text=target_ref->>'version') then raise exception 'INVALID_CONTEXT';end if;
  end loop;

  if p_context ? 'request' or p_context#>'{input,request}' is not null or p_context#>'{input,form,fields}' is not null or p_context#>'{guard,request}' is not null or p_context#>'{guard,inputFingerprint}' is not null or p_context#>'{guard,requestFingerprint}' is not null then raise exception 'INVALID_CONTEXT';end if;
 end if;
 update gn_private.ai_jobs set status=p_status,result=value,run_id=null,lease_until=null,updated_at=now() where id=j.id;
 return jsonb_build_object('status',p_status,'replayed',false);
end $$;

create or replace function public.gn_ai_assist_detail(p_owner_id uuid,p_job_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;r gn_private.ai_reservations%rowtype;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) or not exists(select 1 from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id and purpose<>'background') then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into j from gn_private.ai_jobs where id=p_job_id for update;
 -- A status read can reconcile an expired assistance lease without sending another inference.
 if j.status in('claimed','processing','validating') and j.lease_until<=now() then
  for r in select * from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight') loop perform public.gn_ai_settle(r.id,case when r.state='reserved' then 'not_sent' else 'uncertain' end);end loop;
  update gn_private.ai_jobs set status=case when exists(select 1 from gn_private.ai_reservations where job_id=j.id and state='uncertain') then 'uncertain' else 'failed' end,run_id=null,lease_until=null where id=j.id;
 end if;
 -- Proposal TTL still hides apply/read content; guided conversation survives for 30 days.
 update gn_private.ai_jobs set result=null where id=p_job_id and ((purpose<>'guided_plan' and assistance_expires_at<=now()) or (purpose='guided_plan' and created_at<=now()-interval '30 days')) and status not in('processing','validating','uncertain');
 return gn_private.assistance_view(p_job_id);
end $$;

create or replace function public.gn_ai_assist_dismiss(p_owner_id uuid,p_job_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into j from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id and purpose<>'background' for update;if not found then raise exception 'NOT_FOUND';end if;
 if j.status='cancelled' then return '{"status":"cancelled","replayed":true}'::jsonb;end if;
 if j.status not in('proposed','pending','noop','budget_blocked','failed') then raise exception 'JOB_NOT_DISMISSIBLE';end if;
 update gn_private.ai_jobs set status='cancelled',result=case when purpose='guided_plan' and created_at>now()-interval '30 days' then result else null end,run_id=null,lease_until=null,updated_at=now() where id=j.id;
 return '{"status":"cancelled","replayed":false}'::jsonb;
end $$;

create or replace function public.gn_ai_prune() returns jsonb language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 update gn_private.ai_jobs set result=null where purpose='form_assist' and assistance_expires_at<=now() and result is not null and status not in('processing','validating','uncertain');
 update gn_private.ai_jobs j set result=null,source_refs='[]' where j.created_at<now()-interval '30 days' and j.status in('proposed','applied','undone','noop','failed','cancelled') and (j.result is not null or j.source_refs<>'[]'::jsonb) and not exists(select 1 from gn_private.ai_reservations r where r.job_id=j.id and r.state in('reserved','inflight','uncertain'));get diagnostics n=row_count;
 update gn_private.ai_batches set journal='[]',status='expired' where created_at<now()-interval '30 days' and status<>'expired';
 delete from gn_private.ai_daily where local_date<(now() at time zone 'UTC')::date-32;
 return jsonb_build_object('pruned',n);
end $$;

create or replace function public.gn_ai_conversation_history(p_owner_id uuid,p_job_ids jsonb default null) returns jsonb language plpgsql security invoker set search_path='' as $$
declare turns jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 if p_job_ids is not null and not gn_private.ai_conversation_ids(p_job_ids) then raise exception 'INVALID_REQUEST';end if;
 select coalesce(jsonb_agg(row_to_json(rows)::jsonb order by rows."createdAt" desc,rows.id),'[]'::jsonb) into turns from (
  select j.id,j.owner_id as "ownerId",j.scope,j.purpose,j.status,j.created_at as "createdAt",j.result->'context' as context,j.result->'proposal' as proposal
  from gn_private.ai_jobs j where j.owner_id=p_owner_id and j.purpose='guided_plan' and j.status in('proposed','noop','applied','undone','cancelled')
  and j.created_at>now()-interval '30 days' and jsonb_typeof(j.result->'context')='object' and jsonb_typeof(j.result->'proposal')='object'
  and (p_job_ids is null or exists(select 1 from jsonb_array_elements_text(p_job_ids) requested where requested::uuid=j.id))
  order by j.created_at desc,j.id limit 120
 ) rows;
 return jsonb_build_object('turns',turns);
end $$;

revoke all on function gn_private.ai_conversation_ids(jsonb) from public,anon,authenticated;
grant execute on function gn_private.ai_conversation_ids(jsonb) to service_role;
revoke all on function public.gn_ai_conversation_history(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.gn_ai_conversation_history(uuid,jsonb) to service_role;
