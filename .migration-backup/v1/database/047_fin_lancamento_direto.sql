-- FIN-01/02/03/04/05: lançamento direto, classificação de movimentos (metadado mutável sobre fato imutável) e regras.
-- Aditiva. O fato monetário continua em finance_movements; categoria, favorecido, etiquetas, divisão e vínculo a título
-- ficam em finance_movement_meta, de modo que um movimento nunca é contado duas vezes.
SELECT imperador_allow('finance_movements', 'finance_movements_kind_check', 'kind', ARRAY['direct']);
CREATE TABLE IF NOT EXISTS finance_movement_meta (
  movement_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL, scope text NOT NULL,
  category_id uuid,
  payee text NOT NULL DEFAULT '' CHECK(length(payee) <= 80),
  tags text[] NOT NULL DEFAULT '{}' CHECK(cardinality(tags) <= 10),
  notes text NOT NULL DEFAULT '' CHECK(length(notes) <= 300),
  treatment text NOT NULL DEFAULT 'normal' CHECK(treatment IN ('normal','transfer','refund')),
  obligation_id uuid,
  project_id uuid,
  splits jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(splits) = 'array' AND jsonb_array_length(splits) <= 12),
  version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  source text NOT NULL CHECK(source IN ('user','atena','dot')),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  FOREIGN KEY(owner_id,scope,movement_id) REFERENCES finance_movements(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,category_id) REFERENCES finance_categories(owner_id,scope,id),
  FOREIGN KEY(owner_id,scope,obligation_id) REFERENCES finance_obligations(owner_id,scope,id)
);
CREATE INDEX IF NOT EXISTS finance_movement_meta_obligation ON finance_movement_meta(obligation_id) WHERE obligation_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS finance_rules (
  id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
  match_type text NOT NULL CHECK(match_type IN ('contains','equals','starts')),
  pattern text NOT NULL CHECK(length(pattern) BETWEEN 1 AND 80),
  pattern_key text NOT NULL,
  category_id uuid NOT NULL,
  payee text NOT NULL DEFAULT '' CHECK(length(payee) <= 80),
  version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  source text NOT NULL CHECK(source IN ('user','atena','dot')),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  UNIQUE(owner_id,scope,id), UNIQUE(owner_id,scope,match_type,pattern_key),
  FOREIGN KEY(owner_id,scope,category_id) REFERENCES finance_categories(owner_id,scope,id)
);
SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['financeEntry.record','financeMovement.classify','financeMovement.classifyBatch','financeRule.save','financeRule.delete','financeCategory.seed']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['financeEntry.recorded','financeMovement.classified','financeMovement.classifiedBatch','financeRule.saved','financeRule.deleted','financeCategory.seeded']);
UPDATE schema_version SET version = 47 WHERE singleton = true;
