CREATE TABLE project_stages (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  project_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  position integer NOT NULL CHECK (position >= 0),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  UNIQUE(owner_id,scope,project_id,id),
  FOREIGN KEY(owner_id,scope,project_id) REFERENCES projects(owner_id,scope,id)
);
CREATE TABLE project_milestones (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  project_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  criteria text NOT NULL DEFAULT '' CHECK (char_length(criteria) <= 2000),
  evidence text NOT NULL DEFAULT '' CHECK (char_length(evidence) <= 2000),
  due_date date CHECK (due_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','achieved')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  FOREIGN KEY(owner_id,scope,project_id) REFERENCES projects(owner_id,scope,id),
  CHECK (status <> 'achieved' OR (char_length(btrim(criteria)) > 0 AND char_length(btrim(evidence)) > 0))
);
ALTER TABLE tasks ADD COLUMN stage_id uuid;
ALTER TABLE tasks ADD CONSTRAINT task_stage_project FOREIGN KEY(owner_id,scope,project_id,stage_id) REFERENCES project_stages(owner_id,scope,project_id,id);
ALTER TABLE tasks ADD CONSTRAINT task_stage_requires_project CHECK (stage_id IS NULL OR project_id IS NOT NULL);
CREATE INDEX stage_order ON project_stages(owner_id,scope,project_id,position) WHERE deleted_at IS NULL;
CREATE INDEX milestone_project ON project_milestones(owner_id,scope,project_id) WHERE deleted_at IS NULL;
CREATE INDEX task_stage ON tasks(owner_id,scope,project_id,stage_id) WHERE deleted_at IS NULL;
ALTER TABLE command_receipts DROP CONSTRAINT receipt_command_type;
ALTER TABLE command_receipts ADD CONSTRAINT receipt_command_type CHECK (command_type IN ('project.create','project.update','project.delete','project.reorder','task.create','task.update','task.configure','task.delete','task.reorder','task.move','task.reopen','task.progress','activity.update','activity.delete','followup.create','followup.update','followup.delete','stage.create','stage.update','stage.reorder','stage.delete','task.stage','milestone.create','milestone.update','milestone.delete'));
ALTER TABLE domain_events DROP CONSTRAINT event_type_allowed;
ALTER TABLE domain_events ADD CONSTRAINT event_type_allowed CHECK (event_type IN ('project.created','project.updated','project.deleted','project.reordered','task.created','task.updated','task.deleted','task.reordered','task.moved','task.reopened','task.progress_recorded','task.completed','activity.updated','activity.deleted','followup.created','followup.updated','followup.deleted','stage.created','stage.updated','stage.reordered','stage.deleted','milestone.created','milestone.updated','milestone.deleted'));
ALTER TABLE mutation_audit DROP CONSTRAINT mutation_audit_target_type_check;
ALTER TABLE mutation_audit ADD CONSTRAINT mutation_audit_target_type_check CHECK(target_type IN ('project','task','activity','followup','stage','milestone'));
UPDATE schema_version SET version=6 WHERE singleton=true;
