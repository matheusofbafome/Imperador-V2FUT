-- L1 Estudos (lapidação de vida real). Use imperador_allow() para listas fechadas; acrescente SQL ACIMA da linha final.
-- Cronograma semanal simples da matéria: [{ "weekday": 0..6 (0 = domingo), "minutes": 5..600 }], sem Programa nem Currículo.
ALTER TABLE study_subjects ADD COLUMN IF NOT EXISTS weekly_plan jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE study_subjects DROP CONSTRAINT IF EXISTS study_subject_weekly_plan_shape;
ALTER TABLE study_subjects ADD CONSTRAINT study_subject_weekly_plan_shape
  CHECK (jsonb_typeof(weekly_plan) = 'array' AND jsonb_array_length(weekly_plan) <= 7);
-- Sessão de estudo livre: a matéria deixa de ser obrigatória (tema livre), sem Programa nem Currículo.
ALTER TABLE study_sessions ALTER COLUMN subject_id DROP NOT NULL;
UPDATE schema_version SET version = 31 WHERE singleton = true;
