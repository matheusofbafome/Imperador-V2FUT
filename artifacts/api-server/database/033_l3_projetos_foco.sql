-- L3 Projetos, Foco e descanso (lapidação de vida real). Use imperador_allow() para listas fechadas; acrescente SQL ACIMA da linha final.
-- Descarte em cascata de projeto sem progresso (comando project.discard, evento project.discarded).
SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['project.discard']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['project.discarded']);
UPDATE schema_version SET version = 33 WHERE singleton = true;
