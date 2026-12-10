-- FOC-02/05/06 + EST-15: motor de sessão compartilhado (uma execução cronometrada por pessoa), configuração do
-- Pomodoro, tempo lançado à mão e reclassificação de trechos. Aditiva; compatível com sessões históricas.
ALTER TABLE focus_executions ADD COLUMN IF NOT EXISTS config jsonb;
ALTER TABLE focus_executions ADD COLUMN IF NOT EXISTS manual boolean NOT NULL DEFAULT false;
SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['focus.reclassify','focus.record']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['focus.reclassified','focus.recorded']);
UPDATE schema_version SET version = 50 WHERE singleton = true;
