ALTER TABLE tasks ADD COLUMN waiting_reason text NOT NULL DEFAULT '' CHECK (char_length(waiting_reason) <= 1000);
ALTER TABLE tasks ADD COLUMN due_kind text NOT NULL DEFAULT 'unspecified' CHECK (due_kind IN ('unspecified','target','external'));
ALTER TABLE tasks ADD COLUMN due_source text NOT NULL DEFAULT '' CHECK (char_length(due_source) <= 2000);
ALTER TABLE tasks ADD COLUMN due_time text CHECK (due_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE tasks ADD COLUMN planned_date date CHECK (planned_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31');
ALTER TABLE tasks ADD COLUMN planned_time text CHECK (planned_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE tasks ADD COLUMN planning_flexible boolean NOT NULL DEFAULT false;
ALTER TABLE tasks ADD COLUMN rest_day_exception text NOT NULL DEFAULT '' CHECK (char_length(rest_day_exception) <= 500);
ALTER TABLE tasks ADD COLUMN archived_at timestamptz;
ALTER TABLE tasks ADD COLUMN state_revision integer NOT NULL DEFAULT 0 CHECK (state_revision >= 0);
ALTER TABLE tasks ADD COLUMN state_status text NOT NULL DEFAULT 'open' CHECK (state_status IN ('inbox','open','in_progress','waiting','completed','cancelled'));
ALTER TABLE tasks ADD CONSTRAINT task_waiting_reason CHECK (status <> 'waiting' OR char_length(btrim(waiting_reason)) > 0);
ALTER TABLE tasks ADD CONSTRAINT task_external_source CHECK (due_kind <> 'external' OR char_length(btrim(due_source)) > 0);
ALTER TABLE tasks ADD CONSTRAINT task_time_requires_date CHECK (due_time IS NULL OR due_date IS NOT NULL);
ALTER TABLE tasks ADD CONSTRAINT task_schedule_complete CHECK (planned_time IS NULL OR (planned_date IS NOT NULL AND estimate_minutes IS NOT NULL));
ALTER TABLE tasks ADD CONSTRAINT task_schedule_options CHECK (planned_date IS NOT NULL OR (NOT planning_flexible AND rest_day_exception=''));
DROP INDEX one_open_followup_task;
CREATE UNIQUE INDEX one_open_followup_task ON tasks(owner_id,scope,followup_id)
  WHERE followup_id IS NOT NULL AND status NOT IN ('completed','cancelled') AND deleted_at IS NULL AND archived_at IS NULL;
CREATE TABLE task_checklist (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  task_id uuid NOT NULL,
  text text NOT NULL CHECK (char_length(btrim(text)) BETWEEN 1 AND 300),
  done boolean NOT NULL DEFAULT false,
  subtask_id uuid,
  position integer NOT NULL CHECK (position >= 0),
  FOREIGN KEY(owner_id,scope,task_id) REFERENCES tasks(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,subtask_id) REFERENCES tasks(owner_id,scope,id),
  CHECK (subtask_id IS NULL OR subtask_id <> task_id)
);
CREATE UNIQUE INDEX checklist_conversion_unique ON task_checklist(owner_id,scope,subtask_id) WHERE subtask_id IS NOT NULL;
CREATE INDEX checklist_task_order ON task_checklist(owner_id,scope,task_id,position,id);
CREATE TABLE task_saved_views (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  view text NOT NULL CHECK (view IN ('list','kanban','calendar')),
  filters jsonb NOT NULL CHECK (jsonb_typeof(filters)='object'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
CREATE TABLE task_batches (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  task_ids uuid[] NOT NULL CHECK (cardinality(task_ids) BETWEEN 1 AND 100),
  before_state jsonb NOT NULL CHECK (jsonb_typeof(before_state)='object'),
  after_guard jsonb NOT NULL CHECK (jsonb_typeof(after_guard)='object'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  undone_at timestamptz,
  FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
CREATE INDEX task_batches_recent ON task_batches(owner_id,scope,created_at DESC,id);
UPDATE schema_version SET version=8 WHERE singleton=true;
