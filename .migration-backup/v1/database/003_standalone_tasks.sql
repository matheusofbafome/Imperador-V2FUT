-- V1-only evolution. Preserve identity and history; the task owns its project link.
ALTER TABLE tasks ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE tasks ADD CONSTRAINT task_workspace_link FOREIGN KEY (owner_id, scope) REFERENCES workspace_revisions(owner_id, scope);
ALTER TABLE tasks ADD CONSTRAINT task_identity UNIQUE (owner_id, scope, id);
ALTER TABLE task_activity DROP CONSTRAINT activity_task_link;
ALTER TABLE task_activity ADD CONSTRAINT activity_task_identity FOREIGN KEY (owner_id, scope, task_id) REFERENCES tasks(owner_id, scope, id);
ALTER TABLE task_activity DROP COLUMN project_id;
ALTER TABLE domain_events ALTER COLUMN project_id DROP NOT NULL;
CREATE INDEX tasks_collection ON tasks(owner_id, scope, project_id, position, id) WHERE deleted_at IS NULL;
UPDATE schema_version SET version = 3 WHERE singleton = true;
