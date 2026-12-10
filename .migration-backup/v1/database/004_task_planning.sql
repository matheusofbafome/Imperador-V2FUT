-- Own V1 evolution: nullable planning, first-level hierarchy and directed blockers.
ALTER TABLE tasks ADD COLUMN priority text NOT NULL DEFAULT 'none' CHECK (priority IN ('none','low','normal','high','urgent'));
ALTER TABLE tasks ADD COLUMN due_date date CHECK (due_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31');
ALTER TABLE tasks ADD COLUMN estimate_minutes integer CHECK (estimate_minutes BETWEEN 1 AND 10080);
ALTER TABLE tasks ADD COLUMN parent_task_id uuid;
ALTER TABLE tasks ADD CONSTRAINT task_parent_scope FOREIGN KEY (owner_id,scope,parent_task_id) REFERENCES tasks(owner_id,scope,id);
ALTER TABLE tasks ADD CONSTRAINT task_not_own_parent CHECK (id <> parent_task_id);
CREATE TABLE task_dependencies (
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  task_id uuid NOT NULL,
  depends_on_id uuid NOT NULL,
  PRIMARY KEY(owner_id,scope,task_id,depends_on_id),
  FOREIGN KEY(owner_id,scope,task_id) REFERENCES tasks(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,depends_on_id) REFERENCES tasks(owner_id,scope,id),
  CHECK (task_id <> depends_on_id)
);
CREATE INDEX task_dependency_reverse ON task_dependencies(owner_id,scope,depends_on_id);
CREATE INDEX task_parent ON tasks(owner_id,scope,parent_task_id) WHERE deleted_at IS NULL;
CREATE INDEX task_due_date ON tasks(owner_id,scope,due_date) WHERE deleted_at IS NULL;
ALTER TABLE command_receipts DROP CONSTRAINT receipt_command_type;
ALTER TABLE command_receipts ADD CONSTRAINT receipt_command_type CHECK (command_type IN ('project.create','project.update','project.delete','project.reorder','task.create','task.update','task.configure','task.delete','task.reorder','task.move','task.reopen','task.progress','activity.update','activity.delete'));
UPDATE schema_version SET version=4 WHERE singleton=true;
