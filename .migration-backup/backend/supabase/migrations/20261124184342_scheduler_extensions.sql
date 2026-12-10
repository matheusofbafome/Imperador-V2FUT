-- Hosted dependencies for the private study scheduler. No job is activated here.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

-- The HTTP queue can briefly contain the dedicated trigger token.
-- Only database administrators need this infrastructure, never app roles.
revoke all on schema cron,net from public,anon,authenticated;
revoke all on all tables in schema cron,net from public,anon,authenticated;
revoke all on all sequences in schema cron,net from public,anon,authenticated;
revoke execute on all functions in schema cron,net from public,anon,authenticated;
grant usage on schema cron,net to postgres;
grant all on all tables in schema cron,net to postgres;
grant all on all sequences in schema cron,net to postgres;
grant execute on all functions in schema cron,net to postgres;
