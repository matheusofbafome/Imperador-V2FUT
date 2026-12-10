-- Infrastructure only. Configuration creates a PAUSED Cron job; no credentials in SQL.
create table gn_private.study_scheduler (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 token_hash bytea,
 project_url text,
 cron_job_id bigint,
 run_id uuid,
 run_owner uuid,
 lease_until timestamptz,
 cursor_id text not null default '',
 last_started_at timestamptz,
 last_finished_at timestamptz,
 last_success_at timestamptz,
 last_status text not null default 'unconfigured',
 last_error_code text,
 last_counts jsonb not null default '{}',
 check(token_hash is null or octet_length(token_hash)=32)
);
alter table gn_private.study_scheduler enable row level security;
revoke all on gn_private.study_scheduler from public,anon,authenticated;
grant select,insert,update on gn_private.study_scheduler to service_role;
insert into gn_private.study_scheduler(singleton) values(true);

create function public.gn_scheduler_auth(p_token text) returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(p_token ~ '^[a-f0-9]{64}$' and token_hash=sha256(convert_to(p_token,'UTF8')),false) from gn_private.study_scheduler where singleton
$$;

create function gn_private.study_scheduler_snapshot() returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid; result jsonb;
begin
 select user_id into uid from public.gn_allowed_owner where active;
 if uid is null then return null;end if;
 select jsonb_build_object('schemaVersion',1,'revision',coalesce((select revision from public.gn_workspace where owner_id=uid),0),'serverTime',clock_timestamp(),'entities',coalesce(jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'scope',e.scope,'area',e.area,'version',e.version,'data',e.data,'deleted',e.deleted,'updatedAt',e.updated_at)),'[]'::jsonb)) into result from public.gn_entities e where e.owner_id=uid;
 return result;
end $$;

create function public.gn_scheduler_claim(p_run_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s gn_private.study_scheduler%rowtype; uid uuid;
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
 update gn_private.study_scheduler set run_id=p_run_id,run_owner=uid,lease_until=clock_timestamp()+interval '90 seconds',last_started_at=clock_timestamp(),last_status='running',last_error_code=null where singleton;
 return jsonb_build_object('status','claimed','cursor',s.cursor_id,'snapshot',gn_private.study_scheduler_snapshot());
end $$;

create function gn_private.require_study_lease(p_run_id uuid) returns uuid language plpgsql security invoker set search_path='' as $$
declare s gn_private.study_scheduler%rowtype;
begin
 select * into s from gn_private.study_scheduler where singleton for update;
 if not s.enabled or s.run_id is distinct from p_run_id or s.lease_until<=clock_timestamp() or s.lease_until is null then raise exception 'LEASE_EXPIRED';end if;
 if not exists(select 1 from public.gn_allowed_owner where active and user_id=s.run_owner) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 return s.run_owner;
end $$;

create function public.gn_scheduler_refresh(p_run_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
begin perform gn_private.require_study_lease(p_run_id);return gn_private.study_scheduler_snapshot();end $$;

create function public.gn_scheduler_commit(p_run_id uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_changes jsonb,p_links jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid;
begin
 uid:=gn_private.require_study_lease(p_run_id);
 if jsonb_typeof(p_changes)<>'array' or jsonb_array_length(p_changes)>80 or exists(select 1 from jsonb_array_elements(p_changes) c where c->>'kind' not in ('task','study_program','notification') or c->>'scope'<>'pessoal' or coalesce((c->>'deleted')::boolean,false)) then raise exception 'INVALID_SCHEDULER_CHANGE';end if;
 return public.gn_commit(uid,p_operation_id,p_request_hash,p_base_revision,'pessoal',p_changes,p_links,'[]'::jsonb,'Próxima prática gerada pelas regras do programa');
end $$;

create function public.gn_scheduler_finish(p_run_id uuid,p_status text,p_counts jsonb,p_code text,p_cursor text) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_status not in ('success','noop','failed') or jsonb_typeof(p_counts)<>'object' or length(p_counts::text)>500 or coalesce(length(p_cursor),0)>160 or coalesce(length(p_code),0)>64 or p_code !~ '^[A-Z_]*$' then raise exception 'INVALID_STATUS';end if;
 if exists(select 1 from jsonb_each(p_counts) where key not in ('inspected','created','notifications','skipped') or jsonb_typeof(value)<>'number' or value::text !~ '^\d{1,3}$') then raise exception 'INVALID_COUNTS';end if;
 update gn_private.study_scheduler set last_finished_at=clock_timestamp(),last_success_at=case when p_status in ('success','noop') then clock_timestamp() else last_success_at end,last_status=p_status,last_error_code=nullif(p_code,''),last_counts=p_counts,cursor_id=coalesce(p_cursor,''),lease_until=null,run_id=null,run_owner=null where singleton and run_id=p_run_id;
 return found;
end $$;

create function public.gn_scheduler_status() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('mode','deterministic-study','configured',token_hash is not null and cron_job_id is not null,'enabled',enabled,'healthy',coalesce(enabled and last_status in ('success','noop') and last_success_at>now()-interval '45 minutes',false),'lastRunAt',last_finished_at,'lastSuccessAt',last_success_at,'lastStatus',last_status,'lastErrorCode',last_error_code) from gn_private.study_scheduler where singleton
$$;

revoke all on function public.gn_scheduler_auth(text),public.gn_scheduler_claim(uuid),public.gn_scheduler_refresh(uuid),public.gn_scheduler_commit(uuid,text,text,bigint,jsonb,jsonb),public.gn_scheduler_finish(uuid,text,jsonb,text,text),public.gn_scheduler_status(),gn_private.study_scheduler_snapshot(),gn_private.require_study_lease(uuid) from public,anon,authenticated;
grant execute on function public.gn_scheduler_auth(text),public.gn_scheduler_claim(uuid),public.gn_scheduler_refresh(uuid),public.gn_scheduler_commit(uuid,text,text,bigint,jsonb,jsonb),public.gn_scheduler_finish(uuid,text,jsonb,text,text),public.gn_scheduler_status(),gn_private.study_scheduler_snapshot(),gn_private.require_study_lease(uuid) to service_role;

-- Administrator-only setup. Dynamic references permit applying the schema before extensions are enabled.
create function gn_private.configure_study_scheduler(p_project_url text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare secret text; secret_id uuid; job_id bigint; old_job bigint; command text;
begin
 if p_project_url !~ '^https://[a-z0-9]+\.supabase\.co$' then raise exception 'INVALID_PROJECT_URL';end if;
 if to_regnamespace('cron') is null or to_regnamespace('net') is null or to_regnamespace('vault') is null then raise exception 'ENABLE_CRON_NET_VAULT_FIRST';end if;
 secret:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 execute 'select id from vault.secrets where name=$1' into secret_id using 'gn_study_scheduler_token';
 if secret_id is null then execute 'select vault.create_secret($1,$2)' into secret_id using secret,'gn_study_scheduler_token';
 else execute 'select vault.update_secret($1,$2)' using secret_id,secret;end if;
 select cron_job_id into old_job from gn_private.study_scheduler where singleton;
 if old_job is not null then execute 'select cron.unschedule($1)' using old_job;end if;
 command:=$job$delete from cron.job_run_details where jobid=(select cron_job_id from gn_private.study_scheduler where singleton) and end_time<now()-interval '30 days';select net.http_post(url := (select project_url from gn_private.study_scheduler where singleton)||'/functions/v1/gn-scheduler',headers := jsonb_build_object('Content-Type','application/json','x-gn-scheduler-token',(select decrypted_secret from vault.decrypted_secrets where name='gn_study_scheduler_token')),body := '{}'::jsonb,timeout_milliseconds := 45000);$job$;
 execute 'select cron.schedule($1,$2,$3)' into job_id using 'gn-study-scheduler','*/15 * * * *',command;
 execute 'select cron.alter_job($1,active := false)' using job_id;
 update gn_private.study_scheduler set token_hash=sha256(convert_to(secret,'UTF8')),project_url=p_project_url,cron_job_id=job_id,enabled=false,run_id=null,run_owner=null,lease_until=null,last_status='paused',last_error_code=null where singleton;
 return jsonb_build_object('configured',true,'enabled',false,'intervalMinutes',15);
end $$;

create function gn_private.set_study_scheduler_enabled(p_enabled boolean) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s gn_private.study_scheduler%rowtype;
begin
 select * into s from gn_private.study_scheduler where singleton for update;
 if p_enabled and (s.token_hash is null or s.cron_job_id is null or s.project_url is null) then raise exception 'SCHEDULER_NOT_CONFIGURED';end if;
 if s.cron_job_id is not null then execute 'select cron.alter_job($1,active := $2)' using s.cron_job_id,p_enabled;end if;
 update gn_private.study_scheduler set enabled=p_enabled,last_status=case when p_enabled then 'waiting' else 'paused' end,run_id=null,run_owner=null,lease_until=null where singleton;
 return jsonb_build_object('enabled',p_enabled);
end $$;
revoke all on function gn_private.configure_study_scheduler(text),gn_private.set_study_scheduler_enabled(boolean) from public,anon,authenticated,service_role;
