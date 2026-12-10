-- SAU-01..06 — Saúde. Aditiva; registros existentes continuam válidos.
-- SAU-03: sono preciso, sem arredondamento a múltiplos de 15. A restrição antiga é substituída.
ALTER TABLE health_checkins DROP CONSTRAINT IF EXISTS health_checkins_sleep_minutes_check;
ALTER TABLE health_checkins ADD CONSTRAINT health_checkins_sleep_minutes_check
  CHECK(sleep_minutes IS NULL OR sleep_minutes BETWEEN 0 AND 1440);

-- SAU-04: preparação para importação consentida (Apple Saúde, exportação de arquivo, dispositivos).
-- Apenas metadados da autorização e do estado da importação; nenhuma integração real nesta entrega.
-- Nenhum dado de saúde é enviado a provedores de IA automaticamente.
CREATE TABLE IF NOT EXISTS health_imports (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  scope text NOT NULL CHECK(scope='pessoal'),
  provider text NOT NULL CHECK(provider IN ('apple-health','file-export','device')),
  status text NOT NULL CHECK(status IN ('requested','consented','applied','rejected','purged')),
  requested_at timestamptz NOT NULL,
  consented_at timestamptz,
  applied_at timestamptz,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(meta)='object'),
  UNIQUE(owner_id, scope, id),
  FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);

-- SAU-02: novo comando/evento de lote de fatores (presente/ausente/sem registro numa operação).
SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['healthFactorDay.batch']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['healthFactorDay.batched']);
UPDATE schema_version SET version = 51 WHERE singleton = true;
