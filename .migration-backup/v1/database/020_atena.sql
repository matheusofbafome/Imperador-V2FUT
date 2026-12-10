-- Item 5 — Atena generativa. Conversa por âmbito (uma linha por troca: pergunta + resposta, sem cópias),
-- contabilização persistente de tokens/custo e propostas que só viram fatos após confirmação humana.
-- Nenhum segredo é guardado aqui: a chave do provedor vem somente do ambiente do servidor.
CREATE TABLE atena_settings (
  owner_id uuid PRIMARY KEY REFERENCES owners(id),
  enabled boolean NOT NULL DEFAULT false,
  model text NOT NULL DEFAULT '' CHECK (char_length(model) <= 80 AND model ~ '^[A-Za-z0-9._:-]*$'),
  monthly_cap_micro_usd bigint NOT NULL DEFAULT 20000000 CHECK (monthly_cap_micro_usd BETWEEN 0 AND 20000000),
  input_price_micro_usd bigint CHECK (input_price_micro_usd BETWEEN 0 AND 1000000000),
  output_price_micro_usd bigint CHECK (output_price_micro_usd BETWEEN 0 AND 1000000000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL
);
CREATE TABLE atena_messages (
  id uuid PRIMARY KEY,
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  operation_id uuid NOT NULL,
  user_text text NOT NULL CHECK (char_length(btrim(user_text)) BETWEEN 1 AND 2000),
  status text NOT NULL CHECK (status IN ('pending','answered','failed')),
  reply text CHECK (reply IS NULL OR char_length(reply) <= 6000),
  mode text CHECK (mode IN ('generative','local')),
  notice text CHECK (notice IS NULL OR char_length(notice) <= 300),
  month text NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  model text,
  reserved_micro_usd bigint NOT NULL DEFAULT 0 CHECK (reserved_micro_usd >= 0),
  cost_micro_usd bigint NOT NULL DEFAULT 0 CHECK (cost_micro_usd >= 0),
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  created_at timestamptz NOT NULL,
  answered_at timestamptz,
  UNIQUE (owner_id, operation_id),
  UNIQUE (owner_id, scope, id),
  FOREIGN KEY (owner_id, scope) REFERENCES workspace_revisions (owner_id, scope),
  CHECK ((status = 'pending') = (answered_at IS NULL))
);
CREATE INDEX atena_messages_feed ON atena_messages (owner_id, scope, seq DESC);
CREATE INDEX atena_messages_month ON atena_messages (owner_id, month);
CREATE TABLE atena_proposals (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL,
  message_id uuid NOT NULL,
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 2),
  kind text NOT NULL CHECK (kind IN ('task.create','followup.create','dayPlan.replan')),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 200),
  details jsonb NOT NULL,
  command jsonb NOT NULL,
  operation_id uuid NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','dismissed')),
  created_at timestamptz NOT NULL,
  decided_at timestamptz,
  UNIQUE (message_id, position),
  FOREIGN KEY (owner_id, scope, message_id) REFERENCES atena_messages (owner_id, scope, id),
  CHECK ((status = 'pending') = (decided_at IS NULL))
);
UPDATE schema_version SET version = 20 WHERE singleton = true;
