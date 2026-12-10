-- Frente 2 — Estudos, Conhecimento e Saúde (reservada pelo orquestrador). Escreva o esquema ACIMA da linha final.
-- Para novos comandos/eventos/alvos use imperador_allow(...) (ver 021). Nunca reescreva listas inteiras.

-- Saúde: fatores pessoais marcados por dia como presente/ausente. Dia sem marcação = sem registro (nunca ausente).
CREATE TABLE health_factors (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=500),
 archived_at timestamptz,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(owner_id,scope,id),
 FOREIGN KEY(owner_id,scope) REFERENCES workspace_revisions(owner_id,scope)
);
CREATE UNIQUE INDEX health_factors_active_name ON health_factors(owner_id,lower(btrim(name))) WHERE archived_at IS NULL;
CREATE TABLE health_factor_days (
 owner_id uuid NOT NULL, scope text NOT NULL CHECK(scope='pessoal'),
 factor_id uuid NOT NULL, date date NOT NULL,
 present boolean NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 source text NOT NULL CHECK(source IN ('user','atena','dot')),
 recorded_at timestamptz NOT NULL, cleared_at timestamptz,
 PRIMARY KEY(owner_id,scope,factor_id,date),
 FOREIGN KEY(owner_id,scope,factor_id) REFERENCES health_factors(owner_id,scope,id)
);
CREATE INDEX health_factor_days_date ON health_factor_days(owner_id,date) WHERE cleared_at IS NULL;

-- Conhecimento: ponto de leitura com percentual (base 10000) e trecho local de referência para retomar
-- mesmo quando o texto muda. O trecho nunca sai do banco local.
ALTER TABLE knowledge_reading ADD COLUMN percent_basis integer CHECK(percent_basis IS NULL OR percent_basis BETWEEN 0 AND 10000);
ALTER TABLE knowledge_reading ADD COLUMN excerpt text NOT NULL DEFAULT '' CHECK(length(excerpt)<=280);

-- Estudos: revisões geradas a partir de atividades estudadas guardam data->>'activityId'.
CREATE INDEX study_reviews_activity ON study_reviews(owner_id,(data->>'activityId')) WHERE deleted_at IS NULL AND data ? 'activityId';

SELECT imperador_allow('command_receipts', 'receipt_command_type', 'command_type', ARRAY[
 'healthFactor.create','healthFactor.update','healthFactor.archive','healthFactor.restore',
 'healthFactorDay.set','healthFactorDay.clear','studyReview.generate']);
SELECT imperador_allow('domain_events', 'event_type_allowed', 'event_type', ARRAY[
 'healthFactor.created','healthFactor.updated','healthFactor.archived','healthFactor.restored',
 'healthFactorDay.recorded','healthFactorDay.cleared','studyReview.generated']);
UPDATE schema_version SET version = 23 WHERE singleton = true;
