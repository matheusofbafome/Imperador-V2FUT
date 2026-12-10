-- ACO-01..04: intervalos livres, modos de recorrência, ações na checagem, data real de resolução.
-- Aditiva e idempotente. interval_days continua existindo como aproximação em dias (compatibilidade com leitores antigos).
ALTER TABLE followups DROP CONSTRAINT IF EXISTS followups_interval_days_check;
ALTER TABLE followups DROP CONSTRAINT IF EXISTS followups_interval_days_range;
ALTER TABLE followups ADD CONSTRAINT followups_interval_days_range CHECK (interval_days BETWEEN 1 AND 3650);
ALTER TABLE followups ADD COLUMN IF NOT EXISTS interval_unit text NOT NULL DEFAULT 'days';
ALTER TABLE followups DROP CONSTRAINT IF EXISTS followup_interval_unit;
ALTER TABLE followups ADD CONSTRAINT followup_interval_unit CHECK (interval_unit IN ('hours','days','weeks','months'));
-- NULL = usar interval_days (linhas e inserções legadas).
ALTER TABLE followups ADD COLUMN IF NOT EXISTS interval_value integer;
ALTER TABLE followups DROP CONSTRAINT IF EXISTS followup_interval_value;
ALTER TABLE followups ADD CONSTRAINT followup_interval_value CHECK (interval_value IS NULL OR interval_value BETWEEN 1 AND 8760);
ALTER TABLE followups ADD COLUMN IF NOT EXISTS recurrence_mode text NOT NULL DEFAULT 'after_contact';
ALTER TABLE followups DROP CONSTRAINT IF EXISTS followup_recurrence_mode;
ALTER TABLE followups ADD CONSTRAINT followup_recurrence_mode CHECK (recurrence_mode IN ('fixed','after_contact','date'));
ALTER TABLE followups ADD COLUMN IF NOT EXISTS next_check_time text;
ALTER TABLE followups DROP CONSTRAINT IF EXISTS followup_check_time;
ALTER TABLE followups ADD CONSTRAINT followup_check_time CHECK (next_check_time IS NULL OR next_check_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE followups ADD COLUMN IF NOT EXISTS resolved_date date;
ALTER TABLE followups ADD COLUMN IF NOT EXISTS paused_reason text;
-- Histórico de cada ocorrência: data prevista originalmente x data real do desfecho.
CREATE TABLE IF NOT EXISTS followup_checks (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  followup_id uuid NOT NULL,
  task_id uuid,
  occurrence integer,
  action text NOT NULL CHECK (action IN ('verified','waiting','remind_later','postpone','skip','pause','resolve')),
  scheduled_date date,
  actual_date date NOT NULL,
  until_date date,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  operation_id uuid,
  created_at timestamptz NOT NULL,
  UNIQUE(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,followup_id) REFERENCES followups(owner_id,scope,id)
);
CREATE INDEX IF NOT EXISTS followup_checks_by_rule ON followup_checks(owner_id,scope,followup_id,created_at);
SELECT imperador_allow('command_receipts','receipt_command_type','command_type', ARRAY['followup.check']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type', ARRAY['followup.checked']);
UPDATE schema_version SET version = 45 WHERE singleton = true;
