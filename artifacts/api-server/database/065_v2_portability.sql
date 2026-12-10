-- Recuperação explícita, validada e atribuída; nenhuma tabela paralela de dados.
SELECT imperador_allow('command_receipts','receipt_command_type','command_type', ARRAY['portability.import','portability.restore']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type', ARRAY['portability.imported','portability.restored']);
SELECT imperador_allow('mutation_audit','mutation_audit_target_type_check','target_type', ARRAY['portability']);
UPDATE schema_version SET version=65 WHERE singleton=true;
