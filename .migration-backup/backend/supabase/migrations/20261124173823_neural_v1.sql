-- Gerenciador Neural V1. No owner identity or private seed belongs in this migration.
create schema if not exists gn_private;
revoke all on schema gn_private from public, anon, authenticated;

create table public.gn_allowed_owner (
  user_id uuid primary key references auth.users(id) on delete restrict,
  active boolean not null default true,
  singleton boolean not null default true check (singleton),
  unique(singleton),
  created_at timestamptz not null default now()
);
create table public.gn_workspace (
  owner_id uuid primary key references public.gn_allowed_owner(user_id),
  revision bigint not null default 0 check(revision>=0),
  updated_at timestamptz not null default now()
);
create table public.gn_entities (
  owner_id uuid not null references public.gn_allowed_owner(user_id),
  kind text not null check(kind in ('project','project_section','project_relation','project_event','milestone','task','task_view','task_batch','followup','followup_policy','followup_deferred','day_context','day_plan','planning_batch','day_block','daily_review','automation','notification','source','knowledge_import','study_subject','study_material','study_schedule','study_plan','study_log','active_focus','study_review','study_review_log','routine','routine_occurrence','routine_log','routine_batch','health_checkin','health_batch','health_factor','health_preferences','finance_account','finance_category','finance_obligation','finance_series','finance_transaction','finance_operation','finance_budget','finance_budget_operation','finance_planning','runtime_preferences')),
  id text not null check(length(id) between 1 and 160),
  scope text not null check(scope in ('pessoal','profissional')),
  area text not null,
  version bigint not null check(version>0),
  data jsonb not null check(jsonb_typeof(data)='object' and octet_length(data::text)<=262144),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key(owner_id,kind,id),
  check(data->>'id'=id),
  check((area='profissional')=(scope='profissional'))
);
create index gn_entities_scope on public.gn_entities(owner_id,scope,kind) where not deleted;
create unique index gn_source_identity on public.gn_entities(owner_id,scope,(data->>'sourceKey')) where kind='source' and not deleted and data ? 'sourceKey';
create unique index gn_finance_occurrence on public.gn_entities(owner_id,(data->>'seriesId'),(data->>'occurrenceIndex')) where kind='finance_obligation' and not deleted and data ? 'seriesId';
create table public.gn_links (
  owner_id uuid not null,
  from_kind text not null,from_id text not null,
  to_kind text not null,to_id text not null,
  relation text not null,scope text not null check(scope in ('pessoal','profissional')),
  primary key(owner_id,from_kind,from_id,to_kind,to_id,relation),
  foreign key(owner_id,from_kind,from_id) references public.gn_entities(owner_id,kind,id) deferrable initially deferred,
  foreign key(owner_id,to_kind,to_id) references public.gn_entities(owner_id,kind,id) deferrable initially deferred
);
create index gn_links_target on public.gn_links(owner_id,to_kind,to_id);
create table public.gn_operations (
  owner_id uuid not null references public.gn_allowed_owner(user_id),
  operation_id text not null check(length(operation_id) between 1 and 160),
  request_hash text not null check(request_hash ~ '^[0-9a-f]{64}$'),
  base_revision bigint not null,
  result jsonb not null,
  reason text not null default '' check(length(reason)<=300),
  created_at timestamptz not null default now(),
  primary key(owner_id,operation_id)
);
-- Ledger is a protected projection, not a second editable source of balances.
create table public.gn_financial_entries (
  owner_id uuid not null,
  transaction_kind text not null default 'finance_transaction' check(transaction_kind='finance_transaction'),
  transaction_id text not null,
  leg text not null check(leg in ('debit','credit')),
  account_kind text not null default 'finance_account' check(account_kind='finance_account'),
  account_id text not null,
  signed_cents bigint not null check(signed_cents<>0 and abs(signed_cents)<=9007199254740991),
  currency text not null check(currency in ('EUR','BRL','USD')),
  effective_date date not null,
  reversed_at timestamptz,
  primary key(owner_id,transaction_id,leg),
  foreign key(owner_id,transaction_kind,transaction_id) references public.gn_entities(owner_id,kind,id),
  foreign key(owner_id,account_kind,account_id) references public.gn_entities(owner_id,kind,id)
);

alter table public.gn_allowed_owner enable row level security;
alter table public.gn_workspace enable row level security;
alter table public.gn_entities enable row level security;
alter table public.gn_links enable row level security;
alter table public.gn_operations enable row level security;
alter table public.gn_financial_entries enable row level security;
create policy owner_allowlist_read on public.gn_allowed_owner for select to authenticated using(user_id=(select auth.uid()) and active);
create policy owner_workspace_read on public.gn_workspace for select to authenticated using(owner_id=(select auth.uid()) and exists(select 1 from public.gn_allowed_owner a where a.user_id=owner_id and a.active));
create policy owner_entities_read on public.gn_entities for select to authenticated using(owner_id=(select auth.uid()) and exists(select 1 from public.gn_allowed_owner a where a.user_id=owner_id and a.active));
create policy owner_links_read on public.gn_links for select to authenticated using(owner_id=(select auth.uid()) and exists(select 1 from public.gn_allowed_owner a where a.user_id=owner_id and a.active));
create policy owner_operations_read on public.gn_operations for select to authenticated using(owner_id=(select auth.uid()) and exists(select 1 from public.gn_allowed_owner a where a.user_id=owner_id and a.active));
create policy owner_entries_read on public.gn_financial_entries for select to authenticated using(owner_id=(select auth.uid()) and exists(select 1 from public.gn_allowed_owner a where a.user_id=owner_id and a.active));
revoke all on public.gn_allowed_owner,public.gn_workspace,public.gn_entities,public.gn_links,public.gn_operations,public.gn_financial_entries from public,anon,authenticated;
grant select on public.gn_allowed_owner,public.gn_workspace,public.gn_entities,public.gn_links,public.gn_operations,public.gn_financial_entries to authenticated;
grant all on public.gn_allowed_owner,public.gn_workspace,public.gn_entities,public.gn_links,public.gn_operations,public.gn_financial_entries to service_role;

create function gn_private.is_date(value text) returns boolean language plpgsql immutable set search_path='' as $$
begin
  return coalesce(value ~ '^\d{4}-\d{2}-\d{2}$' and to_char(value::date,'YYYY-MM-DD')=value,false);
exception when others then return false;
end $$;
create function gn_private.cents(value jsonb, allow_zero boolean default false) returns bigint language plpgsql immutable set search_path='' as $$
declare result bigint;
begin
  if value is null or jsonb_typeof(value)<>'number' or value::text !~ '^-?[0-9]+$' then raise exception 'INVALID_MONEY';end if;
  result:=(value::text)::bigint;
  if abs(result)>9007199254740991 or (not allow_zero and result<=0) then raise exception 'INVALID_MONEY';end if;
  return result;
end $$;

create function gn_private.validate_projection(p_owner uuid,p_today date) returns void language plpgsql set search_path='' as $$
declare r record; d jsonb; a jsonb; b jsonb; obligation jsonb; total numeric; currency text;
begin
  if exists(select 1 from public.gn_links l join public.gn_entities f on(f.owner_id=l.owner_id and f.kind=l.from_kind and f.id=l.from_id) join public.gn_entities t on(t.owner_id=l.owner_id and t.kind=l.to_kind and t.id=l.to_id) where l.owner_id=p_owner and (f.deleted or t.deleted or f.scope<>t.scope or l.scope<>f.scope)) then raise exception 'INVALID_REFERENCE';end if;
  for r in select * from public.gn_entities where owner_id=p_owner and not deleted loop
    d:=r.data;
    if (coalesce(d->>'area',r.area)='profissional')<>(r.scope='profissional') or (d ? 'ambito' and d->>'ambito'<>r.scope) then raise exception 'SCOPE_MISMATCH';end if;
    if r.kind in ('study_subject','study_plan','study_schedule','study_log','study_review','study_material','active_focus','health_checkin','health_batch','health_factor') and r.scope<>'pessoal' then raise exception 'SCOPE_MISMATCH';end if;
    if r.kind='task' then
      if coalesce(d->>'title','')='' or coalesce(d->>'status','') not in('inbox','a_fazer','em_andamento','aguardando','concluida','cancelada') then raise exception 'INVALID_TASK';end if;
      if d->>'dueType' not in('prazo','meta') or (coalesce(d->>'date','')<>'' and not gn_private.is_date(d->>'date')) then raise exception 'INVALID_DATE';end if;
      if coalesce(d->>'parentId','')<>'' and not exists(select 1 from public.gn_entities p where p.owner_id=p_owner and p.kind='task' and p.id=d->>'parentId' and not p.deleted and p.scope=r.scope and coalesce(p.data->>'parentId','')='' and coalesce(p.data->>'project','')=coalesce(d->>'project','') and p.id<>r.id) then raise exception 'INVALID_PARENT';end if;
    elsif r.kind='finance_account' then
      perform gn_private.cents(d->'openingCents',true);
      if coalesce(d->>'currency','') not in('EUR','BRL','USD') or not gn_private.is_date(d->>'openingDate') or (d->>'openingDate')::date>p_today then raise exception 'INVALID_ACCOUNT';end if;
    elsif r.kind='finance_obligation' then
      perform gn_private.cents(d->'amountCents');
      if coalesce(d->>'direction','') not in('pay','receive') or coalesce(d->>'currency','') not in('EUR','BRL','USD') or not gn_private.is_date(d->>'dueDate') then raise exception 'INVALID_OBLIGATION';end if;
      select c.data into a from public.gn_entities c where c.owner_id=p_owner and c.kind='finance_category' and c.id=d->>'categoryId' and not c.deleted and c.scope=r.scope;
      if a is null or a->>'direction'<>d->>'direction' then raise exception 'INVALID_CATEGORY';end if;
      select coalesce(sum((t.data->>'cents')::numeric),0) into total from public.gn_entities t where t.owner_id=p_owner and t.kind='finance_transaction' and not t.deleted and t.data->>'obligation'=r.id and not coalesce((t.data->>'reversed')::boolean,false);
      if total>(d->>'amountCents')::numeric or (total>0 and coalesce((d->>'cancelled')::boolean,false)) then raise exception 'OVER_SETTLEMENT';end if;
    elsif r.kind='finance_transaction' then
      perform gn_private.cents(d->'cents');
      if coalesce(d->>'kind','') not in('payment','receipt','transfer') or not gn_private.is_date(d->>'date') or (d->>'date')::date>p_today then raise exception 'INVALID_TRANSACTION';end if;
      a:=null;b:=null;obligation:=null;
      if coalesce(d->>'from','')<>'' then select q.data into a from public.gn_entities q where q.owner_id=p_owner and q.kind='finance_account' and q.id=d->>'from' and not q.deleted and q.scope=r.scope;end if;
      if coalesce(d->>'to','')<>'' then select q.data into b from public.gn_entities q where q.owner_id=p_owner and q.kind='finance_account' and q.id=d->>'to' and not q.deleted and q.scope=r.scope;end if;
      if (coalesce(d->>'from','')<>'' and a is null) or (coalesce(d->>'to','')<>'' and b is null) or (a is null and b is null) then raise exception 'INVALID_ACCOUNT';end if;
      currency:=coalesce(a->>'currency',b->>'currency');
      if (a is not null and b is not null and (a->>'currency'<>b->>'currency' or d->>'from'=d->>'to')) or d->>'currency'<>currency then raise exception 'CURRENCY_MISMATCH';end if;
      if (a is not null and (d->>'date')::date<(a->>'openingDate')::date) or (b is not null and (d->>'date')::date<(b->>'openingDate')::date) then raise exception 'BEFORE_OPENING';end if;
      if d->>'kind'='transfer' then if a is null or b is null or coalesce(d->>'obligation','')<>'' then raise exception 'INVALID_TRANSFER';end if;
      else
        select o.data into obligation from public.gn_entities o where o.owner_id=p_owner and o.kind='finance_obligation' and o.id=d->>'obligation' and not o.deleted and o.scope=r.scope;
        if obligation is null or obligation->>'currency'<>currency then raise exception 'INVALID_OBLIGATION';end if;
        if (d->>'kind'='payment' and (obligation->>'direction'<>'pay' or a is null or b is not null)) or (d->>'kind'='receipt' and (obligation->>'direction'<>'receive' or b is null or a is not null)) then raise exception 'INVALID_DIRECTION';end if;
      end if;
    end if;
  end loop;
  if exists(with recursive edges as(select data->>'from' a,data->>'to' b,data->>'type' t from public.gn_entities where owner_id=p_owner and kind='project_relation' and not deleted and data->>'type' in('depends_on','parent_of')), walk(a,b,t,path,cycle) as(select edge.a,edge.b,edge.t,array[edge.a,edge.b],edge.a=edge.b from edges edge union all select w.a,e.b,w.t,w.path||e.b,e.b=any(w.path) from walk w join edges e on e.a=w.b and e.t=w.t where not w.cycle and cardinality(w.path)<1001) select 1 from walk where cycle) then raise exception 'PROJECT_CYCLE';end if;
  if exists(with recursive edges as(select e.id a,x.value b from public.gn_entities e cross join lateral jsonb_array_elements_text(coalesce(e.data->'dependsOn','[]')) x where e.owner_id=p_owner and e.kind='task' and not e.deleted), walk(a,b,path,cycle) as(select edge.a,edge.b,array[edge.a,edge.b],edge.a=edge.b from edges edge union all select w.a,e.b,w.path||e.b,e.b=any(w.path) from walk w join edges e on e.a=w.b where not w.cycle and cardinality(w.path)<1001) select 1 from walk where cycle) then raise exception 'TASK_CYCLE';end if;
  if exists(select data->>'followupId' from public.gn_entities where owner_id=p_owner and kind='task' and not deleted and coalesce(data->>'followupId','')<>'' and data->>'status' not in('concluida','cancelada') and not coalesce((data->>'archived')::boolean,false) group by data->>'followupId' having count(*)>1) then raise exception 'MULTIPLE_OPEN_CHECKS';end if;
end $$;

create function public.gn_bootstrap() returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); result jsonb;
begin
  if uid is null or not exists(select 1 from public.gn_allowed_owner where user_id=uid and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
  select jsonb_build_object('schemaVersion',1,'revision',coalesce((select revision from public.gn_workspace where owner_id=uid),0),'serverTime',now(),'entities',coalesce(jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'scope',e.scope,'area',e.area,'version',e.version,'data',e.data,'deleted',e.deleted,'updatedAt',e.updated_at)),'[]'::jsonb)) into result from public.gn_entities e where owner_id=uid;
  return result;
end $$;

create function public.gn_commit(p_owner uuid,p_operation_id text,p_request_hash text,p_base_revision bigint,p_scope text,p_changes jsonb,p_links jsonb,p_finance jsonb default '[]',p_reason text default '') returns jsonb language plpgsql security invoker set search_path='' as $$
declare rev bigint; prior public.gn_operations%rowtype; c jsonb; old public.gn_entities%rowtype; d jsonb; intent jsonb; result jsonb; receipts jsonb:='[]';new_version bigint;today date;tz text;
begin
  -- Callable only by service_role. Identity is derived by gn-api, never by a browser payload.
  if not exists(select 1 from public.gn_allowed_owner where user_id=p_owner and active) then raise exception 'FORBIDDEN' using errcode='42501';end if;
  if p_scope not in('pessoal','profissional') or jsonb_typeof(p_changes)<>'array' or jsonb_array_length(p_changes)>1000 or jsonb_typeof(p_links)<>'array' or length(p_operation_id) not between 1 and 160 or p_request_hash !~ '^[0-9a-f]{64}$' then raise exception 'INVALID_COMMAND';end if;
  insert into public.gn_workspace(owner_id) values(p_owner) on conflict do nothing;
  select revision into rev from public.gn_workspace where owner_id=p_owner for update;
  select * into prior from public.gn_operations where owner_id=p_owner and operation_id=p_operation_id;
  if found then if prior.request_hash<>p_request_hash then raise exception 'IDEMPOTENCY_CONFLICT';end if;return prior.result||jsonb_build_object('replayed',true);end if;
  if rev<>p_base_revision then raise exception 'STALE_VERSION';end if;
  if (select count(*) from public.gn_entities where owner_id=p_owner)+jsonb_array_length(p_changes)>21000 then raise exception 'ENTITY_LIMIT';end if;
  select coalesce(data->>'timezone','UTC') into tz from public.gn_entities where owner_id=p_owner and kind='runtime_preferences' and not deleted and data ? 'timezone' limit 1;
  today:=(now() at time zone coalesce(tz,'UTC'))::date;
  for c in select value from jsonb_array_elements(p_changes) loop
    d:=c->'data';select * into old from public.gn_entities where owner_id=p_owner and kind=c->>'kind' and id=c->>'id';
    if old.id is not null then
      if old.scope<>p_scope or old.version is distinct from (c->>'expectedVersion')::bigint then raise exception 'STALE_VERSION';end if;
      if old.kind='finance_account' and exists(select 1 from public.gn_entities where owner_id=p_owner and kind='finance_transaction' and (data->>'from'=old.id or data->>'to'=old.id)) and (old.data->'currency' is distinct from d->'currency' or old.data->'openingCents' is distinct from d->'openingCents' or old.data->'openingDate' is distinct from d->'openingDate') then raise exception 'ACCOUNT_BASE_IMMUTABLE';end if;
      if old.kind in('finance_operation','finance_budget_operation','study_log','study_review_log','routine_log','project_event','knowledge_import') and (old.data<>d or coalesce((c->>'deleted')::boolean,false)) then raise exception 'IMMUTABLE_HISTORY';end if;
      if old.kind='finance_transaction' then
        select value into intent from jsonb_array_elements(p_finance) where value->>'type'='reverse' and value->'input'->>'transactionId'=old.id limit 1;
        if intent is null or coalesce((old.data->>'reversed')::boolean,false) or not coalesce((d->>'reversed')::boolean,false) or (old.data-'reversed'-'reversalId'-'reversalDate'-'reversalReason')<>(d-'reversed'-'reversalId'-'reversalDate'-'reversalReason') or d->>'reversalId'<>intent->>'id' or coalesce(d->>'reversalReason','')='' then raise exception 'IMMUTABLE_TRANSACTION';end if;
      end if;
    elsif c->>'expectedVersion' is not null then raise exception 'STALE_VERSION';end if;
    if c->>'scope'<>p_scope or d->>'id'<>c->>'id' then raise exception 'SCOPE_MISMATCH';end if;
    if c->>'kind' in('finance_transaction','finance_operation','finance_obligation','finance_account','finance_series') and coalesce((c->>'deleted')::boolean,false) then raise exception 'FINANCE_DELETE_DENIED';end if;
    if c->>'kind'='finance_transaction' and old.id is null then
      select value into intent from jsonb_array_elements(p_finance) where value->>'id'=c->>'id' and value->>'type' in('settle','transfer') limit 1;
      if intent is null or d->'cents' is distinct from intent->'input'->'cents' or d->>'date'<>intent->'input'->>'date' or coalesce((d->>'reversed')::boolean,false) then raise exception 'TYPED_FINANCE_REQUIRED';end if;
      if intent->>'type'='settle' and (d->>'obligation'<>intent->'input'->>'obligationId' or coalesce(d->>'from',d->>'to')<>intent->'input'->>'accountId') then raise exception 'TYPED_FINANCE_REQUIRED';end if;
      if intent->>'type'='transfer' and (d->>'kind'<>'transfer' or d->>'from'<>intent->'input'->>'from' or d->>'to'<>intent->'input'->>'to') then raise exception 'TYPED_FINANCE_REQUIRED';end if;
    end if;
    new_version:=coalesce(old.version,0)+1;
    insert into public.gn_entities(owner_id,kind,id,scope,area,version,data,deleted) values(p_owner,c->>'kind',c->>'id',p_scope,c->>'area',new_version,d,coalesce((c->>'deleted')::boolean,false)) on conflict(owner_id,kind,id) do update set area=excluded.area,version=excluded.version,data=excluded.data,deleted=excluded.deleted,updated_at=now();
    receipts:=receipts||jsonb_build_array(jsonb_build_object('id',c->>'id','kind',c->>'kind','scope',p_scope,'area',c->>'area','version',new_version,'data',d,'deleted',coalesce((c->>'deleted')::boolean,false),'updatedAt',now()));
  end loop;
  delete from public.gn_links where owner_id=p_owner;
  insert into public.gn_links(owner_id,from_kind,from_id,to_kind,to_id,relation,scope) select p_owner,x->>'fromKind',x->>'fromId',x->>'toKind',x->>'toId',x->>'type',x->>'scope' from jsonb_array_elements(p_links) x;
  perform gn_private.validate_projection(p_owner,today);
  for c in select value from jsonb_array_elements(p_changes) where value->>'kind'='finance_transaction' loop
    d:=c->'data';
    if not coalesce((d->>'reversed')::boolean,false) then
      if coalesce(d->>'from','')<>'' then insert into public.gn_financial_entries(owner_id,transaction_id,leg,account_id,signed_cents,currency,effective_date) values(p_owner,c->>'id','debit',d->>'from',-gn_private.cents(d->'cents'),d->>'currency',(d->>'date')::date) on conflict do nothing;end if;
      if coalesce(d->>'to','')<>'' then insert into public.gn_financial_entries(owner_id,transaction_id,leg,account_id,signed_cents,currency,effective_date) values(p_owner,c->>'id','credit',d->>'to',gn_private.cents(d->'cents'),d->>'currency',(d->>'date')::date) on conflict do nothing;end if;
    else update public.gn_financial_entries set reversed_at=now() where owner_id=p_owner and transaction_id=c->>'id' and reversed_at is null;end if;
  end loop;
  rev:=rev+1;update public.gn_workspace set revision=rev,updated_at=now() where owner_id=p_owner;
  result:=jsonb_build_object('operationId',p_operation_id,'revision',rev,'entities',receipts,'replayed',false);
  insert into public.gn_operations(owner_id,operation_id,request_hash,base_revision,result,reason) values(p_owner,p_operation_id,p_request_hash,p_base_revision,result,left(coalesce(p_reason,''),300));
  return result;
end $$;
revoke all on function public.gn_bootstrap() from public,anon,authenticated;
grant execute on function public.gn_bootstrap() to authenticated;
revoke all on function public.gn_commit(uuid,text,text,bigint,text,jsonb,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.gn_commit(uuid,text,text,bigint,text,jsonb,jsonb,jsonb,text) to service_role;
revoke all on all functions in schema gn_private from public,anon,authenticated;
grant usage on schema gn_private to service_role;
grant execute on all functions in schema gn_private to service_role;
