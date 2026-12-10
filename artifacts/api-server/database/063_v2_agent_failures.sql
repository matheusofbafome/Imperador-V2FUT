-- Aditivo: somente metadados de falhas de comandos autenticados. Nenhum payload ou segredo.
CREATE TABLE agent_operation_failures (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners(id),
  scope text NOT NULL CHECK (scope IN ('pessoal','profissional')),
  actor_id text NOT NULL,
  command_type text NOT NULL,
  error_code text NOT NULL,
  correlation_id text,
  occurred_at timestamptz NOT NULL
);
CREATE INDEX agent_operation_failures_owner ON agent_operation_failures(owner_id, occurred_at DESC);
UPDATE schema_version SET version=63 WHERE singleton=true;
