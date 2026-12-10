-- AGE-01/AGE-02: permissões granulares e credenciais seguras do Dot.
-- Aditivo: credenciais existentes continuam válidas com autoridade explícita total ("*:*"),
-- para transição sem bloquear integrações legítimas; a emissão futura pode restringir
-- escopos, permissões (grants) e expiração. Nenhum segredo é armazenado aqui (apenas o hash).
ALTER TABLE agent_credentials ADD COLUMN IF NOT EXISTS scopes text[] NOT NULL DEFAULT ARRAY['pessoal','profissional'];
ALTER TABLE agent_credentials ADD COLUMN IF NOT EXISTS grants text[] NOT NULL DEFAULT ARRAY['*:*']::text[];
ALTER TABLE agent_credentials ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE agent_credentials ADD COLUMN IF NOT EXISTS last_used_at timestamptz;
ALTER TABLE agent_credentials ADD COLUMN IF NOT EXISTS revoked_reason text;
ALTER TABLE agent_credentials ADD COLUMN IF NOT EXISTS revoked_by text;

-- Transição segura: autoridade explícita (nunca "irrestrita por omissão") para credenciais antigas.
UPDATE agent_credentials SET grants = ARRAY['*:*']::text[] WHERE grants = '{}'::text[] OR grants IS NULL;
UPDATE agent_credentials SET scopes = ARRAY['pessoal','profissional']::text[] WHERE scopes IS NULL;

-- Histórico administrativo (emissão, rotação, revogação, expiração) — AGE-02/AGE-07/ARQ-09.
CREATE TABLE IF NOT EXISTS agent_credential_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners(id),
  credential_id uuid NOT NULL REFERENCES agent_credentials(id),
  action text NOT NULL CHECK (action IN ('issued','rotated','revoked','expired')),
  actor_id text NOT NULL,
  note text,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_credential_history_credential ON agent_credential_history(credential_id, id);
CREATE INDEX IF NOT EXISTS agent_credential_history_owner ON agent_credential_history(owner_id, id);

UPDATE schema_version SET version = 53 WHERE singleton = true;
