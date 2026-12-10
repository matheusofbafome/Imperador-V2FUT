ALTER TABLE tasks ADD COLUMN notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 10000);
CREATE TABLE entity_editor_receipts (
  owner_id uuid NOT NULL REFERENCES owners(id),
  operation_id uuid NOT NULL,
  scope text NOT NULL CHECK (scope IN ('pessoal', 'profissional')),
  request_hash text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, operation_id)
);
UPDATE schema_version SET version=71 WHERE singleton=true;
