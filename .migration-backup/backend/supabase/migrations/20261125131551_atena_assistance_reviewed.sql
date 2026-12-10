-- ATENA assistance: ephemeral draft stays in Edge memory; only hashes, descriptors and bounded result persist.
alter table gn_private.ai_jobs add column purpose text not null default 'background' check(purpose in('background','form_assist','guided_plan'));
alter table gn_private.ai_jobs add column assistance_hash text check(assistance_hash~'^[0-9a-f]{64}$');
alter table gn_private.ai_jobs add column assistance_metadata jsonb;
alter table gn_private.ai_jobs add column assistance_expires_at timestamptz;
alter table gn_private.ai_jobs add column assistance_config_revision bigint;
alter table gn_private.ai_jobs add column assistance_request_ids jsonb not null default '[]' check(jsonb_typeof(assistance_request_ids)='array' and jsonb_array_length(assistance_request_ids)<=100);
create index ai_assistance_cache on gn_private.ai_jobs(owner_id,scope,purpose,assistance_hash,created_at) where purpose<>'background';

create function gn_private.assistance_config_matches(p_job uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select r.pricing=c.settings from gn_private.ai_reservations r where r.job_id=j.id order by r.created_at desc limit 1),j.assistance_config_revision=c.revision) from gn_private.ai_jobs j cross join gn_private.ai_config c where j.id=p_job and c.singleton
$$;

create function gn_private.assistance_view(p_job uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',j.id,'ownerId',j.owner_id,'scope',j.scope,'purpose',j.purpose,'status',case when (j.assistance_expires_at<=now() or not gn_private.assistance_config_matches(j.id)) and j.status in('proposed','noop') then 'cancelled' else j.status end,'requestHash',j.assistance_hash,
 'context',case when j.assistance_expires_at>now() and gn_private.assistance_config_matches(j.id) then j.result->'context' else null end,'proposal',case when j.assistance_expires_at>now() and gn_private.assistance_config_matches(j.id) then j.result->'proposal' else null end,
 'receipt',(select jsonb_build_object('operationId',b.operation_id,'revision',b.applied_revision,'replayed',true) from gn_private.ai_batches b where b.job_id=j.id and b.status='applied'),
 'journal',coalesce((select journal from gn_private.ai_batches where job_id=j.id),'[]'::jsonb),
 'batch',(select jsonb_build_object('status',b.status,'operationId',b.operation_id,'requestHash',b.request_hash,'appliedRevision',b.applied_revision,'undoOperationId',b.undo_operation_id,'undoHash',b.undo_hash) from gn_private.ai_batches b where b.job_id=j.id),
 'undoReceipt',(select o.result||'{"replayed":true}'::jsonb from gn_private.ai_batches b join public.gn_operations o on o.owner_id=b.owner_id and o.operation_id=b.undo_operation_id where b.job_id=j.id and b.status='undone')) from gn_private.ai_jobs j where j.id=p_job and j.purpose<>'background'
$$;

create function public.gn_ai_assist_detail(p_owner_id uuid,p_job_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;r gn_private.ai_reservations%rowtype;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) or not exists(select 1 from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id and purpose<>'background') then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into j from gn_private.ai_jobs where id=p_job_id for update;
 -- A status read can reconcile an expired assistance lease without sending another inference.
 if j.status in('claimed','processing','validating') and j.lease_until<=now() then
  for r in select * from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight') loop perform public.gn_ai_settle(r.id,case when r.state='reserved' then 'not_sent' else 'uncertain' end);end loop;
  update gn_private.ai_jobs set status=case when exists(select 1 from gn_private.ai_reservations where job_id=j.id and state='uncertain') then 'uncertain' else 'failed' end,run_id=null,lease_until=null where id=j.id;
 end if;
 -- Expiry hides and removes cached content; cost records and receipts survive.
 update gn_private.ai_jobs set result=null where id=p_job_id and assistance_expires_at<=now() and status not in('processing','validating','uncertain');
 return gn_private.assistance_view(p_job_id);
end $$;

create function public.gn_ai_assist_begin(p_owner_id uuid,p_request_id uuid,p_request_hash text,p_run_id uuid,p_purpose text,p_scope text,p_source_refs jsonb,p_metadata jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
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
  v:=public.gn_ai_assist_detail(p_owner_id,j.id);return jsonb_build_object('status',v->'status','requestHash',p_request_hash,'job',jsonb_build_object('id',j.id,'ownerId',p_owner_id,'purpose',p_purpose,'scope',p_scope),'context',v->'context','proposal',v->'proposal','replayed',true);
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

create function public.gn_ai_assist_finish(p_owner_id uuid,p_job_id uuid,p_run_id uuid,p_status text,p_context jsonb,p_proposal jsonb,p_code text default '') returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;value jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into j from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id and purpose<>'background' for update;
 if not found or p_status is null or p_status not in('proposed','noop','failed') or coalesce(p_code,'')!~ '^[A-Z0-9_]{0,64}$' then raise exception 'INVALID_REQUEST';end if;
 value:=case when p_status='failed' then jsonb_build_object('reason',p_code) else jsonb_build_object('context',p_context,'proposal',p_proposal) end;
 if j.status=p_status and j.result=value then return jsonb_build_object('status',j.status,'replayed',true);end if;
 if j.run_id is distinct from p_run_id or j.lease_until<=now() or j.status not in('claimed','processing','validating') or exists(select 1 from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight','uncertain')) then raise exception 'AI_JOB_UNAVAILABLE';end if;
 if p_status<>'failed' then
  if j.assistance_expires_at<=now() or jsonb_typeof(p_context) is distinct from 'object' or jsonb_typeof(p_proposal) is distinct from 'object' or length(value::text)>48000 or p_proposal->>'purpose' is distinct from j.purpose or not exists(select 1 from gn_private.ai_reservations where job_id=j.id and state='settled' and inference_state='confirmed' and not review_required) then raise exception 'INVALID_PROPOSAL';end if;
  if exists(select 1 from jsonb_object_keys(p_context)k where k not in('version','purpose','scope','today','form','requestedFields','allowedKinds','guard')) or p_context->>'version' is distinct from '1' or p_context->>'purpose' is distinct from j.purpose or p_context->>'scope' is distinct from j.scope or p_context#>>'{guard,ownerId}' is distinct from p_owner_id::text or p_context#>'{guard,refs}' is distinct from j.source_refs or exists(select 1 from jsonb_object_keys(p_context->'guard')k where k not in('ownerId','revision','expiresAt','policyHash','requestHash','inputHash','refs')) or coalesce(p_context#>>'{guard,policyHash}','')!~ '^[0-9a-f]{64}$' or coalesce(p_context#>>'{guard,requestHash}','')!~ '^[0-9a-f]{64}$' or coalesce(p_context#>>'{guard,inputHash}','')!~ '^[0-9a-f]{64}$' then raise exception 'INVALID_CONTEXT';end if;
  if p_context->'form'<>'null'::jsonb and (exists(select 1 from jsonb_object_keys(p_context->'form')k where k not in('kind','instanceId','entityId','entityVersion','metadata')) or exists(select 1 from jsonb_object_keys(p_context#>'{form,metadata}')k where k not in('project','section','studySubjectId','projectIds','subject','categoryId','direction','kind'))) then raise exception 'INVALID_CONTEXT';end if;
  -- A compact context must never retain the request text or canonical draft fingerprints.
  if p_context ? 'request' or p_context#>'{input,request}' is not null or p_context#>'{input,form,fields}' is not null or p_context#>'{guard,request}' is not null or p_context#>'{guard,inputFingerprint}' is not null or p_context#>'{guard,requestFingerprint}' is not null then raise exception 'INVALID_CONTEXT';end if;
 end if;
 update gn_private.ai_jobs set status=p_status,result=value,run_id=null,lease_until=null,updated_at=now() where id=j.id;
 return jsonb_build_object('status',p_status,'replayed',false);
end $$;

create function public.gn_ai_assist_dismiss(p_owner_id uuid,p_job_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into j from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id and purpose<>'background' for update;if not found then raise exception 'NOT_FOUND';end if;
 if j.status='cancelled' then return '{"status":"cancelled","replayed":true}'::jsonb;end if;
 if j.status not in('proposed','pending','noop','budget_blocked','failed') then raise exception 'JOB_NOT_DISMISSIBLE';end if;
 update gn_private.ai_jobs set status='cancelled',result=null,run_id=null,lease_until=null,updated_at=now() where id=j.id;
 return '{"status":"cancelled","replayed":false}'::jsonb;
end $$;

create function gn_private.assistance_resolve(p_job uuid,p_ref jsonb,p_kind text,p_selected jsonb) returns text language plpgsql stable security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;local_id text;begin
 if p_ref is null or p_ref='null'::jsonb then return '';end if;
 select * into j from gn_private.ai_jobs where id=p_job;
 if p_ref->>'kind' is distinct from p_kind then raise exception 'INVALID_REFERENCE';end if;
 if p_ref->'version'='null'::jsonb then
  local_id:=substring(p_ref->>'id' from 7);
  if p_ref->>'id' not like 'local:%' or not(p_selected ? local_id) or not exists(select 1 from jsonb_array_elements(j.result#>'{proposal,plan}') n where n->>'id'=local_id and n->>'kind'=p_kind) then raise exception 'MISSING_PLAN_PARENT';end if;
  return 'atena:'||j.id::text||':'||local_id;
 end if;
 if not(j.source_refs @> jsonb_build_array(p_ref)) or not exists(select 1 from public.gn_entities e where e.owner_id=j.owner_id and e.scope=j.scope and e.kind=p_kind and e.id=p_ref->>'id' and e.version=(p_ref->>'version')::bigint and not e.deleted and coalesce(e.data->>'archived','false')<>'true' and coalesce(e.data->>'archived_at','')='' and coalesce(e.data->>'lifecycle','') not in('arquivado','concluido')) then raise exception 'STALE_REFERENCE';end if;
 return p_ref->>'id';
end $$;

create function public.gn_ai_assist_apply(p_owner_id uuid,p_job_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_selected_item_ids jsonb,p_changes jsonb,p_links jsonb,p_journal jsonb,p_action_count integer) returns jsonb language plpgsql security invoker set search_path='' as $$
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
 if j.context_hash<>gn_private.ai_context_hash(p_owner_id,j.scope) or gn_private.ai_policy(p_owner_id,j.scope)->>'enabled' is distinct from 'true' then raise exception 'STALE_CONTEXT';end if;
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

create function public.gn_ai_assist_undo(p_owner_id uuid,p_job_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;c jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 insert into public.gn_workspace(owner_id)values(p_owner_id)on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner_id for update;
 select * into j from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id and purpose='guided_plan' for update;
 if not found or p_operation_id is distinct from 'atena-undo:'||p_job_id::text then raise exception 'REVIEW_REQUIRED';end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 8 then raise exception 'INVALID_REQUEST';end if;
 for c in select value from jsonb_array_elements(p_changes) loop
  if c->>'kind' not in('project','project_section','task','study_subject') or c->>'scope' is distinct from j.scope or c->>'deleted' is distinct from 'true' or c->>'id' not like 'atena:'||p_job_id::text||':%' then raise exception 'FORBIDDEN_ACTION';end if;
 end loop;
 -- Existing journal guard checks unchanged versions/data and every new incoming link.
 -- It replays an already-confirmed undo before any CAS or present-day comparison.
 return public.gn_ai_undo(p_job_id,p_owner_id,p_operation_id,p_request_hash,p_base_revision,p_changes,p_links);
end $$;

create function public.gn_ai_assist_history(p_owner_id uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select coalesce(jsonb_agg(item order by created_at desc),'[]'::jsonb) into result from (
 select j.created_at,jsonb_build_object('id',j.id,'scope',j.scope,'status',b.status,'createdAt',b.created_at,
 'created',coalesce((select jsonb_agg(jsonb_build_object('kind',x->>'kind','id',x->>'id','version',(x->>'afterVersion')::bigint)) from jsonb_array_elements(b.journal)x),'[]'::jsonb),
 'canUndo',b.status='applied' and b.created_at>now()-interval '30 days' and jsonb_array_length(b.journal)>0 and not exists(
  select 1 from jsonb_array_elements(b.journal)x where not exists(select 1 from public.gn_entities e where e.owner_id=p_owner_id and e.kind=x->>'kind' and e.id=x->>'id' and not e.deleted and e.version=(x->>'afterVersion')::bigint and e.data=x->'after')
  or exists(select 1 from public.gn_links l where l.owner_id=p_owner_id and l.to_kind=x->>'kind' and l.to_id=x->>'id' and not exists(select 1 from jsonb_array_elements(b.journal)y where y->>'kind'=l.from_kind and y->>'id'=l.from_id))))item
 from gn_private.ai_jobs j join gn_private.ai_batches b on b.job_id=j.id where j.owner_id=p_owner_id and j.purpose='guided_plan' order by b.created_at desc limit 20)q;
 return jsonb_build_object('jobs',result);
end $$;

create or replace function gn_private.automation_state(p_owner uuid,p_reserved_allowance bigint default 0) returns jsonb language plpgsql stable security invoker set search_path='' as $$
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
  elsif exists(select 1 from gn_private.ai_reservations ar join gn_private.ai_jobs aj on aj.id=ar.job_id where ar.owner_id=p_owner and (ar.state='uncertain' or ar.state='inflight' and (aj.lease_until is null or aj.lease_until<=now()))) then reason:='uncertain_usage';end if;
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

create or replace function gn_private.ai_job_guard(p_job uuid,p_run uuid,p_check_context boolean default true) returns gn_private.ai_jobs language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;
begin
 select * into j from gn_private.ai_jobs where id=p_job for update;
 if not found or j.run_id is distinct from p_run or j.lease_until<=now() or j.lease_until is null then raise exception 'AI_LEASE_EXPIRED';end if;
 if not exists(select 1 from public.gn_allowed_owner where user_id=j.owner_id and active) or not exists(select 1 from gn_private.ai_config where singleton and enabled and (settings->>'pricingExpiresAt')::timestamptz>now()) or gn_private.ai_policy(j.owner_id,j.scope)->>'enabled'<>'true' then raise exception 'AI_DISABLED';end if;
 if j.purpose<>'background' and j.assistance_expires_at<=now() then raise exception 'AI_CONTEXT_CHANGED';end if;
 if p_check_context and j.context_hash<>gn_private.ai_context_hash(j.owner_id,j.scope) then raise exception 'AI_CONTEXT_CHANGED';end if;
 return j;
end $$;

create or replace function public.gn_ai_claim(p_run_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; r gn_private.ai_reservations%rowtype; cfg gn_private.ai_config%rowtype;
begin
 if p_run_id is null then raise exception 'AI_INVALID_RUN';end if;
 select * into cfg from gn_private.ai_config where singleton;if not cfg.enabled then return '{"status":"disabled"}'::jsonb;end if;
 if (cfg.settings->>'pricingExpiresAt')::timestamptz<=now() then return '{"status":"pricing_expired"}'::jsonb;end if;
 -- Expired dispatched work remains charged/uncertain and is NEVER reprocessed automatically.
 for j in select * from gn_private.ai_jobs where purpose='background' and status in('claimed','processing','validating') and lease_until<now() for update skip locked loop
  for r in select * from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight') for update loop
   if r.state='inflight' then update gn_private.ai_reservations set state='uncertain' where id=r.id;update gn_private.ai_months set uncertain_microusd=uncertain_microusd+r.max_cost_microusd where owner_id=r.owner_id and month_utc=r.month_utc;
   else update gn_private.ai_reservations set state='released',outcome='not_sent',settled_at=now() where id=r.id;update gn_private.ai_months set held_microusd=held_microusd-r.max_cost_microusd where owner_id=r.owner_id and month_utc=r.month_utc;end if;
  end loop;
  update gn_private.ai_jobs set status=case when exists(select 1 from gn_private.ai_reservations where job_id=j.id and state='uncertain') then 'uncertain' when exists(select 1 from gn_private.ai_reservations where job_id=j.id and state='settled') then case when j.result is not null then 'proposed' else 'failed' end when j.attempts>=(cfg.settings->>'maxAttempts')::int then 'failed' else 'pending' end,run_id=null,lease_until=null,available_at=now()+interval '60 seconds',updated_at=now() where id=j.id;
 end loop;
 for j in select q.* from gn_private.ai_jobs q join public.gn_allowed_owner a on a.user_id=q.owner_id and a.active where q.purpose='background' and q.status in('pending','budget_blocked') and q.available_at<=now() order by (q.manual_request_id is not null) desc,q.created_at limit 20 for update of q skip locked loop
  if exists(select 1 from gn_private.ai_jobs a where a.owner_id=j.owner_id and a.purpose<>'background' and a.status in('claimed','processing','validating') and a.lease_until>now()) then continue;end if;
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
 if ((j.manual_request_id is null or j.purpose='form_assist') and gn_private.automation_state(j.owner_id)#>>array['scopes',j.scope,'available'] is distinct from 'true') or (j.manual_request_id is not null and j.purpose<>'form_assist' and gn_private.automation_state(j.owner_id)->>'manualEvaluationAllowed' is distinct from 'true') then raise exception 'AUTOMATION_UNAVAILABLE';end if;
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
 if ((j.manual_request_id is null or j.purpose='form_assist') and gn_private.automation_state(j.owner_id,r.max_cost_microusd)#>>array['scopes',j.scope,'available'] is distinct from 'true') or (j.manual_request_id is not null and j.purpose<>'form_assist' and gn_private.automation_state(j.owner_id,r.max_cost_microusd)->>'manualEvaluationAllowed' is distinct from 'true') then
  perform public.gn_ai_settle(r.id,'not_sent');return '{"authorized":false,"status":"blocked"}'::jsonb;
 end if;
 update gn_private.ai_reservations set state='inflight',dispatched_at=clock_timestamp() where id=r.id;
 update gn_private.ai_jobs set status='processing',updated_at=now() where id=j.id;
 return jsonb_build_object('authorized',true,'reservationId',r.id,'model',r.pricing->>'model','maxOutputTokens',r.pricing->'maxOutputTokens');
end $$;

create or replace function public.gn_ai_review_request(p_owner_id uuid,p_scope text,p_request_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;availability jsonb;hash text;
begin
 if p_scope not in('pessoal','profissional') or p_request_id is null or not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 insert into public.gn_workspace(owner_id)values(p_owner_id)on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner_id for update;
 select * into j from gn_private.ai_jobs where owner_id=p_owner_id and manual_request_id=p_request_id and purpose='background';
 if found then if j.scope<>p_scope then raise exception 'AI_IDEMPOTENCY_CONFLICT';end if;return jsonb_build_object('id',j.id,'status',j.status,'replayed',true);end if;
 availability:=gn_private.automation_state(p_owner_id);
 if availability->>'manualEvaluationAllowed'<>'true' or gn_private.ai_policy(p_owner_id,p_scope)->>'enabled'<>'true' then return jsonb_build_object('status',case when availability->>'reason'='budget_exhausted' then 'budget_blocked' else 'disabled' end);end if;
 hash:=gn_private.ai_context_hash(p_owner_id,p_scope);
 -- One explicit evaluation at a time; no retry or new reservation for uncertain work.
 select * into j from gn_private.ai_jobs where owner_id=p_owner_id and scope=p_scope and purpose='background' and manual_request_id is not null and (status in('pending','claimed','processing','validating','uncertain') or created_at>now()-interval '60 seconds') order by created_at desc limit 1;
 if found then return jsonb_build_object('id',j.id,'status',j.status,'replayed',true);end if;
 insert into gn_private.ai_jobs(owner_id,scope,context_hash,trigger_type,manual_request_id,manual_requested_at)values(p_owner_id,p_scope,hash,'event',p_request_id,now())returning * into j;
 return jsonb_build_object('id',j.id,'status',j.status,'replayed',false);
end $$;

create or replace function public.gn_ai_commit(p_job_id uuid,p_owner_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb,p_journal jsonb default null,p_reviewed boolean default false) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; b gn_private.ai_batches%rowtype; policy jsonb; c jsonb; old public.gn_entities%rowtype; journal jsonb:='[]'; supplied jsonb; result jsonb; day date; used integer; maximum integer; mode text; rev bigint;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 insert into public.gn_workspace(owner_id)values(p_owner_id)on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner_id for update;
 select * into j from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id for update;if not found then raise exception 'AI_JOB_UNAVAILABLE';end if;
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 if j.purpose<>'background' then raise exception 'AI_JOB_UNAVAILABLE';end if;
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

create or replace function public.gn_ai_undo(p_job_id uuid,p_owner_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; b gn_private.ai_batches%rowtype; entry jsonb; c jsonb; old public.gn_entities%rowtype; result jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 insert into public.gn_workspace(owner_id)values(p_owner_id)on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner_id for update;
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

create or replace function public.gn_ai_finish(p_job_id uuid,p_run_id uuid,p_status text,p_result jsonb default '{}') returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype;
begin
 select * into j from gn_private.ai_jobs where id=p_job_id for update;
 if not found or j.purpose<>'background' or j.run_id is distinct from p_run_id or j.status in('uncertain','applied','undone') then raise exception 'AI_JOB_UNAVAILABLE';end if;
 if p_status is null or p_status not in('proposed','noop','failed') or jsonb_typeof(p_result) is distinct from 'object' or length(p_result::text)>65536 or exists(select 1 from jsonb_object_keys(p_result) k where k not in('context','proposal','plan','summary','actions','sourceRefs','warnings','reason')) then raise exception 'AI_INVALID_RESULT';end if;
 if p_result ? 'proposal' and (jsonb_typeof(p_result->'proposal')<>'object' or (p_result->'proposal' ? 'actions' and (jsonb_typeof(p_result#>'{proposal,actions}')<>'array' or jsonb_array_length(p_result#>'{proposal,actions}')>20))) then raise exception 'AI_INVALID_RESULT';end if;
 if exists(select 1 from gn_private.ai_reservations where job_id=j.id and state in('reserved','inflight','uncertain')) then raise exception 'AI_USAGE_UNSETTLED';end if;
 update gn_private.ai_jobs set status=p_status,result=p_result,run_id=null,lease_until=null,updated_at=now() where id=j.id;
 return jsonb_build_object('status',p_status,'jobId',j.id);
end $$;

create or replace function public.gn_ai_detail(p_owner_id uuid,p_job_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select jsonb_build_object('id',j.id,'ownerId',j.owner_id,'scope',j.scope,'contextHash',j.context_hash,'status',j.status,'result',j.result,'journal',coalesce(b.journal,'[]'::jsonb),'batch',case when b.job_id is null then null else jsonb_build_object('operationId',b.operation_id,'requestHash',b.request_hash,'undoOperationId',b.undo_operation_id,'undoHash',b.undo_hash,'status',b.status,'appliedRevision',b.applied_revision) end,'createdAt',j.created_at,'expiresAt',j.created_at+interval '30 days') into result from gn_private.ai_jobs j left join gn_private.ai_batches b on b.job_id=j.id where j.id=p_job_id and j.owner_id=p_owner_id and j.purpose='background';
 if result is null then raise exception 'AI_JOB_UNAVAILABLE';end if;return result;
end $$;

create or replace function public.gn_ai_dismiss(p_owner_id uuid,p_job_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 update gn_private.ai_jobs set status='cancelled',updated_at=now() where id=p_job_id and owner_id=p_owner_id and purpose='background' and status in('proposed','pending','budget_blocked','noop','failed') and not exists(select 1 from gn_private.ai_reservations r where r.job_id=p_job_id and r.state in('reserved','inflight','uncertain'));
 if not found then raise exception 'AI_JOB_NOT_DISMISSIBLE';end if;return '{"status":"cancelled"}'::jsonb;
end $$;

create or replace function public.gn_ai_status(p_owner_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c gn_private.ai_config%rowtype; b gn_private.ai_months%rowtype; jobs jsonb; month date:=date_trunc('month',now() at time zone 'UTC')::date;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into c from gn_private.ai_config where singleton;select * into b from gn_private.ai_months where owner_id=p_owner_id and month_utc=month;
 select coalesce(jsonb_agg(x order by created desc),'[]'::jsonb) into jobs from (select j.created_at created,jsonb_build_object('id',j.id,'scope',j.scope,'status',j.status,'createdAt',j.created_at,'summary',left(coalesce(j.result#>>'{proposal,summary}',j.result->>'summary',''),500),'actions',coalesce((select jsonb_agg(jsonb_build_object('id',a->>'id','type',a->>'type','title',a->>'title','reason',a->>'reason','taskId',a->>'taskId','projectId',a->>'projectId','plannedDate',a->>'plannedDate','plannedTime',a->>'plannedTime','priority',a->>'priority')) from jsonb_array_elements(coalesce(j.result#>'{proposal,actions}','[]'::jsonb)) a),'[]'::jsonb),'canApply',j.status='proposed' and j.result is not null and j.created_at>now()-interval '30 days','canUndo',coalesce(batch.status='applied' and batch.created_at>now()-interval '30 days',false)) x from gn_private.ai_jobs j left join gn_private.ai_batches batch on batch.job_id=j.id where j.owner_id=p_owner_id and j.purpose='background' order by j.created_at desc limit 20) q;
 return jsonb_build_object('configured',c.settings ? 'model','enabled',c.enabled,'state',case when not(c.settings ? 'model') then 'unconfigured' when not c.enabled then 'disabled' when (c.settings->>'pricingExpiresAt')::timestamptz<=now() then 'pricing_expired' else 'ready' end,'month',to_char(month,'YYYY-MM'),'spentMicrousd',coalesce(b.spent_microusd,0),'reservedMicrousd',coalesce(b.held_microusd,0),'uncertainMicrousd',coalesce(b.uncertain_microusd,0),'admissionLimitMicrousd',13500000,'hardLimitMicrousd',15000000,'jobs',jobs);
end $$;

create or replace function public.gn_ai_prune() returns jsonb language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 update gn_private.ai_jobs set result=null where purpose<>'background' and assistance_expires_at<=now() and result is not null and status not in('processing','validating','uncertain');
 update gn_private.ai_jobs j set result=null,source_refs='[]' where j.created_at<now()-interval '30 days' and j.status in('proposed','applied','undone','noop','failed','cancelled') and (j.result is not null or j.source_refs<>'[]'::jsonb) and not exists(select 1 from gn_private.ai_reservations r where r.job_id=j.id and r.state in('reserved','inflight','uncertain'));get diagnostics n=row_count;
 update gn_private.ai_batches set journal='[]',status='expired' where created_at<now()-interval '30 days' and status<>'expired';
 delete from gn_private.ai_daily where local_date<(now() at time zone 'UTC')::date-32;
 return jsonb_build_object('pruned',n);
end $$;

revoke all on function gn_private.assistance_config_matches(uuid),gn_private.assistance_view(uuid),gn_private.assistance_resolve(uuid,jsonb,text,jsonb) from public,anon,authenticated;
grant execute on function gn_private.assistance_config_matches(uuid),gn_private.assistance_view(uuid),gn_private.assistance_resolve(uuid,jsonb,text,jsonb) to service_role;
revoke all on function public.gn_ai_assist_detail(uuid,uuid),public.gn_ai_assist_begin(uuid,uuid,text,uuid,text,text,jsonb,jsonb),public.gn_ai_assist_finish(uuid,uuid,uuid,text,jsonb,jsonb,text),public.gn_ai_assist_dismiss(uuid,uuid),public.gn_ai_assist_apply(uuid,uuid,text,text,bigint,jsonb,jsonb,jsonb,jsonb,integer) from public,anon,authenticated;
grant execute on function public.gn_ai_assist_detail(uuid,uuid),public.gn_ai_assist_begin(uuid,uuid,text,uuid,text,text,jsonb,jsonb),public.gn_ai_assist_finish(uuid,uuid,uuid,text,jsonb,jsonb,text),public.gn_ai_assist_dismiss(uuid,uuid),public.gn_ai_assist_apply(uuid,uuid,text,text,bigint,jsonb,jsonb,jsonb,jsonb,integer) to service_role;
revoke all on function public.gn_ai_assist_undo(uuid,uuid,text,text,bigint,jsonb,jsonb),public.gn_ai_assist_history(uuid) from public,anon,authenticated;
grant execute on function public.gn_ai_assist_undo(uuid,uuid,text,text,bigint,jsonb,jsonb),public.gn_ai_assist_history(uuid) to service_role;
