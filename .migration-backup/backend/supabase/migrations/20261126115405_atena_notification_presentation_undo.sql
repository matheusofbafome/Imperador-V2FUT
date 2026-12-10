-- CLI execution blocked by Windows Application Control; manual migration fallback authorized.
-- Ignore only display receipts. Reading, snooze, dismissal and other edits stay protected.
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
  if old.id is null or old.deleted or (case when old.kind='notification' then old.version<(entry->>'afterVersion')::bigint or (old.data-array['lastPresentedAt','lastPresentedVersion']) is distinct from ((entry->'after')-array['lastPresentedAt','lastPresentedVersion']) else old.version<>(entry->>'afterVersion')::bigint or old.data is distinct from entry->'after' end) then raise exception 'AI_UNDO_CHANGED';end if;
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
