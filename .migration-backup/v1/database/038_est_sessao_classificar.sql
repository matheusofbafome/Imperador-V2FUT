-- EST-02: classificação posterior de uma sessão de estudo (matéria, tópico, tarefa, fonte).
-- Registrar em store.ts / serverless-db.ts / backup-lib.mjs na integração (coordenador).
SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['studySession.classify']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['studySession.classified']);
UPDATE schema_version SET version = 38 WHERE singleton = true;
