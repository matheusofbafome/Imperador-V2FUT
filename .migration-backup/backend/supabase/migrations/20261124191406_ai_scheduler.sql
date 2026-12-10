-- Separate AI schedule, configured and enabled only by an administrator.
create table gn_private.ai_scheduler(singleton boolean primary key default true check(singleton),project_url text,cron_job_id bigint,enabled boolean not null default false,updated_at timestamptz not null default now());
alter table gn_private.ai_scheduler enable row level security;
revoke all on gn_private.ai_scheduler from public,anon,authenticated;
grant select on gn_private.ai_scheduler to service_role;
insert into gn_private.ai_scheduler(singleton) values(true);
create function gn_private.configure_ai_scheduler(p_project_url text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare job_id bigint; old_job bigint; has_token boolean; command text;
begin
 if p_project_url is null or p_project_url !~ '^https://[a-z0-9]+\.supabase\.co$' then raise exception 'INVALID_PROJECT_URL';end if;
 if to_regnamespace('cron') is null or to_regnamespace('net') is null or to_regnamespace('vault') is null then raise exception 'ENABLE_CRON_NET_VAULT_FIRST';end if;
 execute 'select exists(select 1 from vault.secrets where name=$1)' into has_token using 'gn_study_scheduler_token';
 if not has_token or not exists(select 1 from gn_private.study_scheduler where token_hash is not null) then raise exception 'CONFIGURE_DEDICATED_TOKEN_FIRST';end if;
 select cron_job_id into old_job from gn_private.ai_scheduler where singleton;
 if old_job is not null then execute 'select cron.unschedule($1)' using old_job;end if;
 command:=$job$select public.gn_ai_prune();delete from cron.job_run_details where jobid=(select cron_job_id from gn_private.ai_scheduler where singleton) and end_time<now()-interval '30 days';select net.http_post(url := (select project_url from gn_private.ai_scheduler where singleton)||'/functions/v1/gn-intelligence',headers := jsonb_build_object('Content-Type','application/json','x-gn-scheduler-token',(select decrypted_secret from vault.decrypted_secrets where name='gn_study_scheduler_token')),body := '{}'::jsonb,timeout_milliseconds := 130000);$job$;
 execute 'select cron.schedule($1,$2,$3)' into job_id using 'gn-intelligence','*/15 * * * *',command;
 execute 'select cron.alter_job($1,active := false)' using job_id;
 update gn_private.ai_scheduler set project_url=p_project_url,cron_job_id=job_id,enabled=false,updated_at=now() where singleton;
 return jsonb_build_object('configured',true,'enabled',false,'intervalMinutes',15);
end $$;
create function gn_private.set_ai_scheduler_enabled(p_enabled boolean) returns jsonb language plpgsql security invoker set search_path='' as $$
declare job_id bigint;
begin
 select cron_job_id into job_id from gn_private.ai_scheduler where singleton for update;
 if p_enabled and job_id is null then raise exception 'AI_SCHEDULER_NOT_CONFIGURED';end if;
 if job_id is not null then execute 'select cron.alter_job($1,active := $2)' using job_id,p_enabled;end if;
 update gn_private.ai_scheduler set enabled=p_enabled,updated_at=now() where singleton;
 return jsonb_build_object('enabled',p_enabled);
end $$;
create function public.gn_ai_scheduler_status() returns jsonb language sql stable security invoker set search_path='' as $$select jsonb_build_object('configured',cron_job_id is not null,'enabled',enabled,'intervalMinutes',15) from gn_private.ai_scheduler where singleton$$;
revoke all on function gn_private.configure_ai_scheduler(text),gn_private.set_ai_scheduler_enabled(boolean) from public,anon,authenticated,service_role;
revoke all on function public.gn_ai_scheduler_status() from public,anon,authenticated;
grant execute on function public.gn_ai_scheduler_status() to service_role;
