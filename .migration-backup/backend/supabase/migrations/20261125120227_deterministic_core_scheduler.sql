-- Extend the existing lease, token and paused Cron. No new job, credential or activation.
create or replace function public.gn_scheduler_commit(p_run_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid; selected_scope text; c jsonb; prior jsonb;
begin
 uid:=gn_private.require_study_lease(p_run_id);
 if jsonb_typeof(p_changes) is distinct from 'array' then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
 if jsonb_array_length(p_changes) not between 1 and 80 then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
 selected_scope:=p_changes->0->>'scope';
 if selected_scope is null or selected_scope not in ('pessoal','profissional') then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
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

create or replace function public.gn_scheduler_finish(p_run_id uuid,p_status text,p_counts jsonb,p_code text,p_cursor text) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_status not in ('success','noop','failed') or jsonb_typeof(p_counts)<>'object' or length(p_counts::text)>500 or coalesce(length(p_cursor),0)>1024 or coalesce(length(p_code),0)>64 or p_code !~ '^[A-Z_]*$' then raise exception 'INVALID_STATUS';end if;
 if exists(select 1 from jsonb_each(p_counts) where key not in ('inspected','created','notifications','skipped') or jsonb_typeof(value)<>'number' or value::text !~ '^\d{1,3}$') then raise exception 'INVALID_COUNTS';end if;
 update gn_private.study_scheduler set last_finished_at=clock_timestamp(),last_success_at=case when p_status in ('success','noop') then clock_timestamp() else last_success_at end,last_status=p_status,last_error_code=nullif(p_code,''),last_counts=p_counts,cursor_id=coalesce(p_cursor,''),lease_until=null,run_id=null,run_owner=null where singleton and run_id=p_run_id;
 return found;
end $$;

create or replace function public.gn_scheduler_status() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('mode','deterministic-core','configured',token_hash is not null and cron_job_id is not null,'enabled',enabled,'healthy',coalesce(enabled and last_status in ('success','noop') and last_success_at>now()-interval '45 minutes',false),'lastRunAt',last_finished_at,'lastSuccessAt',last_success_at,'lastStatus',last_status,'lastErrorCode',last_error_code) from gn_private.study_scheduler where singleton
$$;
revoke all on function public.gn_scheduler_commit(uuid,text,text,bigint,jsonb,jsonb),public.gn_scheduler_finish(uuid,text,jsonb,text,text),public.gn_scheduler_status() from public,anon,authenticated;
grant execute on function public.gn_scheduler_commit(uuid,text,text,bigint,jsonb,jsonb),public.gn_scheduler_finish(uuid,text,jsonb,text,text),public.gn_scheduler_status() to service_role;
