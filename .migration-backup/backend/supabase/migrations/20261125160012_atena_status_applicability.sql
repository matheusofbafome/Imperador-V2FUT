-- Presentation uses the same semantic context guard as commit. No mutation,
-- inference, policy relaxation or change to stored results/grants.
create or replace function public.gn_ai_status(p_owner_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c gn_private.ai_config%rowtype; b gn_private.ai_months%rowtype; jobs jsonb; hashes jsonb; local_day date; month date:=date_trunc('month',now() at time zone 'UTC')::date;
begin
 if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner_id and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
 select * into c from gn_private.ai_config where singleton;select * into b from gn_private.ai_months where owner_id=p_owner_id and month_utc=month;
 local_day:=gn_private.ai_local_day(p_owner_id);
 hashes:=jsonb_build_object('pessoal',gn_private.ai_context_hash(p_owner_id,'pessoal'),'profissional',gn_private.ai_context_hash(p_owner_id,'profissional'));
 select coalesce(jsonb_agg(x order by created desc),'[]'::jsonb) into jobs from (
  select j.created_at created,jsonb_build_object(
   'id',j.id,'scope',j.scope,'status',j.status,'createdAt',j.created_at,
   'summary',left(coalesce(j.result#>>'{proposal,summary}',j.result->>'summary',''),500),
   'actions',coalesce((select jsonb_agg(jsonb_build_object('id',a->>'id','type',a->>'type','references',coalesce(a->'references','[]'::jsonb),'title',a->>'title','reason',a->>'reason','taskId',a->>'taskId','projectId',a->>'projectId','plannedDate',a->>'plannedDate','plannedTime',a->>'plannedTime','priority',a->>'priority')) from jsonb_array_elements(coalesce(j.result#>'{proposal,actions}','[]'::jsonb)) a),'[]'::jsonb),
   'contextCurrent',guard.current,
   'canApply',j.status='proposed' and j.result is not null and j.created_at>now()-interval '30 days' and guard.current,
   'canUndo',coalesce(batch.status='applied' and batch.created_at>now()-interval '30 days',false)
  ) x from gn_private.ai_jobs j left join gn_private.ai_batches batch on batch.job_id=j.id
  cross join lateral (select coalesce(
   j.context_hash=hashes->>j.scope and j.result#>>'{context,guard,today}'=local_day::text
   and jsonb_typeof(j.result#>'{context,guard,policy,ref}')='object'
   and not exists(
    select 1 from (
     select j.result#>'{context,guard,policy,ref}' as ref
     union all select value from jsonb_array_elements(coalesce(j.result#>'{context,guard,dayPolicy,refs}','[]'::jsonb))
     union all select r from jsonb_array_elements(coalesce(j.result#>'{proposal,actions}','[]'::jsonb)) a cross join lateral jsonb_array_elements(coalesce(a->'references','[]'::jsonb)) r
    ) required
    where required.ref->>'kind'<>'trigger' and not exists(
     select 1 from public.gn_entities e where e.owner_id=p_owner_id and e.kind=required.ref->>'kind' and e.id=required.ref->>'id' and e.version::text=required.ref->>'version' and not e.deleted
    )
   ),false) as current) guard
  where j.owner_id=p_owner_id and j.purpose='background' order by j.created_at desc limit 20
 ) q;
 return jsonb_build_object('configured',c.settings ? 'model','enabled',c.enabled,'state',case when not(c.settings ? 'model') then 'unconfigured' when not c.enabled then 'disabled' when (c.settings->>'pricingExpiresAt')::timestamptz<=now() then 'pricing_expired' else 'ready' end,'month',to_char(month,'YYYY-MM'),'spentMicrousd',coalesce(b.spent_microusd,0),'reservedMicrousd',coalesce(b.held_microusd,0),'uncertainMicrousd',coalesce(b.uncertain_microusd,0),'admissionLimitMicrousd',13500000,'hardLimitMicrousd',15000000,'jobs',jobs);
end $$;
