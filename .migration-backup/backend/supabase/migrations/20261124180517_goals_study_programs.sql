-- Additive V1 extension: period goals, reviewable exceptions and gradual study programs.
alter table public.gn_entities drop constraint gn_entities_kind_check;
alter table public.gn_entities add constraint gn_entities_kind_check check(kind in ('project','project_section','project_relation','project_event','milestone','task','task_view','task_batch','followup','followup_policy','followup_deferred','day_context','day_plan','planning_batch','day_block','daily_review','automation','notification','source','knowledge_import','study_subject','study_program','study_material','study_schedule','study_plan','study_log','active_focus','study_review','study_review_log','routine','routine_occurrence','routine_log','routine_batch','health_checkin','health_batch','health_factor','health_preferences','finance_account','finance_category','finance_obligation','finance_series','finance_transaction','finance_operation','finance_budget','finance_budget_operation','finance_planning','runtime_preferences'));
create unique index gn_study_occurrence_identity on public.gn_entities(owner_id,(data->>'studyProgramId'),(data->>'studyOccurrenceDate')) where kind='task' and not deleted and coalesce(data->>'studyProgramId','')<>'';
create unique index gn_study_one_open_task on public.gn_entities(owner_id,(data->>'studyProgramId')) where kind='task' and not deleted and coalesce(data->>'studyProgramId','')<>'' and data->>'status' not in ('concluida','cancelada') and not coalesce((data->>'archived')::boolean,false) and coalesce(data->>'archived_at','')='';

create function gn_private.goal_boundary(d jsonb) returns date language plpgsql immutable set search_path='' as $$
declare precision text; day_value text:=coalesce(d->>'targetDate','');month_value text:=coalesce(d->>'targetMonth','');year_value text:=coalesce(d->>'targetYear','');count_values integer;
begin
  count_values:=(day_value<>'')::integer+(month_value<>'')::integer+(year_value<>'')::integer;
  if count_values=0 then return null;end if;
  if count_values<>1 then raise exception 'INVALID_GOAL_PRECISION';end if;
  precision:=coalesce(nullif(d->>'targetPrecision',''),case when month_value<>'' then 'month' when year_value<>'' then 'year' else 'day' end);
  if precision='day' and gn_private.is_date(day_value) then return day_value::date;end if;
  if precision='month' and month_value ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$' then return ((month_value||'-01')::date+interval '1 month -1 day')::date;end if;
  if precision='year' and year_value ~ '^[1-9][0-9]{3}$' then return (year_value||'-12-31')::date;end if;
  raise exception 'INVALID_GOAL_PRECISION';
end $$;
create function gn_private.goal_record_version(k text,id text,d jsonb) returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('id',id,'kind',k,'project',coalesce(d->>'project',''),'date',case when k in('task','milestone') then coalesce(d->>'date','') else '' end,'dueType',case when k='task' then coalesce(d->>'dueType','meta') else '' end,'plannedDate',case when k='task' then coalesce(d->>'plannedDate','') else '' end,'endDate',case when k='study_program' then coalesce(d->>'endDate','') else '' end,'startDate',case when k='study_program' then coalesce(d->>'startDate','') else '' end);
$$;
create function gn_private.validate_context_entity() returns trigger language plpgsql set search_path='' as $$
declare p public.gn_entities%rowtype;s public.gn_entities%rowtype;program public.gn_entities%rowtype;d jsonb:=new.data;e jsonb;boundary date;outside boolean:=false;precision text;goal_value text;expected_project jsonb;expected_record jsonb;needs_review boolean;
begin
  if new.deleted then return new;end if;
  if new.kind='project' then perform gn_private.goal_boundary(d);return new;end if;
  if new.kind='study_program' then
    if new.scope<>'pessoal' or coalesce(d->>'title','')='' or not gn_private.is_date(d->>'startDate') or (coalesce(d->>'endDate','')<>'' and (not gn_private.is_date(d->>'endDate') or d->>'endDate'<d->>'startDate')) then raise exception 'INVALID_STUDY_PROGRAM';end if;
    if jsonb_typeof(d->'days') is distinct from 'array' or jsonb_array_length(d->'days') not between 1 and 7 or exists(select 1 from jsonb_array_elements_text(d->'days') day where day.value !~ '^[0-6]$') or (select count(distinct value) from jsonb_array_elements_text(d->'days'))<>jsonb_array_length(d->'days') then raise exception 'INVALID_STUDY_DAYS';end if;
    if coalesce(d->>'minutes','') !~ '^[0-9]+$' or (d->>'minutes')::integer not between 1 and 1440 then raise exception 'INVALID_STUDY_DURATION';end if;
    select * into p from public.gn_entities where owner_id=new.owner_id and kind='project' and id=d->>'project' and not deleted;
    select * into s from public.gn_entities where owner_id=new.owner_id and kind='study_subject' and id=d->>'subject' and not deleted;
    if p.id is null or s.id is null or p.scope<>new.scope or s.scope<>new.scope then raise exception 'INVALID_STUDY_REFERENCE';end if;
    if coalesce(d->>'section','')<>'' and not exists(select 1 from public.gn_entities where owner_id=new.owner_id and kind='project_section' and id=d->>'section' and not deleted and data->>'project'=p.id) then raise exception 'INVALID_STUDY_SECTION';end if;
    if jsonb_typeof(s.data->'projectIds')='array' and jsonb_array_length(s.data->'projectIds')>0 and not s.data->'projectIds' ? p.id then raise exception 'INVALID_STUDY_PROJECT';end if;
  end if;
  if new.kind='task' and coalesce(d->>'studyProgramId','')<>'' then
    select * into program from public.gn_entities where owner_id=new.owner_id and kind='study_program' and id=d->>'studyProgramId' and not deleted;
    if program.id is null or new.scope<>'pessoal' or program.scope<>new.scope or d->>'project' is distinct from program.data->>'project' or coalesce(d->>'studySubjectId',d->>'subject') is distinct from program.data->>'subject' or coalesce(d->>'section','')<>coalesce(program.data->>'section','') or not gn_private.is_date(d->>'studyOccurrenceDate') then raise exception 'INVALID_STUDY_OCCURRENCE';end if;
    if tg_op='UPDATE' and coalesce(old.data->>'studyProgramId','')<>'' then
      if old.data->>'studyProgramId'<>d->>'studyProgramId' or old.data->>'studyOccurrenceDate' is distinct from d->>'studyOccurrenceDate' then raise exception 'STUDY_IDENTITY_IMMUTABLE';end if;
    elsif d->>'studyOccurrenceDate'<program.data->>'startDate' or (coalesce(program.data->>'endDate','')<>'' and d->>'studyOccurrenceDate'>program.data->>'endDate') or not program.data->'days' @> jsonb_build_array(extract(dow from(d->>'studyOccurrenceDate')::date)::integer) then raise exception 'STUDY_OUTSIDE_RULE';end if;
  end if;
  if new.kind not in('task','milestone','study_program') or coalesce(d->>'project','')='' then return new;end if;
  -- Existing dates are reviewed after a project goal edit, not blocked in a cascading update.
  needs_review:=tg_op='INSERT' or gn_private.goal_record_version(new.kind,new.id,old.data) is distinct from gn_private.goal_record_version(new.kind,new.id,d) or old.data->'goalException' is distinct from d->'goalException';
  if not needs_review or coalesce((d->>'archived')::boolean,false) or coalesce(d->>'archived_at','')<>'' then return new;end if;
  select * into p from public.gn_entities where owner_id=new.owner_id and kind='project' and id=d->>'project' and not deleted;
  if p.id is null or p.scope<>new.scope then raise exception 'INVALID_PROJECT_REFERENCE';end if;
  boundary:=gn_private.goal_boundary(p.data);if boundary is null then return new;end if;
  if new.kind='task' then outside:=(coalesce(d->>'date','')<>'' and(d->>'date')::date>boundary) or(coalesce(d->>'plannedDate','')<>'' and(d->>'plannedDate')::date>boundary);
  elsif new.kind='milestone' then outside:=coalesce(d->>'date','')<>'' and(d->>'date')::date>boundary;
  else outside:=coalesce(d->>'endDate','')<>'' and(d->>'endDate')::date>boundary;end if;
  if not outside then return new;end if;
  e:=d->'goalException';precision:=coalesce(nullif(p.data->>'targetPrecision',''),case when coalesce(p.data->>'targetMonth','')<>'' then 'month' when coalesce(p.data->>'targetYear','')<>'' then 'year' else 'day' end);
  goal_value:=case precision when 'month' then p.data->>'targetMonth' when 'year' then p.data->>'targetYear' else p.data->>'targetDate' end;
  expected_project:=jsonb_build_object('projectId',p.id,'precision',precision,'value',goal_value);expected_record:=gn_private.goal_record_version(new.kind,new.id,d);
  if e is null or e->'confirmed' is distinct from 'true'::jsonb or e->>'kind' is distinct from new.kind or e->>'projectId' is distinct from p.id or coalesce(length(trim(e->>'reason')),0) not between 1 and 300 or coalesce(e->>'confirmedAt','')='' or left(coalesce(e->>'projectVersion',''),8)<>'goal-v1:' or left(coalesce(e->>'recordVersion',''),10)<>'record-v1:' then raise exception 'PROJECT_GOAL_WARNING';end if;
  if substring(e->>'projectVersion' from 9)::jsonb is distinct from expected_project or substring(e->>'recordVersion' from 11)::jsonb is distinct from expected_record or(e->>'fingerprint')::jsonb is distinct from jsonb_build_object('projectVersion',e->>'projectVersion','recordVersion',e->>'recordVersion') then raise exception 'PROJECT_GOAL_WARNING';end if;
  perform(e->>'confirmedAt')::timestamptz;
  return new;
end $$;
create constraint trigger gn_context_entity_check after insert or update on public.gn_entities deferrable initially deferred for each row execute function gn_private.validate_context_entity();
revoke all on function gn_private.goal_boundary(jsonb),gn_private.goal_record_version(text,text,jsonb),gn_private.validate_context_entity() from public,anon,authenticated;
grant execute on function gn_private.goal_boundary(jsonb),gn_private.goal_record_version(text,text,jsonb),gn_private.validate_context_entity() to service_role;
