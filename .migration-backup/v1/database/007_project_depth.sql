ALTER TABLE projects ADD COLUMN criteria text NOT NULL DEFAULT '' CHECK (char_length(criteria) <= 2000);
ALTER TABLE projects ADD COLUMN description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000);
ALTER TABLE projects ADD COLUMN lifecycle text NOT NULL DEFAULT 'planned' CHECK (lifecycle IN ('planned','active','paused','completed'));
ALTER TABLE projects ADD COLUMN target_precision text NOT NULL DEFAULT 'none' CHECK (target_precision IN ('none','day','month','year'));
ALTER TABLE projects ADD COLUMN target_value text;
ALTER TABLE projects ADD COLUMN archived_at timestamptz;
ALTER TABLE projects ADD CONSTRAINT project_target_shape CHECK (
  (target_precision='none' AND target_value IS NULL) OR
  (target_value IS NOT NULL AND left(target_value,4)<>'0000' AND CASE target_precision
    WHEN 'day' THEN CASE WHEN target_value ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
      THEN to_char(target_value::date,'YYYY-MM-DD')=target_value ELSE false END
    WHEN 'month' THEN target_value ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
    WHEN 'year' THEN target_value ~ '^[0-9]{4}$'
    ELSE false END)
);
ALTER TABLE projects ADD CONSTRAINT project_completion_criteria CHECK (lifecycle<>'completed' OR char_length(btrim(criteria))>0);
CREATE TABLE project_relations (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  from_project_id uuid NOT NULL,
  to_project_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('depends_on','parent_of','related_to')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  deleted_at timestamptz,
  CHECK (from_project_id <> to_project_id),
  FOREIGN KEY(owner_id,scope,from_project_id) REFERENCES projects(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,to_project_id) REFERENCES projects(owner_id,scope,id)
);
CREATE UNIQUE INDEX project_relation_unique ON project_relations(owner_id,scope,type,
  (CASE WHEN type='related_to' THEN least(from_project_id,to_project_id) ELSE from_project_id END),
  (CASE WHEN type='related_to' THEN greatest(from_project_id,to_project_id) ELSE to_project_id END)
) WHERE deleted_at IS NULL;
CREATE INDEX project_relation_target ON project_relations(owner_id,scope,to_project_id) WHERE deleted_at IS NULL;
CREATE TABLE project_completions (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  project_id uuid NOT NULL,
  criteria text NOT NULL CHECK (char_length(btrim(criteria)) BETWEEN 1 AND 2000),
  evidence text NOT NULL CHECK (char_length(btrim(evidence)) BETWEEN 1 AND 2000),
  pending_tasks integer NOT NULL CHECK (pending_tasks >= 0),
  pending_milestones integer NOT NULL CHECK (pending_milestones >= 0),
  pending_dependencies integer NOT NULL CHECK (pending_dependencies >= 0),
  confirmed_at timestamptz NOT NULL,
  recorded_revision integer NOT NULL CHECK (recorded_revision > 0),
  UNIQUE(owner_id,scope,recorded_revision),
  FOREIGN KEY(owner_id,scope,project_id) REFERENCES projects(owner_id,scope,id)
);
CREATE INDEX project_completion_history ON project_completions(owner_id,scope,project_id,recorded_revision);
UPDATE schema_version SET version=7 WHERE singleton=true;
