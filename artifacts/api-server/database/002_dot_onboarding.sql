-- Additive evolution of the V1 database. Applied transactionally; existing IDs survive.
ALTER TABLE projects ADD COLUMN updated_at timestamptz;
UPDATE projects SET updated_at = created_at;
ALTER TABLE projects ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE projects ADD COLUMN position integer NOT NULL DEFAULT 0 CHECK (position >= 0);
ALTER TABLE projects ADD COLUMN deleted_at timestamptz;
WITH ranked AS (SELECT id, row_number() OVER (PARTITION BY owner_id, scope ORDER BY created_at, id) - 1 AS ordinal FROM projects)
UPDATE projects p SET position = ranked.ordinal FROM ranked WHERE p.id = ranked.id;
ALTER TABLE tasks ADD COLUMN position integer NOT NULL DEFAULT 0 CHECK (position >= 0);
ALTER TABLE tasks ADD COLUMN deleted_at timestamptz;
WITH ranked AS (SELECT id, row_number() OVER (PARTITION BY owner_id, scope, project_id ORDER BY created_at, id) - 1 AS ordinal FROM tasks)
UPDATE tasks t SET position = ranked.ordinal FROM ranked WHERE t.id = ranked.id;
ALTER TABLE task_activity ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0);
ALTER TABLE task_activity ADD COLUMN updated_at timestamptz;
UPDATE task_activity SET updated_at = created_at;
ALTER TABLE task_activity ALTER COLUMN updated_at SET NOT NULL;
ALTER TABLE task_activity ADD COLUMN deleted_at timestamptz;
ALTER TABLE task_activity ADD COLUMN recorded_revision integer;
UPDATE task_activity a SET recorded_revision = r.revision FROM command_receipts r WHERE r.owner_id = a.owner_id AND r.operation_id = a.operation_id;
ALTER TABLE task_activity ALTER COLUMN recorded_revision SET NOT NULL;
DROP INDEX task_one_completion;
ALTER TABLE task_activity DROP CONSTRAINT task_activity_owner_id_scope_project_id_task_id_fkey;
ALTER TABLE task_activity ADD CONSTRAINT activity_task_link FOREIGN KEY (owner_id, scope, project_id, task_id) REFERENCES tasks (owner_id, scope, project_id, id) ON UPDATE CASCADE;

CREATE TABLE onboarding_runs (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  tour_version integer NOT NULL DEFAULT 1 CHECK (tour_version = 1),
  status text NOT NULL CHECK (status IN ('not_started','in_progress','paused','completed')),
  revision integer NOT NULL CHECK (revision > 0),
  invitation_dismissed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  completed_at timestamptz,
  UNIQUE (owner_id, scope, tour_version),
  UNIQUE (owner_id, scope, id),
  FOREIGN KEY (owner_id, scope) REFERENCES workspace_revisions (owner_id, scope),
  CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);
CREATE TABLE onboarding_action_receipts (
  owner_id uuid NOT NULL REFERENCES owners(id),
  operation_id uuid NOT NULL,
  scope text NOT NULL,
  request_hash text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY(owner_id, operation_id)
);
ALTER TABLE command_receipts DROP CONSTRAINT command_receipts_command_type_check;
ALTER TABLE command_receipts ADD CONSTRAINT receipt_command_type CHECK (command_type IN ('project.create','project.update','project.delete','project.reorder','task.create','task.update','task.delete','task.reorder','task.move','task.reopen','task.progress','activity.update','activity.delete'));
ALTER TABLE command_receipts ADD COLUMN source text NOT NULL DEFAULT 'user' CHECK (source IN ('user','atena','dot'));
ALTER TABLE command_receipts ADD COLUMN actor_id text NOT NULL DEFAULT 'user:local';
ALTER TABLE command_receipts ADD COLUMN credential_id uuid;
ALTER TABLE command_receipts ADD COLUMN guide_run_id uuid;
ALTER TABLE command_receipts ADD COLUMN activity_id uuid;
UPDATE command_receipts r SET activity_id = a.id FROM task_activity a WHERE a.owner_id = r.owner_id AND a.operation_id = r.operation_id;
ALTER TABLE command_receipts ADD CONSTRAINT receipt_guide_link FOREIGN KEY (owner_id, scope, guide_run_id) REFERENCES onboarding_runs(owner_id, scope, id);
ALTER TABLE domain_events DROP CONSTRAINT domain_events_event_type_check;
ALTER TABLE domain_events ADD CONSTRAINT event_type_allowed CHECK (event_type IN ('project.created','project.updated','project.deleted','project.reordered','task.created','task.updated','task.deleted','task.reordered','task.moved','task.reopened','task.progress_recorded','task.completed','activity.updated','activity.deleted'));
ALTER TABLE domain_events ADD COLUMN source text NOT NULL DEFAULT 'user' CHECK (source IN ('user','atena','dot'));
ALTER TABLE domain_events ADD COLUMN actor_id text NOT NULL DEFAULT 'user:local';
CREATE TABLE mutation_audit (
  owner_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  target_type text NOT NULL CHECK(target_type IN ('project','task','activity')),
  before_state jsonb,
  after_state jsonb,
  PRIMARY KEY(owner_id,operation_id),
  FOREIGN KEY(owner_id,operation_id) REFERENCES command_receipts(owner_id,operation_id)
);
CREATE TABLE agent_credentials (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners(id),
  actor_id text NOT NULL CHECK (actor_id = 'agent:dot'),
  source text NOT NULL CHECK(source = 'dot'),
  token_hash text NOT NULL UNIQUE CHECK(char_length(token_hash) = 64),
  created_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaces_id uuid REFERENCES agent_credentials(id),
  UNIQUE(owner_id,id)
);
ALTER TABLE command_receipts ADD CONSTRAINT receipt_credential_link FOREIGN KEY(owner_id,credential_id) REFERENCES agent_credentials(owner_id,id);
CREATE INDEX receipt_guide_facts ON command_receipts(owner_id,scope,guide_run_id,revision) WHERE guide_run_id IS NOT NULL;
CREATE INDEX event_feed ON domain_events(owner_id,scope,revision);
UPDATE schema_version SET version = 2 WHERE singleton = true;
