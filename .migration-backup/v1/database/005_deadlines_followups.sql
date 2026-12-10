-- Existing undated rows remain visible for explicit repair. Never invent a deadline.
CREATE FUNCTION enforce_task_due_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.due_date IS NULL AND (TG_OP = 'INSERT' OR OLD.due_date IS NOT NULL) THEN
    RAISE EXCEPTION 'Task deadline is required' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER task_due_required BEFORE INSERT OR UPDATE OF due_date ON tasks FOR EACH ROW EXECUTE FUNCTION enforce_task_due_date();
CREATE TABLE followups (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  project_id uuid,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  interval_days integer NOT NULL CHECK (interval_days IN (3,5,7,15,30)),
  next_check_date date NOT NULL CHECK (next_check_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  external_due_date date CHECK (external_due_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  last_checked_date date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','resolved')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  generation integer NOT NULL DEFAULT 0 CHECK (generation >= 0),
  source text NOT NULL CHECK (source IN ('user','atena','dot')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  UNIQUE(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope),
  FOREIGN KEY(owner_id,scope,project_id) REFERENCES projects(owner_id,scope,id)
);
ALTER TABLE tasks ADD COLUMN followup_id uuid;
ALTER TABLE tasks ADD COLUMN followup_occurrence integer;
ALTER TABLE tasks ADD COLUMN followup_original_date date;
ALTER TABLE tasks ADD CONSTRAINT task_followup_scope FOREIGN KEY(owner_id,scope,followup_id) REFERENCES followups(owner_id,scope,id);
ALTER TABLE tasks ADD CONSTRAINT task_followup_complete CHECK ((followup_id IS NULL AND followup_occurrence IS NULL AND followup_original_date IS NULL) OR (followup_id IS NOT NULL AND followup_occurrence IS NOT NULL AND followup_occurrence > 0 AND followup_original_date IS NOT NULL));
CREATE UNIQUE INDEX one_open_followup_task ON tasks(owner_id,scope,followup_id) WHERE followup_id IS NOT NULL AND status <> 'completed' AND deleted_at IS NULL;
CREATE UNIQUE INDEX followup_occurrence_identity ON tasks(owner_id,scope,followup_id,followup_occurrence) WHERE followup_id IS NOT NULL;
CREATE INDEX followups_due ON followups(owner_id,scope,next_check_date) WHERE status='active' AND deleted_at IS NULL;
ALTER TABLE command_receipts DROP CONSTRAINT receipt_command_type;
ALTER TABLE command_receipts ADD CONSTRAINT receipt_command_type CHECK (command_type IN ('project.create','project.update','project.delete','project.reorder','task.create','task.update','task.configure','task.delete','task.reorder','task.move','task.reopen','task.progress','activity.update','activity.delete','followup.create','followup.update','followup.delete'));
ALTER TABLE domain_events DROP CONSTRAINT event_type_allowed;
ALTER TABLE domain_events ADD CONSTRAINT event_type_allowed CHECK (event_type IN ('project.created','project.updated','project.deleted','project.reordered','task.created','task.updated','task.deleted','task.reordered','task.moved','task.reopened','task.progress_recorded','task.completed','activity.updated','activity.deleted','followup.created','followup.updated','followup.deleted'));
ALTER TABLE mutation_audit DROP CONSTRAINT mutation_audit_target_type_check;
ALTER TABLE mutation_audit ADD CONSTRAINT mutation_audit_target_type_check CHECK(target_type IN ('project','task','activity','followup'));
UPDATE schema_version SET version=5 WHERE singleton=true;
