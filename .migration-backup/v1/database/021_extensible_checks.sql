-- Orquestração multiagente (06/12/2026): listas fechadas de comandos, eventos e alvos de auditoria passam a ser
-- estendidas de forma ADITIVA e independente de ordem. Migrações 022+ nunca reescrevem a lista inteira: chamam
--   SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['novo.comando']);
--   SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['novo.evento']);
--   SELECT imperador_allow('mutation_audit', 'mutation_audit_target_type_check', 'target_type', ARRAY['novoAlvo']);
-- A função lê os valores já permitidos na definição atual da restrição, une com os novos e recria a restrição.
CREATE OR REPLACE FUNCTION imperador_allow(target_table text, constraint_name text, target_column text, additions text[])
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE
  definition text;
  current_values text[];
  merged_sql text;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO definition
    FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
   WHERE t.relname = target_table AND c.conname = constraint_name AND c.contype = 'c';
  IF definition IS NULL THEN
    RAISE EXCEPTION 'Restrição % não encontrada em %', constraint_name, target_table;
  END IF;
  SELECT coalesce(array_agg(m[1]), ARRAY[]::text[]) INTO current_values
    FROM regexp_matches(definition, '''([^'']+)''', 'g') AS m;
  SELECT string_agg(quote_literal(v), ', ' ORDER BY v) INTO merged_sql
    FROM (SELECT DISTINCT unnest(current_values || additions) AS v) AS u;
  EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', target_table, constraint_name);
  EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (%I = ANY (ARRAY[%s]::text[]))', target_table, constraint_name, target_column, merged_sql);
END;
$fn$;
UPDATE schema_version SET version = 21 WHERE singleton = true;
