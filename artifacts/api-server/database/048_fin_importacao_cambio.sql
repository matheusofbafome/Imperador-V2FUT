-- FIN-06/07/10: mapeamento de importação reutilizável por conta e detalhes de transferência entre moedas.
-- Aditiva: nenhuma tabela existente muda. O fato monetário segue em finance_movements.
CREATE TABLE IF NOT EXISTS finance_import_mappings (
  owner_id uuid NOT NULL, scope text NOT NULL, account_id uuid NOT NULL,
  mapping jsonb NOT NULL CHECK(jsonb_typeof(mapping) = 'object'),
  file_name text NOT NULL DEFAULT '' CHECK(length(file_name) <= 120),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY(owner_id,scope,account_id),
  FOREIGN KEY(owner_id,scope,account_id) REFERENCES finance_accounts(owner_id,scope,id)
);
-- Uma linha por transferência entre moedas: valores nas duas pontas, taxa efetivamente usada (derivada, em milionésimos),
-- tarifa na moeda de origem e o movimento da tarifa (perna extra de saída na conta de origem, mesmo transfer_id).
CREATE TABLE IF NOT EXISTS finance_transfer_details (
  owner_id uuid NOT NULL, scope text NOT NULL, transfer_id uuid NOT NULL,
  from_currency text NOT NULL CHECK(from_currency IN ('EUR','BRL','USD')),
  to_currency text NOT NULL CHECK(to_currency IN ('EUR','BRL','USD')),
  from_cents bigint NOT NULL CHECK(from_cents BETWEEN 1 AND 999999999999),
  to_cents bigint NOT NULL CHECK(to_cents BETWEEN 1 AND 999999999999),
  rate_micros bigint NOT NULL CHECK(rate_micros > 0),
  fee_cents bigint NOT NULL DEFAULT 0 CHECK(fee_cents BETWEEN 0 AND 999999999999),
  fee_movement_id uuid,
  date date NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY(owner_id,scope,transfer_id),
  CHECK(from_currency <> to_currency)
);
SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['financeSeries.adjustFuture']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['financeSeries.future_adjusted']);
UPDATE schema_version SET version = 48 WHERE singleton = true;
