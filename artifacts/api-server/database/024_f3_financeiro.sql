-- Frente 3 — Financeiro (reservada pelo orquestrador). Escreva o esquema ACIMA da linha final.
-- Para novos comandos/eventos/alvos use imperador_allow(...) (ver 021). Nunca reescreva listas inteiras.
-- F3.1 Importação de extrato CSV: cada linha importada vira um movimento imutável `statement`; conciliar liga a linha
-- a um movimento manual já existente (sem criar outro). Linhas ignoradas ficam registradas para detectar reenvio.
SELECT imperador_allow('finance_movements', 'finance_movements_kind_check', 'kind', ARRAY['statement']);
CREATE TABLE finance_import_batches (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
 account_id uuid NOT NULL,
 file_name text NOT NULL CHECK(length(file_name) BETWEEN 1 AND 120),
 imported_count integer NOT NULL CHECK(imported_count >= 0),
 ignored_count integer NOT NULL CHECK(ignored_count >= 0),
 reconciled_count integer NOT NULL CHECK(reconciled_count >= 0),
 operation_id uuid NOT NULL,
 source text NOT NULL CHECK(source IN ('user','atena','dot')), created_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,account_id) REFERENCES finance_accounts(owner_id,scope,id)
);
CREATE INDEX finance_import_batches_recent ON finance_import_batches(owner_id,scope,created_at DESC);
CREATE TABLE finance_import_lines (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
 batch_id uuid NOT NULL, account_id uuid NOT NULL,
 line_no integer NOT NULL CHECK(line_no > 0),
 fingerprint text NOT NULL CHECK(length(fingerprint) = 64),
 external_id text CHECK(length(external_id) BETWEEN 1 AND 80),
 date date NOT NULL,
 amount_cents bigint NOT NULL CHECK(amount_cents <> 0 AND abs(amount_cents) <= 999999999999),
 description text NOT NULL CHECK(length(description) BETWEEN 1 AND 140),
 description_key text NOT NULL,
 decision text NOT NULL CHECK(decision IN ('imported','ignored','reconciled')),
 movement_id uuid,
 created_at timestamptz NOT NULL,
 UNIQUE(batch_id,line_no),
 CHECK((decision = 'ignored') = (movement_id IS NULL)),
 FOREIGN KEY(owner_id,scope,batch_id) REFERENCES finance_import_batches(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,account_id) REFERENCES finance_accounts(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope,movement_id) REFERENCES finance_movements(owner_id,scope,id)
);
-- Um movimento é criado/conciliado por no máximo uma linha de extrato.
CREATE UNIQUE INDEX finance_import_line_movement ON finance_import_lines(movement_id) WHERE movement_id IS NOT NULL;
CREATE INDEX finance_import_lines_fingerprint ON finance_import_lines(owner_id,scope,account_id,fingerprint);
CREATE INDEX finance_import_lines_date ON finance_import_lines(owner_id,scope,account_id,date);
-- F3.2 Cenários: só a definição é gravada; a projeção é recalculada a cada leitura e nunca gera lançamentos.
CREATE TABLE finance_scenarios (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80), name_key text NOT NULL,
 currency text NOT NULL CHECK(currency IN ('EUR','BRL','USD')),
 months integer NOT NULL CHECK(months BETWEEN 1 AND 36),
 adjustments jsonb NOT NULL CHECK(jsonb_typeof(adjustments) = 'array' AND jsonb_array_length(adjustments) <= 20),
 version integer NOT NULL DEFAULT 1 CHECK(version > 0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id), UNIQUE(owner_id,scope,name_key),
 FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY['financeImport.confirm','financeScenario.create','financeScenario.delete']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY['financeImport.confirmed','financeScenario.created','financeScenario.deleted']);
UPDATE schema_version SET version = 24 WHERE singleton = true;
