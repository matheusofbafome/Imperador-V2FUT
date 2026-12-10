-- Migração 029 reservada pelo orquestrador (rodada multiagente 2, 06/12/2026) para a frente G4 Projetos e Finanças.
-- Listas fechadas: use SELECT imperador_allow('tabela', 'restricao', 'coluna', ARRAY['valor']); nunca reescreva listas inteiras.
-- Acrescente o SQL da frente ACIMA da linha final. Não crie migrações 031+.
-- G4.F1 Importação: janela de casamento por lote e desfazer lote inteiro (estornos auditados; linhas liberadas).
ALTER TABLE finance_import_batches
 ADD COLUMN match_window_days integer NOT NULL DEFAULT 3 CHECK(match_window_days BETWEEN 0 AND 15),
 ADD COLUMN undone_at timestamptz,
 ADD COLUMN undo_reason text CHECK(length(undo_reason) BETWEEN 1 AND 300),
 ADD COLUMN undo_source text CHECK(undo_source IN ('user','atena','dot')),
 ADD COLUMN undo_operation_id uuid,
 ADD CONSTRAINT finance_import_batches_undo_complete CHECK((undone_at IS NULL) = (undo_reason IS NULL AND undo_source IS NULL AND undo_operation_id IS NULL));
-- G4.F2 Planejamento avançado: horizonte de até 10 anos e planejamento (regime, câmbio declarado, sensibilidade).
ALTER TABLE finance_scenarios DROP CONSTRAINT IF EXISTS finance_scenarios_months_check;
ALTER TABLE finance_scenarios
 ADD CONSTRAINT finance_scenarios_months_check CHECK(months BETWEEN 1 AND 120),
 ADD COLUMN planning jsonb CHECK(planning IS NULL OR jsonb_typeof(planning) = 'object');
SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['financeImport.undo']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['financeImport.undone']);
UPDATE schema_version SET version = 29 WHERE singleton = true;
