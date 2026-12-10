-- V1 Oficial. New independent schema; no legacy tables or imported data.
CREATE TABLE schema_version (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  version integer NOT NULL CHECK (version > 0)
);
INSERT INTO schema_version (version) VALUES (1);

CREATE TABLE owners (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE local_identity (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  owner_id uuid NOT NULL UNIQUE REFERENCES owners (id)
);
CREATE TABLE workspace_revisions (
  owner_id uuid NOT NULL REFERENCES owners (id),
  scope text NOT NULL CHECK (scope IN ('pessoal', 'profissional')),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  PRIMARY KEY (owner_id, scope)
);
CREATE TABLE projects (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  outcome text NOT NULL CHECK (char_length(btrim(outcome)) BETWEEN 1 AND 2000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  FOREIGN KEY (owner_id, scope) REFERENCES workspace_revisions (owner_id, scope),
  UNIQUE (owner_id, scope, id)
);
CREATE TABLE tasks (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  project_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 180),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'completed')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  FOREIGN KEY (owner_id, scope, project_id) REFERENCES projects (owner_id, scope, id),
  UNIQUE (owner_id, scope, project_id, id)
);
CREATE TABLE command_receipts (
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  operation_id uuid NOT NULL,
  request_hash text NOT NULL CHECK (char_length(request_hash) = 64),
  command_type text NOT NULL CHECK (command_type IN ('project.create', 'task.create', 'task.progress')),
  entity_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (owner_id, operation_id),
  UNIQUE (owner_id, scope, operation_id),
  UNIQUE (owner_id, scope, revision),
  FOREIGN KEY (owner_id, scope) REFERENCES workspace_revisions (owner_id, scope)
);
CREATE TABLE task_activity (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  project_id uuid NOT NULL,
  task_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('progress', 'complete')),
  note text NOT NULL CHECK (char_length(note) <= 2000 AND (kind = 'complete' OR char_length(btrim(note)) > 0)),
  created_at timestamptz NOT NULL,
  FOREIGN KEY (owner_id, scope, project_id, task_id) REFERENCES tasks (owner_id, scope, project_id, id),
  FOREIGN KEY (owner_id, scope, operation_id) REFERENCES command_receipts (owner_id, scope, operation_id) DEFERRABLE INITIALLY DEFERRED,
  UNIQUE (owner_id, operation_id)
);
CREATE UNIQUE INDEX task_one_completion ON task_activity (owner_id, scope, task_id) WHERE kind = 'complete';
CREATE TABLE domain_events (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  operation_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('project.created', 'task.created', 'task.progress_recorded', 'task.completed')),
  entity_id uuid NOT NULL,
  project_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  occurred_at timestamptz NOT NULL,
  FOREIGN KEY (owner_id, scope, operation_id) REFERENCES command_receipts (owner_id, scope, operation_id),
  FOREIGN KEY (owner_id, scope, project_id) REFERENCES projects (owner_id, scope, id),
  UNIQUE (owner_id, operation_id),
  UNIQUE (owner_id, scope, revision)
);
CREATE INDEX projects_workspace ON projects (owner_id, scope, created_at, id);
CREATE INDEX tasks_workspace ON tasks (owner_id, scope, created_at, id);
CREATE INDEX activity_workspace ON task_activity (owner_id, scope, created_at, id);
