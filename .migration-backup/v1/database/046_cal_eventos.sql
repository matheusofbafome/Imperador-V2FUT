-- CAL-02/04/05: compromissos independentes no calendário, com origem externa (ICS) e deduplicação.
-- Aditiva e idempotente. Cada compromisso pertence a um âmbito (privacidade); nenhuma tarefa artificial.
CREATE TABLE IF NOT EXISTS calendar_events (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 180),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 300),
  all_day boolean NOT NULL DEFAULT false,
  start_date date NOT NULL,
  end_date date NOT NULL,
  start_time text CHECK (start_time IS NULL OR start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text CHECK (end_time IS NULL OR end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  timezone text NOT NULL,
  nature text NOT NULL DEFAULT 'fixed' CHECK (nature IN ('fixed','flexible')),
  recurrence text NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none','daily','weekly','monthly','yearly')),
  recurrence_until date,
  alert_minutes integer CHECK (alert_minutes IS NULL OR alert_minutes BETWEEN 0 AND 10080),
  external_source text CHECK (external_source IS NULL OR external_source IN ('ics','google','outlook')),
  external_id text,
  external_calendar text,
  external_state text CHECK (external_state IS NULL OR external_state IN ('imported','changed_upstream','removed_upstream')),
  external_synced_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  source text NOT NULL CHECK (source IN ('user','atena','dot')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  UNIQUE(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope),
  CONSTRAINT calendar_event_order CHECK (end_date >= start_date),
  CONSTRAINT calendar_event_times CHECK ((all_day AND start_time IS NULL AND end_time IS NULL) OR (NOT all_day AND start_time IS NOT NULL AND end_time IS NOT NULL)),
  CONSTRAINT calendar_event_external CHECK ((external_source IS NULL) = (external_id IS NULL))
);
CREATE INDEX IF NOT EXISTS calendar_events_range ON calendar_events(owner_id,scope,start_date) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS calendar_events_external_identity ON calendar_events(owner_id,scope,external_source,external_id) WHERE external_id IS NOT NULL AND deleted_at IS NULL;
SELECT imperador_allow('command_receipts','receipt_command_type','command_type', ARRAY['calendarEvent.create','calendarEvent.update','calendarEvent.delete','calendarImport.ics','dayPlan.schedule']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type', ARRAY['calendarEvent.created','calendarEvent.updated','calendarEvent.deleted','calendarImport.completed','dayPlan.scheduled']);
SELECT imperador_allow('mutation_audit','mutation_audit_target_type_check','target_type', ARRAY['calendarEvent']);
UPDATE schema_version SET version = 46 WHERE singleton = true;
