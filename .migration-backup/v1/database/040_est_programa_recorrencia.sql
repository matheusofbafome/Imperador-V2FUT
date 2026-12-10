-- EST-06/07: recorrência acadêmica flexível e política de atraso por programa de estudo.
-- Registrar em store.ts / serverless-db.ts / backup-lib.mjs na integração (coordenador). Sem novos comandos/eventos.
ALTER TABLE study_programs ADD COLUMN interval_days integer CHECK(interval_days IS NULL OR interval_days BETWEEN 2 AND 90);
ALTER TABLE study_programs ADD COLUMN weekly_minutes integer CHECK(weekly_minutes IS NULL OR weekly_minutes BETWEEN 5 AND 2400);
ALTER TABLE study_programs ADD COLUMN sessions_per_week integer CHECK(sessions_per_week IS NULL OR sessions_per_week BETWEEN 1 AND 7);
ALTER TABLE study_programs ADD COLUMN pauses jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(pauses)='array' AND jsonb_array_length(pauses)<=40);
ALTER TABLE study_programs ADD COLUMN skip_dates jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(skip_dates)='array' AND jsonb_array_length(skip_dates)<=200);
ALTER TABLE study_programs ADD COLUMN overdue_policy text NOT NULL DEFAULT 'skip' CHECK(overdue_policy IN ('skip','keep','reschedule','redistribute','weekly_only'));
-- 'keep': ocorrências atrasadas pendentes coexistem com a próxima; a unicidade passa a ser por data de ocorrência.
DROP INDEX IF EXISTS one_open_study_task;
CREATE UNIQUE INDEX one_open_study_task ON tasks(owner_id,scope,study_program_id,study_occurrence_date) WHERE study_program_id IS NOT NULL AND status NOT IN ('completed','cancelled') AND deleted_at IS NULL AND archived_at IS NULL;

-- EST-21: preferências de revisão espaçada (uma linha por proprietário; ausência = padrões 90% / 20 novos por dia).
-- Grupos de configuração sobrepõem os padrões para um conjunto de matérias.
CREATE TABLE study_settings (
  owner_id uuid PRIMARY KEY REFERENCES owners(id),
  desired_retention numeric(4,3) NOT NULL DEFAULT 0.9 CHECK(desired_retention BETWEEN 0.7 AND 0.99),
  new_cards_per_day integer NOT NULL DEFAULT 20 CHECK(new_cards_per_day BETWEEN 0 AND 500),
  max_reviews_per_day integer CHECK(max_reviews_per_day IS NULL OR max_reviews_per_day BETWEEN 1 AND 2000),
  groups jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(groups)='array' AND jsonb_array_length(groups)<=30),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  source text NOT NULL CHECK(source IN ('user','atena','dot')),
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);
SELECT imperador_allow('command_receipts','receipt_command_type','command_type', ARRAY['studySettings.save']);
SELECT imperador_allow('domain_events','event_type_allowed','event_type', ARRAY['studySettings.saved']);

-- EST-04: etiquetas e matérias relacionadas (interdisciplinar) na matéria.
ALTER TABLE study_subjects ADD COLUMN tags jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(tags)='array' AND jsonb_array_length(tags)<=20);
ALTER TABLE study_subjects ADD COLUMN related_subject_ids jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(related_subject_ids)='array' AND jsonb_array_length(related_subject_ids)<=30);
UPDATE schema_version SET version = 40 WHERE singleton = true;
