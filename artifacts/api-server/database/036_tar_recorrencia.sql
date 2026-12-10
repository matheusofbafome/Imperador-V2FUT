-- TAR-08: recorrência geral de tarefas (calendário, após conclusão, dias específicos, intervalos livres,
-- exceções, pausa e encerramento). Cada ocorrência é uma tarefa comum ligada à série.
CREATE TABLE task_recurrences (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 180),
  rule jsonb NOT NULL CHECK (jsonb_typeof(rule) = 'object'),
  anchor_date date,
  exceptions date[] NOT NULL DEFAULT '{}' CHECK (cardinality(exceptions) <= 120),
  until_date date,
  max_occurrences integer CHECK (max_occurrences BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','ended')),
  ended_reason text NOT NULL DEFAULT '' CHECK (ended_reason IN ('','manual','until','limit')),
  generation integer NOT NULL DEFAULT 1 CHECK (generation > 0),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  FOREIGN KEY (owner_id, scope) REFERENCES workspace_revisions (owner_id, scope),
  UNIQUE (owner_id, scope, id)
);
CREATE INDEX task_recurrences_owner ON task_recurrences (owner_id, scope, status, id);
ALTER TABLE tasks ADD COLUMN recurrence_id uuid;
ALTER TABLE tasks ADD COLUMN recurrence_occurrence integer CHECK (recurrence_occurrence > 0);
ALTER TABLE tasks ADD COLUMN recurrence_original_date date;
ALTER TABLE tasks ADD CONSTRAINT task_recurrence_scope FOREIGN KEY (owner_id, scope, recurrence_id) REFERENCES task_recurrences (owner_id, scope, id);
ALTER TABLE tasks ADD CONSTRAINT task_recurrence_complete CHECK ((recurrence_id IS NULL AND recurrence_occurrence IS NULL AND recurrence_original_date IS NULL) OR (recurrence_id IS NOT NULL AND recurrence_occurrence IS NOT NULL));
-- No máximo uma ocorrência aberta por série.
CREATE UNIQUE INDEX task_recurrence_one_open ON tasks (owner_id, scope, recurrence_id)
  WHERE recurrence_id IS NOT NULL AND deleted_at IS NULL AND archived_at IS NULL AND status NOT IN ('completed','cancelled');
SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['task.recurrence.set','task.recurrence.update','task.recurrence.pause','task.recurrence.resume','task.recurrence.end']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['task.recurrence_set','task.recurrence_updated','task.recurrence_paused','task.recurrence_resumed','task.recurrence_ended']);
UPDATE schema_version SET version = 36 WHERE singleton = true;
