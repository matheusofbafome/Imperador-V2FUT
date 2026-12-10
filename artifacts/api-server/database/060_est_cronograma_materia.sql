-- 060 — Cronograma na matéria (EST-28): agendar atividade gera tarefa vinculada, sem exigir projeto/programa.
-- Comando novo: studyActivity.schedule. Evento: studyActivity.scheduled.
SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['studyActivity.schedule']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['studyActivity.scheduled']);
UPDATE schema_version SET version = 60 WHERE singleton = true;
