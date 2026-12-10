-- Cited background insights; own daily quota, no changes to financial ledger or provider budget.
-- Generated from applied functions; assistance RPCs and schedules remain unchanged.

create or replace function gn_private.ai_policy(p_owner uuid,p_scope text) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce((select jsonb_build_object(
 'enabled',coalesce(data#>>'{intelligence,enabled}','false')='true' and coalesce(data#>>array['intelligence','scopes',p_scope,'enabled'],'false')='true',
 'mode',coalesce(data#>>array['intelligence','scopes',p_scope,'mode'],'preview'),
 'maxActionsPerDay',coalesce(data#>array['intelligence','scopes',p_scope,'maxActionsPerDay'],'1'::jsonb),
 'allowedSourceIds',coalesce(data#>array['intelligence','scopes',p_scope,'allowedSourceIds'],'[]'::jsonb),
 'allowFinanceContext',coalesce(data#>>array['intelligence','scopes',p_scope,'allowFinanceContext'],'false')='true',
 'allowHealthContext',p_scope='pessoal' and coalesce(data#>>'{intelligence,scopes,pessoal,allowHealthContext}','false')='true')
 from public.gn_entities where owner_id=p_owner and kind='runtime_preferences' and not deleted limit 1),
 '{"enabled":false,"mode":"preview","maxActionsPerDay":1,"allowedSourceIds":[],"allowFinanceContext":false,"allowHealthContext":false}'::jsonb)
$$;

create or replace function gn_private.ai_allowed(k text,id text,policy jsonb) returns boolean language sql immutable set search_path='' as $$
 select case when k='source' then coalesce(policy->'allowedSourceIds','[]'::jsonb) ? id
 when k like 'finance_%' then coalesce(policy->>'allowFinanceContext','false')='true'
 when k in('health_checkin','health_factor') then coalesce(policy->>'allowHealthContext','false')='true'
 else k not like 'health_%' end
$$;

create or replace function gn_private.ai_semantic(k text,d jsonb) returns jsonb language sql immutable set search_path='' as $$
 select case
 when k='runtime_preferences' then jsonb_build_object('intelligence',d->'intelligence','timezone',d->'timezone')
 when k in ('health_checkin','health_factor','task','project','project_section','project_relation','milestone','followup','day_context','day_block','study_subject','study_program','study_plan','study_schedule','study_log','study_review','study_review_log','study_material','routine','routine_occurrence','routine_log','source','finance_account','finance_category','finance_series','finance_obligation','finance_transaction','finance_budget') then d-array['icon','color','colour','subtitle','rank','read','dismissed','updatedAt','revision','sourceUpdatedAt']
 else null end
$$;

create or replace function gn_private.ai_after_entity() returns trigger language plpgsql security invoker set search_path='' as $$
declare prior jsonb; current_semantic jsonb; refs jsonb; s text;
begin
 if current_setting('gn.ai_suppress_events',true)='on' then return new;end if;
 current_semantic:=case when new.deleted then null else gn_private.ai_semantic(new.kind,new.data) end;
 if tg_op='UPDATE' then prior:=case when old.deleted then null else gn_private.ai_semantic(old.kind,old.data) end;end if;
 if prior is not distinct from current_semantic then return new;end if;
 refs:=jsonb_build_array(jsonb_build_object('kind',new.kind,'id',new.id,'version',new.version));
 foreach s in array case when new.kind='runtime_preferences' then array['pessoal','profissional'] else array[new.scope] end loop
 insert into gn_private.ai_buckets(owner_id,scope,first_seen,available_at,source_refs) values(new.owner_id,s,now(),now()+interval '60 seconds',refs)
 on conflict(owner_id,scope) do update set available_at=least(now()+interval '60 seconds',gn_private.ai_buckets.first_seen+interval '5 minutes'),source_refs=case when jsonb_array_length(gn_private.ai_buckets.source_refs)<100 then (select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(gn_private.ai_buckets.source_refs) x where x->>'kind'<>new.kind or x->>'id'<>new.id)||refs else gn_private.ai_buckets.source_refs end;
 end loop;
 return new;
end $$;

create or replace function gn_private.validate_ai_insight(p_owner uuid,p_scope text,d jsonb,p_day date,p_operation text,p_result jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare n jsonb:=d->'insight'; r jsonb; origin public.gn_entities%rowtype; policy jsonb; expected_group text; expected_route text; derived jsonb; expected_key jsonb;
begin
 if jsonb_typeof(n) is distinct from 'object' or n->>'version' is distinct from '1' or jsonb_typeof(n->'references') is distinct from 'array' or jsonb_array_length(n->'references') not between 1 and 10
 or n->'primary' is distinct from n#>'{references,0}' or n->>'generatedOn' is distinct from p_day::text or n->>'operationId' is distinct from p_operation
 or d->>'origin' is distinct from 'Atena' or d->>'automatic' is distinct from 'false' or d->>'urgent' is distinct from 'false'
 or d->>'read' is distinct from 'false' or d->>'dismissed' is distinct from 'false' or d->>'resolved' is distinct from 'false'
 or length(coalesce(d->>'title','')) not between 1 and 160 or length(coalesce(d->>'body','')) not between 1 and 1400 or length(coalesce(d->>'reason','')) not between 1 and 300
 or length(coalesce(n->>'dedupKey','')) not between 1 and 12000 then raise exception 'AI_INVALID_INSIGHT';end if;
 if not exists(select 1 from jsonb_array_elements(coalesce(p_result#>'{proposal,actions}','[]')) a where a->>'id'=n->>'actionId' and a->>'type'='publish_insight' and a->'references'=n->'references') then raise exception 'AI_INVALID_INSIGHT';end if;
 policy:=gn_private.ai_policy(p_owner,p_scope);
 for r in select value from jsonb_array_elements(n->'references') loop
  if jsonb_typeof(r) is distinct from 'object' or coalesce(r->>'version','')!~'^[1-9][0-9]*$' or not exists(select 1 from jsonb_array_elements(coalesce(p_result#>'{context,guard,refs}','[]')) g where g=r) then raise exception 'AI_INVALID_INSIGHT_REFERENCE';end if;
  select * into origin from public.gn_entities where owner_id=p_owner and scope=p_scope and kind=r->>'kind' and id=r->>'id' and version=(r->>'version')::bigint and not deleted;
  if not found or coalesce(origin.data->>'archived','false')='true' or coalesce(origin.data->>'archived_at','')<>'' or origin.data->>'lifecycle'='arquivado' or not gn_private.ai_allowed(origin.kind,origin.id,policy) then raise exception 'AI_INVALID_INSIGHT_REFERENCE';end if;
 end loop;
 select * into origin from public.gn_entities where owner_id=p_owner and scope=p_scope and kind=n#>>'{primary,kind}' and id=n#>>'{primary,id}';
 expected_group:=case when origin.kind like 'health_%' or origin.kind='task' and origin.area='saude' then 'health' when origin.kind like 'study_%' then 'study' when origin.kind like 'finance_%' then 'finance' when origin.kind like 'routine%' then 'routine' when origin.kind='source' then 'knowledge' when origin.kind in('project','project_section','project_relation','milestone') then 'projects' else 'tasks' end;
 expected_route:=case expected_group when 'health' then 'saude' when 'study' then 'estudos' when 'finance' then 'financas' when 'routine' then 'rotina' when 'knowledge' then 'conhecimento' when 'projects' then 'projetos' else 'tarefas' end;
 if n->>'subsystem' is distinct from expected_group or d->>'route' is distinct from expected_route then raise exception 'AI_INVALID_INSIGHT_REFERENCE';end if;
 select value#>'{facts,derived}' into derived from jsonb_array_elements(coalesce(p_result#>'{context,input,records}','[]')) where value->>'kind'=origin.kind and value->>'id'=origin.id;
 expected_key:=jsonb_build_object('primary',origin.kind||':'||origin.id,'references',(select jsonb_agg(x order by ((x->>'kind')||':'||(x->>'id')) collate "C") from jsonb_array_elements(n->'references') x),'derived',coalesce(derived,'null'::jsonb));
 if (n->>'dedupKey')::jsonb is distinct from expected_key then raise exception 'AI_INVALID_INSIGHT';end if;
 if exists(select 1 from public.gn_entities e where e.owner_id=p_owner and e.scope=p_scope and e.kind='notification' and e.data#>>'{insight,dedupKey}'=n->>'dedupKey') then raise exception 'AI_DUPLICATE_INSIGHT';end if;
end $$;
revoke all on function gn_private.validate_ai_insight(uuid,text,jsonb,date,text,jsonb) from public,anon,authenticated;
grant execute on function gn_private.validate_ai_insight(uuid,text,jsonb,date,text,jsonb) to service_role;

create or replace function public.gn_ai_commit(p_job_id uuid,p_owner_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb,p_journal jsonb default null,p_reviewed boolean default false) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j gn_private.ai_jobs%rowtype; b gn_private.ai_batches%rowtype; policy jsonb; c jsonb; old public.gn_entities%rowtype; journal jsonb:='[]'; supplied jsonb; result jsonb; day date; used integer; maximum integer; mode text; rev bigint; insight_count integer; mutation_count integer; insights_used integer;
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
 if not p_reviewed and (policy->>'enabled'<>'true' or (mode='preview' and exists(select 1 from jsonb_array_elements(p_changes) x where x->>'kind'<>'notification')) or not exists(select 1 from gn_private.ai_config where singleton and enabled)) then raise exception 'AI_POLICY_REQUIRES_REVIEW';end if;
 if j.context_hash<>gn_private.ai_context_hash(p_owner_id,j.scope) then raise exception 'AI_CONTEXT_CHANGED';end if;
 if p_reviewed is null or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)<1 then raise exception 'AI_INVALID_ACTIONS';end if;
 maximum:=coalesce((select (settings->>'maxActionsPerRun')::int from gn_private.ai_config where singleton),1);
 if jsonb_array_length(p_changes)>maximum then raise exception 'AI_ACTION_LIMIT';end if;
 -- Serialize the daily action allowance with the same owner's workspace row as all commits.
 insert into public.gn_workspace(owner_id) values(p_owner_id) on conflict do nothing;perform 1 from public.gn_workspace where owner_id=p_owner_id for update;
 day:=gn_private.ai_local_day(p_owner_id);select coalesce(sum(action_count),0) into used from gn_private.ai_batches where owner_id=p_owner_id and scope=j.scope and local_date=day;
 select count(*) filter(where x->>'kind'='notification'),count(*) filter(where x->>'kind'<>'notification') into insight_count,mutation_count from jsonb_array_elements(p_changes) x;
 if used+mutation_count>(policy->>'maxActionsPerDay')::int then raise exception 'AI_DAILY_ACTION_LIMIT';end if;
 select count(*) into insights_used from gn_private.ai_batches insight_batch cross join lateral jsonb_array_elements(insight_batch.journal) insight_item where insight_batch.owner_id=p_owner_id and insight_batch.scope=j.scope and insight_batch.local_date=day and insight_item->>'kind'='notification';
 if insights_used+insight_count>8 then raise exception 'AI_DAILY_INSIGHT_LIMIT';end if;
 for c in select value from jsonb_array_elements(p_changes) order by value->>'kind',value->>'id' loop
  if c->>'kind' not in('task','day_block','notification') or c->>'scope'<>j.scope or coalesce((c->>'deleted')::boolean,false) then raise exception 'AI_FORBIDDEN_ACTION';end if;
  select * into old from public.gn_entities where owner_id=p_owner_id and kind=c->>'kind' and id=c->>'id';
  if old.id is null then
   if c->>'kind'='notification' then perform gn_private.validate_ai_insight(p_owner_id,j.scope,c->'data',day,p_operation_id,j.result);end if;
   if c->>'kind'='task' and (coalesce(c#>>'{data,date}','')<>'' or coalesce(c#>>'{data,dueTime}','')<>'' or coalesce(c#>>'{data,dueType}','meta')<>'meta' or c#>>'{data,status}' not in('inbox','a_fazer')) then raise exception 'AI_FORBIDDEN_TASK';end if;
   if not p_reviewed and mode='create' and c->>'kind'<>'notification' and (c->>'kind'='day_block' or coalesce(c#>>'{data,plannedDate}','')<>'' or coalesce(c#>>'{data,plannedTime}','')<>'') then raise exception 'AI_PLAN_NOT_ALLOWED';end if;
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
 insert into gn_private.ai_batches(job_id,owner_id,scope,operation_id,request_hash,journal,applied_revision,local_date,action_count) values(j.id,p_owner_id,j.scope,p_operation_id,p_request_hash,journal,(result->>'revision')::bigint,day,mutation_count);
 update gn_private.ai_jobs set status='applied',run_id=null,lease_until=null,updated_at=now() where id=j.id;
 return result||jsonb_build_object('journal',journal,'jobId',j.id);
end $$;

create or replace function public.gn_ai_validation_snapshot(p_owner_id uuid,p_job_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) or not exists(select 1 from gn_private.ai_jobs where id=p_job_id and owner_id=p_owner_id) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select jsonb_build_object('ownerId',p_owner_id,'schemaVersion',1,'revision',coalesce((select revision from public.gn_workspace where owner_id=p_owner_id),0),'actionsUsedToday',coalesce((select sum(b.action_count) from gn_private.ai_batches b join gn_private.ai_jobs j on j.id=p_job_id where b.owner_id=p_owner_id and b.scope=j.scope and b.local_date=gn_private.ai_local_day(p_owner_id)),0),'insightsUsedToday',(select count(*) from gn_private.ai_batches b join gn_private.ai_jobs j on j.id=p_job_id cross join lateral jsonb_array_elements(b.journal) x where b.owner_id=p_owner_id and b.scope=j.scope and b.local_date=gn_private.ai_local_day(p_owner_id) and x->>'kind'='notification'),'serverTime',now(),'entities',coalesce(jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'scope',e.scope,'area',e.area,'version',e.version,'data',e.data,'deleted',e.deleted,'updatedAt',e.updated_at)),'[]'::jsonb)) into result from public.gn_entities e where e.owner_id=p_owner_id;
 return result;
end $$;

create or replace function public.gn_ai_status(p_owner_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c gn_private.ai_config%rowtype; b gn_private.ai_months%rowtype; jobs jsonb; month date:=date_trunc('month',now() at time zone 'UTC')::date;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into c from gn_private.ai_config where singleton;select * into b from gn_private.ai_months where owner_id=p_owner_id and month_utc=month;
 select coalesce(jsonb_agg(x order by created desc),'[]'::jsonb) into jobs from (select j.created_at created,jsonb_build_object('id',j.id,'scope',j.scope,'status',j.status,'createdAt',j.created_at,'summary',left(coalesce(j.result#>>'{proposal,summary}',j.result->>'summary',''),500),'actions',coalesce((select jsonb_agg(jsonb_build_object('id',a->>'id','type',a->>'type','references',coalesce(a->'references','[]'::jsonb),'title',a->>'title','reason',a->>'reason','taskId',a->>'taskId','projectId',a->>'projectId','plannedDate',a->>'plannedDate','plannedTime',a->>'plannedTime','priority',a->>'priority')) from jsonb_array_elements(coalesce(j.result#>'{proposal,actions}','[]'::jsonb)) a),'[]'::jsonb),'canApply',j.status='proposed' and j.result is not null and j.created_at>now()-interval '30 days','canUndo',coalesce(batch.status='applied' and batch.created_at>now()-interval '30 days',false)) x from gn_private.ai_jobs j left join gn_private.ai_batches batch on batch.job_id=j.id where j.owner_id=p_owner_id and j.purpose='background' order by j.created_at desc limit 20) q;
 return jsonb_build_object('configured',c.settings ? 'model','enabled',c.enabled,'state',case when not(c.settings ? 'model') then 'unconfigured' when not c.enabled then 'disabled' when (c.settings->>'pricingExpiresAt')::timestamptz<=now() then 'pricing_expired' else 'ready' end,'month',to_char(month,'YYYY-MM'),'spentMicrousd',coalesce(b.spent_microusd,0),'reservedMicrousd',coalesce(b.held_microusd,0),'uncertainMicrousd',coalesce(b.uncertain_microusd,0),'admissionLimitMicrousd',13500000,'hardLimitMicrousd',15000000,'jobs',jobs);
end $$;
